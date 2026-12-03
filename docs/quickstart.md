*Português: [quickstart.pt-BR.md](quickstart.pt-BR.md)*

# Quickstart

From a fresh clone to one answer from the brain, using the fictional shop in `examples/loja-exemplo`
(specs, decisions, cards, PRs, a map and TypeScript code; no real data). It takes a few minutes; the
first run downloads the embedding model.

Requirements: Node 22 or newer, `git`, and [Claude Code](https://claude.com/claude-code). `gh` is only
needed to sync your own cards and PRs.

## 1. Clone and install

```sh
git clone https://github.com/leonardo-amaral-3/brain-for-work.git ~/brain-for-work
cd ~/brain-for-work
./install.sh            # Windows PowerShell: .\install.ps1
```

The installer builds the MCP server, copies skills and hooks into `~/.claude`, wires the hooks in
`~/.claude/settings.json` (keeping a `.bak`), registers the MCP server `brain` and creates the two
local config files. It is idempotent. `./install.sh --dry-run` shows what it would do.

## 2. Index the example

```sh
export EXEMPLO="$PWD/examples/loja-exemplo"
export BRAIN_CONFIG="$EXEMPLO/brain.config.json"
export BRAIN_DB="$PWD/packages/brain-mcp/data/exemplo.db"
node packages/brain-mcp/dist/brain.js index --full --embed --grafo
node packages/brain-mcp/dist/brain.js doctor
```

`doctor` exits `0` when nothing is broken and prints warnings for what is merely missing.

## 3. Ask

Start Claude Code with the same variables set, so the MCP server reads the example index:

```sh
claude
```

> Why does cancelling an order require review?

The first hit is the decision `examples/loja-exemplo/decisoes/2026-11-05-cancelamento-de-pedido-exige-revisao.md`:
what was decided, why, and what was discarded. That is the whole point: the reason lives next to the
code, and one search finds it.

Without Claude, `npm run eval:exemplo` (inside `packages/brain-mcp`) does the same thing: it indexes
the example into a temporary database, runs the public golden set and checks that this question puts
that decision at rank 1.

## 4. Point it at your own files

Replace the config with one that lists your folders (see [configuration](configuration.md)), unset the
three variables above and run `brain index` again. The one-paste version of steps 1 to 4 is in the
[README](../README.md#install-in-one-step-paste-this-into-claude-code).

## Check the install from scratch

`node scripts/prova-instalacao.mjs` replays this quickstart in a temporary folder with a temporary
`HOME`, a stand-in `claude` and no network, and exits `0` only if the example decision comes back at
rank 1. It never touches your real `~/.claude`.
