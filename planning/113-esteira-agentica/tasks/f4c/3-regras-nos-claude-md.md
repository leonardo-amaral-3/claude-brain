❌ Status: Not Started
Onda: 3
Depende de: 1, 4, 5, 7
Toca: `CLAUDE.md`, `workspaces/pessoal/CLAUDE.md`, `templates/CLAUDE.example.md`

# Task 3: As regras novas nos `CLAUDE.md` e no template

## Context

You are implementing part of a larger feature. Read this first:
- **Spec**: [`planning/113-esteira-agentica/spec.md`](../../spec.md) — ALL requirements, technical decisions, patterns and standards. Follow it strictly; do not deviate. If reality contradicts the spec, STOP and follow the deviation protocol (do not improvise silently).
- **Emendas da fase**: [`planning/113-esteira-agentica/emendas/f4c.md`](../../emendas/f4c.md) — F4c-4.
- **Card**: #121 (fase F4c do épico #113). O contrato da fase é o comentário `gm:spec-ref` do #121; os achados do G4 da F4b promovidos a esta fase estão nos comentários `[despacho]` do mesmo card.

Seções que governam esta task: `### F4c`, `### F0` (as regras que a F0 pôs no `CLAUDE.md` do repo são o modelo), R1, R8 (a linha `Paralelo`), R9, `## Plano de testes` e o achado 3 do comentário `[despacho]` do #121 (os itens *Deploy* e *Migrations* de `## Convenções da esteira`, que o `gm-release` lê em `skills/gm-release/SKILL.md:60,148`).

Premissas medidas na quebra (resumo do plano, no comentário `[despacho]` do #121): P1, P13 (`workspaces/pessoal/CLAUDE.md` ainda traz "skills `gm-*` têm `disable-model-invocation: true` (peça o comando…)" e "nada de commit sem aprovação explícita"; o `CLAUDE.md` do repo já tem a regra nova desde a F0, mas as linhas de suíte de `## A esteira`, item 3, ainda citam `skills/gm-frente/` e `gm-frente-teste.mjs`).

The code lives in the `claude-brain` repository (this worktree); run every git command from its root. Work happens on the branch `feat/121-regras-e-ensaio` (already checked out). O repo é **público**: nada de nome, caminho, card ou conteúdo de consumidor privado em arquivo, commit ou comentário. Nenhum teste chama `claude`, `codex`, `gh` ou a rede de verdade, nem escreve em `~/.claude/` ou na instalação viva: use os falsos do repo e um `CLAUDE_CONFIG_DIR` temporário.

This is task 3 of 7. As tasks de `Depende de:` já estão no código; outras desta onda correm ao mesmo tempo em outras worktrees e não estão aqui.

## Scope

Trocar as regras antigas pelas novas, iguais às que a F0 pôs em `## A esteira` do `CLAUDE.md` do repo (o humano passa contexto, o Claude conduz pela `esteira`, paradas só nos casos a–e com `gm:parada`, só o `gm-release` com `disable-model-invocation`, commit e push na branch do card são do Claude com a verificação verde, merge na `dev` pelo `merge-dev.mjs`, `main` só humano), em `workspaces/pessoal/CLAUDE.md` (a parte genérica que o `sync push` monta; o marcador `<!-- privado: … -->` fica intacto) e em `templates/CLAUDE.example.md` (que também passa a documentar *Deploy* e *Migrations* em `## Convenções da esteira`, e a linha `Paralelo` sem `/gm-frente`).

No `CLAUDE.md` do repo, as linhas de portão de teste de `## A esteira` (itens 2 e 3) passam aos caminhos e testes que existem depois das tasks 1, 4, 5 e 7: o condutor (`skills/_esteira/condutor.mjs` → `scripts/condutor-teste.mjs`), a esteira-lib, o painel (`painel-teste.mjs`), o portão (`portao-*-teste.mjs`), o QA (`qa-teste.mjs`), o despacho, as vagas e o estado da frente, o `sync` (`install.*`, `sync.*`, `manifesto.json` → `scripts/sync-teste.mjs`), o hook de contexto (`hooks/brain-contexto.js` → `scripts/brain-contexto-teste.mjs`) e o ensaio (`scripts/esteira-ensaio.mjs`, que a F4c exige verde para mergear). Cada linha nomeia só teste que existe (`ls scripts/*-teste.mjs`).

**Fora do escopo**: `docs/` e `README.md` (task 6); a seção `## Board` e as coordenadas (não mudam).

## Verification

- Para cada `scripts/*.mjs` citado no `CLAUDE.md`: `test -f` sai `0` (rode o laço e cole a saída no resumo).
- `grep -n "disable-model-invocation\|aprovação explícita\|peça o comando\|gm-frente" CLAUDE.md workspaces/pessoal/CLAUDE.md templates/CLAUDE.example.md` só mostra a regra nova (o `gm-release` com `disable-model-invocation`).
- Saem `0`: `node scripts/skills-comum.mjs --check` e `node scripts/classificar-parada-teste.mjs` (que lê o `CLAUDE.md`).
- Acceptance criteria covered: `### F4c` (regras), R1, R9, achado 3 do #121.

## Completion Checklist

- [ ] Everything in scope implemented per the spec
- [ ] Verification command(s) green
- [ ] Only the files in `Toca:` changed; code compiles; no unused imports/variables

## Workflow

1. Implement; run the checklist.
2. Present the summary: the verification result first, then a risk-ranked reading order — what deserves a careful look and why, not a changelog.
3. Flip the first line of this file to `✅ Status: Complete` — **before** the commit, so the `✅` goes in it.
4. Commit from the worktree root, message ending with the trailer `Card: #121` — and put that commit to the human as a choice (*ação irreversível*), never as consent to be typed.
