❌ Status: Not Started
Onda: 2
Depende de: 1
Toca: `manifesto.json`, `install.sh`, `install.ps1`, `sync.sh`, `sync.ps1`, `templates/settings.hooks.json`, `scripts/sync-teste.mjs`

# Task 4: Manifesto, `install` e `sync` com os hooks novos e a remoção do que saiu

## Context

You are implementing part of a larger feature. Read this first:
- **Spec**: [`planning/113-esteira-agentica/spec.md`](../../spec.md) — ALL requirements, technical decisions, patterns and standards. Follow it strictly; do not deviate. If reality contradicts the spec, STOP and follow the deviation protocol (do not improvise silently).
- **Emendas da fase**: [`planning/113-esteira-agentica/emendas/f4c.md`](../../emendas/f4c.md) — F4c-1 (sem `doctor`), F4c-2 (`--remover-antigas` e a lista `antigas`) e F4c-6 (`.ps1` sem `pwsh`).
- **Card**: #121 (fase F4c do épico #113). O contrato da fase é o comentário `gm:spec-ref` do #121; os achados do G4 da F4b promovidos a esta fase estão nos comentários `[despacho]` do mesmo card.

Seções que governam esta task: `### F4c` (manifesto, `HOOKS_VERSIONADOS`, remoção no `sync push`), `## Emenda 1` (só `skills/` e a lista fixa de `hooks/` chegam à instalação), R6 (`hooks/falas.js`), `### F2 — Portão de achados` (`hooks/portao-pr.js`) e `## Rollback` (o manifesto remove a `esteira` e os passos no caminho de volta).

Premissas medidas na quebra (resumo do plano, no comentário `[despacho]` do #121): P4 (`sync.sh:38` respeita `CLAUDE_CONFIG_DIR`, `:73` respeita `BRAIN_DIR`; `HOOKS_VERSIONADOS` fixo em `:93`; as skills entram por pasta em `:87-90`; nenhum caminho remove nada), P5 (não há `doctor`), P6 (sem `pwsh`), P7 (`hooks/portao-pr.js` é `PreToolUse` com matcher `Bash`; `hooks/falas.js` é `UserPromptSubmit`; nenhum dos dois registrado em `install.sh:115-119` nem em `templates/settings.hooks.json`).

The code lives in the `claude-brain` repository (this worktree); run every git command from its root. Work happens on the branch `feat/121-regras-e-ensaio` (already checked out). O repo é **público**: nada de nome, caminho, card ou conteúdo de consumidor privado em arquivo, commit ou comentário. Nenhum teste chama `claude`, `codex`, `gh` ou a rede de verdade, nem escreve em `~/.claude/` ou na instalação viva: use os falsos do repo e um `CLAUDE_CONFIG_DIR` temporário.

This is task 4 of 7. As tasks de `Depende de:` já estão no código; outras desta onda correm ao mesmo tempo em outras worktrees e não estão aqui.

## Scope

Criar `manifesto.json` na raiz: as skills e os hooks que a instalação leva e a lista `antigas` (as 9 skills que a F4b removeu, o `gm-hotfix` e o `gm-frente`). `install.sh`/`install.ps1` e `sync.sh`/`sync.ps1` passam a ler dele: `HOOKS_VERSIONADOS` sai do manifesto (com `portao-pr.js` e `falas.js`); o registro em `settings.json` (o `desejados` do `install` e `templates/settings.hooks.json`) liga `falas.js` em `UserPromptSubmit` e `portao-pr.js` em `PreToolUse`, matcher `Bash`, sem duplicar o que já está ligado. O `sync status` e o `sync push` listam o que está em `antigas` e continua instalado; o `push` só remove com `--remover-antigas` (Emenda F4c-2), e nunca toca o que não está em `antigas`.

`scripts/sync-teste.mjs`: num `CLAUDE_CONFIG_DIR` temporário com uma instalação antiga falsa (as skills de `antigas`, uma skill de terceiro, hooks velhos, um `settings.json` com hook de terceiro), com `BRAIN_DIR` temporário e fora de uma pasta de workspace (o `CLAUDE.md` do workspace não entra), roda o `sync.sh` e o `install.sh` (sem `npm`; `--dry` ou o equivalente quando o passo do brain-mcp não cabe no teste) e prova: o `push` sem flag avisa e não remove; com a flag remove só as de `antigas`; a skill de terceiro fica; os dois hooks novos ficam registrados uma vez só, mesmo rodando duas vezes; o `HOME` e o `~/.claude` de verdade não são tocados. `.ps1` sem `pwsh` → o teste pula com aviso (Emenda F4c-6).

**Fora do escopo**: o texto do `CLAUDE.md` e dos docs que descreve o manifesto (tasks 3 e 6); rodar `sync push` ou `install` na máquina de verdade (proibido nesta fase).

## Verification

- Sai `0`: `node scripts/sync-teste.mjs`, com a saída mostrando a instalação antiga falsa, o aviso sem flag e a remoção com flag.
- `bash -n sync.sh install.sh` sai `0`; `node -e "JSON.parse(require('fs').readFileSync('manifesto.json'))"` sai `0`.
- Toda pasta de `skills/` está no manifesto, e nenhuma de `antigas` existe em `skills/` (o teste confere).
- Acceptance criteria covered: `### F4c` (manifesto, hooks novos em `HOOKS_VERSIONADOS`, remoção com lista antes), R6 (o `falas.js` passa a rodar instalado), achado 2 do #121 (skills órfãs), `## Rollback`.

## Completion Checklist

- [ ] Everything in scope implemented per the spec
- [ ] Verification command(s) green
- [ ] Only the files in `Toca:` changed; code compiles; no unused imports/variables

## Workflow

1. Implement; run the checklist.
2. Present the summary: the verification result first, then a risk-ranked reading order — what deserves a careful look and why, not a changelog.
3. Flip the first line of this file to `✅ Status: Complete` — **before** the commit, so the `✅` goes in it.
4. Commit from the worktree root, message ending with the trailer `Card: #121` — and put that commit to the human as a choice (*ação irreversível*), never as consent to be typed.
