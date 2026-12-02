#!/usr/bin/env node
// Shim TEMPORÁRIO: o código mudou para skills/_esteira/lib/ondas.mjs (F0 do #113).
// Some na F4b do #113; até lá reexporta o módulo e roda a mesma CLI quando chamado como script.
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { main } from "../_esteira/lib/ondas.mjs";

export * from "../_esteira/lib/ondas.mjs";

// realpath dos dois lados, como os outros shims: chamado por link simbólico também roda a CLI.
const ehScript = () => { try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } };
if (process.argv[1] && ehScript()) main();
