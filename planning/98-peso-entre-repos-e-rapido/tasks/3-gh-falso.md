❌ Status: Not Started
Onda: 2
Depende de: —
Toca: `scripts/peso-gh-falso.mjs`, `scripts/peso-teste.mjs`

# Task 3: gh falso — lotes, latência, registro com tempo, falha atômica e ilegível

## Context

You are implementing part of a larger feature. Read this first:
- **Spec**: [`planning/98-peso-entre-repos-e-rapido/spec.md`](../spec.md) — ALL requirements, technical decisions, patterns and standards. Follow it strictly; do not deviate. If reality contradicts the spec, STOP and follow the deviation protocol (do not improvise silently).

The code lives in the `claude-brain/` repository (this worktree, `/home/leo/pessoal/claude-brain-98-peso-entre-repos-e-rapido`) — **its own git repository**; run every git command from inside it. Work happens on the feature branch named in the spec's `## Execution` (already checked out by `/gm-implement`).

This is task 3 of 6. As tasks de `Depende de:` já estão no código; outras desta onda correm ao mesmo tempo em outras worktrees e não estão aqui. (Ela não depende de outra task: está na onda 2 só porque divide `scripts/peso-teste.mjs` com a task 1.)

Premissas da spec em que esta task se apoia (`## Premissas medidas`): **P1** (formato do erro parcial:
saída 1, `{data, errors}` no stdout, `path` começando pelo alias, mensagem no stderr), **P10** (`issue: null`
com `NOT_FOUND`) e **P11** (a contagem de falhas por `falhas-contagem.json` corre sob chamadas simultâneas).

**Repo público:** só fixtures inventadas.

## Scope

- `scripts/peso-gh-falso.mjs`, tudo de `### gh falso (scripts/peso-gh-falso.mjs)` da spec: latência
  (`latencia`, `latenciaPrimeira`), registro no `exit` com `inicio`/`fim`, falha forçada atômica (sai
  `falhas-contagem.json`), as operações `PesoComentariosLote`, `PesoReferenciasLote`, `PesoEdicoesLote`
  (com as páginas de 100/50 e a continuação por cursor nas operações por issue), `ilegiveis`, item do
  Project `ilegivel: true`, `parcialSemPath` e `errosComSaidaZero`.
- `scripts/peso-teste.mjs`: só o que o gh falso novo exige do teste — `mundo()` apaga `falha-*` (e as marcas
  `lat-*`) em vez de `falhas-contagem.json`.

**Fora desta task:** `peso/github.mjs` e `peso/peso.mjs` (o motor ainda não chama as operações novas — tasks
4 e 5) e os cenários novos do `## Plano de testes`, que entram com o código que eles provam. O motor de
hoje continua síncrono e tem de passar igual contra o falso novo: as operações antigas respondem como hoje
quando o mundo não declara `latencia`, `ilegiveis` nem as chaves de falha nova.

## Verification

- Command(s) that must pass: `node scripts/peso-teste.mjs` (código 0, todos os cenários do #96 sem mudar
  afirmação).
- Conferência à mão, registrada no resumo: uma chamada direta de `PesoComentariosLote` com dois índices e um
  `ilegiveis` responde saída 1, `{data, errors}` com `path: ["c1"]`, e o log ganha `inicio`/`fim`.
- Acceptance criteria covered: a base de prova de R3 e R4 ("Provado com o gh falso"); R5.

## Completion Checklist

- [ ] Everything in scope implemented per the spec
- [ ] Verification command(s) green
- [ ] Code compiles; no unused imports/variables

## Workflow

1. Implement; run the checklist.
2. Present the summary: the verification result first, then a risk-ranked reading order — what deserves a careful look and why, not a changelog.
3. Flip the first line of this file to `✅ Status: Complete` — **before** the commit, so the `✅` goes in it.
4. Commit from inside `claude-brain/`, message ending with the trailer `Card: #98` — and put that commit to the human as a choice (*ação irreversível*), never as consent to be typed.
