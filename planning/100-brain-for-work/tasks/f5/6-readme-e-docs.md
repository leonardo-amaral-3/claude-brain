❌ Status: Not Started
Onda: 3
Depende de: 2, 3, 4
Toca: `README.md`, `README.pt-BR.md`, `docs/`, `packages/brain-mcp/README.md`

# Task 6: README e docs em inglês com pt-BR ao lado

## Context

You are implementing part of a larger feature. Read this first:
- **Spec**: [`planning/100-brain-for-work/spec.md`](../../spec.md) — ALL requirements, technical decisions, patterns and standards. Follow it strictly; do not deviate. If reality contradicts the spec, STOP and follow the deviation protocol (do not improvise silently).
- **Emendas que valem por cima dela** (onde divergem, vale o #113): `planning/113-esteira-agentica/spec.md` › `## Emenda 1` e `## Emenda ao #100`; e o argumento de despacho da F5, cujos extras (itens 1–6, citados nas tasks como "item N do argumento") estão no comentário `[despacho] Extras da F5` do card #105; e as decisões do cofre de escopo `claude-brain#105` (#3952 a #3955 — leia com `mcp__brain__search_context`, `source: "decisao"`, query `claude-brain#105 F5`).
- This is phase **F5** of the epic #100 (card **#105**). Only the F5 parts of the spec are yours; the phase contract is the `<!-- gm:spec-ref -->` comment on card #105.

The code lives in this worktree, `/home/leo/pessoal/claude-brain-105-monorepo-e-plugins` — **its own git repository**; run every git command from inside it. Branch `feat/105-monorepo-e-plugins` (already checked out by `/gm-implement`); the PR goes to `dev`.

Regras desta fase que nenhuma task relaxa: o repo é **público** (`<WS>` = o `prefixo` do workspace de `~/.claude/brain-workspaces.json` que não é `pessoal`, como define a spec) — nenhum termo do consumidor privado entra em arquivo do repo (termos em `<WS>/claude/brain-referencia/2026-12-02/termos.txt`, só leitura, nunca copiados; em texto do repo use os marcadores `<WS>`/`<ID>` da spec). Índice vivo e instalação (`~/.claude/skills`, `~/.claude/hooks`, `<WS>/claude/brain-mcp`) são **só leitura**: testes com `BRAIN_DB` num snapshot temporário e `CLAUDE_HOME`/`CLAUDE_CONFIG_DIR` temporários. Nenhum teste chama `claude`, `codex`, `gh` de verdade nem a rede. Nunca `npm install`/`npm ci`. O `dist/` não é versionado: `npm run build` no pacote antes de medir.

This is task 6 of 7. As tasks de `Depende de:` já estão no código; outras desta onda correm ao mesmo tempo em outras worktrees e não estão aqui.

Premissas em que esta task se apoia (medidas no planejamento da F5, 02/12/2026):
- Hoje há `README.md` (pt-BR) na raiz e `docs/{esteira-gm,pack,peso,telemetria,workspace-e-obsidian}.md`, em pt-BR. `docs/esteira-gm.md` foi reescrito pela F4c do #113 para o fluxo conduzido.
- Os comandos que o README promete são os das tasks 1–3: `install.sh`/`install.ps1`, `brain install-mcp`, `brain index`, `brain doctor`, os plugins `brain` e `gm` (`/gm:esteira`, `/gm:triage`, `/gm:card`, `/gm:release`), e o legado `/esteira`, `/gm-triage`, `/gm-card`, `/gm-release`. A pergunta-demo e a decisão do exemplo estão em `examples/loja-exemplo` e em `packages/brain-mcp/scripts/golden-exemplo.json`.

## Scope

- Item 2 do argumento, ao pé da letra na ordem: `README.md` em inglês (o que é o Brain for Work na primeira tela; logo abaixo **"Install in one step: paste this into Claude Code"**, um bloco único que manda o Claude clonar o repo público, rodar o instalador, registrar o MCP `brain`, criar a config mínima no diretório de trabalho atual, indexar e rodar `brain doctor`, confirmando o que instalou, e que cita npm/marketplace como alternativa "when published"; depois uso em três exemplos curtos, configuração — pack, política, GPT opcional —, segurança e contribuição). Sem marketing vazio. `README.pt-BR.md` com o mesmo conteúdo.
- R5.6 e item 4 do argumento: `docs/{quickstart,configuration,pack,security,contributing}.md` + `.pt-BR.md` (o `pack.md` atual vira a versão pt-BR, e o inglês nasce ao lado; `security.md` documenta o que a tabela `uso` grava — parecer, item 6 — e o que nunca sai da máquina); `docs/gm-pipeline.md` (EN) resume a esteira nova (`esteira`, painel, portão, QA, paradas a–e); `docs/esteira-gm.md` fica em pt-BR e só ganha os caminhos novos. O quickstart leva da instalação à pergunta-demo no exemplo. `packages/brain-mcp/README.md` com os caminhos e comandos novos.
- Nenhum termo do consumidor privado; nenhum caminho da máquina do mantenedor.
- Fora do escopo: `CLAUDE.md` e `templates/` (task 7), traduzir skills (fora do épico), `docs/peso.md` e `docs/telemetria.md` (fora do épico; só caminho, se citarem `brain-mcp/`).

## Verification

- Command(s) that must pass: `node scripts/sem-dominio.mjs --termos <WS>/claude/brain-referencia/2026-12-02/termos.txt --permitir 'planning/**'` sai `0`; cada um dos 6 docs de R5.6 existe em `.md` e `.pt-BR.md`; os comandos do bloco do README são os mesmos que `scripts/prova-instalacao.mjs` roda (conferência lado a lado, registrada no resumo); todo link relativo dos docs aponta para arquivo que existe (`node -e` com a lista, no resumo).
- Acceptance criteria covered: R5.6.

## Completion Checklist

- [ ] Everything in scope implemented per the spec
- [ ] Verification command(s) green
- [ ] Code compiles; no unused imports/variables

## Workflow

1. Implement; run the checklist.
2. Present the summary: the verification result first, then a risk-ranked reading order — what deserves a careful look and why, not a changelog.
3. Flip the first line of this file to `✅ Status: Complete` — **before** the commit, so the `✅` goes in it.
4. Commit from inside the worktree, message ending with the trailers `Card: #105` and `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` — and put that commit to the human as a choice (*ação irreversível*), never as consent to be typed.
