#!/usr/bin/env node
// Testa a CLI `brain` (src/brain.ts -> dist/brain.js), sem rede e sem o `claude` de verdade: um `claude` falso no
// PATH que grava o que recebeu e, no `mcp add`, escreve `mcpServers.brain` no .claude.json de $CLAUDE_CONFIG_DIR (ou do HOME), como o Claude Code real.
// Precisa de `npm run build`. Sai 0 se tudo passa, 1 se algo falha.
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const raiz = join(dirname(fileURLToPath(import.meta.url)), "..");
const brain = join(raiz, "dist", "brain.js");
if (!existsSync(brain)) {
  console.error("dist/brain.js ausente: rode `npm run build` neste pacote antes do teste.");
  process.exit(2);
}
let falhas = 0;
const afirmar = (ok, msg) => {
  console.log(`  ${ok ? "ok  " : "FALHA"} ${msg}`);
  if (!ok) falhas++;
};

const tmp = mkdtempSync(join(tmpdir(), "brain-cli-"));
try {
  const home = join(tmp, "home");
  const cfgHome = join(tmp, "claude-home");
  const bin = join(tmp, "bin");
  for (const d of [home, cfgHome, bin]) mkdirSync(d, { recursive: true });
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
  node -e 'const fs=require("fs"),p=(process.env.CLAUDE_CONFIG_DIR||process.env.HOME)+"/.claude.json";const c=JSON.parse(fs.readFileSync(p,"utf8"));delete c.mcpServers.brain;fs.writeFileSync(p,JSON.stringify(c))'
fi
exit 0
`,
  );
  chmodSync(join(bin, "claude"), 0o755);

  // config mínima e válida, apontando para uma pasta que existe
  const docs = join(tmp, "docs");
  mkdirSync(docs);
  writeFileSync(join(docs, "a.md"), "# nota\n");
  const config = join(tmp, "brain.config.json");
  writeFileSync(config, JSON.stringify({ produto: "Loja de teste", roots: [{ path: docs, source: "docs", repo: null }] }));
  const base = { PATH: `${bin}:${process.env.PATH}`, HOME: home, CLAUDE_CONFIG_DIR: cfgHome, BRAIN_DB: join(tmp, "x", "brain.db"), BRAIN_CONFIG: config, BRAIN_DATA: join(tmp, "dados"), BRAIN_CLI_ESPERA_MS: "0" };
  const rodar = (args, env = {}) => {
    const r = spawnSync(process.execPath, [brain, ...args], { env: { ...base, ...env }, encoding: "utf8", timeout: 120000 });
    return { status: r.status, saida: r.stdout + r.stderr };
  };
  const chamadasAdd = () => (existsSync(log) ? readFileSync(log, "utf8").split("\n").filter((l) => l.startsWith("mcp add")) : []);

  console.log("uso e códigos");
  afirmar(rodar([]).status === 2 && /uso: brain/.test(rodar([]).saida), "sem comando: código 2 e o uso");
  afirmar(rodar(["xyz"]).status === 2 && /desconhecido/.test(rodar(["xyz"]).saida), "comando desconhecido: código 2");
  afirmar(rodar(["--help"]).status === 0 && /install-mcp/.test(rodar(["--help"]).saida), "--help: código 0 e lista os quatro comandos");

  console.log("doctor");
  let d = rodar(["doctor"]);
  afirmar(d.status === 0 && /config .*1 roots \(1 existem/.test(d.saida) && /Loja de teste/.test(d.saida), "config válida: mostra a config e sai 0");
  afirmar(/MCP "brain" não registrado/.test(d.saida) && /índice .* ainda não existe/.test(d.saida), "avisa MCP não registrado e índice ausente, sem erro");
  const ruim = rodar(["doctor"], { BRAIN_CONFIG: join(tmp, "nao-existe.json") });
  afirmar(ruim.status === 1 && /config não encontrada/.test(ruim.saida), "config ausente: ERRO e código 1");

  console.log("install-mcp");
  const i1 = rodar(["install-mcp"]);
  afirmar(i1.status === 0 && chamadasAdd().length === 1, "primeira vez: chama `claude mcp add` uma vez");
  afirmar(chamadasAdd()[0] === `mcp add --scope user brain -- node ${join(raiz, "dist", "index.js")}`, "a chamada é `claude mcp add --scope user brain -- node <abs dist/index.js>`");
  const i2 = rodar(["install-mcp"]);
  afirmar(i2.status === 0 && chamadasAdd().length === 1 && /já está registrado/.test(i2.saida), "segunda vez: não repete");
  d = rodar(["doctor"]);
  afirmar(/MCP "brain" registrado: node/.test(d.saida), "doctor reconhece o MCP registrado");

  console.log("doctor: skill duplicada (instalação legada + plugin)");
  mkdirSync(join(cfgHome, "skills", "gm-card"), { recursive: true });
  writeFileSync(join(cfgHome, "skills", "gm-card", "SKILL.md"), "---\nname: gm-card\n---\n");
  writeFileSync(join(cfgHome, "settings.json"), JSON.stringify({ enabledPlugins: { "gm@brain-for-work": true } }));
  d = rodar(["doctor"]);
  afirmar(d.status === 0 && /plugin "gm" está habilitado e há skills dele na instalação legada/.test(d.saida) && /gm-card/.test(d.saida), "avisa a duplicata (aviso, não erro)");
  // Só as skills do plugin habilitado contam: `diario` legada com só o `gm` habilitado não é duplicata do `gm`.
  rmSync(join(cfgHome, "skills", "gm-card"), { recursive: true, force: true });
  mkdirSync(join(cfgHome, "skills", "diario"), { recursive: true });
  writeFileSync(join(cfgHome, "skills", "diario", "SKILL.md"), "---\nname: diario\n---\n");
  d = rodar(["doctor"]);
  afirmar(d.status === 0 && !/plugin "gm" está habilitado/.test(d.saida), "skill legada de OUTRO plugin não gera aviso falso");
  console.log("doctor: hook legado ligado junto com o plugin");
  writeFileSync(join(cfgHome, "settings.json"), JSON.stringify({
    enabledPlugins: { "brain@brain-for-work": true },
    hooks: { UserPromptSubmit: [{ hooks: [{ type: "command", command: `node ${join(cfgHome, "hooks", "brain-contexto.js")}` }] }] },
  }));
  d = rodar(["doctor"]);
  afirmar(d.status === 0 && /plugin "brain" está habilitado e o settings\.json ainda liga os hooks legados dele \(brain-contexto\.js\)/.test(d.saida), "avisa o hook legado que roda em dobro com o plugin");

  console.log("index: as flags de sempre chegam à CLI de indexação");
  const ix = rodar(["index"]);
  afirmar(ix.status === 0 && existsSync(join(tmp, "x", "brain.db")), `brain index indexa e cria o banco (código ${ix.status})`);

  console.log("npm pack: só o que está em `files`");
  const p = spawnSync("npm", ["pack", "--dry-run", "--json"], { cwd: raiz, encoding: "utf8" });
  const j = JSON.parse(p.stdout)[0];
  const caminhos = j.files.map((f) => f.path);
  const permitido = (c) => c.startsWith("dist/") || ["package.json", "LICENSE", "README.md", "brain.config.example.json", "scripts/eval.mjs", "scripts/artefato.mjs", "scripts/sem-jev.mjs"].includes(c);
  afirmar(caminhos.every(permitido), `só arquivos de files (${caminhos.length}): ${caminhos.filter((c) => !permitido(c)).join(", ") || "nenhum fora"}`);
  afirmar(!caminhos.some((c) => /golden|fixtures|^data\//.test(c)), "nada de golden, fixtures nem data/");
  const pj = JSON.parse(readFileSync(join(raiz, "package.json"), "utf8"));
  afirmar(pj.name === "brain-for-work" && /^\d+\.\d+\.\d+$/.test(pj.version) && pj.private === false && pj.license === "MIT" && pj.bin?.brain === "dist/brain.js", "package.json: brain-for-work semver, público, MIT, bin.brain");
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
console.log(falhas === 0 ? "\ntudo certo" : `\n${falhas} falha(s)`);
process.exit(falhas === 0 ? 0 : 1);
