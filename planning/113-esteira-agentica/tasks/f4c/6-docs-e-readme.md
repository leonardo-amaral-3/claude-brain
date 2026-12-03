❌ Status: Not Started
Onda: 3
Depende de: 2, 4
Toca: `docs/esteira-gm.md`, `README.md`

# Task 6: `docs/esteira-gm.md` reescrito e o `README.md`

## Context

You are implementing part of a larger feature. Read this first:
- **Spec**: [`planning/113-esteira-agentica/spec.md`](../../spec.md) — ALL requirements, technical decisions, patterns and standards. Follow it strictly; do not deviate. If reality contradicts the spec, STOP and follow the deviation protocol (do not improvise silently).
- **Emendas da fase**: [`planning/113-esteira-agentica/emendas/f4c.md`](../../emendas/f4c.md) — F4c-1, F4c-2 e F4c-5.
- **Card**: #121 (fase F4c do épico #113). O contrato da fase é o comentário `gm:spec-ref` do #121; os achados do G4 da F4b promovidos a esta fase estão nos comentários `[despacho]` do mesmo card.

Seções que governam esta task: a spec inteira como fonte do fluxo novo — `## Fases`, R1 a R11, `## Contratos`, `### F0` a `### F4c`, `## Rollback` e `## Technical Decisions` — mais `## Emenda ao #100` (as 4 entradas publicadas).

Premissas medidas na quebra (resumo do plano, no comentário `[despacho]` do #121): P1, P14 (`docs/esteira-gm.md` tem 521 linhas e descreve as estações antigas, o `/gm-frente`, `disable-model-invocation` e o pedido de comando ao humano; `README.md:249` lista `/gm-frente`).

The code lives in the `claude-brain` repository (this worktree); run every git command from its root. Work happens on the branch `feat/121-regras-e-ensaio` (already checked out). O repo é **público**: nada de nome, caminho, card ou conteúdo de consumidor privado em arquivo, commit ou comentário. Nenhum teste chama `claude`, `codex`, `gh` ou a rede de verdade, nem escreve em `~/.claude/` ou na instalação viva: use os falsos do repo e um `CLAUDE_CONFIG_DIR` temporário.

This is task 6 of 7. As tasks de `Depende de:` já estão no código; outras desta onda correm ao mesmo tempo em outras worktrees e não estão aqui.

## Scope

Reescrever `docs/esteira-gm.md` em pt-BR para o fluxo novo: o humano passa contexto e o Claude conduz pela `esteira` (4 entradas: `esteira`, `gm-triage`, `gm-card`, `gm-release`); os passos (`especificar`, `planejar`, `implementar`, `qa`, `entregar`), cada um na sua sessão pelo protocolo de despacho; o condutor (frentes e tasks em paralelo, vagas, orçamento em sessões, retomada); o painel de papéis (por etapa e sob demanda, GPT opcional e isolado); o portão de achados e os tratamentos; critério de aceite e QA com evidência; as paradas a–e com `gm:parada`; o resumo por etapa no card; a instalação por manifesto e o `--remover-antigas`; o rollback. Mantém as âncoras que outros arquivos citam (`## O caminho`, `## Uma worktree por card`, `## Como as skills perguntam`; confira com `git grep -n "esteira-gm.md"`) ou ajusta quem as cita dentro do `Toca:`. O `README.md` sai das skills removidas e do `/gm-frente` e aponta para o doc.

**Fora do escopo**: os outros `docs/*.md` (se citarem skill removida por caminho, entram no resumo como pendência), `CLAUDE.md` (task 3).

## Verification

- `git grep -nE "gm-frente|gm-spec\b|gm-plan-tasks|gm-implement|gm-ship|gm-correcao|gm-hotfix|disable-model-invocation" -- docs/esteira-gm.md README.md` só mostra menção histórica explícita ("saiu no #113") ou o `gm-release`.
- Toda seção de `esteira-gm.md` citada em `git grep -n "esteira-gm.md"` existe no doc novo (laço de conferência colado no resumo).
- Sai `0`: `node scripts/skills-comum.mjs --check` (as skills citam o doc pela seção `## Como as skills perguntam`).
- Acceptance criteria covered: `### F4c` (docs reescritos para o fluxo novo).

## Completion Checklist

- [ ] Everything in scope implemented per the spec
- [ ] Verification command(s) green
- [ ] Only the files in `Toca:` changed; code compiles; no unused imports/variables

## Workflow

1. Implement; run the checklist.
2. Present the summary: the verification result first, then a risk-ranked reading order — what deserves a careful look and why, not a changelog.
3. Flip the first line of this file to `✅ Status: Complete` — **before** the commit, so the `✅` goes in it.
4. Commit from the worktree root, message ending with the trailer `Card: #121` — and put that commit to the human as a choice (*ação irreversível*), never as consent to be typed.
