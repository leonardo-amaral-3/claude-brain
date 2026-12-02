✅ Status: Complete
Onda: 3
Depende de: 1, 2, 3, 4, 5, 6, 7
Toca: `skills/gm-prd/`, `skills/gm-tech-spec/`, `skills/gm-explore/`, `skills/gm-spec/`, `skills/gm-plan-tasks/`, `skills/gm-implement/`, `skills/gm-ship/`, `skills/gm-correcao/`, `skills/gm-hotfix/`, `scripts/esteira-lib-teste.mjs`, `scripts/gm-spec-sensivel-teste.mjs`, `scripts/politica-teste.mjs`, `skills/_esteira/lib/merge-dev.mjs`, `skills/_esteira/lib/sensivel.mjs`, `skills/_comum/opcionais.md`, `skills/diario/SKILL.md`, `CLAUDE.md`, `docs/esteira-gm.md`, `skills/esteira/passos/entregar.md`, `skills/esteira/passos/implementar.md` (só o recarimbo, Emenda F4b-4)

# Task 8: Apagar as nove skills e tudo que apontava para elas

## Context

You are implementing part of a larger feature. Read this first:
- **Spec**: [`planning/113-esteira-agentica/spec.md`](../../spec.md) — ALL requirements, technical decisions, patterns and standards. Follow it strictly; do not deviate. If reality contradicts the spec, STOP and follow the deviation protocol (do not improvise silently).
- **Emendas da fase**: [`planning/113-esteira-agentica/emendas/f4b.md`](../../emendas/f4b.md) — F4b-2 é a lista do que esta task toca fora da partição, e por quê.
- **Card**: #120 (fase F4b do épico #113). O contrato da fase é o comentário `gm:spec-ref` do #120.

Seções que governam esta task: `### F4b` ("Saem como skill…", "Ficam como entrada…"), `## Partição de arquivos` › F4b e `## Rollback`. O `CLAUDE.md` do repo, `## A esteira` itens 2 e 3, diz qual suíte cada arquivo tocado aciona.

Premissas medidas na quebra (a busca por caminho das skills que saem, fora de `planning/` e das próprias pastas): `CLAUDE.md:84` (shim `gm-spec/sensivel.mjs`), `:96` (as seis skills da política) e `:107` (`gm-hotfix` com `disable-model-invocation`); `docs/esteira-gm.md:98`; `scripts/gm-spec-sensivel-teste.mjs:933` (lê a Fase 4 do `gm-spec`); `scripts/politica-teste.mjs:26`, `:85-94`; `scripts/esteira-lib-teste.mjs` (shims de `gm-ship` e `gm-spec`); `skills/_esteira/lib/merge-dev.mjs:284` e `sensivel.mjs:620` (comentário); `skills/_comum/opcionais.md:36`; `skills/diario/SKILL.md:19`. `scripts/prova-modelo.mjs` tem uma lista de preferência que tolera skill ausente, e `templates/`, `README.md`, o resto de `docs/` e `hooks/brain-contexto.js` são da F4c. `skills/gm-frente/**` e o shim `gm-frente/ondas.mjs` são da F4a/F4c: não tocar.

The code lives in the `claude-brain` repository (this worktree); run every git command from its root. Work happens on the branch `feat/120-skill-esteira` (already checked out).

This is task 8 of 8. As tasks de `Depende de:` já estão no código; outras desta onda correm ao mesmo tempo em outras worktrees e não estão aqui.

## Scope

- `git rm -r` das nove pastas: `gm-prd`, `gm-tech-spec`, `gm-explore`, `gm-spec`, `gm-plan-tasks`, `gm-implement`, `gm-ship`, `gm-correcao`, `gm-hotfix` (os shims `gm-ship/merge-dev.mjs` e `gm-spec/sensivel.mjs` saem com elas).
- Os testes passam a olhar o que ficou: `esteira-lib-teste.mjs` só com o shim de `gm-frente/ondas.mjs`; `gm-spec-sensivel-teste.mjs` lê `skills/esteira/passos/especificar.md`; `politica-teste.mjs` troca as seis skills por `gm-triage`, `gm-card`, `gm-release`, `esteira/passos/especificar.md` e `esteira/passos/implementar.md`, e as asserções de `gm-hotfix`/`gm-spec`/`gm-implement` vão para o modo S1 do `gm-release` e para os passos (as mesmas frases, que as tasks 1, 3 e 5 levaram).
- Os caminhos e nomes no resto da lista de `Toca:`: comentários das libs, `opcionais.md`, o exemplo do `diario`, as linhas `:84`, `:96` e `:107` do `CLAUDE.md` (só a suíte e a lista de skills; a reescrita das regras é da F4c) e o caminho de `docs/esteira-gm.md:98` para `skills/_esteira/lib/sensivel.mjs`.

**Fora do escopo**: `skills/gm-frente/**`, `skills/_esteira/lib/ondas.mjs`, `scripts/gm-frente-teste.mjs`, `scripts/claude-falso.mjs`, `scripts/classificar-parada*.mjs` (F4a); a reescrita de `docs/**`, `templates/`, `README.md`, `hooks/brain-contexto.js`, `install.*`, `sync.*` e `_comum/convencoes.md` (F4c).

## Verification

- Saem `0`: `node scripts/skills-comum.mjs --check`, `node scripts/skills-comum-teste.mjs`, `node scripts/politica-teste.mjs`, `node scripts/gm-spec-sensivel-teste.mjs`, `node scripts/esteira-lib-teste.mjs`, `node scripts/gm-ship-merge-teste.mjs`, `node scripts/gm-frente-teste.mjs`, `node scripts/gm-release-trem-teste.mjs`, `node scripts/gm-triage-jev-teste.mjs` e `node scripts/classificar-parada-teste.mjs`.
- `ls skills` mostra só `_comum`, `_esteira`, `_papeis`, `defuddle`, `diario`, `esteira`, `gm-card`, `gm-frente`, `gm-release`, `gm-triage` e `mapear`.
- `grep -rnE "skills/gm-(prd|tech-spec|explore|spec|plan-tasks|implement|ship|correcao|hotfix)/|\.\./gm-(prd|tech-spec|explore|spec|plan-tasks|implement|ship|correcao|hotfix)/" --exclude-dir=node_modules --exclude-dir=.git --exclude-dir=planning .` só mostra arquivos da F4a ou da F4c, listados no resumo.
- Acceptance criteria covered: `### F4b` (saem 9, ficam 4 entradas), Emenda F4b-2.

## Completion Checklist

- [ ] Everything in scope implemented per the spec
- [ ] Verification command(s) green
- [ ] Nenhum arquivo da F4a tocado

## Workflow

1. Implement; run the checklist.
2. Present the summary: the verification result first, then a risk-ranked reading order — what deserves a careful look and why, not a changelog.
3. Flip the first line of this file to `✅ Status: Complete` — **before** the commit, so the `✅` goes in it.
4. Commit from the worktree root, message ending with the trailer `Card: #120` — and put that commit to the human as a choice (*ação irreversível*), never as consent to be typed.
