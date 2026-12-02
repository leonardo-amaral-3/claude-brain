❌ Status: Not Started
Onda: 1
Depende de: —
Toca: `skills/gm-triage/SKILL.md`, `skills/gm-card/SKILL.md`

# Task 6: `gm-triage` absorve achados e post-mortem; `gm-card` aponta para a esteira

## Context

You are implementing part of a larger feature. Read this first:
- **Spec**: [`planning/113-esteira-agentica/spec.md`](../../spec.md) — ALL requirements, technical decisions, patterns and standards. Follow it strictly; do not deviate. If reality contradicts the spec, STOP and follow the deviation protocol (do not improvise silently).
- **Emendas da fase**: [`planning/113-esteira-agentica/emendas/f4b.md`](../../emendas/f4b.md).
- **Card**: #120 (fase F4b do épico #113). O contrato da fase é o comentário `gm:spec-ref` do #120.

Seções que governam esta task: `### F4b — Skill esteira completa` ("A `triage` absorve os achados do implement e o post-mortem do hotfix"; "Ficam como entrada: `esteira`, `triage`, `card` e `release`"), `### Protocolo de despacho`, R1, R9 e R11.

Premissas medidas na quebra: `scripts/politica-teste.mjs` confere hoje no `gm-triage` a frase `as opções do campo \`Módulo\` na seção \`## Board\`` e nos dois a frase `nao assuma o de outro workspace`; `node scripts/gm-triage-jev-teste.mjs` sai `0`.

The code lives in the `claude-brain` repository (this worktree); run every git command from its root. Work happens on the branch `feat/120-skill-esteira` (already checked out).

This is task 6 of 8. As tasks de `Depende de:` já estão no código; outras desta onda correm ao mesmo tempo em outras worktrees e não estão aqui.

## Scope

`skills/gm-triage/SKILL.md`: passa a receber, como entradas próprias, os achados que um dev agêntico encontra fora do escopo da task (hoje descritos em `skills/gm-implement/SKILL.md`) e o post-mortem de um hotfix (hoje em `skills/gm-hotfix/SKILL.md`); leia os dois, que ainda existem nesta onda. `skills/gm-card/SKILL.md`: o próximo movimento depois do card nascer é a `esteira` (`passo:especificar`), não `/gm-spec`. Nas duas, toda menção a skill que sai (`gm-prd`, `gm-tech-spec`, `gm-explore`, `gm-spec`, `gm-plan-tasks`, `gm-implement`, `gm-ship`, `gm-correcao`, `gm-hotfix`) passa a apontar para a `esteira`, o passo ou o modo S1 do `gm-release`. Nenhuma regra de um workspace específico entra; os blocos carimbados ficam intactos.

**Fora do escopo**: `skills/gm-release/` (task 5); os passos (tasks 1–4); apagar as skills antigas e ajustar os testes delas (task 8).

## Verification

- `node scripts/skills-comum.mjs --check`, `node scripts/politica-teste.mjs` e `node scripts/gm-triage-jev-teste.mjs` saem `0`.
- `grep -nE "gm-(prd|tech-spec|explore|spec|plan-tasks|implement|ship|correcao|hotfix)\b" skills/gm-triage/SKILL.md skills/gm-card/SKILL.md` só mostra linhas dentro dos blocos carimbados (que a F4c reescreve) — saída no resumo.
- Acceptance criteria covered: R1 (o próximo passo não é comando para o humano), R11.

## Completion Checklist

- [ ] Everything in scope implemented per the spec
- [ ] Verification command(s) green
- [ ] Nenhum caminho para `skills/gm-*/` removida nem para shim

## Workflow

1. Implement; run the checklist.
2. Present the summary: the verification result first, then a risk-ranked reading order — what deserves a careful look and why, not a changelog.
3. Flip the first line of this file to `✅ Status: Complete` — **before** the commit, so the `✅` goes in it.
4. Commit from the worktree root, message ending with the trailer `Card: #120` — and put that commit to the human as a choice (*ação irreversível*), never as consent to be typed.
