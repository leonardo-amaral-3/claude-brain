---
data: 2026-11-15
tipo: decisao
escopo: "#204"
---

# Um cupom por pedido: cupons não acumulam

O segundo cupom no mesmo pedido é recusado com erro em `src/cupom/cupom.ts` (card #204, PR #304). Nada de soma nem de "o maior ganha".

**Por quê:** Dois cupons de 30% sobre o mesmo pedido zeravam a margem da campanha de lançamento; recusar é o comportamento mais fácil de explicar a quem digita o código.

**Descartado:** Acumular com teto de 40%; aplicar só o maior cupom em silêncio (o cliente não entende por que um sumiu).
