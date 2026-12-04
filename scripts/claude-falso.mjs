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
//   implementar  `… --emenda <a>[,<b>] [--juntadas <ids>]`   a sessão de emenda do condutor (#174): estação `emenda`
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
// `emenda` (implementar, modo task, #174): acha um desvio. Não escreve o Toca, não vira o ✅ e não commita; grava a
// proposta em `<git-common-dir>/esteira/emendas/<n>-t<id>-<AAAAMMDDTHHMMSS>.md` e fecha
// `PROXIMO: passo:implementar <pasta> --card <n> --emenda <arquivo>`. Variações, para as guardas do condutor:
// `nome` (outro nome-base), `link: true` (o arquivo é um link simbólico), `subir: true` (o caminho passa por `..`),
// `rascunho: true` (deixa um arquivo sem commit na worktree), `commitar: true` (commita antes de fechar).
// Estação `emenda` (a sessão `--emenda`): escreve as tasks de `tasks` (como o planejar), acrescenta à spec a linha
// `<!-- emenda-falsa -->` e, com `cabecalho: "<id>"`, o `### Emenda <id> · ajuste`; `relato: true` roda o painel
// (`sob-demanda`) e o `relator.mjs` de verdade (com o painel falso do teste) sobre a spec, com o tema da emenda;
// `criterios: "<linha>"` acrescenta uma linha aos critérios de aceite; commita o que mudou (salvo
// `semCommit: true`) e fecha `PROXIMO: passo:implementar <pasta> --card <n>`.
// O início de cada sessão registra em sessoes.jsonl `emendada` (a spec que ela lê traz `<!-- emenda-falsa -->`).
// `emenda` (entregar --merge, #174): desvio com a PR aberta; escreve `tasks`, emenda a spec (`cabecalho` opcional),
// commita e fecha `PROXIMO: passo:implementar`, sem mergear.
// `pedir-qa` (entregar): sem abrir PR, fecha em `PROXIMO: passo:qa` — com `commitar: true`, depois de commitar uma
// correção (o head anda), como o `entregar` cujo portão recusa o head novo sem registro do QA.
// `atualizar` (entregar --merge): a dev anda fora do card, a branch a junta e faz push; fecha em `PROXIMO: … --merge`.
// `vezes: k` vale para as k primeiras chamadas da chave; depois ela deixa de valer e o falso segue a próxima chave, ou o de sempre.
// chave = `<estacao>:<card>:<id da task>` | `<estacao>:<card>` | `<estacao>`, a mais específica vale;
// estacao = spec | plan-tasks | implement | emenda | ship | ship-merge | qa. `caso` (a-e) escolhe o caso da PARADA (padrão b).
// A resposta usa `PROXIMO: passo:<id>`, `PARADA caso=<x>:` e `FIM:`.
// Registro: $FALSO_DIR/sessoes.jsonl, uma linha por início e por fim, com o horário, para provar sobreposição.
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { arquivosDoFalso } from "./falso-arquivo.mjs";

const dir = process.env.FALSO_DIR;
if (!dir) {
  console.error("claude-falso: FALSO_DIR ausente");
  process.exit(2);
}
// #184: escrita compartilhada entre processos falsos (a PR de duas frentes, o contador das emendas) é atômica e sob
// trava; `barreira` e `FALSO_JANELA_MS` só agem no cenário de corrida do condutor-teste.
const { gravarAtomico, comTrava, reservarExclusivo, barreira } = arquivosDoFalso(dir);
const janela = Number(process.env.FALSO_JANELA_MS) || 0;
const abrirJanela = () => {
  if (janela > 0) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, janela);
};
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
  estacao = { "plan-tasks": "plan-tasks", implement: opcao(arg, "--emenda") ? "emenda" : "implement", ship: arg.includes("--merge") ? "ship-merge" : "ship" }[skill];
}
if (!estacao) {
  console.error(`claude-falso: skill desconhecida: ${skill}`);
  process.exit(2);
}
const idTask = task ? task.split("/").pop().split("-")[0] : undefined;
const chaves = [`${estacao}:${card}:${idTask}`, `${estacao}:${card}`, estacao].filter((c) => !c.endsWith(":undefined"));
// O uso de cada chave com `vezes` é contado num arquivo próprio (`vezes-<chave>`, um byte por chamada, por
// append): sessões paralelas de chaves diferentes não reescrevem o claude.json umas por cima das outras.
const arqVezes = (c) => join(dir, `vezes-${c.replace(/[^\w.-]/g, "_")}`);
const usadas = (c) => (existsSync(arqVezes(c)) ? readFileSync(arqVezes(c), "utf8").length : 0);
const vale = (c) => {
  const b = (config.comportamento || {})[c];
  return Boolean(b) && (typeof b.vezes !== "number" || usadas(c) < b.vezes);
};
const chave = chaves.find(vale);
let comportamento = chave ? config.comportamento[chave] : {};
if (chave && typeof comportamento.vezes === "number") appendFileSync(arqVezes(chave), "x");
const cfgCard = (config.cards || {})[card] || {};

const specDaSessao = pasta ? join(planning(), pasta, "spec.md") : null;
const emendada = Boolean(specDaSessao) && existsSync(specDaSessao) && readFileSync(specDaSessao, "utf8").includes("<!-- emenda-falsa -->");
registrar("inicio", { estacao, card, task: idTask, emendada });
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

const comum = () => resolve(process.cwd(), git("rev-parse", "--path-format=absolute", "--git-common-dir").stdout.trim());
const dirTasks = () => join(planning(), pasta, "tasks", ...(cfgCard.fase ? [cfgCard.fase] : []));
const escreverTasks = (lista) => {
  const d = dirTasks();
  mkdirSync(d, { recursive: true });
  for (const t of lista || []) {
    const novas = t.onda !== undefined;
    const linhas = ["❌ Status: Not Started"];
    if (novas) linhas.push(`Onda: ${t.onda}`, `Depende de: ${t.dep && t.dep.length ? t.dep.join(", ") : "—"}`, `Toca: ${t.toca.map((p) => `\`${p}\``).join(", ")}`);
    writeFileSync(join(d, t.nome), [...linhas, "", `# Task ${t.nome}`, ""].join("\n"));
  }
};
// Um carimbo AAAAMMDDTHHMMSS por proposta, distinto mesmo dentro do mesmo segundo (o contador soma segundos).
const carimbo = () => {
  const arq = join(dir, "emendas.cnt");
  const k = comTrava(arq, () => {
    const v = existsSync(arq) ? Number(readFileSync(arq, "utf8")) + 1 : 0;
    gravarAtomico(arq, String(v));
    return v;
  });
  return new Date(Date.UTC(2026, 11, 3, 12, 0, 0) + k * 1000).toISOString().slice(0, 19).replace(/[-:]/g, "");
};

if (estacao === "emenda") {
  await esperar(comportamento.duracaoMs ?? 200);
  const branch = opcao(arg, "--branch");
  const atual = git("branch", "--show-current").stdout.trim();
  if (branch && atual !== branch) fim(`Branch errada.\n\nPARADA caso=b: a worktree está em ${atual}, esperava ${branch}`);
  escreverTasks(comportamento.tasks);
  const arqSpec = join(planning(), pasta, "spec.md");
  let spec = existsSync(arqSpec) ? readFileSync(arqSpec, "utf8") : "";
  if (comportamento.criterios) spec = spec.replace(/(### Crit[ée]rios de aceite\n(?:.*\S.*\n)*)/, `$1${comportamento.criterios}\n`);
  // A marca vai depois do título, fora dos critérios de aceite (que a conferência compara com a âncora).
  spec = spec.includes("\n") ? spec.replace("\n", "\n<!-- emenda-falsa -->\n") : `${spec}\n<!-- emenda-falsa -->\n`;
  if (comportamento.cabecalho) spec += `\n## Emendas\n\n### Emenda ${comportamento.cabecalho} · ajuste\n\nA equipe aprovou.\n`;
  writeFileSync(arqSpec, spec);
  if (comportamento.relato) {
    const esteira = join(dirname(fileURLToPath(import.meta.url)), "..", "plugins", "gm", "skills", "_esteira");
    const cardTxt = `${cab[0].match(/card=(\S+?)(?: |\])/)[1]}`;
    const p = spawnSync(process.execPath, [join(esteira, "painel.mjs"), "sob-demanda", "--card", cardTxt, "--artefato", arqSpec, "--cwd", process.cwd()], { encoding: "utf8" });
    let rodada = null;
    try {
      rodada = JSON.parse(p.stdout).rodada;
    } catch {}
    if (!rodada) fim(`Painel falhou.\n\nPARADA caso=c: painel ${p.status}: ${(p.stderr || "").trim().slice(0, 200)}`);
    const r = spawnSync(process.execPath, [join(esteira, "relator.mjs"), "--rodada", rodada, "--card", cardTxt, "--tema", `Emenda ${comportamento.cabecalho} · ajuste`, "--sem-argumento", "--cwd", process.cwd()], { encoding: "utf8" });
    if (r.status !== 0) fim(`Relator falhou.\n\nPARADA caso=c: relator ${r.status}: ${(r.stderr || "").trim().slice(0, 200)}`);
  }
  if (!comportamento.semCommit) {
    git("add", "-A");
    git("commit", "-q", "-m", `docs(${card}): emenda da spec`, "-m", `Card: #${card}`);
  }
  fim(`Emenda aplicada pela equipe.\n\nPROXIMO: passo:implementar ${pasta} --card ${card}`);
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

  if (comportamento.acao === "emenda") {
    const pastaEmendas = join(comum(), "esteira", "emendas");
    mkdirSync(pastaEmendas, { recursive: true, mode: 0o700 });
    const nome = comportamento.nome || `${card}-t${idTask}-${carimbo()}.md`;
    let valor = join(pastaEmendas, nome);
    if (comportamento.link) {
      const fora = join(dir, `fora-${nome}`);
      writeFileSync(fora, "proposta fora da pasta\n");
      symlinkSync(fora, valor);
    } else if (comportamento.subir) {
      writeFileSync(join(pastaEmendas, "..", nome), "proposta fora da pasta\n", { mode: 0o600 });
      valor = `${pastaEmendas}/../emendas/../${nome}`;
    } else {
      writeFileSync(valor, `# Proposta de emenda da task ${idTask}\n\nO código contradiz a spec.\n`, { mode: 0o600 });
    }
    if (comportamento.rascunho) writeFileSync(join(process.cwd(), "rascunho.txt"), "rascunho do desvio\n");
    if (comportamento.commitar) {
      writeFileSync(join(process.cwd(), `antes-t${idTask}.txt`), "commit antes do desvio\n");
      git("add", `antes-t${idTask}.txt`);
      git("commit", "-q", "-m", `wip: task ${idTask}`, "-m", `Card: #${card}`);
    }
    fim(`Desvio da spec: proposta gravada.\n\nPROXIMO: passo:implementar ${pasta} --card ${card} --emenda ${valor}`);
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
  barreira();
  // #184: duas frentes no mesmo FALSO_DIR contavam a pasta juntas e gravavam o mesmo número; o `link` exclusivo
  // reserva o número, e quem perde tenta o seguinte.
  const primeiro = 100 + readdirSync(pdir).length + 1;
  abrirJanela();
  const numero = reservarExclusivo(pdir, primeiro, (n) =>
    JSON.stringify({ number: n, state: "OPEN", url: `https://github.com/falso/falso/pull/${n}`, headRefName: branch, baseRefName: "dev", mergedAt: null }),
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

if (estacao === "ship-merge" && comportamento.acao === "emenda") {
  // #174: desvio achado com a PR aberta. Emenda a spec (com `cabecalho`, o `### Emenda`), escreve as `tasks`,
  // commita e fecha `PROXIMO: passo:implementar`, sem mergear.
  await esperar(comportamento.duracaoMs ?? 200);
  escreverTasks(comportamento.tasks);
  const arqSpec = join(planning(), pasta, "spec.md");
  let spec = existsSync(arqSpec) ? readFileSync(arqSpec, "utf8") : "";
  spec = spec.includes("\n") ? spec.replace("\n", "\n<!-- emenda-falsa -->\n") : `${spec}\n<!-- emenda-falsa -->\n`;
  if (comportamento.cabecalho) spec += `\n## Emendas\n\n### Emenda ${comportamento.cabecalho} · ajuste\n\nSem relato.\n`;
  writeFileSync(arqSpec, spec);
  git("add", "-A");
  git("commit", "-q", "-m", `docs(${card}): emenda da spec com a PR aberta`, "-m", `Card: #${card}`);
  fim(`Emenda com a PR aberta.\n\nPROXIMO: passo:implementar ${pasta} --card ${card}`);
}

if (estacao === "ship-merge") {
  await esperar(comportamento.duracaoMs ?? 200);
  const branch = git("branch", "--show-current").stdout.trim();
  const pdir = join(dir, "prs");
  barreira();
  for (const f of existsSync(pdir) ? readdirSync(pdir) : []) {
    const p = JSON.parse(readFileSync(join(pdir, f), "utf8"));
    if (p.headRefName === branch && p.state === "OPEN") {
      gravarAtomico(join(pdir, f), JSON.stringify({ ...p, state: "MERGED", mergedAt: new Date().toISOString() }));
      fim(`Merge feito.\n\nFIM: PR #${p.number} na dev; o card espera o trem do /gm-release`);
    }
  }
  fim(`Sem PR aberta para esta branch.\n\nPARADA caso=e: sem PR aberta`);
}
