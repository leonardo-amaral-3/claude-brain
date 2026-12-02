❌ Status: Not Started
Onda: 1
Depende de: —
Toca: `examples/loja-exemplo/`, `brain-mcp/scripts/smoke.mjs`

# Task 2: Workspace fictício `loja-exemplo` e smoke parametrizável

## Context

You are implementing part of a larger feature. Read this first:
- **Spec**: [`planning/100-brain-for-work/spec.md`](../../spec.md) — ALL requirements, technical decisions, patterns and standards. Follow it strictly; do not deviate. If reality contradicts the spec, STOP and follow the deviation protocol (do not improvise silently).
- This is phase **F4** of the epic (card **#104**). Only the F4 parts of the spec are yours; the phase contract is the `<!-- gm:spec-ref -->` comment on card #104.

The code lives in the `claude-brain/` repository (this worktree) — **its own git repository**; run every git command from inside it. Work happens on the feature branch named in the spec's `## Execution` (`feat/104-golden-sintetico`, already checked out by `/gm-implement`).

This is task 2 of 4. As tasks de `Depende de:` já estão no código; outras desta onda correm ao mesmo tempo em outras worktrees e não estão aqui.

Premissas em que esta task se apoia (medidas no planejamento da F4, 02/12/2026, contra `c538920`, com um exemplo de brinquedo indexado em pasta temporária):
- `${EXEMPLO}` vindo do ambiente expande nas raízes (`config.ts:72`, `vars[nome] ?? process.env[nome]`).
- O config precisa trazer `codeExtensions`, `excludeDirs`, `excludeFiles` e `maxCodeFileBytes`: sem eles o `dist/cli.js --full` cai com `TypeError` em `indexer.js` (medido).
- Uma raiz `source: "github"` apontada para `${EXEMPLO}/github/docs` dá `repo` = primeira pasta (`metadata.ts:33-36`), e um arquivo com frontmatter `tipo`/`numero` vira entidade `card:loja-api#<n>` no grafo (medido).
- **Arquivo numa raiz `decisao` é doc buscável, mas não é entidade do grafo**: a passada de arestas (`grafo.ts:233-261`) só parte de github, diário e docs com feature, e a entidade `decisao` só nasce da tabela `decisoes`, que só o `lembrar` preenche (`memoria.ts:207`). Por isso, aqui, "decisão ligada a um card, um PR e um arquivo" (R4.1) quer dizer: a decisão **cita** o card (`#n`), o PR (`#n`) e o arquivo (entre crases, com extensão de código), e o card e o PR do espelho citam um ao outro e o arquivo, para que `vizinhanca` do card mostre o PR e o arquivo (`cardsCitados` e `arquivosCitados`, `grafo.ts:42-57`, `:293-307`).
- As consultas fixas do smoke estão em `smoke.mjs:74`, `:131` (mínimo de features), `:135`, `:142`, `:146` e `:153`; o smoke herda `BRAIN_DB`/`BRAIN_CONFIG` do ambiente.
- A worktree não traz `dist/`: rode `npx tsc -p tsconfig.json` em `brain-mcp/` (o `dist/` é ignorado pelo git). `brain-mcp/node_modules` é um link para o checkout principal: nunca rode `npm install`/`npm ci`.

## Scope

- `examples/loja-exemplo/**` inteiro, por R4.1 e `### F4 — Golden sintético e eval entre artefatos` › `examples/loja-exemplo/`: `brain.config.json` (raízes em `${EXEMPLO}`, `github.repos: []`, `git.repos: []`, sem `pack`), `planning/` (2 features com spec e tasks), `decisoes/` (6), `github/docs/loja-api/{cards,prs}/` (6 cards, 4 PRs, no formato do espelho), `src/` (≥ 8 arquivos TS), `mapas/loja-api.md`, `README.md` dizendo que tudo é fictício, e `smoke-casos.json` com `minFeatures: 2`. A decisão-demo responde "por que o cancelamento de um pedido exige revisão?". Vocabulário só da loja fictícia (`## Coding Standards`).
- `brain-mcp/scripts/smoke.mjs`: `BRAIN_SMOKE_CASOS` por `### F4` › `smoke.mjs` (chave ausente = literal de hoje; sem a variável, tudo como hoje).
- Fora do escopo: `golden-exemplo.json` e `eval-exemplo.mjs` (task 4), o `pack` do exemplo e tirar as consultas de domínio do smoke (F5), qualquer arquivo de `brain-mcp/src/`.

## Verification

- Command(s) that must pass, de `brain-mcp/`:
  - Índice do exemplo em pasta temporária: `EXEMPLO=<abs de examples/loja-exemplo> BRAIN_CONFIG=../examples/loja-exemplo/brain.config.json BRAIN_DB=<tmp>/brain.db node dist/cli.js --full --embed --grafo` → código `0`, com os seis grupos de R4.1 contados na tabela de saída.
  - Smoke do exemplo: o mesmo `EXEMPLO`/`BRAIN_CONFIG`/`BRAIN_DB` mais `BRAIN_SMOKE_CASOS=../examples/loja-exemplo/smoke-casos.json npm run smoke` → código `0`.
  - Smoke sem a variável, igual a hoje: `BRAIN_DB=<cópia do banco vivo por VACUUM INTO, com a fonte aberta em readOnly> BRAIN_CONFIG=<INSTALACAO>/brain.config.json npm run smoke` → código `0`, com as mesmas consultas literais de antes. Nunca aponte o smoke para o banco vivo: o servidor do smoke escreve.
  - `vizinhanca` do card da demo, no índice do exemplo, mostra o PR e o arquivo.
- Acceptance criteria covered: R4.1, R4.5.

## Completion Checklist

- [ ] Everything in scope implemented per the spec
- [ ] Verification command(s) green
- [ ] Code compiles; no unused imports/variables
- [ ] Nenhum termo do consumidor privado em arquivo novo (só a loja fictícia); a pasta temporária apagada

## Workflow

1. Implement; run the checklist.
2. Present the summary: the verification result first, then a risk-ranked reading order — what deserves a careful look and why, not a changelog.
3. Flip the first line of this file to `✅ Status: Complete` — **before** the commit, so the `✅` goes in it.
4. Commit from inside `claude-brain/`, message ending with the trailer `Card: #104` — and put that commit to the human as a choice (*ação irreversível*), never as consent to be typed.
