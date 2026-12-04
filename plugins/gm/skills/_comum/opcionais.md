# Blocos opcionais das skills do plugin `gm`

Irmão de `convencoes.md`: blocos que valem só para **algumas** skills. Cada seção `##` daqui é
carimbada por `node scripts/skills-comum.mjs`, byte a byte, em toda skill de `plugins/*/skills/` que já
tenha aquele cabeçalho — a skill entra no bloco escrevendo o cabeçalho, e sai apagando-o. Ao
contrário de `convencoes.md`, **não** há "todos ou nenhum": skill sem o cabeçalho fica como está.
Cabeçalho que exista nas duas fontes é erro (código `2`): um bloco tem uma fonte só.

As seções abaixo são instruções de skill: ficam em inglês, e o que o humano lê fica em pt-BR.

## Política do workspace

Before the first step that uses severity, business windows, evidence, the critical flow, external deadlines or sensitive categories, run once, with a 60 s timeout: `node "<resolver>/config-efetiva.cjs" politica --cwd "<the session's working directory>"`, where `<resolver>` is the first of `<Base directory for this skill>/../../lib` (plugin layout) and `<Base directory for this skill>/../../hooks` (installed in `~/.claude`) that holds the file. It prints `Política: …` and the sections `### Fluxo crítico`, `### Severidade`, `### Janelas de negócio`, `### Prazos externos`, `### Evidências` and `### Categorias sensíveis`.

Wherever this skill writes a marker, use exactly what the policy printed for it: ⟨fluxo crítico⟩ = the body of `### Fluxo crítico`; ⟨S1⟩ = the text after `**S1** — ` up to the end of that line; ⟨critério expedite⟩ = the indented list under `Critério do trilho expedite`; ⟨S2⟩, ⟨S3⟩ = the text after `**S2** — ` / `**S3** — `; ⟨janelas⟩ = the body of `### Janelas de negócio`; ⟨prazos externos⟩, ⟨evidências⟩ = the body of those sections; ⟨categorias sensíveis⟩ = the list under `### Categorias sensíveis`.

Any exit code other than 0, or empty output → stop: say what failed (no human → `PARADA: política do workspace ilegível — <stderr>`). Never fall back to a policy remembered from another session or from this file.

## Relator e ata

Every step that runs `painel.mjs` closes the round with the Relator, records the front's decisions in
the card's `gm:ata`, and amends the spec as a team instead of stopping. The Relator is an independent
session (`claude -p`, read only, fresh context), never the session that wrote the artifact.

### Close every round

Right after each `painel.mjs` that exits `0`: write the argument file (below) and run
`node "<skills>/_esteira/relator.mjs" --rodada <rodada> --card <owner>/<repo>#<n> --argumento <arquivo> --tema "<tema>"`
(or `--sem-argumento` in place of `--argumento <arquivo>`), with a Bash timeout of 600 s. By exit code:

- `0` → apply each decision of the relato. `aplicar` changes the artifact (in the `codigo` panel, the
  finding is `corrigido`); `nao-aplicar` does not (in `codigo`, it is `refutado` with the evidence of
  the `porque`, and the `concorda:` comes from the panel's divergence). A relato with `atalho: true`:
  treat each finding as before, with evidence — the shortcut never orders a false positive fixed.
  Then `node "<skills>/_esteira/lib/ata.mjs" --card <owner>/<repo>#<n> --relato <relato>`, where
  `<relato>` is the file `relator.mjs` wrote, `<git-common-dir>/esteira/relatos/<rodada>.json`.
- `3` → record the ata (`ata.mjs --relato`, which marks the item `aguarda-humano`) and close
  `PARADA caso=b: <decisão> contradiz o pedido — <o trecho na forma que o relato permite publicar>`,
  with `<!-- gm:parada caso=b -->` on the card question, context before jargon, and both exits.
- `1` → run it once more; `1` again → `PARADA caso=c: relator falhou — <motivo>`.
- `2` → fix the usage; an environment failure → `PARADA caso=c`.

Never apply a decision before the relato exists; never rewrite the relato. The step's final report
lists, one line each, every decision with `fechamento: relator` and an overruled vote
(`D<k> · <tema> — vencido: <papel>`) and every `escolha_de_produto`
(`D<k> · escolha de produto: <decisão>`), so the human sees them without opening the ata.

### The argument file

`relator.mjs` assembles the request by itself from the card and its parent; the session hands over
only what it alone has: the human's text in the dispatch argument (what follows "O que o … quer" or
its equivalent), verbatim, written to `<git-common-dir>/esteira/pedidos/<n>-<AAAAMMDDTHHMMSS>.txt` with
mode `0600` — never inside the working tree: `relator.mjs` refuses it. No human text in the argument
→ `--sem-argumento`. Nothing else: spec, plan and findings are not the request.

### Record in the ata

When the session decides by itself one of the front's decision rows (route, depth, slicing), write
the item (`fechamento: sessao`, `regra: "<skill> · <linha da tabela>"`, `votos: []`) and run
`node "<skills>/_esteira/lib/ata.mjs" --card <owner>/<repo>#<n> --item <arquivo>`. Exit `1` does not stop the front: say in the
final report that the ata is pending; the journal publishes it on the next call. The ata does not
replace `lembrar`: both are done.

### Amend as a team

When the step finds that a decision of the spec is wrong (a deviation, a decision that fell, a
premise that failed):

1. Write the proposal in `spec.md`: section `## Emendas` (created before `## Pareceres do painel` when
   missing), subsection `### Emenda <AAAA-MM-DD>-<k> · <título>` with *what the spec decided*, *what
   the code or the measurement showed* (`arquivo:linha` or the command output), *the change* and *the
   affected sections*; edit the affected sections in place.
2. Do not update the `gm:spec` comment before the relato: `relator.mjs` reads the spec as it was from
   it. Classify again (`sensivel.mjs`, as step 8 of `especificar`: never back to not sensitive) and
   run the spec panel (`spec-feature` or `spec-correcao`, the spec's own type) on `spec.md`; close the
   round with the Relator, `--tema "Emenda <AAAA-MM-DD>-<k> · <título>"`. An amendment that changes
   `### Critérios de aceite` always exits `3`: it changes what the human asked for.
3. `0` → the amendment is approved with the relato's decisions applied: update the `gm:spec` comment
   (PATCH, a dated note at the top of the amendment), `ata.mjs --relato`, `lembrar` (what, why, what
   was discarded), create or adjust the task the amendment calls for (file in `tasks/` and line in
   `gm:tasks`), and carry on. `3` → `PARADA caso=b` as above. Exit `4` (amendment refused) → back to
   item 1 **once**, with the proposal redone and a **new id** (`<AAAA-MM-DD>-<k+1>`); the refused one
   stays in `spec.md` with its header changed to `### Emenda recusada <AAAA-MM-DD>-<k> · <título>` and
   the note "recusada pela equipe, relato `<rodada>`", and the affected sections go back to their
   previous text. A second `4` → `PARADA caso=b: a equipe recusou duas propostas de emenda — <as duas>`.
4. In task mode (`--task`), do not amend: write the proposal (the text of item 1, without touching
   `spec.md`) to `<git-common-dir>/esteira/emendas/<n>-t<id>-<AAAAMMDDTHHMMSS>.md`, do not mark the task
   ✅, do not commit partial code, and undo **only what this session wrote**:
   `git restore --staged --worktree -- <each file it changed>` and the removal of each file it
   created, named one by one (never `git clean` nor `restore -- .`): what it learned is in the
   proposal. Then close `PROXIMO: passo:implementar <pasta> --card <n> --emenda <arquivo>`. A
   sequential session that finds a deviation undoes its own draft the same way before amending. The
   conductor checks that the worktree was left clean.

## Ambiente na entrada

Before the first test, build or commit — a broken environment found halfway costs the minutes
already spent. Read the item *Ambiente* of the workspace `CLAUDE.md`, wherever it sits (by
convention under `## Convenções da esteira`), and check, in this order; stop at the first failure
with the reason and the output that proves it (no human → `PARADA: ambiente — <o que falta>`):

1. **Disk.** Free space where the working tree lives (`df -Pk .`, column *Available*) is at least
   the minimum the item declares — 2 GB when it declares none.
2. **Dependencies.** Every package the diff touches that has a lockfile next to its `package.json`
   has its `node_modules/` (a folder or a junction). Missing → do what the item declares for
   providing them; nothing declared → stop. Never install by default: installing is what fills the
   disk.
3. **Services.** Each service the item declares, by the command it gives to prove it is up. None
   declared → nothing to check.

No *Ambiente* item at all → checks 1 and 2 with the defaults, and one line saying the workspace
declares none. Applies to every step that needs a checkout of the card's branch.
