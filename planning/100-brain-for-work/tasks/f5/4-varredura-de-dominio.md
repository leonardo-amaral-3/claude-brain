❌ Status: Not Started
Onda: 2
Depende de: 1
Toca: `scripts/sem-dominio.mjs`, `scripts/sem-dominio-teste.mjs`, `packages/brain-mcp/scripts/golden.json`, `packages/brain-mcp/scripts/smoke.mjs`, `packages/brain-mcp/scripts/eval.mjs`, `packages/brain-mcp/scripts/painel-prova-teste.mjs`, `packages/brain-mcp/scripts/fixtures/telemetria/prova/`, `packages/brain-mcp/src/vigia.ts`, `plugins/brain/hooks/brain-contexto.js`, `plugins/brain/hooks/custo-contexto.js`, `plugins/brain/hooks/obsidian-diario-titulo.js`, `plugins/brain/skills/diario/SKILL.md`, `plugins/brain/skills/mapear/SKILL.md`, `plugins/gm/skills/_papeis/seguranca.md`, `plugins/gm/skills/triage/jev-triagem.mjs`, `scripts/gm-ship-merge-teste.mjs`, `scripts/gm-spec-sensivel-teste.mjs`, `scripts/gm-triage-jev-teste.mjs`, `scripts/brain-contexto-teste.mjs`, `docs/workspace-e-obsidian.md`, `templates/mapas-README.md`, `.github/workflows/portao.yml`, `CLAUDE.md`, `sync.sh`, `sync.ps1`

# Task 4: Varredura de domínio — `sem-dominio.mjs` e os termos fora de `planning/`

## Context

You are implementing part of a larger feature. Read this first:
- **Spec**: [`planning/100-brain-for-work/spec.md`](../../spec.md) — ALL requirements, technical decisions, patterns and standards. Follow it strictly; do not deviate. If reality contradicts the spec, STOP and follow the deviation protocol (do not improvise silently).
- **Emendas que valem por cima dela** (onde divergem, vale o #113): `planning/113-esteira-agentica/spec.md` › `## Emenda 1` e `## Emenda ao #100`; e o argumento de despacho da F5, cujos extras (itens 1–6, citados nas tasks como "item N do argumento") estão no comentário `[despacho] Extras da F5` do card #105; e as decisões do cofre de escopo `claude-brain#105` (#3952 a #3955 — leia com `mcp__brain__search_context`, `source: "decisao"`, query `claude-brain#105 F5`).
- This is phase **F5** of the epic #100 (card **#105**). Only the F5 parts of the spec are yours; the phase contract is the `<!-- gm:spec-ref -->` comment on card #105.

The code lives in this worktree, `/home/leo/pessoal/claude-brain-105-monorepo-e-plugins` — **its own git repository**; run every git command from inside it. Branch `feat/105-monorepo-e-plugins` (already checked out by `/gm-implement`); the PR goes to `dev`.

Regras desta fase que nenhuma task relaxa: o repo é **público** (`<WS>` = o `prefixo` do workspace de `~/.claude/brain-workspaces.json` que não é `pessoal`, como define a spec) — nenhum termo do consumidor privado entra em arquivo do repo (termos em `<WS>/claude/brain-referencia/2026-12-02/termos.txt`, só leitura, nunca copiados; em texto do repo use os marcadores `<WS>`/`<ID>` da spec). Índice vivo e instalação (`~/.claude/skills`, `~/.claude/hooks`, `<WS>/claude/brain-mcp`) são **só leitura**: testes com `BRAIN_DB` num snapshot temporário e `CLAUDE_HOME`/`CLAUDE_CONFIG_DIR` temporários. Nenhum teste chama `claude`, `codex`, `gh` de verdade nem a rede. Nunca `npm install`/`npm ci`. O `dist/` não é versionado: `npm run build` no pacote antes de medir.

This is task 4 of 7. As tasks de `Depende de:` já estão no código; outras desta onda correm ao mesmo tempo em outras worktrees e não estão aqui.

Premissas em que esta task se apoia (medidas no planejamento da F5, 02/12/2026, contra `a83b2bf`, com os caminhos de antes da task 1):
- `termos.txt` tem 27 termos, 4 deles com 3–4 letras. Por substring, 33 arquivos fora de `planning/` casam; 13 são falsos positivos (licença `Apache-2.0` no `package-lock.json`, `lerPasta`, `executarPassos`, `copiarPasta`, `capacidade`, `pastaPack`, `mapaCarrega`, um hash de `integrity`). Por palavra inteira — fronteira = não-letra/não-dígito, camelCase e `_` quebrados antes, plural `s` aceito, sem caixa e sem acento — sobram 20, todos reais: `golden.json` (31 linhas), `brain-contexto.js` (9), `gm-triage-jev-teste.mjs` (5), `obsidian-diario-titulo.js` (4), `CLAUDE.md` (3), `docs/workspace-e-obsidian.md` (3), 2 cada em `vigia.ts`, `painel-prova-teste.mjs`, `fixtures/telemetria/prova/chunks.json`, `gm-ship-merge-teste.mjs`, `gm-spec-sensivel-teste.mjs`, `templates/mapas-README.md`, e 1 cada em `smoke.mjs`, `fixtures/telemetria/prova/eventos.jsonl`, `custo-contexto.js`, `.github/workflows/portao.yml`, `_papeis/seguranca.md`, `diario/SKILL.md`, `mapear/SKILL.md`, `jev-triagem.mjs`. A regra de casamento é a decisão #3952.
- `eval.mjs:711` usa `scripts/golden.json` sem `BRAIN_GOLDEN`; `smoke.mjs:14-29` já aceita `BRAIN_SMOKE_CASOS`. A pasta `<WS>/claude/brain-for-work-privado/` ainda não existe.

## Scope

- `scripts/sem-dominio.mjs` como em `### F5 — Estrutura alvo e empacotamento` (`--termos`, `--permitir`, `--github`, códigos `0/1/2`), com a regra de casamento da #3952; `--github` só lê (`gh api`), e o teste o roda com `gh-falso.mjs`. `scripts/sem-dominio-teste.mjs` (novo) com termos fictícios: acerto, falso positivo de substring que não casa, camelCase que casa, acento e caixa, arquivo de termos ausente/vazio → 2, `--permitir`.
- R5.7: sai do repo, para `<WS>/claude/brain-for-work-privado/` (cópia conferida por hash, depois `git rm`): `golden.json` e as consultas de domínio do smoke (`smoke-casos.json`); `purgar.txt` nessa pasta recebe os caminhos (formato de entrada do `filter-repo`; a task 7 acrescenta `planning/`). `smoke.mjs` passa a ter padrão sem domínio; `eval.mjs` sem `BRAIN_GOLDEN` e sem `golden.json` sai `2` dizendo o que falta.
- Nos outros arquivos de `Toca:`, troque cada termo por equivalente fictício (loja: `loja-api`, `#214`, `estornoParcial.ts`, `precificacao`) ou genérico, mantendo os testes verdes. `CLAUDE.md`: só as linhas com termo viram genéricas; se um fato da máquina do mantenedor não couber genérico, ele vai para um `CLAUDE.privado.md` local montado pelo `sync push`, como já se faz com `workspaces/pessoal/` (e só então `sync.*` mudam).
- Fora do escopo: `planning/` (task 7 — até lá, a varredura roda com `--permitir 'planning/**'`); docs novos (task 6); `CLAUDE.md` › gates novos (task 7).

## Verification

- Command(s) that must pass: `node scripts/sem-dominio-teste.mjs`; `node scripts/sem-dominio.mjs --termos <WS>/claude/brain-referencia/2026-12-02/termos.txt --permitir 'planning/**'` sai `0`; os testes tocados (`gm-ship-merge-teste`, `gm-spec-sensivel-teste`, `gm-triage-jev-teste`, `brain-contexto-teste`, `painel-prova-teste`, `config-efetiva-teste`, `sync-teste` se `sync.*` mudou) verdes; em `packages/brain-mcp/`: `npm run build`, `BRAIN_SMOKE_CASOS=<WS>/claude/brain-for-work-privado/smoke-casos.json npm run smoke` e `BRAIN_GOLDEN=<WS>/claude/brain-for-work-privado/golden.json npm run eval -- --base origin/dev` (snapshot e config temporários com o `pack`) com código `0` e "Nenhum caso mudou de posição."; `npm run eval:exemplo` sai `0`; `sha256sum` das cópias igual ao do `git show HEAD~:<caminho>`.
- Acceptance criteria covered: R5.7 (parte fora de `planning/`), E1.

## Completion Checklist

- [ ] Everything in scope implemented per the spec
- [ ] Verification command(s) green
- [ ] Code compiles; no unused imports/variables

## Workflow

1. Implement; run the checklist.
2. Present the summary: the verification result first, then a risk-ranked reading order — what deserves a careful look and why, not a changelog.
3. Flip the first line of this file to `✅ Status: Complete` — **before** the commit, so the `✅` goes in it.
4. Commit from inside the worktree, message ending with the trailers `Card: #105` and `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` — and put that commit to the human as a choice (*ação irreversível*), never as consent to be typed.
