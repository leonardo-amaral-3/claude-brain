❌ Status: Not Started
Onda: 1
Depende de: —
Toca: `scripts/fixtures/config-legado/`

# Task 1: Referência congelada e fixture da config legada

## Context

You are implementing part of a larger feature. Read this first:
- **Spec**: [`planning/100-brain-for-work/spec.md`](../../spec.md) — ALL requirements, technical decisions, patterns and standards. Follow it strictly; do not deviate. If reality contradicts the spec, STOP and follow the deviation protocol (do not improvise silently).
- **Card**: #101 (fase F1 do épico #100). O contrato da fase é o comentário `gm:spec-ref` do #101.

The code lives in the `claude-brain/` repository (this worktree, `/home/leo/pessoal/claude-brain-101-resolvedor-e-pack`) — **its own git repository**; run every git command from inside it. Work happens on the feature branch named in the spec's `## Execution` (already checked out by `/gm-implement`).

This is task 1 of 5. As tasks de `Depende de:` já estão no código; outras desta onda correm ao mesmo tempo em outras worktrees e não estão aqui.

**Esta task é a régua da equivalência da fase inteira**: roda antes de qualquer mudança em `brain-mcp/src/`.
Tudo que ela congela vem da instalação viva e de `origin/dev` (`c538920`), nunca da worktree.

Premissas medidas em que esta task se apoia (spec, `## Premissas medidas`, e o comentário `[despacho]` do
plano de tasks no #101): a instalação roda o mesmo `src/` de `origin/dev`; `brain-workspaces.json`
vivo tem 2 workspaces e um `db` só; `node:sqlite` abre o banco em `readOnly` e o `VACUUM INTO` funciona
nesse modo (medido no Node desta máquina); `brain-mcp/scripts/golden.json` tem 82 casos; as cinco specs de
`consultar.jsonl` têm `sensibilidade.json`; todas as linhas de skill citadas em R2.1 existem em `origin/dev`.

**Repo público, instalação só leitura:** use só os marcadores de `## Execution` (`<WS>`, `<ID>`,
`<INSTALACAO>`, `<categoria do pack>`) em tudo que entra no repo, no commit e no card. O script e os
arquivos congelados ficam **fora** da worktree. Nada escreve em `<INSTALACAO>/` nem em `~/.claude/`; o
banco vivo só é aberto em `readOnly`.

## Scope

- Fora do repo: o script `<WS>/claude/brain-referencia/congelar.sh` e a pasta
  `<WS>/claude/brain-referencia/<AAAA-MM-DD>/` com **exatamente** os arquivos de **R1.1**, pelas regras de
  `### F1 — Referência congelada (task 1)` (snapshot, `tools-list.json`, `sinonimos.json`, `eval.txt`,
  `consultar.jsonl`, `termos.txt` com as seis classes de R5.7 e `ocorrencias.txt`, `buscas.txt`/`buscas.jsonl`,
  `blocos/linhas/` e `blocos/dados/`, `origem.txt`, as cópias de config e `hooks.json`, `decisoes.sha256`).
- No repo: `scripts/fixtures/config-legado/brain.config.json` e `brain-workspaces.json`, cópias de
  `origin/dev` de `brain-mcp/brain.config.example.json` e `templates/brain-workspaces.example.json`
  (`### F1 — Docs, exemplos e portão`).

**Fora desta task:** o pack privado (task 4), o resolvedor e o teste (task 2), qualquer arquivo de
`brain-mcp/src/`, `hooks/` ou `skills/`.

## Verification

- Command(s) that must pass:
  - cada arquivo listado em R1.1 existe na pasta congelada e não está vazio (`blocos/linhas/` com uma
    entrada por linha de R2.1, `blocos/dados/` com as oito de `gm-triage:144,145,146,148,150,161` e
    `gm-hotfix:75,76`; `buscas.jsonl` com 10 linhas de 5 caminhos; `consultar.jsonl` com 5 linhas);
  - `node -e` abre o `brain.db` congelado e conta documentos > 0;
  - `cmp` de cada fixture contra `git show origin/dev:<origem>` sai 0;
  - `./sync.sh status` e o `sha256sum` do banco vivo iguais antes e depois do script (nada escreveu na
    instalação);
  - `git status --short` só mostra `scripts/fixtures/config-legado/` e esta task: nenhum arquivo
    congelado dentro da worktree.
- Acceptance criteria covered: R1.1 (metade "referência congelada" do critério R1.1 + R1.2) e o fixture
  legado que o teste de R1.4 usa.

## Completion Checklist

- [ ] Everything in scope implemented per the spec
- [ ] Verification command(s) green
- [ ] Code compiles; no unused imports/variables

## Workflow

1. Implement; run the checklist.
2. Present the summary: the verification result first, then a risk-ranked reading order — what deserves a careful look and why, not a changelog.
3. Flip the first line of this file to `✅ Status: Complete` — **before** the commit, so the `✅` goes in it.
4. Commit from inside `claude-brain/`, message ending with the trailer `Card: #101` — and put that commit to the human as a choice (*ação irreversível*), never as consent to be typed.
