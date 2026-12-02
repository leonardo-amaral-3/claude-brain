❌ Status: Not Started
Onda: 4
Depende de: 1, 2, 4
Toca: `brain-mcp/tsconfig.json`, `brain-mcp/src/config-efetiva.cjs`, `brain-mcp/src/config.ts`, `brain-mcp/src/search.ts`, `brain-mcp/src/descricoes.ts`, `brain-mcp/src/tools.ts`, `scripts/config-efetiva-teste.mjs`

# Task 5: MCP pela config efetiva e a prova de equivalência

## Context

You are implementing part of a larger feature. Read this first:
- **Spec**: [`planning/100-brain-for-work/spec.md`](../../spec.md) — ALL requirements, technical decisions, patterns and standards. Follow it strictly; do not deviate. If reality contradicts the spec, STOP and follow the deviation protocol (do not improvise silently).
- **Card**: #101 (fase F1 do épico #100). O contrato da fase é o comentário `gm:spec-ref` do #101.

The code lives in the `claude-brain/` repository (this worktree, `/home/leo/pessoal/claude-brain-101-resolvedor-e-pack`) — **its own git repository**; run every git command from inside it. Work happens on the feature branch named in the spec's `## Execution` (already checked out by `/gm-implement`).

This is task 5 of 5. As tasks de `Depende de:` já estão no código; outras desta onda correm ao mesmo tempo em outras worktrees e não estão aqui.

Premissas medidas em que esta task se apoia: `tsc` com `allowJs` emite o `.cjs` no `dist/` e
`createRequire` o carrega (spec, `## Premissas medidas`); as quatro descrições literais estão em
`tools.ts:111-114`, `:118`, `:503-507` e `:511`, e `registerTools` recebe `produto` como parâmetro; os
consumidores de `loadConfig` são `index.ts:18`, `cli.ts:40` e `memoria.ts:40,133`; `registrarSinonimos`
está em `search.ts:70-75`; o `compilarBase` do eval compila a base com o tsconfig do próprio ref (`eval.mjs:432-462`);
o `eval.mjs` aceita `BRAIN_DB`, `BRAIN_CONFIG` e `--base origin/dev`.

**Índice vivo e instalação só leitura:** smoke e eval rodam com `BRAIN_DB` num snapshot temporário
(`VACUUM INTO` a partir do vivo em `readOnly`, ou cópia do `brain.db` da referência congelada) e com
`BRAIN_CONFIG` numa cópia temporária do config vivo mais a chave `pack`. Nunca `npm run build` na
instalação; o build é o da worktree (`brain-mcp/node_modules` é link: não rode `npm install`/`npm ci`).

## Scope

- `### F1 — MCP` inteiro: `tsconfig.json`, a cópia byte a byte `brain-mcp/src/config-efetiva.cjs`,
  `config.ts` (delegar ao resolvedor, tipos novos, cache de boot e `recarregarConfig`), `search.ts`
  (`SINONIMOS` vazio e o comentário), `descricoes.ts` (novo) e `tools.ts` usando-o. `index.ts` não muda.
- `scripts/config-efetiva-teste.mjs`: o caso "cópias idênticas" (R1.3) e o modo privado
  `--pack <pack privado> --referencia <pasta congelada>` (R1.5a e R1.5b), de `## Plano de testes` › F1.

**Fora desta task:** `memoria.ts`, `index.ts`, `cli.ts`, `grafo.ts` (F3); o texto novo de `alvo` (F3);
`eval.mjs` e `smoke.mjs` (F4).

## Verification

- Command(s) that must pass (de `brain-mcp/`, salvo o teste):
  - `npm run build` (código 0, e `dist/config-efetiva.cjs` emitido);
  - `node scripts/config-efetiva-teste.mjs` e
    `node scripts/config-efetiva-teste.mjs --pack <WS>/claude/packs/<ID> --referencia <WS>/claude/brain-referencia/<data>` (os dois com código 0);
  - `npm run smoke` com o snapshot (código 0);
  - `npm run eval -- --base origin/dev` com `BRAIN_DB=<snapshot>` e `BRAIN_CONFIG=<cópia do config vivo + "pack">`:
    código `0`, delta `+0.000` e "Nenhum caso mudou de posição." (código `1` ou `2` é vermelho);
  - R1.4 no MCP: com a cópia do config vivo **sem** `pack`, o servidor sobe e responde `search_context`.
- Acceptance criteria covered: R1.3 (cópias idênticas), R1.4 (MCP com config legada), R1.5 (a), (b) e (c),
  R1.6 (MCP não sobe com pack inválido, mensagem no stderr).

## Completion Checklist

- [ ] Everything in scope implemented per the spec
- [ ] Verification command(s) green
- [ ] Code compiles; no unused imports/variables

## Workflow

1. Implement; run the checklist.
2. Present the summary: the verification result first, then a risk-ranked reading order — what deserves a careful look and why, not a changelog.
3. Flip the first line of this file to `✅ Status: Complete` — **before** the commit, so the `✅` goes in it.
4. Commit from inside `claude-brain/`, message ending with the trailer `Card: #101` — and put that commit to the human as a choice (*ação irreversível*), never as consent to be typed.
