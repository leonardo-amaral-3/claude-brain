*Português: [pack.pt-BR.md](pack.pt-BR.md)*

# Domain pack

The Brain core knows nothing about your business. A **pack** is a folder with a `pack.json`, data
only, that teaches the core your domain's vocabulary and policy: search synonyms, examples for the
tool descriptions, and the policy the `gm` pipeline uses (severity, evidence, business windows,
sensitive categories). A pack carries no code and no permission.

A pack for a fictional shop is in `packs/exemplo-comercio/pack.json`.

## Format (`schemaVersion` 1)

Required keys: `schemaVersion` (integer `1`), `id` (`^[a-z0-9][a-z0-9-]{1,40}$`) and `version`
(`^\d+\.\d+\.\d+$`). The others are optional, and **an unknown key is an error**:

| Key | What it is |
|---|---|
| `nome`, `produto` | free text; `produto` goes into the tool descriptions |
| `glossario` | list of `{termo, definicao}` |
| `sinonimos` | `{word: [synonyms]}`, used only in the OR pass of the search |
| `exemplos` | `buscaPalavraChave`, `buscaPergunta`, `repos` (list), `card`, `arquivo` |
| `politica` | see below |

`politica`: `fluxoCritico` (with article: "the sale"), `evidencias` (list), `severidade` (`S1`, `S2`,
`S3`; each level takes `resumo`, `complemento` and, in `S1` only, `criterios`), `janelas`
(`{id, texto}`), `prazosExternos` (list), `categoriasSensiveis` (`{id, rotulo, pergunta}`) and
`ordemCategorias`. Window and category ids match `^[a-z][a-z0-9-]{1,30}$` and are unique. Every
string is non-empty.

## Merge rules

Layers, from least to most specific: product default, preset, pack, workspace.

- `produto` and `exemplos`: the last layer that defines it wins (`exemplos`, field by field).
- `sinonimos`: union by key, normalized (no accents, lowercase).
- `politica.severidade`: level by level and field by field. `janelas`: union by `id`.
- `politica.categoriasSensiveis`: union by `id`, preset first. **A pack cannot redefine the id of a
  preset category** (error: `categoria "<id>" já é do preset`).
- `ordemCategorias`, if present, is an exact permutation of the effective ids (preset plus pack).
- A `escrita`, `permissoes` or any other key outside the table is an error
  (`chave não permitida em pack: <key>`). `escrita` and `dados` come only from `brain.config.json`.
- Pack policy needs a preset; `"preset": null` turns both off.

## CLI

```
node plugins/brain/hooks/config-efetiva.cjs validar-pack <folder-or-file> [--preset <id>]
node plugins/brain/hooks/config-efetiva.cjs politica [--cwd <dir>]
node plugins/brain/hooks/config-efetiva.cjs mostrar [--cwd <dir>] [--mcp <brain.config.json>] [--json]
```

`validar-pack` runs the schema and the merge rules against the preset (default `gm-github`): exit `0`
if valid, `1` with one error per line. `politica` prints the effective policy of the workspace of
`--cwd`.

## Declaring a pack

1. Copy `packs/exemplo-comercio/` to a folder of your own and edit the `pack.json`.
2. Run `node plugins/brain/hooks/config-efetiva.cjs validar-pack <your-folder>` until it exits `0`.
3. Point at the pack in **two** places, read by different processes:
   - `brain.config.json` (the MCP server): `"pack": "packs/exemplo-comercio"`
   - `brain-workspaces.json` (hooks and skills), in the workspace entry:
     `"pack": "packs/exemplo-comercio"`

   The value accepts a folder or a file, with `${VAR}` (`HOME`, `CLAUDE_HOME`, `BRAIN_ROOT`).
4. `node plugins/brain/hooks/config-efetiva.cjs mostrar --mcp <brain.config.json> --cwd <workspace>`
   shows the result.

Note: one MCP process serves **all** the workspaces of its config, so the MCP's pack applies to all of
them; the skills read the pack of the workspace of the working directory. When they differ,
`mostrar --mcp` prints `aviso: pack do MCP (<a>) difere do pack do workspace <name> (<b>)`.

The example files (`brain.config.example.json` and `templates/brain-workspaces.example.json`) carry
no `pack` on purpose: a path that does not exist would break a fresh install that copies them.
