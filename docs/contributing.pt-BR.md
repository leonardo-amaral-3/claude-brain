*English: [contributing.md](contributing.md)*

# Contribuindo

Abra uma issue antes de qualquer coisa maior que um erro de digitação, para combinar o formato da mudança
primeiro. O trabalho vai numa branch `feat/<n>-<slug>` saída da `dev` e volta por pull request para a `dev`;
a `main` só recebe PR da `dev` quando uma release sai.

## Estrutura

```
packages/brain-mcp/   servidor MCP (TypeScript) e o comando `brain`; scripts/ guarda smoke, eval e os goldens
plugins/brain/        hooks (contexto, diário, briefing) e skills diario, mapear, defuddle
plugins/gm/           a esteira: skills esteira, triage, card, release; _comum, _papeis, _esteira; lib/
examples/loja-exemplo um workspace fictício (o eval público e o quickstart o leem)
scripts/              testes do repo (`*-teste.mjs`), skills-comum.mjs, sem-dominio.mjs, prova-instalacao.mjs
manifesto.json        o que o instalador legado copia para ~/.claude e de onde cada nome sai
```

A cópia que o Claude Code roda é a **instalação**, não esta pasta: `install.sh`/`sync.sh` movem arquivos
entre o repo e o `~/.claude`. Edite o repo, e `./sync.sh status` mostra a diferença.

## Com o que cada mudança fecha

Nenhum CI roda os testes; a execução local é o portão, e a PR só abre com ela verde. Código `1` é
vermelho, e `2` significa que a medição não aconteceu (também vermelho).

- `packages/brain-mcp/src/`: `npm run build`, `npm run smoke` e `npm run eval -- --base origin/dev` dentro
  do pacote. `npm run eval:exemplo` prova a busca contra o exemplo público.
- `plugins/*/skills/`: `node scripts/skills-comum.mjs --check`. Os três blocos comuns são carimbados de
  `plugins/gm/skills/_comum/convencoes.md`; edite a fonte, rode o script sem `--check`, nunca edite a cópia.
- O resto: rode o `scripts/<área>-teste.mjs` que o cobre (têm o nome do que testam) e
  `node scripts/sem-dominio.mjs --termos <sua-lista>`.
- Mudança no instalador ou no manifesto: `node scripts/sync-teste.mjs` e `node scripts/prova-instalacao.mjs`,
  e a mesma mudança no `.sh` e no `.ps1`.

Nenhum teste chama `claude`, `codex` ou `gh` de verdade, e nenhum toca a rede nem o seu `~/.claude`.

## Release

- A versão mora em `packages/brain-mcp/package.json`. O `package-lock.json`, os dois `plugin.json` e as
  duas entradas de `.claude-plugin/marketplace.json` levam o mesmo número, o servidor MCP o lê em tempo
  de execução, e `node scripts/plugins-teste.mjs` falha quando eles divergem. Suba todos juntos, numa
  branch de card, antes da PR do release.
- Semver: funcionalidade nova sobe o minor, correção sobe o patch. Hotfix na `main` sobe o patch na
  própria PR.
- A tag do release é `v<essa versão>` (ex.: `v0.2.0`), na `main`, depois do merge da PR do release — e
  não a tag de calendário que a skill `release` usa por padrão (este repo a declara no `CLAUDE.md`, item
  **Tag do release**).
- As notas da `v0.2.0` levam uma linha dizendo que quem já tinha o plugin `gm` instalado o reinstala: a
  `main` já anunciava o `gm` 0.2.0 com conteúdo mais antigo, e um cliente que compara números pode não
  atualizar.
- Antes do primeiro release semver, o mantenedor protege as tags `v*` nas configurações do repositório
  (as travas da tag acima são instrução para a skill `release`, não código).
- O `npm publish` roda **depois** do merge na `main`, à mão, pelo mantenedor (a conta do npm tem 2FA),
  dentro de `packages/brain-mcp`, a partir de um checkout em que `git status --porcelain` sai vazio e o
  `HEAD` é a tag (`git rev-parse HEAD` = `git rev-parse v<versão>^{}`). Antes dele:
  `node scripts/plugins-teste.mjs` sai `0`; `rm -rf dist && npm ci && npm run build`, e então
  `npm run smoke` contra a config e o índice do próprio mantenedor (o smoke sobe o servidor e confere
  que o `initialize` anuncia a versão); `npm pack --dry-run` lista o que sai. O `dist/` não é
  versionado, então sem isso um build velho seria publicado, e o npm nunca aceita o mesmo número duas
  vezes. Nada na esteira publica.

## O que nunca entra

O repo é público. Nenhum dado de cliente, de empresa ou de produto: nem em spec, fixture, golden, mensagem
de commit ou exemplo. Use a loja fictícia de `examples/`. Specs e o golden set privado moram fora do repo
(o `planning/README.md` diz onde). `node scripts/sem-dominio.mjs` é a verificação.

## Estilo

Skills e docs são escritas para quem lê: diga o que acontece, sem marketing. O inglês é o padrão de docs e
READMEs, com um `.pt-BR.md` ao lado; as skills e as entranhas da esteira continuam em português.
