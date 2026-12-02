---
data: 2026-11-19
tipo: decisao
escopo: "#205"
---

# Aviso de entrega atrasada só depois de 2 dias de tolerância

A entrega só conta como atrasada passados `TOLERANCIA_ATRASO_DIAS` (2) além do prazo prometido; só então `src/entregas/atraso.ts` pede o aviso ao cliente (card #205).

**Por quê:** A transportadora costuma atrasar um dia sem consequência; avisar no primeiro dia gerava chamados de suporte por entregas que chegavam no dia seguinte.

**Descartado:** Avisar no minuto em que o prazo vence; deixar a tolerância configurável por transportadora (complexidade sem pedido real).
