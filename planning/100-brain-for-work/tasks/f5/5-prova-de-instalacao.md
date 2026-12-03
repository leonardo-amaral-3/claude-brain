❌ Status: Not Started
Onda: 3
Depende de: 1, 2, 3
Toca: `scripts/prova-instalacao.mjs`, `install.sh`, `install.ps1`

# Task 5: Prova de instalação limpa (`scripts/prova-instalacao.mjs`)

## Context

You are implementing part of a larger feature. Read this first:
- **Spec**: [`planning/100-brain-for-work/spec.md`](../../spec.md) — ALL requirements, technical decisions, patterns and standards. Follow it strictly; do not deviate. If reality contradicts the spec, STOP and follow the deviation protocol (do not improvise silently).
- **Emendas que valem por cima dela** (onde divergem, vale o #113): `planning/113-esteira-agentica/spec.md` › `## Emenda 1` e `## Emenda ao #100`; e o argumento de despacho da F5, cujos extras (itens 1–6, citados nas tasks como "item N do argumento") estão no comentário `[despacho] Extras da F5` do card #105; e as decisões do cofre de escopo `claude-brain#105` (#3952 a #3955 — leia com `mcp__brain__search_context`, `source: "decisao"`, query `claude-brain#105 F5`).
- This is phase **F5** of the epic #100 (card **#105**). Only the F5 parts of the spec are yours; the phase contract is the `<!-- gm:spec-ref -->` comment on card #105.

The code lives in this worktree, `/home/leo/pessoal/claude-brain-105-monorepo-e-plugins` — **its own git repository**; run every git command from inside it. Branch `feat/105-monorepo-e-plugins` (already checked out by `/gm-implement`); the PR goes to `dev`.

Regras desta fase que nenhuma task relaxa: o repo é **público** (`<WS>` = o `prefixo` do workspace de `~/.claude/brain-workspaces.json` que não é `pessoal`, como define a spec) — nenhum termo do consumidor privado entra em arquivo do repo (termos em `<WS>/claude/brain-referencia/2026-12-02/termos.txt`, só leitura, nunca copiados; em texto do repo use os marcadores `<WS>`/`<ID>` da spec). Índice vivo e instalação (`~/.claude/skills`, `~/.claude/hooks`, `<WS>/claude/brain-mcp`) são **só leitura**: testes com `BRAIN_DB` num snapshot temporário e `CLAUDE_HOME`/`CLAUDE_CONFIG_DIR` temporários. Nenhum teste chama `claude`, `codex`, `gh` de verdade nem a rede. Nunca `npm install`/`npm ci`. O `dist/` não é versionado: `npm run build` no pacote antes de medir.

This is task 5 of 7. As tasks de `Depende de:` já estão no código; outras desta onda correm ao mesmo tempo em outras worktrees e não estão aqui.

Premissas em que esta task se apoia (medidas no planejamento da F5, 02/12/2026):
- `install.sh:67-75` roda `npm ci` + `npm run build` salvo com `--skip-build`; registra o MCP com `claude mcp add` (`:181-185`). Sem rede, a prova usa `--skip-build` com um `dist/` já compilado e o `node_modules` do checkout (o cache do modelo de embeddings mora dentro dele — premissa da spec). Decisão #3955.
- `packages/brain-mcp/scripts/eval-exemplo.mjs` (F4) já monta índice novo do `examples/loja-exemplo` em pasta temporária (`dist/cli.js --full --embed --grafo`) e confere a pergunta-demo no rank 1 por `search_context` — reaproveite o jeito, não duplique a lógica (importe ou chame).
- `scripts/claude-falso.mjs` existe e responde por `PATH`.

## Scope

- Item 3 do argumento e `## Plano de testes` › F5 (instalação limpa): numa pasta temporária, com `HOME`, `CLAUDE_HOME`/`CLAUDE_CONFIG_DIR` temporários e o `claude-falso` no `PATH`, segue os passos do bloco "Install in one step" do README (a task 6 o escreve a partir do mesmo roteiro): clona o repo local (`git clone` do checkout, sem rede), roda o instalador, registra o MCP `brain` (via `brain install-mcp`, conferindo a chamada que o `claude-falso` recebeu), cria a config mínima apontando para `examples/loja-exemplo`, indexa, roda `brain doctor` (código `0`, sem erro), sobe o MCP e faz uma `search_context` que acha a decisão do exemplo no rank 1. Confere também que os dois `plugin.json` e o `marketplace.json` existem no clone. Sai `0`/`1`/`2` no molde dos testes do repo; limpa a pasta temporária.
- `install.sh`/`install.ps1` só se a prova mostrar que o instalador não roda num `HOME` limpo pelo layout novo (por exemplo, opção para usar um `node_modules` existente); a mesma mudança nos dois.
- Fora do escopo: `npm i -g` do tgz e o marketplace de verdade (verificação pós-deploy do Leonardo); README (task 6).

## Verification

- Command(s) that must pass: `node scripts/prova-instalacao.mjs` (código `0`); `node scripts/sync-teste.mjs` verde se `install.*` mudou; nada escrito fora da pasta temporária (`~/.claude` e `~/.claude.json` com o mesmo `sha256sum` antes e depois).
- Acceptance criteria covered: R5.1–R5.5 pela prova (critério do card), E3 (o quickstart leva à decisão).

## Completion Checklist

- [ ] Everything in scope implemented per the spec
- [ ] Verification command(s) green
- [ ] Code compiles; no unused imports/variables

## Workflow

1. Implement; run the checklist.
2. Present the summary: the verification result first, then a risk-ranked reading order — what deserves a careful look and why, not a changelog.
3. Flip the first line of this file to `✅ Status: Complete` — **before** the commit, so the `✅` goes in it.
4. Commit from inside the worktree, message ending with the trailers `Card: #105` and `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` — and put that commit to the human as a choice (*ação irreversível*), never as consent to be typed.
