#!/usr/bin/env node
// Testa os shims temporários da F0 do #113: `skills/gm-ship/merge-dev.mjs`, `skills/gm-spec/sensivel.mjs`
// e `skills/gm-frente/ondas.mjs` reexportam `skills/_esteira/lib/` e rodam a mesma CLI, com a mesma
// saída e o mesmo código. E, no layout instalado (`<casa>/skills` + `<casa>/hooks`), os dois caminhos
// do `sensivel.mjs` acham o `hooks/config-efetiva.cjs`. Sai na F4b do #113, junto com os shims.
// Sem rede, sem cota e sem framework. Uso: node scripts/esteira-lib-teste.mjs
// Sai 0 se todos os cenários passam, 1 se algum falha.
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const aqui = dirname(fileURLToPath(import.meta.url));
const raiz = join(aqui, "..");
const LIBS = [
  ["merge-dev.mjs", "gm-ship"],
  ["sensivel.mjs", "gm-spec"],
  ["ondas.mjs", "gm-frente"],
];
const novo = (nome, base = raiz) => join(base, "skills", "_esteira", "lib", nome);
const antigo = (nome, pasta, base = raiz) => join(base, "skills", pasta, nome);

let falhas = 0;
function afirmar(ok, msg) {
  console.log(`  ${ok ? "ok  " : "FALHA"} ${msg}`);
  if (!ok) falhas++;
}

const rodar = (script, argumentos, env = process.env) =>
  spawnSync(process.execPath, [script, ...argumentos], { cwd: raiz, env, encoding: "utf8", timeout: 60000 });
const mesmo = (a, b) => a.status === b.status && a.stdout === b.stdout && a.stderr === b.stderr;

console.log("shims: reexportam o módulo novo");
for (const [nome, pasta] of LIBS) {
  const n = await import(pathToFileURL(novo(nome)).href);
  const a = await import(pathToFileURL(antigo(nome, pasta)).href);
  const chaves = Object.keys(n).sort();
  afirmar(JSON.stringify(Object.keys(a).sort()) === JSON.stringify(chaves), `${pasta}/${nome}: as mesmas ${chaves.length} exportações`);
  afirmar(chaves.every((k) => a[k] === n[k]), `${pasta}/${nome}: cada exportação é a mesma referência`);
  afirmar(typeof n.main === "function", `${pasta}/${nome}: o módulo novo exporta main`);
}

console.log("shims: rodam a mesma CLI (código, stdout e stderr iguais)");
const CASOS = [
  ["merge-dev.mjs", "gm-ship", [], "sem argumentos (código 2)"],
  ["merge-dev.mjs", "gm-ship", ["--repo", "a/b", "--pr", "abc", "--spec", "x", "--base", "dev", "--ci", "sim"], "--pr inválido (código 2)"],
  ["sensivel.mjs", "gm-spec", ["--consultar", "--spec", "planning/66-telemetria/spec.md"], "--consultar de spec com registro"],
  ["sensivel.mjs", "gm-spec", ["--consultar"], "--consultar sem --spec (código 2)"],
  ["ondas.mjs", "gm-frente", ["--validar", "planning/100-brain-for-work/tasks/f1"], "--validar de pasta válida"],
  ["ondas.mjs", "gm-frente", [], "sem modo (código 2)"],
];
for (const [nome, pasta, argumentos, rotulo] of CASOS) {
  const n = rodar(novo(nome), argumentos);
  const a = rodar(antigo(nome, pasta), argumentos);
  afirmar(mesmo(n, a) && (n.stdout !== "" || n.stderr !== ""), `${pasta}/${nome} ${rotulo}: código ${a.status}, igual ao caminho novo`);
}

console.log("layout instalado: <casa>/skills/_esteira/lib → <casa>/hooks/config-efetiva.cjs");
const tmp = mkdtempSync(join(tmpdir(), "esteira-lib-"));
try {
  const casa = join(tmp, "casa");
  cpSync(join(raiz, "skills"), join(casa, "skills"), { recursive: true });
  cpSync(join(raiz, "hooks"), join(casa, "hooks"), { recursive: true });
  const ws = join(tmp, "fora");
  mkdirSync(ws, { recursive: true });
  const spec = join(ws, "spec.md");
  writeFileSync(spec, "# Spec de exemplo\n\nAjusta o texto de uma mensagem de ajuda.\n");
  const workspaces = join(tmp, "brain-workspaces.json");
  writeFileSync(workspaces, JSON.stringify({ workspaces: [] }));
  const env = { PATH: process.env.PATH, HOME: casa, CLAUDE_CONFIG_DIR: casa, BRAIN_WORKSPACES: workspaces };
  const n = rodar(novo("sensivel.mjs", casa), ["--categorias", "--spec", spec], env);
  const a = rodar(antigo("sensivel.mjs", "gm-spec", casa), ["--categorias", "--spec", spec], env);
  let saida = null;
  try { saida = JSON.parse(n.stdout); } catch {}
  afirmar(n.status === 0 && Array.isArray(saida?.categorias) && saida.categorias.length > 0, `caminho novo instalado: --categorias código 0 com categorias (${n.stderr.trim() || "sem stderr"})`);
  afirmar(mesmo(n, a), "shim instalado: --categorias igual ao caminho novo");
  // Sem o resolvedor na instalação, os dois param com código 2: prova que é o de `<casa>/hooks` que carregam.
  rmSync(join(casa, "hooks", "config-efetiva.cjs"));
  const n2 = rodar(novo("sensivel.mjs", casa), ["--categorias", "--spec", spec], env);
  const a2 = rodar(antigo("sensivel.mjs", "gm-spec", casa), ["--categorias", "--spec", spec], env);
  afirmar(n2.status === 2 && n2.stderr.includes("não consegui carregar o resolvedor") && mesmo(n2, a2), "sem <casa>/hooks/config-efetiva.cjs: os dois saem com código 2");
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

console.log(falhas === 0 ? "\ntudo certo" : `\n${falhas} falha(s)`);
process.exit(falhas === 0 ? 0 : 1);
