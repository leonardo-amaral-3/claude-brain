❌ Status: Not Started
Onda: 1
Depende de: —
Toca: `skills/_esteira/lib/vagas.mjs`, `scripts/vagas-teste.mjs`

# Task 1: Semáforo global de vagas entre processos

## Context

You are implementing part of a larger feature. Read this first:
- **Spec**: [`planning/113-esteira-agentica/spec.md`](../../spec.md) — ALL requirements, technical decisions, patterns and standards. Follow it strictly; do not deviate. If reality contradicts the spec, STOP and follow the deviation protocol (do not improvise silently). Sections for this phase: `### F4a — Condutor`, `## Contratos` (above all `### Protocolo de despacho` and `### Config`), `## Partição de arquivos` › F4a, R8, R9 (d), R10.
- **Emendas da F4a**: [`planning/113-esteira-agentica/emendas/f4a.md`](../../emendas/f4a.md) — E1 a E5 bind this task as much as the spec.
- **Card**: #119 (fase F4a do épico #113). The phase contract is the `gm:spec-ref` comment on #119. Commits carry `Card: #119`, never the epic's number.

The code lives in the `claude-brain` repository (this worktree) — **its own git repository**; run every git command from inside it. Work happens on the feature branch named in the spec's `## Execution` (already checked out by `/gm-implement`).

This is task 1 of 7. As tasks de `Depende de:` já estão no código; outras desta onda correm ao mesmo tempo em outras worktrees e não estão aqui.

Premissas medidas em que esta task se apoia (comentário `[despacho]` do plano de tasks no #119): P1, P2, P6.

**Repo público; instalação e `~/.claude` só leitura.** Nada de nome, caminho ou conteúdo de consumidor privado. Testes rodam num diretório temporário, com `CLAUDE_CONFIG_DIR` temporário sempre que algo tocaria `<CLAUDE_HOME>`, e nunca chamam `gh`, `claude`, `codex` nem a rede (use `scripts/claude-falso.mjs`, `scripts/gh-falso.mjs`, `BRAIN_PAINEL_FALSO`, `BRAIN_JEV_FALSO`). F1, F2 e F3 (`painel.mjs`, `portao-pr.mjs`, `lib/*` do portão, `qa/`, `passos/qa.md`) são usados como estão, nunca reescritos. Mexa só nos arquivos de `Toca:`.

## Scope

- Módulo novo `skills/_esteira/lib/vagas.mjs` (E1, E2): vagas em `<CLAUDE_HOME>/esteira/vagas/`, de 1 ao teto, tomadas por `link` atômico com `<pid> <ficha>`; vaga de PID morto recolhida por `rename` conferido; só se solta a vaga que ainda é sua; troca do PID gravado (do condutor para o da filha, E2) sem soltar a vaga.
- A função de reserva tem a forma que o `executarPainel` já aceita (`reservar` → `await reservar(papel)` devolve a função que solta; `painel.mjs:841-905`), para a task 5 passá-la direto. O orçamento não mora aqui (task 4); a reserva aceita um gancho chamado antes de cada vaga tomada.
- Espera com teto e passo configuráveis, para o teste não dormir de verdade.
- Não toca o condutor nem o `painel.mjs`.

## Verification

- Command(s) that must pass: `node scripts/vagas-teste.mjs` (código 0) e `node scripts/gm-ship-merge-teste.mjs`, `node scripts/gm-frente-teste.mjs` e `node scripts/esteira-lib-teste.mjs` (o `CLAUDE.md` manda os três para qualquer mudança em `skills/_esteira/lib/`). O teste usa `CLAUDE_CONFIG_DIR` temporário e processos filhos de verdade (`node -e`) para provar: dois processos com teto 1 nunca seguram vaga ao mesmo tempo (intervalos registrados não se sobrepõem); teto 3 com 5 pedidos deixa 3 juntos; vaga de PID morto é recolhida; vaga de outro dono nunca é solta; a troca de PID mantém a vaga.
- Acceptance criteria covered: R8 (teto global entre todos os processos); `### F4a` › Semáforo global.

## Completion Checklist

- [ ] Everything in scope implemented per the spec and the emendas
- [ ] Verification command(s) green
- [ ] Code compiles; no unused imports/variables

## Workflow

1. Implement; run the checklist.
2. Present the summary: the verification result first, then a risk-ranked reading order — what deserves a careful look and why, not a changelog.
3. Flip the first line of this file to `✅ Status: Complete` — **before** the commit, so the `✅` goes in it.
4. Commit from inside the repo, message ending with the trailer `Card: #119` — and put that commit to the human as a choice (*ação irreversível*), never as consent to be typed.
