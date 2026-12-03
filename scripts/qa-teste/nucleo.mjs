#!/usr/bin/env node
// Prova o núcleo do QA (R5) e o adaptador `cli`: allowlist do console, classificação `inconclusivo`,
// nenhum retry na asserção, teto de 5 MB, hashes da evidência, host de ensaio, a trava por repo
// serializando duas execuções e o `qa.mjs` de ponta a ponta. Sem rede, sem cota, sem `claude`.
// Uso: node scripts/qa-teste/nucleo.mjs
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
const rodarCli = (cliBloco) => cli.executar({ k: 1, cli: cliBloco }, { repoDir: repo });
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
const qa = (...extra) => spawnSync(process.execPath, [join(qaDir, "qa.mjs"), "--repo", repo, "--card", "5", "--criterios", criterios, "--workspace", ws, ...extra], { encoding: "utf8" });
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
p = spawnSync(process.execPath, [join(qaDir, "qa.mjs"), "--repo", repo, "--card", "5", "--criterios", criteriosK, "--workspace", ws, "--config", cfgQa], { encoding: "utf8" });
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

rmSync(tmp, { recursive: true, force: true });
console.log(falhas === 0 ? "\nOK" : `\n${falhas} falha(s)`);
process.exit(falhas === 0 ? 0 : 1);
