---
data: 2026-11-22
tipo: decisao
escopo: "src/estoque/expiracao.ts"
---

# Funções de prazo recebem o relógio como argumento

`expirou` e `liberarExpiradas` em `src/estoque/expiracao.ts` recebem o `agora` por parâmetro, em vez de ler `new Date()` por dentro.

**Por quê:** O teste de expiração precisa avançar o relógio em minutos sem dormir; relógio global faria a suíte esperar 30 minutos de verdade ou depender de mock do sistema.

**Descartado:** Mockar o relógio do sistema nos testes (frágil entre runners); expor um serviço de tempo (peso demais para duas funções).
