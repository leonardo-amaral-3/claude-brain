❌ Status: Not Started
Onda: 3
Depende de: 3
Toca: `skills/_esteira/painel.mjs`, `scripts/painel-teste.mjs`

# Task 4: Executor GPT isolado, scanner de segredo e fallback para Claude

## Context

You are implementing part of a larger feature. Read this first:
- **Spec**: [`planning/113-esteira-agentica/spec.md`](../../spec.md) — ALL requirements, technical decisions, patterns and standards. Follow it strictly; do not deviate. If reality contradicts the spec, STOP and follow the deviation protocol (do not improvise silently).
- **Emendas da fase**: [`planning/113-esteira-agentica/emendas/f1.md`](../../emendas/f1.md) — em especial "Opt-in do GPT" e "`CODEX_HOME` isolado e o login do Codex". Vale como spec.
- **Card**: #116 (fase F1 do épico #113). O trailer dos commits é `Card: #116`.

The code lives in the `claude-brain/` repository (this worktree) — **its own git repository**; run every git command from inside it. Work happens on the feature branch named in the spec's `## Execution` (already checked out by `/gm-implement`).

This is task 4 of 4. As tasks de `Depende de:` já estão no código; outras desta onda correm ao mesmo tempo em outras worktrees e não estão aqui.

Premissas medidas em que esta task se apoia:
- `codex-cli 0.173.0`: `codex exec` tem `--sandbox`, `-C/--cd`, `--skip-git-repo-check`,
  `--ephemeral`, `--ignore-user-config`, `--output-schema <arquivo>` e `-o/--output-last-message`.
- O Codex lê config e login de `${CODEX_HOME:-$HOME/.codex}` (`auth.json`); a config padrão desta
  máquina declara `mcp_servers` — é por isso que o isolamento é obrigatório.
- `gitleaks` **não** está instalado nesta máquina: o caminho que roda aqui é o regex do próprio
  repo, e o teste cobre os dois (o `gitleaks` por um falso no `PATH`).
- A distribuição decidida pelo Leonardo: GPT só no `claude-brain`; `seguranca` com padrão Claude;
  implementação sempre Claude.

**Repo público:** nenhum termo, caminho ou card do consumidor privado em fixture ou mensagem; o
segredo plantado no teste é sintético. Nenhum teste chama `codex`, `claude`, `gh` nem a rede: o
executor GPT roda só pelo falso `BRAIN_PAINEL_FALSO`, e o `CODEX_HOME` gerado é conferido pelo
conteúdo dos arquivos.

## Scope

- Em `skills/_esteira/painel.mjs`, o executor GPT de `### F1 — Painel de papéis` e de R7: o
  `CODEX_HOME` temporário (config mínima sem `mcp_servers`, login por link, limpeza no fim), o
  `codex exec --sandbox read-only` com cwd numa cópia mínima do artefato, o envelope só com o
  artefato (e, para papel com `precisa_brain`, o resultado de `vizinhanca` e `search_context` já
  calculado — sem ele, o papel roda com Claude), o scanner de segredo antes do envio, o
  `envio_sha256`, a escolha do executor (`distribuicao`, `alternar` pelo número do card, opt-in de
  máquina e de repo), e o fallback para Claude, do zero, com `executor_pedido: "gpt"` e o motivo
  (`timeout`, `invalido`, `bloqueado-por-politica`, `segredo-no-envelope`).
- Em `scripts/painel-teste.mjs`, os casos de `### F1` ligados ao GPT: o fallback em cada motivo do
  R7; codex com código ≠ 0 e stdout válido; timeout no meio; nenhum papel pulado; nenhum
  `mcp_servers` no `config.toml` do `CODEX_HOME` gerado e o `auth.json` como link, nunca copiado nem
  impresso; o scanner abortando com um segredo plantado (regex e `gitleaks` falso); repo fora da
  allowlist e `gpt` vindo de pack → `bloqueado-por-politica`; `alternar` em card par e ímpar;
  `precisa_brain` sem contexto calculado → Claude.

**Fora desta task:** a config (task 1), os papéis (task 2), o núcleo do painel (task 3, só se
estende); publicar parecer em PR ou card; o semáforo entre processos (F4a). Nenhuma chamada real ao
GPT ou ao Codex, nem mesmo como "prova de fumaça".

## Verification

- Command(s) that must pass:
  - `node scripts/painel-teste.mjs` (código 0; código 1 = vermelho);
  - `node scripts/skills-comum.mjs --check` (código 0; mudou `skills/`);
  - `node scripts/config-efetiva-teste.mjs` (código 0).
- Acceptance criteria covered: R7 inteiro (GPT opcional e isolado, scanner, opt-in, fallback com
  motivo, nenhum papel pulado); R2 (`executor`, `executor_pedido`, `modelo` no parecer).

## Completion Checklist

- [ ] Everything in scope implemented per the spec
- [ ] Verification command(s) green
- [ ] Code compiles; no unused imports/variables

## Workflow

1. Implement; run the checklist.
2. Present the summary: the verification result first, then a risk-ranked reading order — what deserves a careful look and why, not a changelog.
3. Flip the first line of this file to `✅ Status: Complete` — **before** the commit, so the `✅` goes in it.
4. Commit from inside `claude-brain/`, message ending with the trailer `Card: #116` — and put that commit to the human as a choice (*ação irreversível*), never as consent to be typed.
