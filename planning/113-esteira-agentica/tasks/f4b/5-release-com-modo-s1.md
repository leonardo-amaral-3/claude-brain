✅ Status: Complete
Onda: 1
Depende de: —
Toca: `skills/gm-release/SKILL.md`

# Task 5: `gm-release` absorve o hotfix como modo S1

## Context

You are implementing part of a larger feature. Read this first:
- **Spec**: [`planning/113-esteira-agentica/spec.md`](../../spec.md) — ALL requirements, technical decisions, patterns and standards. Follow it strictly; do not deviate. If reality contradicts the spec, STOP and follow the deviation protocol (do not improvise silently).
- **Emendas da fase**: [`planning/113-esteira-agentica/emendas/f4b.md`](../../emendas/f4b.md) — F4b-1 (I1, I2).
- **Card**: #120 (fase F4b do épico #113). O contrato da fase é o comentário `gm:spec-ref` do #120.

Seções que governam esta task: `### F4b — Skill esteira completa` ("O `gm-hotfix` vira o modo S1 do `release`"; "tirar das skills as regras específicas de um workspace"; "a revisão humana do hotfix contra o delta 3"), R9 (a): release e hotfix são parada humana, e `### Technical Decisions` (release e hotfix continuam manuais).

Premissas medidas na quebra: `skills/gm-release/SKILL.md:60` e `skills/gm-hotfix/SKILL.md:55` trazem o deploy de um workspace (o arquivo e o comando de deploy dele e a migration do ORM no boot); `skills/gm-hotfix/SKILL.md:3` e `:234` exigem revisão humana; `scripts/politica-teste.mjs` confere hoje, no `gm-hotfix`, `⟨critério expedite⟩` sob `**S1 criterion**` e `block the affected tenant or record`, e em `gm-release` (e nas outras entradas) a frase `nao assuma o de outro workspace`.

The code lives in the `claude-brain` repository (this worktree); run every git command from its root. Work happens on the branch `feat/120-skill-esteira` (already checked out).

This is task 5 of 8. As tasks de `Depende de:` já estão no código; outras desta onda correm ao mesmo tempo em outras worktrees e não estão aqui.

## Scope

Em `skills/gm-release/SKILL.md`, um modo S1 que leva o trilho expedite de `skills/gm-hotfix/SKILL.md` (leia; ele ainda existe nesta onda): prova do critério S1 pela política, limite de um por vez, card mínimo, branch `release/hotfix-*` da `main`, correção mínima com teste, PR para a `main`, verificação pós-deploy bloqueante, tag, back-merge na `dev` e o card de post-mortem aberto pela `gm-triage`. Continua manual e com `disable-model-invocation: true` (R9 a). Corrige I1 (o deploy e a migration vêm do `CLAUDE.md`/política do workspace, nunca escritos na skill) e I2 (revisão humana do PR só quando o workspace declara segundo humano; sem ele, G4 de IA mais a verificação bloqueante). Leva para o modo S1, ao pé da letra, as frases que o teste confere no `gm-hotfix` (`**S1 criterion**` com `⟨critério expedite⟩`, `block the affected tenant or record`), só marcadores entre os nove da política, e mantém os blocos carimbados intactos. Toda menção a `gm-spec`, `gm-implement`, `gm-ship`, `gm-hotfix` ou `gm-correcao` passa a apontar para o modo S1, a `esteira` ou o passo correspondente.

**Fora do escopo**: `skills/gm-release/trem.mjs`; apagar `skills/gm-hotfix/` e ajustar `scripts/politica-teste.mjs` (task 8); `skills/gm-triage/` (task 6).

## Verification

- `node scripts/skills-comum.mjs --check`, `node scripts/gm-release-trem-teste.mjs` e `node scripts/politica-teste.mjs` saem `0` (o `gm-hotfix` ainda existe nesta onda).
- o grep dos três termos do deploy do consumidor (I1) em `skills/gm-release/SKILL.md` vazio; `grep -c "S1 criterion" skills/gm-release/SKILL.md` ≥ 1; `head -6 skills/gm-release/SKILL.md` mostra `disable-model-invocation: true` — saídas no resumo.
- Acceptance criteria covered: R9 (a), Emenda F4b-1 I1 e I2.

## Completion Checklist

- [ ] Everything in scope implemented per the spec
- [ ] Verification command(s) green
- [ ] Nenhum caminho para `skills/gm-*/` removida nem para shim

## Workflow

1. Implement; run the checklist.
2. Present the summary: the verification result first, then a risk-ranked reading order — what deserves a careful look and why, not a changelog.
3. Flip the first line of this file to `✅ Status: Complete` — **before** the commit, so the `✅` goes in it.
4. Commit from the worktree root, message ending with the trailer `Card: #120` — and put that commit to the human as a choice (*ação irreversível*), never as consent to be typed.
