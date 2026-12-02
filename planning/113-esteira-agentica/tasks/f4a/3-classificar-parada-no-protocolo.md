❌ Status: Not Started
Onda: 1
Depende de: —
Toca: `scripts/classificar-parada.mjs`, `scripts/classificar-parada-teste.mjs`

# Task 3: Classificador de PARADA no protocolo novo

## Context

You are implementing part of a larger feature. Read this first:
- **Spec**: [`planning/113-esteira-agentica/spec.md`](../../spec.md) — ALL requirements, technical decisions, patterns and standards. Follow it strictly; do not deviate. If reality contradicts the spec, STOP and follow the deviation protocol (do not improvise silently). Sections for this phase: `### F4a — Condutor`, `## Contratos` (above all `### Protocolo de despacho` and `### Config`), `## Partição de arquivos` › F4a, R8, R9 (d), R10.
- **Emendas da F4a**: [`planning/113-esteira-agentica/emendas/f4a.md`](../../emendas/f4a.md) — E1 a E5 bind this task as much as the spec.
- **Card**: #119 (fase F4a do épico #113). The phase contract is the `gm:spec-ref` comment on #119. Commits carry `Card: #119`, never the epic's number.

The code lives in the `claude-brain` repository (this worktree) — **its own git repository**; run every git command from inside it. Work happens on the feature branch named in the spec's `## Execution` (already checked out by `/gm-implement`).

This is task 3 of 7. As tasks de `Depende de:` já estão no código; outras desta onda correm ao mesmo tempo em outras worktrees e não estão aqui.

Premissas medidas em que esta task se apoia (comentário `[despacho]` do plano de tasks no #119): P4, P8.

**Repo público; instalação e `~/.claude` só leitura.** Nada de nome, caminho ou conteúdo de consumidor privado. Testes rodam num diretório temporário, com `CLAUDE_CONFIG_DIR` temporário sempre que algo tocaria `<CLAUDE_HOME>`, e nunca chamam `gh`, `claude`, `codex` nem a rede (use `scripts/claude-falso.mjs`, `scripts/gh-falso.mjs`, `BRAIN_PAINEL_FALSO`, `BRAIN_JEV_FALSO`). F1, F2 e F3 (`painel.mjs`, `portao-pr.mjs`, `lib/*` do portão, `qa/`, `passos/qa.md`) são usados como estão, nunca reescritos. Mexa só nos arquivos de `Toca:`.

## Scope

- `scripts/classificar-parada.mjs` aceita a linha `PARADA caso=<a-e>: <motivo>` além da `PARADA: <motivo>`, e devolve o `caso` na saída quando ele vem na linha. A lista de categorias, a guarda contra a tabela do `## Modo despachado` e o cliente do `hooks/jev.js` ficam como estão (a tabela é da F4c; não mexa em `skills/_comum/`).
- O que o `caso` muda na decisão de escalar, se mudar, sai da R9: os casos são paradas humanas; um `caso` presente nunca rebaixa a escalada.
- Não toca `hooks/jev.js`, `scripts/jev-falso.mjs` nem o condutor.

## Verification

- Command(s) that must pass: `node scripts/classificar-parada-teste.mjs` (código 0), com cenários novos para cada `caso` de a a e, `caso` inválido recusado (código 2) e a forma antiga intacta, tudo com `BRAIN_JEV_FALSO`.
- Acceptance criteria covered: R9 (o caso da parada chega a quem orquestra); `### F4a` › "`classificar-parada*.mjs` … atualizados para o protocolo".

## Completion Checklist

- [ ] Everything in scope implemented per the spec and the emendas
- [ ] Verification command(s) green
- [ ] Code compiles; no unused imports/variables

## Workflow

1. Implement; run the checklist.
2. Present the summary: the verification result first, then a risk-ranked reading order — what deserves a careful look and why, not a changelog.
3. Flip the first line of this file to `✅ Status: Complete` — **before** the commit, so the `✅` goes in it.
4. Commit from inside the repo, message ending with the trailer `Card: #119` — and put that commit to the human as a choice (*ação irreversível*), never as consent to be typed.
