❌ Status: Not Started
Onda: 2
Depende de: 1
Toca: `skills/_comum/convencoes.md`, `skills/esteira/SKILL.md`, `skills/esteira/passos/especificar.md`, `skills/esteira/passos/planejar.md`, `skills/esteira/passos/implementar.md`, `skills/esteira/passos/entregar.md`, `skills/esteira/passos/qa.md`, `skills/gm-card/SKILL.md`, `skills/gm-release/SKILL.md`, `skills/gm-triage/SKILL.md`, `scripts/classificar-parada.mjs`, `scripts/classificar-parada-teste.mjs`, `scripts/skills-comum-teste.mjs`

# Task 2: `_comum/convencoes.md` com a regra nova, e o recarimbo

## Context

You are implementing part of a larger feature. Read this first:
- **Spec**: [`planning/113-esteira-agentica/spec.md`](../../spec.md) — ALL requirements, technical decisions, patterns and standards. Follow it strictly; do not deviate. If reality contradicts the spec, STOP and follow the deviation protocol (do not improvise silently).
- **Emendas da fase**: [`planning/113-esteira-agentica/emendas/f4c.md`](../../emendas/f4c.md) — F4c-4 (as cópias carimbadas e o `qa.md`).
- **Card**: #121 (fase F4c do épico #113). O contrato da fase é o comentário `gm:spec-ref` do #121; os achados do G4 da F4b promovidos a esta fase estão nos comentários `[despacho]` do mesmo card.

Seções que governam esta task: `### F4c` ("o `Modo despachado` vira a regra padrão; `Como perguntar` vale só para a R9"), R1, R9, R10, R11, `### Protocolo de despacho` e as Emendas F4b-3 e F4b-5 (`emendas/f4b.md`), que mitigaram nos passos o que esta task corrige na fonte.

Premissas medidas na quebra (resumo do plano, no comentário `[despacho]` do #121): P1, P2, P9 (`skills/esteira/passos/qa.md:37,42` cita `skills/_esteira/qa/qa.mjs` relativo ao repo), P11 (`scripts/classificar-parada.mjs` tira as categorias da tabela do `## Modo despachado`), e o achado 1 do comentário `[despacho]` do #121 (a linha "Merge na dev… caso=c até a F2", os exemplos com skills removidas e o `PROXIMO: /gm-<skill>` do item 1 de `## Convenções de saída`).

The code lives in the `claude-brain` repository (this worktree); run every git command from its root. Work happens on the branch `feat/121-regras-e-ensaio` (already checked out). O repo é **público**: nada de nome, caminho, card ou conteúdo de consumidor privado em arquivo, commit ou comentário. Nenhum teste chama `claude`, `codex`, `gh` ou a rede de verdade, nem escreve em `~/.claude/` ou na instalação viva: use os falsos do repo e um `CLAUDE_CONFIG_DIR` temporário.

This is task 2 of 7. As tasks de `Depende de:` já estão no código; outras desta onda correm ao mesmo tempo em outras worktrees e não estão aqui.

## Scope

Reescrever a fonte `skills/_comum/convencoes.md` para o fluxo que ficou: `## Modo despachado` deixa de ser exceção e vira a regra padrão (o Claude conduz; a pergunta ao humano só existe nos casos a–e da R9, sempre com `<!-- gm:parada caso=<a-e> -->`); `## Como perguntar e como aprovar` passa a valer só para essas paradas; `## Convenções de saída` fecha pelo protocolo (`PROXIMO: passo:<id> [args]`, `PARADA caso=<a-e>: <motivo>`, `FIM: <resumo>`); a tabela sai das skills removidas, do `/gm-frente` e do "até a F2" (o merge na `dev` segue o `merge-dev.mjs` com G4, QA e painel). Depois, `node scripts/skills-comum.mjs` sem `--check` recarimba as cópias, e as frases "esta seção prevalece" que a F4b pôs nos passos e no `gm-card` só para contornar a fonte velha saem, onde a fonte nova as torna redundantes.

Acompanham a tabela: `scripts/classificar-parada.mjs` e seu teste, se as categorias mudarem; `scripts/skills-comum-teste.mjs`, se uma fixture citar texto que mudou. E o `skills/esteira/passos/qa.md` passa à mesma convenção de caminho dos outros passos (`<skills>/_esteira/…`, absoluto, definido no topo, Emenda F4b-5), para rodar da worktree de um repo que não é o `claude-brain`.

**Fora do escopo**: `CLAUDE.md`, `workspaces/`, `templates/` (task 3); `docs/` e `README.md` (task 6); o código do condutor e do despacho (task 1).

## Verification

- Saem `0`: `node scripts/skills-comum.mjs --check`, `node scripts/skills-comum-teste.mjs`, `node scripts/classificar-parada-teste.mjs`, `node scripts/politica-teste.mjs`, `node scripts/gm-spec-sensivel-teste.mjs`, `node scripts/gm-triage-jev-teste.mjs` e `node scripts/gm-release-trem-teste.mjs`.
- `git grep -nE "gm-frente|gm-spec\b|gm-ship|gm-implement|gm-correcao|gm-hotfix|PROXIMO: /gm-" -- skills` só mostra menção histórica explícita (liste-as no resumo, com o porquê).
- `grep -n "skills/_esteira/qa/qa.mjs" skills/esteira/passos/qa.md` vazio.
- Acceptance criteria covered: R1 (toda pergunta com marcador), R9 (só os casos a–e), `### F4c` (regra padrão), achado 1 e o achado do `qa.md` dos comentários do #121.

## Completion Checklist

- [ ] Everything in scope implemented per the spec
- [ ] Verification command(s) green
- [ ] Only the files in `Toca:` changed; code compiles; no unused imports/variables

## Workflow

1. Implement; run the checklist.
2. Present the summary: the verification result first, then a risk-ranked reading order — what deserves a careful look and why, not a changelog.
3. Flip the first line of this file to `✅ Status: Complete` — **before** the commit, so the `✅` goes in it.
4. Commit from the worktree root, message ending with the trailer `Card: #121` — and put that commit to the human as a choice (*ação irreversível*), never as consent to be typed.
