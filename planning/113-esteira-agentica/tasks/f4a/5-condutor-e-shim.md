❌ Status: Not Started
Onda: 2
Depende de: 1, 2, 4
Toca: `skills/_esteira/condutor.mjs`, `skills/gm-frente/frente.mjs`, `scripts/gm-frente-teste.mjs`

# Task 5: Condutor em `_esteira/` com protocolo, vagas e orçamento

## Context

You are implementing part of a larger feature. Read this first:
- **Spec**: [`planning/113-esteira-agentica/spec.md`](../../spec.md) — ALL requirements, technical decisions, patterns and standards. Follow it strictly; do not deviate. If reality contradicts the spec, STOP and follow the deviation protocol (do not improvise silently). Sections for this phase: `### F4a — Condutor`, `## Contratos` (above all `### Protocolo de despacho` and `### Config`), `## Partição de arquivos` › F4a, R8, R9 (d), R10.
- **Emendas da F4a**: [`planning/113-esteira-agentica/emendas/f4a.md`](../../emendas/f4a.md) — E1 a E5 bind this task as much as the spec.
- **Card**: #119 (fase F4a do épico #113). The phase contract is the `gm:spec-ref` comment on #119. Commits carry `Card: #119`, never the epic's number.

The code lives in the `claude-brain` repository (this worktree) — **its own git repository**; run every git command from inside it. Work happens on the feature branch named in the spec's `## Execution` (already checked out by `/gm-implement`).

This is task 5 of 7. As tasks de `Depende de:` já estão no código; outras desta onda correm ao mesmo tempo em outras worktrees e não estão aqui.

Premissas medidas em que esta task se apoia (comentário `[despacho]` do plano de tasks no #119): P1–P7, P9, P10, P11.

**Repo público; instalação e `~/.claude` só leitura.** Nada de nome, caminho ou conteúdo de consumidor privado. Testes rodam num diretório temporário, com `CLAUDE_CONFIG_DIR` temporário sempre que algo tocaria `<CLAUDE_HOME>`, e nunca chamam `gh`, `claude`, `codex` nem a rede (use `scripts/claude-falso.mjs`, `scripts/gh-falso.mjs`, `BRAIN_PAINEL_FALSO`, `BRAIN_JEV_FALSO`). F1, F2 e F3 (`painel.mjs`, `portao-pr.mjs`, `lib/*` do portão, `qa/`, `passos/qa.md`) são usados como estão, nunca reescritos. Mexa só nos arquivos de `Toca:`.

## Scope

- `skills/_esteira/condutor.mjs` nasce do `skills/gm-frente/frente.mjs` de hoje (mesmos comandos `iniciar`, `conduzir`, `estado`, mesmas opções, mesmo comportamento das estações) e passa a usar:
  - `lib/despacho.mjs` para montar cada sessão e julgar a linha final (protocolo novo com a transição da E3);
  - `lib/vagas.mjs` em toda sessão que abre, no lugar do `Semaforo` em memória para as sessões (o semáforo do ship, um por repo, continua local);
  - `lib/frente-estado.mjs` para o estado e o orçamento (E5): reserva antes de cada disparo, estouro → `PARADA caso=d`. Teto e orçamento vêm da config efetiva (`lib/portao-config.mjs`, F2) e da linha `Paralelo` do `CLAUDE.md` do workspace; `--paralelo` vence.
- `skills/gm-frente/frente.mjs` vira um shim fino que delega ao condutor (no molde de `skills/gm-frente/ondas.mjs`): mesma CLI, porque a F4b ainda chama o `gm-frente` e a F4c o remove. `skills/gm-frente/SKILL.md` e `ondas.mjs` não mudam.
- Várias frentes: um condutor por frente, todos sob as mesmas vagas.
- `scripts/gm-frente-teste.mjs` aponta para o condutor (pelo shim e direto), continua verde em todos os cenários de hoje e passa a rodar também `scripts/vagas-teste.mjs`, `scripts/despacho-teste.mjs` e `scripts/frente-estado-teste.mjs` (E1).
- Fora desta task: a retomada nova (task 6) e o painel, o QA, o `entregar` e o resumo no card (task 7). A retomada de hoje (`adotar`) segue funcionando como está.

## Verification

- Command(s) that must pass: `node scripts/gm-frente-teste.mjs` (código 0), com cenários novos: duas frentes em dois condutores, teto global 1 → as sessões das duas nunca se sobrepõem; teto 2 → se sobrepõem (registro do `claude-falso`); orçamento baixo → a frente para com `caso=d` e o estado guarda a contagem; passo com arquivo despachado no formato novo e passo sem arquivo no `/gm-<skill>`. Mais `node scripts/gm-ship-merge-teste.mjs`, `node scripts/esteira-lib-teste.mjs`, `node scripts/skills-comum.mjs --check` e `node scripts/classificar-parada-teste.mjs`.
- Acceptance criteria covered: R8 (frentes e tasks em paralelo sob o teto global), R9 (d); `### F4a` › Protocolo, Semáforo, Orçamento, Várias frentes.

## Completion Checklist

- [ ] Everything in scope implemented per the spec and the emendas
- [ ] Verification command(s) green
- [ ] Code compiles; no unused imports/variables

## Workflow

1. Implement; run the checklist.
2. Present the summary: the verification result first, then a risk-ranked reading order — what deserves a careful look and why, not a changelog.
3. Flip the first line of this file to `✅ Status: Complete` — **before** the commit, so the `✅` goes in it.
4. Commit from inside the repo, message ending with the trailer `Card: #119` — and put that commit to the human as a choice (*ação irreversível*), never as consent to be typed.
