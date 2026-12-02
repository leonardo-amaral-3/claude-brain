❌ Status: Not Started
Onda: 3
Depende de: 5
Toca: `skills/_esteira/condutor.mjs`, `scripts/gm-frente-teste.mjs`

# Task 6: Retomada sem órfão

## Context

You are implementing part of a larger feature. Read this first:
- **Spec**: [`planning/113-esteira-agentica/spec.md`](../../spec.md) — ALL requirements, technical decisions, patterns and standards. Follow it strictly; do not deviate. If reality contradicts the spec, STOP and follow the deviation protocol (do not improvise silently). Sections for this phase: `### F4a — Condutor`, `## Contratos` (above all `### Protocolo de despacho` and `### Config`), `## Partição de arquivos` › F4a, R8, R9 (d), R10.
- **Emendas da F4a**: [`planning/113-esteira-agentica/emendas/f4a.md`](../../emendas/f4a.md) — E1 a E5 bind this task as much as the spec.
- **Card**: #119 (fase F4a do épico #113). The phase contract is the `gm:spec-ref` comment on #119. Commits carry `Card: #119`, never the epic's number.

The code lives in the `claude-brain` repository (this worktree) — **its own git repository**; run every git command from inside it. Work happens on the feature branch named in the spec's `## Execution` (already checked out by `/gm-implement`).

This is task 6 of 7. As tasks de `Depende de:` já estão no código; outras desta onda correm ao mesmo tempo em outras worktrees e não estão aqui.

Premissas medidas em que esta task se apoia (comentário `[despacho]` do plano de tasks no #119): P9, P10, P12.

**Repo público; instalação e `~/.claude` só leitura.** Nada de nome, caminho ou conteúdo de consumidor privado. Testes rodam num diretório temporário, com `CLAUDE_CONFIG_DIR` temporário sempre que algo tocaria `<CLAUDE_HOME>`, e nunca chamam `gh`, `claude`, `codex` nem a rede (use `scripts/claude-falso.mjs`, `scripts/gh-falso.mjs`, `BRAIN_PAINEL_FALSO`, `BRAIN_JEV_FALSO`). F1, F2 e F3 (`painel.mjs`, `portao-pr.mjs`, `lib/*` do portão, `qa/`, `passos/qa.md`) são usados como estão, nunca reescritos. Mexa só nos arquivos de `Toca:`.

## Scope

- No condutor, a retomada de `### F4a` › Retomada, com as primitivas de `lib/frente-estado.mjs`:
  - intenção gravada antes de lançar a filha e PID logo depois (a vaga passa ao PID da filha, E2);
  - na retomada, reconciliar processos vivos (adotar, nunca relançar), sessões com intenção e sem PID (procurar o processo pela saída e pelo prompt gravados antes de relançar), pareceres já gravados (`<git-common-dir>/esteira/pareceres/`) e branches de task já integradas na branch da unidade (não reabrir a task nem refazer o merge);
  - worktree de task suja é preservada e listada no estado e no log, nunca apagada; worktree limpa e já integrada sai pelo caminho que a tabela do `## Modo despachado` autoriza (`git worktree remove` sem `--force`, `git branch -d`).
- Fora desta task: painel, QA, `entregar` e resumo no card (task 7).

## Verification

- Command(s) that must pass: `node scripts/gm-frente-teste.mjs` (código 0), com os testes de queda da spec: matar o condutor entre lançar a filha e gravar o PID → a retomada não abre uma segunda sessão para a mesma task e não deixa vaga presa; matar entre o merge da task e a remoção da worktree → a retomada não remerge, remove a worktree limpa e preserva e lista uma worktree suja; filha viva na retomada é adotada. Mais `node scripts/gm-ship-merge-teste.mjs` e `node scripts/esteira-lib-teste.mjs`.
- Acceptance criteria covered: `### F4a` › Retomada (todos os itens e os dois testes de queda).

## Completion Checklist

- [ ] Everything in scope implemented per the spec and the emendas
- [ ] Verification command(s) green
- [ ] Code compiles; no unused imports/variables

## Workflow

1. Implement; run the checklist.
2. Present the summary: the verification result first, then a risk-ranked reading order — what deserves a careful look and why, not a changelog.
3. Flip the first line of this file to `✅ Status: Complete` — **before** the commit, so the `✅` goes in it.
4. Commit from inside the repo, message ending with the trailer `Card: #119` — and put that commit to the human as a choice (*ação irreversível*), never as consent to be typed.
