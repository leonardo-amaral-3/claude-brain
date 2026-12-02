❌ Status: Not Started
Onda: 2
Depende de: 1, 2, 3
Toca: `skills/_esteira/lib/merge-dev.mjs`, `scripts/gm-ship-merge-teste.mjs`

# Task 5: `merge-dev.mjs` revalida pelo portão, com transição

## Context

You are implementing part of a larger feature. Read this first:
- **Spec**: [`planning/113-esteira-agentica/spec.md`](../../spec.md) — ALL requirements, technical decisions, patterns and standards. Follow it strictly; do not deviate. If reality contradicts the spec, STOP and follow the deviation protocol (do not improvise silently). Sections for this phase: `### F2 — Portão de achados`, `## Contratos`, `## Partição de arquivos` › F2, R3, R5, R6, R11.
- **Emendas da F2**: [`planning/113-esteira-agentica/emendas/f2.md`](../../emendas/f2.md) — E1 a E4 bind this task as much as the spec.
- **Card**: #117 (fase F2 do épico #113). The phase contract is the `gm:spec-ref` comment on #117. Commits carry `Card: #117`, never the epic's number.

The code lives in the `claude-brain` repository (this worktree) — **its own git repository**; run every git command from inside it. Work happens on the feature branch named in the spec's `## Execution` (already checked out by `/gm-implement`).

This is task 5 of 7. As tasks de `Depende de:` já estão no código; outras desta onda correm ao mesmo tempo em outras worktrees e não estão aqui.

Premissas medidas em que esta task se apoia (comentário `[despacho]` do plano de tasks no #117): P7 (o filtro `AUTORES_G4` e o `lerG4` atual são o ponto de partida) e P9.

**Repo público; instalação e `~/.claude` só leitura.** Nada de nome, caminho ou conteúdo de consumidor privado. Testes rodam num diretório temporário e nunca chamam `gh`, `claude`, `codex` nem a rede. Mexa só nos arquivos de `Toca:`.

## Scope

- `skills/_esteira/lib/merge-dev.mjs`: a condição `g4` passa a usar as tasks 1–3 quando a PR tem algum `gm:parecer` — autor permitido, pareceres `ok` da etapa `codigo` no head, tratamento do R3 e QA (E2, com `--criterios` opcional na CLI). PR sem nenhum `gm:parecer` segue a regra antiga, inclusive o `lerG4` de hoje (transição até a F4c).
- A forma da saída (`{pode, head, condicoes, falhas, acao}`) e as `ACOES` não mudam; uma condição nova, se houver, entra em `condicoes` e `falhas` com nome estável. O shim `skills/gm-ship/merge-dev.mjs` continua funcionando sem edição.
- `scripts/gm-ship-merge-teste.mjs`: os cenários de merge da `### F2` que passam pelo `merge-dev` (parecer `falhou`, achado sem tratamento, autor não permitido, pulo sem fala) e o fluxo antigo de ponta a ponta. A agregação dos outros testes é da task 7.

## Verification

- Command(s) that must pass: `node scripts/gm-ship-merge-teste.mjs` (código 0, todos os cenários antigos intactos e os novos), mais `node scripts/esteira-lib-teste.mjs` e `node scripts/gm-frente-teste.mjs` (o `CLAUDE.md` manda os três para `skills/_esteira/lib/`).
- Acceptance criteria covered: R3 e R6 no merge; a transição da `### F2`.

## Completion Checklist

- [ ] Everything in scope implemented per the spec
- [ ] Verification command(s) green
- [ ] Code compiles; no unused imports/variables

## Workflow

1. Implement; run the checklist.
2. Present the summary: the verification result first, then a risk-ranked reading order — what deserves a careful look and why, not a changelog.
3. Flip the first line of this file to `✅ Status: Complete` — **before** the commit, so the `✅` goes in it.
4. Commit from inside the repo, message ending with the trailer `Card: #117` — and put that commit to the human as a choice (*ação irreversível*), never as consent to be typed.
