#!/usr/bin/env node
// `claude` falso dos testes do condutor (scripts/condutor-teste.mjs) e do ensaio (scripts/esteira-ensaio.mjs).
// Nunca chama o Claude nem gasta cota. O teste cria um shim executável chamado `claude` (pasta temporária, à
// frente do PATH) que roda este arquivo.
//
// Chamada que ele entende (a sessão filha do condutor):
//   claude -p "<prompt>" --permission-mode auto --permission-prompts none --add-dir <d> --output-format stream-json …
// Com `stream-json` no argv escreve uma linha `{"type":"system","subtype":"init"}` no começo e a linha `result` no
// fim (JSONL, como o `claude -p` real); com `json`, só a linha `result`.
// A primeira linha do prompt é `[esteira passo=<id> card=<repo>#<n> fase=<k>]`, o argumento vem na última
// linha `Argumento: …`, e o cwd é a worktree. Ele emula o efeito da estação:
//   especificar  `#n`                      escreve planning/<pasta>/spec.md e sensibilidade.json (sem commit)
//   planejar     `<pasta> --card n`        escreve as tasks de cards[n].tasks (sem commit)
//   implementar  `… --task <arq>`          cria o arquivo do Toca:, vira o ✅ da task (salvo nas ações `*-sem-check`) e commita (Card: #n)
//   implementar  `<pasta> --card n --criterio k`  commita uma correção (correcao-criterio-<k>.txt) e fecha em `PROXIMO: passo:qa`
//   entregar     `… --card n`              abre a PR (estado em prs/)
//   entregar     `… --card n --merge`      mergeia a PR (estado em prs/) e fecha em FIM
//   qa           `<pasta> --card n [--superficie cli]`  fecha em FIM (o argumento fica no prompt gravado); com
//                `cards[n].criterios` ([k, …]) grava antes o registro de QA do head em
//                `<git-common-dir>/esteira/qa/<n>/<head>.json`, todos `verificado`
//
// Estado: $FALSO_DIR/claude.json
//   {duracaoMs, planning, cards: {"<n>": {pasta, fase, criterios, tasks: [{nome, onda, dep, toca}]}},
//    comportamento: {"<chave>": {acao: "parada"|"semlinha"|"proximo"|"dormir"|"trabalhar"|"fora"|"pedir-qa"|"fim"|"fim-sem-check"|"proximo-sem-check",
//                                 motivo, linha, caminho, duracaoMs, commitar, vezes}}}
// `proximo`: em qualquer estação, não faz nada (com `commitar: true`, commita antes uma correção; com `criarTask:
// <caminho>`, escreve e commita essa task pendente) e fecha com a `linha` dada, tal qual (ex.:
// `PROXIMO: passo:implementar <pasta> --card 5 --criterio 1`).
// `dormir`: fica parado sem escrever nada por `duracaoMs` (padrão 10 min) e depois segue normal; `sujar: <arquivo>`
// deixa esse arquivo não commitado antes, e `travarIndex: true` deixa um index.lock no git-dir da worktree.
// `trabalhar`: laço de CPU por `duracaoMs` sem escrever nada (o vigia não pode matá-lo) e depois segue normal.
// `fim` (implementar): faz a task como sempre (Toca, ✅, commit) e fecha em `FIM`, e não em `PROXIMO` (#163).
// `fim-sem-check` (implementar): escreve o Toca e commita sem virar o ✅, e fecha em `FIM`.
// `proximo-sem-check` (implementar): escreve o Toca e commita sem virar o ✅, e fecha no `PROXIMO` de sempre.
// `pedir-qa` (entregar): sem abrir PR, fecha em `PROXIMO: passo:qa` — com `commitar: true`, depois de commitar uma
// correção (o head anda), como o `entregar` cujo portão recusa o head novo sem registro do QA.
// `atualizar` (entregar --merge): a dev anda fora do card, a branch a junta e faz push; fecha em `PROXIMO: … --merge`.
// `vezes: k` vale para as k primeiras chamadas da chave; depois ela sai do claude.json e o falso segue o de sempre.
// chave = `<estacao>:<card>:<id da task>` | `<estacao>:<card>` | `<estacao>`, a mais específica vale;
// estacao = spec | plan-tasks | implement | ship | ship-merge | qa. `caso` (a-e) escolhe o caso da PARADA (padrão b).
// A resposta usa `PROXIMO: passo:<id>`, `PARADA caso=<x>:` e `FIM:`.
// Registro: $FALSO_DIR/sessoes.jsonl, uma linha por início e por fim, com o horário, para provar sobreposição.
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

const dir = process.env.FALSO_DIR;
if (!dir) {
  console.error("claude-falso: FALSO_DIR ausente");
  process.exit(2);
}
const argv = process.argv.slice(2);
const prompt = argv[argv.indexOf("-p") + 1] || "";
const primeira = prompt.split("\n")[0].trim();
let m = null;
// `[esteira passo=<id> card=<repo>#<n> fase=<k>]` e, no corpo, a última linha `Argumento: <arg>`.
// Mapeia o passo para a estação que o falso emula.
const cab = /^\[esteira passo=([a-z-]+) card=\S*?#(\d+)(?: fase=\S+)?\]$/.exec(primeira);
if (cab) {
  const arg = [...prompt.matchAll(/^Argumento: (.*)$/gm)].pop()?.[1] ?? "";
  const skillDe = { especificar: "spec", planejar: "plan-tasks", implementar: "implement", entregar: "ship", qa: "qa" }[cab[1]];
  m = skillDe ? [primeira, skillDe, arg] : null;
}
const config = existsSync(join(dir, "claude.json")) ? JSON.parse(readFileSync(join(dir, "claude.json"), "utf8")) : {};
// config.planning (caminho absoluto): planning fora do repo, em <workspace>/planning/.
const planning = () => config.planning || join(process.cwd(), "planning");
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

function opcao(arg, flag) {
  const i = arg.indexOf(`${flag} `);
  return i < 0 ? undefined : arg.slice(i + flag.length + 1).split(/\s+/)[0];
}
const registrar = (evento, extra = {}) => appendFileSync(join(dir, "sessoes.jsonl"), JSON.stringify({ evento, t: Date.now(), pid: process.pid, cwd: process.cwd(), ...extra }) + "\n");
const stream = argv.includes("stream-json");
if (stream) process.stdout.write(JSON.stringify({ type: "system", subtype: "init", session_id: `falso-${process.pid}` }) + "\n");
const responder = (texto) => {
  process.stdout.write(JSON.stringify({ type: "result", subtype: "success", is_error: false, result: texto, session_id: `falso-${process.pid}` }) + "\n");
  process.exit(0);
};
const git = (...a) => spawnSync("git", ["-c", "user.name=falso", "-c", "user.email=falso@falso", "-c", "commit.gpgsign=false", ...a], { cwd: process.cwd(), encoding: "utf8" });

if (!m) {
  console.error(`claude-falso: prompt sem o marcador [esteira passo=…] na primeira linha: ${primeira}`);
  process.exit(2);
}
const skill = m[1]; // estação que o falso emula
const arg = m[2];

let card;
let estacao;
let task;
let pasta;
if (skill === "spec") {
  estacao = "spec";
  card = /^#(\d+)/.exec(arg)?.[1] ?? cab?.[2];
} else if (skill === "qa") {
  estacao = "qa";
  card = opcao(arg, "--card") ?? cab?.[2];
  pasta = arg.split(/\s+/)[0];
} else {
  pasta = arg.split(/\s+/)[0];
  card = opcao(arg, "--card") ?? cab?.[2];
  task = opcao(arg, "--task");
  estacao = { "plan-tasks": "plan-tasks", implement: "implement", ship: arg.includes("--merge") ? "ship-merge" : "ship" }[skill];
}
if (!estacao) {
  console.error(`claude-falso: skill desconhecida: ${skill}`);
  process.exit(2);
}
const idTask = task ? task.split("/").pop().split("-")[0] : undefined;
const chaves = [`${estacao}:${card}:${idTask}`, `${estacao}:${card}`, estacao].filter((c) => !c.endsWith(":undefined"));
const chave = chaves.find((c) => (config.comportamento || {})[c]);
let comportamento = chave ? config.comportamento[chave] : {};
if (chave && typeof comportamento.vezes === "number") {
  if (comportamento.vezes <= 1) delete config.comportamento[chave];
  else config.comportamento[chave] = { ...comportamento, vezes: comportamento.vezes - 1 };
  writeFileSync(join(dir, "claude.json"), JSON.stringify(config, null, 2));
}
const cfgCard = (config.cards || {})[card] || {};

registrar("inicio", { estacao, card, task: idTask });
const fim = (texto) => {
  registrar("fim", { estacao, card, task: idTask });
  responder(texto);
};

if (comportamento.acao === "dormir") {
  // Deixa a worktree como uma sessão real que travou no meio: arquivo não commitado e o index.lock do git.
  if (comportamento.sujar) writeFileSync(join(process.cwd(), comportamento.sujar), "trabalho pela metade\n");
  if (comportamento.travarIndex) writeFileSync(join(git("rev-parse", "--absolute-git-dir").stdout.trim(), "index.lock"), "");
  await esperar(comportamento.duracaoMs ?? 10 * 60 * 1000);
}
if (comportamento.acao === "trabalhar") {
  const ate = Date.now() + (comportamento.duracaoMs ?? 1000);
  while (Date.now() < ate) {
    // laço de CPU, sem saída
  }
}
// A `duracaoMs` do dormir/trabalhar já foi gasta: o resto da estação usa a espera de sempre.
if (["dormir", "trabalhar"].includes(comportamento.acao)) comportamento = { ...comportamento, duracaoMs: undefined };
if (comportamento.acao === "parada") {
  const motivo = comportamento.motivo || "parada pedida pelo teste";
  fim(`Parei.\n\nPARADA caso=${comportamento.caso || "b"}: ${motivo}`);
}
if (comportamento.acao === "semlinha") fim("Terminei, mas esqueci a linha de despacho.");
if (comportamento.acao === "proximo") {
  await esperar(comportamento.duracaoMs ?? 100);
  if (comportamento.commitar) {
    writeFileSync(join(process.cwd(), "correcao.txt"), `correção ${Date.now()} ${process.pid}\n`);
    git("add", "correcao.txt");
    git("commit", "-q", "-m", "fix: correção pedida ao entregar", "-m", `Card: #${card}`);
  }
  if (comportamento.criarTask) {
    const alvo = join(process.cwd(), comportamento.criarTask);
    mkdirSync(dirname(alvo), { recursive: true });
    writeFileSync(alvo, `❌ Status: Not Started\n\n# Task ${comportamento.criarTask.split("/").pop()}\n`);
    git("add", comportamento.criarTask);
    git("commit", "-q", "-m", "docs: task nova pedida ao entregar", "-m", `Card: #${card}`);
  }
  fim(`Pedido o próximo passo.\n\n${comportamento.linha || `PROXIMO: passo:qa ${pasta ?? ""} --card ${card}`}`);
}

if (estacao === "qa") {
  await esperar(comportamento.duracaoMs ?? 100);
  if (Array.isArray(cfgCard.criterios)) {
    const head = git("rev-parse", "HEAD").stdout.trim();
    const comum = git("rev-parse", "--path-format=absolute", "--git-common-dir").stdout.trim();
    const d = join(comum, "esteira", "qa", String(card));
    mkdirSync(d, { recursive: true });
    const criterios = cfgCard.criterios.map((k) => ({ k, texto: `critério ${k}`, estado: "verificado", motivo: null, evidencia: null }));
    writeFileSync(join(d, `${head}.json`), JSON.stringify({ versao: 1, card: Number(card), head, base: process.cwd(), criterios_sha256: null, atualizado: new Date().toISOString(), criterios }));
  }
  fim(`QA feito.\n\nFIM: qa aprovado`);
}

if (estacao === "spec") {
  const d = join(planning(), cfgCard.pasta || `${card}-falso`);
  mkdirSync(d, { recursive: true });
  writeFileSync(join(d, "spec.md"), `# Spec falsa do #${card}\n`);
  writeFileSync(join(d, "sensibilidade.json"), "{}\n");
  // Como o /gm-spec real num repo que guarda a spec (o #74 da validação do #79): cria a branch do card
  // na worktree da spec, commita a pasta e publica.
  if (comportamento.acao === "commitar" && comportamento.branch) {
    git("checkout", "-q", "-b", comportamento.branch);
    git("add", "planning");
    git("commit", "-q", "-m", `spec do #${card}`);
    git("push", "-q", "-u", "origin", comportamento.branch);
  }
  const p = `${cfgCard.pasta || `${card}-falso`} --card ${card}`;
  fim(`Spec escrita.\n\nPROXIMO: passo:planejar ${p}`);
}

if (estacao === "plan-tasks") {
  const d = join(planning(), pasta, "tasks", ...(cfgCard.fase ? [cfgCard.fase] : []));
  mkdirSync(d, { recursive: true });
  for (const t of cfgCard.tasks || []) {
    const novas = t.onda !== undefined;
    const linhas = ["❌ Status: Not Started"];
    if (novas) linhas.push(`Onda: ${t.onda}`, `Depende de: ${t.dep && t.dep.length ? t.dep.join(", ") : "—"}`, `Toca: ${t.toca.map((p) => `\`${p}\``).join(", ")}`);
    writeFileSync(join(d, t.nome), [...linhas, "", `# Task ${t.nome}`, ""].join("\n"));
  }
  fim(`Tasks escritas.\n\nPROXIMO: passo:implementar ${pasta} --card ${card}`);
}

if (estacao === "implement") {
  const branch = opcao(arg, "--branch");
  const atual = git("branch", "--show-current").stdout.trim();
  if (branch && atual !== branch) fim(`Branch errada.\n\nPARADA caso=b: a worktree está em ${atual}, esperava ${branch}`);
  await esperar(comportamento.duracaoMs ?? config.duracaoMs ?? 1000);
  const criterio = opcao(arg, "--criterio");
  if (criterio !== undefined) {
    writeFileSync(join(process.cwd(), `correcao-criterio-${criterio}.txt`), `critério ${criterio} corrigido ${Date.now()}\n`);
    git("add", "-A");
    const c = git("commit", "-q", "-m", `fix: critério ${criterio} (#${card})`, "-m", `Card: #${card}`);
    if (c.status !== 0) fim(`Commit falhou.\n\nPARADA caso=c: ${c.stderr.trim()}`);
    fim(`Critério ${criterio} corrigido.\n\nPROXIMO: passo:qa ${pasta} --card ${card}`);
  }

  const arquivo = resolve(process.cwd(), task); // relativo à raiz, ou absoluto (planning no workspace)
  const texto = readFileSync(arquivo, "utf8");
  const toca = /^Toca:\s*(.*)$/m.exec(texto)?.[1];
  const caminhos = toca ? [...toca.matchAll(/`([^`]+)`/g)].map((x) => x[1]) : [`feito/t${idTask}.txt`];
  const alvo = caminhos[0].endsWith("/") ? `${caminhos[0]}t${idTask}.txt` : caminhos[0];
  const escrever = (rel, conteudo) => {
    mkdirSync(dirname(join(process.cwd(), rel)), { recursive: true });
    writeFileSync(join(process.cwd(), rel), conteudo);
  };
  escrever(alvo, `task ${idTask}\n`);
  if (comportamento.acao === "fora") escrever(comportamento.caminho, `task ${idTask} mentiu no Toca\n`);
  const marcar = !["fim-sem-check", "proximo-sem-check"].includes(comportamento.acao);
  if (marcar) writeFileSync(arquivo, texto.replace(/^❌ Status: Not Started/, "✅ Status: Complete"));
  git("add", "-A");
  const c = git("commit", "-q", "-m", `feat: task ${idTask} (#${card})`, "-m", `Card: #${card}`);
  if (c.status !== 0) fim(`Commit falhou.\n\nPARADA caso=b: ${c.stderr.trim()}`);
  if (comportamento.acao === "fim" || comportamento.acao === "fim-sem-check") fim(`Task ${idTask} entregue.\n\nFIM: task ${idTask} entregue, sem push por ser modo task`);
  fim(`Task ${idTask} feita.\n\nPROXIMO: passo:implementar ${pasta} --card ${card}`);
}

if (estacao === "ship" && comportamento.acao === "pedir-qa") {
  await esperar(comportamento.duracaoMs ?? 200);
  if (comportamento.commitar) {
    writeFileSync(join(process.cwd(), "correcao.txt"), `correção ${Date.now()} ${process.pid}\n`);
    git("add", "correcao.txt");
    git("commit", "-q", "-m", "fix: achado do painel", "-m", `Card: #${card}`);
  }
  fim(`Portão local recusou o head: qa: sem registro.\n\nPROXIMO: passo:qa ${pasta} --card ${card}`);
}

if (estacao === "ship") {
  await esperar(comportamento.duracaoMs ?? 200);
  const branch = git("branch", "--show-current").stdout.trim();
  const pdir = join(dir, "prs");
  mkdirSync(pdir, { recursive: true });
  const numero = 100 + readdirSync(pdir).length + 1;
  writeFileSync(
    join(pdir, `${numero}.json`),
    JSON.stringify({ number: numero, state: "OPEN", url: `https://github.com/falso/falso/pull/${numero}`, headRefName: branch, baseRefName: "dev", mergedAt: null }),
  );
  fim(`PR #${numero} aberta.\n\nPROXIMO: passo:entregar ${pasta} --card ${card} --merge`);
}

// `atualizar` (entregar --merge): a `dev` da origem ganha um commit fora do card, a branch a junta (merge limpo) e
// faz push, e o passo fecha em `PROXIMO: passo:entregar … --merge`, como o `atualizar` do `merge-dev` com CI.
if (estacao === "ship-merge" && comportamento.acao === "atualizar") {
  await esperar(comportamento.duracaoMs ?? 200);
  git("fetch", "-q", "origin", "dev");
  const env = { ...process.env, GIT_INDEX_FILE: join(dir, `index-atualizar-${process.pid}`) };
  const g = (entrada, ...a) => spawnSync("git", ["-c", "user.name=falso", "-c", "user.email=falso@falso", ...a], { cwd: process.cwd(), encoding: "utf8", env, input: entrada });
  g(undefined, "read-tree", "origin/dev");
  const blob = g(`da dev ${Date.now()}\n`, "hash-object", "-w", "--stdin").stdout.trim();
  g(undefined, "update-index", "--add", "--cacheinfo", `100644,${blob},da-dev-${process.pid}.txt`);
  const arvore = g(undefined, "write-tree").stdout.trim();
  const novo = g(undefined, "commit-tree", arvore, "-p", "origin/dev", "-m", "dev anda fora do card").stdout.trim();
  git("push", "-q", "origin", `${novo}:refs/heads/dev`);
  git("fetch", "-q", "origin", "dev");
  git("merge", "-q", "--no-edit", "origin/dev");
  git("push", "-q", "origin", "HEAD");
  fim(`A PR juntou a dev.\n\nPROXIMO: passo:entregar ${pasta} --card ${card} --merge`);
}

if (estacao === "ship-merge") {
  await esperar(comportamento.duracaoMs ?? 200);
  const branch = git("branch", "--show-current").stdout.trim();
  const pdir = join(dir, "prs");
  for (const f of existsSync(pdir) ? readdirSync(pdir) : []) {
    const p = JSON.parse(readFileSync(join(pdir, f), "utf8"));
    if (p.headRefName === branch && p.state === "OPEN") {
      writeFileSync(join(pdir, f), JSON.stringify({ ...p, state: "MERGED", mergedAt: new Date().toISOString() }));
      fim(`Merge feito.\n\nFIM: PR #${p.number} na dev; o card espera o trem do /gm-release`);
    }
  }
  fim(`Sem PR aberta para esta branch.\n\nPARADA caso=e: sem PR aberta`);
}
