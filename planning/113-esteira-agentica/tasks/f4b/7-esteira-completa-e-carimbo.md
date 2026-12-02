❌ Status: Not Started
Onda: 2
Depende de: 1, 2, 3, 4, 5, 6
Toca: `skills/esteira/SKILL.md`, `skills/esteira/passos/especificar.md`, `skills/esteira/passos/planejar.md`, `skills/esteira/passos/implementar.md`, `skills/esteira/passos/entregar.md`, `scripts/skills-comum.mjs`, `scripts/skills-comum-teste.mjs`

# Task 7: A `esteira` completa e o carimbo nos passos

## Context

You are implementing part of a larger feature. Read this first:
- **Spec**: [`planning/113-esteira-agentica/spec.md`](../../spec.md) — ALL requirements, technical decisions, patterns and standards. Follow it strictly; do not deviate. If reality contradicts the spec, STOP and follow the deviation protocol (do not improvise silently).
- **Emendas da fase**: [`planning/113-esteira-agentica/emendas/f4b.md`](../../emendas/f4b.md) — F4b-1 (I5), F4b-2 e F4b-3.
- **Card**: #120 (fase F4b do épico #113). O contrato da fase é o comentário `gm:spec-ref` do #120.

Seções que governam esta task: `### Protocolo de despacho`, `### F0` (a `esteira` fina, R2b), `### F4a` (o condutor `skills/_esteira/condutor.mjs`, o semáforo e o orçamento), `### F4b`, R1, R2b, R8, R9, R10 e R11.

Premissas medidas na quebra: `scripts/skills-comum.mjs` só escolhe alvos `skills/gm-*/SKILL.md`, "todos ou nenhum" dos três cabeçalhos comuns, e os opcionais só onde a skill já tem os três; `skills/esteira/passos/qa.md` (F3) não tem nenhum dos cabeçalhos e por isso fica "sem bloco"; `scripts/skills-comum-teste.mjs` usa `gm-ship`, `gm-explore` e `gm-correcao` como fixture, e essas três saem na task 8. A F4a reescreve o condutor ao mesmo tempo que esta fase: a CLI dele não é contrato.

The code lives in the `claude-brain` repository (this worktree); run every git command from its root. Work happens on the branch `feat/120-skill-esteira` (already checked out).

This is task 7 of 8. As tasks de `Depende de:` já estão no código; outras desta onda correm ao mesmo tempo em outras worktrees e não estão aqui.

## Scope

- `skills/esteira/SKILL.md` completa (parte da fina da F0): a description continua disparando com contexto em linguagem natural (pedido, bug, ideia, resumo colado, "implementa", "corrige"); o corpo roteia — entende pelo cérebro, divide em frentes, um card por frente pela `gm-triage`/`gm-card`, painel sob demanda (R2b) — e conduz cada frente pelos passos `especificar → planejar → implementar → entregar` (e `qa`), **cada passo na sua sessão** (I5), no formato do `### Protocolo de despacho`. Frente longa ou várias frentes: o condutor `../_esteira/condutor.mjs`, cuja forma de chamar a sessão lê do cabeçalho `// Uso` do próprio script antes de lançar (não fixe flags aqui). A `esteira` nunca carrega dois passos no mesmo contexto. Paradas só da R9, com `<!-- gm:parada caso=<a-e> -->`; release e hotfix (modo S1) são do `gm-release` e do humano. Leva os três cabeçalhos comuns.
- `scripts/skills-comum.mjs`: alvos passam a ser `skills/gm-*/SKILL.md`, `skills/esteira/SKILL.md` e `skills/esteira/passos/*.md`, com a mesma regra de "todos ou nenhum". Rode-o sem `--check` para carimbar a `esteira` e os passos das tasks 1–4.
- `scripts/skills-comum-teste.mjs`: as fixtures passam a usar skills que ficam (`gm-release`, `gm-card`, `gm-triage`), e um cenário novo prova que um passo em `skills/esteira/passos/` com os cabeçalhos é carimbado e um sem nenhum (como o `qa.md`) fica intocado.

**Fora do escopo**: `skills/esteira/passos/qa.md` (F3); `skills/_comum/convencoes.md` (F4c); o condutor e `skills/gm-frente/**` (F4a); apagar as skills antigas (task 8).

## Verification

- `node scripts/skills-comum.mjs --check` e `node scripts/skills-comum-teste.mjs` saem `0`; a saída do `--check` lista `esteira` e os quatro passos como `igual`.
- `git diff --stat -- skills/esteira/passos/qa.md` vazio.
- `grep -nE "Skill tool|/gm-(spec|plan-tasks|implement|ship|correcao)" skills/esteira/SKILL.md` vazio fora dos blocos carimbados — saída no resumo.
- Acceptance criteria covered: R1, R2b, R8 (frentes e passos em sessões próprias), R9, R11, Emenda F4b-1 I5.

## Completion Checklist

- [ ] Everything in scope implemented per the spec
- [ ] Verification command(s) green
- [ ] A description da `esteira` ainda casa com pedido em linguagem natural

## Workflow

1. Implement; run the checklist.
2. Present the summary: the verification result first, then a risk-ranked reading order — what deserves a careful look and why, not a changelog.
3. Flip the first line of this file to `✅ Status: Complete` — **before** the commit, so the `✅` goes in it.
4. Commit from the worktree root, message ending with the trailer `Card: #120` — and put that commit to the human as a choice (*ação irreversível*), never as consent to be typed.
