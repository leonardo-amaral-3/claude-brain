❌ Status: Not Started
Onda: 1
Depende de: —
Toca: `skills/esteira/passos/entregar.md`

# Task 4: O passo `entregar`

## Context

You are implementing part of a larger feature. Read this first:
- **Spec**: [`planning/113-esteira-agentica/spec.md`](../../spec.md) — ALL requirements, technical decisions, patterns and standards. Follow it strictly; do not deviate. If reality contradicts the spec, STOP and follow the deviation protocol (do not improvise silently).
- **Emendas da fase**: [`planning/113-esteira-agentica/emendas/f4b.md`](../../emendas/f4b.md) — F4b-1 (I3) e F4b-3.
- **Card**: #120 (fase F4b do épico #113). O contrato da fase é o comentário `gm:spec-ref` do #120.

Seções que governam esta task: `### Protocolo de despacho`, `### Rodada e parecer`, `### Tratamento`, `### Evidência de QA, por repo`, R2, R3, R5, R6, R10, R11, `### F2 — Portão de achados`, `### F4a` (o condutor chama `entregar`, que corrige os achados e só então abre a PR) e `### F4b` (o passo leva "G4 e correção").

Premissas medidas na quebra: `skills/_esteira/painel.mjs codigo --card … --artefato … --range a..b` existe; `skills/_esteira/portao-pr.mjs` tem `--local`, `--publicar` e `--so-comentarios` (com `--tratamento`, `--criterios`, `--card`); `skills/_esteira/lib/merge-dev.mjs` é o merge na `dev`; `skills/esteira/passos/qa.md` (F3) é o passo de QA.

The code lives in the `claude-brain` repository (this worktree); run every git command from its root. Work happens on the branch `feat/120-skill-esteira` (already checked out).

This is task 4 of 8. As tasks de `Depende de:` já estão no código; outras desta onda correm ao mesmo tempo em outras worktrees e não estão aqui.

## Scope

Escrever `skills/esteira/passos/entregar.md`: o roteiro de uma sessão despachada que leva a branch pronta até a PR na `dev`, com o essencial de `skills/gm-ship/SKILL.md` e `skills/gm-correcao/SKILL.md` (leia os dois; eles ainda existem nesta onda): a suíte do portão de teste do `CLAUDE.md` do workspace; o painel `codigo` sobre o range da branch; a correção de cada achado antes da PR, com o arquivo de tratamento no formato de R3 (`corrigido em`, `refutado:` com evidência, `card #`, `aceito:` só `baixa`); o QA pelo passo `qa` (`passo:qa`, quando a mudança tem superfície de usuário); o `portao-pr.mjs --local` verde antes do `gh pr create`; o corpo da PR com `Card: #n` na primeira linha e nunca `Closes`; o `--publicar` depois de abrir; o merge na `dev` só pelo `../../_esteira/lib/merge-dev.mjs`, quando ele devolve `pode: true`; o resumo no card (R10). Leva os três cabeçalhos comuns com o corpo copiado de `skills/_comum/convencoes.md` byte a byte e, se o `gm-ship` o tiver, o `## Ambiente na entrada` de `skills/_comum/opcionais.md`. Não herda nada que enumere repos de um workspace (I3). Fecha pela Emenda F4b-3.

A cerimônia não vai junto: o G4 transcrito à mão pela sessão autora sai (o parecer bruto já é gravado pelo painel).

**Fora do escopo**: os outros passos, `skills/esteira/SKILL.md`, o carimbo e a remoção das skills antigas (tasks 7 e 8); `skills/esteira/passos/qa.md` (F3, não reescreva); `portao-pr.mjs`, `merge-dev.mjs` e `painel.mjs` (F1, F2).

## Verification

- `node scripts/skills-comum.mjs --check` sai `0`.
- Todo script, opção e marcador citados existem: `grep` de cada opção usada contra `skills/_esteira/portao-pr.mjs`, `skills/_esteira/painel.mjs` e `skills/_esteira/lib/merge-dev.mjs`, saída no resumo; `grep -cE "gm-ship/|gm-spec/|gm-correcao" skills/esteira/passos/entregar.md` dá `0`.
- Acceptance criteria covered: R2 (etapa `codigo`), R3 (todo achado tratado antes da PR), R5/R6 (pelo passo `qa`), R10, R11, Emenda F4b-1 I3, F4b-3.

## Completion Checklist

- [ ] Everything in scope implemented per the spec
- [ ] Verification command(s) green
- [ ] Nenhum caminho para `skills/gm-*/` removida nem para shim

## Workflow

1. Implement; run the checklist.
2. Present the summary: the verification result first, then a risk-ranked reading order — what deserves a careful look and why, not a changelog.
3. Flip the first line of this file to `✅ Status: Complete` — **before** the commit, so the `✅` goes in it.
4. Commit from the worktree root, message ending with the trailer `Card: #120` — and put that commit to the human as a choice (*ação irreversível*), never as consent to be typed.
