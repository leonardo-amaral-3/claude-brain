*Português: [contributing.pt-BR.md](contributing.pt-BR.md)*

# Contributing

Open an issue before anything bigger than a typo, so the shape of the change is agreed first. Work
goes on a branch `feat/<n>-<slug>` cut from `dev` and comes back by pull request to `dev`; `main` only
receives a PR from `dev` when a release goes out.

## Layout

```
packages/brain-mcp/   MCP server (TypeScript) and the `brain` command; scripts/ holds smoke, eval, evals' goldens
plugins/brain/        hooks (context, diary, briefing) and skills diario, mapear, defuddle
plugins/gm/           the pipeline: skills esteira, triage, card, release; _comum, _papeis, _esteira; lib/
examples/loja-exemplo a fictional workspace (the public eval and the quickstart read it)
scripts/              repo tests (`*-teste.mjs`), skills-comum.mjs, sem-dominio.mjs, prova-instalacao.mjs
manifesto.json        what the legacy installer copies into ~/.claude, and where each name comes from
```

The copy that Claude Code runs is the **installation**, not this folder: `install.sh`/`sync.sh` move
files between the repo and `~/.claude`. Edit the repo, then `./sync.sh status` shows the difference.

## What each change must close with

No CI runs the tests; the local run is the gate, and a PR opens only with it green. Exit code `1` is
red, and `2` means the measurement did not happen (also red).

- `packages/brain-mcp/src/`: `npm run build`, `npm run smoke` and `npm run eval -- --base origin/dev`
  inside the package. `npm run eval:exemplo` proves the search against the public example.
- `plugins/*/skills/`: `node scripts/skills-comum.mjs --check`. The three common blocks are stamped from
  `plugins/gm/skills/_comum/convencoes.md`; edit the source, run the script without `--check`, never
  edit the copy.
- Anything else: run the `scripts/<area>-teste.mjs` that covers it (they are named after what they test)
  and `node scripts/sem-dominio.mjs --termos <your-list>`.
- Installer or manifest changes: `node scripts/sync-teste.mjs` and `node scripts/prova-instalacao.mjs`,
  and the same change in the `.sh` and the `.ps1`.

No test calls `claude`, `codex` or `gh` for real, and none touches the network or your `~/.claude`.

## Releasing

- The version lives in `packages/brain-mcp/package.json`. `package-lock.json`, both `plugin.json` and
  both entries of `.claude-plugin/marketplace.json` carry the same number, the MCP server reads it at
  runtime, and `node scripts/plugins-teste.mjs` fails when they differ. Bump them together, on a card
  branch, before the release PR.
- Semver: a new feature bumps the minor, a fix the patch. A hotfix to `main` bumps the patch in its own
  PR.
- The release tag is `v<that version>` (e.g. `v0.2.0`) on `main` after the release PR merges — not the
  calendar tag the `release` skill uses by default (this repo declares it in `CLAUDE.md`, item
  **Tag do release**).
- The `v0.2.0` notes carry one line telling whoever already had the `gm` plugin installed to reinstall
  it: `main` already announced `gm` 0.2.0 with older content, and a client that compares numbers may
  not update.
- Before the first semver release, the maintainer protects the `v*` tags in the repository settings (the
  tag checks above are instructions to the `release` skill, not code).
- `npm publish` runs **after** the merge into `main`, by hand, by the maintainer (the npm account has
  2FA), inside `packages/brain-mcp`, from a checkout where `git status --porcelain` is empty and `HEAD`
  is the tag (`git rev-parse HEAD` = `git rev-parse v<version>^{}`). Before it: `node
  scripts/plugins-teste.mjs` exits `0`; `rm -rf dist && npm ci && npm run build`, then `npm run smoke`
  against the maintainer's own config and index (the smoke starts the server and checks that
  `initialize` announces the version); `npm pack --dry-run` lists what goes out. `dist/` is not
  versioned, so a stale build would otherwise be published, and npm never accepts the same number
  twice. Nothing in the pipeline publishes.

## What never goes in

The repo is public. No customer, company or product data: not in specs, fixtures, goldens, commit
messages or examples. Use the fictional shop in `examples/`. Specs and the private golden set live
outside the repo (`planning/README.md` says where). `node scripts/sem-dominio.mjs` is the check.

## Style

Skills and docs are written for the person reading them: say what happens, no marketing. English is the
default for docs and READMEs, with a `.pt-BR.md` beside each; the skills and the pipeline's internals are
still in Portuguese.
