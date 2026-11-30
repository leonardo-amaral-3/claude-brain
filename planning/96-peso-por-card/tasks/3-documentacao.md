❌ Status: Not Started
Onda: 2
Depende de: 1
Toca: `docs/peso.md`, `README.md`, `CLAUDE.md`

# Task 3: Documentação do motor

## Context

You are implementing part of a larger feature. Read this first:
- **Spec**: [`planning/96-peso-por-card/spec.md`](../spec.md) — ALL requirements, technical decisions, patterns and standards. Follow it strictly; do not deviate. If reality contradicts the spec, STOP and follow the deviation protocol (do not improvise silently).

The code lives in the `claude-brain/` repository (this worktree, `/home/leo/pessoal/claude-brain-96-peso-por-card`) — **its own git repository**; run every git command from inside it. Work happens on the feature branch named in the spec's `## Execution` (already checked out by `/gm-implement`).

This is task 3 of 6. As tasks de `Depende de:` já estão no código; outras desta onda correm ao mesmo tempo em outras worktrees e não estão aqui.

Premissa da spec em que esta task se apoia (`## Premissas medidas`): `sync`/`install` não copiam uma pasta nova
`peso/` (o doc diz que o motor roda do checkout, não da instalação).

**Repo público:** nada de empresa, repo de org, termo de domínio, pessoa ou dado real; o exemplo é o
`peso/regras-exemplo.json` inventado da task 1.

## Scope

- `docs/peso.md` (novo): como rodar, local (`gh` logado) e num Action (`GH_TOKEN` de GitHub App, checkout
  deste repo, regras num repo privado); os dois subcomandos e as opções de `### CLI`; o formato das regras
  (tabela e casador de `### Arquivo de regras`) com o exemplo **idêntico** a `peso/regras-exemplo.json`; o que
  é gravado no Project e o que sai no relatório; privacidade dos logs (R8, `--detalhe`); idempotência; os
  limites declarados na spec (PR ligada só pela branch não é achada como anterior a `desde`; compare até 300
  arquivos; o motor não apaga campos).
- `README.md`: `peso/` e `docs/peso.md` na `## Estrutura do repo`.
- `CLAUDE.md`: a linha do teste no item 3 de `## A esteira`, no lugar e no texto que a `## File Change Summary`
  da spec dá.
- NÃO entra aqui: código, skills `gm-*`.

## Verification

- Command(s) that must pass:
  - `node -e 'const fs=require("fs");const m=fs.readFileSync("docs/peso.md","utf8").match(/```json\n([\s\S]*?)```/);const a=JSON.parse(m[1]),b=JSON.parse(fs.readFileSync("peso/regras-exemplo.json","utf8"));if(JSON.stringify(a)!==JSON.stringify(b))process.exit(1)'`
    (o primeiro bloco `json` do doc é o arquivo de exemplo)
  - `node --input-type=module -e 'import {carregarRegras} from "./peso/regua.mjs"; import fs from "node:fs"; carregarRegras(fs.readFileSync("peso/regras-exemplo.json","utf8"))'`
  - `node scripts/peso-teste.mjs` continua verde
- Acceptance criteria covered: decisão 10 do argumento (documentar no `docs/`); a linha do CLAUDE.md da
  `## File Change Summary`.

## Completion Checklist

- [ ] Everything in scope implemented per the spec
- [ ] Verification command(s) green
- [ ] Nenhum termo real (empresa, repo de org, domínio, pessoa) no texto

## Workflow

1. Implement; run the checklist.
2. Present the summary: the verification result first, then a risk-ranked reading order — what deserves a careful look and why, not a changelog.
3. Flip the first line of this file to `✅ Status: Complete` — **before** the commit, so the `✅` goes in it.
4. Commit from inside the repo, message ending with the trailer `Card: #96` — and put that commit to the human as a choice (*ação irreversível*), never as consent to be typed.
