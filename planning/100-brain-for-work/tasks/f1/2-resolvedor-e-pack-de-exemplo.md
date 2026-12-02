❌ Status: Not Started
Onda: 2
Depende de: 1
Toca: `hooks/config-efetiva.cjs`, `packs/exemplo-comercio/pack.json`, `scripts/config-efetiva-teste.mjs`

# Task 2: Resolvedor `config-efetiva.cjs`, pack de exemplo e o teste

## Context

You are implementing part of a larger feature. Read this first:
- **Spec**: [`planning/100-brain-for-work/spec.md`](../../spec.md) — ALL requirements, technical decisions, patterns and standards. Follow it strictly; do not deviate. If reality contradicts the spec, STOP and follow the deviation protocol (do not improvise silently).
- **Card**: #101 (fase F1 do épico #100). O contrato da fase é o comentário `gm:spec-ref` do #101.

The code lives in the `claude-brain/` repository (this worktree, `/home/leo/pessoal/claude-brain-101-resolvedor-e-pack`) — **its own git repository**; run every git command from inside it. Work happens on the feature branch named in the spec's `## Execution` (already checked out by `/gm-implement`).

This is task 2 of 5. As tasks de `Depende de:` já estão no código; outras desta onda correm ao mesmo tempo em outras worktrees e não estão aqui.

Premissas medidas em que esta task se apoia: `config.ts:58-68` (`construirVars`) e `:70-82` (`expandir`
estrito, com as duas mensagens de variável indefinida e malformada) e `hooks/brain-config.js:29-58`
(`expandir` não estrito, `carregar`, `doCwd` sem fronteira) são as regras de hoje que o módulo absorve;
`sensivel.mjs:33,35,36` têm as perguntas de `dado`, `deploy` e `migration` que o preset copia ao pé da
letra; o `tsc` 5.9.3 e o `brain-mcp/node_modules` (link para o checkout principal; **não** rode
`npm install`/`npm ci`) servem para compilar `origin/dev` num temporário.

**Repo público:** nenhum termo de domínio do consumidor privado em arquivo novo. Exemplos e fixtures usam
a loja fictícia (`loja-api`, `#214`, `estornoParcial.ts`, `precificacao`).

## Scope

- `hooks/config-efetiva.cjs` inteiro: `### F1 — Formato do pack`, `### F1 — Camadas embutidas`,
  `### F1 — Regras de mescla`, `### F1 — API de config-efetiva.cjs` (inclusive a CLI `mostrar`,
  `politica`, `validar-pack` e o formato exato de `renderizarPolitica`). CommonJS, Node puro, sem dependência.
- `packs/exemplo-comercio/pack.json`: exatamente o JSON de `### F1 — Formato do pack`.
- `scripts/config-efetiva-teste.mjs`, modo público, com os casos de `## Plano de testes` › F1 que dependem
  só do módulo: `validarPack` (aceita o exemplo; um caso por regra de R1.6, com a mensagem), mescla de cada
  campo, `resolverMcp` com `scripts/fixtures/config-legado/brain.config.json` igual a um `bruto` esperado
  literal (gerado uma vez nesta task com o `loadConfig` de `origin/dev` compilado num temporário, e colado
  no teste), `expandir` estrito e não estrito, `workspaceDoCwd` nos três casos de R1.7, `renderizarPolitica`
  do preset sem pack e do pack de exemplo contra textos literais, CLI com `0/1/2`, aviso de pack divergente,
  `preset: null` → `politica` sai `1`, e `mostrar` sem o valor de `BRAIN_TESTE_SEGREDO` (R1.8). Molde de
  `scripts/gm-spec-sensivel-teste.mjs` (`## Coding Standards`); `BRAIN_WORKSPACES` sempre temporário.

**Fora desta task:** a cópia em `brain-mcp/src/` e o caso "cópias idênticas" (task 5), a fachada
`hooks/brain-config.js` e os casos dela (task 3), o modo privado `--pack/--referencia` (task 5),
`docs/pack.md` e `CLAUDE.md` (task 4).

## Verification

- Command(s) that must pass: `node scripts/config-efetiva-teste.mjs` (código 0);
  `node hooks/config-efetiva.cjs validar-pack packs/exemplo-comercio` (código 0).
- Acceptance criteria covered: R1.4 (lado do resolvedor), R1.6 (`validar-pack`), R1.7, R1.8.

## Completion Checklist

- [ ] Everything in scope implemented per the spec
- [ ] Verification command(s) green
- [ ] Code compiles; no unused imports/variables

## Workflow

1. Implement; run the checklist.
2. Present the summary: the verification result first, then a risk-ranked reading order — what deserves a careful look and why, not a changelog.
3. Flip the first line of this file to `✅ Status: Complete` — **before** the commit, so the `✅` goes in it.
4. Commit from inside `claude-brain/`, message ending with the trailer `Card: #101` — and put that commit to the human as a choice (*ação irreversível*), never as consent to be typed.
