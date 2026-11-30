❌ Status: Not Started
Onda: 5
Depende de: 5
Toca: `peso/peso.mjs`, `scripts/peso-teste.mjs`

# Task 6: Desconto de bug em código recente

## Context

You are implementing part of a larger feature. Read this first:
- **Spec**: [`planning/96-peso-por-card/spec.md`](../spec.md) — ALL requirements, technical decisions, patterns and standards. Follow it strictly; do not deviate. If reality contradicts the spec, STOP and follow the deviation protocol (do not improvise silently).

The code lives in the `claude-brain/` repository (this worktree, `/home/leo/pessoal/claude-brain-96-peso-por-card`) — **its own git repository**; run every git command from inside it. Work happens on the feature branch named in the spec's `## Execution` (already checked out by `/gm-implement`).

This is task 6 of 6. As tasks de `Depende de:` já estão no código; outras desta onda correm ao mesmo tempo em outras worktrees e não estão aqui.

Premissas da spec em que esta task se apoia (`## Premissas medidas`): o compare REST devolve
`merge_base_commit.sha` e `files[]` com `patch` e `status`; `Commit.blame(path)` devolve as faixas com
`associatedPullRequests{number mergedAt baseRefName author{login}}`.

**Repo público:** só fixtures inventadas (ver `## Plano de testes`).

## Scope

- `peso/peso.mjs`: `### Desconto de bug (R6)` inteiro, passos 1–6, usando o compare e o `PesoBlame` do
  `github.mjs` e o `linhasAntigas`/`cardDaPr` do `regua.mjs`: só para card do Project que é bug, nunca com
  `--so-entregue`; falha do compare ou do blame → parte normal e `blameIndisponivel`; janela entre merges;
  descontos negativos para os autores de origem na semana do conserto, entrando no relatório pelo ponto que a
  task 5 deixou; contagem `prsComBugRecente`. Peso, Peso previsto e Peso entregue do card não mudam.
- `scripts/peso-teste.mjs`: as linhas R6 e R6 (bordas), e a parte "card bug sem desconto" de R11.
- NÃO entra aqui: mudar a régua, o previsto ou a gravação.

## Verification

- Command(s) that must pass: `node scripts/peso-teste.mjs`
- Acceptance criteria covered: R6; R11 (desconto ignorado com `--so-entregue`).

## Completion Checklist

- [ ] Everything in scope implemented per the spec
- [ ] Verification command(s) green
- [ ] Code compiles; no unused imports/variables

## Workflow

1. Implement; run the checklist.
2. Present the summary: the verification result first, then a risk-ranked reading order — what deserves a careful look and why, not a changelog.
3. Flip the first line of this file to `✅ Status: Complete` — **before** the commit, so the `✅` goes in it.
4. Commit from inside the repo, message ending with the trailer `Card: #96` — and put that commit to the human as a choice (*ação irreversível*), never as consent to be typed.
