❌ Status: Not Started
Onda: 4
Depende de: 4, 5, 6
Toca: `.github/workflows/portao.yml`, `scripts/gm-ship-merge-teste.mjs`

# Task 7: Workflow `portao.yml` e a suíte da fase num comando só

## Context

You are implementing part of a larger feature. Read this first:
- **Spec**: [`planning/113-esteira-agentica/spec.md`](../../spec.md) — ALL requirements, technical decisions, patterns and standards. Follow it strictly; do not deviate. If reality contradicts the spec, STOP and follow the deviation protocol (do not improvise silently). Sections for this phase: `### F2 — Portão de achados`, `## Contratos`, `## Partição de arquivos` › F2, R3, R5, R6, R11.
- **Emendas da F2**: [`planning/113-esteira-agentica/emendas/f2.md`](../../emendas/f2.md) — E1 a E4 bind this task as much as the spec.
- **Card**: #117 (fase F2 do épico #113). The phase contract is the `gm:spec-ref` comment on #117. Commits carry `Card: #117`, never the epic's number.

The code lives in the `claude-brain` repository (this worktree) — **its own git repository**; run every git command from inside it. Work happens on the feature branch named in the spec's `## Execution` (already checked out by `/gm-implement`).

This is task 7 of 7. As tasks de `Depende de:` já estão no código; outras desta onda correm ao mesmo tempo em outras worktrees e não estão aqui.

Premissas medidas em que esta task se apoia (comentário `[despacho]` do plano de tasks no #117): P6 (sem `.github/` hoje; sem `act` nem `actionlint`: a prova é o mesmo comando rodado localmente), P9 e E4.

**Repo público; instalação e `~/.claude` só leitura.** Nada de nome, caminho ou conteúdo de consumidor privado. Testes rodam num diretório temporário e nunca chamam `gh`, `claude`, `codex` nem a rede. Mexa só nos arquivos de `Toca:`.

## Scope

- `.github/workflows/portao.yml`: um job `portao` em `pull_request` para a `dev` que faz checkout com histórico (`fetch-depth: 0`) e roda `node skills/_esteira/portao-pr.mjs --so-comentarios …` com o `GITHUB_TOKEN` só de leitura (`permissions` mínimas), sem instalar dependência nem rodar suíte. **Não** liga proteção de branch nem muda configuração do repo: isso é do braço direito, depois da PR.
- `scripts/gm-ship-merge-teste.mjs`: passa a rodar também `portao-tratamento`, `portao-pareceres`, `portao-qa`, `portao-pr` e `portao-hook` e sai 1 se qualquer um falhar (E1). Um cenário prova que o comando do workflow, extraído do próprio `portao.yml`, roda verde e vermelho contra o `gh` falso.

## Verification

- Command(s) that must pass: `node scripts/gm-ship-merge-teste.mjs` (código 0, incluindo os cinco testes agregados e o comando do workflow), `node scripts/esteira-lib-teste.mjs`, `node scripts/gm-frente-teste.mjs` e `node scripts/skills-comum.mjs --check` — a suíte do `CLAUDE.md` para a área tocada.
- Acceptance criteria covered: R3 (camada status check), a pergunta 2 da spec (o check `portao` existir); a lista inteira de testes da `### F2` coberta por um comando.

## Completion Checklist

- [ ] Everything in scope implemented per the spec
- [ ] Verification command(s) green
- [ ] Code compiles; no unused imports/variables

## Workflow

1. Implement; run the checklist.
2. Present the summary: the verification result first, then a risk-ranked reading order — what deserves a careful look and why, not a changelog.
3. Flip the first line of this file to `✅ Status: Complete` — **before** the commit, so the `✅` goes in it.
4. Commit from inside the repo, message ending with the trailer `Card: #117` — and put that commit to the human as a choice (*ação irreversível*), never as consent to be typed.
