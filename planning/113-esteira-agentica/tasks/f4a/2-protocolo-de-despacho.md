❌ Status: Not Started
Onda: 1
Depende de: —
Toca: `skills/_esteira/lib/despacho.mjs`, `scripts/despacho-teste.mjs`, `scripts/claude-falso.mjs`

# Task 2: Protocolo de despacho e o claude falso

## Context

You are implementing part of a larger feature. Read this first:
- **Spec**: [`planning/113-esteira-agentica/spec.md`](../../spec.md) — ALL requirements, technical decisions, patterns and standards. Follow it strictly; do not deviate. If reality contradicts the spec, STOP and follow the deviation protocol (do not improvise silently). Sections for this phase: `### F4a — Condutor`, `## Contratos` (above all `### Protocolo de despacho` and `### Config`), `## Partição de arquivos` › F4a, R8, R9 (d), R10.
- **Emendas da F4a**: [`planning/113-esteira-agentica/emendas/f4a.md`](../../emendas/f4a.md) — E1 a E5 bind this task as much as the spec.
- **Card**: #119 (fase F4a do épico #113). The phase contract is the `gm:spec-ref` comment on #119. Commits carry `Card: #119`, never the epic's number.

The code lives in the `claude-brain` repository (this worktree) — **its own git repository**; run every git command from inside it. Work happens on the feature branch named in the spec's `## Execution` (already checked out by `/gm-implement`).

This is task 2 of 7. As tasks de `Depende de:` já estão no código; outras desta onda correm ao mesmo tempo em outras worktrees e não estão aqui.

Premissas medidas em que esta task se apoia (comentário `[despacho]` do plano de tasks no #119): P3, P4, P5, P7.

**Repo público; instalação e `~/.claude` só leitura.** Nada de nome, caminho ou conteúdo de consumidor privado. Testes rodam num diretório temporário, com `CLAUDE_CONFIG_DIR` temporário sempre que algo tocaria `<CLAUDE_HOME>`, e nunca chamam `gh`, `claude`, `codex` nem a rede (use `scripts/claude-falso.mjs`, `scripts/gh-falso.mjs`, `BRAIN_PAINEL_FALSO`, `BRAIN_JEV_FALSO`). F1, F2 e F3 (`painel.mjs`, `portao-pr.mjs`, `lib/*` do portão, `qa/`, `passos/qa.md`) são usados como estão, nunca reescritos. Mexa só nos arquivos de `Toca:`.

## Scope

- Módulo novo `skills/_esteira/lib/despacho.mjs` (E1, E3):
  - montar o prompt de `## Contratos` › `### Protocolo de despacho` (`[esteira passo=<id> card=<repo>#<n> fase=<k>]`, o conteúdo de `skills/esteira/passos/<id>.md`, o argumento); quando o arquivo do passo não existe, a forma antiga `/gm-<skill> <arg>` pelo mapa da E3;
  - os argumentos do `claude -p`, com `--disallowedTools` vindo de `lib/proibidos.mjs` (F2, sem reescrever);
  - julgar a saída JSON do `claude -p` pela última linha: `PROXIMO: passo:<id> [args]`, `PARADA caso=<a-e>: <motivo>`, `FIM: <resumo>` e, na transição, `PROXIMO: /gm-…` e `PARADA: …` (caso ausente). Linha fora disso, JSON ilegível ou `is_error` → erro com o motivo, como o `julgar` de hoje (`frente.mjs:653-670`).
- `scripts/claude-falso.mjs`: passa a entender a primeira linha `[esteira passo=…]` além do `/gm-<skill>`, mapeando passo para a estação que ele já emula, e a responder no formato novo quando o prompt veio no formato novo (`FIM:` no `entregar --merge` e no `qa`, `PARADA caso=…` nos comportamentos de parada). O formato antigo continua igual, para o `gm-frente-teste.mjs` de hoje seguir verde.
- Não toca o condutor.

## Verification

- Command(s) that must pass: `node scripts/despacho-teste.mjs` (código 0: prompt com e sem arquivo de passo, numa pasta de passos temporária; cada forma de linha final, as inválidas e o `caso` fora de a–e recusados; `--disallowedTools` com a lista de `proibidos.mjs`) e `node scripts/gm-ship-merge-teste.mjs`, `node scripts/gm-frente-teste.mjs` e `node scripts/esteira-lib-teste.mjs` (o `CLAUDE.md` manda os três para qualquer mudança em `skills/_esteira/lib/`) — o `gm-frente-teste.mjs` prova que o falso segue compatível com o condutor de hoje.
- Acceptance criteria covered: `## Contratos` › `### Protocolo de despacho`; a camada do despacho de `## Technical Decisions` › controle em três camadas.

## Completion Checklist

- [ ] Everything in scope implemented per the spec and the emendas
- [ ] Verification command(s) green
- [ ] Code compiles; no unused imports/variables

## Workflow

1. Implement; run the checklist.
2. Present the summary: the verification result first, then a risk-ranked reading order — what deserves a careful look and why, not a changelog.
3. Flip the first line of this file to `✅ Status: Complete` — **before** the commit, so the `✅` goes in it.
4. Commit from inside the repo, message ending with the trailer `Card: #119` — and put that commit to the human as a choice (*ação irreversível*), never as consent to be typed.
