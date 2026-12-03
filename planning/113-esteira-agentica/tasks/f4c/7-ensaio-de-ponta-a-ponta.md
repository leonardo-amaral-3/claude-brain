❌ Status: Not Started
Onda: 2
Depende de: 1
Toca: `scripts/esteira-ensaio.mjs`, `scripts/gh-falso.mjs`, `scripts/fixtures/esteira-ensaio/`

# Task 7: O ensaio de ponta a ponta (`scripts/esteira-ensaio.mjs`)

## Context

You are implementing part of a larger feature. Read this first:
- **Spec**: [`planning/113-esteira-agentica/spec.md`](../../spec.md) — ALL requirements, technical decisions, patterns and standards. Follow it strictly; do not deviate. If reality contradicts the spec, STOP and follow the deviation protocol (do not improvise silently).
- **Emendas da fase**: [`planning/113-esteira-agentica/emendas/f4c.md`](../../emendas/f4c.md) — F4c-3 (`claude-falso`, não `claude` real).
- **Card**: #121 (fase F4c do épico #113). O contrato da fase é o comentário `gm:spec-ref` do #121; os achados do G4 da F4b promovidos a esta fase estão nos comentários `[despacho]` do mesmo card.

Seções que governam esta task: `### F4c` (o ensaio e o que ele prova), R1, R8, R9 (b e d), R10, `### Protocolo de despacho`, `### F4a — Condutor` (vagas, orçamento, várias frentes) e `## Plano de testes` ("a F4c só mergeia com o ensaio verde").

Premissas medidas na quebra (resumo do plano, no comentário `[despacho]` do #121): P1, P8 (`scripts/gh-falso.mjs` já guarda estado em `comentarios/` e `prs/`; `scripts/claude-falso.mjs` entende `[esteira passo=…]`, responde `PROXIMO: passo:`/`PARADA caso=`/`FIM:` e grava `sessoes.jsonl` com horário de início e fim; o teste do condutor já prova sobreposição), P12.

The code lives in the `claude-brain` repository (this worktree); run every git command from its root. Work happens on the branch `feat/121-regras-e-ensaio` (already checked out). O repo é **público**: nada de nome, caminho, card ou conteúdo de consumidor privado em arquivo, commit ou comentário. Nenhum teste chama `claude`, `codex`, `gh` ou a rede de verdade, nem escreve em `~/.claude/` ou na instalação viva: use os falsos do repo e um `CLAUDE_CONFIG_DIR` temporário.

This is task 7 of 7. As tasks de `Depende de:` já estão no código; outras desta onda correm ao mesmo tempo em outras worktrees e não estão aqui.

## Scope

Um script que monta, numa pasta temporária, um repo de brinquedo local (com `origin` bare local, `dev`, um `CLAUDE.md` mínimo com `Paralelo`), põe `gh` falso com estado (issues, comentários, PRs) e `claude-falso` à frente do `PATH`, com `CLAUDE_CONFIG_DIR` temporário, e roda o `skills/_esteira/condutor.mjs` de verdade (o mesmo que a `esteira` lança) em três cenários:

1. **Duas frentes** a partir de um contexto: dois cards, dois condutores sob o mesmo semáforo de vagas, cada um com uma onda de duas tasks. Prova R8: os intervalos das sessões das duas frentes se sobrepõem, e as duas tasks de uma onda rodam em worktrees distintas ao mesmo tempo; as duas frentes chegam à PR (no `gh` falso).
2. **Paradas induzidas**: um cenário de orçamento estourado (orçamento em sessões baixo → `PARADA caso=d`) e um de escolha de produto sem consenso (o `claude-falso` devolve `PARADA caso=b` no passo do painel). Os dois param, com o marcador `gm:parada` no card e o estado da frente parado.
3. **Não deve parar**: uma frente limpa vai até `FIM:` sem nenhuma `PARADA`.

Prova R1 sobre todo o registro (transcripts do `claude-falso`, comentários do `gh` falso, saída dos condutores): nenhuma pergunta ao humano sem `<!-- gm:parada caso=<a-e> -->`, e todo marcador está num caso da R9; o `release` fica fora. Sai `0` verde, `1` vermelho com a prova que falhou, `2` quando não conseguiu medir (ambiente). O `gh-falso.mjs` ganha só a superfície que o ensaio precisar (sem quebrar o teste do condutor); fixtures em `scripts/fixtures/esteira-ensaio/`.

**Fora do escopo**: `claude` real (Emenda F4c-3); `scripts/claude-falso.mjs` (é da task 1; se faltar comportamento nele, pare e diga qual); o `CLAUDE.md` (a task 3 põe o ensaio no portão).

## Verification

- Sai `0`: `node scripts/esteira-ensaio.mjs`, com a saída nomeando R1, R8 (sobreposição e worktrees distintas), R9 `caso=b`, R9 `caso=d` e o cenário que não para.
- Sai `1` quando induzido a falhar (rode uma vez com um defeito proposital, por exemplo uma pergunta sem marcador injetada pelo falso, e cole a saída no resumo; não commite o defeito).
- Saem `0` também: `node scripts/condutor-teste.mjs` (o `gh-falso.mjs` mudou) e `node scripts/despacho-teste.mjs`.
- Acceptance criteria covered: R1, R8, R9 (b, d e o caminho que não para), `## Plano de testes`.

## Completion Checklist

- [ ] Everything in scope implemented per the spec
- [ ] Verification command(s) green
- [ ] Only the files in `Toca:` changed; code compiles; no unused imports/variables

## Workflow

1. Implement; run the checklist.
2. Present the summary: the verification result first, then a risk-ranked reading order — what deserves a careful look and why, not a changelog.
3. Flip the first line of this file to `✅ Status: Complete` — **before** the commit, so the `✅` goes in it.
4. Commit from the worktree root, message ending with the trailer `Card: #121` — and put that commit to the human as a choice (*ação irreversível*), never as consent to be typed.
