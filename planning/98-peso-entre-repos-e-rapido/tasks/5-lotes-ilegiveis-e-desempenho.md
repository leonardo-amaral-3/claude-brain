❌ Status: Not Started
Onda: 4
Depende de: 4
Toca: `peso/github.mjs`, `peso/peso.mjs`, `scripts/peso-teste.mjs`

# Task 5: Leituras em lote, cards ilegíveis, desconto só no intervalo e a prova de desempenho

## Context

You are implementing part of a larger feature. Read this first:
- **Spec**: [`planning/98-peso-entre-repos-e-rapido/spec.md`](../spec.md) — ALL requirements, technical decisions, patterns and standards. Follow it strictly; do not deviate. If reality contradicts the spec, STOP and follow the deviation protocol (do not improvise silently).

The code lives in the `claude-brain/` repository (this worktree, `/home/leo/pessoal/claude-brain-98-peso-entre-repos-e-rapido`) — **its own git repository**; run every git command from inside it. Work happens on the feature branch named in the spec's `## Execution` (already checked out by `/gm-implement`).

This is task 5 of 6. As tasks de `Depende de:` já estão no código; outras desta onda correm ao mesmo tempo em outras worktrees e não estão aqui.

Premissas da spec em que esta task se apoia (`## Premissas medidas`): **P1** (formato do erro parcial),
**P6** (leituras por card em série hoje), **P7** (compare e blame em PR anterior a `--desde`), **P8** (as
latências que o teste escala 1:10), **P9** (a conta de lotes × paralelo) e **P10** (`issue: null` com
`NOT_FOUND`).

**Repo público:** só fixtures inventadas.

## Scope

- `peso/github.mjs`: `**Leituras por card em lote (novas)**` (`comentariosLote`, `referenciasLote`,
  `edicoesLote`, a continuação por issue com `parcial` e a atribuição dos erros por alias) e `**Itens do
  Project (itens)**` (`{ lista, ilegiveis }`, nó `null` pulado).
- `peso/peso.mjs`, `**apurar (assíncrona), na ordem:**` exceto o que é de R1/R2: itens e busca em paralelo,
  `itensIlegiveis`, as leituras em lote (passos 3 e 5), o card ilegível do passo 6 (das suas referências,
  comentários e edições) virando card fora do Project, `preverCard` recebendo `lido` em vez de chamar o
  `gh`, e o desconto de bug do passo 8 (paralelo, partes anteriores a `--desde` puladas, ordem de soma
  determinística).
- `scripts/peso-teste.mjs`: o cenário direto de `gh.itens` passa a ler `.lista`; cenários novos
  `erro parcial — itens e cards` (sem a linha do pai de fase, que é da task 6), `erro parcial — o que para`
  (o restante, além do `errosComSaidaZero` da task 4), `lotes — continuação da paginação`,
  `paralelo não muda o resultado`, `desconto de bug — nada antes de --desde` e `desempenho — 800 PRs com
  latência` (o gerador de mundo é compartilhado pelos dois últimos cenários de R3).

**Fora desta task:** `repoDosCards` no motor, `prsEntreRepos`, `gm:spec-ref`, `specDoPai` e o segundo lote
de comentários do passo 4 — task 6. Aqui o card só usa o próprio `gm:spec`, como no #96.

## Verification

- Command(s) that must pass: `node scripts/peso-teste.mjs` (código 0, com o cenário de desempenho ≤ 30 s de
  parede, máximo simultâneo entre 2 e 6, as contagens de lote exatas da spec e `chamadasGh` igual às linhas
  do log).
- Acceptance criteria covered: R3 (lotes com aliases, nada de compare/blame antes de `--desde`, a meta de
  tempo provada com latência simulada), R4 (item do Project e card ilegíveis, nenhuma escrita sobre leitura
  parcial, o resto sai com código 2), R5.

## Completion Checklist

- [ ] Everything in scope implemented per the spec
- [ ] Verification command(s) green
- [ ] Code compiles; no unused imports/variables

## Workflow

1. Implement; run the checklist.
2. Present the summary: the verification result first, then a risk-ranked reading order — what deserves a careful look and why, not a changelog.
3. Flip the first line of this file to `✅ Status: Complete` — **before** the commit, so the `✅` goes in it.
4. Commit from inside `claude-brain/`, message ending with the trailer `Card: #98` — and put that commit to the human as a choice (*ação irreversível*), never as consent to be typed.
