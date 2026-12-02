❌ Status: Not Started
Onda: 1
Depende de: —
Toca: `skills/_papeis/qa.md`, `skills/_papeis/dev-dominio.md`, `skills/_papeis/revisor.md`

# Task 2: Os papéis `qa`, `dev-dominio` e `revisor`

## Context

You are implementing part of a larger feature. Read this first:
- **Spec**: [`planning/113-esteira-agentica/spec.md`](../../spec.md) — ALL requirements, technical decisions, patterns and standards. Follow it strictly; do not deviate. If reality contradicts the spec, STOP and follow the deviation protocol (do not improvise silently).
- **Emendas da fase**: [`planning/113-esteira-agentica/emendas/f1.md`](../../emendas/f1.md) — em especial "`tools_claude` opcional no frontmatter do papel".
- **Card**: #116 (fase F1 do épico #113). O trailer dos commits é `Card: #116`.

The code lives in the `claude-brain/` repository (this worktree) — **its own git repository**; run every git command from inside it. Work happens on the feature branch named in the spec's `## Execution` (already checked out by `/gm-implement`).

This is task 2 of 4. As tasks de `Depende de:` já estão no código; outras desta onda correm ao mesmo tempo em outras worktrees e não estão aqui.

Premissas medidas: os três papéis da F0 (`skills/_papeis/{produto,arquiteto,seguranca}.md`) são o
molde — frontmatter `id`, `nome`, `etapas`, `precisa_brain` e um corpo com mandato, a pergunta que o
papel sempre faz e o formato de resposta em pt-BR. Eles não são editados aqui (partição da F0).

**Repo público:** nenhum termo, caminho ou card do consumidor privado nos mandatos.

## Scope

- Os três arquivos de `## Contratos` › `### Papel` que a partição dá à F1: `qa`, `dev-dominio` e
  `revisor`, com as etapas, o mandato e o `precisa_brain` da tabela, no mesmo molde dos três da F0
  (mesma estrutura de corpo, prefixo próprio nos ids dos achados).
- `dev-dominio` é o único com `precisa_brain: true`; o mandato dele diz o que ele consulta no
  cérebro (`vizinhanca`, `search_context`).
- `revisor` exige `arquivo:linha` em todo achado (mandato da tabela).

**Fora desta task:** o `painel.mjs` que lê estes arquivos (tasks 3 e 4); os papéis da F0;
`skills/_comum/` e qualquer `SKILL.md`.

## Verification

- Command(s) that must pass:
  - `node scripts/skills-comum.mjs --check` (código 0; `CLAUDE.md` › `## A esteira` item 3, mudou `skills/`);
  - `node -e 'const fs=require("fs");for(const p of ["produto","arquiteto","seguranca","qa","dev-dominio","revisor"]){const fm=fs.readFileSync("skills/_papeis/"+p+".md","utf8").split("---")[1]||"";for(const k of ["id: "+p,"nome:","etapas:","precisa_brain:"])if(!fm.includes(k)){console.error(p,"sem",k);process.exit(1)}}'` (código 0).
  - O `scripts/painel-teste.mjs` da task 3 carrega os seis papéis e confere etapas e `precisa_brain` contra a tabela da spec.
- Acceptance criteria covered: R2 (os papéis configurados de cada etapa existem); `### Papel`.

## Completion Checklist

- [ ] Everything in scope implemented per the spec
- [ ] Verification command(s) green
- [ ] Code compiles; no unused imports/variables

## Workflow

1. Implement; run the checklist.
2. Present the summary: the verification result first, then a risk-ranked reading order — what deserves a careful look and why, not a changelog.
3. Flip the first line of this file to `✅ Status: Complete` — **before** the commit, so the `✅` goes in it.
4. Commit from inside `claude-brain/`, message ending with the trailer `Card: #116` — and put that commit to the human as a choice (*ação irreversível*), never as consent to be typed.
