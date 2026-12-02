❌ Status: Not Started
Onda: 4
Depende de: 6
Toca: `skills/_esteira/condutor.mjs`, `scripts/gm-frente-teste.mjs`

# Task 7: Entregar com painel, QA, correção e resumo no card

## Context

You are implementing part of a larger feature. Read this first:
- **Spec**: [`planning/113-esteira-agentica/spec.md`](../../spec.md) — ALL requirements, technical decisions, patterns and standards. Follow it strictly; do not deviate. If reality contradicts the spec, STOP and follow the deviation protocol (do not improvise silently). Sections for this phase: `### F4a — Condutor`, `## Contratos` (above all `### Protocolo de despacho` and `### Config`), `## Partição de arquivos` › F4a, R8, R9 (d), R10.
- **Emendas da F4a**: [`planning/113-esteira-agentica/emendas/f4a.md`](../../emendas/f4a.md) — E1 a E5 bind this task as much as the spec.
- **Card**: #119 (fase F4a do épico #113). The phase contract is the `gm:spec-ref` comment on #119. Commits carry `Card: #119`, never the epic's number.

The code lives in the `claude-brain` repository (this worktree) — **its own git repository**; run every git command from inside it. Work happens on the feature branch named in the spec's `## Execution` (already checked out by `/gm-implement`).

This is task 7 of 7. As tasks de `Depende de:` já estão no código; outras desta onda correm ao mesmo tempo em outras worktrees e não estão aqui.

Premissas medidas em que esta task se apoia (comentário `[despacho]` do plano de tasks no #119): P2, P3, P11, P13.

**Repo público; instalação e `~/.claude` só leitura.** Nada de nome, caminho ou conteúdo de consumidor privado. Testes rodam num diretório temporário, com `CLAUDE_CONFIG_DIR` temporário sempre que algo tocaria `<CLAUDE_HOME>`, e nunca chamam `gh`, `claude`, `codex` nem a rede (use `scripts/claude-falso.mjs`, `scripts/gh-falso.mjs`, `BRAIN_PAINEL_FALSO`, `BRAIN_JEV_FALSO`). F1, F2 e F3 (`painel.mjs`, `portao-pr.mjs`, `lib/*` do portão, `qa/`, `passos/qa.md`) são usados como estão, nunca reescritos. Mexa só nos arquivos de `Toca:`.

## Scope

- No condutor, a reta final da unidade, depois das ondas:
  - QA: com `qa` na config efetiva do repo, despacha o passo `qa` (F3, `skills/esteira/passos/qa.md`, como está) antes do painel; `PARADA caso=c` para a unidade;
  - painel `codigo` (E4): sem rodada para o head da branch, roda `executarPainel` no próprio processo com `reservar` ligado às vagas e ao orçamento, e passa a rodada ao `entregar`;
  - `entregar`: despacha o passo, que corrige os achados e só então abre a PR; head que andou → nova rodada na volta seguinte; laço limitado pelo orçamento e por uma guarda de voltas, como as `guardas` de hoje; `entregar --merge` no lugar do `ship-merge`.
- Resumo por etapa no card (R10): a cada mudança de etapa da unidade, um comentário curto no card com o que foi decidido sem o humano, as divergências do painel, o que foi refutado e por quê (do tratamento) e o custo até ali em sessões; na PR, o resumo final. Um comentário por etapa, nunca repetido na retomada.
- Não mexe no `painel.mjs`, no `portao-pr.mjs` nem no `qa.md`.

## Verification

- Command(s) that must pass: `node scripts/gm-frente-teste.mjs` (código 0), com `BRAIN_PAINEL_FALSO`, o `claude-falso` e o `gh-falso` com estado: painel com achado → `entregar` corrige → nova rodada no head novo → PR aberta; repo com `qa` → o passo `qa` roda antes do painel; `qa` em `PARADA caso=c` para a unidade; cada papel do painel ocupa vaga e conta no orçamento; um comentário de resumo por etapa, nenhum duplicado depois de uma retomada. Mais `node scripts/gm-ship-merge-teste.mjs`, `node scripts/esteira-lib-teste.mjs` e `node scripts/painel-teste.mjs`.
- Acceptance criteria covered: R10; R2 e R3 pelo lado do condutor (rodada no head antes da PR, achado corrigido antes de abrir); `### F4a` › "o condutor chama o passo `entregar`, que corrige os achados e só então abre a PR" e Resumo por etapa.

## Completion Checklist

- [ ] Everything in scope implemented per the spec and the emendas
- [ ] Verification command(s) green
- [ ] Code compiles; no unused imports/variables

## Workflow

1. Implement; run the checklist.
2. Present the summary: the verification result first, then a risk-ranked reading order — what deserves a careful look and why, not a changelog.
3. Flip the first line of this file to `✅ Status: Complete` — **before** the commit, so the `✅` goes in it.
4. Commit from inside the repo, message ending with the trailer `Card: #119` — and put that commit to the human as a choice (*ação irreversível*), never as consent to be typed.
