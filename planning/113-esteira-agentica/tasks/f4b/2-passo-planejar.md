❌ Status: Not Started
Onda: 1
Depende de: —
Toca: `skills/esteira/passos/planejar.md`

# Task 2: O passo `planejar`

## Context

You are implementing part of a larger feature. Read this first:
- **Spec**: [`planning/113-esteira-agentica/spec.md`](../../spec.md) — ALL requirements, technical decisions, patterns and standards. Follow it strictly; do not deviate. If reality contradicts the spec, STOP and follow the deviation protocol (do not improvise silently).
- **Emendas da fase**: [`planning/113-esteira-agentica/emendas/f4b.md`](../../emendas/f4b.md) — F4b-1 (I4) e F4b-3.
- **Card**: #120 (fase F4b do épico #113). O contrato da fase é o comentário `gm:spec-ref` do #120.

Seções que governam esta task: `### Protocolo de despacho`, `### Papel` (etapa `plano`: `arquiteto` e `dev-dominio`), R2, R8 (tasks de uma onda em paralelo, uma por dev agêntico) e `### F4b — Skill esteira completa` (o passo leva "ondas e `Toca:` disjunto").

Premissas medidas na quebra: `skills/_esteira/lib/ondas.mjs --validar <pasta de tasks>` existe e sai `0` numa pasta válida (provado sobre `tasks/f3`); `painel.mjs` aceita a etapa `plano`.

The code lives in the `claude-brain` repository (this worktree); run every git command from its root. Work happens on the branch `feat/120-skill-esteira` (already checked out).

This is task 2 of 8. As tasks de `Depende de:` já estão no código; outras desta onda correm ao mesmo tempo em outras worktrees e não estão aqui.

## Scope

Escrever `skills/esteira/passos/planejar.md`: o roteiro de uma sessão despachada que quebra a spec (ou a fase promovida de um épico) em tasks, com o essencial de `skills/gm-plan-tasks/SKILL.md` (leia; ele ainda existe nesta onda): o formato das 4 primeiras linhas (`Status`, `Onda`, `Depende de`, `Toca`), a *Regra das ondas*, o teto de 6–8 tasks por card, a task como prompt autossuficiente que aponta para a spec sem duplicá-la, premissas medidas para contrato aprovado sem a seção, o espelho `<!-- gm:tasks -->` no card, a validação por `../../_esteira/lib/ondas.mjs --validar` (nunca pelo shim de `gm-frente`), e o painel `plano` sobre a pasta de tasks antes de fechar. Leva os três cabeçalhos comuns com o corpo copiado de `skills/_comum/convencoes.md` byte a byte. Fecha pela Emenda F4b-3 (`PROXIMO: passo:implementar …`).

A cerimônia não vai junto: a proposta ao humano por `AskUserQuestion` vira decisão do despacho (o plano é artefato do próprio card, `## Modo despachado`).

**Fora do escopo**: os outros passos, `skills/esteira/SKILL.md`, o carimbo e a remoção das skills antigas (tasks 7 e 8); `skills/_esteira/lib/ondas.mjs` (F4a).

## Verification

- `node scripts/skills-comum.mjs --check` sai `0`.
- Todo script e opção citados existem: `grep -n -- '--validar' skills/_esteira/lib/ondas.mjs` e `grep -n "plano" skills/_esteira/painel.mjs`, saída no resumo; `grep -c "gm-frente/ondas" skills/esteira/passos/planejar.md` dá `0`.
- Acceptance criteria covered: R2 (etapa `plano`), R8 (ondas para devs em paralelo), Emenda F4b-1 I4, F4b-3.

## Completion Checklist

- [ ] Everything in scope implemented per the spec
- [ ] Verification command(s) green
- [ ] Nenhum caminho para `skills/gm-*/` removida nem para shim

## Workflow

1. Implement; run the checklist.
2. Present the summary: the verification result first, then a risk-ranked reading order — what deserves a careful look and why, not a changelog.
3. Flip the first line of this file to `✅ Status: Complete` — **before** the commit, so the `✅` goes in it.
4. Commit from the worktree root, message ending with the trailer `Card: #120` — and put that commit to the human as a choice (*ação irreversível*), never as consent to be typed.
