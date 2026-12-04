// A dispensa do merge na dev para a spec sensível só pelo fail-closed (#177, critério 1): os pedaços puros
// que o `merge-dev.mjs` usa. O git entra injetado (`git(args) → {status, stdout}`), como no resto do `_esteira`.
//
//  - `segundoHumano`: a linha `- **Segundo humano**: <valor>` do `CLAUDE.md` do repo em `origin/<base>`. Uma
//    fonte só, e fora do alcance da PR e da sessão: nunca a árvore da PR (a PR não dispensa a própria trava)
//    nem o `CLAUDE.md` do workspace, fora de git, que a sessão despachada edita (decisões 1 e 14 da spec).
//  - `mexeNaLinha`: o diff da PR muda essa linha em algum `CLAUDE.md`? Aí a PR passa por humano, sensível ou
//    não (fecha a PR não sensível que mudaria a linha para dispensar as seguintes).
//  - `sha256Corpo`: o sha256 da spec sem a seção `## Pareceres do painel`, gravado pelo `painel.mjs` em todo
//    parecer (`artefato.sha256_corpo`). É por ele que o `merge-dev` acha a rodada que revisou a versão atual.
//  - `rodadaDaSpec`: a rodada do painel da spec do card nessa versão, e se o `seguranca` passou nela.
import { createHash } from "node:crypto";

// A linha inteira numa linha só: `[ \t]`, e não `\s`, para que `-\n**Segundo humano**: não` (ou o valor na linha
// de baixo) nunca seja lido como a linha.
export const LINHA = /^[ \t]*-[ \t]*\*\*Segundo humano\*\*:[ \t]*(\S+)/m;
// Toda linha de diff, acrescentada ou tirada, que traga `**Segundo humano**` em qualquer posição. Mais larga que
// `LINHA` de propósito: o valor lido só muda se alguma linha com `**Segundo humano**` entra ou sai.
const LINHA_NO_DIFF = /^[+-](?![+-]{2} ).*\*\*Segundo humano\*\*/m;

/** `"nao"` só com a linha dizendo não (caixa e pontuação final ignoradas); o resto, e qualquer erro, é `"sim"`. */
export function segundoHumano({ base, git }) {
  let r;
  try {
    r = git(["show", `origin/${base}:CLAUDE.md`]);
  } catch {
    return { valor: "sim", fonte: null };
  }
  if (r?.status !== 0 || typeof r.stdout !== "string") return { valor: "sim", fonte: null };
  const m = r.stdout.match(LINHA);
  if (!m) return { valor: "sim", fonte: null };
  const valor = m[1].toLowerCase().replace(/[.,;:!?)]+$/u, "").normalize("NFD").replace(/\p{M}/gu, "");
  return { valor: valor === "nao" ? "nao" : "sim", fonte: "repo" };
}

/**
 * O diff `origin/<base>...<head>` muda uma linha `Segundo humano` de um `CLAUDE.md`? Erro de leitura → `true`
 * (fail-closed). `--text` e `--no-textconv`: um `.gitattributes` da PR (`-diff`, `binary`, driver) não esconde a linha.
 */
export function mexeNaLinha({ base, head, git }) {
  let r;
  try {
    r = git(["diff", "--no-color", "--no-ext-diff", "--no-textconv", "--no-renames", "--text", "-U0", `origin/${base}...${head}`, "--", "*CLAUDE.md"]);
  } catch {
    return true;
  }
  if (r?.status !== 0 || typeof r.stdout !== "string") return true;
  return LINHA_NO_DIFF.test(r.stdout);
}

/** O texto sem a seção `## Pareceres do painel` (do heading até o próximo `## ` ou o fim). */
export function semPareceres(texto) {
  const inicio = /^## Pareceres do painel[ \t]*$/m.exec(texto);
  if (!inicio) return texto;
  const depois = inicio.index + inicio[0].length;
  const proxima = /^## /m.exec(texto.slice(depois));
  return texto.slice(0, inicio.index) + (proxima ? texto.slice(depois + proxima.index) : "");
}

/** sha256 do corpo; igual ao sha256 dos bytes quando a seção não existe. Aceita Buffer ou texto. */
export function sha256Corpo(conteudo) {
  const texto = Buffer.isBuffer(conteudo) ? conteudo.toString("utf8") : String(conteudo);
  const corpo = semPareceres(texto);
  const bytes = corpo === texto && Buffer.isBuffer(conteudo) ? conteudo : Buffer.from(corpo, "utf8");
  return createHash("sha256").update(bytes).digest("hex");
}

// `<owner>/<repo>#<n>` ou `<repo>#<n>`.
function cardDe(texto) {
  const m = /^(?:([A-Za-z0-9_.-]+)\/)?([A-Za-z0-9_.-]+)#(\d+)$/.exec(String(texto ?? ""));
  return m ? { dono: m[1] ?? null, repo: m[2], numero: Number(m[3]) } : null;
}

/**
 * O `card` de um parecer (`<owner>/<repo>#<n>` ou `<repo>#<n>`, como o `--card` do painel veio) é o card `numero`
 * do repo `repo` (`<owner>/<repo>`)? Mesmo número, mesmo nome de repo, dono ausente ou igual.
 */
export function mesmoCard(texto, { numero, repo }) {
  const [dono, nome] = String(repo).split("/");
  const c = cardDe(texto);
  return c !== null && c.numero === Number(numero) && c.repo === nome && (c.dono === null || c.dono === dono);
}

const ETAPAS_DA_SPEC = ["spec-feature", "spec-correcao"];
const instante = (rodada) => String(rodada).split("-").at(-1);

/**
 * A rodada do painel da spec do card (`card` = número, `repo` = `<owner>/<repo>` da PR) que revisou a versão
 * atual (`shaCorpo`), entre os `pareceres` locais válidos; mais de uma → a mais recente. Nunca pela data só.
 * Devolve `{ ok, rodada, motivo, alta, pareceres }`: `ok` só com o `seguranca` `ok` e sem achado `alta`.
 */
export function rodadaDaSpec({ pareceres, card, repo, shaCorpo }) {
  const doCard = (p) => card !== null && mesmoCard(p.card, { numero: card, repo });
  const casam = pareceres.filter((p) => ETAPAS_DA_SPEC.includes(p.etapa) && doCard(p) && p.artefato?.sha256_corpo === shaCorpo);
  if (card === null || casam.length === 0) return { ok: false, rodada: null, motivo: "sem rodada do painel da spec na versão atual", alta: null, pareceres: [] };
  const rodada = [...new Set(casam.map((p) => p.rodada))].sort((a, b) => instante(a).localeCompare(instante(b)) || a.localeCompare(b)).at(-1);
  const daRodada = casam.filter((p) => p.rodada === rodada);
  const seguranca = daRodada.filter((p) => p.papel === "seguranca");
  const alta = seguranca.flatMap((p) => p.achados).find((a) => a.severidade === "alta") ?? null;
  if (alta) return { ok: false, rodada, motivo: `alta do seguranca na spec (${alta.id})`, alta: alta.id, pareceres: daRodada };
  if (!seguranca.some((p) => p.estado === "ok")) return { ok: false, rodada, motivo: `sem parecer ok do seguranca na rodada da spec (${rodada})`, alta: null, pareceres: daRodada };
  return { ok: true, rodada, motivo: null, alta: null, pareceres: daRodada };
}
