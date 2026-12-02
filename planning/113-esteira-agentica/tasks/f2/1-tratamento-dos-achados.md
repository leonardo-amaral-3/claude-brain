❌ Status: Not Started
Onda: 1
Depende de: —
Toca: `skills/_esteira/lib/tratamento.mjs`, `scripts/portao-tratamento-teste.mjs`

# Task 1: Tratamento dos achados (R3) e autor permitido (R11)

## Context

You are implementing part of a larger feature. Read this first:
- **Spec**: [`planning/113-esteira-agentica/spec.md`](../../spec.md) — ALL requirements, technical decisions, patterns and standards. Follow it strictly; do not deviate. If reality contradicts the spec, STOP and follow the deviation protocol (do not improvise silently). Sections for this phase: `### F2 — Portão de achados`, `## Contratos`, `## Partição de arquivos` › F2, R3, R5, R6, R11.
- **Emendas da F2**: [`planning/113-esteira-agentica/emendas/f2.md`](../../emendas/f2.md) — E1 a E4 bind this task as much as the spec.
- **Card**: #117 (fase F2 do épico #113). The phase contract is the `gm:spec-ref` comment on #117. Commits carry `Card: #117`, never the epic's number.

The code lives in the `claude-brain` repository (this worktree) — **its own git repository**; run every git command from inside it. Work happens on the feature branch named in the spec's `## Execution` (already checked out by `/gm-implement`).

This is task 1 of 7. As tasks de `Depende de:` já estão no código; outras desta onda correm ao mesmo tempo em outras worktrees e não estão aqui.

Premissas medidas em que esta task se apoia (comentário `[despacho]` do plano de tasks no #117): P1 (`authorAssociation` por comentário no `gh pr view`) e P7 (`merge-dev.mjs` já filtra por `AUTORES_G4`; `lerG4` aceita `refutado:\s*\S.*`, que é o furo que esta task fecha).

**Repo público; instalação e `~/.claude` só leitura.** Nada de nome, caminho ou conteúdo de consumidor privado. Testes rodam num diretório temporário e nunca chamam `gh`, `claude`, `codex` nem a rede. Mexa só nos arquivos de `Toca:`.

## Scope

- Módulo novo `skills/_esteira/lib/tratamento.mjs` (E1): lê o comentário `<!-- gm:g4 rodada=<rodada> -->` do contrato `### Tratamento` e decide, achado por achado, se o tratamento vale pelo R3 — `corrigido em <sha>` (ancestral do head e fora da `dev` antes da PR), `refutado:` com `arquivo:linha` ou saída de comando, `alta` refutado só com `concorda: <id_parecer>` de **outro** papel conferido contra o JSON desse parecer, `card #<n>` aberto e citando a PR, `aceito:` só para `baixa` (em lote).
- Autor permitido (R11): só conta comentário de login em `autores` (recebido como parâmetro; padrão o dono do repo) **e** com `authorAssociation` de escrita, partindo do filtro que a F0 já pôs em `merge-dev.mjs`.
- O que é consulta externa (ancestralidade no git, estado do card, JSON do parecer) entra por funções injetadas, para o módulo ser testável sem rede. Esta task não lê config, não chama `gh` e não mexe em `merge-dev.mjs` (task 5).

## Verification

- Command(s) that must pass: `node scripts/portao-tratamento-teste.mjs` (código 0), cobrindo da lista de testes da `### F2`: achado sem linha; sha fora do range; squash/rebase (sha que não é ancestral do head); card fechado ou sem citar a PR; `alta` refutado sem `concorda`; `concorda` que não bate com o JSON; comentário de autor não permitido; `aceito:` em achado que não é `baixa`.
- Acceptance criteria covered: R3, R11 (a parte de autor do portão).

## Completion Checklist

- [ ] Everything in scope implemented per the spec
- [ ] Verification command(s) green
- [ ] Code compiles; no unused imports/variables

## Workflow

1. Implement; run the checklist.
2. Present the summary: the verification result first, then a risk-ranked reading order — what deserves a careful look and why, not a changelog.
3. Flip the first line of this file to `✅ Status: Complete` — **before** the commit, so the `✅` goes in it.
4. Commit from inside the repo, message ending with the trailer `Card: #117` — and put that commit to the human as a choice (*ação irreversível*), never as consent to be typed.
