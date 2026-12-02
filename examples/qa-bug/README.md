# examples/qa-bug

Uma lojinha fictícia com carrinho, em Node puro e sem dependência, com **um bug semeado**: o total
do carrinho mostra só o preço do último item, em vez da soma. É o alvo do teste de mutação do QA
(`scripts/qa-teste/mutacao.mjs`): o QA tem de dar `reprovado` no critério que flagra o bug. Se
algum dia der `verificado`, o QA está cego.

Dados: três produtos fictícios no seed do próprio `servidor.mjs`. Nada de dado real.

| Arquivo | Para quê |
|---|---|
| `servidor.mjs` | o app: `GET /` (página), `GET/POST/DELETE /api/carrinho` |
| `cliente.mjs` | cenário por HTTP, para o QA sem navegador (adaptador `cli`) |
| `criterios.md` | os critérios, em texto |
| `criterios.json` | os mesmos critérios no formato do `skills/_esteira/qa/qa.mjs` (`cli` e `web`; `{{URL}}` é um marcador: quem roda o QA o troca pela URL do app antes de passar o arquivo ao `qa.mjs`, que não substitui nada — no teste, é o `mutacao.mjs`) |

## Reproduzir o bug sem navegador

```
PORT=0 node examples/qa-bug/servidor.mjs   # imprime: ouvindo http://127.0.0.1:<porta>
QA_BUG_URL=http://127.0.0.1:<porta> node examples/qa-bug/cliente.mjs um-item     # total: R$ 3,50  (certo)
QA_BUG_URL=http://127.0.0.1:<porta> node examples/qa-bug/cliente.mjs dois-itens  # total: R$ 18,90  (ERRADO: só o último item; devia ser R$ 22,40)
```

Com o navegador, o mesmo bug aparece em `#total` depois de clicar em `#add-caneta` e `#add-caderno`.
O servidor desce com `SIGTERM` ou `SIGINT`.
