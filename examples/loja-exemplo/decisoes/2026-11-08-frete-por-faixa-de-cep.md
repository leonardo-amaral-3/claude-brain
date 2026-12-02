---
data: 2026-11-08
tipo: decisao
escopo: "#202"
---

# Frete calculado por faixa de CEP, não por distância

O valor do frete sai de uma tabela de faixas de CEP em `src/frete/faixas.ts`, três faixas no início (card #202, PR #302). CEP fora das faixas não tem entrega.

**Por quê:** Distância exigiria geocodificar o endereço a cada pedido e uma chave de API paga; a faixa de CEP é uma consulta local, previsível e fácil de explicar ao cliente.

**Descartado:** Frete por distância em quilômetros; frete grátis acima de um valor (fica para depois, não bloqueia esta entrega).
