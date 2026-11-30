❌ Status: Not Started
Onda: 2
Depende de: 1
Toca: `peso/github.mjs`, `scripts/peso-gh-falso.mjs`, `scripts/peso-teste.mjs`

# Task 2: `gh` falso e a camada `github.mjs`

## Context

You are implementing part of a larger feature. Read this first:
- **Spec**: [`planning/96-peso-por-card/spec.md`](../spec.md) — ALL requirements, technical decisions, patterns and standards. Follow it strictly; do not deviate. If reality contradicts the spec, STOP and follow the deviation protocol (do not improvise silently).

The code lives in the `claude-brain/` repository (this worktree, `/home/leo/pessoal/claude-brain-96-peso-por-card`) — **its own git repository**; run every git command from inside it. Work happens on the feature branch named in the spec's `## Execution` (already checked out by `/gm-implement`).

This is task 2 of 6. As tasks de `Depende de:` já estão no código; outras desta onda correm ao mesmo tempo em outras worktrees e não estão aqui.

Premissas da spec em que esta task se apoia (`## Premissas medidas`): `userContentEdits` e `lastEditedAt`;
os campos da PR mergeada; o compare REST; `Commit.blame`; a busca `user:`/`org:` com `merged:` em data e hora UTC;
`repositoryOwner.__typename`; as mutations `createProjectV2Field`/`updateProjectV2ItemFieldValue` com `number`.

**Repo público:** só fixtures inventadas (ver `## Plano de testes`).

## Scope

- `peso/github.mjs`: toda chamada ao `gh` da spec — `graphql(nome, query, variaveis)`, `rest(caminho)` e as
  operações nomeadas `PesoDono` … `PesoGravar` (`### Busca das PRs`, `### Project e campos`, as queries de
  `### Previsto`, `PesoReferencias`, o compare e o `PesoBlame` de `### Desconto de bug`), as janelas que se
  partem acima de 1000, a paginação, a defesa de `mergedAt` e a deduplicação, e `### Repetição em erro
  transitório`. A mensagem de falha do `gh` segue `### CLI` (sem stderr do `gh` por padrão; o modo detalhe é
  um parâmetro que o CLI passa depois). Nenhuma regra de peso aqui.
- `scripts/peso-gh-falso.mjs`: o `gh` falso descrito em `## Plano de testes` (superfície exata do `github.mjs`,
  `mundo.json`, `contagemForcada`, `falhas`, mutations que alteram o mundo, `gh-chamadas.log`, código 3 fora da
  superfície).
- `scripts/peso-teste.mjs`: acrescentar o shim `gh` no `PATH` com `PESO_FALSO_DIR` e os cenários que dá para
  provar chamando `github.mjs` direto: linha "busca" (janela partida, 1 dia > 1000, `PesoArquivos`, segunda
  página, bordas de `desde`/`ate`, autor nulo) e a repetição de "gh" (`rate limit` 1 vez com
  `PESO_ESPERA_MS=0`).
- NÃO entra aqui: `peso.mjs`, filtros de `prs` (task 4), cenários que precisam do CLI.

## Verification

- Command(s) that must pass: `node scripts/peso-teste.mjs`
- Acceptance criteria covered: linhas "busca" e repetição de "gh" do `## Plano de testes`; base de R1 e R9.

## Completion Checklist

- [ ] Everything in scope implemented per the spec
- [ ] Verification command(s) green
- [ ] Code compiles; no unused imports/variables

## Workflow

1. Implement; run the checklist.
2. Present the summary: the verification result first, then a risk-ranked reading order — what deserves a careful look and why, not a changelog.
3. Flip the first line of this file to `✅ Status: Complete` — **before** the commit, so the `✅` goes in it.
4. Commit from inside the repo, message ending with the trailer `Card: #96` — and put that commit to the human as a choice (*ação irreversível*), never as consent to be typed.
