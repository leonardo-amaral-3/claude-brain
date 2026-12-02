# Cancelamento de pedido com revisão — Spec

Card: #201 · Status: aprovada

## Requisitos & critérios de aceite

- R1. Cancelar pedido `aberto` ou `pago` de até R$ 500 cancela direto.
- R2. Cancelar pedido `enviado`, ou de valor acima de R$ 500, não cancela: devolve um protocolo de revisão.
- R3. A fila de revisão lista os protocolos pendentes.

## Implementação

`cancelar` em `src/pedidos/cancelamento.ts` decide; `enfileirarRevisao` em `src/pedidos/revisao.ts` guarda.
O limite é a constante `LIMITE_CANCELAMENTO_DIRETO_CENTAVOS`.

## Plano de testes

Pedido enviado vai para revisão; pedido aberto de R$ 100 cancela; pedido pago de R$ 600 vai para revisão.
