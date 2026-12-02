❌ Status: Not Started
Onda: 1
Depende de: —
Toca: `hooks/config-efetiva.cjs`, `brain-mcp/src/config-efetiva.cjs`, `scripts/config-efetiva-teste.mjs`

# Task 1: `painel`, `qa` e `autores` no resolvedor, com a CLI `painel`

## Context

You are implementing part of a larger feature. Read this first:
- **Spec**: [`planning/113-esteira-agentica/spec.md`](../../spec.md) — ALL requirements, technical decisions, patterns and standards. Follow it strictly; do not deviate. If reality contradicts the spec, STOP and follow the deviation protocol (do not improvise silently).
- **Emendas da fase**: [`planning/113-esteira-agentica/emendas/f1.md`](../../emendas/f1.md) — o que a spec deixa em aberto e a F1 já fechou (camadas, opt-in do GPT, linha de base do modo privado). Vale como spec.
- **Card**: #116 (fase F1 do épico #113). O contrato da fase é o comentário `gm:spec-ref` do #116. O trailer dos commits é `Card: #116`.

The code lives in the `claude-brain/` repository (this worktree) — **its own git repository**; run every git command from inside it. Work happens on the feature branch named in the spec's `## Execution` (already checked out by `/gm-implement`).

This is task 1 of 4. As tasks de `Depende de:` já estão no código; outras desta onda correm ao mesmo tempo em outras worktrees e não estão aqui.

Premissas medidas em que esta task se apoia (resumo do planejamento da F1): `CHAVES_POLITICA` não tem
`painel`/`qa`/`autores` e `validarPack` recusa chave desconhecida em todo nível; `montarEfetiva`
recebe `workspace: null` (a política hoje é só preset + pack); as duas cópias do resolvedor estão
idênticas byte a byte; o modo privado do teste já sai `1` antes desta task, só no `alvo` (ver a
emenda). `brain-mcp/node_modules` é link para o checkout principal: **não** rode `npm install`/`npm ci`.

**Repo público:** nenhum termo, caminho ou card do consumidor privado em arquivo, fixture ou mensagem.
O pack privado entra só pela linha de comando do modo privado, nunca no repo.

## Scope

- `hooks/config-efetiva.cjs`: o que `### F1 — Painel de papéis` atribui ao resolvedor — as chaves
  `painel`, `qa` e `autores` (`## Contratos` › `### Config`), os padrões no preset, a validação no pack,
  a camada de workspace e a precedência (emenda "De onde vem cada camada"), o opt-in do GPT só na
  camada de workspace (emenda "Opt-in do GPT"), e a CLI `painel --cwd <dir> [--repo owner/repo]`
  que imprime em JSON o `painel`, o `qa` e os `autores` efetivos, com a camada de origem de cada um,
  sem imprimir segredo (mesma regra de `mostrar`). Atualize o `USO` e o cabeçalho.
- `brain-mcp/src/config-efetiva.cjs`: cópia byte a byte do arquivo acima.
- `scripts/config-efetiva-teste.mjs`: casos novos para o que entrou (padrão do preset; pack que muda
  cada chave; pack com `painel.gpt: true` ou `gpt_repos` recusado; workspace que vence o pack; lista
  que substitui; `autores` padrão resolvido pelo `--repo`; CLI com os códigos `0/1/2`; sem segredo
  na saída), e a troca da asserção do `alvo` no modo privado (emenda "Linha de base").

**Fora desta task:** quem consome a config (`skills/_esteira/painel.mjs`, tasks 3 e 4), o portão da
F2 (lê `autores`) e o QA da F3 (lê `qa`). `hooks/brain-config.js`, `CLAUDE.md` e `docs/` não mudam.

## Verification

- Command(s) that must pass:
  - `node scripts/config-efetiva-teste.mjs` (código 0; inclui "cópias idênticas byte a byte");
  - `cd brain-mcp && npm run build` (o `dist/` **desta worktree**, nunca o da instalação), depois
    `node scripts/config-efetiva-teste.mjs --pack <pasta do pack privado> --referencia <pasta da referência congelada de 2026-12-02>` (código 0; o teste já grava a config numa cópia temporária; os dois caminhos vêm do argumento do despacho, só na máquina do mantenedor);
  - mudou `brain-mcp/src/` → `CLAUDE.md` › `## A esteira` item 2: `npm run smoke` e
    `npm run eval -- --base origin/dev` em `brain-mcp/`, com `BRAIN_DB` num snapshot do índice vivo
    (`VACUUM INTO` numa pasta temporária, banco vivo aberto só em `readOnly`) e
    `BRAIN_CONFIG` = o `brain.config.json` da instalação (pasta do `args[0]` do MCP registrado,
    `CLAUDE.md` › Regra 1), só leitura. Código 1 ou 2 = vermelho.
- Acceptance criteria covered: `### Config` (precedência, listas que substituem, padrões); R7 (opt-in
  por máquina e por repo, lado da config); R11 (`autores`, lado da config).

## Completion Checklist

- [ ] Everything in scope implemented per the spec
- [ ] Verification command(s) green
- [ ] Code compiles; no unused imports/variables

## Workflow

1. Implement; run the checklist.
2. Present the summary: the verification result first, then a risk-ranked reading order — what deserves a careful look and why, not a changelog.
3. Flip the first line of this file to `✅ Status: Complete` — **before** the commit, so the `✅` goes in it.
4. Commit from inside `claude-brain/`, message ending with the trailer `Card: #116` — and put that commit to the human as a choice (*ação irreversível*), never as consent to be typed.
