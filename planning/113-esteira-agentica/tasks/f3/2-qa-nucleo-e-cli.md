❌ Status: Not Started
Onda: 1
Depende de: —
Toca: `skills/_esteira/qa/qa.mjs`, `skills/_esteira/qa/nucleo.mjs`, `skills/_esteira/qa/cli.mjs`, `skills/_esteira/qa/console-allowlist.json`, `scripts/qa-teste.mjs`, `scripts/qa-teste/nucleo.mjs`

# Task 2: Núcleo do QA, adaptador `cli` e o corredor de testes

## Context

You are implementing part of a larger feature. Read this first:
- **Spec**: [`planning/113-esteira-agentica/spec.md`](../../spec.md) — ALL requirements, technical decisions, patterns and standards. Follow it strictly; do not deviate. If reality contradicts the spec, STOP and follow the deviation protocol (do not improvise silently).
- **Emendas da fase**: [`planning/113-esteira-agentica/emendas/f3.md`](../../emendas/f3.md) — F3-1 (o corredor) vale para esta task.
- **Card**: #118 (fase F3 do épico #113). O contrato da fase é o comentário `gm:spec-ref` do #118.

Seções que governam esta task: R5 em `## Requisitos e critérios de aceite`, `### Evidência de QA, por repo` e `### Config` (a chave `qa`) em `## Contratos`, e `### F3 — Critério de aceite e QA` (adaptadores e fila). A Emenda 1 da spec diz por que isto mora em `skills/_esteira/` e não em `scripts/`.

Premissas em que ela se apoia: P3 — o `git-common-dir` de uma worktree é o `.git` do checkout principal, então a trava `<git-common-dir>/esteira/qa.lock` é a mesma para todas as worktrees do repo.

The code lives in the `claude-brain/` repository (this worktree); run every git command from its root. Work happens on the branch `feat/118-criterio-e-qa` (already checked out).

This is task 2 of 7. As tasks de `Depende de:` já estão no código; outras desta onda correm ao mesmo tempo em outras worktrees e não estão aqui.

## Scope

- `skills/_esteira/qa/nucleo.mjs`: o que todo adaptador compartilha — a interface do adaptador (que as tasks 5 implementam para `web-url` e `electron`), a execução de um critério sem retry na asserção, a segunda execução só para classificar (`inconclusivo` quando divergem), o filtro do console pela allowlist versionada, a gravação da evidência (`local` ou `repo`, teto de 5 MB por critério, `sha256` de cada arquivo, `head` e executor) e a trava por repo.
- `skills/_esteira/qa/cli.mjs`: o adaptador `cli` (execução com captura).
- `skills/_esteira/qa/qa.mjs`: a entrada de linha de comando que lê a superfície da config efetiva do repo, roda os critérios pelo adaptador e escreve um resultado por critério no formato de `evidencia` do contrato `### Critério` — pronto para a tool `criterio` transicionar, sem tocar no banco do brain.
- `skills/_esteira/qa/console-allowlist.json`: a allowlist padrão.
- `scripts/qa-teste.mjs`: o corredor da Emenda F3-1. `scripts/qa-teste/nucleo.mjs`: prova as regras do núcleo e do `cli`, com `CLAUDE_HOME` e workspace temporários.

**Fora do escopo**: `web-url` e `electron` (task 5); a tool `criterio` (tasks 1 e 4); o roteiro `passos/qa.md` (task 6); ler o `config-efetiva.cjs` além de consumi-lo como está (é da F1).

## Verification

- `node scripts/qa-teste/nucleo.mjs` sai `0`, cobrindo: allowlist do console, classificação `inconclusivo`, nenhum retry na asserção, teto de 5 MB, hashes da evidência, a trava serializando duas execuções do mesmo repo
- `node scripts/qa-teste.mjs` sai `0` com os módulos que existirem na pasta
- Acceptance criteria covered: R5 (núcleo e superfície `cli`)

## Completion Checklist

- [ ] Everything in scope implemented per the spec
- [ ] Verification command(s) green
- [ ] Code compiles; no unused imports/variables

## Workflow

1. Implement; run the checklist.
2. Present the summary: the verification result first, then a risk-ranked reading order — what deserves a careful look and why, not a changelog.
3. Flip the first line of this file to `✅ Status: Complete` — **before** the commit, so the `✅` goes in it.
4. Commit from the repo root, message ending with the trailer `Card: #118` — and put that commit to the human as a choice (*ação irreversível*), never as consent to be typed.
