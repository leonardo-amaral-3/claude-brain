❌ Status: Not Started
Onda: 2
Depende de: 1
Toca: `brain-mcp/src/grafo.ts`, `brain-mcp/scripts/memoria-teste.mjs`

# Task 2: Resolução qualificada no grafo

## Context

You are implementing part of a larger feature. Read this first:
- **Spec**: [`planning/100-brain-for-work/spec.md`](../../spec.md) — ALL requirements, technical decisions, patterns and standards. Follow it strictly; do not deviate. If reality contradicts the spec, STOP and follow the deviation protocol (do not improvise silently).
- **Card**: #103 (fase F3 do épico #100). O contrato da fase é o comentário `gm:spec-ref` do #103.

The code lives in the `claude-brain/` repository (this worktree, `/home/leo/pessoal/claude-brain-103-destino-dos-dados`) — **its own git repository**; run every git command from inside it. Work happens on the feature branch named in the spec's `## Execution` (`feat/103-destino-dos-dados`, already checked out by `/gm-implement`).

This is task 2 of 4. As tasks de `Depende de:` já estão no código; outras desta onda correm ao mesmo tempo em outras worktrees e não estão aqui.

Premissas medidas em que esta task se apoia (resumo do `/gm-plan-tasks` da F3, comentário `[despacho]` no #103):
- `Grafo.resolver` (`grafo.ts:385-405`) extrai o primeiro número de 3 a 5 dígitos e faz `LIKE '%#<n>'`:
  hoje `repo#n` e `owner/repo#n` caem em todos os repos com esse número.
- A chave do card/PR no grafo é `<tipo>:<repo curto>#<n>`, sem owner (`grafo.ts:209`).
- `brain-mcp/scripts/memoria-teste.mjs` existe (task 1), com a estrutura a estender.

**Repo público:** os comentários trocados usam só os exemplos fictícios da spec (`#214`,
`estornoParcial.ts`, `loja-api`); nenhum termo do consumidor privado.

## Scope

- `### F3 — Destino dos dados`, o item `grafo.ts`: a forma qualificada de `resolver` e os comentários
  de `:4,8,184,384`. R3.5, só a parte do grafo (a ligação feita pelo `lembrar` é da task 3).
- Caso de `memoria-teste.mjs` de `## Plano de testes` › F3: `grafo.resolver` qualificado num banco
  temporário com `card:a#7` e `card:b#7` (as duas formas, e a forma não qualificada sem regressão).

**Fora desta task:** `memoria.ts`, `tools.ts`, `descricoes.ts`.

## Verification

- Command(s) that must pass (de `brain-mcp/`): `npx tsc -p tsconfig.json --noEmit`, `npm run build` (na
  worktree) e `node scripts/memoria-teste.mjs`.
- Acceptance criteria covered: R3.5 (resolução).

## Completion Checklist

- [ ] Everything in scope implemented per the spec
- [ ] Verification command(s) green
- [ ] Code compiles; no unused imports/variables

## Workflow

1. Implement; run the checklist.
2. Present the summary: the verification result first, then a risk-ranked reading order — what deserves a careful look and why, not a changelog.
3. Flip the first line of this file to `✅ Status: Complete` — **before** the commit, so the `✅` goes in it.
4. Commit from inside `claude-brain/`, message ending with the trailer `Card: #103` — and put that commit to the human as a choice (*ação irreversível*), never as consent to be typed.
