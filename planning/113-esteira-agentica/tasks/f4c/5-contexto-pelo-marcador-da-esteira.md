❌ Status: Not Started
Onda: 1
Depende de: —
Toca: `hooks/brain-contexto.js`, `scripts/brain-contexto-teste.mjs`

# Task 5: `brain-contexto.js` injeta contexto pelo marcador `[esteira passo=…]`

## Context

You are implementing part of a larger feature. Read this first:
- **Spec**: [`planning/113-esteira-agentica/spec.md`](../../spec.md) — ALL requirements, technical decisions, patterns and standards. Follow it strictly; do not deviate. If reality contradicts the spec, STOP and follow the deviation protocol (do not improvise silently).
- **Emendas da fase**: [`planning/113-esteira-agentica/emendas/f4c.md`](../../emendas/f4c.md) — F4c-4 (o teste novo).
- **Card**: #121 (fase F4c do épico #113). O contrato da fase é o comentário `gm:spec-ref` do #121; os achados do G4 da F4b promovidos a esta fase estão nos comentários `[despacho]` do mesmo card.

Seções que governam esta task: `### F4c` ("o `hooks/brain-contexto.js` passa a injetar contexto também pelo marcador `[esteira passo=…]`"), `### Protocolo de despacho` (a primeira linha `[esteira passo=<id> card=<repo>#<n> fase=<k>]`) e o achado 4 do comentário `[despacho]` do #121.

Premissas medidas na quebra (resumo do plano, no comentário `[despacho]` do #121): P10 (o hook só resolve entidade pelo argumento de slash command, `hooks/brain-contexto.js:536`; não há teste unitário dele no repo; `hooks/falas.js:26` já reconhece o prefixo `[esteira passo=`).

The code lives in the `claude-brain` repository (this worktree); run every git command from its root. Work happens on the branch `feat/121-regras-e-ensaio` (already checked out). O repo é **público**: nada de nome, caminho, card ou conteúdo de consumidor privado em arquivo, commit ou comentário. Nenhum teste chama `claude`, `codex`, `gh` ou a rede de verdade, nem escreve em `~/.claude/` ou na instalação viva: use os falsos do repo e um `CLAUDE_CONFIG_DIR` temporário.

This is task 5 of 7. As tasks de `Depende de:` já estão no código; outras desta onda correm ao mesmo tempo em outras worktrees e não estão aqui.

## Scope

Um prompt cuja primeira linha é o marcador do protocolo de despacho passa a resolver `card:<repo>#<n>` (e o que mais o marcador der) no grafo, pelo mesmo caminho de entidade que o argumento de `/gm-*` usa hoje, e injeta a vizinhança dele. O texto do passo que vem depois do marcador não vira busca aberta (é roteiro, não pergunta). O que o hook faz com slash command e com prompt comum não muda. As garantias do hook ficam (nunca bloqueia o prompt, qualquer falha sai `0` em silêncio).

`scripts/brain-contexto-teste.mjs`: roda o hook com o marcador, com slash command e com prompt comum, contra um índice de teste (snapshot do índice vivo por `VACUUM INTO` numa pasta temporária, aberto só em leitura, ou um banco mínimo montado pelo teste) e prova que o marcador injeta o card certo e que os outros dois casos saem iguais ao `origin/dev`. Nada de conteúdo do índice vai para a saída do teste além de contagens e chaves do próprio `claude-brain`.

**Fora do escopo**: `brain-mcp/src/` (não muda; se mudar, valem o `npm run smoke` e o `npm run eval` do `CLAUDE.md`), o `falas.js`.

## Verification

- Sai `0`: `node scripts/brain-contexto-teste.mjs`.
- `node brain-mcp/scripts/injecao.mjs --dias 3 --base origin/dev` (contagens só) não mostra queda na taxa de injeção dos slash commands; cole só as linhas de contagem no resumo.
- Acceptance criteria covered: `### F4c` (contexto pelo marcador), achado 4 do #121.

## Completion Checklist

- [ ] Everything in scope implemented per the spec
- [ ] Verification command(s) green
- [ ] Only the files in `Toca:` changed; code compiles; no unused imports/variables

## Workflow

1. Implement; run the checklist.
2. Present the summary: the verification result first, then a risk-ranked reading order — what deserves a careful look and why, not a changelog.
3. Flip the first line of this file to `✅ Status: Complete` — **before** the commit, so the `✅` goes in it.
4. Commit from the worktree root, message ending with the trailer `Card: #121` — and put that commit to the human as a choice (*ação irreversível*), never as consent to be typed.
