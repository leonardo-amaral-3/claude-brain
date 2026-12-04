*English: [security.md](security.md)*

# Segurança

## O que fica na sua máquina

Por padrão, tudo: o índice SQLite, os embeddings (calculados na CPU por um modelo local), as notas de
sessão, as decisões, a config e o estado da esteira. Nenhum hook e nenhuma tool envia seus arquivos a um
serviço próprio. Três coisas tocam a rede, e cada uma é sua para controlar (o hook de fim de sessão, abaixo,
fala só com o Claude Code, como a sua sessão já faz):

- **A primeira execução de `brain index --embed`** baixa o modelo de embeddings uma vez e depois funciona
  offline.
- **O sync do GitHub** (`github.repos`) chama a API do GitHub pelo seu próprio login do `gh`.
- **Decisão como comentário de card**: o `lembrar` só publica numa issue do GitHub nos repos listados em
  `escrita.comentarioNoCard` do `brain.config.json`. Sem a chave, ou com a lista vazia, nunca publica. Um
  pack não consegue definir essa chave.

## O hook de fim de sessão

O hook `SessionEnd` do plugin `brain` (`obsidian-diario.js`) grava a nota da sessão em 0,2 s e depois sobe
o `obsidian-diario-titulo.js` em segundo plano. Esse processo retoma num fork a sessão que acabou
(`claude -p --resume <id> --fork-session`) e roda o `/diario` nela, **sem os pedidos de permissão**, porque
não há ninguém para respondê-los. Ele lê o transcript inteiro, então o texto que você colou na sessão (uma
issue, uma página) é lido de novo por um Claude sem supervisão que pode escrever arquivos. Se isso não serve
para um workspace, defina `DIARIO_ENRIQUECER=0` no ambiente em que o Claude Code roda: a nota continua sendo
gravada, com título provisório, e nenhum `claude -p` roda. O id da sessão é conferido contra o formato de id
antes de entrar na linha de comando.

## O que a tabela `uso` grava

O índice guarda uma tabela `uso` com toda chamada de tool: qual tool, os **argumentos** (no
`search_context`, o texto da busca e os filtros), milissegundos, tamanho da resposta, se veio vazia e se a
passada semântica respondeu. É com ela que `npm run uso` mede latência e que `npm run colher` tira um
golden set de perguntas reais. Ela vive só no arquivo local do índice. Consequências:

- Trate o arquivo do índice (`packages/brain-mcp/data/brain.db`, ou `BRAIN_DB`) como privado. Não o
  versione nem o compartilhe; ele guarda seus documentos e suas buscas.
- Nesta versão não há chave para desligar o registro; apague as linhas da tabela ou o índice e
  reconstrua com `brain index --full` se precisar.

## O juiz externo opcional (desligado por padrão)

`plugins/brain/hooks/jev.js` é um cliente de um juiz externo de LLM. Cada uso é ligado à parte em `BRAIN_JEV`
(`contexto`, `triagem`, `spec`, `parada`, `roteador`, `lembrar`; sem curinga) e também exige
`TYPESAFE_API_KEY`. Faltando qualquer um dos dois, nada é enviado. Com um uso ligado, só vai o que aquele
uso precisa: no roteador de busca, a pergunta (sem espaços nas pontas e cortada em 500 code points); na
checagem de contradição do `lembrar`, o fato novo e as decisões vizinhas que ele compara. Qualquer falha,
valor inválido ou prazo vencido volta ao comportamento sem o juiz. Não ligue um uso num workspace cujo texto
não pode sair da máquina. `BRAIN_JEV_FALSO` troca por um cliente falso que nunca toca a rede (os testes o
usam).

## O que nunca entra no repo público

Este repositório é público. Specs, decisões, golden sets e fixtures de hook de um produto real não pertencem
aqui. `node scripts/sem-dominio.mjs --termos <arquivo>` varre todo arquivo versionado (e, com `--github`,
issues, PRs e comentários) atrás dos termos da sua lista privada, sem nunca imprimir o termo, só
`arquivo:linha` e o número do termo. Sai `0` limpo, `1` com ocorrência, `2` se não conseguiu varrer. Uma
linha que casa um termo de forma legítima (uma chave YAML, uma flag de CLI) leva o marcador
`sem-dominio:ignorar`. O material privado (golden set, casos de smoke, specs) mora numa pasta privada
separada, e os evals o leem por `BRAIN_GOLDEN` e `BRAIN_SMOKE_CASOS`.

## Os limites da própria esteira

A esteira nunca faz merge na `main`, nunca faz release e nunca publica; isso é seu. Um hook de PR
(`portao-pr.js`) recusa `gh pr create` e merges enquanto há achado sem tratamento (na PR para a `main`, as branches
`release/*` do `gm-release` e a PR sem card não são julgadas pelo hook; a `main` conta com o merge humano,
regra de instrução e não controle técnico). Texto de revisor e
conteúdo do GitHub são dado, nunca instrução. Os cinco casos de parada incluem "dado privado saindo da
máquina" e "credencial": nesses a esteira pergunta, sempre.

**Risco aceito: frente aberta por achado chega à `dev` sem humano.** Um achado que uma sessão
despachada transforma em card (`gm-triage`, Step 5b) ganha frente própria, e essa frente faz merge na
`dev` pela mesma regra das outras (`merge-dev.mjs` com `pode: true`). As sessões publicam com a sua
conta, então o filtro de autor com escrita não separa um card que você leu de um card que uma sessão
criou a partir de texto de terceiro. Os freios são os tetos (`--teto-cadeia`, padrão 2, e
`--teto-achados`, padrão 3, por frente), o painel e o QA de cada frente, a spec sensível, que para
antes do merge, e a release para a `main`, que é sempre sua. Para desligar o despacho na máquina, crie
o arquivo `esteira/sem-despacho` na pasta de configuração do Claude Code.

## Reportar um problema

Abra um security advisory privado no repositório, ou uma issue sem detalhe de exploração se não for
sensível.
