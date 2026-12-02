// Cliente HTTP do exemplo `qa-bug`: roda um cenário contra o app em QA_BUG_URL e imprime o total.
// Uso: QA_BUG_URL=http://127.0.0.1:<porta> node cliente.mjs <cenario>
//   um-item       limpa, adiciona a caneta e imprime o total             (correto: R$ 3,50)
//   dois-itens    limpa, adiciona a caneta e o caderno e imprime o total (correto: R$ 22,40)
// Sai 0 e imprime `total: R$ x,yy`. Sai 2 com motivo se o cenário ou a URL faltarem.
const base = process.env.QA_BUG_URL;
const cenario = process.argv[2];
const CENARIOS = { "um-item": ["caneta"], "dois-itens": ["caneta", "caderno"] };
if (!base || !CENARIOS[cenario]) {
  console.error(`uso: QA_BUG_URL=<url> node cliente.mjs <${Object.keys(CENARIOS).join("|")}>`);
  process.exit(2);
}
await fetch(`${base}/api/carrinho`, { method: "DELETE" });
let ultimo;
for (const id of CENARIOS[cenario]) ultimo = await (await fetch(`${base}/api/carrinho`, { method: "POST", body: JSON.stringify({ id }) })).json();
console.log(`total: ${ultimo.total}`);
