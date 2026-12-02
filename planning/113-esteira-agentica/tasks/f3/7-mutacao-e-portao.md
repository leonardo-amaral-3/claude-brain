❌ Status: Not Started
Onda: 3
Depende de: 1, 2, 3, 4, 5, 6
Toca: `scripts/qa-teste/mutacao.mjs`

# Task 7: Teste de mutação do QA e o portão inteiro da fase

## Context

You are implementing part of a larger feature. Read this first:
- **Spec**: [`planning/113-esteira-agentica/spec.md`](../../spec.md) — ALL requirements, technical decisions, patterns and standards. Follow it strictly; do not deviate. If reality contradicts the spec, STOP and follow the deviation protocol (do not improvise silently).
- **Emendas da fase**: [`planning/113-esteira-agentica/emendas/f3.md`](../../emendas/f3.md) — F3-3 diz por qual caminho a mutação roda sem navegador.
- **Card**: #118 (fase F3 do épico #113). O contrato da fase é o comentário `gm:spec-ref` do #118.

Seções que governam esta task: `### F3 — Critério de aceite e QA` (os itens `examples/qa-bug/` e `scripts/qa-teste.mjs`), R4, R5, `## Plano de testes` e o `CLAUDE.md` do repo, `## A esteira`, itens 2 e 3.

The code lives in the `claude-brain/` repository (this worktree); run every git command from its root. Work happens on the branch `feat/118-criterio-e-qa` (already checked out).

This is task 7 of 7. As tasks de `Depende de:` já estão no código.

## Scope

`scripts/qa-teste/mutacao.mjs`: sobe o `examples/qa-bug`, roda o QA da task 2 sobre os critérios do exemplo e exige `reprovado` no critério que flagra o bug, com evidência gravada num workspace temporário e o critério transicionado pelo `criterio.ts` num banco temporário. Com o Playwright resolvível, roda também pelo `web-url`; sem ele, diz que pulou essa perna e por quê (Emenda F3-3). Depois, roda o portão inteiro da fase e confere que a soma cobre a lista do item `scripts/qa-teste.mjs` da spec.

Bug achado em código de outra task: corrija no arquivo dela só se for o mínimo e diga no resumo; maior que isso, PARADA com a saída que prova.

**Fora do escopo**: navegador real (Validação em Dev).

## Verification

- `node scripts/qa-teste.mjs` sai `0`, com os módulos `criterio`, `nucleo`, `tool`, `adaptadores` e `mutacao`
- `cd brain-mcp && npm run build`, `npm run smoke` e `npm run eval -- --base origin/dev` nas condições da task 4: delta `+0.000`, "Nenhum caso mudou de posição"
- `node scripts/skills-comum.mjs --check` sai `0`
- Acceptance criteria covered: R4 e R5 inteiros, mais "o app com bug dá `reprovado`"

## Completion Checklist

- [ ] Everything in scope implemented per the spec
- [ ] Verification command(s) green
- [ ] Code compiles; no unused imports/variables

## Workflow

1. Implement; run the checklist.
2. Present the summary: the verification result first, then a risk-ranked reading order — what deserves a careful look and why, not a changelog.
3. Flip the first line of this file to `✅ Status: Complete` — **before** the commit, so the `✅` goes in it.
4. Commit from the repo root, message ending with the trailer `Card: #118` — and put that commit to the human as a choice (*ação irreversível*), never as consent to be typed.
