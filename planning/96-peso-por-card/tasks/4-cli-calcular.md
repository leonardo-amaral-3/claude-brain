❌ Status: Not Started
Onda: 3
Depende de: 1, 2
Toca: `peso/peso.mjs`, `scripts/peso-teste.mjs`

# Task 4: CLI e o subcomando `calcular`

## Context

You are implementing part of a larger feature. Read this first:
- **Spec**: [`planning/96-peso-por-card/spec.md`](../spec.md) — ALL requirements, technical decisions, patterns and standards. Follow it strictly; do not deviate. If reality contradicts the spec, STOP and follow the deviation protocol (do not improvise silently).

The code lives in the `claude-brain/` repository (this worktree, `/home/leo/pessoal/claude-brain-96-peso-por-card`) — **its own git repository**; run every git command from inside it. Work happens on the feature branch named in the spec's `## Execution` (already checked out by `/gm-implement`).

This is task 4 of 6. As tasks de `Depende de:` já estão no código; outras desta onda correm ao mesmo tempo em outras worktrees e não estão aqui.

Premissas da spec em que esta task se apoia (`## Premissas medidas`): histórico de edição com o corpo original
no nó `editedAt == createdAt`; comentário nunca editado com `lastEditedAt: null`; Project sem campo NUMBER
(precisa de `--criar-campos`); `ProjectV2FieldValue.number`.

**Repo público:** só fixtures inventadas (ver `## Plano de testes`).

## Scope

- `peso/peso.mjs`: o CLI inteiro de `### CLI` (os dois subcomandos aceitos pelo parser, as opções de cada um,
  as validações e os códigos, no estilo de `skills/gm-release/trem.mjs`) e o pipeline do `calcular`: regras →
  dono → Project e campos → busca → filtros de `prs` → card de cada PR → `### Previsto` (passos 1–5) →
  `### Entregue, oficial e crédito` (inclusive PRs anteriores a `desde` e card fora do Project) →
  `### calcular` (gravação só do que mudou, `--criar-campos`, `--so-entregue`, contagens, `--detalhe`, logs
  só com contagens). O `relatorio` pode ficar como subcomando que a task 5 preenche; o desconto de bug é da
  task 6 (aqui a contagem `bugs` já existe, `prsComBugRecente`/`blameIndisponivel` ficam 0).
- `scripts/peso-teste.mjs`: os cenários de ponta a ponta das linhas R1, R1 (`desde` móvel), R3, R3/R4
  (gravado), R4 (as partes do CLI), R8 (para `calcular`), R9, R10, R11 (a parte sem bug), "filtros"
  (a avulsa conta como `cardsAvulsos` e não é gravada), "card fora do Project", "gh" (falha com
  `motor-segredo` e dono/Project inexistente), "regras" (`bug.campo` `TEXT`) e "argumentos".
- NÃO entra aqui: agregação do relatório (task 5), compare/blame/desconto (task 6).

## Verification

- Command(s) that must pass: `node scripts/peso-teste.mjs`
- Acceptance criteria covered: R1, R3, R4, R8 (calcular), R9, R10, R11 (sem desconto).

## Completion Checklist

- [ ] Everything in scope implemented per the spec
- [ ] Verification command(s) green
- [ ] Code compiles; no unused imports/variables

## Workflow

1. Implement; run the checklist.
2. Present the summary: the verification result first, then a risk-ranked reading order — what deserves a careful look and why, not a changelog.
3. Flip the first line of this file to `✅ Status: Complete` — **before** the commit, so the `✅` goes in it.
4. Commit from inside the repo, message ending with the trailer `Card: #96` — and put that commit to the human as a choice (*ação irreversível*), never as consent to be typed.
