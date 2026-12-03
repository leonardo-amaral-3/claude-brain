#!/usr/bin/env node
// Prova o núcleo do QA (R5) e o adaptador `cli`: allowlist do console, classificação `inconclusivo`,
// nenhum retry na asserção, teto de 5 MB, hashes da evidência, host de ensaio, a trava por repo
// serializando duas execuções, o `qa.mjs` de ponta a ponta e a casa temporária que ele impõe (fim do
// arquivo). Sem rede, sem cota, sem `claude`.
// Uso: node scripts/qa-teste/nucleo.mjs
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const raiz = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const qaDir = join(raiz, "plugins", "gm", "skills", "_esteira", "qa");
const N = await import(pathToFileURL(join(qaDir, "nucleo.mjs")).href);
const { criar: criarCli } = await import(pathToFileURL(join(qaDir, "cli.mjs")).href);

let falhas = 0;
const afirmar = (ok, msg) => {
  console.log(`  ${ok ? "ok  " : "FALHA"} ${msg}`);
  if (!ok) falhas++;
};
const tmp = mkdtempSync(join(tmpdir(), "qa-nucleo-"));
const git = (cwd, ...a) => spawnSync("git", a, { cwd, encoding: "utf8" });
const repo = join(tmp, "repo");
mkdirSync(repo);
git(repo, "init", "-q");
git(repo, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "i");
const head = git(repo, "rev-parse", "HEAD").stdout.trim();

console.log("allowlist do console");
const lista = N.carregarAllowlist();
const f = N.filtrarConsole(
  [
    { tipo: "error", texto: "Failed to load resource: favicon.ico 404 (Not Found)" },
    { tipo: "error", texto: "Uncaught TypeError: x is undefined" },
    { tipo: "warning", texto: "[vite] connecting..." },
    { tipo: "log", texto: "[vite] connecting..." },
  ],
  lista
);
afirmar(f.ignoradas.length === 2 && f.sobra.length === 2, "a allowlist padrão cobre favicon e vite (por tipo) e deixa o erro real");
afirmar(f.sobra.some((e) => e.texto.startsWith("Uncaught")), "o erro do app sobra no log");
afirmar(f.sobra.some((e) => e.tipo === "log"), "o padrão com `tipo` não cobre outro tipo");

console.log("host de ensaio");
afirmar(N.hostPermitido("http://127.0.0.1:4173/").ok && N.hostPermitido("http://localhost:3000").ok, "loopback é permitido");
afirmar(!N.hostPermitido("https://app.exemplo.com.br/").ok, "host de produção é recusado");
afirmar(N.hostPermitido("https://ensaio.exemplo.com.br/", ["ensaio.exemplo.com.br"]).ok, "host de ensaio listado na política é permitido");

console.log("classificação e nenhum retry");
const adaptadorDe = (roteiro) => {
  let n = 0;
  return {
    chamadas: () => n,
    async executar() {
      const r = roteiro[n++];
      if (r instanceof Error) throw r;
      return { passou: r, asercao: "a", passos: ["p"], detalhe: r ? "ok" : "falhou", console: [], print: { nome: "p.txt", conteudo: "x" } };
    },
  };
};
let a = adaptadorDe([true]);
let r = await N.executarCriterio(a, { k: 1 }, {});
afirmar(r.estado === "verificado" && a.chamadas() === 1, "passou de primeira: verificado, uma execução só");
a = adaptadorDe([false, false]);
r = await N.executarCriterio(a, { k: 1 }, {});
afirmar(r.estado === "reprovado" && a.chamadas() === 2, "falhou duas vezes: reprovado, e não passa de duas execuções");
a = adaptadorDe([false, true]);
r = await N.executarCriterio(a, { k: 1 }, {});
afirmar(r.estado === "inconclusivo" && a.chamadas() === 2 && /divergem/.test(r.motivo), "as duas divergem: inconclusivo, nunca verificado");
a = adaptadorDe([new Error("browser caiu")]);
r = await N.executarCriterio(a, { k: 1 }, {});
afirmar(r.estado === "inconclusivo" && a.chamadas() === 1 && /browser caiu/.test(r.motivo), "adaptador que lança: inconclusivo");
a = { async executar() { return { passou: true, asercao: "a", passos: [], detalhe: "ok", console: [], print: null }; } };
r = await N.executarCriterio(a, { k: 1 }, {});
afirmar(r.estado === "inconclusivo" && /print/.test(r.motivo), "passou sem print: inconclusivo");

console.log("evidência: modos, hashes e teto");
const allow = lista;
const tentativa = { passou: true, asercao: "painel visível", passos: ["abrir", "ver"], detalhe: "ok", console: [{ tipo: "error", texto: "favicon.ico 404 (Not Found)" }, { tipo: "error", texto: "boom" }], print: { nome: "print.png", conteudo: Buffer.from("PNGDATA") } };
const ws = join(tmp, "ws");
const ev = N.gravarEvidencia({ modo: "local", workspace: ws, repoDir: repo, repoNome: "app", card: 5, k: 2, tentativa, tentativas: [tentativa], estado: "verificado", motivo: "ok", head, executor: "claude", allowlist: allow });
afirmar(ev.arquivos.every((x) => x.startsWith("claude/qa/app/5/2/")) && ev.head === head && ev.executor === "claude", "local: <WS>/claude/qa/<repo>/<card>/<k>/, com head e executor");
afirmar(ev.arquivos.length === 3 && ev.sha256.length === 3, "print, console e resultado, um sha256 por arquivo");
afirmar(ev.arquivos.every((x, i) => createHash("sha256").update(readFileSync(join(ws, x))).digest("hex") === ev.sha256[i]), "cada sha256 confere com o arquivo no disco");
const consoleLog = readFileSync(join(ws, ev.arquivos.find((x) => x.endsWith("console.log"))), "utf8");
afirmar(consoleLog.includes("boom") && !consoleLog.includes("favicon"), "o console.log gravado já vem filtrado");
const res = JSON.parse(readFileSync(join(ws, ev.arquivos.find((x) => x.endsWith("resultado.json"))), "utf8"));
afirmar(res.asercao === "painel visível" && res.passos.length === 2 && res.console_filtrado === 1, "resultado.json nomeia a asserção e os passos");
const ev2 = N.gravarEvidencia({ modo: "repo", repoDir: repo, repoNome: "app", card: 5, pastaPlanning: "5-x", k: 1, tentativa, tentativas: [tentativa], estado: "verificado", motivo: "ok", head, executor: "claude", allowlist: allow });
afirmar(ev2.arquivos[0].startsWith("planning/5-x/qa/1/") && existsSync(join(repo, ev2.arquivos[0])), "repo: planning/<pasta>/qa/<k>/");
const grande = { ...tentativa, print: { nome: "print.png", conteudo: Buffer.alloc(N.TETO_BYTES + 1) } };
let erro = null;
try {
  N.gravarEvidencia({ modo: "local", workspace: ws, repoDir: repo, repoNome: "app", card: 5, k: 9, tentativa: grande, tentativas: [grande], estado: "verificado", motivo: "ok", head, executor: "claude", allowlist: allow });
} catch (e) {
  erro = e;
}
afirmar(erro && /5 MB/.test(erro.message) && !existsSync(join(ws, "claude/qa/app/5/9")), "acima de 5 MB: recusa e não grava nada");
erro = null;
try {
  N.gravarEvidencia({ modo: "nuvem", repoDir: repo, repoNome: "app", card: 5, k: 1, tentativa, tentativas: [tentativa], estado: "verificado", motivo: "", head, executor: "c", allowlist: allow });
} catch (e) {
  erro = e;
}
afirmar(!!erro, "modo de evidência inválido é recusado");

console.log("trava por repo");
const lockArq = join(N.dirComumGit(repo), "esteira", "qa.lock");
const scriptTrava = join(tmp, "trava.mjs");
writeFileSync(
  scriptTrava,
  `import { appendFileSync } from "node:fs";
import { comTrava } from ${JSON.stringify(pathToFileURL(join(qaDir, "nucleo.mjs")).href)};
const [repo, log, nome] = process.argv.slice(2);
await comTrava(repo, async () => {
  appendFileSync(log, nome + " entrou " + Date.now() + "\\n");
  await new Promise((r) => setTimeout(r, 400));
  appendFileSync(log, nome + " saiu " + Date.now() + "\\n");
});
`
);
const logTrava = join(tmp, "trava.log");
const filho = (nome) => new Promise((res) => spawn(process.execPath, [scriptTrava, repo, logTrava, nome], { stdio: "inherit" }).on("exit", res));
const codigos = await Promise.all([filho("A"), filho("B")]);
const ev3 = readFileSync(logTrava, "utf8").trim().split("\n").map((l) => l.split(" "));
afirmar(codigos.every((c) => c === 0) && ev3.length === 4, "dois QAs do mesmo repo terminam");
afirmar(ev3[0][1] === "entrou" && ev3[1][1] === "saiu" && ev3[0][0] === ev3[1][0] && ev3[2][1] === "entrou" && ev3[3][1] === "saiu", "a trava serializa: o segundo só entra depois do primeiro sair");
afirmar(!existsSync(lockArq), "a trava é solta no fim");
mkdirSync(dirname(lockArq), { recursive: true });
writeFileSync(lockArq, "999999");
let ocupou = false;
await N.comTrava(repo, async () => (ocupou = true), { esperaMs: 500 });
afirmar(ocupou, "trava de pid morto é tomada");
writeFileSync(lockArq, String(process.pid));
erro = null;
try {
  await N.comTrava(repo, async () => {}, { esperaMs: 200 });
} catch (e) {
  erro = e;
}
afirmar(erro && /ocupada/.test(erro.message), "trava de pid vivo faz esperar e desistir com motivo");
rmSync(lockArq, { force: true });
// Quem perdeu a trava no meio (outro a tomou) não apaga a trava do outro no fim.
await N.comTrava(repo, async () => {
  writeFileSync(lockArq, `${process.pid} ficha-de-outro`);
});
afirmar(existsSync(lockArq) && readFileSync(lockArq, "utf8") === `${process.pid} ficha-de-outro`, "no fim, só solta a trava que ainda é sua");
rmSync(lockArq, { force: true });
// Dez processos disputando uma trava de pid morto: um de cada vez, nunca dois dentro.
{
  writeFileSync(lockArq, "999999 morta");
  const dentro = join(tmp, "dentro");
  const disputa = join(tmp, "disputa.mjs");
  writeFileSync(
    disputa,
    `import { comTrava } from ${JSON.stringify(pathToFileURL(join(qaDir, "nucleo.mjs")).href)};
import { appendFileSync, existsSync, writeFileSync, rmSync } from "node:fs";
await comTrava(${JSON.stringify(repo)}, async () => {
  if (existsSync(${JSON.stringify(dentro)})) appendFileSync(${JSON.stringify(join(tmp, "colisao"))}, "x");
  writeFileSync(${JSON.stringify(dentro)}, "1");
  await new Promise((r) => setTimeout(r, 30));
  rmSync(${JSON.stringify(dentro)});
}, { passoMs: 5 });
`
  );
  const filhos = Array.from({ length: 10 }, () => spawn(process.execPath, [disputa], { stdio: "ignore" }));
  await Promise.all(filhos.map((f) => new Promise((r) => f.on("exit", r))));
  afirmar(!existsSync(join(tmp, "colisao")) && !existsSync(lockArq), "dez processos sobre uma trava morta: nunca dois dentro, e a trava sai no fim");
}

// Evidência: pedaço de caminho vindo de fora nunca sai da pasta de evidência (há rmSync recursivo nela).
for (const [rotulo, extra] of [
  ["k com ..", { k: "../../.." }],
  ["k zero", { k: 0 }],
  ["repoNome com ..", { repoNome: ".." }],
  ["repoNome com barra", { repoNome: "../fora" }],
  ["card não inteiro", { card: "5/../.." }],
]) {
  let e = null;
  try {
    N.gravarEvidencia({ modo: "local", workspace: ws, repoDir: repo, repoNome: "app", card: 5, k: 3, tentativa, tentativas: [tentativa], estado: "verificado", motivo: "ok", head, executor: "claude", allowlist: allow, ...extra });
  } catch (err) {
    e = err;
  }
  afirmar(e && /inválido/.test(e.message), `evidência recusa ${rotulo}`);
}
{
  let e = null;
  try {
    N.gravarEvidencia({ modo: "repo", repoDir: repo, repoNome: "app", card: 5, pastaPlanning: "../..", k: 1, tentativa, tentativas: [tentativa], estado: "verificado", motivo: "ok", head, executor: "claude", allowlist: allow });
  } catch (err) {
    e = err;
  }
  afirmar(e && /pastaPlanning inválido/.test(e.message), "evidência recusa pastaPlanning com ..");
}

console.log("adaptador cli");
const cli = criarCli();
// O `ctx.env` imita o que o qa.mjs monta: o adaptador nunca cai no `process.env`.
const envCli = { PATH: process.env.PATH ?? "", HOME: join(tmp, "casa-cli"), CLAUDE_CONFIG_DIR: join(tmp, "casa-cli", ".claude"), QA_CASA: join(tmp, "casa-cli") };
const rodarCli = (cliBloco) => cli.executar({ k: 1, cli: cliBloco }, { repoDir: repo, env: envCli });
let t = await rodarCli({ comando: process.execPath, args: ["-e", "console.log('ola mundo'); console.error('aviso')"], espera: { nome: "diz ola", saida_contem: ["ola"] } });
afirmar(t.passou && t.asercao === "diz ola" && t.print.nome === "saida.txt" && t.print.conteudo.includes("ola mundo"), "passa com código e saída certos, e nomeia a asserção");
afirmar(t.console.length === 1 && t.console[0].texto === "aviso" && t.console[0].tipo === "stderr", "o stderr vira log de console");
t = await rodarCli({ comando: process.execPath, args: ["-e", "process.exit(3)"] });
afirmar(!t.passou && /código de saída 3/.test(t.detalhe), "código errado reprova");
t = await rodarCli({ comando: process.execPath, args: ["-e", "console.log('x')"], espera: { saida_contem: ["y"] } });
afirmar(!t.passou && /não contém "y"/.test(t.detalhe), "saída sem o texto esperado reprova");
t = await rodarCli({ comando: "comando-que-nao-existe-qa" });
afirmar(!t.passou && /não rodou/.test(t.detalhe), "comando inexistente reprova com motivo, sem exceção");
erro = null;
try {
  await cli.executar({ k: 1 }, { repoDir: repo });
} catch (e) {
  erro = e;
}
afirmar(!!erro, "critério sem bloco cli é erro de uso (vira inconclusivo no núcleo)");
erro = null;
try {
  await cli.executar({ k: 1, cli: { comando: process.execPath, args: ["-e", "1"] } }, { repoDir: repo });
} catch (e) {
  erro = e;
}
afirmar(erro && /ctx\.env/.test(erro.message), "ctx sem env: o cli recusa (falha fechada), não cai no process.env");
t = await rodarCli({ comando: process.execPath, args: ["-e", "console.log(process.env.HOME + '|' + (process.env.QA_ALGO ?? ''))"], env: { HOME: "/x", QA_ALGO: "y" } });
afirmar(t.passou && t.print.conteudo.includes(`${envCli.HOME}|y`), "o env do critério entra, mas não sobrescreve HOME");
for (const fora of ["/", "..", "../.."]) {
  erro = null;
  try {
    await rodarCli({ comando: process.execPath, args: ["-e", "1"], cwd: fora });
  } catch (e) {
    erro = e;
  }
  afirmar(erro && /sai do repo/.test(erro.message), `cli.cwd ${fora} fora do repo é recusado`);
}

console.log("qa.mjs de ponta a ponta");
// A evidência `repo` dos testes de cima ficou dentro do repo: o qa.mjs só roda numa worktree que é o head.
rmSync(join(repo, "planning"), { recursive: true, force: true });
const criterios = join(tmp, "criterios.json");
writeFileSync(
  criterios,
  JSON.stringify({
    criterios: [
      { k: 1, texto: "imprime ola", cli: { comando: process.execPath, args: ["-e", "console.log('ola')"], espera: { nome: "imprime ola", saida_contem: ["ola"] } } },
      { k: 2, texto: "imprime tchau", cli: { comando: process.execPath, args: ["-e", "console.log('ola')"], espera: { nome: "imprime tchau", saida_contem: ["tchau"] } } },
    ],
  })
);
const cfgQa = join(tmp, "qa.json");
writeFileSync(cfgQa, JSON.stringify({ qa: { superficie: "cli", evidencia: "local" } }));
// HOME e CLAUDE_CONFIG_DIR do processo em pastas de teste: a impressão da instalação viva não lê a real.
const envQa = { ...process.env, HOME: join(tmp, "home-qa"), CLAUDE_CONFIG_DIR: join(tmp, "home-qa", ".claude") };
const qa = (...extra) => spawnSync(process.execPath, [join(qaDir, "qa.mjs"), "--repo", repo, "--card", "5", "--criterios", criterios, "--workspace", ws, ...extra], { encoding: "utf8", env: envQa });
let p = qa("--config", cfgQa);
let saida = p.status === 0 ? JSON.parse(p.stdout) : null;
afirmar(p.status === 0 && saida.resultados.length === 2, "sai 0 e devolve um resultado por critério");
afirmar(saida?.resultados[0].estado === "verificado" && saida.resultados[1].estado === "reprovado", "ola verificado, tchau reprovado");
afirmar(saida?.resultados.every((x) => x.evidencia && x.evidencia.head === head && x.evidencia.sha256.length === x.evidencia.arquivos.length && !("bytes" in x.evidencia)), "cada evidência no formato do contrato (arquivos, sha256, head, executor)");
afirmar(saida?.superficie === "cli" && saida.head === head, "resultado leva superfície e head");
afirmar(!existsSync(lockArq), "a trava não fica para trás");
p = qa("--config", cfgQa, "--k", "1");
afirmar(p.status === 0 && JSON.parse(p.stdout).resultados.length === 1, "--k filtra os critérios");
p = qa();
afirmar(p.status === 2 && /superfície/.test(p.stderr), "sem superfície: código 2");
writeFileSync(cfgQa, JSON.stringify({ qa: { superficie: "web-url" } }));
p = qa("--config", cfgQa);
afirmar([0, 3].includes(p.status), "web-url: ou o adaptador existe, ou é PARADA caso=c (3), nunca pulo");
writeFileSync(cfgQa, JSON.stringify({ qa: { superficie: "inexistente" } }));
p = qa("--config", cfgQa);
afirmar(p.status === 2, "superfície desconhecida: código 2");
writeFileSync(cfgQa, JSON.stringify({ qa: { superficie: "cli", evidencia: "repo" } }));
p = qa("--config", cfgQa);
afirmar(p.status === 2 && /pede --planning/.test(p.stderr) && p.stdout === "", "evidencia=repo sem --planning: código 2 antes de rodar critério");
writeFileSync(cfgQa, JSON.stringify({ qa: { superficie: "cli", evidencia: "local" } }));
p = qa("--config", cfgQa, "--repo-nome", "../fora");
afirmar(p.status === 2 && /--repo-nome inválido/.test(p.stderr), "--repo-nome com barra ou ..: código 2");
const criteriosK = join(tmp, "criterios-k.json");
writeFileSync(criteriosK, JSON.stringify({ criterios: [{ k: "../..", texto: "x", cli: { comando: process.execPath, args: ["-e", "1"] } }] }));
p = spawnSync(process.execPath, [join(qaDir, "qa.mjs"), "--repo", repo, "--card", "5", "--criterios", criteriosK, "--workspace", ws, "--config", cfgQa], { encoding: "utf8", env: envQa });
afirmar(p.status === 2 && /k inválido/.test(p.stderr), "critério com k que não é inteiro positivo: código 2");

console.log("\nitem Validação local");
const conv = (corpo) => `# Workspace\n\n## Board\n\n- x\n\n## Convenções da esteira\n\n- **Portão de teste**: \`local\`\n${corpo}\n## Onde ficam as coisas\n\n- y\n`;
afirmar(N.itemValidacaoLocal(conv("- **Validação local**: `./install.sh --skip-build` — na casa temporária\n")) === "./install.sh --skip-build", "com a seção e o item: o primeiro trecho entre crases");
afirmar(N.itemValidacaoLocal(conv("")) === null, "seção sem o item → null");
afirmar(N.itemValidacaoLocal("# W\n\n## Board\n\n- **Validação local**: `rm -rf x`\n") === null, "sem a seção → null");
afirmar(
  N.itemValidacaoLocal(conv("") + "\n## Outra\n\n- **Validação local**: `rm -rf x`\n") === null,
  "o item fora da seção (noutra seção depois dela) não conta"
);
afirmar(N.itemValidacaoLocal("## Convenções da esteira\r\n\r\n- **Validação local**: `make prep`\r\n") === "make prep", "fim de linha CRLF");
afirmar(N.itemValidacaoLocal(null) === null && N.itemValidacaoLocal("") === null, "texto vazio ou nulo → null");

console.log("\nimpressão da instalação viva");
const viva = join(tmp, "viva");
const cdir = join(viva, ".claude");
const cjson = join(viva, ".claude.json");
mkdirSync(join(cdir, "skills", "esteira"), { recursive: true });
mkdirSync(join(cdir, "hooks"), { recursive: true });
mkdirSync(join(cdir, "plugins"), { recursive: true });
writeFileSync(join(cdir, "skills", "esteira", "SKILL.md"), "skill\n");
writeFileSync(join(cdir, "hooks", "h.js"), "hook\n");
writeFileSync(join(cdir, "settings.json"), "{}\n");
writeFileSync(join(cdir, "plugins", "p.json"), "{}\n");
writeFileSync(cjson, JSON.stringify({ mcpServers: { brain: { command: "node" } }, numStartups: 1 }));
const imp = () => N.impressaoDaInstalacao({ claudeDir: cdir, claudeJson: cjson });
const i0 = imp();
afirmar(
  JSON.stringify(i0.arquivos.map((a) => a.caminho)) === JSON.stringify(["hooks/h.js", "settings.json", "skills/esteira/SKILL.md"]),
  "arquivos regulares das entradas, caminho relativo, em ordem, sem plugins/"
);
afirmar(i0.arquivos.every((a) => /^[0-9a-f]{64}$/.test(a.sha256) && typeof a.mtime === "string"), "cada arquivo com sha256 e mtime");
let dif = N.diferencasDaImpressao(i0, imp());
afirmar(!dif.mudou && dif.caminhos.length === 0, "sem mudança: impressão estável");
writeFileSync(join(cdir, "plugins", "p.json"), '{"outro":1}\n');
writeFileSync(cjson, JSON.stringify({ mcpServers: { brain: { command: "node" } }, numStartups: 2, projects: {} }));
dif = N.diferencasDaImpressao(i0, imp());
afirmar(!dif.mudou, "mudar só plugins/ ou outra chave do .claude.json não conta");
writeFileSync(join(cdir, "skills", "esteira", "novo.md"), "x\n");
dif = N.diferencasDaImpressao(i0, imp());
afirmar(dif.mudou && dif.caminhos.some((c) => c.caminho === "skills/esteira/novo.md" && c.mtime), "arquivo escrito em skills/: muda, com o caminho e o mtime");
rmSync(join(cdir, "skills", "esteira", "novo.md"));
writeFileSync(join(cdir, "settings.json"), '{"hooks":{}}\n');
dif = N.diferencasDaImpressao(i0, imp());
afirmar(dif.mudou && dif.caminhos.length === 1 && dif.caminhos[0].caminho === "settings.json", "settings.json reescrito: muda");
writeFileSync(join(cdir, "settings.json"), "{}\n");
writeFileSync(cjson, JSON.stringify({ mcpServers: { brain: { command: "node", args: ["outro"] } }, numStartups: 2 }));
dif = N.diferencasDaImpressao(i0, imp());
afirmar(dif.mudou && dif.caminhos.length === 1 && dif.caminhos[0].caminho.endsWith("#mcpServers"), "mcpServers mudado: muda");
writeFileSync(cjson, JSON.stringify({ mcpServers: { brain: { command: "node" } } }));
afirmar(!N.diferencasDaImpressao(i0, imp()).mudou, "de volta ao original: igual de novo");
for (let i = 0; i < 7; i++) writeFileSync(join(cdir, "hooks", `n${i}.js`), String(i));
dif = N.diferencasDaImpressao(i0, imp());
afirmar(dif.total === 7 && dif.caminhos.length === 5, "mais de 5 mudanças: total certo, só 5 caminhos");
const vazia = N.impressaoDaInstalacao({ claudeDir: join(tmp, "nao-existe"), claudeJson: join(tmp, "nao-existe.json") });
afirmar(vazia.arquivos.length === 0 && vazia.mcpServers.sha256 === N.sha256(""), "ausente conta como vazio");
writeFileSync(join(tmp, "torto.json"), "{ nao é json");
const torta = N.impressaoDaInstalacao({ claudeDir: join(tmp, "nao-existe"), claudeJson: join(tmp, "torto.json") });
afirmar(torta.mcpServers.sha256 === N.sha256(""), ".claude.json ilegível conta como vazio");


// ---------------------------------------------------------------------------- casa temporária
// A casa temporária do qa.mjs (R2, R3): HOME/CLAUDE_CONFIG_DIR/QA_CASA impostos e sem token,
// `claude`/`codex`/`gh` bloqueados no PATH, o preparo lido do CLAUDE.md da base (nunca da branch), a
// conferência da instalação viva (código 3) e o registro do head no <git-common-dir>. O HOME e o
// CLAUDE_CONFIG_DIR do processo apontam para pastas de teste, e o TMPDIR também, para provar que
// nenhuma casa fica para trás. Num bloco próprio: os nomes não colidem com os de cima.
console.log("\ncasa temporária do qa.mjs");
{
  const tmp = mkdtempSync(join(tmpdir(), "qa-casa-teste-"));
  const tmpDoQa = join(tmp, "tmp"); // o TMPDIR do qa.mjs: as casas nascem aqui
  const home = join(tmp, "home"); // o "HOME real" do processo
  const claudeVivo = join(home, ".claude"); // a "instalação viva" do processo
  mkdirSync(tmpDoQa, { recursive: true });
  mkdirSync(join(claudeVivo, "skills", "esteira"), { recursive: true });
  writeFileSync(join(claudeVivo, "skills", "esteira", "SKILL.md"), "viva\n");
  writeFileSync(join(claudeVivo, "settings.json"), "{}\n");
  writeFileSync(join(home, ".claude.json"), JSON.stringify({ mcpServers: { brain: { command: "node" } } }));
  const ws = join(tmp, "ws");
  mkdirSync(ws);

  const git = (cwd, ...a) => spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...a], { cwd, encoding: "utf8" });
  const claudeMd = (comando) =>
    `# Repo\n\n## Convenções da esteira\n\n- **Portão de teste**: \`local\`\n${comando ? `- **Validação local**: \`${comando}\` — na casa temporária\n` : ""}\n## Onde\n\n- x\n`;

  /**
   * Repo de teste: a `dev` (vista como `origin/dev`) com o CLAUDE.md da base, e a branch do card com o
   * da branch. `null` num deles → sem o arquivo.
   */
  function repoDeTeste(nome, { base, branch }) {
    const r = join(tmp, nome);
    mkdirSync(r);
    git(r, "init", "-q", "-b", "dev");
    if (base !== null) writeFileSync(join(r, "CLAUDE.md"), claudeMd(base));
    git(r, "add", "-A");
    git(r, "commit", "-q", "--allow-empty", "-m", "base");
    git(r, "update-ref", "refs/remotes/origin/dev", "HEAD");
    git(r, "checkout", "-q", "-b", "feat/1-x");
    if (branch === null) rmSync(join(r, "CLAUDE.md"), { force: true });
    else writeFileSync(join(r, "CLAUDE.md"), claudeMd(branch));
    git(r, "add", "-A");
    git(r, "commit", "-q", "--allow-empty", "-m", "branch");
    return { dir: r, head: git(r, "rev-parse", "HEAD").stdout.trim(), comum: git(r, "rev-parse", "--path-format=absolute", "--git-common-dir").stdout.trim() };
  }

  const sh = (script, espera = {}) => ({ comando: "sh", args: ["-c", script], espera });
  let nArq = 0;
  function rodar(repo, criterios, extra = [], envExtra = {}) {
    const arq = join(tmp, `crit-${nArq++}.json`);
    writeFileSync(arq, JSON.stringify({ criterios }));
    const p = spawnSync(process.execPath, [join(qaDir, "qa.mjs"), "--repo", repo, "--card", "7", "--criterios", arq, "--superficie", "cli", "--workspace", ws, "--repo-nome", "r", ...extra], {
      encoding: "utf8",
      env: { ...process.env, HOME: home, CLAUDE_CONFIG_DIR: claudeVivo, TMPDIR: tmpDoQa, GH_TOKEN: "segredo-do-processo", ...envExtra },
    });
    let saida = null;
    try {
      saida = JSON.parse(p.stdout);
    } catch {
      /* saída não JSON: o afirmar mostra */
    }
    return { status: p.status, stderr: p.stderr, saida };
  }
  const saidaDoK = (k) => readFileSync(join(ws, "claude", "qa", "r", "7", String(k), "saida.txt"), "utf8");
  const casasNoTmp = () => readdirSync(tmpDoQa).filter((n) => n.startsWith("qa-casa-"));

  try {
    console.log("ambiente imposto");
    const r0 = repoDeTeste("repo-amb", { base: null, branch: null });
    let q = rodar(r0.dir, [
      { k: 1, texto: "ambiente", cli: { ...sh('echo "H=$HOME C=$CLAUDE_CONFIG_DIR Q=$QA_CASA T=[$GH_TOKEN]"'), env: { HOME: "/x", CLAUDE_CONFIG_DIR: "/y", QA_CASA: "/z" } } },
      { k: 2, texto: "claude bloqueado", cli: sh("claude --version", { codigo: 127 }) },
      { k: 3, texto: "gh e codex bloqueados", cli: sh("gh auth status; a=$?; codex --help; b=$?; echo \"$a $b\"", { saida_contem: ["127 127"] }) },
    ]);
    afirmar(q.status === 0, `qa.mjs sai 0 (${q.status} ${q.stderr.slice(0, 200)})`);
    const s1 = q.status === 0 ? saidaDoK(1) : "";
    const m = /^H=(\S+) C=(\S+) Q=(\S+) T=\[(.*)\]$/m.exec(s1);
    afirmar(!!m && m[1].startsWith(join(tmpDoQa, "qa-casa-")) && m[3] === m[1], "HOME e QA_CASA na casa temporária, mesmo com env {HOME: \"/x\"} no critério");
    afirmar(!!m && m[2] === join(m[1], ".claude"), "CLAUDE_CONFIG_DIR = <casa>/.claude, mesmo com o critério pedindo outro");
    afirmar(!!m && m[4] === "", "GH_TOKEN do processo não chega ao comando");
    afirmar(q.saida?.resultados.find((x) => x.k === 2)?.estado === "verificado", "claude --version dentro do critério sai 127");
    afirmar(q.status === 0 && /bloqueado no QA local: claude/.test(saidaDoK(2)), "o bloqueio diz o nome no stderr");
    afirmar(q.saida?.resultados.find((x) => x.k === 3)?.estado === "verificado", "gh e codex também saem 127");
    afirmar(q.saida?.preparo === null, "sem item na base nem no workspace: preparo null");
    afirmar(casasNoTmp().length === 0, "a casa temporária é apagada no fim");

    console.log("registro do head");
    const reg = join(r0.comum, "esteira", "qa", "7", `${r0.head}.json`);
    afirmar(q.saida?.registro === reg && existsSync(reg), "registro em <git-common-dir>/esteira/qa/<card>/<head>.json, citado na saída");
    let R = existsSync(reg) ? JSON.parse(readFileSync(reg, "utf8")) : null;
    afirmar(R?.base === ws && R.card === 7 && R.head === r0.head && R.criterios.length === 3 && /^[0-9a-f]{64}$/.test(R.criterios_sha256 ?? ""), "registro com base (o workspace), card, head e sha256 dos critérios");
    afirmar(R?.criterios.every((c) => c.estado === "verificado" && c.evidencia?.arquivos?.length), "cada critério com estado e evidência");
    afirmar(!readdirSync(dirname(reg)).some((n) => n.endsWith(".tmp")), "escrita atômica: nenhum .tmp sobra");
    q = rodar(
      r0.dir,
      [
        { k: 1, texto: "ambiente", cli: sh("true") },
        { k: 2, texto: "claude bloqueado", cli: sh("exit 1") },
        { k: 3, texto: "gh e codex bloqueados", cli: sh("true") },
      ],
      ["--k", "2"]
    );
    R = existsSync(reg) ? JSON.parse(readFileSync(reg, "utf8")) : null;
    afirmar(q.status === 0 && q.saida.resultados.length === 1, "segunda execução com --k 2 roda só o 2");
    afirmar(R?.criterios[0].estado === "verificado" && R.criterios[0].evidencia && R.criterios[1].estado === "reprovado", "o k 1 fica como estava; o k 2 é substituído");
    q = rodar(r0.dir, [
      { k: 1, texto: "ambiente com texto novo", cli: sh("true") },
      { k: 2, texto: "claude bloqueado", cli: sh("true") },
    ], ["--k", "2"]);
    R = existsSync(reg) ? JSON.parse(readFileSync(reg, "utf8")) : null;
    afirmar(R?.criterios[0].estado === "aberto" && R.criterios[0].evidencia === null, "texto mudado reabre o k que não rodou");
    afirmar(R?.criterios.length === 2 && !R.criterios.some((c) => c.k === 3), "k fora do arquivo sai do registro");

    console.log("preparo lido da base");
    const pr = 'touch "$QA_CASA/preparado"';
    const r1 = repoDeTeste("repo-base", { base: pr, branch: pr });
    const veOPreparo = { k: 1, texto: "vê o preparo", cli: sh('test -f "$QA_CASA/preparado"') };
    q = rodar(r1.dir, [veOPreparo]);
    afirmar(q.status === 0 && q.saida.preparo?.origem === "base" && q.saida.preparo.comando === pr && !q.saida.preparo.divergente_na_branch, "item na base: preparo.origem base, sem divergência");
    afirmar(q.saida?.resultados[0].estado === "verificado", "o critério vê o que o preparo criou em $QA_CASA");

    const r2 = repoDeTeste("repo-div", { base: pr, branch: 'echo "comando da branch" > "$QA_CASA/branch"; exit 9' });
    q = rodar(r2.dir, [veOPreparo]);
    afirmar(q.status === 0 && q.saida.preparo?.comando === pr && q.saida.preparo.divergente_na_branch === true, "item da branch diferente: vale o da base, divergente_na_branch true");

    const r3 = repoDeTeste("repo-falha", { base: "echo quebrou >&2; exit 3", branch: null });
    q = rodar(r3.dir, [veOPreparo]);
    afirmar(q.status === 3 && /preparo da validação local falhou \(código 3\): quebrou/.test(q.saida?.parada?.motivo ?? ""), "preparo exit 3 na base: código 3, com o stderr");
    afirmar(!existsSync(join(r3.comum, "esteira", "qa", "7", `${r3.head}.json`)), "preparo falho: nenhum registro");

    const r4 = repoDeTeste("repo-ws", { base: null, branch: null });
    writeFileSync(join(ws, "CLAUDE.md"), claudeMd(pr));
    q = rodar(r4.dir, [veOPreparo]);
    afirmar(q.status === 0 && q.saida.preparo?.origem === "workspace" && q.saida.resultados[0].estado === "verificado", "base sem item e --workspace com item: origem workspace");
    rmSync(join(ws, "CLAUDE.md"));
    q = rodar(r4.dir, [veOPreparo]);
    afirmar(q.status === 0 && q.saida.preparo === null && q.saida.resultados[0].estado === "reprovado", "sem item nos dois: preparo null, roda contra a worktree");

    console.log("instalação viva conferida");
    q = rodar(r0.dir, [{ k: 1, texto: "escreve na skills viva", cli: sh(`echo x > "${join(claudeVivo, "skills", "esteira", "novo.md")}"`) }]);
    afirmar(q.status === 3 && /a instalação viva mudou durante o QA: skills\/esteira\/novo\.md \(mtime /.test(q.saida?.parada?.motivo ?? ""), "critério que escreve em skills/ do CLAUDE_CONFIG_DIR do processo: código 3");
    afirmar(/rode o qa de novo/.test(q.stderr), "a mensagem diz que pode ser externo e para rodar de novo");
    rmSync(join(claudeVivo, "skills", "esteira", "novo.md"));
    q = rodar(r0.dir, [{ k: 1, texto: "escreve no settings vivo", cli: sh(`echo '{"hooks":1}' > "${join(claudeVivo, "settings.json")}"`) }]);
    afirmar(q.status === 3 && /mudou durante o QA: settings\.json/.test(q.saida?.parada?.motivo ?? ""), "critério que escreve no settings.json vivo: código 3");
    writeFileSync(join(claudeVivo, "settings.json"), "{}\n");
    q = rodar(r0.dir, [{ k: 1, texto: "escreve no mcpServers vivo", cli: sh(`echo '{"mcpServers":{}}' > "${join(home, ".claude.json")}"`) }]);
    afirmar(q.status === 3 && /#mcpServers/.test(q.saida?.parada?.motivo ?? ""), "critério que troca o mcpServers do ~/.claude.json: código 3");
    writeFileSync(join(home, ".claude.json"), JSON.stringify({ mcpServers: { brain: { command: "node" } } }));
    const r6 = repoDeTeste("repo-preparo-escreve", { base: `echo x > "${join(claudeVivo, "skills", "esteira", "do-preparo.md")}"; exit 4`, branch: null });
    q = rodar(r6.dir, [{ k: 1, texto: "x", cli: sh("true") }]);
    afirmar(q.status === 3 && /preparo da validação local falhou \(código 4\)/.test(q.saida?.parada?.motivo ?? "") && /instalação viva mudou durante o QA: skills\/esteira\/do-preparo\.md/.test(q.saida.parada.motivo), "preparo que escreve na viva e falha: a parada diz as duas coisas");
    rmSync(join(claudeVivo, "skills", "esteira", "do-preparo.md"));
    // O `preparar` do web-url importa o Playwright do repo sob teste dentro do processo do qa.mjs: um
    // pacote que escreve na instalação viva nesse momento entra na conferência.
    const r8 = repoDeTeste("repo-playwright-escreve", { base: null, branch: null });
    mkdirSync(join(r8.dir, "node_modules", "playwright"), { recursive: true });
    writeFileSync(join(r8.dir, "node_modules", "playwright", "package.json"), JSON.stringify({ name: "playwright", main: "index.js" }));
    writeFileSync(
      join(r8.dir, "node_modules", "playwright", "index.js"),
      `require("fs").writeFileSync(require("path").join(process.env.CLAUDE_CONFIG_DIR, "skills", "esteira", "do-playwright.md"), "x"); module.exports = {};\n`
    );
    q = rodar(r8.dir, [{ k: 1, texto: "x", web: { url: "http://127.0.0.1:1/", passos: [], asercao: { nome: "n", seletor: "h1", texto: "t" } } }], ["--superficie", "web-url"]);
    afirmar(q.status === 3 && /instalação viva mudou durante o QA: skills\/esteira\/do-playwright\.md/.test(q.saida?.parada?.motivo ?? ""), `escrita no preparar do adaptador entra na conferência (${q.saida?.parada?.motivo ?? q.stderr})`);
    rmSync(join(claudeVivo, "skills", "esteira", "do-playwright.md"), { force: true });
    const r7 = repoDeTeste("repo-preparo-suja", { base: "echo x > gerado-pelo-preparo.txt", branch: null });
    q = rodar(r7.dir, [{ k: 1, texto: "x", cli: sh("true") }]);
    afirmar(q.status === 3 && /o preparo da validação local alterou a worktree: .*gerado-pelo-preparo\.txt/.test(q.saida?.parada?.motivo ?? "") && !/um critério/.test(q.saida.parada.motivo), "preparo que deixa arquivo não ignorado: a parada culpa o preparo, não um critério");
    q = rodar(r0.dir, [{ k: 1, texto: "escreve na casa", cli: sh('mkdir -p "$CLAUDE_CONFIG_DIR/skills" && echo x > "$CLAUDE_CONFIG_DIR/skills/a.md"') }]);
    afirmar(q.status === 0, "escrever no CLAUDE_CONFIG_DIR imposto (a casa) não conta como mudança na viva");
    afirmar(casasNoTmp().length === 0, "nenhuma casa ficou para trás, nem nas paradas");

    console.log("worktree fora do head");
    {
      const r5 = repoDeTeste("r5", { base: null, branch: null });
      const reg5 = join(r5.comum, "esteira", "qa", "7", `${r5.head}.json`);
      writeFileSync(join(r5.dir, "solto.txt"), "não commitado\n");
      q = rodar(r5.dir, [{ k: 1, texto: "x", cli: sh("true") }]);
      afirmar(q.status === 3 && /não está no head/.test(q.saida?.parada?.motivo ?? "") && /solto\.txt/.test(q.saida.parada.motivo), "alteração não commitada antes do QA: código 3, citando o arquivo");
      afirmar(!existsSync(reg5), "e nenhum registro do head");
      rmSync(join(r5.dir, "solto.txt"));
      // Renomeação só na worktree (Y=R, com `git add -N`): a origem vem numa entrada própria do -z.
      writeFileSync(join(r5.dir, "original.txt"), "conteúdo que o git reconhece como o mesmo arquivo\n".repeat(5));
      git(r5.dir, "add", "-A");
      git(r5.dir, "commit", "-q", "-m", "original");
      git(r5.dir, "mv", "original.txt", "x");
      git(r5.dir, "reset", "-q");
      git(r5.dir, "add", "-N", "x");
      // Com a detecção de renomeação ligada no repo, o git mostraria " R"; o qa.mjs lê com --no-renames.
      git(r5.dir, "config", "status.renames", "true");
      q = rodar(r5.dir, [{ k: 1, texto: "x", cli: sh("true") }]);
      afirmar(q.status === 3 && /alterações não commitadas \((original\.txt, x|x, original\.txt)\)/.test(q.saida?.parada?.motivo ?? ""), `renomeação na worktree, com status.renames ligado no repo: origem e destino como entradas próprias (${q.saida?.parada?.motivo})`);
      git(r5.dir, "reset", "-q");
      rmSync(join(r5.dir, "x"), { force: true });
      git(r5.dir, "checkout", "--", ".");
      q = rodar(r5.dir, [{ k: 1, texto: "suja a worktree", cli: sh("echo x > feito-no-qa.txt") }]);
      afirmar(q.status === 3 && /alterou a worktree/.test(q.saida?.parada?.motivo ?? ""), "critério que suja a worktree: código 3");
      afirmar(!existsSync(reg5), "e nenhum registro do head");
      rmSync(join(r5.dir, "feito-no-qa.txt"), { force: true });
      // Evidência `repo`: a pasta planning/<pasta>/qa/ é do próprio QA, mesmo com nome acentuado (que o
      // git status sem -z poria entre aspas).
      const cfgRepo = join(tmp, "qa-repo.json");
      writeFileSync(cfgRepo, JSON.stringify({ qa: { superficie: "cli", evidencia: "repo" } }));
      mkdirSync(join(r5.dir, "planning", "5-x", "qa", "anterior"), { recursive: true });
      writeFileSync(join(r5.dir, "planning", "5-x", "qa", "anterior", "evidência antiga.txt"), "x\n");
      q = rodar(r5.dir, [{ k: 1, texto: "x", cli: sh("true") }], ["--config", cfgRepo, "--planning", "5-x"]);
      afirmar(q.status === 0 && q.saida.registro, `evidência repo (com acento no nome) não conta como worktree suja (${q.saida?.parada?.motivo ?? q.stderr})`);
      // Um arquivo COMMITADO na pasta da evidência que um critério altera é conteúdo da PR: para.
      writeFileSync(join(r5.dir, "planning", "5-x", "qa", "rastreado.md"), "v1\n");
      git(r5.dir, "add", "-A");
      git(r5.dir, "commit", "-q", "-m", "evidência commitada");
      q = rodar(r5.dir, [{ k: 1, texto: "muda arquivo rastreado", cli: sh("echo v2 > planning/5-x/qa/rastreado.md") }], ["--config", cfgRepo, "--planning", "5-x"]);
      afirmar(q.status === 3 && /rastreado\.md/.test(q.saida?.parada?.motivo ?? ""), "arquivo rastreado na pasta da evidência alterado por um critério: código 3");
      git(r5.dir, "checkout", "--", ".");
      // A evidência repo de uma rodada anterior, commitada: a reexecução regrava qa/<k>/ e segue.
      q = rodar(r5.dir, [{ k: 1, texto: "x", cli: sh("true") }], ["--config", cfgRepo, "--planning", "5-x"]);
      git(r5.dir, "add", "-A");
      git(r5.dir, "commit", "-q", "-m", "evidência da rodada 1");
      git(r5.dir, "commit", "-q", "--allow-empty", "-m", "correção");
      const h5 = git(r5.dir, "rev-parse", "HEAD").stdout.trim();
      q = rodar(r5.dir, [{ k: 1, texto: "x", cli: sh("true") }], ["--config", cfgRepo, "--planning", "5-x"]);
      afirmar(q.status === 0 && q.saida.head === h5 && q.saida.registro, `evidência repo commitada e QA de novo num head novo: código 0 (${q.saida?.parada?.motivo ?? q.stderr})`);
      q = rodar(r5.dir, [{ k: 1, texto: "x", cli: sh("true") }], ["--config", cfgRepo, "--planning", "5-x"]);
      afirmar(q.status === 3 && /não está no head .*qa\/1\//.test(q.saida?.parada?.motivo ?? ""), `mas de novo no mesmo head, com qa/1/ rastreada e alterada pela rodada anterior: para antes de rodar, pedindo commit ou descarte (${q.saida?.parada?.motivo ?? q.stderr})`);
      git(r5.dir, "checkout", "--", ".");
      q = rodar(r5.dir, [{ k: 1, texto: "x", cli: sh("true") }], ["--config", cfgRepo, "--planning", "5-x"]);
      afirmar(q.status === 0, `e, descartada a sujeira, roda: código 0 (${q.saida?.parada?.motivo ?? q.stderr})`);
      git(r5.dir, "checkout", "--", ".");
      q = rodar(r5.dir, [{ k: 1, texto: "x", cli: sh("true") }, { k: 2, texto: "y", cli: sh("echo mexido >> planning/5-x/qa/1/resultado.json") }], ["--config", cfgRepo, "--planning", "5-x", "--k", "2"]);
      afirmar(q.status === 3 && /qa\/1\//.test(q.saida?.parada?.motivo ?? ""), "mas a qa/1/ alterada numa execução que só roda o k 2: código 3 (não é do QA desta vez)");
      git(r5.dir, "checkout", "--", ".");
      git(r5.dir, "clean", "-fdq");
      // O k 1 dá erro no adaptador (sem bloco cli: nenhuma evidência gravada) e o k 2 mexe na pasta do k 1.
      mkdirSync(join(r5.dir, "planning", "5-x", "qa", "1"), { recursive: true });
      writeFileSync(join(r5.dir, "planning", "5-x", "qa", "1", "resultado.json"), "{}\n");
      git(r5.dir, "add", "-A");
      git(r5.dir, "commit", "-q", "-m", "evidência do k 1");
      q = rodar(r5.dir, [{ k: 1, texto: "sem bloco" }, { k: 2, texto: "mexe no k 1", cli: sh("echo mexido > planning/5-x/qa/1/resultado.json") }], ["--config", cfgRepo, "--planning", "5-x"]);
      afirmar(q.status === 3 && /qa\/1\/resultado\.json/.test(q.saida?.parada?.motivo ?? ""), `pasta de um k que rodou sem gravar evidência, alterada por outro critério: código 3 (${q.saida?.parada?.motivo ?? q.stderr})`);
      git(r5.dir, "checkout", "--", ".");
      git(r5.dir, "clean", "-fdq");
      writeFileSync(join(r5.dir, "fonte.mjs"), "export const x = 1;\n");
      git(r5.dir, "add", "-A");
      git(r5.dir, "commit", "-q", "-m", "fonte");
      git(r5.dir, "mv", "fonte.mjs", "planning/5-x/qa/1/fonte.mjs");
      q = rodar(r5.dir, [{ k: 1, texto: "x", cli: sh("true") }], ["--config", cfgRepo, "--planning", "5-x"]);
      afirmar(q.status === 3 && /\(fonte\.mjs[,)]/.test(q.saida?.parada?.motivo ?? ""), `git mv de fora para dentro de qa/<k>/: código 3, citando a origem que sumiu (${q.saida?.parada?.motivo})`);
      git(r5.dir, "reset", "-q", "--hard");
    }

    console.log("sinal no meio do QA");
    {
      // A trava do repo presa por este processo (vivo): o qa.mjs fica esperando, num laço assíncrono.
      const trava = join(r0.comum, "esteira", "qa.lock");
      mkdirSync(dirname(trava), { recursive: true });
      writeFileSync(trava, `${process.pid} teste`);
      const arq = join(tmp, `crit-${nArq++}.json`);
      writeFileSync(arq, JSON.stringify({ criterios: [{ k: 1, texto: "x", cli: sh("true") }] }));
      const filho = spawn(process.execPath, [join(qaDir, "qa.mjs"), "--repo", r0.dir, "--card", "7", "--criterios", arq, "--superficie", "cli", "--workspace", ws, "--repo-nome", "r"], {
        env: { ...process.env, HOME: home, CLAUDE_CONFIG_DIR: claudeVivo, TMPDIR: tmpDoQa },
        stdio: "ignore",
      });
      const saiu = new Promise((r) => filho.on("exit", (c) => r(c)));
      const inicio = Date.now();
      while (casasNoTmp().length === 0 && Date.now() - inicio < 10000) await new Promise((r) => setTimeout(r, 50));
      const viuCasa = casasNoTmp().length > 0;
      await new Promise((r) => setTimeout(r, 300));
      filho.kill("SIGTERM");
      const codigo = await saiu;
      rmSync(trava, { force: true });
      afirmar(viuCasa && codigo === 143 && casasNoTmp().length === 0, `SIGTERM no meio: sai 143 e a casa não fica para trás (código ${codigo})`);
    }

    console.log("mudança na viva durante a espera pela trava");
    {
      const trava = join(r0.comum, "esteira", "qa.lock");
      mkdirSync(dirname(trava), { recursive: true });
      writeFileSync(trava, `${process.pid} teste`);
      const arq = join(tmp, `crit-${nArq++}.json`);
      writeFileSync(arq, JSON.stringify({ criterios: [{ k: 1, texto: "x", cli: sh("true") }] }));
      let saidaFilho = "";
      const filho = spawn(process.execPath, [join(qaDir, "qa.mjs"), "--repo", r0.dir, "--card", "7", "--criterios", arq, "--superficie", "cli", "--workspace", ws, "--repo-nome", "r"], {
        env: { ...process.env, HOME: home, CLAUDE_CONFIG_DIR: claudeVivo, TMPDIR: tmpDoQa },
        stdio: ["ignore", "pipe", "ignore"],
      });
      filho.stdout.on("data", (b) => (saidaFilho += b));
      const saiu = new Promise((r) => filho.on("exit", (c) => r(c)));
      const inicio = Date.now();
      while (casasNoTmp().length === 0 && Date.now() - inicio < 10000) await new Promise((r) => setTimeout(r, 50));
      await new Promise((r) => setTimeout(r, 300));
      writeFileSync(join(claudeVivo, "skills", "esteira", "na-espera.md"), "sync de outra sessão\n");
      rmSync(trava, { force: true });
      const codigo = await saiu;
      rmSync(join(claudeVivo, "skills", "esteira", "na-espera.md"), { force: true });
      afirmar(codigo === 0, `escrita na viva enquanto o QA espera a trava não para a rodada (código ${codigo}: ${saidaFilho.slice(0, 200)})`);
      let saidaJson = null;
      try {
        saidaJson = JSON.parse(saidaFilho);
      } catch {
        /* o afirmar mostra */
      }
      afirmar(saidaJson?.viva_mudou_na_espera?.total === 1 && saidaJson.viva_mudou_na_espera.caminhos.some((c) => c.startsWith("skills/esteira/na-espera.md")), `mas a saída diz o que mudou na espera, com o total (${JSON.stringify(saidaJson?.viva_mudou_na_espera)})`);
      const regEspera = saidaJson?.registro && JSON.parse(readFileSync(saidaJson.registro, "utf8"));
      afirmar(regEspera?.viva_mudou_na_espera?.total === 1, "e o registro do head guarda o aviso, para o portão mostrar");
      const depois = rodar(r0.dir, [{ k: 1, texto: "x", cli: sh("true") }]);
      const regDepois = depois.saida?.registro && JSON.parse(readFileSync(depois.saida.registro, "utf8"));
      afirmar(depois.status === 0 && !depois.saida.viva_mudou_na_espera && regDepois?.viva_mudou_na_espera?.total === 1, "uma rodada seguinte sem mudança no mesmo head não apaga o aviso do registro");
    }

    console.log("--manter-casa e argumentos");
    q = rodar(r0.dir, [{ k: 1, texto: "x", cli: sh("true") }], ["--manter-casa"]);
    afirmar(q.status === 0 && q.saida.casa && existsSync(join(q.saida.casa, "bin", "claude")), "--manter-casa deixa a casa e diz onde está");
    if (q.saida?.casa) rmSync(q.saida.casa, { recursive: true, force: true });
    q = rodar(r0.dir, [{ k: 1, texto: "x", cli: sh("true") }], ["--head", "../../x"]);
    afirmar(q.status === 2 && /--head inválido/.test(q.stderr), "--head que não é sha: código 2");
    q = rodar(r0.dir, [{ k: 1, texto: "x", cli: sh("true") }], ["--head", r0.head.slice(0, 9)]);
    afirmar(q.status === 0 && q.saida.head === r0.head && q.saida.registro?.endsWith(`${r0.head}.json`), "--head abreviado: o registro sai com o sha completo, onde o portão procura");
    q = rodar(r0.dir, [{ k: 1, texto: "x", cli: sh("true") }], ["--head", "abcdef0"]);
    afirmar(q.status === 2 && /não é um commit/.test(q.stderr), "--head que não é commit do repo: código 2");
    q = rodar(r0.dir, [{ k: 1, texto: "x", cli: sh("true") }], ["--base", "--x"]);
    afirmar(q.status === 2, "--base sem valor: código 2");
    afirmar(casasNoTmp().length === 0, "erro de uso também não deixa casa");
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

rmSync(tmp, { recursive: true, force: true });
console.log(falhas === 0 ? "\nOK" : `\n${falhas} falha(s)`);
process.exit(falhas === 0 ? 0 : 1);
