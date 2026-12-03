*Português: [configuration.pt-BR.md](configuration.pt-BR.md)*

# Configuration

Two local files, never committed: each machine has its own.

## 1. `packages/brain-mcp/brain.config.json`: what to index

Read by the MCP server and by `brain index`. `BRAIN_CONFIG` points to another file. A list of `roots`:
each is a folder plus the `source` that classifies what is inside; search filters by it.

```jsonc
{
  "vars": { "WS": "${HOME}/my-workspace" },
  "produto": "My Product (what it does in 3 words)",
  "sinonimos": { "invoice": ["bill", "receipt"] },
  "roots": [
    { "path": "${WS}/my-repo/planning", "source": "planning", "repo": "my-repo" },
    { "path": "${WS}/my-repo",          "source": "code",     "repo": "my-repo", "kind": "code" },
    { "path": "${WS}/claude/decisoes",  "source": "decisao",  "repo": null }
  ]
}
```

Variables in paths: `${HOME}`, `${CLAUDE_HOME}`, `${BRAIN_ROOT}` (the package folder), any key of
`vars` and any environment variable. An undefined one is an error at boot.

| `source` | Point it at | For |
|---|---|---|
| `planning` | per-feature spec folders (spec, tasks) | "what should this feature do" |
| `docs` | documentation, CHANGELOG, READMEs | "how does this work" |
| `code` | a repo root (with `"kind": "code"`) | finding the file by behavior |
| `github` | `${BRAIN_ROOT}/data/github/docs` | cards and PRs, filled by the `gh` sync |
| `git` | `${BRAIN_ROOT}/data/git/docs` | commit history, filled by the `git` sync |
| `diario` | `<workspace>/claude/diario` | session notes (the SessionEnd hook writes here) |
| `decisao` | `<workspace>/claude/decisoes` | decisions recorded by the `lembrar` tool |
| `mapa` | `<workspace>/claude/mapas` | architecture maps (skill `mapear`) |
| `memoria` | `~/.claude/projects/<slug>/memory` | Claude's memory for that project |
| `notas` | loose product notes | everything that is not in a repo |

Other keys: `github.repos` (`owner/repo` list to sync cards and PRs), `git.repos` (local path plus name),
`codeExtensions`, `excludeDirs`, `excludeFiles`, `maxCodeFileBytes`, and the four below.

- `pack`: a [domain pack](pack.md) folder or file.
- `preset`: the policy preset (default `gm-github`); `null` turns presets and pack policy off.
- `dados`: where the `git`/`github` mirrors live (`BRAIN_DATA` overrides it; default
  `<package>/data`). If you change it, change the two `data/...` roots with it.
- `escrita.comentarioNoCard`: the only repos where `lembrar` may post a decision as a GitHub card
  comment, written `owner/repo`. Absent or empty means it never posts.

Minimal config (what the one-paste install writes): one root at your working folder.

```json
{ "produto": "my-folder", "roots": [{ "path": "/abs/path", "source": "docs", "repo": null }] }
```

Missing keys take sensible defaults, so this is a valid file.

## 2. `~/.claude/brain-workspaces.json`: where your workspaces are

Read by the **hooks**, not by the server. A workspace is the folder that contains `claude/` (the notes
vault) and the repos inside it.

```jsonc
{
  "db": "${HOME}/brain-for-work/packages/brain-mcp/data/brain.db",
  "workspaces": [
    { "nome": "work",     "prefixo": "${HOME}/my-workspace", "exceto": ["side-project"] },
    { "nome": "personal", "prefixo": "${HOME}/personal",     "repos": ["side-project"], "pack": "packs/exemplo-comercio" }
  ]
}
```

Hooks act only when the session `cwd` is inside a `prefixo`. `repos` (only these) or `exceto` (all
but these) split the sources whose path does not say which workspace they belong to (cards, PRs and
commits). The folder layout, the Obsidian vault and the note frontmatter are in
[workspace-e-obsidian.md](workspace-e-obsidian.md) (Portuguese).

## 3. The workspace `CLAUDE.md`

The pipeline has no board ids written in its skills: it reads the `## Board` and `## Convenções da
esteira` sections of the workspace `CLAUDE.md`. Copy `templates/CLAUDE.example.md` to the workspace root
and fill it in; the template carries the `gh` commands that discover each id. Without it the pipeline
stops and asks.

## Environment variables

| Variable | Effect |
|---|---|
| `BRAIN_CONFIG` | another `brain.config.json` |
| `BRAIN_DB` | another index database |
| `BRAIN_DATA` | where the `git`/`github` mirrors live |
| `BRAIN_SOMENTE_CONSULTA=1` | a server that only queries: no lease, no scan, no writes |
| `BRAIN_JEV`, `TYPESAFE_API_KEY` | optional external judge, off by default ([security](security.md)) |

## Check it

`brain doctor` checks Node, the config, the index, the MCP registration and duplicated skills.
`node plugins/brain/hooks/config-efetiva.cjs mostrar --mcp <config> --cwd <workspace>` prints every
effective value and the layer it came from.
