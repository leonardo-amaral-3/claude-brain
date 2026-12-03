#!/usr/bin/env node
// Prova de instalação limpa: o roteiro do bloco "Install in one step" do README, numa pasta temporária.
//
//   node scripts/prova-instalacao.mjs
//
// O que faz (tudo dentro de uma pasta temporária, com HOME, CLAUDE_CONFIG_DIR e um `claude` de mentira no PATH):
//   1. `git clone` do checkout local (sem rede) e, por cima, os arquivos da árvore de trabalho ainda sem commit;
//   2. o `dist/` e o `node_modules` do pacote vêm do checkout (o `dist/` não é versionado; o cache do modelo de
//      embeddings mora no `node_modules`) — por isso o instalador roda com `--skip-build`;
//   3. `./install.sh --skip-build` no clone, e a conferência da chamada `claude mcp add` que o shim recebeu;
//   4. `brain install-mcp` (idempotente: não registra de novo);
//   5. config mínima apontando para `examples/loja-exemplo` do clone, `brain index --full --embed --grafo`
//      e `brain doctor` (código 0, sem ERRO);
//   6. sobe o MCP do clone e faz uma `search_context`: a decisão do exemplo tem de vir no rank 1;
//   7. os dois `plugin.json` e o `marketplace.json` existem no clone.
// Nunca chama `claude` de verdade nem a rede, e confere que `~/.claude/{skills,hooks,settings.json}` e a entrada
// `brain` do `~/.claude.json` reais ficaram como estavam.
//
// Código: 0 tudo certo · 1 algum passo falhou · 2 não consegui medir (falta `dist/`, `git`, `bash`…).
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const aqui = dirname(fileURLToPath(import.meta.url));
const raiz = join(aqui, "..");
const pacoteRel = join("packages", "brain-mcp");
const pacote = join(raiz, pacoteRel);

let falhas = 0;
const afirmar = (ok, msg, detalhe = "") => {
  console.log(`  ${ok ? "ok  " : "FALHA"} ${msg}`);
  if (!ok) {
    falhas++;
    if (detalhe) console.log(detalhe.trim().split("\n").slice(-12).map((l) => `        ${l}`).join("\n"));
  }
};
const naoMedi = (msg) => {
  console.error(`PROVA DE INSTALAÇÃO: ${msg}`);
  process.exit(2);
};

// ---- o que tem de ficar intocado na instalação real (só leitura aqui)
const hashArquivo = (p) => createHash("sha256").update(readFileSync(p)).digest("hex");
function hashArvore(pasta) {
  if (!existsSync(pasta)) return "ausente";
  const h = createHash("sha256");
  const ande = (d) => {
    for (const nome of readdirSync(d).sort()) {
      const p = join(d, nome);
      if (statSync(p).isDirectory()) ande(p);
      else h.update(`${relative(pasta, p)}\0${hashArquivo(p)}\n`);
    }
  };
  ande(pasta);
  return h.digest("hex");
}
function entradaBrainDoClaudeJson() {
  try {
    return JSON.stringify(JSON.parse(readFileSync(join(homedir(), ".claude.json"), "utf8")).mcpServers?.brain ?? null);
  } catch {
    return "ausente";
  }
}
const realHome = process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude");
const fotoReal = () => ({
  skills: hashArvore(join(realHome, "skills")),
  hooks: hashArvore(join(realHome, "hooks")),
  settings: existsSync(join(realHome, "settings.json")) ? hashArquivo(join(realHome, "settings.json")) : "ausente",
  mcp: entradaBrainDoClaudeJson(),
});

// ---- pré-condições
for (const arq of ["cli.js", "brain.js", "index.js"]) {
  if (!existsSync(join(pacote, "dist", arq))) naoMedi(`${join(pacoteRel, "dist", arq)} não existe — rode \`npm run build\` no pacote`);
}
if (!existsSync(join(pacote, "node_modules"))) naoMedi(`${join(pacoteRel, "node_modules")} não existe (esta prova não roda npm install)`);
if (spawnSync("git", ["--version"]).status !== 0) naoMedi("git não encontrado");
if (spawnSync("bash", ["--version"]).status !== 0) naoMedi("bash não encontrado (o instalador do roteiro é o install.sh)");

const antes = fotoReal();
const tmp = mkdtempSync(join(tmpdir(), "prova-instalacao-"));
for (const sig of ["SIGINT", "SIGTERM"]) {
  process.on(sig, () => {
    rmSync(tmp, { recursive: true, force: true });
    process.exit(130);
  });
}

/** Faz uma pergunta ao servidor MCP do clone e devolve o texto da resposta. */
async function perguntarAoServidor(entrada, env, argumentos, aquecer) {
  const child = spawn(process.execPath, [entrada], { stdio: ["pipe", "pipe", "pipe"], env });
  const pendentes = new Map();
  let buf = "";
  let err = "";
  child.stderr.on("data", (d) => (err = (err + d.toString()).slice(-2000)));
  child.stdout.on("data", (d) => {
    buf += d.toString();
    let i;
    while ((i = buf.indexOf("\n")) !== -1) {
      const linha = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      try {
        const msg = JSON.parse(linha);
        pendentes.get(msg.id)?.(msg);
      } catch {
        /* linha que não é JSON-RPC */
      }
    }
  });
  let id = 0;
  const pedir = (method, params) =>
    new Promise((res, rej) => {
      const n = ++id;
      const t = setTimeout(() => rej(new Error(`timeout em ${method}\n${err}`)), 60000);
      pendentes.set(n, (m) => (clearTimeout(t), res(m)));
      child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: n, method, params }) + "\n");
    });
  try {
    await pedir("initialize", { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "prova-instalacao", version: "0" } });
    child.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized", params: {} }) + "\n");
    // Sem a semântica pronta a primeira consulta sai só com léxico e pode trazer outro 1º lugar.
    const aq = await aquecer(pedir);
    if (!aq.ok) throw new Error(aq.motivo);
    const msg = await pedir("tools/call", { name: "search_context", arguments: argumentos });
    return msg?.result?.content?.[0]?.text;
  } finally {
    child.kill();
    await new Promise((r) => (child.exitCode !== null ? r() : child.once("exit", r)));
  }
}

try {
  const home = join(tmp, "home");
  const claudeHome = join(tmp, "claude-home");
  const bin = join(tmp, "bin");
  const clone = join(tmp, "clone");
  const dados = join(tmp, "dados");
  for (const d of [home, claudeHome, bin, dados]) mkdirSync(d, { recursive: true });

  // `claude` de mentira: grava o que recebeu e, no `mcp add`, escreve `mcpServers.brain` no .claude.json de $CLAUDE_CONFIG_DIR (ou do HOME temporário), como o Claude Code real.
  const log = join(tmp, "claude.log");
  writeFileSync(
    join(bin, "claude"),
    `#!/bin/sh
echo "$@" >> "${log}"
if [ "$1 $2" = "mcp add" ]; then
  shift 6   # mcp add --scope user brain --
  node -e 'const fs=require("fs"),p=(process.env.CLAUDE_CONFIG_DIR||process.env.HOME)+"/.claude.json";const c=fs.existsSync(p)?JSON.parse(fs.readFileSync(p,"utf8")):{};c.mcpServers=c.mcpServers||{};c.mcpServers.brain={command:process.argv[1],args:process.argv.slice(2)};fs.writeFileSync(p,JSON.stringify(c))' "$@"
fi
if [ "$1 $2" = "mcp remove" ]; then
  node -e 'const fs=require("fs"),p=(process.env.CLAUDE_CONFIG_DIR||process.env.HOME)+"/.claude.json";if(fs.existsSync(p)){const c=JSON.parse(fs.readFileSync(p,"utf8"));if(c.mcpServers)delete c.mcpServers.brain;fs.writeFileSync(p,JSON.stringify(c))}'
fi
exit 0
`,
  );
  chmodSync(join(bin, "claude"), 0o755);
  const env = {
    PATH: `${bin}:${process.env.PATH}`,
    HOME: home,
    CLAUDE_CONFIG_DIR: claudeHome,
    CLAUDE_HOME: claudeHome,
    BRAIN_DATA: dados,
    BRAIN_WORKSPACES: join(claudeHome, "brain-workspaces.json"),
    BRAIN_CLI_ESPERA_MS: "0",
  };
  const chamadasAdd = () => (existsSync(log) ? readFileSync(log, "utf8").split("\n").filter((l) => l.startsWith("mcp add")) : []);

  console.log("1. git clone do checkout local (sem rede) + o que ainda não foi commitado");
  const c = spawnSync("git", ["clone", "-q", "--local", "--no-hardlinks", raiz, clone], { encoding: "utf8", env: { PATH: process.env.PATH, HOME: home } });
  afirmar(c.status === 0, "git clone --local", c.stderr);
  if (c.status !== 0) throw new Error("sem clone não há prova");
  // A árvore de trabalho vale mais que o HEAD: a prova roda também antes do commit.
  const arquivos = spawnSync("git", ["-C", raiz, "ls-files", "-z", "--cached", "--others", "--exclude-standard"], { encoding: "utf8" }).stdout.split("\0").filter(Boolean);
  let sobrepostos = 0;
  for (const rel of arquivos) {
    const de = join(raiz, rel);
    if (!existsSync(de) || !statSync(de).isFile()) continue;
    const para = join(clone, rel);
    if (existsSync(para) && hashArquivo(para) === hashArquivo(de)) continue;
    mkdirSync(dirname(para), { recursive: true });
    copyFileSync(de, para);
    sobrepostos++;
  }
  // Arquivo que o HEAD tem e a árvore de trabalho apagou não pode sobrar no clone.
  const nosso = new Set(arquivos.filter((rel) => existsSync(join(raiz, rel))));
  for (const rel of spawnSync("git", ["-C", clone, "ls-files", "-z"], { encoding: "utf8" }).stdout.split("\0").filter(Boolean)) {
    if (!nosso.has(rel)) rmSync(join(clone, rel), { force: true });
  }
  console.log(`    (${sobrepostos} arquivo(s) da árvore de trabalho por cima do HEAD)`);

  // dist/ (não versionado) e node_modules (sem rede, sem npm ci) do checkout.
  cpSync(join(pacote, "dist"), join(clone, pacoteRel, "dist"), { recursive: true });
  symlinkSync(realpathSync(join(pacote, "node_modules")), join(clone, pacoteRel, "node_modules"), "dir");
  const dist = join(clone, pacoteRel, "dist");
  const brain = (args, extra = {}) => {
    const r = spawnSync(process.execPath, [join(dist, "brain.js"), ...args], { cwd: clone, env: { ...env, ...extra }, encoding: "utf8", timeout: 300000 });
    return { status: r.status, saida: `${r.stdout}${r.stderr}` };
  };

  console.log("2. o instalador do repo (./install.sh --skip-build), HOME e CLAUDE_CONFIG_DIR temporários");
  const inst = spawnSync("bash", [join(clone, "install.sh"), "--skip-build"], { cwd: clone, env, encoding: "utf8", timeout: 300000 });
  afirmar(inst.status === 0, "install.sh sai com 0", inst.stdout + inst.stderr);
  const manifesto = JSON.parse(readFileSync(join(clone, "manifesto.json"), "utf8"));
  const skillsEsperadas = manifesto.skills ?? [];
  afirmar(skillsEsperadas.length > 0 && skillsEsperadas.every((n) => existsSync(join(claudeHome, "skills", n, n.startsWith("_") ? "" : "SKILL.md"))), `as ${skillsEsperadas.length} skills do manifesto estão em CLAUDE_CONFIG_DIR/skills`);
  afirmar((manifesto.hooks ?? []).every((h) => existsSync(join(claudeHome, "hooks", h))), "os hooks do manifesto estão em CLAUDE_CONFIG_DIR/hooks");
  const entrada = join(dist, "index.js");
  afirmar(chamadasAdd().length === 1 && chamadasAdd()[0] === `mcp add --scope user brain -- node ${entrada}`, "o instalador registrou o MCP: `claude mcp add --scope user brain -- node <clone>/…/dist/index.js`", chamadasAdd().join("\n"));

  console.log("3. brain install-mcp (já registrado: não repete)");
  const im = brain(["install-mcp"]);
  afirmar(im.status === 0 && chamadasAdd().length === 1, "install-mcp sai com 0 e não chama `claude mcp add` de novo", im.saida);

  console.log("4. config mínima apontando para examples/loja-exemplo, índice e brain doctor");
  const exemplo = join(clone, "examples", "loja-exemplo");
  afirmar(existsSync(join(exemplo, "decisoes")), "examples/loja-exemplo existe no clone");
  const config = join(tmp, "brain.config.json");
  writeFileSync(
    config,
    JSON.stringify({
      produto: "Loja Exemplo",
      roots: [
        { path: join(exemplo, "planning"), source: "planning", repo: "loja-api" },
        { path: join(exemplo, "decisoes"), source: "decisao", repo: null },
        { path: join(exemplo, "mapas"), source: "mapa", repo: null },
        { path: join(exemplo, "src"), source: "code", repo: "loja-api", kind: "code" },
        { path: join(exemplo, "github", "docs"), source: "github", repo: null },
      ],
      github: { repos: [] },
      git: { repos: [] },
    }),
  );
  const envIdx = { BRAIN_CONFIG: config, BRAIN_DB: join(tmp, "indice", "brain.db") };
  const idx = brain(["index", "--full", "--embed", "--grafo"], envIdx);
  afirmar(idx.status === 0 && existsSync(envIdx.BRAIN_DB), "brain index --full --embed --grafo sai com 0 e cria o índice", idx.saida);
  const doc = brain(["doctor"], envIdx);
  afirmar(doc.status === 0 && !/ERRO/.test(doc.saida) && /MCP "brain" registrado/.test(doc.saida), "brain doctor sai com 0, sem ERRO, e vê o MCP registrado", doc.saida);

  console.log("5. o MCP do clone responde: a decisão do exemplo vem no rank 1");
  const { aquecer, argumentosDaBusca, caminhosDaResposta } = await import(new URL("../packages/brain-mcp/scripts/eval.mjs", import.meta.url));
  const golden = JSON.parse(readFileSync(join(pacote, "scripts", "golden-exemplo.json"), "utf8"));
  const demo = golden.find((g) => g.demo === true);
  if (!demo) naoMedi("o golden-exemplo.json não tem caso com \"demo\": true");
  const texto = await perguntarAoServidor(entrada, { ...env, ...envIdx, BRAIN_SOMENTE_CONSULTA: "1" }, argumentosDaBusca(demo), aquecer);
  const caminhos = caminhosDaResposta(texto);
  const alvos = [].concat(demo.esperado).map((a) => a.split("\\").join("/").toLowerCase());
  const primeiro = (caminhos[0] ?? "").split("\\").join("/").toLowerCase();
  console.log(`    pergunta: "${demo.q}"\n    rank 1:   ${caminhos[0] ?? "(vazio)"}`);
  afirmar(alvos.some((a) => primeiro.endsWith(a) || primeiro.endsWith(`${a}.md`)), `search_context traz ${alvos.join(" ou ")} no rank 1`);

  console.log("6. os plugins e o marketplace estão no clone");
  for (const p of ["plugins/brain/.claude-plugin/plugin.json", "plugins/gm/.claude-plugin/plugin.json", ".claude-plugin/marketplace.json"]) {
    let valido = false;
    try {
      valido = typeof JSON.parse(readFileSync(join(clone, p), "utf8")).name === "string";
    } catch {}
    afirmar(valido, `${p} existe e é JSON com name`);
  }
} catch (err) {
  falhas++;
  console.error(`  FALHA erro inesperado: ${err?.stack ?? err}`);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

console.log("7. nada foi escrito na instalação real");
const depois = fotoReal();
for (const k of Object.keys(antes)) afirmar(antes[k] === depois[k], `~/.claude ${k} igual ao de antes`);
afirmar(!existsSync(tmp), "a pasta temporária foi removida");

console.log(falhas === 0 ? "\nPROVA DE INSTALAÇÃO OK (código 0)" : `\nPROVA DE INSTALAÇÃO: ${falhas} falha(s) (código 1)`);
process.exit(falhas === 0 ? 0 : 1);
