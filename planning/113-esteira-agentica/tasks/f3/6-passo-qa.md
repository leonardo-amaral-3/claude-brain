❌ Status: Not Started
Onda: 2
Depende de: 1, 2
Toca: `skills/esteira/passos/qa.md`

# Task 6: O roteiro `skills/esteira/passos/qa.md`

## Context

You are implementing part of a larger feature. Read this first:
- **Spec**: [`planning/113-esteira-agentica/spec.md`](../../spec.md) — ALL requirements, technical decisions, patterns and standards. Follow it strictly; do not deviate. If reality contradicts the spec, STOP and follow the deviation protocol (do not improvise silently).
- **Emendas da fase**: [`planning/113-esteira-agentica/emendas/f3.md`](../../emendas/f3.md).
- **Card**: #118 (fase F3 do épico #113). O contrato da fase é o comentário `gm:spec-ref` do #118.

Seções que governam esta task: `### Protocolo de despacho` (o passo não é skill: é texto montado no prompt, e a sessão fecha com `PROXIMO: passo:<id>`, `PARADA caso=<a-e>:` ou `FIM:`), R5, R6, R9 (c), `### Evidência de QA, por repo` (mascaramento pelo papel `seguranca` antes de print em repo público) e `### F3 — Critério de aceite e QA`.

The code lives in the `claude-brain/` repository (this worktree); run every git command from its root. Work happens on the branch `feat/118-criterio-e-qa` (already checked out).

This is task 6 of 7. As tasks de `Depende de:` já estão no código; outras desta onda correm ao mesmo tempo em outras worktrees e não estão aqui.

## Scope

O roteiro do passo `qa`, curto, para uma sessão despachada: listar os critérios pela tool `criterio`, rodar o `skills/_esteira/qa/qa.mjs` da task 2, transicionar cada critério com a evidência que ele devolve, o pulo só com `fala_id` de origem humana (o agente nunca pula), o que vira `PARADA caso=c`, e a linha final do protocolo. Use os nomes e as opções exatamente como as tasks 1 e 2 os deixaram no código.

**Fora do escopo**: os outros passos e o `skills/esteira/SKILL.md` (F4b); o carimbo dos blocos comuns (`scripts/skills-comum.mjs`, F4b); o hook de falas (F2).

## Verification

- `node scripts/skills-comum.mjs --check` sai `0` (o passo novo não pode quebrar o carimbo existente)
- Todo comando, opção e nome de tool citado no passo existe no código: conferido por `grep` contra `skills/_esteira/qa/` e `brain-mcp/src/criterio.ts`, saída colada no resumo
- Acceptance criteria covered: R5 e R6 (o roteiro que os aplica)

## Completion Checklist

- [ ] Everything in scope implemented per the spec
- [ ] Verification command(s) green
- [ ] Code compiles; no unused imports/variables

## Workflow

1. Implement; run the checklist.
2. Present the summary: the verification result first, then a risk-ranked reading order — what deserves a careful look and why, not a changelog.
3. Flip the first line of this file to `✅ Status: Complete` — **before** the commit, so the `✅` goes in it.
4. Commit from the repo root, message ending with the trailer `Card: #118` — and put that commit to the human as a choice (*ação irreversível*), never as consent to be typed.
