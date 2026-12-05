#!/usr/bin/env node
// Testa skills/_esteira/portao-pr.mjs (F2 do #113) sem rede e sem framework: repositório temporário com
// `origin` bare e um `gh` falso COM ESTADO (os comentários da PR) na frente do PATH. Nunca o `gh` de
// verdade, e nada fora de diretório temporário; o CLAUDE_CONFIG_DIR é sempre temporário.
// Uso: node scripts/portao-pr-teste.mjs
// Sai 0 se todos os cenários passam, 1 se algum falha.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const aqui = dirname(fileURLToPath(import.meta.url));
const script = join(aqui, "..", "plugins", "gm", "skills", "_esteira", "portao-pr.mjs");

let falhas = 0;
function afirmar(ok, msg) {
  console.log(`  ${ok ? "ok  " : "FALHA"} ${msg}`);
  if (!ok) falhas++;
}
const sha = (t) => createHash("sha256").update(t).digest("hex");

// O `gh` falso: o estado inteiro mora em $GH_FALSO (JSON). `pr comment` acrescenta um comentário do login
// (`e.login`, padrão `dono`) com `url` (id numérico) e `createdAt` de um relógio no estado; `api user` devolve
// o login; `api -X PATCH repos/<r>/issues/comments/<id> -F body=@<arq>` troca o corpo, anota em `e.patches` e
// devolve o JSON do REST com `updated_at` do relógio (sem ele com `e.patchSemData`), marca o comentário com
// `includesCreatedEdit` e guarda a data em `e.editados`, que `api repos/<r>/issues/comments/<id> --jq .updated_at`
// devolve (`e.editadoErro` → sai 1). `e.prViewOk` (número) → o
// `pr view` responde essa quantidade de vezes e depois sai 1.
// `run list` lê `e.runs`, uma lista de estados sucessivos (cada chamada consome o primeiro enquanto houver mais
// de um); `e.runsErro` (true → o 404 de workflow inexistente; texto → esse stderr) sai 1. `run rerun <id>`
// acrescenta o id a `e.reruns` (`e.rerunErro` → sai 1).
const GH_FALSO = `#!/usr/bin/env node
const fs = require("node:fs");
const f = process.env.GH_FALSO;
const e = JSON.parse(fs.readFileSync(f, "utf8"));
const args = process.argv.slice(2);
fs.appendFileSync(f + ".chamadas", args.join(" ") + "\\n");
const [grupo, acao, id] = args;
if (grupo === "pr" && acao === "view") {
  if (typeof e.prViewOk === "number") {
    if (e.prViewOk <= 0) { process.stderr.write("HTTP 502: Bad Gateway\\n"); process.exit(1); }
    e.prViewOk -= 1; fs.writeFileSync(f, JSON.stringify(e));
  }
  process.stdout.write(JSON.stringify(e.pr)); process.exit(0);
}
if (grupo === "issue" && acao === "view") {
  const i = e.issues[id];
  if (!i) { process.stderr.write("not found\\n"); process.exit(1); }
  process.stdout.write(JSON.stringify(i)); process.exit(0);
}
if (grupo === "pr" && acao === "comment") {
  const corpo = fs.readFileSync(args[args.indexOf("--body-file") + 1], "utf8");
  e.relogio = (e.relogio ?? 0) + 1;
  e.pr.comments.push({ author: { login: e.login ?? "dono" }, authorAssociation: "OWNER", body: corpo,
    url: "https://github.com/o/r/pull/7#issuecomment-" + (1000 + e.relogio), createdAt: new Date(Date.UTC(2026, 11, 3, 12, 0, e.relogio)).toISOString() });
  fs.writeFileSync(f, JSON.stringify(e)); process.exit(0);
}
if (grupo === "api" && acao === "user") { process.stdout.write((e.login ?? "dono") + "\\n"); process.exit(0); }
if (grupo === "api" && acao === "-X" && id === "PATCH") {
  const m = args[3].match(/^repos\\/[^/]+\\/[^/]+\\/issues\\/comments\\/(\\d+)$/);
  const campo = args[args.indexOf("-F") + 1];
  const c = m && e.pr.comments.find((x) => String(x.url ?? "").endsWith("#issuecomment-" + m[1]));
  if (!c || !campo.startsWith("body=@")) { process.stderr.write("HTTP 404: Not Found\\n"); process.exit(1); }
  c.body = fs.readFileSync(campo.slice("body=@".length), "utf8");
  (e.patches = e.patches ?? []).push(m[1]);
  e.relogio = (e.relogio ?? 0) + 1;
  const editado = new Date(Date.UTC(2026, 11, 3, 12, 0, e.relogio)).toISOString();
  c.includesCreatedEdit = true;
  (e.editados = e.editados ?? {})[m[1]] = editado;
  fs.writeFileSync(f, JSON.stringify(e));
  process.stdout.write(JSON.stringify({ id: Number(m[1]), body: c.body, created_at: c.createdAt, updated_at: e.patchSemData ? undefined : editado }));
  process.exit(0);
}
if (grupo === "api" && /^repos\\/[^/]+\\/[^/]+\\/issues\\/comments\\/\\d+$/.test(acao) && id === "--jq") {
  if (e.editadoErro) { process.stderr.write(e.editadoErro + "\\n"); process.exit(1); }
  const n = acao.split("/").at(-1);
  if (!(e.editados ?? {})[n]) { process.stderr.write("HTTP 404: Not Found\\n"); process.exit(1); }
  process.stdout.write(e.editados[n] + "\\n"); process.exit(0);
}
if (grupo === "run" && acao === "list") {
  if (e.runsLixo) { process.stdout.write("<html>not json</html>"); process.exit(0); }
  if (e.runsErro) { process.stderr.write((e.runsErro === true ? "HTTP 404: workflow portao.yml not found on the default branch" : e.runsErro) + "\\n"); process.exit(1); }
  const runs = e.runs ?? [[]];
  const atual = runs[0] ?? [];
  if (runs.length > 1) { runs.shift(); e.runs = runs; fs.writeFileSync(f, JSON.stringify(e)); }
  process.stdout.write(JSON.stringify(atual)); process.exit(0);
}
if (grupo === "run" && acao === "rerun") {
  if (e.rerunErro) { process.stderr.write(e.rerunErro + "\\n"); process.exit(1); }
  (e.reruns = e.reruns ?? []).push(Number(id));
  fs.writeFileSync(f, JSON.stringify(e)); process.exit(0);
}
process.stderr.write("gh falso: comando não previsto: " + args.join(" ") + "\\n"); process.exit(64);
`;

const raiz = mkdtempSync(join(tmpdir(), "portao-pr-"));
try {
  const bin = join(raiz, "bin");
  mkdirSync(bin);
  writeFileSync(join(bin, "gh"), GH_FALSO);
  chmodSync(join(bin, "gh"), 0o755);
  const casa = join(raiz, "claude-home"); // CLAUDE_CONFIG_DIR: o portão local lê as falas daqui
  const ambienteGit = { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t", GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" };
  const git = (cwd, ...args) => {
    const r = spawnSync("git", args, { cwd, encoding: "utf8", env: { PATH: process.env.PATH, HOME: raiz, ...ambienteGit } });
    if (r.status !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr}`);
    return r.stdout.trim();
  };
  const origin = join(raiz, "origin.git");
  const clone = join(raiz, "clone");
  git(raiz, "init", "-q", "--bare", "-b", "dev", origin);
  git(raiz, "clone", "-q", origin, clone);
  const commitar = (arquivo, texto) => {
    writeFileSync(join(clone, arquivo), texto);
    git(clone, "add", "-A");
    git(clone, "commit", "-q", "-m", arquivo);
    return git(clone, "rev-parse", "HEAD");
  };
  git(clone, "checkout", "-q", "-b", "dev");
  commitar("base.txt", "base\n");
  git(clone, "push", "-q", "origin", "dev");
  git(clone, "checkout", "-q", "-b", "feat/117-x");
  const correcao = commitar("correcao.txt", "corrige\n");
  const head = commitar("feature.txt", "feature\n");

  const comum = join(clone, ".git", "esteira");
  const RODADA = "codigo-aaaaaaaaaaaa-20261202T100000";
  const parecer = (papel, headRevisado, achados = []) => ({
    versao: 1, rodada: RODADA, id_parecer: `${RODADA}/${papel}`, papel, etapa: "codigo", executor: "claude", executor_pedido: "claude",
    modelo: "m", head_revisado: headRevisado, estado: "ok", motivo: null, envio_sha256: null, divergencias: [], resumo: "r", ms: 1,
    achados: achados.map((a, i) => ({ id: `${RODADA}/${papel}-${i + 1}`, severidade: a, arquivo: "feature.txt", linha: 1, titulo: "t", evidencia: "e", sugestao: "s" })),
  });
  const gravarPareceres = (headRevisado, achadosRevisor = ["media"]) => {
    rmSync(join(comum, "pareceres"), { recursive: true, force: true });
    for (const p of [parecer("revisor", headRevisado, achadosRevisor), parecer("arquiteto", headRevisado)]) {
      mkdirSync(join(comum, "pareceres", RODADA), { recursive: true });
      writeFileSync(join(comum, "pareceres", RODADA, `${p.papel}.json`), JSON.stringify(p));
    }
  };
  const tratamentoArq = join(raiz, "tratamento.md");
  const corpoG4 = (linhas) => `<!-- gm:g4 rodada=${RODADA} -->\n${linhas}\n`;
  const A1 = `${RODADA}/revisor-1`;

  const estado = join(raiz, "estado.json");
  // Sem `runs`, o `run list` do falso devolve a lista vazia (`sem-execucao`): o check não muda o que o caso testa.
  const novoEstado = (extra = {}) => writeFileSync(estado, JSON.stringify({ pr: { state: "OPEN", headRefOid: head, headRefName: "feat/117-x", comments: [], ...extra.pr }, issues: extra.issues ?? {}, runs: extra.runs ?? [[]], ...(extra.runsErro ? { runsErro: extra.runsErro } : {}), ...(extra.rerunErro ? { rerunErro: extra.rerunErro } : {}), ...(extra.login ? { login: extra.login } : {}), ...(extra.prViewOk !== undefined ? { prViewOk: extra.prViewOk } : {}) }));
  const lerEstado = () => JSON.parse(readFileSync(estado, "utf8"));
  const rodar = (args, env = {}) => {
    const r = spawnSync(process.execPath, [script, ...args], { cwd: clone, encoding: "utf8", timeout: 60000, env: { PATH: `${bin}:${process.env.PATH}`, HOME: raiz, GH_FALSO: estado, CLAUDE_CONFIG_DIR: casa, ...ambienteGit, ...env } });
    let saida = null;
    try { saida = JSON.parse(r.stdout.trim().split("\n").at(-1)); } catch { /* fica null */ }
    return { r, saida };
  };
  const cfgPath = join(raiz, "config.json");
  writeFileSync(cfgPath, JSON.stringify({ autores: ["dono"] }));
  const base = ["--repo", "o/r", "--base", "dev", "--config", cfgPath];
  const local = (extra = []) => rodar(["--local", ...base, ...extra]);
  // O registro do head (#154), montado à mão: o que o `qa.mjs` grava em <git-common-dir>/esteira/qa/<card>/<head>.json.
  const gravarRegistro = (dirGit, { card, head: h, base: b, criterios, extra = {} }) => {
    const dir = join(dirGit, "esteira", "qa", String(card));
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, `${h}.json`), JSON.stringify({ versao: 1, card, head: h, base: b, criterios_sha256: null, atualizado: "2026-12-03T00:00:00.000Z", criterios, ...extra }));
  };
  const verificado = (k, h, arquivo, conteudo) => ({ k, texto: `critério ${k}`, estado: "verificado", motivo: null, evidencia: { head: h, arquivos: [arquivo], sha256: [sha(conteudo)], executor: "cli" } });

  console.log("--local");
  {
    novoEstado();
    gravarPareceres(head);
    writeFileSync(tratamentoArq, `${A1}: corrigido em ${correcao.slice(0, 9)}\n`);
    const ok = local(["--tratamento", tratamentoArq]);
    afirmar(ok.r.status === 0 && ok.saida?.ok === true && ok.saida.rodada === RODADA && ok.saida.condicoes.pareceres && ok.saida.condicoes.tratamento, "pareceres no head e achado corrigido por sha da branch → verde (código 0)");
    afirmar(existsSync(join(comum, "vereditos", `${head}.json`)), "grava o veredito, preso ao sha, em <git-common-dir>/esteira/, fora da árvore");
    afirmar(git(clone, "status", "--porcelain") === "", "a árvore de trabalho não mudou (o veredito e os pareceres ficam no git-common-dir)");
    const sem = local();
    afirmar(sem.r.status === 1 && sem.saida.falhas.some((f) => f.includes("falta --tratamento")), "achado sem tratamento → recusa (código 1) com o motivo");
    writeFileSync(tratamentoArq, `${A1}: corrigido em ${"1".repeat(9)}\n`);
    afirmar(local(["--tratamento", tratamentoArq]).r.status === 1, "sha que não é da branch → recusa");
    writeFileSync(tratamentoArq, `${A1}: aceito: isso não vale para media\n`);
    afirmar(local(["--tratamento", tratamentoArq]).r.status === 1, "aceito em achado que não é baixa → recusa");
    gravarPareceres(git(clone, "rev-parse", "HEAD~1"));
    writeFileSync(tratamentoArq, `${A1}: corrigido em ${correcao.slice(0, 9)}\n`);
    const velho = local(["--tratamento", tratamentoArq]);
    afirmar(velho.r.status === 1 && velho.saida.falhas.some((f) => f.startsWith("pareceres:")), "parecer de um head anterior, com diff desde então → recusa");
    // Rodadas locais de outra coisa (provadas) são ignoradas; as que não se provam bloqueiam (falha fechada).
    const recusaPorPareceres = (x) => x.r.status === 1 && x.saida.condicoes?.transicao !== true && x.saida.falhas.some((f) => f.startsWith("pareceres:"));
    git(clone, "checkout", "-q", "-b", "feat/70-outro", "origin/dev");
    const doOutro = commitar("outro.txt", "outro\n");
    git(clone, "checkout", "-q", "feat/117-x");
    gravarPareceres(doOutro);
    afirmar(local().saida?.condicoes?.transicao === true, "rodada de outro card em voo (head numa branch de outro card) não tira este da transição");
    gravarPareceres(git(clone, "rev-parse", "origin/dev"));
    afirmar(local().saida?.condicoes?.transicao === true, "rodada de card já mesclado (head na base) não tira este da transição");
    const orfao = git(clone, "commit-tree", "-p", head, "-m", "amend", `${head}^{tree}`);
    gravarPareceres(orfao);
    afirmar(recusaPorPareceres(local()), "rodada deste card que ficou velha (amend/rebase: head órfão) bloqueia a transição → recusa");
    gravarPareceres("0".repeat(14));
    afirmar(recusaPorPareceres(local()), "rodada com head que não existe (não se prova de quem é) bloqueia → recusa");
    rmSync(join(comum, "pareceres"), { recursive: true, force: true });
    mkdirSync(join(comum, "pareceres", RODADA), { recursive: true });
    writeFileSync(join(comum, "pareceres", RODADA, "revisor.json"), JSON.stringify({ ...parecer("revisor", null), estado: "falhou", motivo: "caiu" }));
    afirmar(recusaPorPareceres(local()), "rodada só com parecer `falhou` bloqueia (falhou nunca vale como sem achados) → recusa");
    writeFileSync(join(comum, "pareceres", RODADA, "revisor.json"), "{ quebrado");
    afirmar(recusaPorPareceres(local()), "parecer local ilegível bloqueia → recusa");
    const SPEC = "spec-feature-bbbbbbbbbbbb-20261202T100000";
    rmSync(join(comum, "pareceres"), { recursive: true, force: true });
    mkdirSync(join(comum, "pareceres", SPEC), { recursive: true });
    writeFileSync(join(comum, "pareceres", SPEC, "produto.json"), JSON.stringify({ ...parecer("produto", null), rodada: SPEC, id_parecer: `${SPEC}/produto`, etapa: "spec-feature", achados: [] }));
    afirmar(local().saida?.condicoes?.transicao === true, "rodada de outra etapa (spec) é ignorada");
    gravarPareceres(orfao);
    for (const papel of ["revisor", "arquiteto"]) {
      const f = join(comum, "pareceres", RODADA, `${papel}.json`);
      writeFileSync(f, JSON.stringify({ ...JSON.parse(readFileSync(f, "utf8")), card: "o/r#70" }));
    }
    afirmar(local(["--card", "117"]).saida?.condicoes?.transicao === true, "rodada cujos pareceres trazem `card` diferente do --card é ignorada");
    // card #n: sem o card da PR conhecido, recusa; com ele, recusa o próprio e aceita outro.
    gravarPareceres(head);
    novoEstado({ issues: { 10: { state: "OPEN", author: { login: "dono" }, body: "", comments: [] } } });
    writeFileSync(tratamentoArq, `${A1}: card #10\n`);
    const semCard = local(["--tratamento", tratamentoArq]);
    afirmar(semCard.r.status === 1 && semCard.saida.falhas.some((f) => f.includes("não é conhecido")), "card #n sem o card da PR conhecido (sem --card) → recusa");
    const proprio = local(["--tratamento", tratamentoArq, "--card", "10"]);
    afirmar(proprio.r.status === 1 && proprio.saida.falhas.some((f) => f.includes("própria PR")), "card #n igual ao --card → recusa");
    // Repo com esteira e --card: o QA local é exigido (#154); com o registro verde do head, só o tratamento decide.
    writeFileSync(join(raiz, "ev-117.txt"), "ok");
    gravarRegistro(join(clone, ".git"), { card: 117, head, base: raiz, criterios: [verificado(1, head, "ev-117.txt", "ok")] });
    afirmar(local(["--tratamento", tratamentoArq, "--card", "117"]).r.status === 0, "card #n aberto, outro que não o da PR → vale");
    rmSync(join(comum, "qa"), { recursive: true, force: true });
    novoEstado();
    rmSync(join(comum, "pareceres"), { recursive: true, force: true });
    const nada = local();
    afirmar(nada.r.status === 0 && nada.saida.condicoes.transicao === true, "sem nenhum parecer local: transição, vale a regra antiga");
    // QA da E2
    gravarPareceres(head, []);
    const cfgQa = join(raiz, "config-qa.json");
    writeFileSync(cfgQa, JSON.stringify({ autores: ["dono"], qa: { superficie: "cli" } }));
    const semCriterios = rodar(["--local", "--repo", "o/r", "--base", "dev", "--config", cfgQa]);
    afirmar(semCriterios.r.status === 1 && semCriterios.saida.falhas.some((f) => f.startsWith("qa:")), "política com qa e sem --criterios → recusa");
    const ev = join(raiz, "print.txt");
    writeFileSync(ev, "tela");
    const crit = join(raiz, "criterios.json");
    writeFileSync(crit, JSON.stringify([{ id: "c#1/1", estado: "verificado", evidencia: { arquivos: [ev], sha256: [sha("tela")], head, executor: "claude" } }]));
    const comQa = rodar(["--local", "--repo", "o/r", "--base", "dev", "--config", cfgQa, "--criterios", crit]);
    afirmar(comQa.r.status === 0 && comQa.saida.condicoes.qa === true, "critério verificado no head, com o arquivo conferindo → qa verde");
    writeFileSync(crit, JSON.stringify([{ id: "c#1/1", estado: "pulado", fala_id: "20260101T000000-000000000000" }]));
    afirmar(rodar(["--local", "--repo", "o/r", "--base", "dev", "--config", cfgQa, "--criterios", crit]).r.status === 1, "pulo sem fala no log → recusa");
  }

  console.log("--local: validação local exigida (#154)");
  {
    // Clone próprio, para controlar o sinal de esteira (<git-common-dir>/esteira/pareceres/ ou qa/).
    const c2 = join(raiz, "clone2");
    git(raiz, "clone", "-q", "-b", "dev", origin, c2);
    git(c2, "checkout", "-q", "-b", "feat/154-y");
    writeFileSync(join(c2, "y.txt"), "y\n");
    git(c2, "add", "-A");
    git(c2, "commit", "-q", "-m", "y");
    const h2 = git(c2, "rev-parse", "HEAD");
    const dirGit2 = join(c2, ".git");
    const l2 = (extra = []) => rodar(["--local", ...base, "--cwd", c2, ...extra]);
    const exige = (extra = []) => l2(["--card", "154", "--exigir-qa", ...extra]);
    const recusaQa = (x) => x.r.status === 1 && x.saida?.condicoes?.qa === false && x.saida.falhas.length > 0 && x.saida.falhas.every((f) => f.startsWith("qa:"));

    const semCard = l2();
    afirmar(semCard.r.status === 0 && semCard.saida.notas.includes("validação local não exigida: sem card"), "sem --card → 0 como hoje, com a nota");
    const semEsteira = l2(["--card", "154"]);
    afirmar(semEsteira.r.status === 0 && semEsteira.saida.notas.includes("validação local não exigida: repo sem esteira") && semEsteira.saida.condicoes.qa === undefined, "--card sem --exigir-qa num repo sem esteira → 0 com a nota");
    afirmar(existsSync(join(dirGit2, "esteira", "vereditos")) && l2(["--card", "154"]).r.status === 0, "a pasta vereditos/ que o próprio portão grava não é sinal de esteira: a segunda execução segue 0");

    const nenhum = exige();
    afirmar(recusaQa(nenhum) && nenhum.saida.condicoes.transicao === true && nenhum.saida.falhas[0] === `qa: nenhuma validação local registrada para o head ${h2.slice(0, 9)} (rode o passo qa)`, "sem parecer e sem registro → 1 com qa:, também na transição");
    afirmar(JSON.parse(readFileSync(join(dirGit2, "esteira", "vereditos", `${h2}.json`), "utf8")).ok === false, "o veredito de transição grava a recusa (o --publicar não aceita)");

    // Evidência num workspace FORA do --cwd: o registro traz a base, e é por ela que o portão resolve.
    const ws = join(raiz, "ws");
    mkdirSync(join(ws, "ev"), { recursive: true });
    writeFileSync(join(ws, "ev", "k1.txt"), "um");
    writeFileSync(join(ws, "ev", "k2.txt"), "dois");
    const v1 = verificado(1, h2, "ev/k1.txt", "um");
    const v2 = verificado(2, h2, "ev/k2.txt", "dois");
    const aberto2 = { k: 2, texto: "critério 2", estado: "aberto", motivo: "não rodou neste head", evidencia: null };
    gravarRegistro(dirGit2, { card: 154, head: h2, base: ws, criterios: [v1, aberto2] });
    afirmar(recusaQa(exige()), "registro com um critério aberto → 1");
    gravarRegistro(dirGit2, { card: 154, head: h2, base: ws, criterios: [v1, { ...aberto2, estado: "inconclusivo" }] });
    afirmar(recusaQa(exige()), "registro com um critério inconclusivo → 1");
    gravarRegistro(dirGit2, { card: 154, head: h2, base: ws, criterios: [v1, v2] });
    const verde = exige();
    afirmar(verde.r.status === 0 && verde.saida.condicoes.qa === true && verde.saida.condicoes.transicao === true, "todos verificado, evidência no workspace fora do --cwd e intacta → 0");
    afirmar(!(verde.saida.notas ?? []).some((n) => /esperava a trava/.test(n)), "sem aviso de espera no registro, nenhuma nota dele");
    gravarRegistro(dirGit2, { card: 154, head: h2, base: ws, criterios: [v1, v2], extra: { viva_mudou_na_espera: { total: 7, caminhos: ["skills/a.md (mtime x)"] } } });
    const comAviso = exige();
    afirmar(comAviso.r.status === 0 && comAviso.saida.notas.some((n) => /instalação viva mudou enquanto o QA esperava a trava \(7 arquivo/.test(n)), "aviso de mudança na espera: o portão segue 0 e mostra a nota com o total");
    gravarRegistro(dirGit2, { card: 154, head: h2, base: ws, criterios: [v1, v2], extra: { viva_mudou_na_espera: { total: 1, caminhos: "não é lista" } } });
    const torto = exige();
    afirmar(torto.r.status === 0 && torto.saida.notas.some((n) => /viva_mudou_na_espera do registro está ilegível/.test(n)), "aviso com forma torta: nota de ilegível, sem erro e sem mudar o veredito");
    gravarRegistro(dirGit2, { card: 154, head: h2, base: ws, criterios: [v1, v2] });
    writeFileSync(join(ws, "ev", "k2.txt"), "trocado");
    afirmar(recusaQa(exige()), "arquivo de evidência alterado depois → 1");
    writeFileSync(join(ws, "ev", "k2.txt"), "dois");
    gravarRegistro(dirGit2, { card: 154, head: h2, base: ws, criterios: [v1, { ...v2, evidencia: { ...v2.evidencia, head: git(c2, "rev-parse", "dev") } }] });
    afirmar(recusaQa(exige()), "evidência de outro head → 1");

    // --criterios: só soma pulado do mesmo card; verificado forjado não troca nada.
    gravarRegistro(dirGit2, { card: 154, head: h2, base: ws, criterios: [v1, aberto2] });
    const extra = join(raiz, "criterios-154.json");
    writeFileSync(extra, JSON.stringify([{ card: "o/r#154", k: 2, estado: "verificado", evidencia: v2.evidencia }]));
    const forjado = exige(["--criterios", extra]);
    afirmar(recusaQa(forjado) && forjado.saida.notas.some((n) => n.includes("só soma pulado")), "--criterios com verificado forjado sobre registro aberto → 1");
    const prompt = "pode pular o critério 2";
    mkdirSync(join(casa, "esteira"), { recursive: true });
    const FALA = "20261203T000000-aaaaaaaaaaaa";
    writeFileSync(join(casa, "esteira", "falas.jsonl"), JSON.stringify({ id: FALA, origem: "humano", prompt, prompt_sha256: sha(prompt) }) + "\n");
    writeFileSync(extra, JSON.stringify([{ card: "o/r#154", k: 2, estado: "pulado", fala_id: FALA }]));
    afirmar(exige(["--criterios", extra]).r.status === 0, "--criterios com pulado de fala humana válida do mesmo card → 0");
    writeFileSync(extra, JSON.stringify([{ card: "o/r#70", k: 2, estado: "pulado", fala_id: FALA }]));
    afirmar(recusaQa(exige(["--criterios", extra])), "pulado de outro card no --criterios é ignorado → 1");

    // Registro de outro card, ou ilegível: falha qa:, código 1 (não 2).
    const dirRegistro = join(dirGit2, "esteira", "qa", "154");
    writeFileSync(join(dirRegistro, `${h2}.json`), JSON.stringify({ versao: 1, card: 70, head: h2, base: ws, criterios: [v1] }));
    const outroCard = exige();
    afirmar(recusaQa(outroCard) && outroCard.saida.falhas[0].includes("outro card"), "registro de outro card → 1 com qa:");
    writeFileSync(join(dirRegistro, `${h2}.json`), "{ quebrado");
    afirmar(recusaQa(exige()), "registro ilegível → 1 com qa: (não 2)");

    // Sinal de esteira sem --exigir-qa: num head novo sem registro, a PR de card é recusada.
    writeFileSync(join(c2, "z.txt"), "z\n");
    git(c2, "add", "-A");
    git(c2, "commit", "-q", "-m", "z");
    const h3 = git(c2, "rev-parse", "HEAD");
    const comSinal = l2(["--card", "154"]);
    afirmar(recusaQa(comSinal) && comSinal.saida.falhas[0].includes(h3.slice(0, 9)), "--card sem --exigir-qa num repo com esteira/ e sem registro → 1");

    // O caminho normal (com pareceres no head) também exige.
    const R2 = "codigo-cccccccccccc-20261203T100000";
    for (const papel of ["revisor", "arquiteto"]) {
      mkdirSync(join(dirGit2, "esteira", "pareceres", R2), { recursive: true });
      writeFileSync(join(dirGit2, "esteira", "pareceres", R2, `${papel}.json`), JSON.stringify({ ...parecer(papel, h3), rodada: R2, id_parecer: `${R2}/${papel}` }));
    }
    const normal = l2(["--card", "154", "--exigir-qa"]);
    afirmar(normal.r.status === 1 && normal.saida.rodada === R2 && normal.saida.condicoes.pareceres === true && normal.saida.condicoes.qa === false && normal.saida.falhas.every((f) => f.startsWith("qa:")), "com pareceres no head e sem registro → 1 com qa: (caminho normal)");
    writeFileSync(join(ws, "ev", "k3.txt"), "tres");
    gravarRegistro(dirGit2, { card: 154, head: h3, base: ws, criterios: [verificado(1, h3, "ev/k3.txt", "tres")] });
    afirmar(l2(["--card", "154", "--exigir-qa"]).r.status === 0, "com pareceres e o registro verde do head → 0 (caminho normal)");
  }

  console.log("--publicar");
  {
    gravarPareceres(head);
    writeFileSync(tratamentoArq, `${A1}: corrigido em ${correcao.slice(0, 9)}\n`);
    local(["--tratamento", tratamentoArq]);
    const veredito = () => JSON.parse(readFileSync(join(comum, "vereditos", `${head}.json`), "utf8"));
    afirmar(veredito().tratamento_sha256 === sha(corpoG4(`${A1}: corrigido em ${correcao.slice(0, 9)}`)), "o --local grava no veredito o sha256 do corpo do tratamento que julgou (com o marcador da rodada)");
    const pub = (extra = []) => rodar(["--publicar", ...base, "--pr", "7", "--tratamento", tratamentoArq, ...extra]);
    novoEstado();
    const p1 = pub();
    const parecerComs = () => lerEstado().pr.comments.filter((c) => c.body.includes("gm:parecer"));
    afirmar(p1.r.status === 0 && p1.saida.publicados.length === 2 && parecerComs().length === 2, "publica um gm:parecer por papel");
    afirmar(parecerComs().every((c) => /^<!-- gm:parecer id=codigo-/.test(c.body)), "cada comentário leva o marcador gm:parecer id=<id_parecer>");
    const p2 = pub();
    afirmar(p2.r.status === 0 && p2.saida.publicados.length === 0 && parecerComs().length === 2, "publicação idempotente: não duplica");
    novoEstado({ pr: { headRefOid: "f".repeat(40) } });
    const outro = pub();
    afirmar(outro.r.status === 1 && outro.saida.falhas.some((f) => f.startsWith("veredito local")) && lerEstado().pr.comments.length === 0, "veredito local de outro sha não vale, e nada é publicado");
    // O veredito prende o conteúdo: um parecer trocado depois do --local não é publicado com o veredito velho.
    novoEstado();
    const arqRevisor = join(comum, "pareceres", RODADA, "revisor.json");
    writeFileSync(arqRevisor, JSON.stringify({ ...JSON.parse(readFileSync(arqRevisor, "utf8")), achados: [] }));
    const trocado = pub();
    afirmar(trocado.r.status === 1 && trocado.saida.falhas.some((f) => f.includes("mudaram depois do --local")) && lerEstado().pr.comments.length === 0, "parecer trocado depois do --local → recusa, nada publicado");
    // Transição: o --publicar só aceita "nada a publicar" com o veredito de transição do --local no head.
    rmSync(join(comum, "pareceres"), { recursive: true, force: true });
    rmSync(join(comum, "vereditos"), { recursive: true, force: true });
    const semVeredito = rodar(["--publicar", ...base, "--pr", "7"]);
    afirmar(semVeredito.r.status === 1 && semVeredito.saida.falhas.some((f) => f.startsWith("veredito local")), "transição sem veredito do --local → recusa");
    afirmar(local().saida?.condicoes?.transicao === true, "--local sem pareceres → transição, com veredito gravado");
    const transicao = rodar(["--publicar", ...base, "--pr", "7"]);
    afirmar(transicao.r.status === 0 && transicao.saida.publicados.length === 0 && lerEstado().pr.comments.length === 0, "transição com veredito → sai 0 sem publicar nada");
    const transicaoTrat = pub();
    afirmar(transicaoTrat.r.status === 0 && transicaoTrat.saida.tratamento === null && transicaoTrat.saida.notas.includes("transição: o tratamento segue a regra antiga (gm:g4 sem rodada); não publicado") && lerEstado().pr.comments.length === 0, "transição com --tratamento → 0, nada publicado, com a nota");
    gravarPareceres(head);
    local(["--tratamento", tratamentoArq]);
  }

  console.log("--publicar: o tratamento (gm:g4 rodada=)");
  {
    const linhaOk = `${A1}: corrigido em ${correcao.slice(0, 9)}\n`;
    const preparar = (texto = linhaOk) => {
      gravarPareceres(head);
      writeFileSync(tratamentoArq, texto);
      const l = local(["--tratamento", tratamentoArq]);
      if (l.r.status !== 0) throw new Error(`--local de preparo: ${l.r.stdout}${l.r.stderr}`);
    };
    const pub = (extra = []) => rodar(["--publicar", ...base, "--pr", "7", "--tratamento", tratamentoArq, ...extra]);
    const g4s = () => lerEstado().pr.comments.filter((c) => c.body.includes(`gm:g4 rodada=${RODADA}`));
    const patches = () => lerEstado().patches ?? [];
    const esperado = (texto) => `<!-- gm:g4 rodada=${RODADA} -->\n${texto}`;

    preparar();
    novoEstado();
    const t1 = pub();
    afirmar(t1.r.status === 0 && t1.saida.tratamento === "publicado" && g4s().length === 1 && g4s()[0].body === esperado(linhaOk), "publica 1 gm:g4 rodada= com o corpo julgado pelo --local");
    afirmar(lerEstado().pr.comments.at(-1).body.includes(`gm:g4 rodada=${RODADA}`), "o gm:g4 é o último comentário, depois dos gm:parecer");
    const t2 = pub();
    afirmar(t2.r.status === 0 && t2.saida.tratamento === "igual" && g4s().length === 1 && patches().length === 0, "2ª execução: corpo igual → nem comentário novo nem PATCH");

    // Corpo diferente, último da rodada do próprio login → edita esse.
    const linhaNova = `${linhaOk}revisado de novo\n`;
    preparar(linhaNova);
    const total = lerEstado().pr.comments.length;
    const t3 = pub();
    afirmar(t3.r.status === 0 && t3.saida.tratamento === "atualizado" && patches().length === 1 && lerEstado().pr.comments.length === total && g4s()[0].body === esperado(linhaNova), "último da rodada do próprio login com corpo diferente → um PATCH, nenhum comentário novo");
    afirmar(readFileSync(estado + ".chamadas", "utf8").includes(`api -X PATCH repos/o/r/issues/comments/${g4s()[0].url.split("-").at(-1)} -F body=@`), "o PATCH usa o id numérico da url do comentário");
    afirmar(t3.saida.notas.includes(`tratamento: o comentário ${g4s()[0].url.split("-").at(-1)} (do login do gh) foi editado; o GitHub guarda o corpo anterior`), "a edição por PATCH aparece na saída com o id do comentário");

    // Último da rodada de OUTRO autor permitido → cria um novo, o dele intacto.
    const deOutro = { author: { login: "outro" }, authorAssociation: "MEMBER", body: esperado(linhaOk), url: "https://github.com/o/r/pull/7#issuecomment-555", createdAt: "2026-12-03T11:00:00Z" };
    novoEstado({ pr: { comments: [deOutro] } });
    const comDois = ["--autores", "dono,outro"];
    gravarPareceres(head);
    local(["--tratamento", tratamentoArq, ...comDois]);
    const t4 = pub(comDois);
    afirmar(t4.r.status === 0 && t4.saida.tratamento === "publicado" && patches().length === 0 && g4s().length === 2 && g4s()[0].body === deOutro.body && g4s().at(-1).author.login === "dono" && g4s().at(-1).body === esperado(linhaNova), "último da rodada de outro autor permitido → comentário novo do dono, nenhum PATCH, o dele intacto");

    // gm:g4 da rodada de autor NÃO permitido é ignorado: o do dono é criado.
    novoEstado({ pr: { comments: [{ ...deOutro, author: { login: "intruso" }, authorAssociation: "NONE", body: esperado("x: y\n") }] } });
    const t5 = pub();
    afirmar(t5.r.status === 0 && t5.saida.tratamento === "publicado" && patches().length === 0 && g4s().length === 2 && g4s().at(-1).author.login === "dono", "gm:g4 da rodada de autor não permitido é ignorado (cria o do dono)");

    // Recusas antes de qualquer escrita.
    novoEstado();
    writeFileSync(tratamentoArq, `${linhaNova}mais uma linha\n`);
    const t6 = pub();
    afirmar(t6.r.status === 1 && t6.saida.falhas.includes("tratamento: o arquivo mudou depois do --local (rode --local de novo)") && lerEstado().pr.comments.length === 0, "arquivo trocado depois do --local → 1, nenhuma escrita (nem gm:parecer)");
    rmSync(tratamentoArq);
    const t6b = pub();
    afirmar(t6b.r.status === 1 && t6b.saida.falhas.includes("tratamento: o arquivo julgado pelo --local não existe mais (rode --local de novo)") && lerEstado().pr.comments.length === 0, "arquivo apagado depois do --local → 1, nenhuma escrita (nem gm:parecer)");
    writeFileSync(tratamentoArq, linhaNova);
    const t7 = rodar(["--publicar", ...base, "--pr", "7"]);
    afirmar(t7.r.status === 1 && t7.saida.falhas.includes("tratamento: o --local julgou um tratamento; passe o mesmo arquivo em --tratamento") && lerEstado().pr.comments.length === 0, "veredito com tratamento e --publicar sem --tratamento → 1, nenhuma escrita");
    const arqVeredito = join(comum, "vereditos", `${head}.json`);
    const { tratamento_sha256: _, ...antigo } = JSON.parse(readFileSync(arqVeredito, "utf8"));
    writeFileSync(arqVeredito, JSON.stringify(antigo));
    const t8 = pub();
    afirmar(t8.r.status === 1 && t8.saida.falhas.some((f) => f.startsWith("tratamento: o arquivo mudou")) && lerEstado().pr.comments.length === 0, "veredito antigo (sem tratamento_sha256) e --tratamento → 1, nenhuma escrita");
    afirmar(readFileSync(estado + ".chamadas", "utf8").split("\n").filter((c) => c.startsWith("api user")).length === 2, "o login do gh só é lido quando o último gm:g4 da rodada tem corpo diferente (os dois casos acima)");

    // O --local seguinte do --so-comentarios parte de um veredito do head com o tratamento de hoje.
    preparar();
  }

  console.log("--publicar: reexecução do check portao");
  {
    const linhaOk = `${A1}: corrigido em ${correcao.slice(0, 9)}\n`;
    const preparar = () => {
      gravarPareceres(head);
      writeFileSync(tratamentoArq, linhaOk);
      const l = local(["--tratamento", tratamentoArq]);
      if (l.r.status !== 0) throw new Error(`--local de preparo: ${l.r.stdout}${l.r.stderr}`);
    };
    const pub = (env = {}) => rodar(["--publicar", ...base, "--pr", "7", "--tratamento", tratamentoArq], env);
    // Os comentários do falso nascem em 2026-12-03T12:00:0N; ANTES e DEPOIS ficam dos dois lados.
    const ANTES = "2026-12-03T11:00:00Z";
    const DEPOIS = "2026-12-03T13:00:00Z";
    const corrida = (status, conclusion, startedAt, extra = {}) => ({ databaseId: 900, status, conclusion, event: "pull_request", headBranch: "feat/117-x", startedAt, createdAt: "2026-12-03T10:00:00Z", ...extra });
    const chamadas = () => (existsSync(estado + ".chamadas") ? readFileSync(estado + ".chamadas", "utf8").split("\n").filter(Boolean) : []);
    const desde = (n) => chamadas().slice(n);
    const lists = (cs) => cs.filter((c) => c.startsWith("run list ")).length;
    const reruns = () => lerEstado().reruns ?? [];
    const comEstado = (mudar) => { const e = lerEstado(); mudar(e); writeFileSync(estado, JSON.stringify(e)); };

    preparar();
    novoEstado({ runs: [[corrida("completed", "failure", ANTES)]] });
    let n = chamadas().length;
    const c1 = pub();
    afirmar(c1.r.status === 0 && c1.saida.check?.acao === "reexecutado" && c1.saida.check.run === 900 && reruns().length === 1 && reruns()[0] === 900, "publicou + execução completed/failure iniciada antes → um run rerun com o id, `reexecutado`");
    afirmar(desde(n).some((c) => c === "run rerun 900 --repo o/r") && desde(n).some((c) => c.startsWith(`run list --repo o/r --workflow portao.yml --commit ${head} `)), "o run list filtra pelo workflow portao.yml e pelo head; o rerun leva o repo");

    novoEstado({ runs: [[corrida("completed", "success", ANTES)]] });
    const c2 = pub();
    afirmar(c2.r.status === 0 && c2.saida.check?.acao === "reexecutado" && reruns().length === 1, "completed/success iniciada antes de um gm:parecer → rerun (verde anterior não vale)");

    // Nada novo a publicar: a sessão que morreu entre publicar e reexecutar.
    novoEstado();
    pub();
    comEstado((e) => { e.runs = [[corrida("completed", "failure", ANTES)]]; });
    const c3 = pub();
    afirmar(c3.r.status === 0 && c3.saida.publicados.length === 0 && c3.saida.tratamento === "igual" && c3.saida.check?.acao === "reexecutado" && reruns().length === 1, "nada novo + completed/failure iniciada antes do último comentário → rerun");
    comEstado((e) => { e.runs = [[corrida("completed", "failure", DEPOIS)]]; e.reruns = []; });
    const c4 = pub();
    afirmar(c4.r.status === 0 && c4.saida.check?.acao === "ja-le" && c4.saida.check.run === 900 && reruns().length === 0, "nada novo + completed/failure iniciada depois do último comentário (vermelho de verdade) → nenhum rerun, `ja-le`");

    // Logo depois de um rerun, a tentativa nova começou depois dos comentários.
    novoEstado({ runs: [[corrida("completed", "failure", ANTES)], [corrida("completed", "failure", DEPOIS, { attempt: 2 })]] });
    const c5a = pub();
    const c5b = pub();
    afirmar(c5a.saida?.check?.acao === "reexecutado" && c5b.r.status === 0 && c5b.saida.check?.acao === "ja-le" && reruns().length === 1, "segundo --publicar logo depois de um rerun (startedAt posterior) → nenhum rerun");

    // Tratamento editado por PATCH: o createdAt não muda, e uma execução que começou entre ele e a edição leu o
    // corpo antigo. O marco é o updated_at do PATCH.
    {
      const linhaEditada = `${linhaOk}editado depois do check\n`;
      novoEstado();
      pub();
      const criadoEm = lerEstado().pr.comments.at(-1).createdAt;
      const entre = new Date(Date.parse(criadoEm) + 500).toISOString();
      comEstado((e) => { e.runs = [[corrida("completed", "failure", entre)]]; e.reruns = []; });
      writeFileSync(tratamentoArq, linhaEditada);
      local(["--tratamento", tratamentoArq]);
      const cp = pub();
      afirmar(cp.r.status === 0 && cp.saida.tratamento === "atualizado" && cp.saida.check?.acao === "reexecutado" && reruns().length === 1, "tratamento editado por PATCH depois de uma execução posterior ao createdAt → rerun (o marco é o updated_at)");
      writeFileSync(tratamentoArq, linhaOk);
      local(["--tratamento", tratamentoArq]);
      comEstado((e) => { e.patchSemData = true; e.runs = [[corrida("completed", "failure", DEPOIS)]]; e.reruns = []; });
      const cq = pub();
      afirmar(cq.r.status === 0 && cq.saida.tratamento === "atualizado" && cq.saida.check?.acao === "reexecutado" && reruns().length === 1, "PATCH sem updated_at na resposta → marco conservador: a execução concluída é reexecutada");
      // A chamada do PATCH não reexecutou (a execução ainda rodava, ou a sessão morreu): o --publicar repetido
      // vê "igual", e o marco tem de vir da data da edição relida, não do createdAt.
      writeFileSync(tratamentoArq, linhaEditada);
      local(["--tratamento", tratamentoArq]);
      comEstado((e) => { delete e.patchSemData; e.runs = [[corrida("in_progress", null, entre)]]; e.reruns = []; });
      const cr1 = pub({ BRAIN_PORTAO_ESPERA_S: "0" });
      comEstado((e) => { e.runs = [[corrida("completed", "failure", entre)]]; });
      const cr2 = pub();
      afirmar(cr1.r.status === 1 && cr1.saida.check?.acao === "em-andamento" && cr2.r.status === 0 && cr2.saida.tratamento === "igual" && cr2.saida.check?.acao === "reexecutado" && reruns().length === 1, "PATCH, execução entre o createdAt e a edição ainda rodando (1), --publicar de novo → igual e reexecutada (o marco é a data da edição relida)");
      afirmar(readFileSync(estado + ".chamadas", "utf8").includes(`api repos/o/r/issues/comments/${lerEstado().pr.comments.find((c) => c.includesCreatedEdit).url.split("-").at(-1)} --jq .updated_at`), "a data da edição vem do REST do comentário (`--jq .updated_at`)");
      comEstado((e) => { e.editadoErro = "HTTP 502: Bad Gateway"; e.reruns = []; });
      const cr3 = pub();
      afirmar(cr3.r.status === 1 && cr3.saida.check?.acao === "erro" && cr3.saida.falhas.some((f) => f.startsWith("check: não consegui ler a data da edição do comentário")) && reruns().length === 0, "data da edição ilegível → 1 com `check:`, nenhum rerun, rodar de novo");
      writeFileSync(tratamentoArq, linhaOk);
      local(["--tratamento", tratamentoArq]);
      preparar();
    }

    // gh pr view que falha depois das escritas → falha `check:` e código 1, não código 2.
    novoEstado({ runs: [[corrida("completed", "failure", ANTES)]], prViewOk: 1 });
    const cv = pub();
    afirmar(cv.r.status === 1 && cv.saida?.check?.acao === "erro" && cv.saida.falhas.some((f) => f.startsWith("check: gh pr view falhou antes de reexecutar o check: HTTP 502")) && reruns().length === 0, "gh pr view que falha antes de reexecutar → 1 com `check:`, rodar de novo");

    novoEstado({ runs: [[corrida("queued", null, null)]] });
    const c6 = pub();
    afirmar(c6.r.status === 0 && c6.saida.check?.acao === "ja-le" && reruns().length === 0, "execução na fila (`queued`) → nenhum rerun, `ja-le`");

    novoEstado({ runs: [[corrida("in_progress", null, DEPOIS)]] });
    n = chamadas().length;
    const c7 = pub({ BRAIN_PORTAO_ESPERA_S: "30", BRAIN_PORTAO_INTERVALO_S: "1" });
    afirmar(c7.r.status === 0 && c7.saida.check?.acao === "ja-le" && reruns().length === 0 && lists(desde(n)) === 1, "in_progress iniciada depois → nenhum rerun, sem esperar (um só run list)");

    novoEstado({ runs: [[corrida("in_progress", null, ANTES)], [corrida("completed", "failure", ANTES)]] });
    n = chamadas().length;
    const c8 = pub({ BRAIN_PORTAO_ESPERA_S: "5", BRAIN_PORTAO_INTERVALO_S: "1" });
    afirmar(c8.r.status === 0 && c8.saida.check?.acao === "reexecutado" && reruns().length === 1 && lists(desde(n)) === 2, "in_progress iniciada antes, depois completed → espera e reexecuta");

    novoEstado({ runs: [[corrida("in_progress", null, ANTES)]] });
    const c9 = pub({ BRAIN_PORTAO_ESPERA_S: "1", BRAIN_PORTAO_INTERVALO_S: "1" });
    afirmar(c9.r.status === 1 && c9.saida.check?.acao === "em-andamento" && c9.saida.falhas.some((f) => f.startsWith("check: a execução 900 do portao começou antes dos comentários e ainda roda")) && reruns().length === 0, "in_progress iniciada antes e sempre → 1 com `check:` e `em-andamento`");

    novoEstado({ runs: [[corrida("completed", "failure", ANTES, { headBranch: "feat/70-outro" }), corrida("completed", "failure", ANTES, { databaseId: 901, event: "push" })]] });
    const c10 = pub();
    afirmar(c10.r.status === 0 && c10.saida.check?.acao === "sem-execucao" && reruns().length === 0, "execução de outra headBranch (ou de outro evento) → ignorada");

    novoEstado({ runs: [[]] });
    n = chamadas().length;
    const c11 = pub({ BRAIN_PORTAO_ESPERA_S: "30" });
    afirmar(c11.r.status === 0 && c11.saida.check?.acao === "sem-execucao" && lists(desde(n)) === 1 && c11.saida.notas.some((x) => x.startsWith(`nenhuma execução do portao para o head ${head.slice(0, 9)}`)), "lista vazia → 0, `sem-execucao`, sem esperar (uma só chamada a run list)");

    novoEstado({ runsErro: true });
    const c12 = pub();
    afirmar(c12.r.status === 0 && c12.saida.check?.acao === "sem-workflow" && c12.saida.notas.includes("o repo não tem o workflow portao.yml na branch padrão: nada a reexecutar"), "workflow inexistente (404) → 0, `sem-workflow`");
    novoEstado({ runsErro: "HTTP 502: Bad Gateway" });
    const c12b = pub();
    afirmar(c12b.r.status === 1 && c12b.saida.check?.acao === "erro" && c12b.saida.falhas.some((f) => f.startsWith("check: gh run list falhou: HTTP 502")), "outra falha do run list → 1, `erro`, rodar de novo");
    novoEstado({ runs: [[corrida("completed", "failure", ANTES)]] });
    comEstado((e) => { e.runsLixo = true; });
    const c12d = pub();
    afirmar(c12d.r.status === 1 && c12d.saida?.check?.acao === "erro" && c12d.saida.falhas.some((f) => f.startsWith("check: gh run list falhou: gh run list: resposta que não é JSON") && f.includes("rode --publicar de novo")), "run list que não responde JSON depois das escritas → 1 com `check:`, rodar de novo (não código 2)");
    novoEstado({ runs: [[corrida("completed", "failure", ANTES)]], rerunErro: "HTTP 403: forbidden" });
    const c12c = pub();
    afirmar(c12c.r.status === 1 && c12c.saida.check?.acao === "erro" && c12c.saida.falhas.some((f) => f.startsWith("check: gh run rerun falhou: HTTP 403")), "run rerun que falha → 1, `erro`, rodar de novo");

    const { configDaEspera } = await import(script);
    const padrao = configDaEspera({});
    afirmar(padrao.espera === 120 && padrao.intervalo === 10, "padrões: espera 120 s, intervalo 10 s");
    afirmar(configDaEspera({ BRAIN_PORTAO_ESPERA_S: "99999", BRAIN_PORTAO_INTERVALO_S: "61" }).espera === 120 && configDaEspera({ BRAIN_PORTAO_INTERVALO_S: "61" }).intervalo === 10, "BRAIN_PORTAO_ESPERA_S=99999 (e intervalo acima do teto) cai no padrão");
    afirmar(configDaEspera({ BRAIN_PORTAO_ESPERA_S: "-1", BRAIN_PORTAO_INTERVALO_S: "x" }).espera === 120 && configDaEspera({ BRAIN_PORTAO_ESPERA_S: "600", BRAIN_PORTAO_INTERVALO_S: "0" }).espera === 600 && configDaEspera({ BRAIN_PORTAO_INTERVALO_S: "0" }).intervalo === 0, "negativo ou não inteiro → padrão; 600 e 0 valem");

    // Recusa antes de qualquer escrita: nem o run list roda.
    novoEstado({ runs: [[corrida("completed", "failure", ANTES)]] });
    writeFileSync(tratamentoArq, `${linhaOk}trocado\n`);
    n = chamadas().length;
    const c13 = pub();
    afirmar(c13.r.status === 1 && c13.saida.check === null && lists(desde(n)) === 0 && reruns().length === 0, "--publicar recusado → nenhuma chamada a run list, `check` null");
    writeFileSync(tratamentoArq, linhaOk);

    // Transição: nada reexecutado.
    rmSync(join(comum, "pareceres"), { recursive: true, force: true });
    rmSync(join(comum, "vereditos"), { recursive: true, force: true });
    local();
    novoEstado({ runs: [[corrida("completed", "failure", ANTES)]] });
    n = chamadas().length;
    const c14 = rodar(["--publicar", ...base, "--pr", "7"]);
    afirmar(c14.r.status === 0 && c14.saida.condicoes.transicao === true && c14.saida.check?.acao === "transicao" && c14.saida.notas.includes("transição: o check segue a regra antiga; nada reexecutado") && desde(n).every((c) => !c.startsWith("run ")), "transição com veredito verde → 0, `check.acao=transicao`, nenhum run list nem run rerun");

    const escritas = chamadas().filter((c) => !/^(pr view|issue view|api user|run list|api repos\/\S+ --jq) /.test(c));
    const tipos = ["pr comment ", "api -X PATCH ", "run rerun "];
    afirmar(escritas.length > 0 && escritas.every((c) => tipos.some((t) => c.startsWith(t))) && tipos.every((t) => escritas.some((c) => c.startsWith(t))), "as escritas do script são `pr comment`, `api -X PATCH` e `run rerun`");
    preparar();
  }

  console.log("--so-comentarios (o check do CI)");
  {
    // Os pareceres e o veredito moram na máquina; o CI só tem os comentários.
    novoEstado();
    rodar(["--publicar", ...base, "--pr", "7", "--tratamento", tratamentoArq]);
    { const e = lerEstado(); e.pr.comments = e.pr.comments.filter((c) => !c.body.includes("gm:g4")); writeFileSync(estado, JSON.stringify(e)); }
    rmSync(join(comum, "pareceres"), { recursive: true, force: true });
    rmSync(join(comum, "vereditos"), { recursive: true, force: true });
    const g4 = { author: { login: "dono" }, authorAssociation: "OWNER", body: corpoG4(`${A1}: corrigido em ${correcao.slice(0, 9)}`) };
    const comG4 = () => { const e = lerEstado(); e.pr.comments = e.pr.comments.filter((c) => !c.body.includes("gm:g4")); return e; };
    const poe = (e, c) => { e.pr.comments.push(c); writeFileSync(estado, JSON.stringify(e)); };
    const ci = (extra = []) => rodar(["--so-comentarios", "--repo", "o/r", "--base", "dev", "--autores", "dono", "--pr", "7", ...extra], { CLAUDE_CONFIG_DIR: join(raiz, "nao-existe") });
    afirmar(ci().r.status === 1 && ci().saida.falhas.some((f) => f.includes("tratamento")), "gm:parecer sem o tratamento (gm:g4 rodada=) → recusa");
    poe(comG4(), g4);
    const verde = ci();
    afirmar(verde.r.status === 0 && verde.saida.ok && verde.saida.rodada === RODADA, "pareceres nos comentários + tratamento válido → verde, sem ler a pasta local");
    afirmar(!existsSync(join(raiz, "nao-existe")), "não lê nem cria <CLAUDE_HOME>");
    // Da config, o hook só leva os `autores`: um `por_etapa.codigo` mais curto não afrouxa os papéis do CI.
    {
      const ws = join(raiz, "workspaces-papeis.json");
      writeFileSync(ws, JSON.stringify({ workspaces: [{ nome: "t", prefixo: raiz, autores: ["dono"], painel: { por_etapa: { codigo: ["revisor"] } } }] }));
      const hook = () => rodar(["--so-comentarios", "--autores-da-config", "--repo", "o/r", "--base", "dev", "--pr", "7"], { BRAIN_WORKSPACES: ws });
      afirmar(hook().r.status === 0, "--autores-da-config com todos os pareceres → verde");
      const completo = lerEstado();
      const soRevisor = lerEstado();
      soRevisor.pr.comments = soRevisor.pr.comments.filter((c) => !c.body.includes("gm:parecer") || /revisor/.test(c.body.match(/gm:parecer\s+id=(\S+)/)?.[1] ?? ""));
      writeFileSync(estado, JSON.stringify(soRevisor));
      const curto = hook();
      afirmar(curto.r.status === 1 && curto.saida.falhas.some((f) => /^pareceres:/.test(f)), "--autores-da-config com `por_etapa.codigo` mais curto no workspace: os papéis seguem os do CI → recusa");
      writeFileSync(estado, JSON.stringify(completo));
    }
    afirmar(verde.saida.notas.some((n) => /QA e falas/.test(n)) && verde.saida.condicoes.qa === undefined, "não confere QA nem falas, e a saída diz isso");
    const e = comG4(); poe(e, { ...g4, author: { login: "intruso" }, authorAssociation: "NONE" });
    afirmar(ci().r.status === 1, "gm:g4 de autor não permitido é ignorado → recusa");
    const e2 = comG4(); e2.pr.comments = e2.pr.comments.map((c) => (c.body.includes("gm:parecer") ? { ...c, author: { login: "intruso" }, authorAssociation: "NONE" } : c)); poe(e2, g4);
    afirmar(ci().r.status === 1, "gm:parecer de autor não permitido é ignorado → sem parecer válido");
    // Transição: nenhuma gm:parecer → regra antiga
    const legado = (corpo, assoc = "OWNER", login = "dono") => { novoEstado({ pr: { comments: corpo ? [{ author: { login }, authorAssociation: assoc, body: corpo }] : [] } }); return ci(); };
    const g4Antigo = (h, tabela) => ["<!-- gm:g4 -->", `Head final: ${h}`, `Portão local: verde em ${h}`, "", "| achado | arquivo:linha | tratamento |", "|---|---|---|", ...tabela].join("\n");
    afirmar(legado(g4Antigo(head, [`| a1 | x.mjs:1 | corrigido em ${correcao.slice(0, 9)} |`])).r.status === 0, "transição: PR sem gm:parecer e com gm:g4 antigo válido → verde");
    afirmar(legado(null).r.status === 1, "transição: PR sem gm:parecer e sem gm:g4 → recusa");
    afirmar(legado(g4Antigo(head, ["| a1 | x.mjs:1 | talvez |"])).r.status === 1, "transição: achado sem tratamento no gm:g4 antigo → recusa");
    afirmar(legado(g4Antigo("0".repeat(40), [])).r.status === 1, "transição: Head final que não é o head → recusa");
    afirmar(legado(g4Antigo(head, []), "NONE", "intruso").r.status === 1, "transição: gm:g4 de autor não permitido → recusa");

    // O hook, na máquina: `--autores-da-config` lê os `autores` do workspace (repo de organização: o dono não é gente).
    const wsArq = join(raiz, "workspaces.json");
    const doHook = (corpo, login, flag = true) => {
      novoEstado({ pr: { comments: [{ author: { login }, authorAssociation: "MEMBER", body: corpo }] } });
      return rodar(["--so-comentarios", ...(flag ? ["--autores-da-config"] : []), "--repo", "o/r", "--base", "dev", "--pr", "7"], { BRAIN_WORKSPACES: wsArq });
    };
    const valido = g4Antigo(head, [`| a1 | x.mjs:1 | corrigido em ${correcao.slice(0, 9)} |`]);
    writeFileSync(wsArq, JSON.stringify({ workspaces: [{ nome: "t", prefixo: raiz, autores: ["pessoa"] }] }));
    afirmar(doHook(valido, "pessoa").r.status === 0, "--autores-da-config: gm:g4 de autor configurado no workspace → verde");
    const fora = doHook(valido, "intruso");
    afirmar(fora.r.status === 1 && fora.saida.falhas.some((f) => /autores: pessoa/.test(f)), "--autores-da-config: gm:g4 de autor de fora → recusa, e a falha diz quem pode");
    afirmar(doHook(valido, "pessoa", false).r.status === 1, "sem a flag (o CI), a config não é lida: só o dono do repo");
    writeFileSync(wsArq, JSON.stringify({ workspaces: [{ nome: "t", prefixo: raiz }] }));
    const semAutores = doHook(valido, "pessoa");
    afirmar(semAutores.r.status === 1 && semAutores.saida.falhas.some((f) => /autores: o\)/.test(f)), "workspace sem `autores`: vale o dono do repo, e a falha mostra isso");
  }

  console.log("#177: cadeia de rodadas, rodadas/, já refutado em, QA herdado e veredito que não herda");
  {
    // Clone próprio: card 177, rodada 1 inteira em r1, rodada 2 delta em r2, depois um merge limpo da dev em H.
    const c3 = join(raiz, "clone3");
    git(raiz, "clone", "-q", "-b", "dev", origin, c3);
    git(c3, "checkout", "-q", "-b", "feat/177-z");
    const commitar3 = (arquivo, texto) => {
      writeFileSync(join(c3, arquivo), texto);
      git(c3, "add", "-A");
      git(c3, "commit", "-q", "-m", arquivo);
      return git(c3, "rev-parse", "HEAD");
    };
    const r1 = commitar3("card.txt", "um\ndois\ntres\n");
    const dirGit3 = join(c3, ".git");
    const R1 = "codigo-111111111111-20261204T100000";
    const R2 = "codigo-222222222222-20261204T110000";
    const p177 = (rodada, papel, h, { achados = [], delta = null } = {}) => ({
      versao: 1, rodada, id_parecer: `${rodada}/${papel}`, papel, etapa: delta ? "codigo-delta" : "codigo", executor: "claude", executor_pedido: "claude",
      modelo: "m", head_revisado: h, estado: "ok", motivo: null, envio_sha256: null, divergencias: [], resumo: "r", ms: 1,
      ...(delta ? { range: { base: delta, head: h, base_sha: delta } } : {}),
      achados: achados.map((a, i) => ({ id: `${rodada}/${papel}-${i + 1}`, severidade: "media", arquivo: "card.txt", linha: 1, titulo: "Título X", evidencia: "e", sugestao: "s", ...a })),
    });
    const gravar3 = (p) => {
      mkdirSync(join(dirGit3, "esteira", "pareceres", p.rodada), { recursive: true });
      writeFileSync(join(dirGit3, "esteira", "pareceres", p.rodada, `${p.papel}.json`), JSON.stringify(p));
    };
    gravar3(p177(R1, "revisor", r1, { achados: [{}] }));
    gravar3(p177(R1, "arquiteto", r1));
    const ws3 = join(raiz, "ws3");
    mkdirSync(ws3, { recursive: true });
    writeFileSync(join(ws3, "ev.txt"), "ok");
    gravarRegistro(dirGit3, { card: 177, head: r1, base: ws3, criterios: [verificado(1, r1, "ev.txt", "ok")] });
    const t3 = join(raiz, "tratamento-177.md");
    const l3 = (extra = []) => rodar(["--local", ...base, "--cwd", c3, "--card", "177", "--tratamento", t3, ...extra]);
    const arquivo = (r) => join(dirGit3, "esteira", "card", "177", "rodadas", `${r}.md`);

    writeFileSync(t3, `${R1}/revisor-1: aceito: media não aceita\n`);
    afirmar(l3().r.status === 1 && !existsSync(arquivo(R1)), "tratamento inválido não é arquivado em rodadas/");
    writeFileSync(t3, `${R1}/revisor-1: refutado: card.txt:1 já trata o caso\n`);
    const v1 = l3();
    afirmar(v1.r.status === 0 && v1.saida.rodada === R1, "rodada 1 inteira com tratamento válido → 0");
    afirmar(existsSync(arquivo(R1)) && readFileSync(arquivo(R1), "utf8") === `<!-- gm:g4 rodada=${R1} -->\n${R1}/revisor-1: refutado: card.txt:1 já trata o caso\n`, "o tratamento válido vai para <git-common-dir>/esteira/card/<n>/rodadas/<rodada>.md, os bytes julgados");

    // Rodada 2, delta desde r1: o mesmo achado (linha a 2, título igual normalizado) é "já refutado em".
    const r2 = commitar3("card.txt", "um\ndois\ntres\nquatro\n");
    gravar3(p177(R2, "revisor", r2, { delta: r1, achados: [{ linha: 3, titulo: "título  x" }] }));
    gravar3(p177(R2, "arquiteto", r2, { delta: r1 }));
    gravarRegistro(dirGit3, { card: 177, head: r2, base: ws3, criterios: [verificado(1, r2, "ev.txt", "ok")] });
    writeFileSync(t3, `${R2}/revisor-1: refutado: já refutado em ${R1}/revisor-1\n`);
    const v2 = l3();
    afirmar(v2.r.status === 0 && v2.saida.rodada === R2 && v2.saida.condicoes.tratamento === true, "rodada delta com a cadeia até a inteira e `já refutado em` conferido pelo arquivo rodadas/ → 0");
    const ver2 = JSON.parse(readFileSync(join(dirGit3, "esteira", "vereditos", `${r2}.json`), "utf8"));
    afirmar(Array.isArray(ver2.extras) && ver2.extras.length === 1 && ver2.extras[0].rodada === R1 && ver2.extras[0].tratamento_sha256 === sha(readFileSync(arquivo(R1), "utf8")), "o veredito prende a rodada anterior da cadeia (pareceres e tratamento arquivado)");
    afirmar(existsSync(arquivo(R2)), "a rodada 2 também é arquivada");
    const guardado = readFileSync(arquivo(R1), "utf8");
    rmSync(arquivo(R1));
    const semArquivo = l3();
    afirmar(semArquivo.r.status === 1 && semArquivo.saida.falhas.some((f) => f.includes(`rodada ${R1} da cadeia não tem tratamento arquivado`)) && semArquivo.saida.falhas.some((f) => f.includes("não há refutação válida")), "sem o arquivo da rodada anterior: o elo fica sem tratamento e o `já refutado em` não se prova → 1");
    writeFileSync(arquivo(R1), guardado);
    gravar3(p177(R2, "revisor", r2, { delta: r1, achados: [{ linha: 3, titulo: `[retoma ${R1}/revisor-1] Título X` }] }));
    afirmar(l3().r.status === 1, "achado com [retoma <id>] não aceita `já refutado em` → 1");
    gravar3(p177(R2, "revisor", r2, { delta: r1, achados: [{ linha: 3, titulo: "título  x" }] }));
    afirmar(l3().r.status === 0, "de volta ao achado igual → 0");

    // --publicar: a cadeia inteira vai à PR, a escolhida por último.
    const pub3 = (extra = []) => rodar(["--publicar", ...base, "--cwd", c3, "--pr", "7", "--card", "177", "--tratamento", t3, ...extra]);
    const estado3 = (h) => novoEstado({ pr: { headRefOid: h, headRefName: "feat/177-z", body: "Card: #177\nx" } });
    estado3(r2);
    const pb = pub3();
    const coms = () => lerEstado().pr.comments;
    afirmar(pb.r.status === 0 && [`${R1}/revisor`, `${R1}/arquiteto`, `${R2}/revisor`, `${R2}/arquiteto`].every((id) => pb.saida.publicados.includes(id)), "--publicar publica os pareceres de cada rodada da cadeia");
    afirmar(coms().some((c) => c.body.includes(`gm:g4 rodada=${R1}`)) && coms().at(-1).body.includes(`gm:g4 rodada=${R2}`) && pb.saida.tratamentos?.[R1] === "publicado", "publica o gm:g4 de cada rodada da cadeia; o da escolhida é o último comentário");
    const pb2 = pub3();
    afirmar(pb2.r.status === 0 && pb2.saida.publicados.length === 0 && pb2.saida.tratamentos?.[R1] === "igual" && pb2.saida.tratamento === "igual", "a publicação da cadeia é idempotente");
    const ci3 = rodar(["--so-comentarios", "--repo", "o/r", "--base", "dev", "--autores", "dono", "--pr", "7", "--cwd", c3], { CLAUDE_CONFIG_DIR: join(raiz, "nao-existe") });
    afirmar(ci3.r.status === 0 && ci3.saida.rodada === R2, "o check do CI fecha a cadeia e o `já refutado em` só pelos comentários publicados");
    writeFileSync(arquivo(R1), `${guardado}mudou\n`);
    estado3(r2);
    const mudou = pub3();
    afirmar(mudou.r.status === 1 && mudou.saida.falhas.some((f) => f.includes(`rodada ${R1} (cadeia ou citada) mudou depois do --local`)) && lerEstado().pr.comments.length === 0, "tratamento arquivado trocado depois do --local → 1, nada publicado");
    writeFileSync(arquivo(R1), guardado);

    // A dev avança e o card junta a dev (merge limpo, sem tocar card.txt): H herda a rodada e o QA de r2.
    const outro3 = join(raiz, "outro3");
    git(raiz, "clone", "-q", "-b", "dev", origin, outro3);
    writeFileSync(join(outro3, "dev2.txt"), "dev2\n");
    git(outro3, "add", "-A");
    git(outro3, "commit", "-q", "-m", "dev2");
    git(outro3, "push", "-q", "origin", "dev");
    git(c3, "fetch", "-q", "origin");
    git(c3, "merge", "-q", "--no-edit", "origin/dev");
    const H = git(c3, "rev-parse", "HEAD");
    estado3(H);
    const semVer = pub3();
    afirmar(semVer.r.status === 1 && semVer.saida.falhas.some((f) => f.includes(`nenhum veredito para o head ${H.slice(0, 9)}`)) && lerEstado().pr.comments.length === 0, "o veredito do head revisado R não vale para H: o --publicar em H pede o --local em H");
    const emH = l3();
    afirmar(emH.r.status === 0 && emH.saida.head === H && emH.saida.rodada === R2 && emH.saida.condicoes.qa === true, "--local em H (só merge da dev): a rodada e o QA de r2 valem, sem rodada nova");
    afirmar(emH.saida.notas.includes(`qa: registro herdado do head ${r2.slice(0, 9)} (só merge da dev desde então)`), "a nota diz que o registro do QA foi herdado, e de qual head");
    afirmar(existsSync(join(dirGit3, "esteira", "vereditos", `${H}.json`)), "o --local grava o veredito do próprio H (o Portão local roda de novo em H)");
    // Um commit do card depois da revisão não herda: nem a rodada, nem o QA.
    commitar3("card.txt", "um\ndois\ntres\nquatro\ncinco\n");
    const novoCommit = l3();
    afirmar(novoCommit.r.status === 1 && novoCommit.saida.falhas.some((f) => f.startsWith("pareceres:")) && novoCommit.saida.falhas.some((f) => f.startsWith("qa: nenhuma validação local")), "commit novo no card depois da revisão: nem a rodada nem o QA herdam → 1");

    // O fluxo real do `entregar`: rodada inteira R3 em H3 com achado, a correção vira commit (H4), rodada delta R4
    // desde H3. O `corrigido em H4` de R3 não se prova em H3; vai como bloco no arquivo de R4 e é julgado em H4.
    const H3 = git(c3, "rev-parse", "HEAD");
    const R3 = "codigo-333333333333-20261204T120000";
    const R4 = "codigo-444444444444-20261204T130000";
    gravar3(p177(R3, "revisor", H3, { achados: [{}] }));
    gravar3(p177(R3, "arquiteto", H3));
    const H4 = commitar3("card.txt", "um\ndois\ntres\nquatro\ncinco\nseis\n");
    gravar3(p177(R4, "revisor", H4, { delta: H3 }));
    gravar3(p177(R4, "arquiteto", H4, { delta: H3 }));
    gravarRegistro(dirGit3, { card: 177, head: H4, base: ws3, criterios: [verificado(1, H4, "ev.txt", "ok")] });
    writeFileSync(t3, `<!-- gm:g4 rodada=${R4} -->\nPortão local: verde em ${H4}\n`);
    const soDelta = l3();
    afirmar(soDelta.r.status === 1 && soDelta.saida.falhas.some((f) => f.includes(`rodada ${R3} da cadeia não tem tratamento arquivado`)), "delta sem o tratamento da rodada anterior (nunca arquivável em H3) → 1");
    const blocoR3 = `<!-- gm:g4 rodada=${R3} -->\n${R3}/revisor-1: corrigido em ${H4}\n`;
    writeFileSync(t3, `<!-- gm:g4 rodada=${R4} -->\nPortão local: verde em ${H4}\n${blocoR3}`);
    const comBloco = l3();
    afirmar(comBloco.r.status === 0 && comBloco.saida.rodada === R4, "o bloco `gm:g4 rodada=<anterior>` no arquivo é julgado no head atual: `corrigido em` da correção vale → 0");
    afirmar(existsSync(arquivo(R3)) && readFileSync(arquivo(R3), "utf8") === blocoR3, "o bloco válido do elo anterior é arquivado em rodadas/");
    afirmar(readFileSync(arquivo(R4), "utf8") === `<!-- gm:g4 rodada=${R4} -->\nPortão local: verde em ${H4}\n`, "o arquivo da escolhida guarda só o bloco dela");
    const ver4 = JSON.parse(readFileSync(join(dirGit3, "esteira", "vereditos", `${H4}.json`), "utf8"));
    afirmar(ver4.extras.some((x) => x.rodada === R3 && x.tratamento_sha256 === sha(blocoR3)), "o veredito prende o tratamento do elo anterior");
    estado3(H4);
    const pb4 = pub3();
    afirmar(pb4.r.status === 0 && coms().some((c) => c.body === blocoR3) && coms().at(-1).body.includes(`gm:g4 rodada=${R4}`) && !coms().at(-1).body.includes(R3), "--publicar posta o gm:g4 do elo anterior e o da escolhida, cada um com o seu bloco");
    writeFileSync(t3, `<!-- gm:g4 rodada=${R4} -->\n<!-- gm:g4 rodada=${R3} -->\n${R3}/revisor-1: corrigido em ${"f".repeat(40)}\n`);
    rmSync(arquivo(R3));
    const blocoRuim = l3();
    afirmar(blocoRuim.r.status === 1 && !existsSync(arquivo(R3)) && blocoRuim.saida.falhas.some((f) => f.includes(`(rodada ${R3})`)), "bloco do elo anterior inválido → 1, e não é arquivado");
  }

  console.log("--publicar: sem caminho de máquina (#193)");
  {
    const { caminhosDeMaquina } = await import(join(aqui, "..", "plugins", "gm", "skills", "_esteira", "lib", "sem-caminho.mjs"));
    const { corpoDoParecer } = await import(script);
    const jsonDoCorpo = (corpo) => JSON.parse(corpo.match(/```json\s*([\s\S]*?)```/)[1]);
    const chamadas = () => (existsSync(estado + ".chamadas") ? readFileSync(estado + ".chamadas", "utf8").split("\n").filter(Boolean) : []);
    const escritasDesde = (n) => chamadas().slice(n).filter((c) => c.startsWith("pr comment") || c.startsWith("api -X PATCH"));
    const A2 = `${RODADA}/revisor-2`;
    const CAM = "/home/fulano/ws/planning/193-x/spec.md";
    const arqRevisor = join(comum, "pareceres", RODADA, "revisor.json");
    const gravarComCaminho = () => {
      gravarPareceres(head, ["media", "baixa"]);
      const rev = JSON.parse(readFileSync(arqRevisor, "utf8"));
      rev.artefato = { caminho: CAM, sha256: "a".repeat(64), sha256_corpo: "b".repeat(64) };
      rev.achados[0].evidencia = `ver ${CAM}:3`;
      rev.achados[1].evidencia = "veio de /home/outra/coisa";
      rev.achados[1].sugestao = `abrir ${clone}/feature.txt`;
      writeFileSync(arqRevisor, JSON.stringify(rev));
      return rev;
    };
    const tratar = (texto) => {
      writeFileSync(tratamentoArq, texto);
      const l = local(["--tratamento", tratamentoArq]);
      if (l.r.status !== 0) throw new Error(`--local de preparo: ${l.r.stdout}${l.r.stderr}`);
    };
    const pub = () => rodar(["--publicar", ...base, "--pr", "7", "--tratamento", tratamentoArq]);
    const limpo = `${A1}: corrigido em ${correcao.slice(0, 9)}\n${A2}: aceito: impacto baixo\n`;

    // Critério 1: o parecer sai na cópia publicável; o disco não muda.
    const rev = gravarComCaminho();
    tratar(limpo);
    novoEstado();
    const p1 = pub();
    const doRevisor = lerEstado().pr.comments.find((c) => c.body.startsWith(`<!-- gm:parecer id=${RODADA}/revisor -->`));
    const j = doRevisor ? jsonDoCorpo(doRevisor.body) : null;
    afirmar(p1.r.status === 0 && p1.saida.publicados.length === 2 && j?.artefato?.caminho === "planning/193-x/spec.md", "parecer com artefato.caminho absoluto → publicado com planning/193-x/spec.md");
    afirmar(j?.achados?.[0]?.evidencia === "ver planning/193-x/spec.md:3", "achado que cita o caminho do artefato → cita o caminho publicável");
    afirmar(j?.achados?.[1]?.evidencia === "veio de ‹caminho local›", "achado com outro caminho de máquina → ‹caminho local›");
    afirmar(j?.achados?.[1]?.sugestao === "abrir feature.txt", "raiz da worktree (git worktree list) sai do texto");
    afirmar(doRevisor && caminhosDeMaquina(doRevisor.body).length === 0 && !doRevisor.body.includes(clone), "nenhum caminho de máquina sobra no corpo publicado");
    afirmar(j?.artefato?.sha256 === rev.artefato.sha256 && j?.artefato?.sha256_corpo === rev.artefato.sha256_corpo, "sha256 e sha256_corpo iguais aos do disco");
    afirmar(JSON.parse(readFileSync(arqRevisor, "utf8")).artefato.caminho === CAM, "o parecer em disco segue com o caminho absoluto");

    // Parecer já publicado (com caminho, de antes do #193) e um novo limpo: só o novo sai.
    const original = JSON.parse(readFileSync(arqRevisor, "utf8"));
    novoEstado({ pr: { comments: [{ author: { login: "dono" }, authorAssociation: "OWNER", body: corpoDoParecer(original), url: "https://github.com/o/r/pull/7#issuecomment-900", createdAt: "2026-12-03T10:00:00Z" }] } });
    const p2 = pub();
    afirmar(p2.r.status === 0 && p2.saida.publicados.length === 1 && p2.saida.publicados[0] === `${RODADA}/arquiteto`, "parecer já publicado com caminho não trava: publica só o novo");

    // Critério 2: tratamento com caminho → recusa antes de qualquer escrita.
    const comCaminho = `${A1}: corrigido em ${correcao.slice(0, 9)}\n${A2}: aceito: visto em /home/fulano/x\n`;
    tratar(comCaminho);
    novoEstado();
    let n = chamadas().length;
    const t1 = pub();
    afirmar(t1.r.status === 1 && t1.saida.falhas.includes(`caminho de máquina no corpo de tratamento ${RODADA} (/home/): nada publicado; reescreva o arquivo de --tratamento sem o caminho e rode --local de novo`), "tratamento com /home/fulano/x → 1, a falha nomeia o corpo, o padrão e o remédio");
    afirmar(escritasDesde(n).length === 0 && lerEstado().pr.comments.length === 0, "zero pr comment e zero PATCH (nenhum parecer sai também)");
    afirmar(!t1.saida.falhas.some((f) => f.includes("/home/fulano")), "a falha nunca traz o caminho casado");

    // O mesmo tratamento, já publicado igual por autor permitido → não é conferido.
    const g4Igual = { author: { login: "dono" }, authorAssociation: "OWNER", body: corpoG4(comCaminho.trimEnd()), url: "https://github.com/o/r/pull/7#issuecomment-901", createdAt: "2026-12-03T10:00:00Z" };
    novoEstado({ pr: { comments: [g4Igual] } });
    const t2 = pub();
    afirmar(t2.r.status === 0 && t2.saida.tratamento === "igual", "tratamento com caminho já publicado igual (gm:g4 rodada= de autor permitido) → não conferido, 0");

    // Publicado com corpo diferente: viraria PATCH ou comentário novo → é conferido e recusado.
    novoEstado({ pr: { comments: [{ ...g4Igual, body: corpoG4("x: y") }] } });
    n = chamadas().length;
    const t3 = pub();
    afirmar(t3.r.status === 1 && t3.saida.falhas.some((f) => f.startsWith(`caminho de máquina no corpo de tratamento ${RODADA} (/home/)`)) && escritasDesde(n).length === 0 && (lerEstado().patches ?? []).length === 0, "gm:g4 permitido com corpo diferente e caminho no local → 1, zero pr comment e zero PATCH");

    // Tratamento arquivado de uma rodada extra (elo da cadeia) com ~/x.
    const c4 = join(raiz, "clone4");
    git(raiz, "clone", "-q", "-b", "dev", origin, c4);
    git(c4, "checkout", "-q", "-b", "feat/193-w");
    const commitar4 = (texto) => {
      writeFileSync(join(c4, "w.txt"), texto);
      git(c4, "add", "-A");
      git(c4, "commit", "-q", "-m", "w");
      return git(c4, "rev-parse", "HEAD");
    };
    const dirGit4 = join(c4, ".git");
    const S1 = "codigo-555555555555-20261204T100000";
    const S2 = "codigo-666666666666-20261204T110000";
    const p4 = (rodada, papel, h, { achados = 0, delta = null } = {}) => {
      const p = {
        versao: 1, rodada, id_parecer: `${rodada}/${papel}`, papel, etapa: delta ? "codigo-delta" : "codigo", executor: "claude", executor_pedido: "claude",
        modelo: "m", head_revisado: h, estado: "ok", motivo: null, envio_sha256: null, divergencias: [], resumo: "r", ms: 1,
        ...(delta ? { range: { base: delta, head: h, base_sha: delta } } : {}),
        achados: Array.from({ length: achados }, (_, i) => ({ id: `${rodada}/${papel}-${i + 1}`, severidade: "media", arquivo: "w.txt", linha: 1, titulo: "T", evidencia: "e", sugestao: "s" })),
      };
      mkdirSync(join(dirGit4, "esteira", "pareceres", rodada), { recursive: true });
      writeFileSync(join(dirGit4, "esteira", "pareceres", rodada, `${papel}.json`), JSON.stringify(p));
    };
    const ws4 = join(raiz, "ws4");
    mkdirSync(ws4, { recursive: true });
    writeFileSync(join(ws4, "ev.txt"), "ok");
    const t4 = join(raiz, "tratamento-193.md");
    const l4 = () => rodar(["--local", ...base, "--cwd", c4, "--card", "193", "--tratamento", t4]);
    const w1 = commitar4("um\n");
    p4(S1, "revisor", w1, { achados: 1 });
    p4(S1, "arquiteto", w1);
    gravarRegistro(dirGit4, { card: 193, head: w1, base: ws4, criterios: [verificado(1, w1, "ev.txt", "ok")] });
    writeFileSync(t4, `${S1}/revisor-1: refutado: w.txt:1 já trata o caso, como em ~/x\n`);
    const l41 = l4();
    const w2 = commitar4("um\ndois\n");
    p4(S2, "revisor", w2, { delta: w1 });
    p4(S2, "arquiteto", w2, { delta: w1 });
    gravarRegistro(dirGit4, { card: 193, head: w2, base: ws4, criterios: [verificado(1, w2, "ev.txt", "ok")] });
    writeFileSync(t4, `<!-- gm:g4 rodada=${S2} -->\nPortão local: verde em ${w2}\n`);
    const l42 = l4();
    afirmar(l41.r.status === 0 && l42.r.status === 0 && l42.saida.rodada === S2, "preparo: rodada inteira com tratamento arquivado e delta verde no --local");
    const pub4 = () => rodar(["--publicar", ...base, "--cwd", c4, "--pr", "7", "--card", "193", "--tratamento", t4]);
    const estado4 = (comments = []) => novoEstado({ pr: { headRefOid: w2, headRefName: "feat/193-w", body: "Card: #193\nx", comments } });
    estado4();
    n = chamadas().length;
    const e1 = pub4();
    afirmar(e1.r.status === 1 && e1.saida.falhas.includes(`caminho de máquina no tratamento arquivado da rodada ${S1} (~/): nada publicado; reescreva o arquivo dessa rodada em rodadas/ do card e rode --local de novo`) && escritasDesde(n).length === 0 && lerEstado().pr.comments.length === 0, "tratamento arquivado de rodada extra com ~/x → 1 com o remédio da rodada, zero escritas");
    const arquivado = readFileSync(join(dirGit4, "esteira", "card", "193", "rodadas", `${S1}.md`), "utf8");
    estado4([{ author: { login: "dono" }, authorAssociation: "OWNER", body: arquivado, url: "https://github.com/o/r/pull/7#issuecomment-902", createdAt: "2026-12-03T10:00:00Z" }]);
    const e2 = pub4();
    afirmar(e2.r.status === 0 && e2.saida.tratamentos?.[S1] === "igual", "o mesmo tratamento arquivado já publicado igual → não conferido, 0");
  }

  console.log("uso");
  {
    afirmar(rodar([]).r.status === 2, "sem modo → código 2");
    afirmar(rodar(["--local", "--publicar", "--repo", "o/r"]).r.status === 2, "dois modos → código 2");
    afirmar(rodar(["--publicar", "--repo", "o/r"]).r.status === 2, "--publicar sem --pr → código 2");
    afirmar(rodar(["--so-comentarios", "--repo", "o/r", "--pr", "x"]).r.status === 2, "--pr que não é número → código 2");
    afirmar(rodar(["--local", "--repo", "o/r", "--head", "../x"]).r.status === 2, "--head que não é sha → código 2 (vira nome de arquivo do veredito)");
    afirmar(rodar(["--local", "--repo", "o/r", "--card", "x"]).r.status === 2, "--card que não é número → código 2");
    const semCard = rodar(["--local", "--repo", "o/r", "--exigir-qa"]);
    afirmar(semCard.r.status === 2 && /--exigir-qa precisa de --card/.test(semCard.r.stderr), "--exigir-qa sem --card → código 2");
  }
} finally {
  rmSync(raiz, { recursive: true, force: true });
}

console.log(falhas === 0 ? "\ntudo certo" : `\n${falhas} falha(s)`);
process.exit(falhas === 0 ? 0 : 1);
