❌ Status: Not Started
Onda: 1
Depende de: —
Toca: `examples/qa-bug/`

# Task 3: `examples/qa-bug` — app web mínimo com um bug semeado

## Context

You are implementing part of a larger feature. Read this first:
- **Spec**: [`planning/113-esteira-agentica/spec.md`](../../spec.md) — ALL requirements, technical decisions, patterns and standards. Follow it strictly; do not deviate. If reality contradicts the spec, STOP and follow the deviation protocol (do not improvise silently).
- **Emendas da fase**: [`planning/113-esteira-agentica/emendas/f3.md`](../../emendas/f3.md) — F3-3 diz por que o exemplo precisa ser verificável também sem navegador.
- **Card**: #118 (fase F3 do épico #113). O contrato da fase é o comentário `gm:spec-ref` do #118.

Seções que governam esta task: `### F3 — Critério de aceite e QA` (item `examples/qa-bug/`) e R5 (dados só de seed ou fixture, host local).

The code lives in the `claude-brain/` repository (this worktree); run every git command from its root. Work happens on the branch `feat/118-criterio-e-qa` (already checked out).

This is task 3 of 7. As tasks de `Depende de:` já estão no código; outras desta onda correm ao mesmo tempo em outras worktrees e não estão aqui.

## Scope

Um app web mínimo, sem dependência (Node puro, sobe em `127.0.0.1` numa porta livre), com seed próprio e um bug semeado de comportamento visível ao usuário, mais um arquivo de critérios de aceite em texto (um deles flagra o bug) e um README curto. O comportamento correto e o bug têm de ser observáveis tanto pela página quanto por uma requisição HTTP, para o teste de mutação rodar com ou sem navegador (Emenda F3-3). O repo é público: nada de dado de consumidor no exemplo.

**Fora do escopo**: o teste de mutação (task 7); os adaptadores (tasks 2 e 5).

## Verification

- O app sobe e desce sem processo órfão, e uma requisição local reproduz o bug: comando registrado no `README.md` do exemplo, rodado e verde
- Acceptance criteria covered: insumo do item "o app com bug dá `reprovado`" (fechado na task 7)

## Completion Checklist

- [ ] Everything in scope implemented per the spec
- [ ] Verification command(s) green
- [ ] Code compiles; no unused imports/variables

## Workflow

1. Implement; run the checklist.
2. Present the summary: the verification result first, then a risk-ranked reading order — what deserves a careful look and why, not a changelog.
3. Flip the first line of this file to `✅ Status: Complete` — **before** the commit, so the `✅` goes in it.
4. Commit from the repo root, message ending with the trailer `Card: #118` — and put that commit to the human as a choice (*ação irreversível*), never as consent to be typed.
