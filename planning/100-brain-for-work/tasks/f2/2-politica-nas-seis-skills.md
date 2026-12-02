❌ Status: Not Started
Onda: 2
Depende de: 1
Toca: `skills/_comum/opcionais.md`, `skills/gm-triage/SKILL.md`, `skills/gm-hotfix/SKILL.md`, `skills/gm-card/SKILL.md`, `skills/gm-release/SKILL.md`, `skills/gm-implement/SKILL.md`, `skills/gm-spec/SKILL.md`, `scripts/politica-teste.mjs`, `scripts/gm-spec-sensivel-teste.mjs`, `CLAUDE.md`

# Task 2: Bloco `## Política do workspace` e marcadores nas seis skills

## Context

You are implementing part of a larger feature. Read this first:
- **Spec**: [`planning/100-brain-for-work/spec.md`](../../spec.md) — ALL requirements, technical decisions, patterns and standards. Follow it strictly; do not deviate. If reality contradicts the spec, STOP and follow the deviation protocol (do not improvise silently).
- **Card**: #102 (fase F2 do épico #100). O contrato da fase é o comentário `gm:spec-ref` do #102. Emendas desta fase vão para `planning/100-brain-for-work/emendas/f2.md`; o `spec.md` não é reescrito nesta fase.

The code lives in the `claude-brain/` repository (this worktree, `/home/leo/pessoal/claude-brain-102-politica-nas-skills`). It is **its own git repository**, so run every git command from inside it. Work happens on the feature branch named in the `gm:spec-ref` (`feat/102-politica-nas-skills`), already checked out by `/gm-implement`.

This is task 2 of 3. As tasks de `Depende de:` já estão no código; outras desta onda correm ao mesmo tempo em outras worktrees e não estão aqui.

Premissas medidas em que esta task se apoia (resumo da quebra, 02/12/2026, `origin/dev` `8e85416`):
as seis `SKILL.md` não mudaram desde `c538920`, e cada uma das 33 linhas de
`<WS>/claude/brain-referencia/2026-12-02/blocos/linhas/` é igual à linha de mesmo número na skill
(33/33), então os números de linha de `### F2 — Política nas skills` valem; nenhuma das seis tem ainda o
cabeçalho `## Política do workspace`, e `scripts/skills-comum.mjs` carimba um bloco de
`skills/_comum/opcionais.md` só onde a skill já tem o cabeçalho; a saída de `config-efetiva.cjs politica`
com um `BRAIN_WORKSPACES` temporário que aponta o pack privado já contém cada arquivo de `blocos/dados/`
(8/8), então R2.2 depende só do teste; `gm-triage-jev-teste.mjs:686-689` lê da `gm-triage/SKILL.md` só
trechos que esta task não muda; `scripts/gm-spec-sensivel-teste.mjs:694-705` exige a lista literal de
categorias na linha `[query/checagem…` de `gm-spec/SKILL.md:176`, que esta task troca.

**Repo público:** nenhum termo de domínio do consumidor privado em arquivo do repo, commit ou
comentário. Use só os marcadores da seção Execution da spec; o modo privado do teste lê os termos dos
arquivos de fora do repo, nunca os escreve no teste.

## Scope

- `skills/_comum/opcionais.md`: a seção `## Política do workspace`, com o texto de `### F2 — Política nas
  skills`; o cabeçalho nas seis skills e o carimbo com `node scripts/skills-comum.mjs` (nunca editar a cópia).
- As trocas das seis skills listadas em `### F2 — Política nas skills` e R2.1 (`gm-triage`, `gm-hotfix`,
  `gm-card`, `gm-implement`, `gm-release`, `gm-spec`, inclusive o passo `--categorias` de
  `gm-spec:211-213`, que usa o modo criado na task 1, e as quatro linhas "não assuma o de outro workspace").
- `scripts/politica-teste.mjs` (novo), modo público e modo privado `--pack <privado> --referencia <pasta>`,
  com os casos de `## Plano de testes` › F2. Molde de `scripts/gm-spec-sensivel-teste.mjs`;
  `BRAIN_WORKSPACES` sempre temporário.
- `scripts/gm-spec-sensivel-teste.mjs`: só as asserções sobre `gm-spec/SKILL.md` (a linha
  `[query/checagem…` e a Fase 4), que passam a exigir o marcador ⟨categorias sensíveis⟩ em vez da lista literal.
- `CLAUDE.md`: só a linha de portão da F2 no item 3 de `## A esteira` (texto em `### F2 — Política nas skills`).

**Fora desta task:** `docs/esteira-gm.md`, `templates/CLAUDE.example.md` e as asserções do teste sobre
eles (task 3); `skills/gm-triage/jev-triagem.mjs`, que fica como está; `sensivel.mjs` (task 1).

## Verification

- Command(s) that must pass (código 0):
  - `node scripts/politica-teste.mjs`
  - `node scripts/politica-teste.mjs --pack <WS>/claude/packs/<ID> --referencia <WS>/claude/brain-referencia/2026-12-02`
  - `node scripts/skills-comum.mjs --check` e `node scripts/skills-comum-teste.mjs`
  - `node scripts/gm-triage-jev-teste.mjs`
  - `node scripts/gm-spec-sensivel-teste.mjs`
  - `node scripts/config-efetiva-teste.mjs`
- Acceptance criteria covered: R2.1, R2.2.

## Completion Checklist

- [ ] Everything in scope implemented per the spec
- [ ] Verification command(s) green
- [ ] Code compiles; no unused imports/variables

## Workflow

1. Implement; run the checklist.
2. Present the summary: the verification result first, then a risk-ranked reading order — what deserves a careful look and why, not a changelog.
3. Flip the first line of this file to `✅ Status: Complete` — **before** the commit, so the `✅` goes in it.
4. Commit from inside `claude-brain/`, message ending with the trailer `Card: #102` — and put that commit to the human as a choice (*ação irreversível*), never as consent to be typed.
