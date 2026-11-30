❌ Status: Not Started
Onda: 1
Depende de: —
Toca: `docs/peso.md`

# Task 2: Documentação do motor (`docs/peso.md`)

## Context

You are implementing part of a larger feature. Read this first:
- **Spec**: [`planning/98-peso-entre-repos-e-rapido/spec.md`](../spec.md) — ALL requirements, technical decisions, patterns and standards. Follow it strictly; do not deviate. If reality contradicts the spec, STOP and follow the deviation protocol (do not improvise silently).

The code lives in the `claude-brain/` repository (this worktree, `/home/leo/pessoal/claude-brain-98-peso-entre-repos-e-rapido`) — **its own git repository**; run every git command from inside it. Work happens on the feature branch named in the spec's `## Execution` (already checked out by `/gm-implement`).

This is task 2 of 6. As tasks de `Depende de:` já estão no código; outras desta onda correm ao mesmo tempo em outras worktrees e não estão aqui.

Premissas da spec em que esta task se apoia (`## Premissas medidas`): **P1** (erro parcial: o que o token
não lê), **P3** (formato do `gm:spec-ref`) e **P9** (a conta que justifica paralelo e lotes). A doc descreve
o comportamento que a spec fixa; o código chega pelas tasks 1, 3–6, e a doc não pode prometer nada que a
spec não diga.

**Repo público:** só exemplos inventados (`{"satelite-a": "loja"}`), nenhum nome real de org, repo ou
pessoa.

## Scope

- `docs/peso.md`, exatamente as seções de `### Documentação (docs/peso.md)` da spec: `--paralelo` em
  `### Subcomandos e opções`; `repoDosCards` e as três regras de R1 em `## Arquivo de regras`; a fase de
  épico com `gm:spec-ref` em `## O que o motor calcula`; as quatro contagens novas em `## O que sai`; os
  três itens novos de `## Limites`; a seção curta `## Desempenho`.

**Fora desta task:** qualquer código ou teste.

## Verification

- Command(s) that must pass: `node scripts/peso-teste.mjs` (código 0 — a doc não toca código, mas a suíte
  continua verde) e o diff de `docs/peso.md` relido à mão contra `## Escopo e limite público` da spec
  (nenhum nome real de org, repo ou pessoa; só os exemplos inventados).
- Acceptance criteria covered: a parte de documentação de R1–R4 (`## File Change Summary`, linha de
  `docs/peso.md`).

## Completion Checklist

- [ ] Everything in scope implemented per the spec
- [ ] Verification command(s) green
- [ ] Code compiles; no unused imports/variables

## Workflow

1. Implement; run the checklist.
2. Present the summary: the verification result first, then a risk-ranked reading order — what deserves a careful look and why, not a changelog.
3. Flip the first line of this file to `✅ Status: Complete` — **before** the commit, so the `✅` goes in it.
4. Commit from inside `claude-brain/`, message ending with the trailer `Card: #98` — and put that commit to the human as a choice (*ação irreversível*), never as consent to be typed.
