# Brain for Work

*Português: [README.pt-BR.md](README.pt-BR.md)*

Brain for Work gives Claude Code the memory of your whole product, and a delivery pipeline it runs
for you. It has two parts:

- **The brain**: a local MCP server (`brain`) that indexes your specs, docs, code, GitHub cards and
  PRs, commit history and recorded decisions into one hybrid index (keyword BM25 plus local
  embeddings). Claude asks it "why does this code exist?" and gets the spec, the card, the PR and
  the decision in one search instead of ten `grep`s. Hooks brief each session, add the context each
  prompt needs and write the session note.
- **The pipeline** (`gm`): you hand Claude a request in plain language and it drives it from card to
  a pull request on `dev`, one station per session: specify, plan, implement, QA, deliver. A panel of
  reviewer roles judges the spec and the PR, findings are handled before moving on, and the pipeline
  stops for you only in five named cases (release, a product choice, a test or QA that cannot run,
  budget, an irreversible action).

Everything runs on your machine. The index is a SQLite file, embeddings are computed on the CPU by a
model that works offline, and nothing leaves the machine unless you turn on an optional external
judge (see [Security](#security)).

## Install in one step: paste this into Claude Code

Open Claude Code in the folder you want the brain to index and paste this. It works today from a
plain `git clone` of this public repo.

````text
Install Brain for Work in this machine and point it at the folder I am in now.

1. Check that Node is 22 or newer (`node --version`) and that `git` exists. Stop and tell me if not.
2. Clone the repo next to my projects, not inside the current folder:
   git clone https://github.com/leonardo-amaral-3/brain-for-work.git ~/brain-for-work
3. Run the installer (macOS/Linux/Git Bash: `./install.sh`; Windows PowerShell: `.\install.ps1`)
   from ~/brain-for-work. It builds the MCP server, copies skills and hooks into ~/.claude and
   registers the MCP server `brain` with `claude mcp add --scope user brain -- node <dist/index.js>`.
   If the registration did not happen, run: node ~/brain-for-work/packages/brain-mcp/dist/brain.js install-mcp
4. Replace ~/brain-for-work/packages/brain-mcp/brain.config.json with a minimal config whose only
   root is the folder I started in: {"produto":"<the folder name>","roots":[{"path":"<absolute cwd>","source":"docs","repo":null}]}
   (use "source":"code" with "kind":"code" for source-code folders).
5. Index it: node ~/brain-for-work/packages/brain-mcp/dist/brain.js index --full --embed --grafo
   (the first run downloads the embedding model and can take a few minutes).
6. Run: node ~/brain-for-work/packages/brain-mcp/dist/brain.js doctor
7. Tell me what was installed: the clone path, the skills and hooks copied to ~/.claude, the MCP
   registration, the config you wrote, how many documents were indexed and what `doctor` said.
   Then tell me to restart Claude Code so the `mcp__brain__*` tools show up.
````

Prefer a package manager? The `brain` command is on npm:

```bash
npm i -g brain-for-work
mkdir -p ~/.brain-for-work
# a minimal config: one root, the folder you want indexed (add more roots later)
echo '{"produto":"my-product","roots":[{"path":"'"$PWD"'","source":"docs","repo":null}]}' > ~/.brain-for-work/brain.config.json
export BRAIN_CONFIG=~/.brain-for-work/brain.config.json BRAIN_DB=~/.brain-for-work/brain.db BRAIN_DATA=~/.brain-for-work/data
brain index --full --embed --grafo
claude mcp add --scope user brain -e BRAIN_CONFIG="$BRAIN_CONFIG" -e BRAIN_DB="$BRAIN_DB" -e BRAIN_DATA="$BRAIN_DATA" -- brain mcp
brain doctor
```

Config and index live in `~/.brain-for-work`, outside the npm folder, so an upgrade keeps them. Keep
the three `export`s in your shell profile so `brain index` finds them next time.

And the pipeline and hooks come as Claude Code plugins, from the marketplace in this repo:

```text
/plugin marketplace add leonardo-amaral-3/brain-for-work
/plugin install brain@brain-for-work
/plugin install gm@brain-for-work
```

Want to see it work before pointing it at your own files? Follow the
[quickstart](docs/quickstart.md): it indexes a fictional shop in `examples/loja-exemplo` and asks
"why does cancelling an order require review?", and the decision comes back first.

## Use it

**Ask the brain.** In any session, in plain words:

> Why does cancelling an order need a review? Check the specs and decisions before answering.

Claude calls `search_context`, reads the best hit with `read_doc`, and answers with the decision,
the reason and where it lives. `vizinhanca` shows what a card, PR or file pulls along before you
change it.

**Ask for a feature.** Give Claude the request, for example a pasted customer message:

> Customers want free shipping above a cart value, configurable per region.

The `esteira` skill splits it into fronts, opens a card for each, writes and reviews the spec, plans
the tasks, implements them in a worktree, runs QA, opens the PR against `dev` and reports. You
watch; it asks only in the five stop cases. See [docs/gm-pipeline.md](docs/gm-pipeline.md).

**Record a decision.** When something is decided mid-session, say so: "Record that we chose a
30-minute stock reservation, and why." Claude calls `lembrar`, which writes the fact, the reason and
what was discarded to your decisions folder and links it in the graph. Next month the search finds
it.

## Configuration

Two local files, never committed: `packages/brain-mcp/brain.config.json` (what to index; read by the
server) and `~/.claude/brain-workspaces.json` (where your workspaces are; read by hooks and skills).
Details in [docs/configuration.md](docs/configuration.md).

- **Pack**: a folder with a `pack.json`, data only, that teaches the brain your domain: search
  synonyms, glossary, and the policy the pipeline uses (severity, evidence, sensitive categories).
  Point both config files at it. See [docs/pack.md](docs/pack.md); an example is in
  `packs/exemplo-comercio/`.
- **Policy**: the pipeline reads severity levels, business windows and sensitive-change categories
  from the effective config (default preset, then your pack, then the workspace), never from the
  skills themselves.
- **Optional external judge**: a client for an external LLM judge (`plugins/brain/hooks/jev.js`) can filter hook
  context, route searches, triage and flag contradictory decisions. It is **off by default**; each use
  is turned on in `BRAIN_JEV` and needs an API key. See [docs/security.md](docs/security.md).

## Security

By default nothing leaves your machine: the index, embeddings, session notes and decisions are local
files, and no hook or tool calls a network service. GitHub sync uses your own `gh` login. Writing a
decision as a comment on a GitHub card happens only for repos you list under `escrita.comentarioNoCard`.
The `uso` table in the index records tool calls, **including the search arguments**. What is recorded,
what is sent when the optional judge is on, and how to keep private data out of a public repo are in
[docs/security.md](docs/security.md).

## Layout

```
packages/brain-mcp/   the MCP server and the `brain` command (npm package brain-for-work)
plugins/brain/        Claude Code plugin: context/diary/briefing hooks, skills diario, mapear, defuddle
plugins/gm/           Claude Code plugin: the pipeline (esteira, triage, card, release) and its libraries
.claude-plugin/       the marketplace that lists both plugins
examples/             loja-exemplo, a fictional workspace used by the quickstart and the evals
packs/                example domain pack
docs/  templates/  scripts/
install.sh  install.ps1  sync.sh  sync.ps1   the legacy installer (copies into ~/.claude)
```

Pick **one** way to get the skills and hooks: the installer (`~/.claude/skills`, names `esteira`,
`gm-triage`, `gm-card`, `gm-release`) or the plugins. Both at once duplicate them; `brain doctor`
warns when it sees that.

## Contributing

Open an issue first for anything beyond a typo. Changes to the MCP server must close with the index
proven (`npm run smoke`, `npm run eval`), changes to skills with `node scripts/skills-comum.mjs
--check`, and nothing may carry customer or company data: the repo is public, and
`node scripts/sem-dominio.mjs` scans for it. Read [docs/contributing.md](docs/contributing.md).

## License

MIT, see [LICENSE](LICENSE).
