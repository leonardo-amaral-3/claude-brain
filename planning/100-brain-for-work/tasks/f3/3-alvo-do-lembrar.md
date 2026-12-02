❌ Status: Not Started
Onda: 3
Depende de: 1, 2
Toca: `brain-mcp/src/memoria.ts`, `brain-mcp/scripts/memoria-teste.mjs`

# Task 3: Alvo qualificado e opt-in de escrita no `lembrar`

## Context

You are implementing part of a larger feature. Read this first:
- **Spec**: [`planning/100-brain-for-work/spec.md`](../../spec.md) — ALL requirements, technical decisions, patterns and standards. Follow it strictly; do not deviate. If reality contradicts the spec, STOP and follow the deviation protocol (do not improvise silently).
- **Card**: #103 (fase F3 do épico #100). O contrato da fase é o comentário `gm:spec-ref` do #103. Decisões #3834, #3838 e #3841 (cofre).

The code lives in the `claude-brain/` repository (this worktree, `/home/leo/pessoal/claude-brain-103-destino-dos-dados`) — **its own git repository**; run every git command from inside it. Work happens on the feature branch named in the spec's `## Execution` (`feat/103-destino-dos-dados`, already checked out by `/gm-implement`).

This is task 3 of 4. As tasks de `Depende de:` já estão no código; outras desta onda correm ao mesmo tempo em outras worktrees e não estão aqui.

Premissas medidas em que esta task se apoia (resumo do `/gm-plan-tasks` da F3, comentário `[despacho]` no #103):
- `publicarDecisaoNoCard` (`memoria.ts:126-171`) só aceita `^#?(\d+)$`, procura o card no espelho sob
  `packageRoot/data` e publica no **primeiro** repo de `github.repos` que o tem.
- `config.efetiva.escrita` vem do resolvedor da F1: `null` sem a chave (legado), senão o objeto da config.
- `dataDir(config)` existe (task 1) e `grafo.resolver` qualificado existe (task 2).
- `registrarDecisao` espera o embedding (timeout de 30 s): o teste sobe com
  `node --import ./scripts/embeddings-falso-hook.mjs`, que troca `dist/embeddings.js` (e o Jev) por falsos.
- `dirDecisoes()` lê a raiz `decisao` da config: o teste usa `BRAIN_CONFIG` e `BRAIN_DB` temporários e
  `recarregarConfig()`; nunca a config viva, o banco vivo nem o cofre vivo.
- `scripts/gh-falso.mjs` (fora da partição da F3: não muda) grava **toda** chamada em
  `$FALSO_DIR/gh-chamadas.log` antes de responder; `issue view` ignora `--repo` (um `issues.json` só);
  `issue comment` está fora da superfície dele e sai `3`. Logo: a contagem de `issue comment` por repo se
  confere no log, e os casos de "qual repo tem o card" se montam pelo espelho em `dataDir`.

**Nenhuma publicação real:** o teste nunca alcança o GitHub — `gh` falso à frente do `PATH` (ou `temCard`
injetado) em todo caso. **Repo público:** fixtures com a loja fictícia (`minha-org/loja-api`, `#214`).

## Scope

- `### F3 — Destino dos dados`, o item `memoria.ts` inteiro: `alvoDoEscopo` (pura, exportada), cada
  ramo de motivo, `publicarDecisaoNoCard` por ela, `registrarDecisao` devolvendo `publicacao`, a ligação
  no grafo só às entidades qualificadas (R3.5) e o comentário de `:116`. R3.1, R3.2, R3.3 e o dado de R3.4.
- Falha do `gh` ao comentar continua melhor-esforço como hoje: a decisão local nunca cai, e `publicacao`
  não diz que publicou quando o comentário falhou.
- Casos de `memoria-teste.mjs` de `## Plano de testes` › F3: `alvoDoEscopo` em cada linha de R3.1–R3.3
  (inclusive `escrita: {}`, `escrita.comentarioNoCard: []`, forma qualificada em config legada e dois
  repos com o mesmo número); `registrarDecisao` contra banco temporário devolve `publicacao`, e o log do
  `gh` falso tem exatamente um `issue comment` no repo certo (ou nenhum).

**Fora desta task:** o texto da resposta da tool e a descrição de `escopo` (`tools.ts`, task 4).

## Verification

- Command(s) that must pass (de `brain-mcp/`): `npx tsc -p tsconfig.json --noEmit`, `npm run build` (na
  worktree) e `node scripts/memoria-teste.mjs`.
- Acceptance criteria covered: R3.1, R3.2, R3.3, R3.5 (ligação do `lembrar`), R3.4 (o dado).

## Completion Checklist

- [ ] Everything in scope implemented per the spec
- [ ] Verification command(s) green
- [ ] Code compiles; no unused imports/variables

## Workflow

1. Implement; run the checklist.
2. Present the summary: the verification result first, then a risk-ranked reading order — what deserves a careful look and why, not a changelog.
3. Flip the first line of this file to `✅ Status: Complete` — **before** the commit, so the `✅` goes in it.
4. Commit from inside `claude-brain/`, message ending with the trailer `Card: #103` — and put that commit to the human as a choice (*ação irreversível*), never as consent to be typed.
