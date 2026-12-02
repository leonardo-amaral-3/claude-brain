❌ Status: Not Started
Onda: 3
Depende de: 4
Toca: `hooks/portao-pr.js`, `skills/_esteira/lib/proibidos.mjs`, `scripts/portao-hook-teste.mjs`

# Task 6: Hook `portao-pr.js` e a lista de proibidos do despacho

## Context

You are implementing part of a larger feature. Read this first:
- **Spec**: [`planning/113-esteira-agentica/spec.md`](../../spec.md) — ALL requirements, technical decisions, patterns and standards. Follow it strictly; do not deviate. If reality contradicts the spec, STOP and follow the deviation protocol (do not improvise silently). Sections for this phase: `### F2 — Portão de achados`, `## Contratos`, `## Partição de arquivos` › F2, R3, R5, R6, R11.
- **Emendas da F2**: [`planning/113-esteira-agentica/emendas/f2.md`](../../emendas/f2.md) — E1 a E4 bind this task as much as the spec.
- **Card**: #117 (fase F2 do épico #113). The phase contract is the `gm:spec-ref` comment on #117. Commits carry `Card: #117`, never the epic's number.

The code lives in the `claude-brain` repository (this worktree) — **its own git repository**; run every git command from inside it. Work happens on the feature branch named in the spec's `## Execution` (already checked out by `/gm-implement`).

This is task 6 of 7. As tasks de `Depende de:` já estão no código; outras desta onda correm ao mesmo tempo em outras worktrees e não estão aqui.

Premissas medidas em que esta task se apoia (comentário `[despacho]` do plano de tasks no #117): P4 (formato de negação do `PreToolUse` e `tool_input.command`) e P8.

**Repo público; instalação e `~/.claude` só leitura.** Nada de nome, caminho ou conteúdo de consumidor privado. Testes rodam num diretório temporário e nunca chamam `gh`, `claude`, `codex` nem a rede. Mexa só nos arquivos de `Toca:`.

## Scope

- Hook novo `hooks/portao-pr.js` (`PreToolUse`, `Bash`): o aviso precoce da `### F2`. Reconhece `gh pr create` e `gh pr merge` também dentro de comandos compostos (`&&`, `;`, `|`, subshell, `cd x && …`), roda o `portao-pr.mjs` da task 4 no modo correspondente e nega com o motivo quando ele recusa. Qualquer outro comando passa sem custo. Erro do próprio hook não bloqueia (o controle de verdade é a proteção da `dev`). CommonJS, sem dependência; o caminho do script vem de onde o hook está instalado (`<CLAUDE_HOME>/skills/_esteira/`) ou do repo, como a Emenda 1 descreve.
- Módulo novo `skills/_esteira/lib/proibidos.mjs` (E1): a lista de `--disallowedTools` dos despachos da `### F2`, exportada para F1/F4a. Não edita `condutor.mjs`, `painel.mjs` nem `frente.mjs`.
- Não registra o hook em settings nem em `sync.sh` (F4c).

## Verification

- Command(s) that must pass: `node scripts/portao-hook-teste.mjs` (código 0), com um `portao-pr.mjs` falso apontado por variável de ambiente: `gh pr create` e `gh pr merge` simples e compostos (`cd x && gh pr create`, `a; gh pr merge 3`, com aspas e quebra de linha) chegam ao portão; recusa vira `permissionDecision: "deny"`; `gh pr view`, `echo "gh pr create"` e afins não chamam o portão; erro do portão não bloqueia; a lista de proibidos tem as sete entradas da spec.
- Acceptance criteria covered: R3 (camada hook) e seg-7 de `## Pareceres do painel`.

## Completion Checklist

- [ ] Everything in scope implemented per the spec
- [ ] Verification command(s) green
- [ ] Code compiles; no unused imports/variables

## Workflow

1. Implement; run the checklist.
2. Present the summary: the verification result first, then a risk-ranked reading order — what deserves a careful look and why, not a changelog.
3. Flip the first line of this file to `✅ Status: Complete` — **before** the commit, so the `✅` goes in it.
4. Commit from inside the repo, message ending with the trailer `Card: #117` — and put that commit to the human as a choice (*ação irreversível*), never as consent to be typed.
