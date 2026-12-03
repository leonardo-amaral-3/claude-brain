❌ Status: Not Started
Onda: 2
Depende de: 1
Toca: `packages/brain-mcp/package.json`, `packages/brain-mcp/package-lock.json`, `packages/brain-mcp/LICENSE`, `packages/brain-mcp/src/cli.ts`, `packages/brain-mcp/src/brain.ts`, `packages/brain-mcp/scripts/cli-teste.mjs`

# Task 3: Pacote npm `brain-for-work` e a CLI `brain`

## Context

You are implementing part of a larger feature. Read this first:
- **Spec**: [`planning/100-brain-for-work/spec.md`](../../spec.md) — ALL requirements, technical decisions, patterns and standards. Follow it strictly; do not deviate. If reality contradicts the spec, STOP and follow the deviation protocol (do not improvise silently).
- **Emendas que valem por cima dela** (onde divergem, vale o #113): `planning/113-esteira-agentica/spec.md` › `## Emenda 1` e `## Emenda ao #100`; e o argumento de despacho da F5, cujos extras (itens 1–6, citados nas tasks como "item N do argumento") estão no comentário `[despacho] Extras da F5` do card #105; e as decisões do cofre de escopo `claude-brain#105` (#3952 a #3955 — leia com `mcp__brain__search_context`, `source: "decisao"`, query `claude-brain#105 F5`).
- This is phase **F5** of the epic #100 (card **#105**). Only the F5 parts of the spec are yours; the phase contract is the `<!-- gm:spec-ref -->` comment on card #105.

The code lives in this worktree, `/home/leo/pessoal/claude-brain-105-monorepo-e-plugins` — **its own git repository**; run every git command from inside it. Branch `feat/105-monorepo-e-plugins` (already checked out by `/gm-implement`); the PR goes to `dev`.

Regras desta fase que nenhuma task relaxa: o repo é **público** (`<WS>` = o `prefixo` do workspace de `~/.claude/brain-workspaces.json` que não é `pessoal`, como define a spec) — nenhum termo do consumidor privado entra em arquivo do repo (termos em `<WS>/claude/brain-referencia/2026-12-02/termos.txt`, só leitura, nunca copiados; em texto do repo use os marcadores `<WS>`/`<ID>` da spec). Índice vivo e instalação (`~/.claude/skills`, `~/.claude/hooks`, `<WS>/claude/brain-mcp`) são **só leitura**: testes com `BRAIN_DB` num snapshot temporário e `CLAUDE_HOME`/`CLAUDE_CONFIG_DIR` temporários. Nenhum teste chama `claude`, `codex`, `gh` de verdade nem a rede. Nunca `npm install`/`npm ci`. O `dist/` não é versionado: `npm run build` no pacote antes de medir.

This is task 3 of 7. As tasks de `Depende de:` já estão no código; outras desta onda correm ao mesmo tempo em outras worktrees e não estão aqui.

Premissas em que esta task se apoia (medidas no planejamento da F5, 02/12/2026):
- `brain-mcp/package.json` hoje: `name` `brain-mcp`, `version` `0.1.0`, `private: true`, sem `bin`, sem `files`, sem `engines`, sem `license`; scripts `index`/`embed`/`grafo` chamam `dist/cli.js` com flags (`--full`, `--embed`, `--grafo`, `--git`, `--github`, `--force`). `LICENSE` da raiz é MIT, Leonardo Amaral.
- `install.sh:181-185` já registra com `claude mcp add --scope user brain -- node <ENTRY>` (o `brain install-mcp` faz o mesmo; se já existir, só confere).
- Node disponível nesta máquina (mise): 22.20.0, 22.23.5, 24.22.3, 26.12.0, 26.13.1 — o `engines.node` sai do menor em que a suíte passa (R5.5), medido rodando a suíte com cada um.
- `brain doctor` = `config-efetiva.cjs mostrar` (F1, R1.8) + MCP registrado como `brain` + aviso de skills duplicadas (`<CLAUDE_HOME>/skills/gm-<x>` instalada junto com o plugin `gm` habilitado), R5.4 e decisão #3953.

## Scope

- R5.3 e R5.5, e o bullet "CLI `brain`" de `### F5 — Estrutura alvo e empacotamento`: subcomandos `brain mcp`, `brain index [--full]` (com as flags de hoje), `brain doctor`, `brain install-mcp` num ponto de entrada (`src/brain.ts` → `dist/brain.js`, ou `cli.ts` ganhando o despacho — o que mantiver `npm run index` igual).
- `package.json`: `name` `brain-for-work`, `version` `0.1.0`, `private: false`, `bin.brain`, `files` explícito (`dist/`, `scripts/eval.mjs` e o que o `eval` e o `artefato` precisam, `README.md`, `LICENSE`, `brain.config.example.json`; nada de `golden.json`, fixtures, `data/`), `engines.node`, `license` `MIT`. `package-lock.json`: só os campos de nome/versão do pacote raiz, à mão (sem `npm install`). `LICENSE` copiado para o pacote.
- `packages/brain-mcp/scripts/cli-teste.mjs` (novo, `claude-falso.mjs` no `PATH`, `CLAUDE_CONFIG_DIR`/`HOME` temporários, `BRAIN_DB` temporário): cada subcomando com os códigos certos; `install-mcp` chama `claude mcp add --scope user brain -- node <abs dist/index.js>` uma vez e não repete quando já existe; `doctor` mostra a config e avisa duplicada; `npm pack --dry-run --json` lista só o que está em `files`.
- Fora do escopo: README do pacote (task 6), prova de instalação (task 5), qualquer publicação (`npm publish` é da F6, nunca aqui).

## Verification

- Command(s) that must pass: em `packages/brain-mcp/`: `npm run build`, `node scripts/cli-teste.mjs`, `npm run smoke` (snapshot temporário), `npm run concorrencia`; `npm pack --dry-run` sem nenhum arquivo fora de `files`.
- Acceptance criteria covered: R5.3, R5.5, R5.4 (aviso do `doctor`).

## Completion Checklist

- [ ] Everything in scope implemented per the spec
- [ ] Verification command(s) green
- [ ] Code compiles; no unused imports/variables

## Workflow

1. Implement; run the checklist.
2. Present the summary: the verification result first, then a risk-ranked reading order — what deserves a careful look and why, not a changelog.
3. Flip the first line of this file to `✅ Status: Complete` — **before** the commit, so the `✅` goes in it.
4. Commit from inside the worktree, message ending with the trailers `Card: #105` and `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` — and put that commit to the human as a choice (*ação irreversível*), never as consent to be typed.
