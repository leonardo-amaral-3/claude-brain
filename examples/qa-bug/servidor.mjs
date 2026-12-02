// App web mínimo do exemplo `qa-bug`: uma lojinha fictícia com carrinho. Node puro, sem dependência.
// Sobe em 127.0.0.1 na porta de PORT (0 ou ausente = uma porta livre) e imprime
// `ouvindo http://127.0.0.1:<porta>` na saída. Sobe e desce com SIGTERM/SIGINT, sem processo órfão.
//
// O BUG SEMEADO (de propósito): o total do carrinho vem de `calcularTotal`, que guarda só o preço
// do ÚLTIMO item adicionado em vez de somar todos. Com um item o total está certo; com dois ou mais
// ele mostra só o último. É visível na página (#total) e na API (GET /api/carrinho).
import { createServer } from "node:http";

// Seed próprio: três produtos fictícios, preços em centavos.
export const PRODUTOS = [
  { id: "caneta", nome: "Caneta azul", centavos: 350 },
  { id: "caderno", nome: "Caderno 96 folhas", centavos: 1890 },
  { id: "borracha", nome: "Borracha branca", centavos: 250 },
];

let carrinho = [];

function calcularTotal(itens) {
  // BUG: deveria ser itens.reduce((s, i) => s + i.centavos, 0)
  return itens.length ? itens[itens.length - 1].centavos : 0;
}

const reais = (c) => `R$ ${(c / 100).toFixed(2).replace(".", ",")}`;

const PAGINA = `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><title>Lojinha</title></head>
<body>
<h1>Lojinha</h1>
<ul id="produtos">${PRODUTOS.map(
  (p) => `<li>${p.nome} — ${reais(p.centavos)} <button id="add-${p.id}" data-id="${p.id}">Adicionar ${p.nome}</button></li>`
).join("")}</ul>
<h2>Carrinho</h2>
<ul id="itens"></ul>
<p>Total: <strong id="total">R$ 0,00</strong></p>
<button id="limpar">Limpar carrinho</button>
<script>
const reais = (c) => "R$ " + (c / 100).toFixed(2).replace(".", ",");
async function atualizar() {
  const c = await (await fetch("/api/carrinho")).json();
  document.getElementById("itens").innerHTML = c.itens.map((i) => "<li>" + i.nome + "</li>").join("");
  document.getElementById("total").textContent = reais(c.total_centavos);
}
document.querySelectorAll("[data-id]").forEach((b) => b.addEventListener("click", async () => {
  await fetch("/api/carrinho", { method: "POST", body: JSON.stringify({ id: b.dataset.id }) });
  await atualizar();
}));
document.getElementById("limpar").addEventListener("click", async () => {
  await fetch("/api/carrinho", { method: "DELETE" });
  await atualizar();
});
atualizar();
</script>
</body></html>`;

export function criarServidor() {
  return createServer((req, res) => {
    const json = (status, obj) => {
      res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
      res.end(JSON.stringify(obj));
    };
    const estado = () => ({ itens: carrinho, total_centavos: calcularTotal(carrinho), total: reais(calcularTotal(carrinho)) });
    if (req.url === "/" && req.method === "GET") {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      return res.end(PAGINA);
    }
    if (req.url === "/api/carrinho" && req.method === "GET") return json(200, estado());
    if (req.url === "/api/carrinho" && req.method === "DELETE") {
      carrinho = [];
      return json(200, estado());
    }
    if (req.url === "/api/carrinho" && req.method === "POST") {
      let corpo = "";
      req.on("data", (d) => (corpo += d));
      req.on("end", () => {
        let id;
        try {
          id = JSON.parse(corpo).id;
        } catch {
          return json(400, { erro: "corpo inválido" });
        }
        const p = PRODUTOS.find((x) => x.id === id);
        if (!p) return json(404, { erro: `produto desconhecido: ${id}` });
        carrinho.push(p);
        json(200, estado());
      });
      return;
    }
    json(404, { erro: "não encontrado" });
  });
}

// Só sobe quando executado direto, e não ao ser importado.
if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith("servidor.mjs")) {
  const srv = criarServidor();
  const porta = Number(process.env.PORT || 0);
  srv.listen(porta, "127.0.0.1", () => console.log(`ouvindo http://127.0.0.1:${srv.address().port}`));
  const descer = () => srv.close(() => process.exit(0));
  process.on("SIGTERM", descer);
  process.on("SIGINT", descer);
}
