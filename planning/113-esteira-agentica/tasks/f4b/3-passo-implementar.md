❌ Status: Not Started
Onda: 1
Depende de: —
Toca: `skills/esteira/passos/implementar.md`

# Task 3: O passo `implementar`

## Context

You are implementing part of a larger feature. Read this first:
- **Spec**: [`planning/113-esteira-agentica/spec.md`](../../spec.md) — ALL requirements, technical decisions, patterns and standards. Follow it strictly; do not deviate. If reality contradicts the spec, STOP and follow the deviation protocol (do not improvise silently).
- **Emendas da fase**: [`planning/113-esteira-agentica/emendas/f4b.md`](../../emendas/f4b.md) — F4b-1 (I4) e F4b-3.
- **Card**: #120 (fase F4b do épico #113). O contrato da fase é o comentário `gm:spec-ref` do #120.

Seções que governam esta task: `### Protocolo de despacho`, R8 (uma task por dev agêntico, cada uma na sua worktree), R9, R11 e `### F4b — Skill esteira completa` (o passo leva "os protocolos de desvio").

Premissas medidas na quebra: `skills/_esteira/lib/ondas.mjs --conferir <task>` existe (o `gm-implement` hoje o chama pelo shim `gm-frente/ondas.mjs`, `skills/gm-implement/SKILL.md:242`).

The code lives in the `claude-brain` repository (this worktree); run every git command from its root. Work happens on the branch `feat/120-skill-esteira` (already checked out).

This is task 3 of 8. As tasks de `Depende de:` já estão no código; outras desta onda correm ao mesmo tempo em outras worktrees e não estão aqui.

## Scope

Escrever `skills/esteira/passos/implementar.md`: o roteiro de uma sessão despachada que executa **uma** task numa worktree, com o essencial de `skills/gm-implement/SKILL.md` (leia; ele ainda existe nesta onda): worktree e branch do card, ambiente na entrada, a task como único escopo, os protocolos de desvio (desvio da spec, fatiamento em `3a`/`3b` com o teto, emenda — e o que vira parada em modo task), a conferência do `Toca:` por `../../_esteira/lib/ondas.mjs --conferir` antes do commit, o commit e push na branch com a verificação verde, os achados fora do escopo que viram card pela `gm-triage` (não "fora de escopo" largado) e o fim da fila, que segue para `passo:entregar`. Leva o cabeçalho `## Política do workspace`, o `## Ambiente na entrada` e os três comuns, com o corpo copiado de `skills/_comum/` byte a byte; leva a frase `**S1 live in production** (⟨S1⟩)` que `scripts/politica-teste.mjs` confere hoje no `gm-implement`, e só marcadores entre os nove da política. Fecha pela Emenda F4b-3 (`PROXIMO: passo:implementar <próxima task>` ou `PROXIMO: passo:entregar …`).

A cerimônia não vai junto: a pergunta de commit ao humano vira decisão do despacho (`## Modo despachado`).

**Fora do escopo**: os outros passos, `skills/esteira/SKILL.md`, o carimbo e a remoção das skills antigas (tasks 7 e 8); `skills/gm-triage/` (task 6); o condutor (F4a).

## Verification

- `node scripts/skills-comum.mjs --check` sai `0`.
- `grep -c '\*\*S1 live in production\*\* (⟨S1⟩)' skills/esteira/passos/implementar.md` ≥ 1; a lista de marcadores `⟨…⟩` usados fora do bloco da política, todos entre os nove; `grep -c "gm-frente/ondas" …` dá `0`; `grep -n -- '--conferir' skills/_esteira/lib/ondas.mjs` — saídas no resumo.
- Acceptance criteria covered: R8 (uma task por sessão e worktree), R9, Emenda F4b-1 I4, F4b-3.

## Completion Checklist

- [ ] Everything in scope implemented per the spec
- [ ] Verification command(s) green
- [ ] Nenhum caminho para `skills/gm-*/` removida nem para shim

## Workflow

1. Implement; run the checklist.
2. Present the summary: the verification result first, then a risk-ranked reading order — what deserves a careful look and why, not a changelog.
3. Flip the first line of this file to `✅ Status: Complete` — **before** the commit, so the `✅` goes in it.
4. Commit from the worktree root, message ending with the trailer `Card: #120` — and put that commit to the human as a choice (*ação irreversível*), never as consent to be typed.
