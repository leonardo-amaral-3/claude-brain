❌ Status: Not Started
Onda: 1
Depende de: —
Toca: `skills/_esteira/lib/pareceres.mjs`, `skills/_esteira/lib/portao-config.mjs`, `scripts/portao-pareceres-teste.mjs`

# Task 2: Pareceres da etapa `codigo` e a config do portão

## Context

You are implementing part of a larger feature. Read this first:
- **Spec**: [`planning/113-esteira-agentica/spec.md`](../../spec.md) — ALL requirements, technical decisions, patterns and standards. Follow it strictly; do not deviate. If reality contradicts the spec, STOP and follow the deviation protocol (do not improvise silently). Sections for this phase: `### F2 — Portão de achados`, `## Contratos`, `## Partição de arquivos` › F2, R3, R5, R6, R11.
- **Emendas da F2**: [`planning/113-esteira-agentica/emendas/f2.md`](../../emendas/f2.md) — E1 a E4 bind this task as much as the spec.
- **Card**: #117 (fase F2 do épico #113). The phase contract is the `gm:spec-ref` comment on #117. Commits carry `Card: #117`, never the epic's number.

The code lives in the `claude-brain` repository (this worktree) — **its own git repository**; run every git command from inside it. Work happens on the feature branch named in the spec's `## Execution` (already checked out by `/gm-implement`).

This is task 2 of 7. As tasks de `Depende de:` já estão no código; outras desta onda correm ao mesmo tempo em outras worktrees e não estão aqui.

Premissas medidas em que esta task se apoia (comentário `[despacho]` do plano de tasks no #117): P1 (`authorAssociation` por comentário), P2 (`CLAUDE_HOME` = `$CLAUDE_CONFIG_DIR || ~/.claude`) e P9 (o molde de teste sem rede de `scripts/gm-ship-merge-teste.mjs`).

**Repo público; instalação e `~/.claude` só leitura.** Nada de nome, caminho ou conteúdo de consumidor privado. Testes rodam num diretório temporário e nunca chamam `gh`, `claude`, `codex` nem a rede. Mexa só nos arquivos de `Toca:`.

## Scope

- Módulo novo `skills/_esteira/lib/pareceres.mjs` (E1): lê pareceres no contrato `### Rodada e parecer` (`versao: 1`) das duas origens — antes da PR, `<git-common-dir>/esteira/pareceres/<rodada>/<papel>.json`; depois, os comentários `<!-- gm:parecer id=<id_parecer> -->` de autor permitido — e valida a forma (ids completos, `estado`, `executor`, `modelo`).
- Escolhe a **última** rodada da etapa `codigo` cujo `head_revisado` é o head da PR, ou um ancestral com diff vazio desde então, e exige um parecer `ok` por papel configurado. `estado: "falhou"` nunca vale como "sem achados". Devolve também os achados dessa rodada (a entrada da task 1) e a lista de `divergencias`.
- Módulo novo `skills/_esteira/lib/portao-config.mjs`: os papéis de `painel.por_etapa.codigo` (com `seguranca?` resolvido por `sensivel.mjs`), `autores` e `qa`, lidos pela config efetiva (`### Config` do contrato; a CLI `painel --cwd` é da F1). Se a CLI da F1 ainda não responde, cai nos padrões escritos no contrato e diz isso na saída — nunca em lista vazia.
- Git e leitura de arquivo entram por funções injetáveis. Não chama `gh`, não mexe em `merge-dev.mjs` nem em `hooks/config-efetiva.cjs` (da F1).

## Verification

- Command(s) that must pass: `node scripts/portao-pareceres-teste.mjs` (código 0): parecer `falhou`; papel faltando na rodada; rodada mais antiga não vale quando há uma mais nova; `head_revisado` ancestral com diff vazio aceito e com diff não vazio recusado; JSON fora da forma recusado; `gm:parecer` de autor não permitido ignorado; `seguranca?` só com spec sensível; config ausente cai no padrão do contrato.
- Acceptance criteria covered: R2 (a parte que o portão confere), R3 (a origem dos achados), R11.

## Completion Checklist

- [ ] Everything in scope implemented per the spec
- [ ] Verification command(s) green
- [ ] Code compiles; no unused imports/variables

## Workflow

1. Implement; run the checklist.
2. Present the summary: the verification result first, then a risk-ranked reading order — what deserves a careful look and why, not a changelog.
3. Flip the first line of this file to `✅ Status: Complete` — **before** the commit, so the `✅` goes in it.
4. Commit from inside the repo, message ending with the trailer `Card: #117` — and put that commit to the human as a choice (*ação irreversível*), never as consent to be typed.
