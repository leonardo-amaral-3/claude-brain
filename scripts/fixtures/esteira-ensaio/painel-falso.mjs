// O `BRAIN_PAINEL_FALSO` do painel.mjs, para o ensaio (scripts/esteira-ensaio.mjs). Sem rede e sem cota.
// Chamado como `node painel-falso.mjs <binário> <args>`, com o prompt do papel no stdin. Responde "sem achados"
// pelo papel (a primeira linha do prompt traz `papel=<id>`) e registra início e fim em $FALSO_DIR/painel.jsonl.
import { appendFileSync } from "node:fs";
import { join } from "node:path";

const dir = process.env.FALSO_DIR;
let stdin = "";
for await (const c of process.stdin) stdin += c;
const papel = (/papel=([a-z0-9-]+)/.exec(stdin.split("\n")[0]) || [])[1] || "?";
const inicio = Date.now();
await new Promise((r) => setTimeout(r, 150));
if (dir) appendFileSync(join(dir, "painel.jsonl"), JSON.stringify({ papel, inicio, fim: Date.now(), cwd: process.cwd() }) + "\n");
const resposta = { estado: "ok", motivo: null, resumo: "sem achados", achados: [] };
process.stdout.write(JSON.stringify({ type: "result", is_error: false, result: JSON.stringify(resposta), modelUsage: { "modelo-falso": { inputTokens: 1 } } }));
