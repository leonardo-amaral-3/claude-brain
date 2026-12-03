#!/usr/bin/env node
// `brain`: o ponto de entrada único do pacote brain-for-work.
//   brain mcp                 sobe o servidor MCP (stdio), o mesmo de `node dist/index.js`
//   brain index [--full ...]  indexa, com as flags de `npm run index` (--full, --github, --git, --embed, --grafo, --force)
//   brain doctor              confere Node, config, índice, MCP registrado e skills/hooks duplicados
//   brain install-mcp         registra o MCP no Claude Code: `claude mcp add --scope user brain -- node <dist/index.js>`
// `mcp` e `index` só entregam o processo ao módulo de sempre (index.js e cli.js): nada muda para quem usa
// `npm run index`. `doctor` e `install-mcp` não abrem o índice.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const aqui = dirname(fileURLToPath(import.meta.url));
const casa = () => process.env.HOME || homedir();
const claudeHome = () => process.env.CLAUDE_CONFIG_DIR || join(casa(), ".claude");

const USO = `uso: brain <comando>

  mcp                 sobe o servidor MCP (stdio)
  index [opções]      indexa (--full, --github, --git, --embed, --grafo, --force)
  doctor              confere a instalação; código 1 só se algo estiver quebrado
  install-mcp         registra o MCP no Claude Code (escopo user), uma vez
`;

function lerJson(caminho: string): any {
  try {
    return JSON.parse(readFileSync(caminho, "utf8"));
  } catch {
    return null;
  }
}

/** O que `claude mcp add` grava: `mcpServers.brain` em `~/.claude.json`, ou em
 * `$CLAUDE_CONFIG_DIR/.claude.json` quando essa variável está definida (e então só lá). */
function registrado(): { command?: string; args?: string[] } | null {
  // Sem fallback: com CLAUDE_CONFIG_DIR, o Claude Code só lê esse arquivo, e uma entrada velha em
  // ~/.claude.json seria um falso "registrado".
  const f = process.env.CLAUDE_CONFIG_DIR ? join(process.env.CLAUDE_CONFIG_DIR, ".claude.json") : join(casa(), ".claude.json");
  return lerJson(f)?.mcpServers?.brain ?? null;
}

function installMcp(): number {
  const entrada = join(aqui, "index.js");
  if (!existsSync(entrada)) {
    console.error(`brain install-mcp: ${entrada} não existe — rode \`npm run build\` no pacote antes.`);
    return 1;
  }
  const atual = registrado();
  if (atual?.args?.[0] === entrada) {
    console.log(`O MCP "brain" já está registrado apontando para ${entrada}; nada a fazer.`);
    return 0;
  }
  if (atual) {
    console.log(`O MCP "brain" já existia, apontando para ${atual.args?.[0] ?? "(outro lugar)"}; troco pelo deste pacote.`);
    spawnSync("claude", ["mcp", "remove", "--scope", "user", "brain"], { stdio: "ignore" });
  }
  const r = spawnSync("claude", ["mcp", "add", "--scope", "user", "brain", "--", "node", entrada], { stdio: "inherit" });
  if (r.error || r.status !== 0) {
    console.error("brain install-mcp: `claude mcp add` falhou. Registre à mão:");
    console.error(`  claude mcp add --scope user brain -- node ${entrada}`);
    return 1;
  }
  console.log(`MCP "brain" registrado (escopo user): node ${entrada}`);
  return 0;
}

// O que a instalação legada (install.sh) põe em ~/.claude e que cada plugin também traz: skills por nome
// de pasta, hooks pelo arquivo que o comando do settings.json chama (a mesma lista dos hooks.json dos plugins).
const LEGADO: Record<"brain" | "gm", { skills: string[]; hooks: string[] }> = {
  brain: { skills: ["diario", "mapear", "defuddle"], hooks: ["brain-briefing.js", "brain-contexto.js", "obsidian-diario.js"] },
  gm: { skills: ["esteira", "gm-triage", "gm-card", "gm-release"], hooks: ["falas.js", "portao-pr.js"] },
};

async function doctor(): Promise<number> {
  let erros = 0;
  let avisos = 0;
  const ok = (m: string) => console.log(`  ok     ${m}`);
  const aviso = (m: string) => {
    avisos++;
    console.log(`  aviso  ${m}`);
  };
  const erro = (m: string) => {
    erros++;
    console.log(`  ERRO   ${m}`);
  };

  const major = Number(process.versions.node.split(".")[0]);
  if (major >= 22) ok(`node ${process.versions.node}`);
  else erro(`node ${process.versions.node} é velho demais: o índice usa node:sqlite (Node 22+)`);

  const { configPath, dbPath, loadConfig } = await import("./config.js");
  if (!existsSync(configPath)) {
    erro(`config não encontrada em ${configPath} — copie brain.config.example.json ou aponte BRAIN_CONFIG`);
  } else {
    try {
      const cfg = loadConfig();
      const existentes = cfg.roots.filter((r) => existsSync(r.path)).length;
      ok(`config ${configPath}: ${cfg.roots.length} roots (${existentes} existem no disco), produto "${cfg.produto}"`);
      // A config efetiva (o `config-efetiva.cjs mostrar` da decisão 9): de onde vêm o preset e o pack.
      const ef: any = cfg.efetiva;
      ok(`preset ${ef?.preset ? `${ef.preset.id} ${ef.preset.version}` : "nenhum"} · pack ${ef?.pack ? `${ef.pack.id} ${ef.pack.version} (${ef.pack.caminho})` : "nenhum"}`);
      if (existentes === 0) aviso("nenhuma root da config existe no disco: o índice ficaria vazio");
    } catch (e) {
      erro(`config ilegível: ${(e as Error).message}`);
    }
  }

  if (existsSync(dbPath)) ok(`índice ${dbPath} (${Math.round(statSync(dbPath).size / 1024)} KB)`);
  else aviso(`índice ${dbPath} ainda não existe — rode \`brain index\``);

  const entrada = join(aqui, "index.js");
  const mcp = registrado();
  if (!mcp) aviso("MCP \"brain\" não registrado no Claude Code — rode `brain install-mcp`");
  else if (mcp.args?.[0] !== entrada) aviso(`MCP "brain" registrado em ${mcp.args?.[0] ?? "?"}, não neste pacote (${entrada})`);
  else ok(`MCP "brain" registrado: node ${entrada}`);

  // R5.4: skill (ou hook) instalado pelo install.sh (legado, em ~/.claude) e o mesmo plugin habilitado = tudo em
  // dobro: a skill aparece duas vezes, o hook roda duas vezes (contexto injetado em dobro, diário gravado em dobro).
  const settings = lerJson(join(claudeHome(), "settings.json")) ?? {};
  const habilitados = Object.entries(settings.enabledPlugins ?? {})
    .filter(([, v]) => v)
    .map(([k]) => k.split("@")[0]);
  const comandos: string[] = Object.values(settings.hooks ?? {}).flatMap((grupos: any) =>
    (Array.isArray(grupos) ? grupos : []).flatMap((g: any) => (Array.isArray(g?.hooks) ? g.hooks : []).map((h: any) => String(h?.command ?? ""))),
  );
  let legadoTotal = 0;
  for (const plugin of ["brain", "gm"] as const) {
    const skills = LEGADO[plugin].skills.filter((n) => existsSync(join(claudeHome(), "skills", n, "SKILL.md")));
    const hooks = LEGADO[plugin].hooks.filter((h) => comandos.some((c) => c.includes(h) && !c.includes("CLAUDE_PLUGIN_ROOT")));
    legadoTotal += skills.length;
    if (!habilitados.includes(plugin)) continue;
    if (skills.length > 0) {
      aviso(`o plugin "${plugin}" está habilitado e há skills dele na instalação legada em ${join(claudeHome(), "skills")} (${skills.join(", ")}): ficam duplicadas. Fique com um dos dois.`);
    }
    if (hooks.length > 0) {
      aviso(`o plugin "${plugin}" está habilitado e o settings.json ainda liga os hooks legados dele (${hooks.join(", ")}): rodam duas vezes. Fique com um dos dois.`);
    }
  }
  if (legadoTotal > 0 && habilitados.length === 0) ok(`instalação legada em ~/.claude/skills (${legadoTotal} skills)`);

  console.log(erros === 0 ? `\nbrain doctor: sem erro (${avisos} aviso(s))` : `\nbrain doctor: ${erros} erro(s), ${avisos} aviso(s)`);
  return erros === 0 ? 0 : 1;
}

const [comando, ...resto] = process.argv.slice(2);
switch (comando) {
  case "mcp":
    process.argv = [process.argv[0], join(aqui, "index.js"), ...resto];
    await import(pathToFileURL(join(aqui, "index.js")).href);
    break;
  case "index":
    process.argv = [process.argv[0], join(aqui, "cli.js"), ...resto];
    await import(pathToFileURL(join(aqui, "cli.js")).href);
    break;
  case "doctor":
    process.exitCode = await doctor();
    break;
  case "install-mcp":
    process.exitCode = installMcp();
    break;
  case "help":
  case "--help":
  case "-h":
    console.log(USO);
    break;
  default:
    console.error(comando ? `brain: comando desconhecido "${comando}"\n` : "");
    console.error(USO);
    process.exitCode = 2;
}
