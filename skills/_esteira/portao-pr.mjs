#!/usr/bin/env node
// O portão de achados da PR (F2 do #113): junta o tratamento (R3), os pareceres (R2), a evidência de QA e o
// pulo (R4, R5, R6) e o autor permitido (R11) em três momentos. A lógica mora em `lib/`; aqui só se liga
// cada consulta externa ao `git` e ao `gh` de verdade.
//
//   --local            antes da PR. Valida pareceres em <git-common-dir>, o tratamento (arquivo) e o QA, e
//                      grava o veredito, preso ao sha, em <git-common-dir>/esteira/vereditos/<head>.json.
//   --publicar         depois de abrir. Exige o veredito local verde do head da PR e publica os pareceres
//                      locais como comentários `gm:parecer` (idempotente). É a única escrita do script (`gh`).
//   --so-comentarios   o check do CI (E4): só comentários e git. Não lê <CLAUDE_HOME>, não roda suíte, não
//                      confere QA nem falas (moram na máquina).
//
// Uso:
//   node portao-pr.mjs --local|--publicar|--so-comentarios --repo <owner>/<repo> [--pr <n>] [--base dev]
//        [--spec <spec.md>] [--tratamento <arquivo>] [--criterios <arquivo.json>] [--config <arquivo.json>]
//        [--autores a,b] [--papeis a,b,c] [--head <sha>] [--cwd <pasta>]
// Saída: uma linha JSON {modo, ok, head, rodada, condicoes, falhas[], notas[]}. Código 0 verde, 1 recusa com
// motivo, 2 uso ou leitura (mensagem em pt-BR no stderr). Lê `gh` do ambiente; nada de segredo em arquivo.
//
// Transição (até a F4c): uma PR sem nenhum `gm:parecer` segue a regra antiga, o `gm:g4` de hoje.
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { lerG4 } from "./lib/merge-dev.mjs";
import { escolherRodada, gitPadrao, lerPareceresDeComentarios, lerPareceresLocais } from "./lib/pareceres.mjs";
import { autoresDaConfig, consultarSensivel, lerConfig, papeisDaEtapa, qaDaConfig } from "./lib/portao-config.mjs";
import { avaliarQa, caminhoDoLogDeFalas, lerFalas } from "./lib/qa-evidencia.mjs";
import { autoresPermitidos, lerTratamento, validarTratamento } from "./lib/tratamento.mjs";

const MODOS = ["--local", "--publicar", "--so-comentarios"];
const COM_VALOR = ["--repo", "--pr", "--base", "--spec", "--tratamento", "--criterios", "--config", "--autores", "--papeis", "--head", "--cwd"];
const LIMITE_COMENTARIO = 60000;

class ErroDeUso extends Error {}

export function lerArgumentos(argv) {
  const v = { modo: null };
  for (let i = 0; i < argv.length; i++) {
    const nome = argv[i];
    if (MODOS.includes(nome)) {
      if (v.modo) throw new ErroDeUso(`só um modo por vez (${v.modo} e ${nome})`);
      v.modo = nome.slice(2);
    } else if (COM_VALOR.includes(nome)) {
      const valor = argv[++i];
      if (valor === undefined || valor.startsWith("--")) throw new ErroDeUso(`${nome} precisa de um valor`);
      if (nome in v) throw new ErroDeUso(`${nome} repetido`);
      v[nome] = valor;
    } else throw new ErroDeUso(`argumento inesperado: ${nome}. Modos: ${MODOS.join(" | ")}`);
  }
  if (!v.modo) throw new ErroDeUso(`falta o modo: ${MODOS.join(" | ")}`);
  if (!v["--repo"] || !/^[^/\s]+\/[^/\s]+$/.test(v["--repo"])) throw new ErroDeUso("--repo <owner>/<repo> é obrigatório");
  if (v["--pr"] !== undefined && !/^[1-9][0-9]*$/.test(v["--pr"])) throw new ErroDeUso("--pr deve ser um número de PR");
  if (v.modo !== "local" && v["--pr"] === undefined) throw new ErroDeUso(`${v.modo} precisa de --pr`);
  return {
    modo: v.modo, repo: v["--repo"], pr: v["--pr"] ?? null, base: v["--base"] ?? "dev", spec: v["--spec"] ?? null,
    tratamento: v["--tratamento"] ?? null, criterios: v["--criterios"] ?? null, config: v["--config"] ?? null,
    autores: v["--autores"] ? v["--autores"].split(",").map((s) => s.trim()).filter(Boolean) : null,
    papeis: v["--papeis"] ? v["--papeis"].split(",").map((s) => s.trim()).filter(Boolean) : null,
    head: v["--head"] ?? null, cwd: resolve(v["--cwd"] ?? process.cwd()),
  };
}

function executar(comando, argumentos, cwd) {
  const r = spawnSync(comando, argumentos, { encoding: "utf8", timeout: 120000, cwd });
  if (r.error) throw new ErroDeUso(`não consegui rodar ${comando}: ${r.error.message}`);
  return r;
}

function jsonDe(texto, rotulo) {
  try {
    return JSON.parse(texto);
  } catch {
    throw new ErroDeUso(`${rotulo}: resposta que não é JSON`);
  }
}

function lerArquivo(caminho, rotulo) {
  try {
    return readFileSync(resolve(caminho), "utf8");
  } catch (erro) {
    throw new ErroDeUso(`não consegui ler ${rotulo} (${caminho}): ${erro.message}`);
  }
}

// Comentário publicado: marcador + o JSON num bloco. As crases viram \u0060 para o bloco não fechar antes.
export const corpoDoParecer = (p) => `<!-- gm:parecer id=${p.id_parecer} -->\n\`\`\`json\n${JSON.stringify(p, null, 2).replace(/`/g, "\\u0060")}\n\`\`\`\n`;

export function main(argv = process.argv.slice(2)) {
  let saida;
  let codigo = 0;
  try {
    const a = lerArgumentos(argv);
    saida = rodar(a);
    codigo = saida.ok ? 0 : 1;
  } catch (erro) {
    if (!(erro instanceof ErroDeUso)) throw erro;
    process.stderr.write(`portao-pr.mjs: ${erro.message}\n`, () => process.exit(2));
    return;
  }
  process.stdout.write(JSON.stringify(saida) + "\n", () => process.exit(codigo));
}

function rodar(a) {
  const gh = (args) => executar("gh", args, a.cwd);
  const git = gitPadrao(a.cwd);
  const falhas = [];
  const notas = [];
  const condicoes = {};
  const [dono] = a.repo.split("/");

  // Quem pode falar: `--autores`, senão `autores` da política (modos com config), senão o dono do repo.
  let configLida = { config: {}, origem: "nao-lida", nota: null };
  if (a.modo !== "so-comentarios") {
    configLida = a.config ? { config: jsonDe(lerArquivo(a.config, "--config"), "--config"), origem: "arquivo", nota: null } : lerConfig({ cwd: a.cwd });
    if (configLida.nota) notas.push(configLida.nota);
  }
  const autores = autoresPermitidos(a.autores ?? autoresDaConfig(configLida.config), dono);

  // PR (quando existe): head e comentários.
  let pr = null;
  if (a.pr !== null) {
    const r = gh(["pr", "view", a.pr, "--repo", a.repo, "--json", "state,headRefOid,comments"]);
    if (r.status !== 0) throw new ErroDeUso(`gh pr view falhou: ${r.stderr.trim()}`);
    pr = jsonDe(r.stdout, "gh pr view");
    if (typeof pr?.headRefOid !== "string" || pr.headRefOid === "") throw new ErroDeUso("gh pr view: sem headRefOid");
  }
  const comentarios = Array.isArray(pr?.comments) ? pr.comments : [];
  const head = pr?.headRefOid ?? a.head ?? headDoCwd(a.cwd);

  // Pareceres: do disco (antes da PR) ou dos comentários (CI). O `--publicar` lê os dois.
  const doDisco = a.modo === "so-comentarios" ? [] : lerPareceresLocais({ dir: git.dirDePareceres() });
  const doPr = lerPareceresDeComentarios({ comentarios, autores });
  if (doPr.ignorados > 0) notas.push(`${doPr.ignorados} gm:parecer de autor não permitido ignorado(s)`);
  const lidos = [...doDisco, ...doPr.lidos];
  const invalidos = lidos.filter((l) => l.parecer === null);
  const pareceres = lidos.filter((l) => l.parecer !== null).map((l) => l.parecer);
  for (const i of invalidos) notas.push(`parecer ilegível ou fora da forma (${i.origem}): ${i.erros.join("; ")}`);

  // Transição (até a F4c): PR sem nenhum `gm:parecer` segue a regra antiga, o `gm:g4`.
  // Um marcador `gm:parecer` de qualquer autor, mesmo ilegível, tira a PR da regra antiga: senão um parecer
  // malformado (ou de terceiro) rebaixaria o portão para o gm:g4.
  const temMarcador = comentarios.some((c) => typeof c?.body === "string" && c.body.includes("<!-- gm:parecer"));
  const semParecer = lidos.length === 0 && !temMarcador;
  if (semParecer && a.modo === "so-comentarios") return regraAntiga({ a, comentarios, head, notas, falhas, condicoes, autores });
  if (semParecer && a.modo === "local") {
    notas.push("transição: nenhum parecer local; vale a regra antiga (gm:g4) até a F4c");
    return resultado(a, { ok: true, head, rodada: null, condicoes: { transicao: true }, falhas, notas });
  }

  // Papéis exigidos da etapa `codigo` (`seguranca?` só com spec sensível).
  let sensivel = false;
  if (a.spec) sensivel = consultarSensivel({ spec: resolve(a.cwd, a.spec) });
  else if (a.modo !== "so-comentarios") notas.push("sem --spec: `seguranca?` não entra nos papéis exigidos");
  const papeis = a.papeis ?? papeisDaEtapa({ config: configLida.config, etapa: "codigo", sensivel }).papeis;
  if (a.modo === "so-comentarios" && !a.papeis) {
    notas.push(`sem --papeis: valem os padrões do contrato${a.spec ? "" : " (e sem --spec, `seguranca?` fora)"}`);
    if (a.spec && sensivel) papeis.splice(0, papeis.length, ...papeisDaEtapa({ config: {}, etapa: "codigo", sensivel: true }).papeis);
  }

  const rodada = escolherRodada({ pareceres, papeis, head, ehAncestral: git.ehAncestral, diffVazio: git.diffVazio });
  condicoes.pareceres = rodada.ok;
  if (!rodada.ok) falhas.push(...rodada.motivos.map((m) => `pareceres: ${m}`));

  // Tratamento: o arquivo (antes da PR) ou o comentário `gm:g4 rodada=` (depois). O `--publicar` não
  // revalida o que o veredito local já provou para este head.
  if (a.modo === "publicar") {
    /* o veredito local do head é a prova */
  } else if (rodada.rodada) {
    let linhas;
    if (a.modo === "local") {
      if (!a.tratamento && rodada.achados.length > 0) falhas.push("tratamento: há achados e falta --tratamento <arquivo>");
      // O arquivo é o corpo do futuro comentário; se faltar o marcador da rodada, ele entra aqui.
      const corpo = a.tratamento ? lerArquivo(a.tratamento, "--tratamento") : "";
      const marcado = corpo.includes(`gm:g4 rodada=${rodada.rodada}`) ? corpo : `<!-- gm:g4 rodada=${rodada.rodada} -->\n${corpo}`;
      linhas = lerTratamento({ comentarios: [{ author: { login: [...autores][0] }, authorAssociation: "OWNER", body: marcado }], rodada: rodada.rodada, autores }).linhas;
    } else {
      const t = lerTratamento({ comentarios, rodada: rodada.rodada, autores });
      linhas = t.linhas;
      if (t.ignorados > 0) notas.push(`${t.ignorados} gm:g4 de autor não permitido ignorado(s)`);
    }
    const ctx = contexto({ a, gh, git, pareceres, head, notas });
    const t = validarTratamento({ achados: rodada.achados, linhas, ctx });
    condicoes.tratamento = t.ok && !falhas.some((f) => f.startsWith("tratamento:"));
    for (const p of t.pendentes) falhas.push(`tratamento: ${p.id}: ${p.motivo}`);
    if (rodada.achados.length === 0) notas.push("nenhum achado na rodada");
  } else condicoes.tratamento = false;

  // QA (R5/R6): só na máquina. O CI não confere (E4).
  if (a.modo === "publicar") {
    /* idem */
  } else if (a.modo === "so-comentarios") notas.push("QA e falas ficam fora do check do CI (moram na máquina): conferidos no --local e no merge");
  else {
    const qa = qaDaConfig(configLida.config);
    const criterios = a.criterios ? jsonDe(lerArquivo(a.criterios, "--criterios"), "--criterios") : null;
    const r = avaliarQa({ criterios, head, qa, falas: lerFalas({ caminho: caminhoDoLogDeFalas() }), base: a.cwd });
    condicoes.qa = r.ok;
    if (r.nota) notas.push(r.nota);
    falhas.push(...r.motivos.map((m) => `qa: ${m}`));
  }

  const ok = falhas.length === 0;
  const saida = { ok, head, rodada: rodada.rodada, condicoes, falhas, notas };

  if (a.modo === "local") {
    const dir = join(dirname(git.dirDePareceres()), "vereditos");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, `${head}.json`), JSON.stringify({ ...saida, modo: "local", ts: new Date().toISOString() }) + "\n");
  }
  if (a.modo === "publicar") return { modo: "publicar", ...publicar({ a, gh, git, ok, saida, rodada, pareceres, comentarios, autores }) };
  return resultado(a, saida);
}

const resultado = (a, saida) => ({ modo: a.modo, ...saida });

function headDoCwd(cwd) {
  const r = executar("git", ["rev-parse", "HEAD"], cwd);
  if (r.status !== 0) throw new ErroDeUso(`git rev-parse HEAD falhou: ${r.stderr.trim()}`);
  return r.stdout.trim();
}

// Consultas externas do R3, ligadas ao git e ao gh de verdade.
function contexto({ a, gh, git, pareceres, head, notas }) {
  const porId = new Map(pareceres.map((p) => [p.id_parecer, p]));
  // Sem a base remota o "fora da dev" não se prova: recusa em vez de aceitar em silêncio.
  if (executar("git", ["rev-parse", "--verify", "--quiet", `origin/${a.base}`], a.cwd).status !== 0) {
    throw new ErroDeUso(`origin/${a.base} não existe neste clone (rode git fetch origin; no CI, fetch-depth: 0)`);
  }
  return {
    ehAncestralDoHead: (sha) => git.ehAncestral(sha, head),
    estaNaBase: (sha) => git.ehAncestral(sha, `origin/${a.base}`),
    parecer: (id) => porId.get(id) ?? null,
    card: (n) => {
      const r = gh(["issue", "view", String(n), "--repo", a.repo, "--json", "state,body,comments"]);
      if (r.status !== 0) return null;
      const issue = jsonDe(r.stdout, "gh issue view");
      const textos = [issue.body ?? "", ...(Array.isArray(issue.comments) ? issue.comments.map((c) => c?.body ?? "") : [])].join("\n");
      let citaPr;
      if (a.pr === null) {
        citaPr = true; // a PR ainda não existe: a citação é conferida no --publicar e no merge
        if (!notas.some((n2) => n2.startsWith("card #"))) notas.push("card #n: a citação da PR só pode ser conferida depois de aberta (--publicar e merge)");
      } else citaPr = new RegExp(`(?:#|/pull/)${a.pr}(?![0-9])`).test(textos);
      return { estado: issue.state, citaPr };
    },
  };
}

// A regra antiga (transição): o `gm:g4` do último comentário permitido, com tratamento e Head final no head.
function regraAntiga({ a, comentarios, head, notas, falhas, condicoes, autores }) {
  notas.push("transição: nenhum gm:parecer na PR; vale a regra antiga (gm:g4) até a F4c");
  const permitidos = comentarios.filter((c) => autores.has(String(c?.author?.login ?? "").toLowerCase()));
  const g4 = lerG4(permitidos);
  condicoes.transicao = true;
  if (g4 === null) falhas.push("g4: a PR não tem comentário gm:g4 de autor permitido");
  else if (g4.semTratamento.length > 0) falhas.push(`g4: achado sem tratamento: ${g4.semTratamento.join("; ")}`);
  else if (!(typeof g4.headFinal === "string" && g4.headFinal.length >= 7 && head.startsWith(g4.headFinal))) falhas.push(`g4: Head final (${g4.headFinal ?? "ausente"}) não é o head atual`);
  condicoes.g4 = falhas.length === 0;
  return resultado(a, { ok: falhas.length === 0, head, rodada: null, condicoes, falhas, notas });
}

// `--publicar`: o veredito local do head da PR precisa estar verde; publica o que ainda não está na PR.
function publicar({ a, gh, git, ok, saida, rodada, pareceres, comentarios, autores }) {
  const vereditoPath = join(dirname(git.dirDePareceres()), "vereditos", `${saida.head}.json`);
  let veredito = null;
  try {
    veredito = JSON.parse(readFileSync(vereditoPath, "utf8"));
  } catch {
    /* sem veredito */
  }
  const falhas = [...saida.falhas];
  if (!veredito) falhas.push(`veredito local: nenhum veredito para o head ${saida.head.slice(0, 9)} (rode --local nesse sha)`);
  else if (veredito.head !== saida.head || veredito.ok !== true) falhas.push("veredito local: o do head da PR não está verde");
  if (falhas.length > 0 || !ok) return { ...saida, ok: false, falhas, publicados: [] };

  const jaPublicados = new Set(lerPareceresDeComentarios({ comentarios, autores }).lidos.map((l) => l.parecer?.id_parecer).filter(Boolean));
  const publicados = [];
  const dir = join(dirname(git.dirDePareceres()), "publicacao");
  mkdirSync(dir, { recursive: true });
  for (const p of pareceres.filter((x) => x.rodada === rodada.rodada)) {
    if (jaPublicados.has(p.id_parecer)) continue;
    const corpo = corpoDoParecer(p);
    if (corpo.length > LIMITE_COMENTARIO) throw new ErroDeUso(`parecer ${p.id_parecer} grande demais para um comentário (${corpo.length} caracteres)`);
    const arquivo = join(dir, `${p.papel}.md`);
    writeFileSync(arquivo, corpo);
    const r = gh(["pr", "comment", a.pr, "--repo", a.repo, "--body-file", arquivo]);
    if (r.status !== 0) throw new ErroDeUso(`gh pr comment falhou: ${r.stderr.trim()}`);
    publicados.push(p.id_parecer);
  }
  return { ...saida, publicados };
}

function ehPontoDeEntrada() {
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (ehPontoDeEntrada()) main();
