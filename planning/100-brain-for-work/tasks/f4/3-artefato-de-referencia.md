❌ Status: Not Started
Onda: 2
Depende de: 1
Toca: `brain-mcp/scripts/artefato.mjs`, `brain-mcp/package.json`

# Task 3: `artefato.mjs` e o artefato guardado de `c538920`

## Context

You are implementing part of a larger feature. Read this first:
- **Spec**: [`planning/100-brain-for-work/spec.md`](../../spec.md) — ALL requirements, technical decisions, patterns and standards. Follow it strictly; do not deviate. If reality contradicts the spec, STOP and follow the deviation protocol (do not improvise silently).
- This is phase **F4** of the epic (card **#104**). Only the F4 parts of the spec are yours; the phase contract is the `<!-- gm:spec-ref -->` comment on card #104.

The code lives in the `claude-brain/` repository (this worktree) — **its own git repository**; run every git command from inside it. Work happens on the feature branch named in the spec's `## Execution` (`feat/104-golden-sintetico`, already checked out by `/gm-implement`).

This is task 3 of 4. As tasks de `Depende de:` já estão no código; outras desta onda correm ao mesmo tempo em outras worktrees e não estão aqui.

Premissas em que esta task se apoia (medidas no planejamento da F4, 02/12/2026):
- `c538920` existe e é o `origin/dev` de partida; nele, `git ls-tree -d --name-only c538920 packages/brain-mcp brain-mcp` devolve só `brain-mcp`.
- O cuidado de Windows a repetir é o de `compilarBase` (`eval.mjs:447-449`): `tar -x -f -` com `cwd` no destino e o arquivo pelo stdin. GNU tar 1.35 e Node 26.12 nesta máquina.
- `brain-mcp/node_modules` desta worktree é um **link** para o do checkout principal; ele tem `.bin/tsc` e o cache do modelo em `@huggingface/transformers/.cache/Xenova`. Passe ao `--node-modules` o caminho real (resolvido), não o link, e nunca rode `npm install`/`npm ci`.
- `<WS>/claude/brain-eval/` ainda não existe; a referência congelada da F1 (`<WS>/claude/brain-referencia/`) também não. O eval tira o próprio snapshot do banco vivo com a fonte em `readOnly` (`eval.mjs:251-267`), então a medição desta task não depende da F1.
- A worktree não traz `dist/`: rode `npx tsc -p tsconfig.json` em `brain-mcp/` antes de medir.

## Scope

- `brain-mcp/scripts/artefato.mjs`, por R4.4 e `### F4 — Golden sintético e eval entre artefatos` › `artefato.mjs` (descoberta da pasta do pacote no ref, `git archive` + extração sem prefixo, cópia do `node_modules` com `verbatimSymlinks`, `tsc` do próprio `node_modules`, `ARTEFATO.txt`, recusa de saída não vazia com código 2).
- `brain-mcp/package.json`: só o script `"artefato"`. O `"eval:exemplo"` é da task 4.
- Fora do repo, por R4.4: montar o artefato de `c538920` em `<WS>/claude/brain-eval/artefatos/c538920/`. Nada dele entra na worktree nem em commit; nada escreve em `<INSTALACAO>/` nem em `~/.claude/`.
- Fora do escopo: `eval.mjs` (task 1, já no código), README (task 4), qualquer arquivo de `brain-mcp/src/`.

## Verification

- Command(s) that must pass, de `brain-mcp/`:
  - `node scripts/artefato.mjs --ref c538920 --repo <raiz desta worktree> --node-modules <node_modules real> --saida <WS>/claude/brain-eval/artefatos/c538920` → código `0`; a pasta tem `package.json`, `dist/index.js` e `ARTEFATO.txt` com ref, sha e data.
  - De novo com a mesma `--saida` → código `2` (recusa pasta não vazia).
  - `BRAIN_DB=<INSTALACAO>/data/brain.db BRAIN_CONFIG=<INSTALACAO>/brain.config.json node scripts/eval.mjs --base-artefato <WS>/claude/brain-eval/artefatos/c538920` (golden privado padrão; o head é o `dist/` desta worktree, que tem o mesmo `src/`) → código `0`, delta `+0.000` e "Nenhum caso mudou de posição.".
  - `npm run concorrencia` → código `0`.
- Acceptance criteria covered: R4.3 + R4.4 (`artefato.mjs` monta o artefato de `c538920`, e `eval.mjs --base-artefato` contra o snapshot sai 0 com delta +0.000).

## Completion Checklist

- [ ] Everything in scope implemented per the spec
- [ ] Verification command(s) green
- [ ] Code compiles; no unused imports/variables
- [ ] O artefato guardado fora do repo; nenhum caminho real de `<WS>` ou `<INSTALACAO>` em arquivo, commit ou comentário (só os marcadores)

## Workflow

1. Implement; run the checklist.
2. Present the summary: the verification result first, then a risk-ranked reading order — what deserves a careful look and why, not a changelog.
3. Flip the first line of this file to `✅ Status: Complete` — **before** the commit, so the `✅` goes in it.
4. Commit from inside `claude-brain/`, message ending with the trailer `Card: #104` — and put that commit to the human as a choice (*ação irreversível*), never as consent to be typed.
