❌ Status: Not Started
Onda: 3
Depende de: 1, 2, 3
Toca: `brain-mcp/scripts/golden-exemplo.json`, `brain-mcp/scripts/eval-exemplo.mjs`, `brain-mcp/package.json`, `brain-mcp/README.md`

# Task 4: Golden público, `npm run eval:exemplo` e o README

## Context

You are implementing part of a larger feature. Read this first:
- **Spec**: [`planning/100-brain-for-work/spec.md`](../../spec.md) — ALL requirements, technical decisions, patterns and standards. Follow it strictly; do not deviate. If reality contradicts the spec, STOP and follow the deviation protocol (do not improvise silently).
- This is phase **F4** of the epic (card **#104**). Only the F4 parts of the spec are yours; the phase contract is the `<!-- gm:spec-ref -->` comment on card #104.

The code lives in the `claude-brain/` repository (this worktree) — **its own git repository**; run every git command from inside it. Work happens on the feature branch named in the spec's `## Execution` (`feat/104-golden-sintetico`, already checked out by `/gm-implement`).

This is task 4 of 4. As tasks de `Depende de:` já estão no código; outras desta onda correm ao mesmo tempo em outras worktrees e não estão aqui.

Premissas em que esta task se apoia (medidas no planejamento da F4, 02/12/2026):
- O formato de caso do `golden.json` é `{q, filtros: {source, repo, feature, doc_type}, esperado, tipo, estilo, origem}` (82 casos, negativos com `esperado` vazio); o eval compara `esperado` por sufixo normalizado do caminho (`eval.mjs:80`).
- `BRAIN_GOLDEN`, `BRAIN_DB` e `BRAIN_CONFIG` já são lidos pelo `eval.mjs` (`:677-679`); `${EXEMPLO}` do ambiente expande nas raízes do config (`config.ts:72`).
- A decisão-demo é arquivo numa raiz `decisao`: doc buscável, não entidade do grafo (`grafo.ts:233-261`; a tabela `decisoes` só é preenchida pelo `lembrar`). A conferência da demo é por `search_context`, como a spec manda, e não por `vizinhanca`.
- A worktree não traz `dist/`: rode `npx tsc -p tsconfig.json` em `brain-mcp/` (o `dist/` é ignorado pelo git). `brain-mcp/node_modules` é um link para o checkout principal: nunca rode `npm install`/`npm ci`.

## Scope

- `brain-mcp/scripts/golden-exemplo.json`, por R4.2 e `### F4` › `golden-exemplo.json` (≥ 20 casos, ≥ 2 negativos, `origem: "sintetico"`, um caso `"demo": true` com a pergunta-demo).
- `brain-mcp/scripts/eval-exemplo.mjs`, por `### F4` › `eval-exemplo.mjs` (índice novo em pasta temporária, eval com os argumentos repassados, conferência da demo no rank 1, códigos, limpeza também em erro).
- `brain-mcp/package.json`: só o script `"eval:exemplo"` (o `"artefato"` já veio da task 3).
- `brain-mcp/README.md`, `## Qualidade da busca`: os dois modos novos (`--base-artefato` e o `eval:exemplo`), o papel de cada golden, e o `nDCG@5` obtido pelo `eval:exemplo` como referência (`## Plano de testes` › F4).
- Fora do escopo: o exemplo em si (task 2; ajuste-o só se um caso do golden exigir, e diga qual), `eval.mjs` e `artefato.mjs` (tasks 1 e 3), tornar o golden público portão no `CLAUDE.md` (F5), qualquer arquivo de `brain-mcp/src/`.

## Verification

- Command(s) that must pass, de `brain-mcp/`:
  - `npm run eval:exemplo` → código `0`, com a pergunta-demo no rank 1; o `nDCG@5` impresso é o que vai no README.
  - Prova do código `1`: com um `golden-exemplo.json` temporário cujo caso demo espera outro arquivo (cópia fora do repo, apontada por variável ou trocada e restaurada), o `eval-exemplo.mjs` sai `1`; a pasta temporária do índice some nos dois casos.
  - `npm run eval:exemplo -- --base-artefato <WS>/claude/brain-eval/artefatos/c538920` → código `0` (os argumentos chegam ao eval).
  - Suíte da fase inteira, uma vez no fim: `npm run concorrencia` → `0`; `npm run smoke` sem `BRAIN_SMOKE_CASOS` contra uma cópia do banco vivo (`VACUUM INTO`, fonte em `readOnly`) → `0`; `BRAIN_DB=<INSTALACAO>/data/brain.db BRAIN_CONFIG=<INSTALACAO>/brain.config.json npm run eval -- --base origin/dev` → `0`.
- Acceptance criteria covered: R4.1 + R4.2 (`npm run eval:exemplo` sai 0, com a pergunta-demo no rank 1).

## Completion Checklist

- [ ] Everything in scope implemented per the spec
- [ ] Verification command(s) green
- [ ] Code compiles; no unused imports/variables
- [ ] Nenhum termo do consumidor privado no golden público nem no README (só a loja fictícia e os marcadores)

## Workflow

1. Implement; run the checklist.
2. Present the summary: the verification result first, then a risk-ranked reading order — what deserves a careful look and why, not a changelog.
3. Flip the first line of this file to `✅ Status: Complete` — **before** the commit, so the `✅` goes in it.
4. Commit from inside `claude-brain/`, message ending with the trailer `Card: #104` — and put that commit to the human as a choice (*ação irreversível*), never as consent to be typed.
