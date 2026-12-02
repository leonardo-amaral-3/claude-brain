❌ Status: Not Started
Onda: 2
Depende de: 1, 2
Toca: `skills/_esteira/painel.mjs`, `scripts/painel-teste.mjs`

# Task 3: `painel.mjs` — rodada, parecer gravado e executor Claude

## Context

You are implementing part of a larger feature. Read this first:
- **Spec**: [`planning/113-esteira-agentica/spec.md`](../../spec.md) — ALL requirements, technical decisions, patterns and standards. Follow it strictly; do not deviate. If reality contradicts the spec, STOP and follow the deviation protocol (do not improvise silently).
- **Emendas da fase**: [`planning/113-esteira-agentica/emendas/f1.md`](../../emendas/f1.md) — vale como spec.
- **Card**: #116 (fase F1 do épico #113). O trailer dos commits é `Card: #116`.

The code lives in the `claude-brain/` repository (this worktree) — **its own git repository**; run every git command from inside it. Work happens on the feature branch named in the spec's `## Execution` (already checked out by `/gm-implement`).

This is task 3 of 4. As tasks de `Depende de:` já estão no código; outras desta onda correm ao mesmo tempo em outras worktrees e não estão aqui.

Premissas medidas em que esta task se apoia:
- `claude --help` (Claude Code desta máquina) tem `--tools`, `--allowedTools`, `--disallowedTools`,
  `--settings`, `--strict-mcp-config`, `--mcp-config`, `--json-schema`, `--output-format` e
  `--no-session-persistence`.
- O semáforo global da F4a ainda não existe: até ele, o limite é local (`teto_sessoes` da config; `null`
  = a linha `Paralelo`, cujo valor decidido é 3 — o mesmo padrão do `--paralelo` de `skills/gm-frente/frente.mjs`).
- O caminho da config efetiva visto de `skills/_esteira/` segue a `## Emenda 1` (`../../hooks` no repo,
  `~/.claude/hooks` instalado).
- `brain-mcp/scripts/painel-teste.mjs` já existe e é **outra coisa** (telemetria do #66). O teste
  desta task é `scripts/painel-teste.mjs`, na raiz.
- O falso segue a linha dos que o repo já tem (`BRAIN_JEV_FALSO` em `hooks/jev.js`,
  `scripts/claude-falso.mjs`): `BRAIN_PAINEL_FALSO` definida → nenhum executor real roda.

**Repo público:** nenhum termo, caminho ou card do consumidor privado em fixture ou mensagem.
Nenhum teste chama `claude`, `codex`, `gh` nem a rede. Testes que precisariam de `~/.claude` usam um
`CLAUDE_HOME` temporário; o banco vivo nunca é aberto.

## Scope

- `skills/_esteira/painel.mjs`, a CLI de `### F1 — Painel de papéis` com o executor **Claude** e o
  falso: leitura da config efetiva (CLI `painel` da task 1), dos papéis de `skills/_papeis/` (e dos
  que um pack acrescentar), da etapa e do `seguranca?` (`sensivel.mjs`, pelo caminho de
  `skills/_esteira/lib/`); a rodada, a entrada e a saída de `### Rodada e parecer`, validadas contra o
  esquema; a gravação imutável em `<git-common-dir>/esteira/pareceres/<rodada>/<papel>.json`; as
  `divergencias`; o limite local de sessões; o timeout de 180 s; o código de saída.
- Nesta task todo papel roda com Claude. A escolha do executor fica num ponto único que a task 4
  estende; com `gpt: false` (o padrão), o comportamento final é este.
- `scripts/painel-teste.mjs` com os casos de `### F1` que não dependem do GPT: JSON parcial, código
  ≠ 0, timeout no meio, `divergencias`, nenhum papel pulado, `estado: "falhou"` que nunca vale como
  "sem achados", rodada que não sobrescreve, os seis papéis carregados conferidos contra a tabela de
  `### Papel`, e a linha de comando do `claude -p` montada com as tools e o `--settings` da spec
  (conferida pelo falso, sem rodar o binário).

**Fora desta task:** o executor GPT, o scanner de segredo, o `CODEX_HOME` isolado, `alternar`,
`precisa_brain` com GPT e os motivos de fallback do R7 (task 4); publicar parecer em comentário de PR
ou card (F2/F4a); o semáforo entre processos (F4a).

## Verification

- Command(s) that must pass:
  - `node scripts/painel-teste.mjs` (código 0; código 1 = vermelho);
  - `node scripts/skills-comum.mjs --check` (código 0; mudou `skills/`);
  - `node scripts/config-efetiva-teste.mjs` (código 0; o painel consome o resolvedor).
- Acceptance criteria covered: R2 (um parecer por papel, no contrato, gravado, com `executor` e
  `modelo`; divergência vira item, nunca média); `### Rodada e parecer`.

## Completion Checklist

- [ ] Everything in scope implemented per the spec
- [ ] Verification command(s) green
- [ ] Code compiles; no unused imports/variables

## Workflow

1. Implement; run the checklist.
2. Present the summary: the verification result first, then a risk-ranked reading order — what deserves a careful look and why, not a changelog.
3. Flip the first line of this file to `✅ Status: Complete` — **before** the commit, so the `✅` goes in it.
4. Commit from inside `claude-brain/`, message ending with the trailer `Card: #116` — and put that commit to the human as a choice (*ação irreversível*), never as consent to be typed.
