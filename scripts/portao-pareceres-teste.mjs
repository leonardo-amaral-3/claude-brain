#!/usr/bin/env node
// Testa skills/_esteira/lib/pareceres.mjs e portao-config.mjs (F2 do #113) sem rede e sem framework.
// Git e disco entram por funções injetadas; um bloco usa git de verdade, só em diretório temporário.
// Uso: node scripts/portao-pareceres-teste.mjs
// Sai 0 se todos os cenários passam, 1 se algum falha.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const aqui = dirname(fileURLToPath(import.meta.url));
const lib = join(aqui, "..", "plugins", "gm", "skills", "_esteira", "lib");
const { errosDoParecer, escolherRodada, lerPareceresDeComentarios, lerPareceresLocais, gitPadrao } = await import(join(lib, "pareceres.mjs"));
const { lerConfig, papeisDaEtapa, qaDaConfig, autoresDaConfig, PADRAO_POR_ETAPA } = await import(join(lib, "portao-config.mjs"));
const { autoresPermitidos } = await import(join(lib, "tratamento.mjs"));

let falhas = 0;
function afirmar(ok, msg) {
  console.log(`  ${ok ? "ok  " : "FALHA"} ${msg}`);
  if (!ok) falhas++;
}

const HEAD = "aaaaaaa1111111";
const ANTIGO = "bbbbbbb2222222";
const R1 = "codigo-111111111111-20261202T090000";
const R2 = "codigo-222222222222-20261202T100000";
const parecer = (rodada, papel, extra = {}) => ({
  versao: 1, rodada, id_parecer: `${rodada}/${papel}`, papel, etapa: "codigo", executor: "claude", executor_pedido: "claude",
  modelo: "m", head_revisado: HEAD, estado: "ok", motivo: null, envio_sha256: null,
  achados: [{ id: `${rodada}/${papel}-1`, severidade: "alta", arquivo: "a.mjs", linha: 1, titulo: "t", evidencia: "e", sugestao: "s" }],
  divergencias: [], resumo: "r", ms: 1, ...extra,
});
const git = { ehAncestral: (de) => de === ANTIGO, diffVazio: (de) => de === ANTIGO };
const escolher = (pareceres, extra = {}) => escolherRodada({ pareceres, papeis: ["revisor", "arquiteto"], head: HEAD, ...git, ...extra });
const completa = (r) => [parecer(r, "revisor"), parecer(r, "arquiteto")];

console.log("forma do parecer v1");
afirmar(errosDoParecer(parecer(R1, "revisor")).length === 0, "parecer completo é válido");
afirmar(errosDoParecer({ ...parecer(R1, "revisor"), versao: 2 }).length > 0, "versao diferente de 1 é recusada");
afirmar(errosDoParecer({ ...parecer(R1, "revisor"), id_parecer: "revisor" }).length > 0, "id_parecer sem a rodada (id incompleto) é recusado");
afirmar(errosDoParecer({ ...parecer(R1, "revisor"), modelo: "" }).length > 0, "sem modelo é recusado");
afirmar(errosDoParecer({ ...parecer(R1, "revisor"), achados: [{ id: "x-1", severidade: "alta", titulo: "t" }] }).some((m) => /id incompleto/.test(m)), "achado com id incompleto é recusado");
afirmar(errosDoParecer("texto").length > 0 && errosDoParecer(null).length > 0, "JSON fora da forma é recusado");
{
  const comPapel = (papel) => ({ ...parecer(R1, "revisor"), papel, id_parecer: `${R1}/${papel}`, achados: [] });
  afirmar(errosDoParecer(comPapel("../../x")).some((m) => /papel fora/.test(m)), "papel com ../ é recusado (vira nome de arquivo no --publicar)");
  afirmar(errosDoParecer({ ...parecer("../r", "revisor"), achados: [] }).some((m) => /rodada fora/.test(m)), "rodada com ../ é recusada");
  afirmar(errosDoParecer(parecer(R1, "revisor", { head_revisado: "--output=/tmp/x" })).some((m) => /head_revisado/.test(m)), "head_revisado que não é sha (opção do git) é recusado");
  afirmar(errosDoParecer(parecer(R1, "revisor", { head_revisado: "origin/dev" })).some((m) => /head_revisado/.test(m)), "head_revisado com nome de ref é recusado");
  afirmar(errosDoParecer(parecer(R1, "revisor", { head_revisado: null })).some((m) => /ok de codigo sem head_revisado/.test(m)), "parecer ok de codigo sem head_revisado é recusado");
  afirmar(errosDoParecer(parecer(R1, "revisor", { head_revisado: null, estado: "falhou" })).length === 0, "parecer que falhou pode vir sem head");
  afirmar(errosDoParecer({ ...parecer("spec-feature-111111111111-20261202T090000", "produto", { head_revisado: null, etapa: "spec-feature" }), achados: [] }).length === 0, "parecer ok de spec (range null) continua válido sem head");
  // #177: a rodada delta leva o sha resolvido da base do range.
  const RD = "codigo-delta-111111111111-20261204T090000";
  const delta = (range) => parecer(RD, "revisor", { etapa: "codigo-delta", range });
  afirmar(errosDoParecer(delta({ base: "abc", head: "HEAD", base_sha: ANTIGO })).length === 0, "codigo-delta com range.base_sha é válido");
  afirmar(errosDoParecer(delta({ base: "abc", head: "HEAD" })).some((m) => /codigo-delta sem range.base_sha/.test(m)), "codigo-delta sem range.base_sha é recusado");
  afirmar(errosDoParecer(delta(null)).some((m) => /base_sha/.test(m)) && errosDoParecer(delta({ base_sha: "--x" })).some((m) => /base_sha/.test(m)), "codigo-delta sem range, ou com base_sha que não é sha, é recusado");
  afirmar(errosDoParecer(parecer(RD, "revisor", { etapa: "codigo-delta", range: { base_sha: ANTIGO }, head_revisado: null })).some((m) => /ok de codigo-delta sem head_revisado/.test(m)), "parecer ok de codigo-delta sem head_revisado é recusado");
  afirmar(errosDoParecer(parecer(R1, "revisor")).length === 0, "parecer codigo (inteira) segue sem exigir base_sha");
}

console.log("origens");
{
  const arvore = { "/p": [R1, R2], [`/p/${R1}`]: ["revisor.json", "leia-me.txt"], [`/p/${R2}`]: ["arquiteto.json"] };
  const arquivos = { [`/p/${R1}/revisor.json`]: JSON.stringify(parecer(R1, "revisor")), [`/p/${R2}/arquiteto.json`]: "{quebrado" };
  const lidos = lerPareceresLocais({ dir: "/p", listar: (d) => { if (!arvore[d]) throw new Error("nada"); return arvore[d]; }, ler: (f) => arquivos[f] });
  afirmar(lidos.length === 2 && lidos[0].parecer?.papel === "revisor", "lê <rodada>/<papel>.json e ignora o que não é .json");
  afirmar(lidos[1].parecer === null && /ilegível/.test(lidos[1].erros[0]), "JSON quebrado entra como inválido, não some");
  afirmar(lerPareceresLocais({ dir: "/nao", listar: () => { throw new Error("x"); } }).length === 0, "pasta inexistente = nenhum parecer local");

  const autores = autoresPermitidos(["dono"]);
  const c = (login, assoc, p) => ({ author: { login }, authorAssociation: assoc, body: `<!-- gm:parecer id=${p.id_parecer} -->\n\`\`\`json\n${JSON.stringify(p)}\n\`\`\`` });
  const bom = parecer(R1, "revisor");
  const r = lerPareceresDeComentarios({ comentarios: [c("dono", "OWNER", bom), c("intruso", "NONE", parecer(R1, "arquiteto"))], autores });
  afirmar(r.lidos.length === 1 && r.lidos[0].parecer?.id_parecer === `${R1}/revisor`, "gm:parecer de autor permitido é lido");
  afirmar(r.ignorados === 1, "gm:parecer de autor não permitido é ignorado (e contado)");
  const trocado = lerPareceresDeComentarios({ comentarios: [{ ...c("dono", "OWNER", bom), body: `<!-- gm:parecer id=${R1}/seguranca -->\n\`\`\`json\n${JSON.stringify(bom)}\n\`\`\`` }], autores });
  afirmar(trocado.lidos[0].parecer === null, "marcador que não bate com o id do JSON é recusado");
}

console.log("escolha da rodada");
{
  const ok = escolher(completa(R1));
  afirmar(ok.ok && ok.rodada === R1 && ok.achados.length === 2 && ok.achados[0].papel === "revisor", "rodada completa no head: vale, e devolve os achados com o papel");
  afirmar(!escolher([parecer(R1, "revisor")]).ok && escolher([parecer(R1, "revisor")]).faltando[0] === "arquiteto", "papel faltando na rodada recusa e diz qual");
  const falhou = escolher([parecer(R1, "revisor"), parecer(R1, "arquiteto", { estado: "falhou", achados: [] })]);
  afirmar(!falhou.ok && falhou.falhos[0] === "arquiteto", "parecer `falhou` nunca vale como sem achados");
  const maisNova = escolher([...completa(R1), parecer(R2, "revisor")]);
  afirmar(!maisNova.ok && maisNova.rodada === R2, "a rodada mais nova vale; a antiga completa não a salva");
  const ancestral = escolher(completa(R1).map((p) => ({ ...p, head_revisado: ANTIGO })));
  afirmar(ancestral.ok, "head_revisado ancestral com diff vazio é aceito");
  const comDiff = escolher(completa(R1).map((p) => ({ ...p, head_revisado: ANTIGO })), { diffVazio: () => false });
  afirmar(!comDiff.ok && /nenhuma rodada/.test(comDiff.motivos[0]), "head_revisado ancestral com diff não vazio é recusado");
  const outro = escolher(completa(R1).map((p) => ({ ...p, head_revisado: "ccccccc3333333" })));
  afirmar(!outro.ok, "head_revisado que não é ancestral é recusado");
  afirmar(!escolher([]).ok && /nenhum parecer/.test(escolher([]).motivos[0]), "sem nenhum parecer da etapa recusa");
  afirmar(!escolher(completa(R1).map((p) => ({ ...p, etapa: "plano" }))).ok, "parecer de outra etapa não conta para `codigo`");
  const dup = escolher([...completa(R1), ...completa(R1)]);
  afirmar(dup.ok && dup.achados.length === 2, "o mesmo parecer nas duas origens conta uma vez");
  const extra = escolher([...completa(R1), parecer(R1, "seguranca")]);
  afirmar(extra.ok && extra.achados.length === 3, "parecer ok de papel a mais não tem o achado ignorado");
  afirmar(ok.cadeia.map((e) => e.rodada).join() === R1, "rodada inteira: a cadeia é só ela");
  // #177: `codigo` conta também as rodadas `codigo-delta`; o código antigo, que filtrava só `codigo`, as ignorava.
  const RD = "codigo-delta-333333333333-20261202T110000";
  const deltas = completa(RD).map((p) => ({ ...p, etapa: "codigo-delta", range: { base_sha: ANTIGO } }));
  const comDelta = escolher([...completa(R1).map((p) => ({ ...p, head_revisado: ANTIGO })), ...deltas], { diffVazio: () => false, base: "origin/dev" });
  afirmar(comDelta.ok && comDelta.rodada === RD && comDelta.cadeia.map((e) => e.rodada).join() === `${RD},${R1}`, "etapa codigo escolhe a delta mais nova e fecha a cadeia até a inteira");
  afirmar(!escolher(deltas, { etapa: "codigo-delta", base: "origin/dev" }).ok, "delta sozinha, pedida pela própria etapa, também exige cadeia");
}

console.log("config do portão");
{
  const semCli = lerConfig({ cwd: "/x", existe: () => false });
  afirmar(semCli.origem === "padrao-do-contrato" && /não existe/.test(semCli.nota), "sem o resolvedor da config, cai no padrão e diz isso na saída");
  const quebrada = lerConfig({ cwd: "/x", existe: () => true, executar: () => ({ status: 1, stdout: "", stderr: "erro: sem preset não há painel\n" }) });
  afirmar(quebrada.origem === "padrao-do-contrato" && /sem preset/.test(quebrada.nota), "resolvedor que sai com erro cai no padrão, com o motivo dele na nota");
  const lixo = lerConfig({ cwd: "/x", existe: () => true, executar: () => ({ status: 0, stdout: "oi", stderr: "" }) });
  afirmar(lixo.origem === "padrao-do-contrato", "resolvedor que não responde JSON cai no padrão");
  let chamada = null;
  const multilinha = JSON.stringify({ cwd: "/x", painel: { por_etapa: { codigo: ["revisor"] } }, autores: ["u"] }, null, 2);
  const viva = lerConfig({ cwd: "/x", repo: "o/r", cli: "/r.cjs", existe: () => true, executar: (cmd, args) => ((chamada = args), { status: 0, stdout: multilinha, stderr: "" }) });
  afirmar(chamada.join(" ") === "/r.cjs painel --cwd /x --repo o/r", "pede ao resolvedor o modo `painel`, com --cwd e --repo (não o painel.mjs sem etapa)");
  afirmar(viva.origem === "painel" && papeisDaEtapa({ config: viva.config, sensivel: false }).papeis[0] === "revisor", "JSON indentado em várias linhas: a config dele vale");
  afirmar(autoresDaConfig(viva.config)[0] === "u" && autoresDaConfig({}) === null, "`autores` da política; ausente → o chamador usa o dono");
  lerConfig({ cwd: "/x", cli: "/r.cjs", existe: () => true, executar: (cmd, args) => ((chamada = args), { status: 0, stdout: "{}", stderr: "" }) });
  afirmar(!chamada.includes("--repo"), "sem repo, não passa --repo (o resolvedor usa o origin do cwd)");

  // O resolvedor de verdade (o do repo), com um arquivo de workspaces temporário.
  const tmp = mkdtempSync(join(tmpdir(), "portao-config-"));
  const wsArq = join(tmp, "workspaces.json");
  const antes = process.env.BRAIN_WORKSPACES;
  try {
    mkdirSync(join(tmp, "ws", "repo"), { recursive: true });
    process.env.BRAIN_WORKSPACES = wsArq;
    writeFileSync(wsArq, JSON.stringify({ workspaces: [{ nome: "t", prefixo: join(tmp, "ws"), autores: ["Pessoa-A"] }] }));
    const real = lerConfig({ cwd: join(tmp, "ws", "repo"), repo: "Org/r" });
    afirmar(real.origem === "painel" && real.config.autores?.join() === "Pessoa-A", "resolvedor real: os `autores` declarados no workspace chegam ao portão");
    const permitidos = autoresPermitidos(autoresDaConfig(real.config), "Org");
    afirmar(permitidos.has("pessoa-a") && !permitidos.has("org") && !permitidos.has("intruso"), "autor configurado passa; o dono (org) e quem é de fora, não");
    afirmar(Array.isArray(real.config.painel?.por_etapa?.codigo) && real.config.painel.por_etapa.codigo.length > 0, "resolvedor real: os papéis da etapa vêm da config");
    writeFileSync(wsArq, JSON.stringify({ workspaces: [{ nome: "t", prefixo: join(tmp, "ws") }] }));
    const semAutores = lerConfig({ cwd: join(tmp, "ws", "repo"), repo: "Org/r" });
    afirmar(semAutores.origem === "painel" && semAutores.config.autores?.join() === "Org", "sem `autores` declarados, o resolvedor devolve o dono do repo");
  } finally {
    if (antes === undefined) delete process.env.BRAIN_WORKSPACES;
    else process.env.BRAIN_WORKSPACES = antes;
    rmSync(tmp, { recursive: true, force: true });
  }

  const padrao = papeisDaEtapa({ config: {}, sensivel: false });
  afirmar(padrao.papeis.join() === "revisor,arquiteto" && padrao.doPadrao, "config ausente cai no padrão do contrato (sem o `seguranca?`)");
  afirmar(papeisDaEtapa({ config: {}, sensivel: true }).papeis.join() === "revisor,arquiteto,seguranca", "`seguranca?` entra só quando a spec é sensível");
  afirmar(papeisDaEtapa({ config: { painel: { por_etapa: { codigo: [] } } }, sensivel: false }).papeis.length > 0, "lista vazia na config nunca vira papéis vazios");
  afirmar(PADRAO_POR_ETAPA.codigo.includes("seguranca?"), "o padrão é o do contrato");
  afirmar(qaDaConfig({}) === null && qaDaConfig({ qa: { superficie: "cli" } }).evidencia === "local", "`qa` sem superfície não se aplica; evidência padrão é local");
}

console.log("git de verdade (diretório temporário)");
{
  const raiz = mkdtempSync(join(tmpdir(), "portao-pareceres-"));
  try {
    const env = { PATH: process.env.PATH, HOME: raiz, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t", GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" };
    const g = (...a) => { const r = spawnSync("git", a, { cwd: raiz, encoding: "utf8", env }); if (r.status !== 0) throw new Error(r.stderr); return r.stdout.trim(); };
    g("init", "-q", "-b", "dev");
    writeFileSync(join(raiz, "a.txt"), "1\n"); g("add", "-A"); g("commit", "-q", "-m", "a");
    const c1 = g("rev-parse", "HEAD");
    g("commit", "-q", "--allow-empty", "-m", "vazio");
    const c2 = g("rev-parse", "HEAD");
    writeFileSync(join(raiz, "a.txt"), "2\n"); g("add", "-A"); g("commit", "-q", "-m", "muda");
    const c3 = g("rev-parse", "HEAD");
    const gp = gitPadrao(raiz);
    afirmar(gp.ehAncestral(c1, c3) && !gp.ehAncestral(c3, c1), "ehAncestral usa o git");
    afirmar(gp.diffVazio(c1, c2) && !gp.diffVazio(c1, c3), "diffVazio: commit vazio não muda a árvore, commit com mudança muda");
    mkdirSync(join(raiz, ".git", "esteira"), { recursive: true });
    afirmar(gp.dirDePareceres() === join(raiz, ".git", "esteira", "pareceres"), "os pareceres moram no git-common-dir, fora da árvore");
  } finally {
    rmSync(raiz, { recursive: true, force: true });
  }
}

console.log(falhas === 0 ? "\ntudo certo" : `\n${falhas} falha(s)`);
process.exit(falhas === 0 ? 0 : 1);
