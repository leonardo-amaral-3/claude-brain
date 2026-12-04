*Português: [security.pt-BR.md](security.pt-BR.md)*

# Security

## What stays on your machine

By default, everything: the SQLite index, the embeddings (computed on the CPU by a local model), the
session notes, the decisions, the config and the pipeline state. No hook and no tool sends your files
to a service of its own. Three things touch the network, and each is yours to control (the session-end
hook, below, talks only to Claude Code, the way your session already does):

- **First run of `brain index --embed`** downloads the embedding model once, then works offline.
- **GitHub sync** (`github.repos`) calls the GitHub API through your own `gh` login.
- **Decision as card comment**: `lembrar` posts a decision to a GitHub card only for repos listed in
  `escrita.comentarioNoCard` of `brain.config.json`. Without that key, or with an empty list, it never
  posts. A pack cannot set it.

## The session-end hook

The `brain` plugin's `SessionEnd` hook (`obsidian-diario.js`) writes the session note in 0.2 s, then
starts `obsidian-diario-titulo.js` in the background. That process resumes the session that just ended
in a fork (`claude -p --resume <id> --fork-session`) and runs `/diario` on it, **with permission prompts
skipped**, because nobody is there to answer them. It reads the whole transcript, so text you pasted
into the session (an issue, a web page) is read again by an unsupervised Claude that can write files.
If that is not acceptable for a workspace, set `DIARIO_ENRIQUECER=0` in the environment Claude Code
runs in: the note is still written, with a provisional title, and no `claude -p` runs. The session id
is checked against the id format before it goes into the command line.

## What the `uso` table records

The index keeps a table `uso` with every tool call: which tool, the **arguments** (for `search_context`,
the query text and filters), milliseconds, response size, whether it came back empty and whether the
semantic pass answered. It is how `npm run uso` reports latency and how `npm run colher` harvests a
golden set from real questions. It lives in the local index file only. Consequences:

- Treat the index file (`packages/brain-mcp/data/brain.db`, or `BRAIN_DB`) as private. Do not commit or
  share it; it holds your documents and your queries.
- There is no switch to turn the recording off in this version; delete the table's rows or the index
  and rebuild it with `brain index --full` if you need to.

## The optional external judge (off by default)

`plugins/brain/hooks/jev.js` is a client for an external LLM judge. Each use is turned on separately in `BRAIN_JEV`
(`contexto`, `triagem`, `spec`, `parada`, `roteador`, `lembrar`; no wildcard) and also needs
`TYPESAFE_API_KEY`. With any of the two missing, nothing is sent. When a use is on, it sends only what
that use needs: for the search router, the query (trimmed and cut at 500 code points); for the
contradiction check in `lembrar`, the new fact and the neighbouring decisions it compares against. Any
failure, bad value or timeout falls back to the behavior without the judge. Do not turn a use on for
a workspace whose text must not leave the machine. `BRAIN_JEV_FALSO` swaps in a fake client that never
touches the network (the tests use it).

## What never goes in the public repo

This repository is public. Specs, decisions, golden sets and hook fixtures from a real product do not
belong here. `node scripts/sem-dominio.mjs --termos <file>` scans every tracked file (and, with
`--github`, issues, PRs and comments) for the terms in your private list, never printing the term, only
`file:line` and the term number. It exits `0` clean, `1` on a hit, `2` if it could not scan. A line that
legitimately matches a term (a YAML key, a CLI flag) carries the marker `sem-dominio:ignorar`.
Private material (golden set, smoke cases, specs) lives in a separate private folder, and the evals read
it through `BRAIN_GOLDEN` and `BRAIN_SMOKE_CASOS`.

## The pipeline's own limits

The pipeline never merges to `main`, never releases and never publishes; those are yours. A PR hook
(`portao-pr.js`) refuses `gh pr create` and merges while findings are untreated (on PRs to `main`, the `gm-release`
`release/*` branches and card-less PRs are not judged by the hook; `main` relies on the human merge, an
instruction rule rather than a technical control). Reviewer text and
GitHub content are treated as data, never as instructions. The five stop cases include "private data
leaving the machine" and "credentials": there the pipeline asks, always.

**Accepted risk: a front opened from a finding reaches `dev` without a human.** A finding that a
dispatched session turns into a card (`gm-triage`, Step 5b) gets a front of its own, and that front
merges into `dev` by the same rule as any other (`merge-dev.mjs` with `pode: true`). Sessions post as
your account, so the write-access author filter does not tell a card you read from a card a session
created out of third-party text. The brakes are the ceilings (`--teto-cadeia`, default 2, and
`--teto-achados`, default 3, per front), each front's panel and QA, a sensitive spec, which stops
before the merge, and the release to `main`, which is always yours. To switch dispatch off on the
machine, create the file `esteira/sem-despacho` in the Claude Code config folder.

## Reporting a problem

Open a private security advisory on the repository, or an issue without exploit details if it is not
sensitive.
