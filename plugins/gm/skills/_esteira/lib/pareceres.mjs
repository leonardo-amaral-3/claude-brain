// Os pareceres que o portão da F2 confere (R2, R3 e R11), no contrato `### Rodada e parecer` (`versao: 1`).
// Puro quanto ao mundo: o git e o disco entram por funções injetadas (`gitPadrao` liga ao git de verdade).
//
// Duas origens, a mesma forma:
//   - antes da PR: `<git-common-dir>/esteira/pareceres/<rodada>/<papel>.json`;
//   - depois da PR: o comentário `<!-- gm:parecer id=<id_parecer> -->` de autor permitido, com o JSON
//     num bloco ```json.
// `estado: "falhou"` nunca vale como "sem achados".
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { comentarioPermitido } from "./tratamento.mjs";

// `rodada` e `papel` viram nome de arquivo e argumento: só letras, dígitos e hífen. `head_revisado` vai ao
// git: só sha em hex (um valor começando com `-` viraria opção).
const NOME = /^[A-Za-z0-9][A-Za-z0-9-]*$/;
const SHA_HEX = /^[0-9a-f]{7,40}$/i;
// A etapa `codigo` do portão junta a rodada inteira (`codigo`) e a delta (`codigo-delta`, #177).
const ETAPAS_CODIGO = new Set(["codigo", "codigo-delta"]);
const MAX_ELOS = 10;
const SEVERIDADES = new Map([["alta", "alta"], ["media", "media"], ["média", "media"], ["baixa", "baixa"]]);

/** Erros de forma do parecer v1 (lista vazia = válido). Os ids precisam estar completos. */
export function errosDoParecer(p) {
  const e = [];
  const texto = (v) => typeof v === "string" && v !== "";
  if (p === null || typeof p !== "object" || Array.isArray(p)) return ["não é um objeto"];
  if (p.versao !== 1) e.push("versao diferente de 1");
  if (!texto(p.rodada)) e.push("sem rodada");
  else if (!NOME.test(p.rodada)) e.push("rodada fora de [A-Za-z0-9-]");
  if (!texto(p.papel)) e.push("sem papel");
  else if (!NOME.test(p.papel)) e.push("papel fora de [A-Za-z0-9-]");
  if (texto(p.rodada) && texto(p.papel) && p.id_parecer !== `${p.rodada}/${p.papel}`) e.push("id_parecer não é <rodada>/<papel>");
  if (!texto(p.etapa)) e.push("sem etapa");
  if (!texto(p.executor)) e.push("sem executor");
  if (!texto(p.modelo)) e.push("sem modelo");
  if (p.estado !== "ok" && p.estado !== "falhou") e.push("estado fora de ok|falhou");
  if (!(p.head_revisado === null || (texto(p.head_revisado) && SHA_HEX.test(p.head_revisado)))) e.push("head_revisado nem sha nem null");
  // Na etapa `codigo` há sempre um head a revisar (nas de spec e plano o `range` é null e o head também).
  if (ETAPAS_CODIGO.has(p.etapa) && p.estado === "ok" && p.head_revisado === null) e.push(`parecer ok de ${p.etapa} sem head_revisado: só o que falhou pode não ter head`);
  // A rodada delta só fecha cadeia pelo sha resolvido da base do range (`range.base` é texto, que muda de sentido).
  if (p.etapa === "codigo-delta" && !(texto(p.range?.base_sha) && SHA_HEX.test(p.range.base_sha))) e.push("parecer de codigo-delta sem range.base_sha (sha)");
  if (!Array.isArray(p.achados)) e.push("achados não é lista");
  else {
    p.achados.forEach((a, i) => {
      if (!texto(a?.id) || !String(a.id).startsWith(`${p.rodada}/${p.papel}-`)) e.push(`achado ${i}: id incompleto`);
      if (!SEVERIDADES.has(a?.severidade)) e.push(`achado ${i}: severidade fora de alta|media|baixa`);
      if (!texto(a?.titulo)) e.push(`achado ${i}: sem título`);
    });
  }
  if (!Array.isArray(p.divergencias)) e.push("divergencias não é lista");
  return e;
}

/** Parecer válido, com a severidade normalizada (`média` → `media`). */
const normalizar = (p) => ({ ...p, achados: p.achados.map((a) => ({ ...a, severidade: SEVERIDADES.get(a.severidade) })) });

/** Lê os pareceres locais de `<dir>/<rodada>/<papel>.json`. JSON quebrado entra como inválido, não some. */
export function lerPareceresLocais({ dir, listar = (d) => readdirSync(d), ler = (f) => readFileSync(f, "utf8") }) {
  const lidos = [];
  let rodadas = [];
  try {
    rodadas = listar(dir);
  } catch {
    return lidos; // pasta inexistente = nenhum parecer local
  }
  for (const rodada of rodadas) {
    let arquivos = [];
    try {
      arquivos = listar(join(dir, rodada));
    } catch {
      continue;
    }
    for (const arquivo of arquivos.filter((a) => a.endsWith(".json"))) {
      lidos.push(interpretar(() => ler(join(dir, rodada, arquivo)), `${rodada}/${arquivo}`));
    }
  }
  return lidos;
}

/** Pareceres dos comentários `gm:parecer` de autor permitido; os de outros autores são só contados. */
export function lerPareceresDeComentarios({ comentarios, autores }) {
  const lidos = [];
  let ignorados = 0;
  for (const c of Array.isArray(comentarios) ? comentarios : []) {
    const marcador = typeof c?.body === "string" ? c.body.match(/<!--\s*gm:parecer\s+id=(\S+?)\s*-->/) : null;
    if (!marcador) continue;
    if (!comentarioPermitido(c, autores)) {
      ignorados++;
      continue;
    }
    const bloco = c.body.match(/```json\s*([\s\S]*?)```/)?.[1] ?? c.body.slice(c.body.indexOf("-->") + 3);
    const lido = interpretar(() => bloco, `comentário ${marcador[1]}`);
    if (lido.parecer && lido.parecer.id_parecer !== marcador[1]) {
      lidos.push({ origem: lido.origem, parecer: null, erros: [`o id do marcador (${marcador[1]}) não bate com o JSON`] });
    } else lidos.push(lido);
  }
  return { lidos, ignorados };
}

function interpretar(obter, origem) {
  try {
    const p = JSON.parse(obter());
    const erros = errosDoParecer(p);
    return erros.length > 0 ? { origem, parecer: null, erros } : { origem, parecer: normalizar(p), erros: [] };
  } catch (erro) {
    return { origem, parecer: null, erros: [`JSON ilegível: ${erro.message}`] };
  }
}

// O instante da rodada é o último trecho (`AAAAMMDDTHHMMSS`); ordena como texto.
const instante = (rodada) => String(rodada).split("-").at(-1);
const ordenar = (a, b) => instante(a).localeCompare(instante(b)) || a.localeCompare(b);
const mesmoSha = (a, b) => typeof a === "string" && typeof b === "string" && a.toLowerCase() === b.toLowerCase();

/**
 * H herda a revisão de R (#177, peça 4) quando R é ancestral de H e tudo o que veio depois, pelo primeiro pai, é
 * merge limpo da base: cada commit de `R..H` (primeiro pai) tem exatamente 2 pais, o segundo é ancestral de `base`;
 * com C = os nomes que o card mudou (`merge-base(R, base)..R`), o merge não muda nome de C pelo lado do card
 * (`M^1..M`) e só difere da base em nomes de C (`M^2..M`: fora do card, M é igual à base). A comparação com C é
 * feita aqui, sem pathspec (`git diff` não aceita `--pathspec-from-file`). C vazio, R..H vazio ou qualquer git com
 * erro (função que lança ou devolve null) → não herda.
 * `git`: `{ ehAncestral, primeirosPais, pais, mergeBase, nomesNoDiff }` (as de `gitPadrao`).
 */
export function herdaRevisao({ revisado, head, base, git }) {
  const nao = (motivo) => ({ herda: false, motivo });
  try {
    if (!revisado || !head || !base || !git) return nao("sem revisado, head, base ou git");
    if (!git.ehAncestral(revisado, head)) return nao(`${String(revisado).slice(0, 9)} não é ancestral do head`);
    const commits = git.primeirosPais(revisado, head);
    if (!Array.isArray(commits)) return nao("git rev-list falhou");
    if (commits.length === 0) return nao("nada entre o revisado e o head");
    const mb = git.mergeBase(revisado, base);
    if (!mb) return nao("git merge-base falhou");
    const doCard = git.nomesNoDiff(mb, revisado);
    if (!Array.isArray(doCard)) return nao("git diff falhou");
    if (doCard.length === 0) return nao("o card não muda arquivo nenhum");
    const C = new Set(doCard);
    for (const m of commits) {
      const curto = String(m).slice(0, 9);
      const pais = git.pais(m);
      if (!Array.isArray(pais) || pais.length !== 2) return nao(`${curto} não é merge (commit do card depois da revisão)`);
      if (!git.ehAncestral(pais[1], base)) return nao(`${curto} não traz a base: o segundo pai não está em ${base}`);
      const ladoCard = git.nomesNoDiff(pais[0], m);
      const ladoBase = git.nomesNoDiff(pais[1], m);
      if (!Array.isArray(ladoCard) || !Array.isArray(ladoBase)) return nao("git diff falhou");
      const mexido = ladoCard.find((n) => C.has(n));
      if (mexido !== undefined) return nao(`${curto} muda arquivo do card: ${mexido}`);
      const fora = ladoBase.find((n) => !C.has(n));
      if (fora !== undefined) return nao(`${curto} traz, fora do card, conteúdo diferente da base: ${fora}`);
    }
    return { herda: true, motivo: `só merge da base desde ${String(revisado).slice(0, 9)} (${commits.length})` };
  } catch (erro) {
    return nao(`git com erro: ${erro?.message ?? erro}`);
  }
}

/**
 * Escolhe a rodada da etapa `codigo` que vale para o head e confere o R2/R3.
 *  - `pareceres`: os válidos, das duas origens (o mesmo `id_parecer` em duas origens conta uma vez);
 *  - `papeis`: os da etapa (de `portao-config.mjs`);
 *  - `ehAncestral(de, ate)` e `diffVazio(de, ate)`: git, injetados;
 *  - `base` (`origin/<base>`) e `git` (o de `gitPadrao`): opcionais; com os dois, um head revisado também vale
 *    quando o head só acrescentou merges limpos da base (`herdaRevisao`). `base` é obrigatório quando a rodada
 *    escolhida é delta.
 * A rodada vale se todo `head_revisado` dela vale para o head; entre as que valem, a última. Uma rodada mais nova,
 * com o head certo, não é salva por uma antiga.
 * Com `etapa: "codigo"`, contam as rodadas `codigo` (inteiras) e `codigo-delta` (#177). A escolhida delta só vale com
 * a cadeia: a rodada P (inteira ou delta), com todos os papéis `ok`, cujo `head_revisado` é o `range.base_sha` da
 * delta, repetindo até uma inteira, em no máximo 10 elos.
 * Devolve `{ ok, rodada, cadeia[], motivos[], achados[], divergencias[], faltando[], falhos[] }`; `cadeia` vai da
 * escolhida até a inteira, um elo `{ rodada, etapa, achados[], divergencias[] }` por rodada (o primeiro é a
 * escolhida), e `achados` são só os da escolhida: o tratamento de cada elo (`lerTratamento` por `elo.rodada`, com
 * `elo.achados`) é do chamador.
 */
export function escolherRodada({ pareceres, papeis, head, ehAncestral, diffVazio, etapa = "codigo", base = null, git = null }) {
  const etapas = etapa === "codigo" ? ETAPAS_CODIGO : new Set([etapa]);
  const unicos = new Map();
  for (const p of pareceres) if (etapas.has(p.etapa) && !unicos.has(p.id_parecer)) unicos.set(p.id_parecer, p);
  const porRodada = new Map();
  for (const p of unicos.values()) porRodada.set(p.rodada, [...(porRodada.get(p.rodada) ?? []), p]);

  const anc = ehAncestral ?? git?.ehAncestral;
  const vazioDiff = diffVazio ?? git?.diffVazio;
  const herda = (sha) => !!(base && git) && herdaRevisao({ revisado: sha, head, base, git }).herda;
  const valeParaHead = (sha) => sha === head || (anc(sha, head) && vazioDiff(sha, head)) || herda(sha);
  const candidatas = [...porRodada.entries()]
    .filter(([, ps]) => {
      const heads = ps.map((p) => p.head_revisado).filter((h) => h !== null);
      return heads.length > 0 && heads.every(valeParaHead);
    })
    .map(([rodada]) => rodada)
    .sort(ordenar);

  const vazio = { ok: false, rodada: null, cadeia: [], achados: [], divergencias: [], faltando: [...papeis], falhos: [] };
  if (candidatas.length === 0) {
    const motivo = porRodada.size === 0 ? `nenhum parecer da etapa ${etapa}` : `nenhuma rodada de ${etapa} revisou o head ${head.slice(0, 9)} (ou um ancestral com diff vazio)`;
    return { ...vazio, motivos: [motivo] };
  }
  const rodada = candidatas.at(-1);
  const ps = porRodada.get(rodada);
  const { faltando, falhos } = conferirPapeis(ps, papeis);
  const motivos = [];
  if (faltando.length > 0) motivos.push(`rodada ${rodada} sem parecer de: ${faltando.join(", ")}`);
  if (falhos.length > 0) motivos.push(`parecer falhou (não vale como sem achados): ${falhos.join(", ")}`);

  let nomes = [rodada];
  if (ehDelta(ps)) {
    if (!base) motivos.push(`rodada delta ${rodada} sem a base (origin/<base>) para conferir`);
    const c = montarCadeia({ rodada, porRodada, papeis });
    if (c.ok) nomes = c.cadeia;
    else motivos.push(c.motivo);
  }
  const cadeia = nomes.map((r) => elo(r, porRodada.get(r)));
  return { ok: motivos.length === 0, rodada, cadeia, motivos, achados: cadeia[0].achados, divergencias: cadeia[0].divergencias, faltando, falhos };
}

// Todo parecer `ok` da rodada traz achados que precisam de tratamento, também o de papel que a config
// não exige (um `seguranca` a mais não pode ter o achado ignorado).
function elo(rodada, ps) {
  const validos = ps.filter((p) => p.estado === "ok");
  return {
    rodada,
    etapa: ehDelta(ps) ? "codigo-delta" : ps[0].etapa,
    achados: validos.flatMap((p) => p.achados.map((a) => ({ ...a, papel: p.papel }))),
    divergencias: validos.flatMap((p) => p.divergencias),
  };
}

function conferirPapeis(ps, papeis) {
  const faltando = [];
  const falhos = [];
  for (const papel of papeis) {
    const doPapel = ps.filter((p) => p.papel === papel);
    if (doPapel.length === 0) faltando.push(papel);
    else if (!doPapel.some((p) => p.estado === "ok")) falhos.push(papel);
  }
  return { faltando, falhos };
}

// Uma rodada com algum parecer `codigo-delta` é delta (rodada mista conta como delta: pede cadeia, fecha).
const ehDelta = (ps) => ps.some((p) => p.etapa === "codigo-delta");

// O `range.base_sha` da rodada delta: o mesmo em todos os pareceres dela, senão null.
function baseDaDelta(ps) {
  const shas = new Set(ps.filter((p) => p.etapa === "codigo-delta").map((p) => String(p.range?.base_sha ?? "").toLowerCase()));
  return shas.size === 1 && !shas.has("") ? [...shas][0] : null;
}

// Da delta escolhida até uma inteira: cada elo P tem todos os papéis `ok` e todo `head_revisado` igual ao
// `base_sha` do elo seguinte; entre os que servem, o mais recente. Nunca repete rodada; no máximo MAX_ELOS.
function montarCadeia({ rodada, porRodada, papeis }) {
  const cadeia = [rodada];
  const falha = { ok: false, motivo: `rodada delta ${rodada} sem cadeia até uma rodada inteira` };
  let atual = rodada;
  while (ehDelta(porRodada.get(atual))) {
    if (cadeia.length >= MAX_ELOS) return { ok: false, motivo: `rodada delta ${rodada}: cadeia com mais de ${MAX_ELOS} elos` };
    const alvo = baseDaDelta(porRodada.get(atual));
    if (!alvo) return falha;
    const anterior = [...porRodada.entries()]
      .filter(([r, ps]) => {
        if (cadeia.includes(r)) return false;
        const { faltando, falhos } = conferirPapeis(ps, papeis);
        if (faltando.length > 0 || falhos.length > 0) return false;
        const heads = ps.map((p) => p.head_revisado);
        return heads.length > 0 && heads.every((h) => mesmoSha(h, alvo));
      })
      .map(([r]) => r)
      .sort(ordenar)
      .at(-1);
    if (!anterior) return falha;
    cadeia.push(anterior);
    atual = anterior;
  }
  return { ok: true, cadeia };
}

/**
 * Git de verdade para `escolherRodada` e `herdaRevisao`: ancestralidade, diff vazio, primeiros pais, pais,
 * merge-base e nomes no diff, mais o diretório comum dos pareceres. As de lista devolvem null quando o git falha.
 */
export function gitPadrao(cwd) {
  const git = (...args) => spawnSync("git", args, { cwd, encoding: "utf8" });
  // Nenhum argumento vira opção do git: ref ou sha começando com `-` não é chamado.
  const seguro = (...v) => v.every((x) => typeof x === "string" && x !== "" && !x.startsWith("-"));
  const linhas = (r) => (r.status === 0 ? r.stdout.split("\n").map((l) => l.trim()).filter(Boolean) : null);
  return {
    ehAncestral: (de, ate) => seguro(de, ate) && git("merge-base", "--is-ancestor", de, ate).status === 0,
    diffVazio: (de, ate) => {
      if (!seguro(de, ate)) return false;
      const r = git("diff", "--quiet", de, ate);
      return r.status === 0;
    },
    primeirosPais: (de, ate) => (seguro(de, ate) ? linhas(git("rev-list", "--first-parent", `${de}..${ate}`)) : null),
    pais: (sha) => {
      if (!seguro(sha)) return null;
      const r = linhas(git("rev-list", "--parents", "-n", "1", sha, "--"));
      return r && r.length === 1 ? r[0].split(/\s+/).slice(1) : null;
    },
    mergeBase: (a, b) => {
      if (!seguro(a, b)) return null;
      const r = git("merge-base", a, b);
      return r.status === 0 ? r.stdout.trim() || null : null;
    },
    nomesNoDiff: (de, ate) => (seguro(de, ate) ? linhas(git("diff", "--no-renames", "--name-only", de, ate, "--")) : null),
    dirDePareceres: () => {
      const r = git("rev-parse", "--path-format=absolute", "--git-common-dir");
      if (r.status !== 0) throw new Error(`git rev-parse falhou: ${r.stderr.trim()}`);
      return join(r.stdout.trim(), "esteira", "pareceres");
    },
  };
}
