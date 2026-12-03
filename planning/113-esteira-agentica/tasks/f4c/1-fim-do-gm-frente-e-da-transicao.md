❌ Status: Not Started
Onda: 1
Depende de: —
Toca: `skills/gm-frente/`, `skills/_esteira/condutor.mjs`, `skills/_esteira/lib/despacho.mjs`, `skills/_esteira/lib/ondas.mjs`, `scripts/gm-frente-teste.mjs`, `scripts/condutor-teste.mjs`, `scripts/esteira-lib-teste.mjs`, `scripts/claude-falso.mjs`, `scripts/despacho-teste.mjs`

# Task 1: Sai o `gm-frente` e a forma antiga do despacho

## Context

You are implementing part of a larger feature. Read this first:
- **Spec**: [`planning/113-esteira-agentica/spec.md`](../../spec.md) — ALL requirements, technical decisions, patterns and standards. Follow it strictly; do not deviate. If reality contradicts the spec, STOP and follow the deviation protocol (do not improvise silently).
- **Emendas da fase**: [`planning/113-esteira-agentica/emendas/f4c.md`](../../emendas/f4c.md) — F4c-4 (arquivos fora da partição) e F4c-5 (a pasta de estado `gm-frente/` fica).
- **Card**: #121 (fase F4c do épico #113). O contrato da fase é o comentário `gm:spec-ref` do #121; os achados do G4 da F4b promovidos a esta fase estão nos comentários `[despacho]` do mesmo card.

Seções que governam esta task: `### Protocolo de despacho` ("a forma `PROXIMO: /gm-<skill>` continua aceita só até a F4c"), `### F4a — Condutor`, `### F4b` ("saem como skill: … e `gm-frente`") e `## Rollback`.

Premissas medidas na quebra (resumo do plano, no comentário `[despacho]` do #121): P1 (suíte de base verde), P2 (o carimbo pega toda pasta `skills/gm-*`, então `skills/gm-frente/SKILL.md` é alvo até sair), P3 (estado do condutor em `gm-frente/`, `condutor.mjs:126`, `:471`), P12 (`skills/_esteira/lib/despacho.mjs:5,40,64` ainda mapeia passo sem arquivo para `/gm-<skill>` e aceita `PROXIMO: /gm-…`; os cinco passos já existem em `skills/esteira/passos/`).

The code lives in the `claude-brain` repository (this worktree); run every git command from its root. Work happens on the branch `feat/121-regras-e-ensaio` (already checked out). O repo é **público**: nada de nome, caminho, card ou conteúdo de consumidor privado em arquivo, commit ou comentário. Nenhum teste chama `claude`, `codex`, `gh` ou a rede de verdade, nem escreve em `~/.claude/` ou na instalação viva: use os falsos do repo e um `CLAUDE_CONFIG_DIR` temporário.

This is task 1 of 7. As tasks de `Depende de:` já estão no código; outras desta onda correm ao mesmo tempo em outras worktrees e não estão aqui.

## Scope

Remover `skills/gm-frente/` inteira (`SKILL.md`, `frente.mjs`, `ondas.mjs`) e o que ainda aponta para ela no código e nos testes: `scripts/gm-frente-teste.mjs` passa a se chamar `scripts/condutor-teste.mjs` (`git mv`) e roda o `skills/_esteira/condutor.mjs` direto, sem o shim; `scripts/esteira-lib-teste.mjs` perde o caso do shim de `ondas.mjs`; os comentários de `condutor.mjs` e `lib/ondas.mjs` deixam de citar o shim, e o texto do argumento que o condutor gera deixa de dizer "gerado pelo /gm-frente" (e a asserção do teste acompanha). A pasta de estado e a trava continuam `gm-frente/` (Emenda F4c-5).

Fim da transição do protocolo: `lib/despacho.mjs` deixa de montar `/gm-<skill>` para passo sem arquivo (passo sem arquivo vira erro claro) e deixa de aceitar `PROXIMO: /gm-…` e `PARADA:` sem caso como última linha; o `claude-falso.mjs` deixa de emular a forma antiga, e os cenários do `condutor-teste.mjs` (e do `despacho-teste.mjs`, se cobrir a forma antiga) passam ao protocolo novo, sem perder nenhuma asserção de comportamento (sobreposição, teto, retomada, órfão, orçamento).

**Fora do escopo**: as cópias carimbadas que citam `/gm-frente` em texto (task 2), `CLAUDE.md` e docs (tasks 3 e 6), `scripts/gh-falso.mjs` e o ensaio (task 7).

## Verification

- Saem `0`: `node scripts/condutor-teste.mjs`, `node scripts/despacho-teste.mjs`, `node scripts/esteira-lib-teste.mjs`, `node scripts/gm-ship-merge-teste.mjs`, `node scripts/frente-estado-teste.mjs`, `node scripts/vagas-teste.mjs` e `node scripts/skills-comum.mjs --check`.
- `test ! -e skills/gm-frente && test ! -e scripts/gm-frente-teste.mjs`.
- `git grep -n "skills/gm-frente\|gm-frente/frente\|gm-frente/ondas" -- ':!planning' ':!CLAUDE.md' ':!docs' ':!README.md' ':!templates' ':!workspaces'` vazio.
- `git grep -n "PROXIMO: /gm-" -- skills/_esteira scripts/claude-falso.mjs` vazio.
- Acceptance criteria covered: `### Protocolo de despacho` (fim da transição), `### F4b` (sai o `gm-frente`), R8 continua provado pelo `condutor-teste.mjs`.

## Completion Checklist

- [ ] Everything in scope implemented per the spec
- [ ] Verification command(s) green
- [ ] Only the files in `Toca:` changed; code compiles; no unused imports/variables

## Workflow

1. Implement; run the checklist.
2. Present the summary: the verification result first, then a risk-ranked reading order — what deserves a careful look and why, not a changelog.
3. Flip the first line of this file to `✅ Status: Complete` — **before** the commit, so the `✅` goes in it.
4. Commit from the worktree root, message ending with the trailer `Card: #121` — and put that commit to the human as a choice (*ação irreversível*), never as consent to be typed.
