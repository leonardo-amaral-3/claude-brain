❌ Status: Not Started
Onda: 4
Depende de: 1, 2, 3, 4, 5, 6
Toca: `planning/`, `CLAUDE.md`, `templates/CLAUDE.example.md`

# Task 7: `planning/` fora do repo público, portão no `CLAUDE.md` e a prova final

## Context

You are implementing part of a larger feature. Read this first:
- **Spec**: [`planning/100-brain-for-work/spec.md`](../../spec.md) — ALL requirements, technical decisions, patterns and standards. Follow it strictly; do not deviate. If reality contradicts the spec, STOP and follow the deviation protocol (do not improvise silently).
- **Emendas que valem por cima dela** (onde divergem, vale o #113): `planning/113-esteira-agentica/spec.md` › `## Emenda 1` e `## Emenda ao #100`; e o argumento de despacho da F5, cujos extras (itens 1–6, citados nas tasks como "item N do argumento") estão no comentário `[despacho] Extras da F5` do card #105; e as decisões do cofre de escopo `claude-brain#105` (#3952 a #3955 — leia com `mcp__brain__search_context`, `source: "decisao"`, query `claude-brain#105 F5`).
- This is phase **F5** of the epic #100 (card **#105**). Only the F5 parts of the spec are yours; the phase contract is the `<!-- gm:spec-ref -->` comment on card #105.

The code lives in this worktree, `/home/leo/pessoal/claude-brain-105-monorepo-e-plugins` — **its own git repository**; run every git command from inside it. Branch `feat/105-monorepo-e-plugins` (already checked out by `/gm-implement`); the PR goes to `dev`.

Regras desta fase que nenhuma task relaxa: o repo é **público** (`<WS>` = o `prefixo` do workspace de `~/.claude/brain-workspaces.json` que não é `pessoal`, como define a spec) — nenhum termo do consumidor privado entra em arquivo do repo (termos em `<WS>/claude/brain-referencia/2026-12-02/termos.txt`, só leitura, nunca copiados; em texto do repo use os marcadores `<WS>`/`<ID>` da spec). Índice vivo e instalação (`~/.claude/skills`, `~/.claude/hooks`, `<WS>/claude/brain-mcp`) são **só leitura**: testes com `BRAIN_DB` num snapshot temporário e `CLAUDE_HOME`/`CLAUDE_CONFIG_DIR` temporários. Nenhum teste chama `claude`, `codex`, `gh` de verdade nem a rede. Nunca `npm install`/`npm ci`. O `dist/` não é versionado: `npm run build` no pacote antes de medir.

This is task 7 of 7. As tasks de `Depende de:` já estão no código; outras desta onda correm ao mesmo tempo em outras worktrees e não estão aqui.

Premissas em que esta task se apoia (medidas no planejamento da F5, 02/12/2026):
- `planning/` tem 24 pastas, das quais 50 arquivos casam termos de domínio (substring); inclui `planning/113-esteira-agentica` (cita a máquina do mantenedor) e os `sensibilidade.json` antigos. As tasks desta fase moram em `planning/100-brain-for-work/tasks/f5/` e saem junto (decisão #3955: por isso esta é a última task).
- Depois desta task a spec da F5 só existe em `<WS>/claude/brain-for-work-privado/planning/100-brain-for-work/spec.md`: quem fecha a PR (`--spec` do `merge-dev.mjs`, `--consultar` do `sensivel.mjs`) aponta para lá.

## Scope

- Item 6 do argumento e R5.7: copiar `planning/` inteiro para `<WS>/claude/brain-for-work-privado/planning/`, conferir por `sha256sum` arquivo a arquivo, acrescentar `planning/` ao `purgar.txt` da pasta privada, e só então `git rm -r planning/`. Fica no repo `planning/README.md`, sem domínio, dizendo que as specs novas moram ali e como se organizam.
- `## Implementation Details` › F5, bullet do `CLAUDE.md`, itens 2 e 3: portão da busca `npm run eval:exemplo -- --base-artefato <artefato da última versão>` (público; até o primeiro release, `--base origin/dev`) e, na máquina do mantenedor, `BRAIN_GOLDEN=…/golden.json npm run eval -- --base origin/dev` e `BRAIN_SMOKE_CASOS=…/smoke-casos.json npm run smoke` (com `<WS>`, sem termo); as linhas de teste das tasks 2–5 (`plugins-teste`, `cli-teste`, `sem-dominio-teste`, `prova-instalacao`) e da F3/F4 que faltarem; a varredura `sem-dominio` no portão; specs agora fora do repo. `templates/CLAUDE.example.md` com os mesmos caminhos públicos.
- O portão inteiro do argumento de despacho, com a saída registrada no resumo, e a lista do `npm pack --dry-run` guardada para o corpo da PR.
- Fora do escopo: reescrever histórico, `filter-repo`, publicar (F6).

## Verification

- Command(s) that must pass: `node scripts/sem-dominio.mjs --termos <WS>/claude/brain-referencia/2026-12-02/termos.txt` (sem `--permitir`) sai `0`; todo `scripts/*-teste.mjs` e `packages/brain-mcp/scripts/*-teste.mjs` verdes; `node scripts/skills-comum.mjs --check`; `node scripts/esteira-ensaio.mjs`; `node scripts/prova-instalacao.mjs`; em `packages/brain-mcp/`: `npm run build`, `npm run smoke` (casos privados), `npm run eval -- --base origin/dev` (golden privado, snapshot e config temporários com o `pack`), `npm run eval:exemplo`, `npm pack --dry-run`; `sha256sum -c` das cópias de `planning/` na pasta privada; `purgar.txt` existe e lista `planning/`, `golden.json`, `smoke-casos.json`.
- Acceptance criteria covered: R5.7 (E1 no `HEAD`), item 6 do argumento, portão da F5.

## Completion Checklist

- [ ] Everything in scope implemented per the spec
- [ ] Verification command(s) green
- [ ] Code compiles; no unused imports/variables

## Workflow

1. Implement; run the checklist.
2. Present the summary: the verification result first, then a risk-ranked reading order — what deserves a careful look and why, not a changelog.
3. Flip the first line of this file to `✅ Status: Complete` — **before** the commit, so the `✅` goes in it.
4. Commit from inside the worktree, message ending with the trailers `Card: #105` and `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` — and put that commit to the human as a choice (*ação irreversível*), never as consent to be typed.
