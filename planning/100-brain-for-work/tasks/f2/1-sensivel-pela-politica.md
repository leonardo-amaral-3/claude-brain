❌ Status: Not Started
Onda: 1
Depende de: —
Toca: `skills/gm-spec/sensivel.mjs`, `scripts/gm-spec-sensivel-teste.mjs`, `scripts/gm-ship-merge-teste.mjs`

# Task 1: `sensivel.mjs` com as categorias da política e o registro versionado

## Context

You are implementing part of a larger feature. Read this first:
- **Spec**: [`planning/100-brain-for-work/spec.md`](../../spec.md) — ALL requirements, technical decisions, patterns and standards. Follow it strictly; do not deviate. If reality contradicts the spec, STOP and follow the deviation protocol (do not improvise silently).
- **Card**: #102 (fase F2 do épico #100). O contrato da fase é o comentário `gm:spec-ref` do #102. Emendas desta fase vão para `planning/100-brain-for-work/emendas/f2.md`; o `spec.md` não é reescrito nesta fase.

The code lives in the `claude-brain/` repository (this worktree, `/home/leo/pessoal/claude-brain-102-politica-nas-skills`). It is **its own git repository**, so run every git command from inside it. Work happens on the feature branch named in the `gm:spec-ref` (`feat/102-politica-nas-skills`), already checked out by `/gm-implement`.

This is task 1 of 3. As tasks de `Depende de:` já estão no código; outras desta onda correm ao mesmo tempo em outras worktrees e não estão aqui.

Premissas medidas em que esta task se apoia (resumo da quebra, 02/12/2026, `origin/dev` `8e85416`):
`skills/gm-spec/sensivel.mjs` é o mesmo de `c538920`, então os números de linha da spec valem
(`:29` `CATEGORIAS` com quatro ids, `:32-37` `PERGUNTAS`, `:327-333` `lerRegistro` com laço fixo nas
quatro); `hooks/config-efetiva.cjs` da F1 já está na dev, e `politica --cwd` sem pack lista `dado`,
`deploy` e `migration` com as perguntas de hoje; com um `BRAIN_WORKSPACES` temporário que aponta o pack
privado, lista 4 categorias; `--consultar` de hoje reproduz as 5 linhas de
`<WS>/claude/brain-referencia/2026-12-02/consultar.jsonl` (5/5); `merge-dev.mjs` só chama `--consultar`.

**Repo público:** nenhum termo de domínio do consumidor privado em arquivo do repo, commit ou
comentário. Use só os marcadores da seção Execution da spec. Fixtures novos usam a categoria fictícia
`precificacao`. `planning/100-brain-for-work/sensibilidade.json` nunca entra em commit.

## Scope

- `skills/gm-spec/sensivel.mjs` inteiro conforme `### F2 — sensivel.mjs`: `politicaDaSpec`, as funções
  puras com as categorias por parâmetro, categorias da rodada, do registro e de saída, `lerRegistro` sem
  lista fixa, `unir`, a rodada gravada com `politica`, `montarLinha` com `EXTENSO`, `--consultar` sem
  carregar o módulo e o modo novo `--categorias --spec <p>`. Requisitos R2.3 a R2.6.
- `scripts/gm-spec-sensivel-teste.mjs`: os casos de hoje continuam, com a lista de categorias passada
  explicitamente, e entram os casos novos de `## Plano de testes` › F2 (registro legado de 4 chaves numa
  política de 3; rodada nova grava `politica`; ordem das categorias de saída; `as três`, `as quatro` e
  `todas as 11`; sem Jev com 4 categorias; `--categorias` com e sem pack; módulo do resolvedor ausente
  → código 2). Todo caso que chama o CLI exporta `BRAIN_WORKSPACES` para um arquivo temporário.
  Acrescente um modo privado, `--referencia <pasta congelada>`, que roda só nesta máquina e confere que
  o `--consultar` reproduz cada linha de `consultar.jsonl` (R2.4); sem a flag, ele não roda.
- `scripts/gm-ship-merge-teste.mjs`: casos que provam que o `--consultar` continua o contrato do
  `merge-dev.mjs` com um registro no formato novo (com `politica`, 3 categorias).

**Fora desta task:** as asserções de `scripts/gm-spec-sensivel-teste.mjs:694-710` sobre o texto de
`gm-spec/SKILL.md`, `docs/esteira-gm.md` e `templates/CLAUDE.example.md` ficam como estão (tasks 2 e 3);
o texto de qualquer `SKILL.md` (task 2); o resolvedor `config-efetiva.cjs`, que é da F1 e só é consumido.

## Verification

- Command(s) that must pass (código 0):
  - `node scripts/gm-spec-sensivel-teste.mjs`
  - `node scripts/gm-spec-sensivel-teste.mjs --referencia <WS>/claude/brain-referencia/2026-12-02`
  - `node scripts/gm-ship-merge-teste.mjs`
  - `node scripts/config-efetiva-teste.mjs`
- Acceptance criteria covered: R2.3, R2.4, R2.5, R2.6.

## Completion Checklist

- [ ] Everything in scope implemented per the spec
- [ ] Verification command(s) green
- [ ] Code compiles; no unused imports/variables

## Workflow

1. Implement; run the checklist.
2. Present the summary: the verification result first, then a risk-ranked reading order — what deserves a careful look and why, not a changelog.
3. Flip the first line of this file to `✅ Status: Complete` — **before** the commit, so the `✅` goes in it.
4. Commit from inside `claude-brain/`, message ending with the trailer `Card: #102` — and put that commit to the human as a choice (*ação irreversível*), never as consent to be typed.
