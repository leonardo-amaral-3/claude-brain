❌ Status: Not Started
Onda: 4
Depende de: 3
Toca: `brain-mcp/src/tools.ts`, `brain-mcp/src/descricoes.ts`, `brain-mcp/scripts/memoria-teste.mjs`

# Task 4: Superfície das tools — resposta do `lembrar`, descrições e `read_doc` canônico

## Context

You are implementing part of a larger feature. Read this first:
- **Spec**: [`planning/100-brain-for-work/spec.md`](../../spec.md) — ALL requirements, technical decisions, patterns and standards. Follow it strictly; do not deviate. If reality contradicts the spec, STOP and follow the deviation protocol (do not improvise silently).
- **Card**: #103 (fase F3 do épico #100). O contrato da fase é o comentário `gm:spec-ref` do #103.

The code lives in the `claude-brain/` repository (this worktree, `/home/leo/pessoal/claude-brain-103-destino-dos-dados`) — **its own git repository**; run every git command from inside it. Work happens on the feature branch named in the spec's `## Execution` (`feat/103-destino-dos-dados`, already checked out by `/gm-implement`).

This is task 4 of 4 — a última: ela fecha o portão da fase. As tasks de `Depende de:` já estão no código; outras desta onda correm ao mesmo tempo em outras worktrees e não estão aqui.

Premissas medidas em que esta task se apoia (resumo do `/gm-plan-tasks` da F3, comentário `[despacho]` no #103):
- `registrarDecisao` devolve `publicacao: {onde, motivo}` (task 3).
- O handler do `lembrar` (`tools.ts`, `registerTool("lembrar")`) monta o texto `Registrado como #…`; a
  descrição de `escopo` é a de hoje; a de `alvo` vem de `descricoes.ts` (F1).
- `read_doc` (`tools.ts:189-192`) compara `resolve()` com as raízes, sem `realpath`.
- A referência congelada existe fora do repo, em `<WS>/claude/brain-referencia/2026-12-02/`, com
  `tools-list.json` (`instructions` e `tools`) e o snapshot `brain.db`; o pack privado está em
  `<WS>/claude/packs/<ID>/`. O snapshot da referência é só leitura: copie-o para pasta temporária.
- O modo privado de `scripts/config-efetiva-teste.mjs` (F1, fora da partição da F3) compara o `alvo` com a
  referência congelada e fica vermelho depois desta task, de propósito (spec, `### F3`: "a de `alvo` é
  comparada com esse texto novo"). Não o altere; a pendência está registrada no cofre e no #103. O modo
  público dele, que é o portão, não compara `alvo`.

**Repo público, índice vivo e instalação:** nenhum termo do consumidor privado no repo, no commit ou no
corpo da PR (só os marcadores `<WS>`, `<ID>`, `<INSTALACAO>`). Smoke e eval com `BRAIN_DB` num snapshot
temporário e `BRAIN_CONFIG` numa cópia temporária do config vivo mais a chave `pack` apontando o pack
privado — nunca a config viva, o banco vivo nem `<INSTALACAO>/`. Build só o da worktree.

## Scope

- `### F3 — Destino dos dados`, o item `tools.ts` inteiro (linha `Publicada em`/`Não publicada` só com
  motivo não vazio; descrição nova de `escopo`; `read_doc` com `realpathSync` no alvo e em cada raiz) e o
  texto novo de `alvo` em `descricoes.ts`, sem tocar as outras três strings. R3.4 e R3.7.
- Caso de `memoria-teste.mjs` de `## Plano de testes` › F3: `read_doc` recusa link simbólico para fora
  das raízes e tolera raiz inexistente.
- Equivalência (spec, `### F3`, e o argumento do despacho): `tools/list` e `instructions` do servidor
  do `dist/` da worktree, subido com a cópia temporária do config + `pack` e `BRAIN_SOMENTE_CONSULTA=1`,
  iguais byte a byte a `tools-list.json`, exceto `alvo` do `vizinhanca` (igual ao texto novo da spec) e
  `escopo` do `lembrar` (igual ao texto novo da spec). O script da comparação mora fora do repo, em pasta
  temporária; o resultado entra no resumo como "igual" ou com a diferença, sem conteúdo privado.

**Fora desta task:** `CLAUDE.md` (a linha de portão é da F5); `scripts/config-efetiva-teste.mjs`.

## Verification

- Command(s) that must pass, todos código `0` (de `brain-mcp/`, salvo indicação): `npx tsc -p tsconfig.json
  --noEmit`; `npm run build` (na worktree); `node scripts/memoria-teste.mjs`; da raiz,
  `node scripts/config-efetiva-teste.mjs`; `npm run smoke` com o snapshot; `npm run eval -- --base
  origin/dev` com o snapshot e a cópia do config + `pack`, com delta `+0.000` e "Nenhum caso mudou de
  posição."; a comparação de equivalência acima, sem diferença fora das duas strings novas.
- Acceptance criteria covered: R3.4, R3.7; o portão da F3 em `## Plano de testes` › F3.

## Completion Checklist

- [ ] Everything in scope implemented per the spec
- [ ] Verification command(s) green
- [ ] Code compiles; no unused imports/variables

## Workflow

1. Implement; run the checklist.
2. Present the summary: the verification result first, then a risk-ranked reading order — what deserves a careful look and why, not a changelog.
3. Flip the first line of this file to `✅ Status: Complete` — **before** the commit, so the `✅` goes in it.
4. Commit from inside `claude-brain/`, message ending with the trailer `Card: #103` — and put that commit to the human as a choice (*ação irreversível*), never as consent to be typed.
