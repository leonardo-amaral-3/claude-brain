#!/usr/bin/env node
// Corredor do portão da F3 (Emenda F3-1): roda, em ordem alfabética, todo `scripts/qa-teste/*.mjs`
// e sai 1 se algum sair ≠ 0. Cada task da F3 cria o seu módulo; o comando do portão continua um só.
// Uso: node scripts/qa-teste.mjs [módulo ...]   (sem argumento, todos)
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const pasta = join(dirname(fileURLToPath(import.meta.url)), "qa-teste");
const todos = readdirSync(pasta).filter((f) => f.endsWith(".mjs")).sort();
const pedidos = process.argv.slice(2).map((m) => (m.endsWith(".mjs") ? m : `${m}.mjs`));
const modulos = pedidos.length ? pedidos : todos;
const desconhecidos = modulos.filter((m) => !todos.includes(m));
if (desconhecidos.length) {
  console.error(`qa-teste: módulo inexistente em scripts/qa-teste/: ${desconhecidos.join(", ")}`);
  process.exit(1);
}

const falhou = [];
for (const m of modulos) {
  console.log(`\n=== ${m}`);
  const r = spawnSync(process.execPath, [join(pasta, m)], { stdio: "inherit" });
  if (r.status !== 0) falhou.push(`${m} (saída ${r.status})`);
}
console.log(`\n${modulos.length} módulo(s): ${modulos.map((m) => m.replace(/\.mjs$/, "")).join(", ")}`);
if (falhou.length) {
  console.error(`FALHOU: ${falhou.join("; ")}`);
  process.exit(1);
}
console.log("qa-teste: tudo verde");
