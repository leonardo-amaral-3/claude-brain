❌ Status: Not Started
Onda: 2
Depende de: 1
Toca: `brain-mcp/src/grafo.ts`, `brain-mcp/src/tools.ts`, `brain-mcp/src/descricoes.ts`, `scripts/qa-teste/tool.mjs`

# Task 4: A tool `criterio` no MCP e a entidade no grafo

## Context

You are implementing part of a larger feature. Read this first:
- **Spec**: [`planning/113-esteira-agentica/spec.md`](../../spec.md) — ALL requirements, technical decisions, patterns and standards. Follow it strictly; do not deviate. If reality contradicts the spec, STOP and follow the deviation protocol (do not improvise silently).
- **Emendas da fase**: [`planning/113-esteira-agentica/emendas/f3.md`](../../emendas/f3.md) — F3-2 (a entidade é derivada da tabela).
- **Card**: #118 (fase F3 do épico #113). O contrato da fase é o comentário `gm:spec-ref` do #118.

Seções que governam esta task: `### Critério (versao: 1)` em `## Contratos`, R4, e `### F3 — Critério de aceite e QA` (primeiro item). O portão do `brain-mcp/src/` está no `CLAUDE.md` do repo, `## A esteira`, item 2.

Premissas em que ela se apoia: P1 — o grafo reconstrói tudo, e as decisões são derivadas da tabela `decisoes` numa passada própria (`grafo.ts`, passada 4), que é o modelo a seguir; P4 — o `scripts/smoke.mjs` confere a presença das 8 tools com `includes`, então uma tool nova não o quebra; P5 — no snapshot de referência não há critério, então a passada nova não cria entidade e o eval não tem por que mexer.

The code lives in the `claude-brain/` repository (this worktree); run every git command from its root. Work happens on the branch `feat/118-criterio-e-qa` (already checked out).

This is task 4 of 7. As tasks de `Depende de:` já estão no código; outras desta onda correm ao mesmo tempo em outras worktrees e não estão aqui.

## Scope

- `grafo.ts`: o tipo de entidade `criterio` e a passada que a deriva da tabela da task 1, ligada ao card.
- `tools.ts` (e `descricoes.ts`, se a descrição nova precisar de exemplo do domínio): a tool `criterio` com `registrar`, `transicionar` e `listar`, chamando o `criterio.ts` e publicando o comentário pelo opt-in. **Nenhuma descrição de tool existente muda** — nem um byte.
- `scripts/qa-teste/tool.mjs`: sobe o servidor contra um banco temporário (com um `gh` falso no `PATH`) e exercita a tool pelo protocolo MCP, incluindo uma transição recusada e a entidade aparecendo na `vizinhanca` do card; confere que as descrições das 8 tools existentes são as mesmas da `origin/dev`.

**Fora do escopo**: a máquina de estados em si (task 1); `scripts/smoke.mjs`, `db.ts` e `memoria.ts` (fora da partição da F3).

## Verification

- `cd brain-mcp && npm run build` sai `0`
- `node scripts/qa-teste/tool.mjs` sai `0`
- `npm run smoke` e `npm run eval -- --base origin/dev`, ambos com `BRAIN_DB` numa cópia temporária do snapshot de referência do índice vivo (`-wal`/`-shm` limpos) e `BRAIN_CONFIG` numa cópia temporária da config de referência com o `pack` acrescentado — o argumento do despacho da fase tem os caminhos. Delta `+0.000` e "Nenhum caso mudou de posição"; código `1` ou `2` é vermelho
- Acceptance criteria covered: R4 (entidade no cérebro, ligada ao card; comentário público só com o opt-in)

## Completion Checklist

- [ ] Everything in scope implemented per the spec
- [ ] Verification command(s) green
- [ ] Code compiles; no unused imports/variables

## Workflow

1. Implement; run the checklist.
2. Present the summary: the verification result first, then a risk-ranked reading order — what deserves a careful look and why, not a changelog.
3. Flip the first line of this file to `✅ Status: Complete` — **before** the commit, so the `✅` goes in it.
4. Commit from the repo root, message ending with the trailer `Card: #118` — and put that commit to the human as a choice (*ação irreversível*), never as consent to be typed.
