---
data: 2026-11-05
tipo: decisao
escopo: "#201"
---

# Cancelamento de pedido de valor alto ou já enviado exige revisão

Cancelar um pedido já enviado, ou de valor acima de R$ 500, não cancela direto: o pedido entra na fila de revisão em `src/pedidos/revisao.ts` e só um humano conclui. A regra vive em `src/pedidos/cancelamento.ts` (card #201, PR #301).

**Por quê:** O estorno de um pedido que já saiu da loja não se desfaz: o produto está na rua e o dinheiro volta antes de a transportadora devolver. Três cancelamentos indevidos no mês de piloto custaram mais que a fila de revisão inteira.

**Descartado:** Cancelar sempre direto e estornar depois (perde dinheiro no pedido enviado); bloquear todo cancelamento depois do pagamento (irrita quem desistiu na hora).
