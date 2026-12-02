❌ Status: Not Started
Onda: 1
Depende de: —
Toca: `skills/_esteira/lib/frente-estado.mjs`, `scripts/frente-estado-teste.mjs`

# Task 4: Estado da frente: orçamento, intenção e PID

## Context

You are implementing part of a larger feature. Read this first:
- **Spec**: [`planning/113-esteira-agentica/spec.md`](../../spec.md) — ALL requirements, technical decisions, patterns and standards. Follow it strictly; do not deviate. If reality contradicts the spec, STOP and follow the deviation protocol (do not improvise silently). Sections for this phase: `### F4a — Condutor`, `## Contratos` (above all `### Protocolo de despacho` and `### Config`), `## Partição de arquivos` › F4a, R8, R9 (d), R10.
- **Emendas da F4a**: [`planning/113-esteira-agentica/emendas/f4a.md`](../../emendas/f4a.md) — E1 a E5 bind this task as much as the spec.
- **Card**: #119 (fase F4a do épico #113). The phase contract is the `gm:spec-ref` comment on #119. Commits carry `Card: #119`, never the epic's number.

The code lives in the `claude-brain` repository (this worktree) — **its own git repository**; run every git command from inside it. Work happens on the feature branch named in the spec's `## Execution` (already checked out by `/gm-implement`).

This is task 4 of 7. As tasks de `Depende de:` já estão no código; outras desta onda correm ao mesmo tempo em outras worktrees e não estão aqui.

Premissas medidas em que esta task se apoia (comentário `[despacho]` do plano de tasks no #119): P6, P9, P10.

**Repo público; instalação e `~/.claude` só leitura.** Nada de nome, caminho ou conteúdo de consumidor privado. Testes rodam num diretório temporário, com `CLAUDE_CONFIG_DIR` temporário sempre que algo tocaria `<CLAUDE_HOME>`, e nunca chamam `gh`, `claude`, `codex` nem a rede (use `scripts/claude-falso.mjs`, `scripts/gh-falso.mjs`, `BRAIN_PAINEL_FALSO`, `BRAIN_JEV_FALSO`). F1, F2 e F3 (`painel.mjs`, `portao-pr.mjs`, `lib/*` do portão, `qa/`, `passos/qa.md`) são usados como estão, nunca reescritos. Mexa só nos arquivos de `Toca:`.

## Scope

- Módulo novo `skills/_esteira/lib/frente-estado.mjs` (E1, E5), funções puras sobre o estado mais a gravação atômica (o molde de `escreverAtomico`/`salvarEstado` de `frente.mjs:83-98`):
  - orçamento: reserva de uma unidade por tentativa, gravada antes do disparo; estouro devolve a parada `caso=d` com o motivo; reiniciar não zera o que já foi reservado;
  - intenção gravada antes de lançar a filha e PID gravado logo depois, com o registro da sessão;
  - primitivas da reconciliação: sessão com intenção e sem PID, sessão com PID vivo, sessão com PID morto e saída, sessão perdida — cada uma classificada, sem decidir o que o condutor faz com ela (isso é da task 6);
  - leitura do estado de versão anterior (a frente em voo do `frente.mjs` de hoje, `VERSAO = 1`) sem perder nada; versão desconhecida continua erro.
- Não toca o condutor.

## Verification

- Command(s) that must pass: `node scripts/frente-estado-teste.mjs` (código 0: orçamento estoura na tentativa 41 com teto 40 e o estado relido depois de "reiniciar" mantém a contagem; a reserva está no disco antes do disparo; as quatro classes da reconciliação; estado v1 lido e migrado) e `node scripts/gm-ship-merge-teste.mjs`, `node scripts/gm-frente-teste.mjs` e `node scripts/esteira-lib-teste.mjs` (o `CLAUDE.md` manda os três para qualquer mudança em `skills/_esteira/lib/`).
- Acceptance criteria covered: R9 (d); `### F4a` › Orçamento e a metade de dados de Retomada.

## Completion Checklist

- [ ] Everything in scope implemented per the spec and the emendas
- [ ] Verification command(s) green
- [ ] Code compiles; no unused imports/variables

## Workflow

1. Implement; run the checklist.
2. Present the summary: the verification result first, then a risk-ranked reading order — what deserves a careful look and why, not a changelog.
3. Flip the first line of this file to `✅ Status: Complete` — **before** the commit, so the `✅` goes in it.
4. Commit from inside the repo, message ending with the trailer `Card: #119` — and put that commit to the human as a choice (*ação irreversível*), never as consent to be typed.
