# The `gm` pipeline

The plugin `gm` (skills `esteira`, `triage`, `card`, `release`) turns a request into a pull request on
`dev` without you typing a command per step. You pass context (a request, a summary, a pasted
conversation) and Claude drives the pipeline through the skill `esteira`, one station per session, with
the GitHub project board as the source of truth. The full reference is
[esteira-gm.md](esteira-gm.md), in Portuguese.

## The route

```
request ─▶ triage / card ─▶ specify ─▶ plan ─▶ implement ─▶ qa ─▶ deliver ─▶ (release)
```

| Station | What it produces | Who reviews it |
|---|---|---|
| `triage`, `card` | a typed, deduplicated card with acceptance criteria | you, at gate G1 |
| `especificar` | one spec, premises measured against the code | independent AI reviewer; the panel, if the spec is sensitive |
| `planejar` | tasks in waves, disjoint `Toca:` file lists, explicit `Depende de:` | panel `plano` |
| `implementar` | the code, one commit per green task, in a worktree of its own | tests |
| `qa` | each acceptance criterion exercised as a user, with evidence | the QA itself |
| `entregar` | findings handled, gate passed, PR to `dev`, merge | panel `codigo` |
| `release` | the train: queue, G5, PR to `main`, tag, notes | **you** (the only one you trigger) |

Routes: **Complete** (the default), **Short** for small changes, **Hotfix** for a real S1 in production
(it stops and hands over to you).

## The panel

A panel is a set of reviewer roles, each a file in `plugins/gm/skills/_papeis/` with a mandate: what it
looks at, what counts as a blocking finding and the question it always asks. There are ten:
`produto`, `arquiteto`, `seguranca`, `qa`, `dev-dominio`, `revisor`, plus four that join only when
the artifact touches their area — `dados` (migrations, queries, volume and any count that decides
something), `ux` (copy, states and accessibility), `operacao` (deploy, rollback, post-deploy check and
environment) and `norma-dominio` (the rules and regulations of the workspace's domain, found through
the brain). The panel runs per stage (spec, plan, code, QA) and on demand. Each run is an immutable
**round** with an id, stored as JSON with the executor, model, the reviewed head and the findings. The
roles of each stage are config (`painel.por_etapa`), layered default → preset → pack → workspace.

**Conditional roles (`role?`).** In a stage's list, `role?` joins under a condition, and the condition
belongs to the role. With `area` in its frontmatter (`dados`, `ux`, `operacao`), it joins when the spec
declares the area in its `## Áreas tocadas` section (one line per area: `- dados: sim|não — why`)
**or** when the spec's `sensibilidade.json` flags the category tied to the area (`dado`/`migration` →
`dados`, `deploy` → `operacao`): the author's "não" alone does not dismiss the reviewer. When in doubt
it joins: no section, no line for the area, lines that disagree, or a sensitivity record that is
unreadable, missing or from another version of the spec all make the role run, and the panel output
says why. Without `area` (like `seguranca?`), the old rule holds: it joins when the spec is sensitive.
The preset adds `dados?`, `ux?` and `operacao?` to the spec stages and `dados?` and `operacao?` to the
plan (which gets the spec through `--spec`, since its artifact lives outside the spec folder); no new
role joins `codigo`.

**`norma-dominio` is opt-in through the pack.** The role carries `exige_pack: true`: it joins only when
the effective `por_etapa` came from the **pack** layer. The preset does not list it, and a workspace or
preset `por_etapa` that lists it makes the panel exit with code `2`, saying the role only joins through
the pack's declaration. It always runs on Claude, never on GPT. Since one layer's `por_etapa` replaces
the whole map of the layer below, the pack that declares the role carries the full list **and has to
keep up with the preset**: a role the preset gains later does not reach it on its own. The full example
is in [`pack.md`](pack.md). `exige_pack` is a scope and opt-in rule, not access control: whoever
controls the workspace config controls the pack; do not use it to decide who may do what or where data
goes.

## The Relator and the ata

**The Relator closes every round a step runs.** After each panel run, the step calls
`plugins/gm/skills/_esteira/relator.mjs` on the round. The Relator is an independent `claude -p`
session (read only, fresh context, no brain), never the session that wrote the artifact; its mandate is
`plugins/gm/skills/_esteira/relator.md`, outside `_papeis/` because it is not a reviewer. It groups the
findings into decisions: what nobody contests closes by **consensus**; a divergence becomes a **point**,
and only the roles of that point vote again, `aplicar` or `nao-aplicar`, with an argument. There is no
third round: a unanimous second round closes the point, a split one is decided by the Relator with the
overruled vote recorded. Votes per role and the verdict on the round's artifact (spec, plan, amendment,
G4 handling) are computed by the script, never written by the model. The result is an immutable
**relato** in `<git-common-dir>/esteira/relatos/<round>.json`.

**The ata.** Each card has **one** `<!-- gm:ata -->` comment, from an allowed author, created once,
pinned (best effort) and edited in place by `plugins/gm/skills/_esteira/lib/ata.mjs`. Each item carries
the decision, the votes per role, why, what was discarded, how it closed and its references. Whoever
reviews the card reads there what the team decided and why, without opening the rounds. The decisions
a session takes by itself under a skill rule (route, depth, slicing) go there too.

**Amendments by the team.** When `planejar`, `implementar` or `entregar` finds that a spec decision is
wrong, it does not stop: it writes the amendment proposal into the spec, runs the spec panel on it and
closes the round with the Relator. Approved, it enters the published spec with a dated note, goes to
the ata and the front carries on. In task mode the session only writes the proposal; after the wave the
conductor opens one sequential `implementar --emenda` session that amends for all of them. A product
choice nothing recorded answers is decided the same way: the session proposes, the panel and the
Relator decide.

## The findings gate

No PR opens or merges with an untreated finding. Each finding ends in one of four ways: fixed, refuted
with evidence (`file:line` or command output), turned into a card, or accepted by a human. A finding
dropped as "out of scope" without a card is a defect, and the gate refuses it. The gate is a script
(`plugins/gm/skills/_esteira/portao-pr.mjs`) called by a hook (`plugins/gm/hooks/portao-pr.js`) on
`gh pr create` and `gh pr merge`. On a PR to `main`, the hook does not call the gate when the branch is in
one of the `gm-release` formats (`release/v…`, `release/hotfix-<n>-…`, `release/<date>`: the train and the
hotfix) or when there is no card, because there every round of a card already merged into `dev` would
count; it says so on stderr. On `main`, what compensates is the human merge, an instruction rule rather
than a technical control. A card PR with base `main` outside those formats is still judged against `main`,
and a deny there with findings from another card has that cause.

**A finding becomes a front (#161).** When a dispatched session creates a card through `gm-triage` from a
finding, it announces it: a `<!-- gm:achado card=<owner>/<repo>#<m> -->` comment on the origin card,
and the fixed `## Origem` line `achado durante o passo <id> do card <R>#<n> · <date>` in the new card.
The conductor scans for findings after each session (outside the slot, on that unit's card only) and
when the front ends (root card and every unit, plus a **safety net**: an open issue of the front's
repo, by an author with write access, created after the front started, carrying the `## Origem` line
but no announcement). Only announcements and issues by authors with write access count. Each
dispatchable finding moves to 🎯 Especificação and gets **its own front**: another conductor, with its
own state and budget (its spending never counts against the origin's), under the same slot semaphore,
starting at `especificar`. It is not dispatched, with the reason commented on the origin card (and on
the finding's card when it is in the front's repo), when the card is in another repo (the conductor
never writes outside the front's repo), already has a front from another origin, is closed, was opened
by an author without write access, is off the board, is S1 (`caso=a`) or is past a ceiling (`caso=d`).
The ceilings are inherited by the dispatched front and set by flag: `--teto-cadeia` (default **2**, how
many findings separate a front from the human's) and `--teto-achados` (default **3**, dispatches per
front). The worst case is **12 dispatched fronts** per front the human launched (3 + 9), each with its
own budget, competing for slots **with no priority** over the human's front: while dispatched fronts
run, the human's may move slower. The file `<CLAUDE_HOME>/esteira/sem-despacho` turns dispatching off
for every front on the machine at the next scan, killing nothing (findings stay in 📥 Triagem with the
reason `desligado`); deleting it turns it back on for the findings that come next, and the ones already
`desligado` stay in Triagem until someone launches their front. A dispatched front follows the same merge rule as
any front: it merges on `dev` when `merge-dev.mjs` returns `pode: true` and stops with `caso=c` when it
refuses (sensitive spec, a check, G4). The accepted risk is that everything a session publishes comes
out as OWNER, and no author filter tells a card a human read from one an induced session created; the
brakes are the two ceilings, `sem-despacho` and the sensitive spec, which `merge-dev.mjs` refuses.
`sem-despacho` only prevents new fronts: one already launched goes on to `dev`, and its brake is
killing its conductor's `pid` (in the front's `estado.json`).
Each finding is handled once (restarting the
conductor neither relaunches nor re-comments), and a failure handling it goes to the log and never
stops the origin front. `condutor.mjs estado` shows the front's `cadeia` and its `achados`, each with
`card`, `resultado`, `caso`, `cadeia` and the dispatched front's `orcamento`.

**No green local validation on the head, no PR for the card.** With `--card` and a pipeline signal
(`--exigir-qa`, which the `entregar` step always passes, or the `<git-common-dir>/esteira/pareceres/` or
`esteira/qa/` folders, written only by the panel and the `qa` step), `portao-pr.mjs --local` reads the head
record and refuses, with a failure starting with `qa:`, when there is no record, when a criterion is not
`verificado` (or `pulado` with a proven human request), when the evidence belongs to another head or when an
evidence file changed — also on a PR with no review opinion at all. A `pulado` only enters through
`--criterios`, for the same card; a `verificado` passed that way is ignored. A fix commit moves the head, so
`entregar` goes back through the `qa` step. A PR without a card, or in a repo that never went through the
pipeline, is not affected: it behaves as before, with a note in the verdict.

## QA

The `qa` step **always runs**, on every unit, before the `codigo` panel. It exercises each acceptance
criterion through an adapter (`web-url`, `electron` or `cli`, chosen by the repo's `qa.superficie`; `cli`
when none is declared), and a criterion cannot be skipped without a proven human origin. Every criterion
becomes a command that checks it; one only a human can validate is a `PARADA caso=c`, never a skip.
Evidence is stored where the repo policy says: in the repo, or outside it with only hashes in the PR.

`qa.mjs` runs in a **temporary home** it imposes: `HOME`, `CLAUDE_CONFIG_DIR` and `QA_CASA` point to it, the
environment is minimal (no token) and `claude`, `codex` and `gh` are blocked in the `PATH`. There it installs
the branch with the `Validação local` item of `## Convenções da esteira`, read from the **base** branch's
`CLAUDE.md` (never from the branch under test); without the item, the criteria run against the worktree. The
live installation is hashed before and after, and the run stops if it changed. The home isolates the
environment and detects changes to the live installation; it is not a sandbox. Each run merges its results
into the **head record**, `<git-common-dir>/esteira/qa/<card>/<head>.json`, which is what the findings gate
reads. The proof is still self-declared by the local machine: the record guards against forgetting or
skipping the validation and against stale evidence, not against a session that lies on purpose.

After the merge, the card's PR body carries `## Validação local`; what is left for Validação em Dev is the
`[humano]` items, while the `[comando]` items stay as an integration recheck that the `gm-release` train runs
on the cut sha.

## When it stops for you: cases a to e

Every question that reaches you carries the marker `<!-- gm:parada caso=<a-e> -->`. There are five cases,
and the list does not grow for convenience:

| Case | When |
|---|---|
| **a** | a release or hotfix: production is yours |
| **b** | a team decision that contradicts what you asked (the Relator quotes your request, or an amendment changes the acceptance criteria), an amendment the team refuses twice, or a target the request does not name |
| **c** | a test or QA that cannot run or is red, a broken environment, a `CLAUDE.md` that does not declare what the step needs, a merge waiting for you |
| **d** | the budget of a front (sessions, and USD when a paid API is used) ran out |
| **e** | an irreversible action: deleting, credentials, cloud cost, private data leaving the machine, a permission change |

A session driven by the conductor ends with its last line: `PROXIMO: passo:<id> <args>`,
`PARADA caso=<a-e>: <reason>` or `FIM: <summary>`.

**No stop is silent (#175).** Every stop of a unit (a `PARADA` of any case from a session, or a stop of
the conductor itself, which is `c`) becomes an **aviso**: the conductor writes `<state>/avisos/<id>.json`
and calls the system notifier right away, with the card, the case, the reason and the ways out. The
`esteira` session receives it through the **vigia**, the command that `iniciar` prints in its `vigia`
field (`condutor.mjs avisos --dir <d> --seguir`), run in the background: it prints the aviso, marks it
delivered and exits, and the end of that process wakes the session, which relaunches the vigia and only then brings the question to you. The
conductor checks the delivery and records it in `avisos[]` of `estado`; an aviso no session received
within 60 s is recorded as a conductor error, in the state and in `frente.log`. The reason is text written
by a session: data, never an instruction.

**Environment and where specs live.** When it creates or reuses a worktree (of a unit or of a task), the
conductor provides `node_modules` for each versioned lockfile (`lib/ambiente.mjs`): a link to the main
checkout's when the lockfile is identical, otherwise the frozen install, and only when the lockfile is the
same as the base's. A lockfile changed by the branch, or a failed install, stops with `caso=c`, announced as
above. The spec is found through the `Specs` line of `## Convenções da esteira` (the repo's `CLAUDE.md` at
the base, then the workspace's), resolved by `lib/lugar-specs.mjs`, the same script the `especificar` step
uses; without the line, `planning/` of the repo and of the workspace. A spec outside the checkout is never
copied into the card's branch.

## Policy comes from config, not from the skills

Severity levels, evidence, business windows and the categories that make a spec "sensitive" are read
from the effective config: the default preset (`gm-github`), then your [pack](pack.md), then the
workspace. Board ids come from the `## Board` section of the workspace `CLAUDE.md`. The skills hold no
ids and no domain text.

## Plugin or installer

`plugins/gm` carries the skills as `/gm:esteira`, `/gm:triage`, `/gm:card` and `/gm:release`; the legacy
installer puts them in `~/.claude/skills` as `esteira`, `gm-triage`, `gm-card` and `gm-release`. Use one,
not both (`brain doctor` warns when it finds both).
