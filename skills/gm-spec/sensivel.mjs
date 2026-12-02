#!/usr/bin/env node
// Shim TEMPORÁRIO: o código mudou para skills/_esteira/lib/sensivel.mjs (F0 do #113).
// Some na F4b do #113; até lá reexporta o módulo e roda a mesma CLI quando chamado como script.
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { main } from "../_esteira/lib/sensivel.mjs";

export * from "../_esteira/lib/sensivel.mjs";

function ehPontoDeEntrada() {
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (ehPontoDeEntrada()) await main();
