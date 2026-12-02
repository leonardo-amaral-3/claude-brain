# loja-exemplo

Workspace **inteiramente fictício**: a "Loja Exemplo" não existe, e nenhum nome, card, PR, decisão ou
linha de código aqui vem de um produto ou de uma empresa real. Serve para provar o brain-mcp sem dado
de ninguém: o `npm run eval:exemplo` indexa esta pasta num banco temporário e mede a busca contra o
`golden-exemplo.json`.

O que há aqui, no formato que o brain indexa:

- `planning/` — duas features com spec e tasks (`201-cancelamento-com-revisao`, `202-frete-por-faixa-de-cep`).
- `decisoes/` — seis decisões; uma responde "por que o cancelamento de um pedido exige revisão?".
- `github/docs/loja-api/{cards,prs}/` — espelho estático de 6 cards e 4 PRs, sem sincronizar com GitHub.
- `src/` — o código TypeScript da loja fictícia (10 arquivos).
- `mapas/loja-api.md` — o mapa de arquitetura.
- `brain.config.json` — as raízes, relativas a `${EXEMPLO}` (a pasta absoluta deste exemplo).
- `smoke-casos.json` — as consultas do smoke para este corpus (`BRAIN_SMOKE_CASOS`).
