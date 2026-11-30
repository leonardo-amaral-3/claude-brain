❌ Status: Not Started
Onda: 1
Depende de: —
Toca: `peso/regua.mjs`, `peso/regras-exemplo.json`, `scripts/peso-teste.mjs`

# Task 1: Régua, arquivo de regras e o esqueleto do teste

## Context

You are implementing part of a larger feature. Read this first:
- **Spec**: [`planning/96-peso-por-card/spec.md`](../spec.md) — ALL requirements, technical decisions, patterns and standards. Follow it strictly; do not deviate. If reality contradicts the spec, STOP and follow the deviation protocol (do not improvise silently).

The code lives in the `claude-brain/` repository (this worktree, `/home/leo/pessoal/claude-brain-96-peso-por-card`) — **its own git repository**; run every git command from inside it. Work happens on the feature branch named in the spec's `## Execution` (already checked out by `/gm-implement`).

This is task 1 of 6. As tasks de `Depende de:` já estão no código; outras desta onda correm ao mesmo tempo em outras worktrees e não estão aqui.

Premissas da spec em que esta task se apoia (`## Premissas medidas`): o formato do `## File Change Summary` e da linha `- Repo:` das specs; a linha de card `**Card:** #n`; o patch do compare com hunks `@@ -a,b +c,d @@`; Node v26 sem dependências.

**Repo público:** nenhum nome de empresa, repo de org, termo de domínio, pessoa ou dado real de PR em código, teste ou fixture. Use só os nomes inventados que a spec lista (`pessoa-alfa`, `loja`, `motor-a`, `#4242`, "Título Zeta"…).

## Scope

- `peso/regua.mjs`: todas as funções puras da spec, `### Arquivos e responsabilidades`, com as regras de
  `### Arquivo de regras (versao: 1)`, `### A régua`, `### Card de cada PR`, `### Previsto` passos 2–3
  (`primeiraVersao`, `arquivosDaSpec`), `linhasAntigas` (passo 2 de `### Desconto de bug`), `dividirCredito`
  e `semanaDe` (`### Entregue, oficial e crédito`). Os erros de regra seguem a forma de `ErroDeUso`
  da spec (código 2, sem ecoar o valor). Sem I/O de rede.
- `peso/regras-exemplo.json`: o exemplo inventado da spec.
- `scripts/peso-teste.mjs`: o esqueleto no molde de `scripts/gm-release-trem-teste.mjs` (`afirmar`, sai 0/1,
  nada fora de `tmpdir()`), com **só** os cenários puros que importam `regua.mjs`: R2; o `arquivosDaSpec` de R4;
  `dividirCredito` de R5 (sem relatório); `linhasAntigas` de R6; "card da PR"; e os erros de regra da linha
  "regras" que não precisam do CLI (JSON quebrado sem ecoar, regex inválida com o caminho da chave,
  casador vazio).
- NÃO entra aqui: `github.mjs`, o `gh` falso, `peso.mjs`, os cenários de ponta a ponta, docs.

## Verification

- Command(s) that must pass: `node scripts/peso-teste.mjs`
- Acceptance criteria covered: R2; partes puras de R4, R5, R6 e R8 (mensagens de erro de regra).

## Completion Checklist

- [ ] Everything in scope implemented per the spec
- [ ] Verification command(s) green
- [ ] Code compiles; no unused imports/variables

## Workflow

1. Implement; run the checklist.
2. Present the summary: the verification result first, then a risk-ranked reading order — what deserves a careful look and why, not a changelog.
3. Flip the first line of this file to `✅ Status: Complete` — **before** the commit, so the `✅` goes in it.
4. Commit from inside the repo, message ending with the trailer `Card: #96` — and put that commit to the human as a choice (*ação irreversível*), never as consent to be typed.
