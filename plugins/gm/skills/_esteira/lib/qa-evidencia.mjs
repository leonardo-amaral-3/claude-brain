// A condição de QA do portão da F2 (R4, R5 e R6, com E2 e E3): dado o array de critérios (forma do
// contrato `### Critério`, o que a tool `criterio listar` da F3 devolve), o head da PR, a política `qa` e o
// log de falas, decide se o QA está provado. Só lê; nada aqui chama `gh`, `git` nem a rede.
//
// Regras:
//   - sem `qa` na política → "não se aplica" (e a saída diz isso);
//   - `verificado` vale só com evidência de `head` igual ao da PR (ou um head que a PR herda: só merges limpos
//     da base desde então, `herdaRevisao` do #177, quando quem chama passa `git` e `refBase`) e cada `sha256`
//     conferindo com o arquivo;
//   - `pulado` vale só com `fala_id` que existe no log, `origem: "humano"` e `prompt_sha256` conferindo
//     com o `prompt` (a fala de despacho e a fala adulterada não liberam pulo);
//   - qualquer outro estado (`aberto`, `reprovado`, `inconclusivo`) recusa;
//   - sem critério nenhum, com `qa` declarado, recusa: não há o que provar;
//   - com `exigir` (o portão do card, #154), a falta de `qa` não dispensa: vale o `cli`.
//
// O registro do head (#154): `<git-common-dir>/esteira/qa/<card>/<head>.json`, escrito pelo `qa.mjs`
// e lido pelo portão. Cumulativo por k; os `verificado` vêm só dele, e o `--criterios` só soma `pulado`.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { herdaRevisao } from "./pareceres.mjs";

/** `<CLAUDE_HOME>/esteira/falas.jsonl`, com o mesmo CLAUDE_HOME do hook. */
export const caminhoDoLogDeFalas = (env = process.env) => join(env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude"), "esteira", "falas.jsonl");

const sha256 = (buffer) => createHash("sha256").update(buffer).digest("hex");
const mesmoSha = (a, b) => typeof a === "string" && typeof b === "string" && a.length >= 7 && b.length >= 7 && (a.startsWith(b) || b.startsWith(a));

/** Lê o log inteiro; linha quebrada é ignorada (um acréscimo truncado não derruba o portão). Id repetido: vale o primeiro. */
export function lerFalas({ caminho, ler = (c) => readFileSync(c, "utf8") }) {
  let texto;
  try {
    texto = ler(caminho);
  } catch {
    return new Map();
  }
  const falas = new Map();
  for (const linha of texto.split("\n")) {
    if (linha.trim() === "") continue;
    try {
      const f = JSON.parse(linha);
      // A primeira ocorrência de um id vale: uma linha acrescentada depois não reescreve a fala original.
      if (typeof f?.id === "string" && !falas.has(f.id)) falas.set(f.id, f);
    } catch {
      /* linha truncada */
    }
  }
  return falas;
}

/** Uma fala vale como pedido humano: origem "humano" e o hash confere com o prompt literal. */
export function falaHumanaValida(fala) {
  if (!fala) return "a fala não existe no log";
  if (fala.origem !== "humano") return `a fala é de origem ${fala.origem}: só fala humana libera pulo`;
  if (typeof fala.prompt !== "string" || sha256(Buffer.from(fala.prompt, "utf8")) !== fala.prompt_sha256) return "o hash da fala não confere com o prompt (log adulterado)";
  return null;
}

/**
 * A condição de QA. `lerArquivo(caminho) → Buffer` entra injetado (padrão: o disco), e `base` resolve
 * os caminhos relativos de `evidencia.arquivos`. `git` (o de `gitPadrao`) e `refBase` (`origin/<base>`), opcionais:
 * com os dois, a evidência de um head anterior vale quando o head da PR o herda (`herdaRevisao`); sem eles, só o
 * mesmo head (o comportamento de antes do #177).
 * Devolve `{ aplica, ok, motivos[], resumo: {verificado, pulado}, nota }`.
 */
export function avaliarQa({ criterios, head, qa, falas, base = process.cwd(), lerArquivo = (c) => readFileSync(c), exigir = false, git = null, refBase = null }) {
  if (!qa && !exigir) return { aplica: false, ok: true, motivos: [], resumo: { verificado: 0, pulado: 0 }, nota: "o repo não declara `qa` na política: a condição de QA não se aplica" };
  const nota = qa ? null : "validação local obrigatória: o repo não declara qa.superficie, valeu o cli";
  const motivos = [];
  const resumo = { verificado: 0, pulado: 0 };
  if (!Array.isArray(criterios) || criterios.length === 0) {
    const motivo = exigir ? "não há validação local registrada para este head (rode o passo qa)" : "a política declara `qa`, mas não há critério (passe --criterios com o que a tool `criterio listar` devolve)";
    return { aplica: true, ok: false, motivos: [motivo], resumo, nota };
  }
  for (const c of criterios) {
    const rotulo = c?.id ?? c?.criterio ?? (Number.isInteger(c?.k) ? `k ${c.k}${c?.texto ? ` (${c.texto.slice(0, 40)})` : ""}` : null) ?? c?.texto?.slice?.(0, 40) ?? "(sem id)";
    if (c?.estado === "verificado") {
      const falha = conferirEvidencia(c, head, base, lerArquivo, { git, refBase });
      if (falha) motivos.push(`${rotulo}: ${falha}`);
      else resumo.verificado++;
    } else if (c?.estado === "pulado") {
      if (typeof c.fala_id !== "string" || c.fala_id === "") motivos.push(`${rotulo}: pulado sem fala_id`);
      else {
        const falha = falaHumanaValida(falas.get(c.fala_id));
        if (falha) motivos.push(`${rotulo}: pulo recusado, ${falha}`);
        else resumo.pulado++;
      }
    } else motivos.push(`${rotulo}: estado ${c?.estado ?? "ausente"} (só verificado ou pulado liberam)`);
  }
  return { aplica: true, ok: motivos.length === 0, motivos, resumo, nota };
}

function conferirEvidencia(c, head, base, lerArquivo, { git = null, refBase = null } = {}) {
  const ev = c.evidencia;
  if (!ev || typeof ev !== "object") return "verificado sem evidência";
  if (!mesmoSha(ev.head, head)) {
    const velha = `evidência velha: head ${String(ev.head ?? "ausente").slice(0, 9)}, a PR está em ${String(head).slice(0, 9)}`;
    // Só sha em hex vai ao git (um valor começando com `-` viraria opção).
    if (!git || !refBase || typeof ev.head !== "string" || !/^[0-9a-f]{7,40}$/i.test(ev.head)) return velha;
    const h = herdaRevisao({ revisado: ev.head, head, base: refBase, git });
    if (!h.herda) return `${velha} (não herda: ${h.motivo})`;
  }
  if (!Array.isArray(ev.arquivos) || ev.arquivos.length === 0) return "evidência sem arquivos";
  if (!Array.isArray(ev.sha256) || ev.sha256.length !== ev.arquivos.length) return "evidência sem um sha256 por arquivo";
  for (let i = 0; i < ev.arquivos.length; i++) {
    let atual;
    try {
      atual = sha256(lerArquivo(resolve(base, ev.arquivos[i])));
    } catch {
      return `arquivo de evidência não lido: ${ev.arquivos[i]}`;
    }
    if (atual !== ev.sha256[i]) return `o arquivo ${ev.arquivos[i]} mudou desde a evidência (sha256 não confere)`;
  }
  return null;
}

/** `<git-common-dir>/esteira/qa/<card>/<head>.json` */
export const caminhoDoRegistro = ({ dirComum, card, head }) => join(dirComum, "esteira", "qa", String(card), `${head}.json`);

/**
 * Funde a execução no registro anterior (ou null) e devolve o novo:
 *   { versao: 1, card, head, base, criterios_sha256, atualizado: <ISO>,
 *     criterios: [{ k, texto, estado, motivo, evidencia }] }   // ordenado por k
 * Regras: o conjunto de k é o do arquivo de critérios (k que saiu do arquivo sai do registro);
 * um resultado desta execução substitui o mesmo k; um k que não rodou mantém a entrada anterior
 * só se o `texto` for idêntico, senão (ou sem entrada) fica `aberto` com `evidencia: null`.
 * `base` é o diretório absoluto a que os caminhos de `evidencia.arquivos` são relativos.
 */
export function fundirRegistro({ anterior, card, head, base, criteriosDoArquivo, criteriosSha256, resultados, agora = new Date() }) {
  const doArquivo = Array.isArray(criteriosDoArquivo) ? criteriosDoArquivo : [];
  const desta = new Map((Array.isArray(resultados) ? resultados : []).map((r) => [r?.k, r]));
  const antes = new Map((Array.isArray(anterior?.criterios) ? anterior.criterios : []).map((c) => [c?.k, c]));
  const criterios = [];
  for (const c of doArquivo) {
    const texto = c?.texto ?? null;
    const r = desta.get(c?.k);
    const velha = antes.get(c?.k);
    if (r) criterios.push({ k: c.k, texto, estado: r.estado, motivo: r.motivo ?? null, evidencia: r.evidencia ?? null });
    else if (velha && velha.texto === texto) criterios.push({ k: c.k, texto, estado: velha.estado, motivo: velha.motivo ?? null, evidencia: velha.evidencia ?? null });
    else criterios.push({ k: c.k, texto, estado: "aberto", motivo: velha ? "o texto do critério mudou desde a última execução" : "não rodou neste head", evidencia: null });
  }
  criterios.sort((a, b) => a.k - b.k);
  const atualizado = agora instanceof Date ? agora.toISOString() : String(agora);
  return { versao: 1, card, head, base, criterios_sha256: criteriosSha256 ?? null, atualizado, criterios };
}

/** Lê o registro; ausente → null; JSON ilegível, `card` ou `head` diferentes → lança Error com o motivo. */
export function lerRegistro({ caminho, card, head, ler = (c) => readFileSync(c, "utf8") }) {
  let texto;
  try {
    texto = ler(caminho);
  } catch (err) {
    if (err?.code === "ENOENT") return null;
    throw new Error(`registro de QA não lido (${caminho}): ${err.message}`);
  }
  let reg;
  try {
    reg = JSON.parse(texto);
  } catch (err) {
    throw new Error(`registro de QA ilegível (${caminho}): ${err.message}`);
  }
  if (!reg || typeof reg !== "object" || !Array.isArray(reg.criterios)) throw new Error(`registro de QA sem a lista \`criterios\` (${caminho})`);
  if (String(reg.card) !== String(card)) throw new Error(`registro de QA de outro card: ${reg.card}, o portão é do ${card}`);
  if (reg.head !== head) throw new Error(`registro de QA de outro head: ${String(reg.head).slice(0, 9)}, o portão está em ${String(head).slice(0, 9)}`);
  return reg;
}

/** `7`, `"7"`, `"#7"` ou `"owner/repo#7"` → `{ repo, n }`; o resto → null. */
function lerCard(v) {
  if (Number.isInteger(v) && v > 0) return { repo: null, n: v };
  const m = typeof v === "string" ? /^(?:([\w.-]+\/[\w.-]+))?#?(\d+)$/.exec(v.trim()) : null;
  return m ? { repo: m[1]?.toLowerCase() ?? null, n: Number(m[2]) } : null;
}
const mesmoCard = (a, b) => {
  const x = lerCard(a);
  const y = lerCard(b);
  return !!x && !!y && x.n === y.n && (x.repo === null || y.repo === null || x.repo === y.repo);
};

/**
 * Os critérios que o portão avalia: os do registro, e por cima só os `pulado` do `--criterios`
 * cujo `card` (número ou `owner/repo#n`) é o card do portão e cujo k existe no registro.
 * Um `verificado` (ou qualquer outro estado) vindo do `--criterios` é ignorado, com nota.
 * Devolve `{ criterios, notas[] }`.
 */
export function criteriosDoPortao({ registro, extras, card }) {
  const criterios = (Array.isArray(registro?.criterios) ? registro.criterios : []).map((c) => ({ ...c }));
  const notas = [];
  const lista = Array.isArray(extras) ? extras : Array.isArray(extras?.criterios) ? extras.criterios : [];
  for (const e of lista) {
    const rotulo = `--criterios k ${e?.k ?? "?"}`;
    if (e?.estado !== "pulado") {
      notas.push(`${rotulo}: estado ${e?.estado ?? "ausente"} ignorado (o --criterios só soma pulado; verificado vem do registro do head)`);
      continue;
    }
    if (!mesmoCard(e.card, card)) {
      notas.push(`${rotulo}: pulado de outro card (${e.card ?? "sem card"}) ignorado`);
      continue;
    }
    const i = criterios.findIndex((c) => c.k === e.k);
    if (i < 0) {
      notas.push(`${rotulo}: pulado de um k que não está no registro, ignorado`);
      continue;
    }
    criterios[i] = { k: criterios[i].k, texto: criterios[i].texto, estado: "pulado", fala_id: e.fala_id, motivo: e.motivo ?? null, evidencia: null };
  }
  return { criterios, notas };
}
