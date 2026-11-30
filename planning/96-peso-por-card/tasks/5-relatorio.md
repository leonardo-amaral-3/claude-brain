❌ Status: Not Started
Onda: 4
Depende de: 4
Toca: `peso/peso.mjs`, `scripts/peso-teste.mjs`

# Task 5: Subcomando `relatorio` por pessoa e semana

## Context

You are implementing part of a larger feature. Read this first:
- **Spec**: [`planning/96-peso-por-card/spec.md`](../spec.md) — ALL requirements, technical decisions, patterns and standards. Follow it strictly; do not deviate. If reality contradicts the spec, STOP and follow the deviation protocol (do not improvise silently).

The code lives in the `claude-brain/` repository (this worktree, `/home/leo/pessoal/claude-brain-96-peso-por-card`) — **its own git repository**; run every git command from inside it. Work happens on the feature branch named in the spec's `## Execution` (already checked out by `/gm-implement`).

This is task 5 of 6. As tasks de `Depende de:` já estão no código; outras desta onda correm ao mesmo tempo em outras worktrees e não estão aqui.

Nenhuma premissa de rede nova: esta task reusa o cálculo da task 4. Premissa da spec que ela exercita:
`--saida` é recusado pelo `git rev-parse --show-toplevel` (spec, `### relatorio`).

**Repo público:** só fixtures inventadas (ver `## Plano de testes`).

## Scope

- `peso/peso.mjs`: o `relatorio` de `### relatorio` — o mesmo cálculo do `calcular` sem escrever; os
  créditos de `### Entregue, oficial e crédito` agregados por autor e semana (`semanaDe`), PRs por autor
  (inclui avulsas), total e média semanal, arredondamento só na impressão, `-0` como `0`; `--formato md|json`;
  `--saida` com a guarda de repositório git e de pasta inexistente; stderr só com contagens. Deixe um ponto
  claro onde os descontos da task 6 entram na soma.
- `scripts/peso-teste.mjs`: as linhas R5 (partes 2 e 1 no `--formato json`), R7 (md com semanas e média,
  `--saida` em `git init` temporário → código 2 sem arquivo, `--saida` fora de git → arquivo gravado e stdout
  vazio), a parte de R8 do stderr do `relatorio`, e a avulsa da linha "filtros" contando no relatório.
- NÃO entra aqui: compare/blame/desconto (task 6).

## Verification

- Command(s) that must pass: `node scripts/peso-teste.mjs`
- Acceptance criteria covered: R5, R7, R8 (relatorio).

## Completion Checklist

- [ ] Everything in scope implemented per the spec
- [ ] Verification command(s) green
- [ ] Code compiles; no unused imports/variables

## Workflow

1. Implement; run the checklist.
2. Present the summary: the verification result first, then a risk-ranked reading order — what deserves a careful look and why, not a changelog.
3. Flip the first line of this file to `✅ Status: Complete` — **before** the commit, so the `✅` goes in it.
4. Commit from inside the repo, message ending with the trailer `Card: #96` — and put that commit to the human as a choice (*ação irreversível*), never as consent to be typed.
