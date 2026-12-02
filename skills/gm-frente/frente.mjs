#!/usr/bin/env node
// Shim TEMPORÁRIO: o condutor mudou para skills/_esteira/condutor.mjs (F4a do #113). A F4b ainda chama o
// /gm-frente, e a F4c remove este arquivo; até lá ele reexporta o condutor e roda a mesma CLI
// (`iniciar`, `conduzir`, `estado`, com as mesmas opções) quando chamado como script.
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { principal } from "../_esteira/condutor.mjs";

export * from "../_esteira/condutor.mjs";

// realpath dos dois lados, como os outros shims: chamado por link simbólico também roda a CLI.
const ehScript = () => { try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } };
if (process.argv[1] && ehScript()) principal(process.argv.slice(2)).then((c) => process.exit(c));
