---
data: 2026-11-12
tipo: decisao
escopo: "#203"
---

# A reserva de estoque expira em 30 minutos sem pagamento

Toda reserva vale `RESERVA_TTL_MINUTOS` (30) em `src/estoque/reserva.ts`; passado o prazo sem pagamento, `src/estoque/expiracao.ts` libera os itens de volta ao estoque (card #203, PR #303).

**Por quê:** Sem prazo, quem abandona o carrinho segura o último item para sempre. Trinta minutos cobre o tempo de pagar com boleto instantâneo sem prender o estoque por uma tarde.

**Descartado:** Reserva sem prazo; prazo de 24 horas (item raro some da vitrine por um dia); sem reserva (dois clientes pagam o mesmo item).
