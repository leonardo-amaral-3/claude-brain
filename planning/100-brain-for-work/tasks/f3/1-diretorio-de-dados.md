❌ Status: Not Started
Onda: 1
Depende de: —
Toca: `brain-mcp/src/config.ts`, `brain-mcp/src/index.ts`, `brain-mcp/src/cli.ts`, `brain-mcp/src/githubSync.ts`, `brain-mcp/scripts/memoria-teste.mjs`

# Task 1: Diretório de dados configurável e o esqueleto do `memoria-teste.mjs`

## Context

You are implementing part of a larger feature. Read this first:
- **Spec**: [`planning/100-brain-for-work/spec.md`](../../spec.md) — ALL requirements, technical decisions, patterns and standards. Follow it strictly; do not deviate. If reality contradicts the spec, STOP and follow the deviation protocol (do not improvise silently).
- **Card**: #103 (fase F3 do épico #100). O contrato da fase é o comentário `gm:spec-ref` do #103.

The code lives in the `claude-brain/` repository (this worktree, `/home/leo/pessoal/claude-brain-103-destino-dos-dados`) — **its own git repository**; run every git command from inside it. Work happens on the feature branch named in the spec's `## Execution` (`feat/103-destino-dos-dados`, already checked out by `/gm-implement`).

This is task 1 of 4. As tasks de `Depende de:` já estão no código; outras desta onda correm ao mesmo tempo em outras worktrees e não estão aqui.

Premissas medidas em que esta task se apoia (resumo do `/gm-plan-tasks` da F3, comentário `[despacho]` no #103):
- Os espelhos usam `join(packageRoot, "data", …)` em `index.ts:34-40` e em `cli.ts:73,84,128`.
- A F1 já entrega `config.efetiva.dados` (expandido, ou `null` sem a chave) pelo resolvedor
  (`config-efetiva.cjs`, `resolverMcp`); `ConfigEfetiva` em `config.ts` ainda não o tipa.
- `loadConfig()` guarda o resultado em cache de módulo; `recarregarConfig()` existe para teste.
- `tsc --noEmit` sai limpo na base (`8e85416`).

**Repo público:** nenhum termo, caminho ou nome do consumidor privado em código, teste, comentário ou
commit (spec, `## Execution` › marcadores; `## Coding Standards`). Fixtures usam a loja fictícia.
`brain-mcp/node_modules` é link para o checkout principal: não rode `npm install`/`npm ci`.

## Scope

- `### F3 — Destino dos dados`, os itens de `config.ts` (`dataDir`), `index.ts:34-40` e `cli.ts:73,84,128`
  (espelhos em `dataDir(config)`) e `githubSync.ts:6` (o comentário fictício). R3.6.
- Criar `brain-mcp/scripts/memoria-teste.mjs` no molde de `## Coding Standards` (script único,
  `afirmar`, código `1` vermelho e `2` ambiente, sem rede, sem `gh` nem `claude` reais), já com a estrutura
  que as tasks 2–4 vão estender, e os casos desta task de `## Plano de testes` › F3: `dataDir` com e sem
  `BRAIN_DATA` e `dados`, e `cli.ts` gravando os espelhos em `dataDir` (banco e pastas temporários; nunca
  o banco vivo nem `<INSTALACAO>/`).

**Fora desta task:** `grafo.ts` (task 2), `memoria.ts` (task 3), `tools.ts`/`descricoes.ts` (task 4);
a linha de portão do `memoria-teste.mjs` no `CLAUDE.md` (F5).

## Verification

- Command(s) that must pass (de `brain-mcp/`, salvo o teste): `npx tsc -p tsconfig.json --noEmit`,
  `npm run build` (na worktree) e `node scripts/memoria-teste.mjs`; da raiz do repo,
  `node scripts/config-efetiva-teste.mjs`.
- Acceptance criteria covered: R3.6.

## Completion Checklist

- [ ] Everything in scope implemented per the spec
- [ ] Verification command(s) green
- [ ] Code compiles; no unused imports/variables

## Workflow

1. Implement; run the checklist.
2. Present the summary: the verification result first, then a risk-ranked reading order — what deserves a careful look and why, not a changelog.
3. Flip the first line of this file to `✅ Status: Complete` — **before** the commit, so the `✅` goes in it.
4. Commit from inside `claude-brain/`, message ending with the trailer `Card: #103` — and put that commit to the human as a choice (*ação irreversível*), never as consent to be typed.
