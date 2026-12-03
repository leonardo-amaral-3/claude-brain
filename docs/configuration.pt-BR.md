*English: [configuration.md](configuration.md)*

# Configuração

Dois arquivos locais, nunca versionados: cada máquina tem os seus.

## 1. `packages/brain-mcp/brain.config.json`: o que indexar

Lido pelo servidor MCP e pelo `brain index`. `BRAIN_CONFIG` aponta para outro arquivo. É uma lista de
`roots`: cada uma é uma pasta mais o `source` que classifica o que há dentro; a busca filtra por ele.

```jsonc
{
  "vars": { "WS": "${HOME}/meu-workspace" },
  "produto": "Meu Produto (o que ele faz em 3 palavras)",
  "sinonimos": { "nfe": ["nota", "fiscal"] },
  "roots": [
    { "path": "${WS}/meu-repo/planning", "source": "planning", "repo": "meu-repo" },
    { "path": "${WS}/meu-repo",          "source": "code",     "repo": "meu-repo", "kind": "code" },
    { "path": "${WS}/claude/decisoes",   "source": "decisao",  "repo": null }
  ]
}
```

Variáveis nos caminhos: `${HOME}`, `${CLAUDE_HOME}`, `${BRAIN_ROOT}` (a pasta do pacote), qualquer chave
de `vars` e qualquer variável de ambiente. Variável indefinida é erro no boot.

| `source` | Aponte para | Serve para |
|---|---|---|
| `planning` | pastas de spec por feature (spec, tasks) | "o que essa feature deveria fazer" |
| `docs` | documentação, CHANGELOG, READMEs | "como isso funciona" |
| `code` | a raiz de um repo (com `"kind": "code"`) | achar o arquivo pelo comportamento |
| `github` | `${BRAIN_ROOT}/data/github/docs` | cards e PRs, preenchido pelo sync do `gh` |
| `git` | `${BRAIN_ROOT}/data/git/docs` | histórico de commits, preenchido pelo sync do `git` |
| `diario` | `<workspace>/claude/diario` | notas de sessão (o hook SessionEnd escreve aqui) |
| `decisao` | `<workspace>/claude/decisoes` | decisões gravadas pela tool `lembrar` |
| `mapa` | `<workspace>/claude/mapas` | mapas de arquitetura (skill `mapear`) |
| `memoria` | `~/.claude/projects/<slug>/memory` | memória do Claude naquele projeto |
| `notas` | notas soltas do produto | tudo que não é de um repo |

Outras chaves: `github.repos` (lista `owner/repo` para sincronizar cards e PRs), `git.repos` (caminho
local mais nome), `codeExtensions`, `excludeDirs`, `excludeFiles`, `maxCodeFileBytes`, e as quatro abaixo.

- `pack`: pasta ou arquivo de um [pack de domínio](pack.pt-BR.md).
- `preset`: o preset de política (padrão `gm-github`); `null` desliga preset e política do pack.
- `dados`: onde moram os espelhos `git`/`github` (`BRAIN_DATA` vence; padrão `<pacote>/data`). Se mudar,
  mude junto as duas roots `data/...`.
- `escrita.comentarioNoCard`: os únicos repos onde o `lembrar` pode publicar uma decisão como comentário
  de card do GitHub, no formato `owner/repo`. Ausente ou vazia, nunca publica.

Config mínima (o que a instalação de colar de uma vez escreve): uma root na sua pasta de trabalho.

```json
{ "produto": "minha-pasta", "roots": [{ "path": "/caminho/absoluto", "source": "docs", "repo": null }] }
```

Chaves que faltam assumem padrões razoáveis, então este é um arquivo válido.

## 2. `~/.claude/brain-workspaces.json`: onde estão seus workspaces

Lido pelos **hooks**, não pelo servidor. Um workspace é a pasta que contém `claude/` (o cofre de notas) e
os repos dentro dela.

```jsonc
{
  "db": "${HOME}/brain-for-work/packages/brain-mcp/data/brain.db",
  "workspaces": [
    { "nome": "trabalho", "prefixo": "${HOME}/meu-workspace", "exceto": ["projeto-pessoal"] },
    { "nome": "pessoal",  "prefixo": "${HOME}/pessoal",       "repos": ["projeto-pessoal"], "pack": "packs/exemplo-comercio" }
  ]
}
```

O hook só age quando o `cwd` da sessão está dentro de um `prefixo`. `repos` (só estes) ou `exceto` (todos
menos estes) separam as fontes cujo caminho não diz a que workspace pertencem (cards, PRs e commits). A
estrutura de pastas, o cofre do Obsidian e o frontmatter das notas estão em
[workspace-e-obsidian.md](workspace-e-obsidian.md).

## 3. O `CLAUDE.md` do workspace

A esteira não tem id de board escrito nas skills: lê as seções `## Board` e `## Convenções da esteira` do
`CLAUDE.md` do workspace. Copie `templates/CLAUDE.example.md` para a raiz do workspace e preencha; o
template traz os comandos `gh` que descobrem cada id. Sem isso a esteira para e pergunta.

## Variáveis de ambiente

| Variável | Efeito |
|---|---|
| `BRAIN_CONFIG` | outro `brain.config.json` |
| `BRAIN_DB` | outro banco do índice |
| `BRAIN_DATA` | onde moram os espelhos `git`/`github` |
| `BRAIN_SOMENTE_CONSULTA=1` | servidor que só consulta: sem lease, sem varredura, sem escrita |
| `BRAIN_JEV`, `TYPESAFE_API_KEY` | juiz externo opcional, desligado por padrão ([segurança](security.pt-BR.md)) |

## Conferir

`brain doctor` confere Node, config, índice, registro do MCP e skills duplicadas.
`node plugins/brain/hooks/config-efetiva.cjs mostrar --mcp <config> --cwd <workspace>` imprime cada valor
efetivo e a camada de onde veio.
