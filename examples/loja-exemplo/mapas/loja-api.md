# Mapa da loja-api

API fictícia de uma loja online. Cinco áreas em `src/`, cada uma numa pasta.

## Entrypoints

- `src/index.ts` — monta as rotas e liga as áreas; é o único arquivo que conhece todas.

## Fluxos

- **Pedido**: `pedidos/pedido.ts` define o estado (`aberto`, `pago`, `enviado`, `cancelado`).
  Cancelar passa por `pedidos/cancelamento.ts`, que decide se o pedido segue direto ou vai para a
  fila de revisão em `pedidos/revisao.ts`.
- **Estoque**: `estoque/reserva.ts` reserva itens ao criar o pedido; `estoque/expiracao.ts` libera
  a reserva que passou de `RESERVA_TTL_MINUTOS` sem pagamento.
- **Frete**: `frete/faixas.ts` calcula o valor pela faixa de CEP.
- **Cupom**: `cupom/cupom.ts` aplica um cupom por pedido; cupons não acumulam.
- **Entrega**: `entregas/atraso.ts` marca a entrega atrasada e pede o aviso ao cliente em
  `notificacao/enviar.ts`.

## Pegadinhas

- O cancelamento de pedido já enviado nunca é automático: ver a decisão sobre revisão no cancelamento.
- A reserva expira por relógio do servidor, não do cliente; o teste usa um relógio injetado.
