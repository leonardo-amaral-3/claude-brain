❌ Status: Not Started
Onda: 1
Depende de: —
Toca: `brain-mcp/`, `packages/brain-mcp/`, `skills/`, `hooks/`, `plugins/brain/skills/`, `plugins/brain/hooks/`, `plugins/gm/skills/`, `plugins/gm/hooks/`, `plugins/gm/lib/`, `scripts/`, `manifesto.json`, `install.sh`, `install.ps1`, `sync.sh`, `sync.ps1`, `templates/settings.hooks.json`, `.gitignore`, `CLAUDE.md`

# Task 1: Estrutura alvo por `git mv`, com os dois layouts funcionando

## Context

You are implementing part of a larger feature. Read this first:
- **Spec**: [`planning/100-brain-for-work/spec.md`](../../spec.md) — ALL requirements, technical decisions, patterns and standards. Follow it strictly; do not deviate. If reality contradicts the spec, STOP and follow the deviation protocol (do not improvise silently).
- **Emendas que valem por cima dela** (onde divergem, vale o #113): `planning/113-esteira-agentica/spec.md` › `## Emenda 1` e `## Emenda ao #100`; e o argumento de despacho da F5, cujos extras (itens 1–6, citados nas tasks como "item N do argumento") estão no comentário `[despacho] Extras da F5` do card #105; e as decisões do cofre de escopo `claude-brain#105` (#3952 a #3955 — leia com `mcp__brain__search_context`, `source: "decisao"`, query `claude-brain#105 F5`).
- This is phase **F5** of the epic #100 (card **#105**). Only the F5 parts of the spec are yours; the phase contract is the `<!-- gm:spec-ref -->` comment on card #105.

The code lives in this worktree, `/home/leo/pessoal/claude-brain-105-monorepo-e-plugins` — **its own git repository**; run every git command from inside it. Branch `feat/105-monorepo-e-plugins` (already checked out by `/gm-implement`); the PR goes to `dev`.

Regras desta fase que nenhuma task relaxa: o repo é **público** (`<WS>` = o `prefixo` do workspace de `~/.claude/brain-workspaces.json` que não é `pessoal`, como define a spec) — nenhum termo do consumidor privado entra em arquivo do repo (termos em `<WS>/claude/brain-referencia/2026-12-02/termos.txt`, só leitura, nunca copiados; em texto do repo use os marcadores `<WS>`/`<ID>` da spec). Índice vivo e instalação (`~/.claude/skills`, `~/.claude/hooks`, `<WS>/claude/brain-mcp`) são **só leitura**: testes com `BRAIN_DB` num snapshot temporário e `CLAUDE_HOME`/`CLAUDE_CONFIG_DIR` temporários. Nenhum teste chama `claude`, `codex`, `gh` de verdade nem a rede. Nunca `npm install`/`npm ci`. O `dist/` não é versionado: `npm run build` no pacote antes de medir.

This is task 1 of 7. As tasks de `Depende de:` já estão no código; outras desta onda correm ao mesmo tempo em outras worktrees e não estão aqui. (Esta onda tem só esta task: ela move quase tudo, e as outras partem do layout novo.)

Premissas em que esta task se apoia (medidas no planejamento da F5, 02/12/2026, contra `a83b2bf`):
- O estado de partida já é o do #113: `skills/{esteira,gm-triage,gm-card,gm-release,diario,mapear,defuddle,_comum,_papeis,_esteira}`; `gm-frente`, `gm-spec` etc. não existem mais. O condutor é `skills/_esteira/condutor.mjs` e lança os passos por caminho (`passosDir`), não por nome de skill; o protocolo é `PROXIMO: passo:<id>` (`skills/_esteira/lib/despacho.mjs:42`) — por isso o "aceitar `/gm-x` e `/gm:x`" da R5.4 não tem mais objeto (decisão #3953).
- Quem acha o resolvedor hoje: `skills/_esteira/lib/sensivel.mjs:137` (`../../../hooks/config-efetiva.cjs`), `skills/_esteira/painel.mjs:38` (`../../hooks/config-efetiva.cjs`) e o bloco de `skills/_comum/opcionais.md:13` (`<Base directory>/../../hooks/config-efetiva.cjs`). `hooks/portao-pr.js:156` acha o portão em `__dirname/../skills/_esteira/portao-pr.mjs`, que vale nos dois layouts (`plugins/gm/hooks/` → `plugins/gm/skills/_esteira/`).
- `sync.sh:115-123` e `install.sh:117-123` instalam `skills/<nome>` em `<CLAUDE_HOME>/skills/<nome>` e uma lista fixa de `hooks/`, tudo lido do `manifesto.json` (nome de origem = nome de destino). As SKILL.md têm `name: gm-triage`, `gm-card`, `gm-release`, `esteira` no frontmatter.
- `brain-mcp/scripts/eval.mjs:326,443,458` fixam `brain-mcp/` (raiz do checkout e `git archive`); `brain-mcp/scripts/artefato.mjs:21` já procura `packages/brain-mcp` e depois `brain-mcp`.
- `scripts/skills-comum.mjs:137,143,158` fixam `skills/` como raiz das fontes e dos alvos.
- `brain-mcp/node_modules` é um link simbólico para `/home/leo/pessoal/claude-brain/brain-mcp/node_modules`; 21 arquivos fora de `planning/` citam `brain-mcp/` em caminho.

## Scope

- `### F5 — Estrutura alvo e empacotamento` (árvore e primeiro item), com o layout do argumento (decisões #3954): `brain-mcp/` → `packages/brain-mcp/`; `skills/{diario,mapear,defuddle}` → `plugins/brain/skills/`; `skills/esteira` → `plugins/gm/skills/esteira`, `skills/gm-{triage,card,release}` → `plugins/gm/skills/{triage,card,release}`, `skills/{_comum,_papeis,_esteira}` → `plugins/gm/skills/`; `hooks/portao-pr.js` e `hooks/falas.js` → `plugins/gm/hooks/`; o resto de `hooks/` → `plugins/brain/hooks/`. Tudo por `git mv`, sem cópia. Sem pasta `presets/`. Recrie o link `node_modules` no caminho novo, apontando para o mesmo alvo.
- Frontmatter `name:` sem prefixo nas quatro do `gm` (`esteira`, `triage`, `card`, `release`).
- A terceira cópia `plugins/gm/lib/config-efetiva.cjs` e o helper `plugins/gm/lib/caminhos.mjs` (regra do primeiro que existir, layout do plugin e legado; a profundidade de quem chama decide os `../`), usados por `sensivel.mjs`, `painel.mjs`, `portao-pr.mjs`/`merge-dev.mjs` se precisarem, e o texto do bloco `## Política do workspace` em `_comum/opcionais.md` (depois rode `node scripts/skills-comum.mjs` para recarimbar). `scripts/config-efetiva-teste.mjs` confere as três cópias e as cópias do helper.
- `manifesto.json` + `install.sh`/`install.ps1`/`sync.sh`/`sync.ps1`: leem os caminhos novos e instalam com os **mesmos destinos e nomes de hoje** (`~/.claude/skills/{esteira,gm-triage,gm-card,gm-release,diario,mapear,defuddle,_comum,_papeis,_esteira}`, `~/.claude/hooks/*`), reescrevendo o `name:` para o nome da pasta de destino. `sync pull` faz o caminho inverso sem trazer o `name:` reescrito.
- Todos os caminhos que os testes, scripts e textos usam: `scripts/*.mjs`, `packages/brain-mcp/scripts/*` (inclusive `injecao`/`jev`/`telemetria`, que copiam o `.cjs`), `scripts/skills-comum.mjs` (fontes em `plugins/gm/skills/_comum`, alvos nas skills de `plugins/*/skills/`), `eval.mjs` (`--base` descobre a pasta do pacote no ref como o `artefato.mjs`, para compilar a `origin/dev` de antes do `git mv`), e as linhas de caminho do `CLAUDE.md` (itens 2 e 3 de `## A esteira` e `## Onde ficam as coisas`) — só o caminho, sem mudar regra.
- O condutor acha `passos/` e as skills irmãs nos dois layouts (`plugins/gm/skills/...` e `~/.claude/skills/...`); `condutor-teste`/`despacho-teste` cobrem o layout do plugin.
- Fora do escopo: `plugin.json`, `hooks.json` e `marketplace.json` (task 2); `package.json`/CLI (task 3); trocar termos de domínio e tirar `golden.json` (task 4); docs (task 6); `planning/` (task 7).

## Verification

- Command(s) that must pass: cada `node scripts/*-teste.mjs` e `node packages/brain-mcp/scripts/*-teste.mjs` (código `0`); `node scripts/skills-comum.mjs --check`; `node scripts/esteira-ensaio.mjs`; em `packages/brain-mcp/`: `npm run build`, `npm run concorrencia`, `npm run smoke` e `npm run eval -- --base origin/dev` com `BRAIN_DB` num snapshot temporário e `BRAIN_CONFIG` = cópia temporária do config vivo + `pack` (código `0`, "Nenhum caso mudou de posição."); `./sync.sh status` e `install.sh` num `CLAUDE_HOME` temporário instalam os mesmos nomes de hoje (o `sync-teste.mjs` prova); `git log --follow` de um arquivo movido mostra o histórico.
- Acceptance criteria covered: R5.1; R5.4 (transição legada).

## Completion Checklist

- [ ] Everything in scope implemented per the spec
- [ ] Verification command(s) green
- [ ] Code compiles; no unused imports/variables

## Workflow

1. Implement; run the checklist.
2. Present the summary: the verification result first, then a risk-ranked reading order — what deserves a careful look and why, not a changelog.
3. Flip the first line of this file to `✅ Status: Complete` — **before** the commit, so the `✅` goes in it.
4. Commit from inside the worktree, message ending with the trailers `Card: #105` and `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` — and put that commit to the human as a choice (*ação irreversível*), never as consent to be typed.
