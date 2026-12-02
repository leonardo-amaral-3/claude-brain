❌ Status: Not Started
Onda: 2
Depende de: 2
Toca: `skills/_esteira/qa/web-url.mjs`, `skills/_esteira/qa/electron.mjs`, `skills/_esteira/qa/playwright.mjs`, `scripts/qa-teste/adaptadores.mjs`

# Task 5: Adaptadores `web-url` e `electron`

## Context

You are implementing part of a larger feature. Read this first:
- **Spec**: [`planning/113-esteira-agentica/spec.md`](../../spec.md) — ALL requirements, technical decisions, patterns and standards. Follow it strictly; do not deviate. If reality contradicts the spec, STOP and follow the deviation protocol (do not improvise silently).
- **Emendas da fase**: [`planning/113-esteira-agentica/emendas/f3.md`](../../emendas/f3.md) — F3-3 (Playwright resolvido do repo sob teste, driver injetável, prova real na Validação em Dev).
- **Card**: #118 (fase F3 do épico #113). O contrato da fase é o comentário `gm:spec-ref` do #118.

Seções que governam esta task: R5 e `### F3 — Critério de aceite e QA` (adaptadores `web-url` e `electron`).

Premissas em que ela se apoia: P6 — `playwright` não resolve neste repo; P7 — não há `xvfb-run` na máquina, e há display (`DISPLAY` setado).

The code lives in the `claude-brain/` repository (this worktree); run every git command from its root. Work happens on the branch `feat/118-criterio-e-qa` (already checked out).

This is task 5 of 7. As tasks de `Depende de:` já estão no código; outras desta onda correm ao mesmo tempo em outras worktrees e não estão aqui.

## Scope

- `playwright.mjs`: resolve o Playwright a partir do repo sob teste e devolve um driver; sem Playwright resolvível, devolve o motivo (que o QA transforma em `PARADA caso=c`, nunca em pulo).
- `web-url.mjs`: o adaptador sobre o driver, com perfil limpo.
- `electron.mjs`: o adaptador sobre `_electron.launch`, com `xvfb-run` só no Linux sem display (e motivo claro quando faltar).
- Ambos implementam a interface do adaptador definida no `nucleo.mjs` da task 2, sem mudá-la.
- `scripts/qa-teste/adaptadores.mjs`: os dois adaptadores com um driver falso — print com a asserção nomeada, console capturado, perfil limpo, a falta de Playwright e a falta de display viram motivo, não exceção.

**Fora do escopo**: instalar navegador ou pacote (proibido); rodar com navegador real (Validação em Dev); mudar o `nucleo.mjs`.

## Verification

- `node scripts/qa-teste/adaptadores.mjs` sai `0`
- `node scripts/qa-teste.mjs` sai `0`
- Acceptance criteria covered: R5 (superfícies `web-url` e `electron`, com driver falso)

## Completion Checklist

- [ ] Everything in scope implemented per the spec
- [ ] Verification command(s) green
- [ ] Code compiles; no unused imports/variables

## Workflow

1. Implement; run the checklist.
2. Present the summary: the verification result first, then a risk-ranked reading order — what deserves a careful look and why, not a changelog.
3. Flip the first line of this file to `✅ Status: Complete` — **before** the commit, so the `✅` goes in it.
4. Commit from the repo root, message ending with the trailer `Card: #118` — and put that commit to the human as a choice (*ação irreversível*), never as consent to be typed.
