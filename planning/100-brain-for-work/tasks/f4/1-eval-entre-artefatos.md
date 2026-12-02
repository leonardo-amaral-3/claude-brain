❌ Status: Not Started
Onda: 1
Depende de: —
Toca: `brain-mcp/scripts/eval.mjs`, `brain-mcp/scripts/concorrencia.mjs`

# Task 1: `eval.mjs` compara dois artefatos (`--base-artefato`)

## Context

You are implementing part of a larger feature. Read this first:
- **Spec**: [`planning/100-brain-for-work/spec.md`](../../spec.md) — ALL requirements, technical decisions, patterns and standards. Follow it strictly; do not deviate. If reality contradicts the spec, STOP and follow the deviation protocol (do not improvise silently).
- This is phase **F4** of the epic (card **#104**). Only the F4 parts of the spec are yours; the phase contract is the `<!-- gm:spec-ref -->` comment on card #104.

The code lives in the `claude-brain/` repository (this worktree) — **its own git repository**; run every git command from inside it. Work happens on the feature branch named in the spec's `## Execution` (`feat/104-golden-sintetico`, already checked out by `/gm-implement`).

This is task 1 of 4. As tasks de `Depende de:` já estão no código; outras desta onda correm ao mesmo tempo em outras worktrees e não estão aqui.

Premissas em que esta task se apoia (medidas no planejamento da F4, 02/12/2026, contra `c538920`):
- `lerArgumentos` (`eval.mjs:603-625`) já trata flag desconhecida como erro (código 2); `subirServidor` (`eval.mjs:469-470`) sobe com `cwd: root`; as guardas de branch e frescor só rodam com `--base` (`eval.mjs:694-703`); o snapshot é tirado com a fonte em `readOnly` (`tirarSnapshot`, `eval.mjs:251-267`).
- `npm run concorrencia` sai `0` com 54 casos no ponto de partida; os casos do eval começam em `concorrencia.mjs:1938` e o `rodarEval` (`:2083`) roda o eval como processo.
- A worktree não traz `dist/`: rode `npx tsc -p tsconfig.json` em `brain-mcp/` antes de medir (o `dist/` é ignorado pelo git). `brain-mcp/node_modules` é um link para o checkout principal: nunca rode `npm install`/`npm ci`.

## Scope

- `brain-mcp/scripts/eval.mjs`: os argumentos `--base-artefato`, `--head-artefato`, `--config-base`, `--config-head`, exatamente como em `### F4 — Golden sintético e eval entre artefatos` › `eval.mjs` (exclusões, validação do artefato, `cwd` e `BRAIN_CONFIG` por lado, códigos `0/1/2`, guardas só no modo `--base`). O modo `--base` e o modo relatório continuam iguais.
- `brain-mcp/scripts/concorrencia.mjs`: os três casos novos de `## Plano de testes` › F4 (pasta sem `dist/index.js` → 2; `--base-artefato` junto com `--base` → 2; argumento desconhecido → 2). Nenhum caso existente é apagado; mexa num existente só se ele quebrar pelos argumentos novos.
- Fora do escopo: `artefato.mjs` (task 3), o exemplo e o golden público (tasks 2 e 4), README (task 4), qualquer arquivo de `brain-mcp/src/`.

## Verification

- Command(s) that must pass, de `brain-mcp/`:
  - `npm run concorrencia` → código `0`, com os casos novos listados.
  - `BRAIN_DB=<banco vivo> BRAIN_CONFIG=<config vivo> npm run eval -- --base origin/dev` → código `0` (o modo antigo não quebrou). O banco vivo é `<INSTALACAO>/data/brain.db` e o config vivo é `<INSTALACAO>/brain.config.json`: o eval só os lê (snapshot com `readOnly`). Nada escreve em `<INSTALACAO>/` nem em `~/.claude/`.
  - Prova manual do modo novo sem artefato real (o real é da task 3): `node scripts/eval.mjs --base-artefato <pasta temporária com package.json e dist/ copiados do dist/ desta worktree>` com o mesmo `BRAIN_DB`/`BRAIN_CONFIG` → código `0` e delta `+0.000`.
- Acceptance criteria covered: R4.3 (parte do código); a parte de `npm run concorrencia` de R4.3 + R4.4.

## Completion Checklist

- [ ] Everything in scope implemented per the spec
- [ ] Verification command(s) green
- [ ] Code compiles; no unused imports/variables
- [ ] Nenhum nome, caminho ou termo do consumidor privado em arquivo, commit ou saída colada no GitHub (só os marcadores da spec)

## Workflow

1. Implement; run the checklist.
2. Present the summary: the verification result first, then a risk-ranked reading order — what deserves a careful look and why, not a changelog.
3. Flip the first line of this file to `✅ Status: Complete` — **before** the commit, so the `✅` goes in it.
4. Commit from inside `claude-brain/`, message ending with the trailer `Card: #104` — and put that commit to the human as a choice (*ação irreversível*), never as consent to be typed.
