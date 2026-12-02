❌ Status: Not Started
Onda: 2
Depende de: 1, 2, 3
Toca: `skills/_esteira/portao-pr.mjs`, `scripts/portao-pr-teste.mjs`

# Task 4: CLI `portao-pr.mjs`: local, publicação, só comentários

## Context

You are implementing part of a larger feature. Read this first:
- **Spec**: [`planning/113-esteira-agentica/spec.md`](../../spec.md) — ALL requirements, technical decisions, patterns and standards. Follow it strictly; do not deviate. If reality contradicts the spec, STOP and follow the deviation protocol (do not improvise silently). Sections for this phase: `### F2 — Portão de achados`, `## Contratos`, `## Partição de arquivos` › F2, R3, R5, R6, R11.
- **Emendas da F2**: [`planning/113-esteira-agentica/emendas/f2.md`](../../emendas/f2.md) — E1 a E4 bind this task as much as the spec.
- **Card**: #117 (fase F2 do épico #113). The phase contract is the `gm:spec-ref` comment on #117. Commits carry `Card: #117`, never the epic's number.

The code lives in the `claude-brain` repository (this worktree) — **its own git repository**; run every git command from inside it. Work happens on the feature branch named in the spec's `## Execution` (already checked out by `/gm-implement`).

This is task 4 of 7. As tasks de `Depende de:` já estão no código; outras desta onda correm ao mesmo tempo em outras worktrees e não estão aqui.

Premissas medidas em que esta task se apoia (comentário `[despacho]` do plano de tasks no #117): P1, P6 (sem `.github/` nem `act`: o modo `--so-comentarios` tem de rodar igual na máquina e no Actions) e P9.

**Repo público; instalação e `~/.claude` só leitura.** Nada de nome, caminho ou conteúdo de consumidor privado. Testes rodam num diretório temporário e nunca chamam `gh`, `claude`, `codex` nem a rede. Mexa só nos arquivos de `Toca:`.

## Scope

- Script novo `skills/_esteira/portao-pr.mjs` que junta as tasks 1–3 nos três momentos da `### F2`:
  - antes da PR: valida o resultado local (pareceres em `<git-common-dir>`, tratamento, QA da E2) vinculado ao sha e grava o veredito fora da árvore, também em `<git-common-dir>/esteira/`;
  - depois de abrir: publica os pareceres locais como comentários `gm:parecer` (via `gh`, a única escrita do script);
  - `--so-comentarios`: só comentários e git, sem suíte, sem QA nem falas (E4), com a transição (PR sem `gm:parecer` → regra antiga do `gm:g4`).
- Saída de uma linha JSON e códigos no molde de `merge-dev.mjs` (0 verde, 1 recusa com motivo, 2 uso/leitura). Lê `GITHUB_TOKEN`/`gh` do ambiente; nada de segredo em arquivo.
- Não mexe em `merge-dev.mjs` (task 5) nem no hook (task 6).

## Verification

- Command(s) that must pass: `node scripts/portao-pr-teste.mjs` (código 0), com `gh` falso com estado (comentários) e repo git temporário: cada modo verde e vermelho; veredito local de outro sha não vale; publicação idempotente (não duplica `gm:parecer`); `--so-comentarios` não lê `<CLAUDE_HOME>` nem roda suíte; PR sem `gm:parecer` cai na regra antiga.
- Acceptance criteria covered: R3, R5/R6 (no `--local`), R11; a camada "script" de `## Technical Decisions` › controle em três camadas.

## Completion Checklist

- [ ] Everything in scope implemented per the spec
- [ ] Verification command(s) green
- [ ] Code compiles; no unused imports/variables

## Workflow

1. Implement; run the checklist.
2. Present the summary: the verification result first, then a risk-ranked reading order — what deserves a careful look and why, not a changelog.
3. Flip the first line of this file to `✅ Status: Complete` — **before** the commit, so the `✅` goes in it.
4. Commit from inside the repo, message ending with the trailer `Card: #117` — and put that commit to the human as a choice (*ação irreversível*), never as consent to be typed.
