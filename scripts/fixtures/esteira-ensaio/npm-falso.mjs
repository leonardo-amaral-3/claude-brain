// O `npm` do ensaio (scripts/esteira-ensaio.mjs, #175), à frente do PATH por um shim `#!/bin/sh`. O condutor só
// passa ao instalador o ambiente de `ENV_INSTALADOR` (lib/ambiente.mjs): o arquivo do mundo chega por
// `npm_config_ensaio_log`. Registra `{cwd, args}` nele e, para `ci`, cria `node_modules/` como o npm faria.
// Nenhuma rede, nenhum pacote.
import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

const args = process.argv.slice(2);
const log = process.env.npm_config_ensaio_log;
if (log) appendFileSync(log, JSON.stringify({ cwd: process.cwd(), args, t: Date.now() }) + "\n");
if (args[0] === "ci") mkdirSync(join(process.cwd(), "node_modules"), { recursive: true });
