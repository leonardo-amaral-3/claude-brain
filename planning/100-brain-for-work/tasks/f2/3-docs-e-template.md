❌ Status: Not Started
Onda: 3
Depende de: 1, 2
Toca: `docs/esteira-gm.md`, `templates/CLAUDE.example.md`, `scripts/gm-spec-sensivel-teste.mjs`

# Task 3: `docs/esteira-gm.md` e o template falam da política do workspace

## Context

You are implementing part of a larger feature. Read this first:
- **Spec**: [`planning/100-brain-for-work/spec.md`](../../spec.md) — ALL requirements, technical decisions, patterns and standards. Follow it strictly; do not deviate. If reality contradicts the spec, STOP and follow the deviation protocol (do not improvise silently).
- **Card**: #102 (fase F2 do épico #100). O contrato da fase é o comentário `gm:spec-ref` do #102. Emendas desta fase vão para `planning/100-brain-for-work/emendas/f2.md`; o `spec.md` não é reescrito nesta fase.

The code lives in the `claude-brain/` repository (this worktree, `/home/leo/pessoal/claude-brain-102-politica-nas-skills`). It is **its own git repository**, so run every git command from inside it. Work happens on the feature branch named in the `gm:spec-ref` (`feat/102-politica-nas-skills`), already checked out by `/gm-implement`.

This is task 3 of 3. As tasks de `Depende de:` já estão no código; outras desta onda correm ao mesmo tempo em outras worktrees e não estão aqui.

Premissas medidas em que esta task se apoia (resumo da quebra, 02/12/2026, `origin/dev` `8e85416`):
`docs/esteira-gm.md:93` e `templates/CLAUDE.example.md:86-87` ainda listam as quatro categorias de hoje,
e `scripts/gm-spec-sensivel-teste.mjs:699-700,704-708` exige essa lista nos dois arquivos; `docs/pack.md`
existe (F1) e é o destino do parágrafo novo.

**Repo público:** nenhum termo de domínio do consumidor privado em arquivo do repo, commit ou
comentário. Use só os marcadores da seção Execution da spec.

## Scope

- `docs/esteira-gm.md:93`: a frase nova de `### F2 — Política nas skills` e o parágrafo
  `### A política do workspace`, apontando para `docs/pack.md`.
- `templates/CLAUDE.example.md:86`: "spec sensível (uma das categorias sensíveis da política)".
- `scripts/gm-spec-sensivel-teste.mjs`: as asserções sobre `docs/esteira-gm.md` e o template passam a
  exigir a frase nova (`## Plano de testes` › F2) e, como hoje, nenhuma lista velha.

**Fora desta task:** qualquer `SKILL.md`, `sensivel.mjs` e `CLAUDE.md` (tasks 1 e 2); a tradução e o
resto de `docs/esteira-gm.md` que ainda tiver termo de domínio fora da linha 93 (F5, R5.7).

## Verification

- Command(s) that must pass (código 0), a suíte inteira da F2, porque esta é a última task:
  - `node scripts/gm-spec-sensivel-teste.mjs` e `node scripts/gm-spec-sensivel-teste.mjs --referencia <WS>/claude/brain-referencia/2026-12-02`
  - `node scripts/politica-teste.mjs` e `node scripts/politica-teste.mjs --pack <WS>/claude/packs/<ID> --referencia <WS>/claude/brain-referencia/2026-12-02`
  - `node scripts/gm-ship-merge-teste.mjs`
  - `node scripts/skills-comum.mjs --check` e `node scripts/skills-comum-teste.mjs`
  - `node scripts/gm-triage-jev-teste.mjs`
  - `node scripts/config-efetiva-teste.mjs`
- Acceptance criteria covered: R2.3 (texto das docs), e o fechamento da suíte de R2.1 a R2.6.

## Completion Checklist

- [ ] Everything in scope implemented per the spec
- [ ] Verification command(s) green
- [ ] Code compiles; no unused imports/variables

## Workflow

1. Implement; run the checklist.
2. Present the summary: the verification result first, then a risk-ranked reading order — what deserves a careful look and why, not a changelog.
3. Flip the first line of this file to `✅ Status: Complete` — **before** the commit, so the `✅` goes in it.
4. Commit from inside `claude-brain/`, message ending with the trailer `Card: #102` — and put that commit to the human as a choice (*ação irreversível*), never as consent to be typed.
