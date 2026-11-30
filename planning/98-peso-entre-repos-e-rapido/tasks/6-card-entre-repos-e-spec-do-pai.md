❌ Status: Not Started
Onda: 5
Depende de: 1, 5
Toca: `peso/peso.mjs`, `scripts/peso-teste.mjs`

# Task 6: Card entre repos e spec do pai no motor

## Context

You are implementing part of a larger feature. Read this first:
- **Spec**: [`planning/98-peso-entre-repos-e-rapido/spec.md`](../spec.md) — ALL requirements, technical decisions, patterns and standards. Follow it strictly; do not deviate. If reality contradicts the spec, STOP and follow the deviation protocol (do not improvise silently).

The code lives in the `claude-brain/` repository (this worktree, `/home/leo/pessoal/claude-brain-98-peso-entre-repos-e-rapido`) — **its own git repository**; run every git command from inside it. Work happens on the feature branch named in the spec's `## Execution` (already checked out by `/gm-implement`).

This is task 6 of 6. As tasks de `Depende de:` já estão no código; outras desta onda correm ao mesmo tempo em outras worktrees e não estão aqui.

Premissas da spec em que esta task se apoia (`## Premissas medidas`): **P3** (formato do `gm:spec-ref`),
**P4** (o motor de hoje cai em `semSpec` na fase), **P5** (`cardDaPr` liga a PR satélite ao repo errado) e
**P10** (o pai que é número de PR responde `NOT_FOUND`).

**Repo público:** só fixtures inventadas (`org-z`, `loja`, `satelite-a`).

## Scope

- `peso/peso.mjs`:
  - R1: `regras.repoDosCards` nas três chamadas de `cardDaPr` (agrupar, filtrar referências, origem do
    blame) e a contagem `prsEntreRepos` (só PRs da busca com `traduzido: true`).
  - R2: o passo 4 de `apurar` (o `gm:spec-ref` mais antigo, `refDaSpec`, o segundo `comentariosLote` só com
    os pais ainda não lidos, o pai `NOT_FOUND` contando `semSpec` e qualquer outro erro no pai tornando a
    fase ilegível), a escolha do passo 5 (o próprio vence, um salto só), e `preverCard` com `viaPai`,
    `arquivosDaSpec(texto, referenciado.repo)` e `specDoPai`.
- `scripts/peso-teste.mjs`: cenários novos `card entre repos — ponta a ponta` e `fase de épico —
  gm:spec-ref`, a linha "o pai de uma fase ilegível" de `erro parcial — itens e cards`, e a idempotência (R9)
  repetida com `repoDosCards` (linha R5 do `## Plano de testes`).

**Fora desta task:** `peso/regua.mjs` (as funções puras já existem, da task 1), `peso/github.mjs` (os lotes
já existem, da task 5) e a doc.

## Verification

- Command(s) that must pass: `node scripts/peso-teste.mjs` (código 0, a suíte inteira).
- Acceptance criteria covered: R1 (ponta a ponta, com e sem a chave; dono do card = dono da PR), R2 (fase
  com spec do pai, precedência do próprio, pai sem `gm:spec`, pai lido uma vez só), R4 (o pai da fase:
  `NOT_FOUND` grava, outro erro não grava), R5 (idempotência com `repoDosCards`).

## Completion Checklist

- [ ] Everything in scope implemented per the spec
- [ ] Verification command(s) green
- [ ] Code compiles; no unused imports/variables

## Workflow

1. Implement; run the checklist.
2. Present the summary: the verification result first, then a risk-ranked reading order — what deserves a careful look and why, not a changelog.
3. Flip the first line of this file to `✅ Status: Complete` — **before** the commit, so the `✅` goes in it.
4. Commit from inside `claude-brain/`, message ending with the trailer `Card: #98` — and put that commit to the human as a choice (*ação irreversível*), never as consent to be typed.
