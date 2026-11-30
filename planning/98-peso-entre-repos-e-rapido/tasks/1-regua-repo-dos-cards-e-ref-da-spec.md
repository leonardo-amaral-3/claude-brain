❌ Status: Not Started
Onda: 1
Depende de: —
Toca: `peso/regua.mjs`, `peso/regras-exemplo.json`, `scripts/peso-teste.mjs`

# Task 1: `repoDosCards`, `cardDaPr` com tradução e `refDaSpec` na régua

## Context

You are implementing part of a larger feature. Read this first:
- **Spec**: [`planning/98-peso-entre-repos-e-rapido/spec.md`](../spec.md) — ALL requirements, technical decisions, patterns and standards. Follow it strictly; do not deviate. If reality contradicts the spec, STOP and follow the deviation protocol (do not improvise silently).
- The spec of #96, `planning/96-peso-por-card/spec.md`, still holds in everything this one does not change.

The code lives in the `claude-brain/` repository (this worktree, `/home/leo/pessoal/claude-brain-98-peso-entre-repos-e-rapido`) — **its own git repository**; run every git command from inside it. Work happens on the feature branch named in the spec's `## Execution` (already checked out by `/gm-implement`).

This is task 1 of 6. As tasks de `Depende de:` já estão no código; outras desta onda correm ao mesmo tempo em outras worktrees e não estão aqui.

Premissas da spec em que esta task se apoia (`## Premissas medidas`): **P3** (formato do `gm:spec-ref`: link
com `#issuecomment-…` seguido de `#n` em texto) e **P5** (`cardDaPr` usa o repo da PR para `#n` sem repo e
para o número da branch).

**Repo público:** só fixtures inventadas (`org-z`, `loja`, `satelite-a`, `motor-a`, `segredo-x`).

## Scope

- `peso/regua.mjs`, só as partes puras da spec:
  - `### Arquivo de regras`: `repoDosCards` em `CHAVES_DO_TOPO`, validação e a forma carregada (`Map`).
  - `### cardDaPr(pr, dono, repoDosCards = new Map())`: o terceiro parâmetro e o campo `traduzido`.
  - `### refDaSpec(corpo, card)`: a função nova, pura.
- `peso/regras-exemplo.json`: a chave `repoDosCards` do `## File Change Summary`.
- `scripts/peso-teste.mjs`: os cenários puros `card entre repos — cardDaPr`, `regras — repoDosCards` e
  `refDaSpec` de `## Plano de testes`.

**Fora desta task:** `peso/peso.mjs` (passar o mapa nas chamadas, `prsEntreRepos`, ler o `gm:spec-ref` —
task 6), `peso/github.mjs` e o gh falso. As chamadas existentes de `cardDaPr` sem o terceiro argumento
continuam com o comportamento de hoje, então o motor não muda nesta task.

## Verification

- Command(s) that must pass: `node scripts/peso-teste.mjs` (código 0, todos os cenários do #96 inclusive).
- Acceptance criteria covered: R1 (parte pura: tradução, repo explícito nunca reescrito, repo sem entrada,
  validação da chave sem nomes na mensagem), R2 (parte pura: `refDaSpec`), R5.

## Completion Checklist

- [ ] Everything in scope implemented per the spec
- [ ] Verification command(s) green
- [ ] Code compiles; no unused imports/variables

## Workflow

1. Implement; run the checklist.
2. Present the summary: the verification result first, then a risk-ranked reading order — what deserves a careful look and why, not a changelog.
3. Flip the first line of this file to `✅ Status: Complete` — **before** the commit, so the `✅` goes in it.
4. Commit from inside `claude-brain/`, message ending with the trailer `Card: #98` — and put that commit to the human as a choice (*ação irreversível*), never as consent to be typed.
