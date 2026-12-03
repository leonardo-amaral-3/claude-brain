# Brain for Work

*English: [README.md](README.md)*

O Brain for Work dá ao Claude Code a memória do seu produto inteiro e uma esteira de entrega que ele
conduz por você. São duas partes:

- **O cérebro**: um servidor MCP local (`brain`) que indexa specs, docs, código, cards e PRs do
  GitHub, histórico de commits e decisões registradas num único índice híbrido (BM25 por palavra-chave
  mais embeddings locais). O Claude pergunta "por que esse código existe?" e recebe a spec, o card, a
  PR e a decisão numa busca, em vez de dez `grep`s. Hooks situam cada sessão, trazem o contexto que
  cada prompt pede e escrevem a nota da sessão.
- **A esteira** (`gm`): você passa um pedido em linguagem natural e o Claude conduz do card até a pull
  request na `dev`, uma estação por sessão: especificar, planejar, implementar, QA, entregar. Um painel
  de papéis revisores julga a spec e a PR, os achados são tratados antes de seguir, e a esteira só para
  para você em cinco casos nomeados (release, escolha de produto, teste ou QA que não roda, orçamento,
  ação irreversível).

Tudo roda na sua máquina. O índice é um arquivo SQLite, os embeddings são calculados na CPU por um
modelo que funciona offline, e nada sai da máquina a menos que você ligue o juiz externo opcional
(veja [Segurança](#segurança)).

## Install in one step: paste this into Claude Code

Abra o Claude Code na pasta que o cérebro deve indexar e cole o bloco abaixo. Ele funciona hoje, a
partir de um `git clone` simples deste repo público. O bloco é igual ao do [README.md](README.md)
(é uma instrução ao Claude, em inglês, de propósito: os comandos são os mesmos nos dois idiomas).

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

Prefere gerenciador de pacotes? O comando `brain` está no npm:

```bash
npm i -g brain-for-work
mkdir -p ~/.brain-for-work
# config mínima: uma raiz, a pasta que você quer indexar (acrescente outras depois)
echo '{"produto":"meu-produto","roots":[{"path":"'"$PWD"'","source":"docs","repo":null}]}' > ~/.brain-for-work/brain.config.json
export BRAIN_CONFIG=~/.brain-for-work/brain.config.json BRAIN_DB=~/.brain-for-work/brain.db BRAIN_DATA=~/.brain-for-work/data
brain index --full --embed --grafo
claude mcp add --scope user brain -e BRAIN_CONFIG="$BRAIN_CONFIG" -e BRAIN_DB="$BRAIN_DB" -e BRAIN_DATA="$BRAIN_DATA" -- brain mcp
brain doctor
```

Config e índice ficam em `~/.brain-for-work`, fora da pasta do npm, então uma atualização não os
apaga. Deixe os três `export` no perfil do shell para o `brain index` achá-los da próxima vez.

E a esteira e os hooks vêm como plugins do Claude Code, do marketplace deste repo:

```text
/plugin marketplace add leonardo-amaral-3/brain-for-work
/plugin install brain@brain-for-work
/plugin install gm@brain-for-work
```

Quer ver funcionando antes de apontar para os seus arquivos? Siga o
[quickstart](docs/quickstart.pt-BR.md): ele indexa uma loja fictícia, `examples/loja-exemplo`, e
pergunta "por que o cancelamento de um pedido exige revisão?"; a decisão volta em primeiro lugar.

## Uso

**Pergunte ao cérebro.** Em qualquer sessão, com suas palavras:

> Por que o cancelamento de um pedido exige revisão? Olhe as specs e as decisões antes de responder.

O Claude chama `search_context`, lê o melhor resultado com `read_doc` e responde com a decisão, o
motivo e onde ela mora. `vizinhanca` mostra o que um card, uma PR ou um arquivo puxa junto antes de
você mexer.

**Peça uma feature.** Passe o pedido ao Claude, por exemplo uma mensagem de cliente colada:

> Clientes querem frete grátis acima de um valor de carrinho, configurável por região.

A skill `esteira` divide em frentes, abre um card para cada, escreve e revisa a spec, planeja as
tasks, implementa numa worktree, roda o QA, abre a PR contra a `dev` e relata. Você acompanha; ela só
pergunta nos cinco casos de parada. Veja [docs/gm-pipeline.md](docs/gm-pipeline.md) (em inglês) e
[docs/esteira-gm.md](docs/esteira-gm.md) (em português, o detalhe).

**Registre uma decisão.** Quando algo é decidido no meio da sessão, diga: "Registre que escolhemos
reservar estoque por 30 minutos, e por quê." O Claude chama `lembrar`, que grava o fato, o motivo e o
que foi descartado na sua pasta de decisões e liga no grafo. No mês que vem a busca acha.

## Configuração

Dois arquivos locais, nunca versionados: `packages/brain-mcp/brain.config.json` (o que indexar; lido
pelo servidor) e `~/.claude/brain-workspaces.json` (onde estão seus workspaces; lido por hooks e
skills). Detalhes em [docs/configuration.pt-BR.md](docs/configuration.pt-BR.md).

- **Pack**: uma pasta com um `pack.json`, só de dados, que ensina o seu domínio ao cérebro: sinônimos
  de busca, glossário e a política que a esteira usa (severidade, evidências, categorias sensíveis).
  Aponte os dois arquivos de config para ela. Veja [docs/pack.pt-BR.md](docs/pack.pt-BR.md); há um
  exemplo em `packs/exemplo-comercio/`.
- **Política**: a esteira lê severidades, janelas de negócio e categorias de mudança sensível da
  config efetiva (preset padrão, depois o seu pack, depois o workspace), nunca das próprias skills.
- **Juiz externo opcional**: um cliente de juiz externo de LLM (`plugins/brain/hooks/jev.js`) pode filtrar o contexto
  dos hooks, rotear buscas, triar e marcar decisões contraditórias. Vem **desligado**; cada uso é ligado
  em `BRAIN_JEV` e exige chave de API. Veja [docs/security.pt-BR.md](docs/security.pt-BR.md).

## Segurança

Por padrão nada sai da sua máquina: índice, embeddings, notas de sessão e decisões são arquivos
locais, e nenhum hook ou tool chama serviço de rede. O sync do GitHub usa o seu próprio login do `gh`.
Gravar uma decisão como comentário num card do GitHub só acontece para os repos que você lista em
`escrita.comentarioNoCard`. A tabela `uso` do índice registra as chamadas de tool, **inclusive os
argumentos das buscas**. O que é gravado, o que é enviado com o juiz opcional ligado e como manter
dado privado fora de um repo público estão em [docs/security.pt-BR.md](docs/security.pt-BR.md).

## Estrutura

```
packages/brain-mcp/   o servidor MCP e o comando `brain` (pacote npm brain-for-work)
plugins/brain/        plugin do Claude Code: hooks de contexto, diário e briefing; skills diario, mapear, defuddle
plugins/gm/           plugin do Claude Code: a esteira (esteira, triage, card, release) e suas bibliotecas
.claude-plugin/       o marketplace que lista os dois plugins
examples/             loja-exemplo, um workspace fictício usado pelo quickstart e pelos evals
packs/                pack de domínio de exemplo
docs/  templates/  scripts/
install.sh  install.ps1  sync.sh  sync.ps1   o instalador legado (copia para ~/.claude)
```

Escolha **um** jeito de obter as skills e os hooks: o instalador (`~/.claude/skills`, com os nomes
`esteira`, `gm-triage`, `gm-card`, `gm-release`) ou os plugins. Os dois juntos duplicam tudo; o
`brain doctor` avisa quando vê isso.

## Contribuição

Abra uma issue antes de qualquer coisa além de um erro de digitação. Mudança no servidor MCP fecha com
o índice provado (`npm run smoke`, `npm run eval`), mudança em skills com `node
scripts/skills-comum.mjs --check`, e nada pode carregar dado de cliente ou de empresa: o repo é
público, e `node scripts/sem-dominio.mjs` varre isso. Leia
[docs/contributing.pt-BR.md](docs/contributing.pt-BR.md).

## Licença

MIT, veja [LICENSE](LICENSE).
