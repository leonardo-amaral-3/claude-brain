❌ Status: Not Started
Onda: 1
Depende de: —
Toca: `brain-mcp/src/criterio.ts`, `scripts/qa-teste/criterio.mjs`

# Task 1: Núcleo do critério — tabela de eventos e máquina de estados

## Context

You are implementing part of a larger feature. Read this first:
- **Spec**: [`planning/113-esteira-agentica/spec.md`](../../spec.md) — ALL requirements, technical decisions, patterns and standards. Follow it strictly; do not deviate. If reality contradicts the spec, STOP and follow the deviation protocol (do not improvise silently).
- **Emendas da fase**: [`planning/113-esteira-agentica/emendas/f3.md`](../../emendas/f3.md) — F3-1 (testes em módulos) e F3-2 (tabela própria) valem para esta task.
- **Card**: #118 (fase F3 do épico #113). O contrato da fase é o comentário `gm:spec-ref` do #118.

Seções que governam esta task: R4 em `## Requisitos e critérios de aceite`, `### Critério (versao: 1)` em `## Contratos` e `### F3 — Critério de aceite e QA` (primeiro item).

Premissas em que ela se apoia (medidas na quebra, resumo no comentário `gm:tasks` do #118): P1 — o grafo apaga e reconstrói todas as entidades; P2 — `alvoDoEscopo` (`brain-mcp/src/memoria.ts`) já resolve o opt-in `escrita.comentarioNoCard` e é exportada.

The code lives in the `claude-brain/` repository (this worktree); run every git command from its root. Work happens on the branch `feat/118-criterio-e-qa` (already checked out).

This is task 1 of 7. As tasks de `Depende de:` já estão no código; outras desta onda correm ao mesmo tempo em outras worktrees e não estão aqui.

## Scope

Cria `brain-mcp/src/criterio.ts`, um módulo **puro de I/O de rede** (o `gh` entra por injeção) que:

- cria, com `CREATE TABLE IF NOT EXISTS`, a tabela de eventos do critério (Emenda F3-2) e só acrescenta linhas nela;
- faz `registrar`, `transicionar` e `listar` sobre o contrato `### Critério (versao: 1)`, com os estados e as exigências do R4 (evidência com `arquivos`, `sha256` e `head` para `verificado`; `fala_id` para `pulado`; texto alterado invalida a evidência; head novo devolve `verificado` a `aberto`), recusando com motivo toda transição sem o que o estado exige;
- expõe uma função que monta e publica o comentário público no card, só quando `alvoDoEscopo` (importada de `memoria.ts`, sem editá-la) autoriza pelo `escrita.comentarioNoCard`;
- expõe o que a passada do grafo (task 4) precisa ler para derivar a entidade `criterio:<repo>#<card>/<k>` e a aresta para `card:<repo>#<card>`.

Cria `scripts/qa-teste/criterio.mjs`, que importa o módulo do `brain-mcp/dist/` contra um banco SQLite temporário e prova cada regra acima, com o `gh` falso.

**Fora do escopo**: `grafo.ts`, `tools.ts`, `descricoes.ts` (task 4); conferir o `fala_id` contra o log de falas (é do portão da F2); o corredor `scripts/qa-teste.mjs` (task 2); `db.ts` (fora da partição da F3).

## Verification

- `cd brain-mcp && npm run build` sai `0`
- `node scripts/qa-teste/criterio.mjs` sai `0`, cobrindo: transições inválidas recusadas, push devolve `verificado` a `aberto`, texto alterado invalida a evidência, histórico só cresce, comentário só com o opt-in
- Acceptance criteria covered: R4

## Completion Checklist

- [ ] Everything in scope implemented per the spec
- [ ] Verification command(s) green
- [ ] Code compiles; no unused imports/variables

## Workflow

1. Implement; run the checklist.
2. Present the summary: the verification result first, then a risk-ranked reading order — what deserves a careful look and why, not a changelog.
3. Flip the first line of this file to `✅ Status: Complete` — **before** the commit, so the `✅` goes in it.
4. Commit from the repo root, message ending with the trailer `Card: #118` — and put that commit to the human as a choice (*ação irreversível*), never as consent to be typed.
