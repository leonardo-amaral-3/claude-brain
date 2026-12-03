❌ Status: Not Started
Onda: 2
Depende de: 1
Toca: `.claude-plugin/marketplace.json`, `plugins/brain/.claude-plugin/plugin.json`, `plugins/gm/.claude-plugin/plugin.json`, `plugins/brain/hooks/hooks.json`, `plugins/gm/hooks/hooks.json`, `scripts/plugins-teste.mjs`

# Task 2: Plugins `brain` e `gm` e o marketplace do projeto

## Context

You are implementing part of a larger feature. Read this first:
- **Spec**: [`planning/100-brain-for-work/spec.md`](../../spec.md) — ALL requirements, technical decisions, patterns and standards. Follow it strictly; do not deviate. If reality contradicts the spec, STOP and follow the deviation protocol (do not improvise silently).
- **Emendas que valem por cima dela** (onde divergem, vale o #113): `planning/113-esteira-agentica/spec.md` › `## Emenda 1` e `## Emenda ao #100`; e o argumento de despacho da F5, cujos extras (itens 1–6, citados nas tasks como "item N do argumento") estão no comentário `[despacho] Extras da F5` do card #105; e as decisões do cofre de escopo `claude-brain#105` (#3952 a #3955 — leia com `mcp__brain__search_context`, `source: "decisao"`, query `claude-brain#105 F5`).
- This is phase **F5** of the epic #100 (card **#105**). Only the F5 parts of the spec are yours; the phase contract is the `<!-- gm:spec-ref -->` comment on card #105.

The code lives in this worktree, `/home/leo/pessoal/claude-brain-105-monorepo-e-plugins` — **its own git repository**; run every git command from inside it. Branch `feat/105-monorepo-e-plugins` (already checked out by `/gm-implement`); the PR goes to `dev`.

Regras desta fase que nenhuma task relaxa: o repo é **público** (`<WS>` = o `prefixo` do workspace de `~/.claude/brain-workspaces.json` que não é `pessoal`, como define a spec) — nenhum termo do consumidor privado entra em arquivo do repo (termos em `<WS>/claude/brain-referencia/2026-12-02/termos.txt`, só leitura, nunca copiados; em texto do repo use os marcadores `<WS>`/`<ID>` da spec). Índice vivo e instalação (`~/.claude/skills`, `~/.claude/hooks`, `<WS>/claude/brain-mcp`) são **só leitura**: testes com `BRAIN_DB` num snapshot temporário e `CLAUDE_HOME`/`CLAUDE_CONFIG_DIR` temporários. Nenhum teste chama `claude`, `codex`, `gh` de verdade nem a rede. Nunca `npm install`/`npm ci`. O `dist/` não é versionado: `npm run build` no pacote antes de medir.

This is task 2 of 7. As tasks de `Depende de:` já estão no código; outras desta onda correm ao mesmo tempo em outras worktrees e não estão aqui.

Premissas em que esta task se apoia (medidas no planejamento da F5, 02/12/2026):
- O `manifesto.json` (`registro`) diz o que a instalação legada liga no `settings.json`: `SessionStart` → `brain-briefing.js`, `SessionEnd` → `obsidian-diario.js`, `UserPromptSubmit` → `brain-contexto.js` e `falas.js`, `PreToolUse`/`Bash` → `portao-pr.js` com `if` `Bash(gh pr create *)` e `Bash(gh pr merge *)`. Depois da task 1, os três primeiros moram em `plugins/brain/hooks/` e os dois últimos em `plugins/gm/hooks/`.
- Servidor MCP declarado por plugin ganha o prefixo `mcp__plugin_<plugin>_<servidor>__` (premissa medida da spec) — por isso nenhum plugin declara `mcpServers` (decisão #3839).
- Claude Code desta máquina: `2.1.334`.

## Scope

- R5.2 e o item 5 do argumento (versões): `.claude-plugin/marketplace.json` com `brain` (`0.1.0`) e `gm` (`0.2.0`), cada um com o seu `plugins/<x>/.claude-plugin/plugin.json` (MIT, autor Leonardo); `hooks/hooks.json` de cada plugin com os mesmos eventos, matchers, `if` e timeouts do `registro` do manifesto, apontando por `${CLAUDE_PLUGIN_ROOT}`. O plugin `brain` leva os hooks de contexto, diário e briefing e as skills `diario`, `mapear`, `defuddle`; o `gm` leva `portao-pr.js`, `falas.js` e as skills `esteira`, `triage`, `card`, `release` (`/gm:<skill>`, Emenda ao #100).
- `scripts/plugins-teste.mjs` (novo, molde do `gm-spec-sensivel-teste.mjs`, sem `claude`): os JSON são válidos; cada comando de hook aponta para arquivo que existe; o conjunto de hooks dos dois plugins é igual ao `registro` do manifesto; nenhum plugin tem `mcpServers`; versões conferem; cada skill de plugin tem `SKILL.md` com `name:` igual ao nome da pasta.
- Fora do escopo: mover arquivos (task 1), CLI e `brain doctor` (task 3), prova de instalação (task 5), docs (task 6).

## Verification

- Command(s) that must pass: `node scripts/plugins-teste.mjs`; `node scripts/sync-teste.mjs` e `node scripts/config-efetiva-teste.mjs` continuam verdes.
- Acceptance criteria covered: R5.2.

## Completion Checklist

- [ ] Everything in scope implemented per the spec
- [ ] Verification command(s) green
- [ ] Code compiles; no unused imports/variables

## Workflow

1. Implement; run the checklist.
2. Present the summary: the verification result first, then a risk-ranked reading order — what deserves a careful look and why, not a changelog.
3. Flip the first line of this file to `✅ Status: Complete` — **before** the commit, so the `✅` goes in it.
4. Commit from inside the worktree, message ending with the trailers `Card: #105` and `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` — and put that commit to the human as a choice (*ação irreversível*), never as consent to be typed.
