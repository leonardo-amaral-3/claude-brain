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
  if (p.etapa === "codigo" && p.estado === "ok" && p.head_revisado === null) e.push("parecer ok de codigo sem head_revisado: só o que falhou pode não ter head");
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

/**
 * Escolhe a rodada da etapa `codigo` que vale para o head e confere o R2/R3.
 *  - `pareceres`: os válidos, das duas origens (o mesmo `id_parecer` em duas origens conta uma vez);
 *  - `papeis`: os da etapa (de `portao-config.mjs`);
 *  - `ehAncestral(de, ate)` e `diffVazio(de, ate)`: git, injetados.
 * A rodada vale se todo `head_revisado` dela é o head da PR ou um ancestral com diff vazio desde então;
 * entre as que valem, a última. Uma rodada mais nova, com o head certo, não é salva por uma antiga.
 * Devolve `{ ok, rodada, motivos[], achados[], divergencias[], faltando[], falhos[] }`.
 */
export function escolherRodada({ pareceres, papeis, head, ehAncestral, diffVazio, etapa = "codigo" }) {
  const unicos = new Map();
  for (const p of pareceres) if (p.etapa === etapa && !unicos.has(p.id_parecer)) unicos.set(p.id_parecer, p);
  const porRodada = new Map();
  for (const p of unicos.values()) porRodada.set(p.rodada, [...(porRodada.get(p.rodada) ?? []), p]);

  const valeParaHead = (sha) => sha === head || (ehAncestral(sha, head) && diffVazio(sha, head));
  const candidatas = [...porRodada.entries()]
    .filter(([, ps]) => {
      const heads = ps.map((p) => p.head_revisado).filter((h) => h !== null);
      return heads.length > 0 && heads.every(valeParaHead);
    })
    .map(([rodada]) => rodada)
    .sort((a, b) => instante(a).localeCompare(instante(b)) || a.localeCompare(b));

  const vazio = { ok: false, rodada: null, achados: [], divergencias: [], faltando: [...papeis], falhos: [] };
  if (candidatas.length === 0) {
    const motivo = porRodada.size === 0 ? `nenhum parecer da etapa ${etapa}` : `nenhuma rodada de ${etapa} revisou o head ${head.slice(0, 9)} (ou um ancestral com diff vazio)`;
    return { ...vazio, motivos: [motivo] };
  }
  const rodada = candidatas.at(-1);
  const ps = porRodada.get(rodada);
  const motivos = [];
  const faltando = [];
  const falhos = [];
  for (const papel of papeis) {
    const doPapel = ps.filter((p) => p.papel === papel);
    if (doPapel.length === 0) faltando.push(papel);
    else if (!doPapel.some((p) => p.estado === "ok")) falhos.push(papel);
  }
  if (faltando.length > 0) motivos.push(`rodada ${rodada} sem parecer de: ${faltando.join(", ")}`);
  if (falhos.length > 0) motivos.push(`parecer falhou (não vale como sem achados): ${falhos.join(", ")}`);
  // Todo parecer `ok` da rodada traz achados que precisam de tratamento, também o de papel que a config
  // não exige (um `seguranca` a mais não pode ter o achado ignorado).
  const validos = ps.filter((p) => p.estado === "ok");
  return {
    ok: motivos.length === 0,
    rodada,
    motivos,
    achados: validos.flatMap((p) => p.achados.map((a) => ({ ...a, papel: p.papel }))),
    divergencias: validos.flatMap((p) => p.divergencias),
    faltando,
    falhos,
  };
}

/** Git de verdade para `escolherRodada`: ancestralidade e diff vazio, mais o diretório comum dos pareceres. */
export function gitPadrao(cwd) {
  const git = (...args) => spawnSync("git", args, { cwd, encoding: "utf8" });
  return {
    ehAncestral: (de, ate) => git("merge-base", "--is-ancestor", de, ate).status === 0,
    diffVazio: (de, ate) => {
      const r = git("diff", "--quiet", de, ate);
      return r.status === 0;
    },
    dirDePareceres: () => {
      const r = git("rev-parse", "--path-format=absolute", "--git-common-dir");
      if (r.status !== 0) throw new Error(`git rev-parse falhou: ${r.stderr.trim()}`);
      return join(r.stdout.trim(), "esteira", "pareceres");
    },
  };
}
