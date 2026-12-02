❌ Status: Not Started
Onda: 1
Depende de: —
Toca: `hooks/falas.js`, `skills/_esteira/lib/qa-evidencia.mjs`, `scripts/portao-qa-teste.mjs`

# Task 3: Registro de falas (R6) e evidência de QA no portão

## Context

You are implementing part of a larger feature. Read this first:
- **Spec**: [`planning/113-esteira-agentica/spec.md`](../../spec.md) — ALL requirements, technical decisions, patterns and standards. Follow it strictly; do not deviate. If reality contradicts the spec, STOP and follow the deviation protocol (do not improvise silently). Sections for this phase: `### F2 — Portão de achados`, `## Contratos`, `## Partição de arquivos` › F2, R3, R5, R6, R11.
- **Emendas da F2**: [`planning/113-esteira-agentica/emendas/f2.md`](../../emendas/f2.md) — E1 a E4 bind this task as much as the spec.
- **Card**: #117 (fase F2 do épico #113). The phase contract is the `gm:spec-ref` comment on #117. Commits carry `Card: #117`, never the epic's number.

The code lives in the `claude-brain` repository (this worktree) — **its own git repository**; run every git command from inside it. Work happens on the feature branch named in the spec's `## Execution` (already checked out by `/gm-implement`).

This is task 3 of 7. As tasks de `Depende de:` já estão no código; outras desta onda correm ao mesmo tempo em outras worktrees e não estão aqui.

Premissas medidas em que esta task se apoia (comentário `[despacho]` do plano de tasks no #117): P2 (`CLAUDE_HOME`), P3 (payload do `UserPromptSubmit` com `session_id` e `prompt`), P5 (`CLAUDE_CODE_SESSION_ATTENDED=0` medido numa sessão despachada; a herança pelo hook não foi medida, e por isso o marcador `[esteira passo=` é a segunda via) e P8 (a F2 escreve o hook, não o instala).

**Repo público; instalação e `~/.claude` só leitura.** Nada de nome, caminho ou conteúdo de consumidor privado. Testes rodam num diretório temporário e nunca chamam `gh`, `claude`, `codex` nem a rede. Mexa só nos arquivos de `Toca:`.

## Scope

- Hook novo `hooks/falas.js` (`UserPromptSubmit`): grava a linha da E3 em `<CLAUDE_HOME>/esteira/falas.jsonl`, só por acréscimo, criando a pasta se faltar. Nunca bloqueia nem atrasa o prompt: falha de escrita sai 0 em silêncio. CommonJS, sem dependência, no estilo dos outros hooks.
- Módulo novo `skills/_esteira/lib/qa-evidencia.mjs` (E1, E2): dado o array de critérios (forma do contrato `### Critério`), o head da PR, a política `qa` e o caminho do log, decide a condição de QA — `verificado` com `head` igual ao da PR e cada `sha256` conferindo com o arquivo; `pulado` só com `fala_id` que existe no log, `origem: "humano"` e hash conferindo (E3); qualquer outro estado recusa; sem `qa` na política, "não se aplica".
- Não registra o hook em settings nem em `sync.sh`/`install.*` (F4c). Não lê critérios do MCP (a F3 é dona da tool `criterio`).

## Verification

- Command(s) that must pass: `node scripts/portao-qa-teste.mjs` (código 0), com `CLAUDE_CONFIG_DIR` temporário: o hook grava uma linha por prompt e nunca sobrescreve; `origem: "despacho"` com o marcador e com `CLAUDE_CODE_SESSION_ATTENDED=0`; pulo sem fala no log recusado; pulo apontando fala de despacho recusado; hash adulterado recusado; `verificado` com head velho ou arquivo alterado recusado; `inconclusivo`/`aberto`/`reprovado` recusados; sem `qa` na política = não se aplica.
- Acceptance criteria covered: R4 (o que o portão confere da evidência), R5 (evidência mínima existente), R6.

## Completion Checklist

- [ ] Everything in scope implemented per the spec
- [ ] Verification command(s) green
- [ ] Code compiles; no unused imports/variables

## Workflow

1. Implement; run the checklist.
2. Present the summary: the verification result first, then a risk-ranked reading order — what deserves a careful look and why, not a changelog.
3. Flip the first line of this file to `✅ Status: Complete` — **before** the commit, so the `✅` goes in it.
4. Commit from inside the repo, message ending with the trailer `Card: #117` — and put that commit to the human as a choice (*ação irreversível*), never as consent to be typed.
