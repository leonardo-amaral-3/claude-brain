❌ Status: Not Started
Onda: 1
Depende de: —
Toca: `skills/esteira/passos/especificar.md`

# Task 1: O passo `especificar`

## Context

You are implementing part of a larger feature. Read this first:
- **Spec**: [`planning/113-esteira-agentica/spec.md`](../../spec.md) — ALL requirements, technical decisions, patterns and standards. Follow it strictly; do not deviate. If reality contradicts the spec, STOP and follow the deviation protocol (do not improvise silently).
- **Emendas da fase**: [`planning/113-esteira-agentica/emendas/f4b.md`](../../emendas/f4b.md) — F4b-3 governa o fechamento do passo.
- **Card**: #120 (fase F4b do épico #113). O contrato da fase é o comentário `gm:spec-ref` do #120.

Seções que governam esta task: `### Protocolo de despacho`, `### Papel` (etapas `spec-feature` e `spec-correcao`), `### Rodada e parecer` (gravação na spec: no card), `### Critério`, R2, R4, R9, R11 e `### F4b — Skill esteira completa` (o passo leva "premissas medidas, crítica adversarial e sensível").

Premissas medidas na quebra (resumo do plano, no comentário do #120): `skills/_esteira/painel.mjs <etapa> --card <repo>#<n> --artefato <p> [--sensivel sim|nao]` existe, com as etapas `spec-feature` e `spec-correcao`; `skills/_esteira/lib/sensivel.mjs` tem `--categorias --spec` e `--consultar`; a tool `criterio` do MCP tem `registrar`, `transicionar` e `listar` (`brain-mcp/src/criterio.ts`).

The code lives in the `claude-brain` repository (this worktree); run every git command from its root. Work happens on the branch `feat/120-skill-esteira` (already checked out).

This is task 1 of 8. As tasks de `Depende de:` já estão no código; outras desta onda correm ao mesmo tempo em outras worktrees e não estão aqui.

## Scope

Escrever `skills/esteira/passos/especificar.md`: o roteiro de uma sessão despachada que leva um card de Backlog à spec aprovada, com o essencial de `skills/gm-spec/SKILL.md`, `skills/gm-prd/SKILL.md` e `skills/gm-explore/SKILL.md` (leia os três; eles ainda existem nesta onda). Leva: explorar pelo cérebro antes do código; premissas medidas (`## Premissas medidas`, cada linha com prova e resultado); crítica adversarial pelo painel (`painel.mjs spec-feature` ou `spec-correcao`, com `--sensivel` decidido pelo `sensivel.mjs`, não pelo julgamento da sessão); o fatiamento em fases de um épico; o registro dos critérios com a tool `criterio` quando a spec fecha (R4). Mantém a política: o cabeçalho `## Política do workspace` e os três cabeçalhos comuns (`## Como perguntar e como aprovar`, `## Convenções de saída`, `## Modo despachado`), com o corpo copiado de `skills/_comum/` byte a byte (a task 7 passa o carimbo a cuidar deles). Leva, ao pé da letra, as frases que `scripts/politica-teste.mjs` e `scripts/gm-spec-sensivel-teste.mjs` conferem hoje no `gm-spec` (`sensivel.mjs" --categorias --spec <path>`, `touches any of the ⟨categorias sensíveis⟩`, a linha do template `[query/checagem que prova que funcionou…` com `toca uma das ⟨categorias sensíveis⟩ (Fase 4)`), e só marcadores entre os nove da política. Caminhos de script relativos ao passo: `../../_esteira/…`. Fecha pela Emenda F4b-3 (`PROXIMO: passo:planejar …`, `PARADA caso=<a-e>: …` ou `FIM: …`).

A cerimônia não vai junto: nada de PRD separado, tech-spec, perguntas ao humano fora dos casos da R9.

**Fora do escopo**: os outros passos, `skills/esteira/SKILL.md`, o carimbo (`scripts/skills-comum.mjs`) e a remoção das skills antigas (tasks 7 e 8); `skills/esteira/passos/qa.md` (F3, não reescreva).

## Verification

- `node scripts/skills-comum.mjs --check` sai `0` (o passo ainda não é alvo do carimbo; não pode quebrar o resto).
- `grep -c` de cada frase conferida pelos testes, colada no resumo: `sensivel.mjs" --categorias --spec <path>`, `touches any of the ⟨categorias sensíveis⟩`, `toca uma das ⟨categorias sensíveis⟩ (Fase 4)`; e a lista de marcadores `⟨…⟩` usados fora do bloco da política, todos entre os nove.
- Todo script, opção e tool citados existem: `grep` contra `skills/_esteira/painel.mjs`, `skills/_esteira/lib/sensivel.mjs` e `brain-mcp/src/criterio.ts`, saída no resumo.
- Acceptance criteria covered: R2 (etapas de spec), R4 (registro dos critérios), R9 (só as paradas da lista), Emenda F4b-3.

## Completion Checklist

- [ ] Everything in scope implemented per the spec
- [ ] Verification command(s) green
- [ ] Nenhum caminho para `skills/gm-*/` removida nem para shim

## Workflow

1. Implement; run the checklist.
2. Present the summary: the verification result first, then a risk-ranked reading order — what deserves a careful look and why, not a changelog.
3. Flip the first line of this file to `✅ Status: Complete` — **before** the commit, so the `✅` goes in it.
4. Commit from the worktree root, message ending with the trailer `Card: #120` — and put that commit to the human as a choice (*ação irreversível*), never as consent to be typed.
