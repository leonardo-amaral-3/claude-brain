#!/usr/bin/env node
// Shim TEMPORÁRIO: o código mudou para skills/_esteira/lib/ondas.mjs (F0 do #113).
// Some na F4b do #113; até lá reexporta o módulo e roda a mesma CLI quando chamado como script.
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { main } from "../_esteira/lib/ondas.mjs";

export * from "../_esteira/lib/ondas.mjs";

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) main();
