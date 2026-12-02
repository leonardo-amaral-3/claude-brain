❌ Status: Not Started
Onda: 3
Depende de: 1, 2
Toca: `docs/pack.md`, `CLAUDE.md`

# Task 4: Pack privado, `docs/pack.md` e o portão no `CLAUDE.md`

## Context

You are implementing part of a larger feature. Read this first:
- **Spec**: [`planning/100-brain-for-work/spec.md`](../../spec.md) — ALL requirements, technical decisions, patterns and standards. Follow it strictly; do not deviate. If reality contradicts the spec, STOP and follow the deviation protocol (do not improvise silently).
- **Card**: #101 (fase F1 do épico #100). O contrato da fase é o comentário `gm:spec-ref` do #101.

The code lives in the `claude-brain/` repository (this worktree, `/home/leo/pessoal/claude-brain-101-resolvedor-e-pack`) — **its own git repository**; run every git command from inside it. Work happens on the feature branch named in the spec's `## Execution` (already checked out by `/gm-implement`).

This is task 4 of 5. As tasks de `Depende de:` já estão no código; outras desta onda correm ao mesmo tempo em outras worktrees e não estão aqui.

Premissas medidas em que esta task se apoia: o `SINONIMOS` de domínio está em `brain-mcp/src/search.ts:29-49`
de `origin/dev` (menos `spec` e `esteira`); os exemplos de domínio estão em `tools.ts:113,118,505-511`; a
ordem das categorias é a de `sensivel.mjs:29`; os trechos de política vêm de `blocos/` da referência
congelada (task 1); o `brain.config.json` vivo não tem chave `pack` hoje.

**Repo público:** o pack privado e o `LEIA.md` ficam **fora** da worktree, em `<WS>/claude/packs/<ID>/`.
`docs/pack.md` e o `CLAUDE.md` usam só a loja fictícia e os marcadores de `## Execution`. **Não** edite o
`brain.config.json` vivo nem o `brain-workspaces.json` vivo: as duas linhas `pack` são do Leonardo, na
Validação em dev.

## Scope

- Fora do repo: `<WS>/claude/packs/<ID>/pack.json` (**R1.2**; valores ao pé da letra pela regra do último
  parágrafo de `### F1 — Formato do pack`, com `politica` inteira, inclusive a categoria
  `<categoria do pack>` e a `ordemCategorias`) e `<WS>/claude/packs/<ID>/LEIA.md` com as duas linhas
  (`### F1 — Docs, exemplos e portão`, último item).
- `docs/pack.md`, pelo primeiro item de `### F1 — Docs, exemplos e portão`.
- `CLAUDE.md`: só a linha do item 3 de `## A esteira` que o mesmo bloco manda acrescentar.

**Fora desta task:** `brain-mcp/brain.config.example.json` e `templates/brain-workspaces.example.json` não
ganham `pack`; a prova de equivalência com o pack (task 5).

## Verification

- Command(s) that must pass:
  - `node hooks/config-efetiva.cjs validar-pack <WS>/claude/packs/<ID>` (código 0);
  - `node hooks/config-efetiva.cjs politica` com um `BRAIN_WORKSPACES` temporário cuja entrada `<ID>`
    aponta o pack privado: código 0, e a saída contém cada arquivo de `blocos/dados/` da referência
    (conferência de que a política do pack está completa para a F2);
  - `node scripts/config-efetiva-teste.mjs` (código 0);
  - `git grep -n -i -F -f <referência>/termos.txt -- docs/pack.md` vazio, e o diff do `CLAUDE.md` também
    sem termo.
- Acceptance criteria covered: R1.2 (metade "pack privado" do critério R1.1 + R1.2, e `validar-pack`
  aceita o pack privado).

## Completion Checklist

- [ ] Everything in scope implemented per the spec
- [ ] Verification command(s) green
- [ ] Code compiles; no unused imports/variables

## Workflow

1. Implement; run the checklist.
2. Present the summary: the verification result first, then a risk-ranked reading order — what deserves a careful look and why, not a changelog.
3. Flip the first line of this file to `✅ Status: Complete` — **before** the commit, so the `✅` goes in it.
4. Commit from inside `claude-brain/`, message ending with the trailer `Card: #101` — and put that commit to the human as a choice (*ação irreversível*), never as consent to be typed.
