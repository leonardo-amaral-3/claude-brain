❌ Status: Not Started
Onda: 3
Depende de: 3
Toca: `peso/github.mjs`, `peso/peso.mjs`, `scripts/peso-teste.mjs`

# Task 4: `github.mjs` assíncrono — semáforo, transitórios novos, parcial e escrita em série

## Context

You are implementing part of a larger feature. Read this first:
- **Spec**: [`planning/98-peso-entre-repos-e-rapido/spec.md`](../spec.md) — ALL requirements, technical decisions, patterns and standards. Follow it strictly; do not deviate. If reality contradicts the spec, STOP and follow the deviation protocol (do not improvise silently).

The code lives in the `claude-brain/` repository (this worktree, `/home/leo/pessoal/claude-brain-98-peso-entre-repos-e-rapido`) — **its own git repository**; run every git command from inside it. Work happens on the feature branch named in the spec's `## Execution` (already checked out by `/gm-implement`).

This is task 4 of 6. As tasks de `Depende de:` já estão no código; outras desta onda correm ao mesmo tempo em outras worktrees e não estão aqui.

Premissas da spec em que esta task se apoia (`## Premissas medidas`): **P1** (saída 1 com `{data, errors}`),
**P2** (`executar` só aceita status 0 e `graphql` aceita `data`+`errors` em saída 0), **P6** (`spawnSync`,
leituras em série) e **P11** (os testes chamam `github.mjs` direto e pela CLI).

**Repo público:** só fixtures inventadas.

## Scope

A troca de contrato síncrono → assíncrono, inteira e sem mudar o que o motor calcula:

- `peso/github.mjs`, de `### github.mjs assíncrono` da spec: `executar` com `execFile` em `Promise`, o
  `Set` de processos vivos e `drenar`; o semáforo, `definirParalelo` e `chamadasFeitas`; `TRANSITORIO` novo,
  o timeout local (`PESO_GH_TIMEOUT_MS`) e a regra das mutations que só repetem em `rate limit`; a opção
  `parcial` em `executar`/`graphql` e o `graphql` sem `parcial` recusando `errors` em qualquer status;
  `rest` assíncrono; a fila de escrita com pausa (`PESO_PAUSA_ESCRITA_MS`); `buscarPrs` com janelas em
  paralelo e ordem preservada. Toda função exportada que já existe passa a devolver `Promise`, com o mesmo
  formato.
- `peso/peso.mjs`, só a adaptação mecânica: `--paralelo` em `### Argumentos`, `definirParalelo` no `main`,
  `apurar`/`gravarNoProject`/`calcular`/`relatorio`/`main` com `async`/`await` (as leituras por card
  continuam por card, como hoje), `await gh.drenar()` antes de todo `process.exit`, e a contagem
  `chamadasGh`.
- `scripts/peso-teste.mjs`, de `### Teste` da spec: `PESO_PAUSA_ESCRITA_MS = "0"` no topo, `rodar(args, env)`,
  `erroGh` assíncrono, cenários diretos com `await`, o arquivo dentro de uma função assíncrona. Cenários novos:
  `gh — transitórios novos`, `escritas em série com pausa`, `argumentos` (`--paralelo`) e a afirmação
  `errosComSaidaZero: "PesoDono"` → código 2 de `erro parcial — o que para`.

**Fora desta task:** os lotes (`comentariosLote`, `referenciasLote`, `edicoesLote`), `itens` com
`ilegiveis`, cards ilegíveis, o desconto que pula PR anterior a `--desde` e os cenários de desempenho — task
5. `repoDosCards` e `gm:spec-ref` no motor — task 6.

## Verification

- Command(s) that must pass: `node scripts/peso-teste.mjs` (código 0: todos os cenários do #96 com `await` e
  sem mudar afirmação, mais os quatro desta task).
- Acceptance criteria covered: R3 (assíncrono com `--paralelo`, transitórios `timeout`/`Something went
  wrong`/timeout local, mutations em série com pausa), R4 (a recusa de `errors` fora do modo parcial), R5.

## Completion Checklist

- [ ] Everything in scope implemented per the spec
- [ ] Verification command(s) green
- [ ] Code compiles; no unused imports/variables

## Workflow

1. Implement; run the checklist.
2. Present the summary: the verification result first, then a risk-ranked reading order — what deserves a careful look and why, not a changelog.
3. Flip the first line of this file to `✅ Status: Complete` — **before** the commit, so the `✅` goes in it.
4. Commit from inside `claude-brain/`, message ending with the trailer `Card: #98` — and put that commit to the human as a choice (*ação irreversível*), never as consent to be typed.
