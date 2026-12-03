#!/usr/bin/env node
// Testa, nos dois layouts (instalado `<casa>/skills` + `<casa>/hooks`, e o do plugin `gm`), que o `sensivel.mjs`
// de `_esteira/lib/` acha o `config-efetiva.cjs`. Os shims de `merge-dev.mjs`, `sensivel.mjs` e `ondas.mjs` saíram (F4b e F4c do #113).
// Sem rede, sem cota e sem framework. Uso: node scripts/esteira-lib-teste.mjs
// Sai 0 se todos os cenários passam, 1 se algum falha.
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { montarCasa } from "./instalacao-falsa.mjs";

const aqui = dirname(fileURLToPath(import.meta.url));
const raiz = join(aqui, "..");
const novo = (nome, base = raiz) => join(base, "skills", "_esteira", "lib", nome);
const doPlugin = (nome) => join(raiz, "plugins", "gm", "skills", "_esteira", "lib", nome);

let falhas = 0;
function afirmar(ok, msg) {
  console.log(`  ${ok ? "ok  " : "FALHA"} ${msg}`);
  if (!ok) falhas++;
}

const rodar = (script, argumentos, env = process.env) =>
  spawnSync(process.execPath, [script, ...argumentos], { cwd: raiz, env, encoding: "utf8", timeout: 60000 });

console.log("layout instalado: <casa>/skills/_esteira/lib → <casa>/hooks/config-efetiva.cjs");
const tmp = mkdtempSync(join(tmpdir(), "esteira-lib-"));
try {
  const casa = join(tmp, "casa");
  montarCasa(raiz, casa);
  const ws = join(tmp, "fora");
  mkdirSync(ws, { recursive: true });
  const spec = join(ws, "spec.md");
  writeFileSync(spec, "# Spec de exemplo\n\nAjusta o texto de uma mensagem de ajuda.\n");
  const workspaces = join(tmp, "brain-workspaces.json");
  writeFileSync(workspaces, JSON.stringify({ workspaces: [] }));
  const env = { PATH: process.env.PATH, HOME: casa, CLAUDE_CONFIG_DIR: casa, BRAIN_WORKSPACES: workspaces };
  const n = rodar(novo("sensivel.mjs", casa), ["--categorias", "--spec", spec], env);
  let saida = null;
  try { saida = JSON.parse(n.stdout); } catch {}
  afirmar(n.status === 0 && Array.isArray(saida?.categorias) && saida.categorias.length > 0, `caminho novo instalado: --categorias código 0 com categorias (${n.stderr.trim() || "sem stderr"})`);
  // Sem o resolvedor na instalação, para com código 2: prova que é o de `<casa>/hooks` que ele carrega.
  rmSync(join(casa, "hooks", "config-efetiva.cjs"));
  const n2 = rodar(novo("sensivel.mjs", casa), ["--categorias", "--spec", spec], env);
  afirmar(n2.status === 2 && n2.stderr.includes("não consegui carregar o resolvedor"), "sem <casa>/hooks/config-efetiva.cjs: sai com código 2");
  // Layout do plugin: <plugin>/skills/_esteira/lib → <plugin>/lib/config-efetiva.cjs (sem `hooks/` ao lado).
  console.log("layout do plugin: plugins/gm/skills/_esteira/lib → plugins/gm/lib/config-efetiva.cjs");
  const p = rodar(doPlugin("sensivel.mjs"), ["--categorias", "--spec", spec], env);
  let saidaP = null;
  try { saidaP = JSON.parse(p.stdout); } catch {}
  afirmar(p.status === 0 && Array.isArray(saidaP?.categorias) && saidaP.categorias.length > 0, `layout do plugin: --categorias código 0 (${p.stderr.trim() || "sem stderr"})`);
  // Plugin copiado para fora do repo, sem `hooks/` em lugar nenhum: o resolvedor é o de `<plugin>/lib`.
  const copia = join(tmp, "plugin-gm");
  cpSync(join(raiz, "plugins", "gm"), copia, { recursive: true });
  const p2 = rodar(join(copia, "skills", "_esteira", "lib", "sensivel.mjs"), ["--categorias", "--spec", spec], env);
  afirmar(p2.status === 0, `plugin copiado (só plugin/lib): código 0 (${p2.stderr.trim() || "sem stderr"})`);
  rmSync(join(copia, "lib", "config-efetiva.cjs"));
  const p3 = rodar(join(copia, "skills", "_esteira", "lib", "sensivel.mjs"), ["--categorias", "--spec", spec], env);
  afirmar(p3.status === 2 && p3.stderr.includes("não consegui carregar o resolvedor"), "plugin sem lib/config-efetiva.cjs: sai com código 2");
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

console.log(falhas === 0 ? "\ntudo certo" : `\n${falhas} falha(s)`);
process.exit(falhas === 0 ? 0 : 1);
