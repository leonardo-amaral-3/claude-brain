// O `GM_ESTEIRA_NOTIFICADOR` do ensaio (scripts/esteira-ensaio.mjs, #175): nenhum `notify-send` ou `osascript` de
// verdade. Chamado como `notificador-falso.mjs <titulo> <corpo>` (por um shim `#!/bin/sh` no bin do mundo) e
// registra a chamada em $FALSO_DIR/notificacoes.jsonl, que o ensaio lê para contar quantas vezes foi chamado.
import { appendFileSync } from "node:fs";
import { join } from "node:path";

const dir = process.env.FALSO_DIR;
if (dir) appendFileSync(join(dir, "notificacoes.jsonl"), JSON.stringify({ args: process.argv.slice(2), t: Date.now() }) + "\n");
