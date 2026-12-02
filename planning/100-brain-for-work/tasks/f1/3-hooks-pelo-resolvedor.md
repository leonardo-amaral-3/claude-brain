✅ Status: Complete
Onda: 3
Depende de: 2
Toca: `hooks/brain-config.js`, `sync.sh`, `sync.ps1`, `brain-mcp/scripts/injecao.mjs`, `brain-mcp/scripts/jev.mjs`, `brain-mcp/scripts/telemetria.mjs`, `scripts/config-efetiva-teste.mjs`, `hooks/config-efetiva.cjs`

Emenda 2026-12-02: `hooks/config-efetiva.cjs` entra no `Toca:`. A linha de `lerWorkspaces` ficou, porque alinha o retorno ao contrato da spec (spec.md:271) e nenhum consumidor lê `.arquivo`. Decisão do braço direito, registrada no cofre (escopo claude-brain#101).

# Task 3: Hooks pelo resolvedor, com queda no legado

## Context

You are implementing part of a larger feature. Read this first:
- **Spec**: [`planning/100-brain-for-work/spec.md`](../../spec.md) — ALL requirements, technical decisions, patterns and standards. Follow it strictly; do not deviate. If reality contradicts the spec, STOP and follow the deviation protocol (do not improvise silently).
- **Card**: #101 (fase F1 do épico #100). O contrato da fase é o comentário `gm:spec-ref` do #101.

The code lives in the `claude-brain/` repository (this worktree, `/home/leo/pessoal/claude-brain-101-resolvedor-e-pack`) — **its own git repository**; run every git command from inside it. Work happens on the feature branch named in the spec's `## Execution` (already checked out by `/gm-implement`).

This is task 3 of 5. As tasks de `Depende de:` já estão no código; outras desta onda correm ao mesmo tempo em outras worktrees e não estão aqui.

Premissas medidas em que esta task se apoia: `hooks/brain-config.js` exporta hoje
`carregar, doCwd, expandir, barras, ARQUIVO` (`:60`), com as funções em `:29-58`; `HOOKS_VERSIONADOS`
está em `sync.sh:93` e `sync.ps1:142` como lista fixa; as cópias de hooks para pasta temporária estão em
`brain-mcp/scripts/injecao.mjs:405-406`, `jev.mjs:561-565` e `telemetria.mjs:383`.

**Instalação só leitura:** nenhum comando escreve em `~/.claude/` nem em `<INSTALACAO>/`; não rode
`./sync.sh push`.

## Scope

- `### F1 — Hooks` inteiro: a fachada `hooks/brain-config.js` (mesmos exports, `legado` no próprio
  arquivo para quando o `.cjs` faltar, cabeçalho com nomes fictícios), `HOOKS_VERSIONADOS` com
  `config-efetiva.cjs` nos dois sync, e os três scripts copiando também o `.cjs`.
- `scripts/config-efetiva-teste.mjs`: os casos da fachada com o `.cjs` ausente (cai no `legado` e
  devolve o mesmo `doCwd`) e a asserção estática de que `injecao.mjs`, `jev.mjs` e `telemetria.mjs`
  citam `config-efetiva.cjs` no que copiam (`## Plano de testes` › F1).

**Fora desta task:** `brain-briefing.js` e `brain-contexto.js` não mudam; o resolvedor em si (task 2);
`brain-mcp/src/` (task 5).

## Verification

- Command(s) that must pass:
  - `node scripts/config-efetiva-teste.mjs` (código 0);
  - `bash -n sync.sh` e `node --check` nos três scripts de `brain-mcp/scripts/` tocados;
  - R1.4 nos hooks: com um `BRAIN_WORKSPACES` temporário igual ao vivo mas com `db` apontando para o
    snapshot da referência congelada (task 1), a saída de `hooks/brain-briefing.js` e de
    `hooks/brain-contexto.js` (mesmo prompt, `cwd` em cada um dos dois workspaces) é igual à das cópias
    de `origin/dev` rodadas numa pasta temporária.
- Acceptance criteria covered: R1.3 (lado dos hooks), R1.4 (briefing e contexto iguais), R1.7 (pela fachada).

## Completion Checklist

- [ ] Everything in scope implemented per the spec
- [ ] Verification command(s) green
- [ ] Code compiles; no unused imports/variables

## Workflow

1. Implement; run the checklist.
2. Present the summary: the verification result first, then a risk-ranked reading order — what deserves a careful look and why, not a changelog.
3. Flip the first line of this file to `✅ Status: Complete` — **before** the commit, so the `✅` goes in it.
4. Commit from inside `claude-brain/`, message ending with the trailer `Card: #101` — and put that commit to the human as a choice (*ação irreversível*), never as consent to be typed.
