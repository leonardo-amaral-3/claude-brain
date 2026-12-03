# brain-mcp

Servidor MCP local (stdio) que indexa o contexto de um produto e o expõe ao Claude Code — o
"cérebro" de finalidade e evolução. Faz três coisas: **busca** (híbrida, léxica + semântica),
**relaciona** (grafo card ↔ PR ↔ spec ↔ arquivo ↔ commit) e **lembra** (decisões gravadas na
hora, não só no fim da sessão).

Este documento é o mergulho técnico. Para instalar, veja o [README da raiz](https://github.com/leonardo-amaral-3/brain-for-work/blob/main/README.md) (em inglês; [em português](https://github.com/leonardo-amaral-3/brain-for-work/blob/main/README.pt-BR.md)). O pacote npm se chama `brain-for-work` e traz o comando `brain` (`brain mcp`, `brain index`, `brain doctor`, `brain install-mcp`).

## O que indexa

Cada entrada de `roots` no `brain.config.json` tem um `source`, e é por ele que se filtra a busca:

| `source` | Conteúdo típico |
|---|---|
| `planning` | specs de feature: PRD, tech-spec, tasks (`_arquivo/` entra como `status=arquivado`) |
| `docs` | documentação dos repos, CHANGELOGs, READMEs |
| `diario` | notas de sessão no cofre Obsidian, alimentadas pelo hook `SessionEnd` |
| `decisao` | decisões gravadas pela tool `lembrar` |
| `memoria` | notas de memória do Claude (`~/.claude/projects/<slug>/memory`) |
| `mapa` | mapas de arquitetura por repo, gerados pela skill `/mapear` |
| `notas` | notas soltas do produto que não pertencem a um repo |
| `code` | código-fonte dos repos (extensões em `codeExtensions`) |
| `github` | cards/issues e PRs com comentários — coletados via `gh` |
| `git` | histórico de commits: um markdown por repo/mês, um chunk por commit |

Config em `brain.config.json` (roots, extensões, excludes, repos de git/GitHub) — editável sem
recompilar. Caminhos aceitam `${HOME}`, `${CLAUDE_HOME}`, `${BRAIN_ROOT}` e as variáveis que você
declarar no bloco `vars`.

Dois campos moldam o servidor ao seu domínio sem tocar em código:

- **`produto`** — o nome que aparece na descrição das tools, para o modelo saber de que índice se
  trata. Sem ele, a descrição fala em "produto deste workspace".
- **`sinonimos`** — vocabulário do seu domínio, somado ao dicionário embutido em `src/search.ts`.

## Como a busca funciona

**Híbrida.** BM25 acerta quando você já sabe a palavra (`blocklist fragmento`) e erra quando você
descreve o problema (`por que aparece duas vezes?`). Embedding faz o inverso. As duas passadas são
fundidas por **RRF** (Reciprocal Rank Fusion), que combina rankings sem precisar calibrar escalas
incompatíveis — só usa a posição.

- **Léxico**: SQLite FTS5, tokenizer `unicode61 remove_diacritics 2`. Stopwords pt-BR são removidas
  da query (sem isso o AND obriga a preposição a existir no trecho e a busca premia texto longo e
  genérico). Passada AND para precisão; passada OR, com sinônimos do domínio, para cobertura. Os
  sinônimos entram **só na passada OR** — no AND destruiriam a precisão. Acrescente os seus pelo
  bloco `sinonimos` do config.
- **Semântico**: `Xenova/multilingual-e5-small` (384 dims) via transformers.js, rodando local na CPU.
  Vetores ficam em `chunks.embedding` e são varridos em força bruta em memória — nesta escala
  (~10k chunks × 384 dims = 15 MB) custa poucos milissegundos e dispensa extensão nativa. Acima de
  ~100k chunks vale trocar por ANN; o formato de armazenamento não muda.
- **Reordenação** por autoridade (uma decisão registrada pesa mais que uma nota solta; spec pesa
  mais que card; arquivado pesa menos) e por recência. Os pesos são **deliberadamente pequenos**
  (1,06 no topo): o score RRF do 1º lugar é 1/61 e o do 2º é 1/62 — 1,6% de diferença —, então um
  multiplicador aparentemente modesto de 1,3 empurra um documento ~18 posições e a autoridade
  deixa de desempatar para passar a mandar. A primeira versão errava exatamente nisso, e o eval
  pegou: hit@1 subiu de 60% para 90% só ao encolher a escala.
- **Colapso por conteúdo**: a spec de planning e a mesma spec embutida no corpo do card do GitHub
  eram dois resultados idênticos disputando o top-N. Agora fica a canônica, anotada com
  `(mesmo conteúdo em: card #1072)`. E **diversidade antes de profundidade**: um documento só ganha
  um segundo trecho depois que todos os outros já tiveram o primeiro.

Se o modelo de embeddings não carregar, a busca **degrada para léxico puro** em vez de falhar.

## O grafo

O card #1072, o PR #1078, a spec em `planning/1072-…`, os commits e o arquivo que implementa aquilo
são a mesma história — e a ligação já existia explícita nos dados, só nunca tinha sido lida:

| Ligação | De onde sai |
|---|---|
| PR → card | `**Card:** #n` no corpo, `closes/fixes #n`, número no nome do branch |
| feature → card | prefixo numérico da pasta em `planning/` |
| doc → feature | estrutura de pastas |
| commit → PR/card | número carimbado pelo squash-merge, `#n` na mensagem |
| qualquer → arquivo | caminhos citados em crase (`meuArquivo.ts:152-161`) |
| sessão/decisão → card | menções `#n` no diário e no escopo da decisão |

Duas regras de precisão que valem citar: **número é resolvido repo-primeiro** (o `#1078` de um repo
não é o `#1078` de outro; o atalho só-por-número vale apenas quando o número é único no workspace
inteiro), e **arquivo citado por nome ambíguo não é ligado** — uma citação a `index.ts` casaria com
centenas, e ligação ambígua é pior que ligação ausente porque mente com aparência de precisão.

Reconstrução é sempre total (~0,5 s para 4,7k documentos), o que elimina a classe inteira de bug de
grafo incremental dessincronizado.

## Tools MCP

- `search_context(query, source?, repo?, feature?, doc_type?, incluir_arquivadas?, limit?)` — busca híbrida.
- `read_doc(path, heading?)` — lê doc/seção direto do disco.
- `list_features(repo?, apenas_ativas?)` — catálogo de features documentadas.
- `feature_timeline(feature)` — PRD → tech-spec → tasks + menções no diário/memória/GitHub.
- `vizinhanca(alvo, limite?)` — o que está ligado a um card, PR, feature ou arquivo.
- `lembrar(fato, tipo?, escopo?, porque?, alternativas?, refs?, supersede?)` — grava decisão no cofre e no grafo.
- `recent_activity(dias?, incluir_codigo?)` — briefing do que mudou.
- `reindex(full?, github?, forcar?)` — re-varredura manual + reconstrução do grafo; exige a liderança do índice (ver *Escritor único*).

## Memória ativa

Antes, o que era decidido numa sessão só entrava no índice se o usuário lembrasse de rodar `/diario`
no fim — sessão que morresse antes levava junto o *porquê*, que é justamente a parte que ninguém
reconstrói lendo o diff depois. `lembrar` grava na hora: um markdown em `<workspace>/claude/decisoes/`
(visível no Obsidian, indexado como qualquer doc) **e** uma linha na tabela `decisoes`.

Ao gravar, a tool devolve decisões anteriores do mesmo escopo cujo texto é semanticamente próximo
(cosseno ≥ 0,82). A **busca** não afirma que há contradição — julgar isso automaticamente seria chute
com cara de certeza. Ela traz os candidatos com a semelhança medida; quem escreve decide se
substitui (`supersede: <id>`) ou se convivem.

Com a flag do Jev ligada (#42), o `lembrar` vai um passo além: cada vizinha da lista é julgada
("a decisão nova contradiz esta?") e a que sai com probabilidade ≥ 0,70 aparece marcada, na própria
linha, como `[contradição provável, Jev 0.93]`. É anotação, não veredito: a tool nunca recusa a
gravação nem preenche o `supersede` sozinha. O julgamento roda **depois** de a decisão estar gravada,
com prazo (4 s por padrão); qualquer falha do Jev, valor inválido ou prazo vencido devolve a lista de
hoje, sem marca nenhuma. Só o `fato` da decisão nova e o `fato` de cada vizinha julgada (até 5) saem
para a TypeSafe AI. Quais vizinhas, porque o cofre de decisões é um só para todos os workspaces:
- `lembrar` **com** `escopo`: as do mesmo escopo e as **sem escopo**, de qualquer workspace;
- `lembrar` **sem** `escopo`: vizinhas de **qualquer escopo e de qualquer workspace** — a consulta
  não filtra nada além da semelhança;
- a vizinha que a própria chamada substitui (`supersede`) continua na lista, mas não vai ao Jev.

Nada muda em disco: o `.md` do cofre, a tabela `decisoes` e o comentário `gm:decisao` ficam como eram.

`npm run contradicao -- --enviar` mede essa marca sobre um snapshot do índice (quantas substituições
já registradas ela acerta, quantas marcas não correspondem a substituição e a latência que soma ao
`lembrar`). Só envia com a flag do Jev ligada **e** `--enviar`; sem um dos dois, diz o que mandaria e
sai com código `2`. Uma rodada com o padrão manda o `fato` de até 80 decisões novas e de até 400
vizinhas, então ela depende da chave do Jev e da autorização do mantenedor para mandar trechos do cofre.

## Frescor do índice

Watcher (`fs.watch` recursivo, debounce de 1,5 s) nas raízes de documento — pequenas e de alta
rotatividade — e varredura periódica de 5 minutos para o resto. Código não é vigiado de propósito:
`fs.watch` recursivo num repo com `node_modules` é caro e o ganho é nulo, já que código muda em
rajada. **Nenhuma varredura acontece no caminho da consulta** (antes, uma busca podia pagar a
varredura inteira de todos os repos).

## Escritor único do índice

Várias sessões do Claude Code abertas ao mesmo tempo são vários servidores `brain` contra o **mesmo**
`brain.db`. Antes, todos varriam os mesmos arquivos, reconstruíam o mesmo grafo e calculavam os
mesmos vetores simultaneamente: trabalho multiplicado por N e tempestade de lock, com
`database is locked` chegando ao usuário no meio de um `lembrar`.

Agora um **lease** gravado no próprio banco (tabela `lider`, TTL de 60 s, renovado a cada ⅓ dele)
elege um escritor. Só o líder varre, reconstrói o grafo, gera embeddings e sincroniza GitHub/git. Os
seguidores **respondem consulta exatamente como o líder** e seguem gravando `uso` e `lembrar` — o
lease governa o trabalho pesado, não o atendimento.

Não há nada a administrar: se o líder morre, o lease vence e outro assume sozinho no tique seguinte;
se ele se despede direito (a sessão fecha o stdin), solta o lease na hora e a troca é imediata.

**A CLI e a tool `reindex` são a exceção, e de propósito.** As duas são ação humana explícita de
reindexação, então em vez de esperar caladas elas **recusam com aviso**:

```
$ npm run index
O índice está sob o servidor pid 24180 (LEO-DESK), lease até 15:42:07.
Feche as sessões do Claude Code, ou rode de novo com --force para tomar a liderança.
```

Antes de recusar, a CLI tenta a cada segundo por 10 s — isso cobre o caso comum, que é um servidor
justamente de saída. `--force` na CLI (ou `forcar: true` na tool `reindex`) toma a liderança de quem
estiver com ela; o servidor que a perde se rebaixa a seguidor no tique seguinte, sem morrer e sem
parar de atender.

Para desligar o mecanismo a quente, sem deploy: `BRAIN_LEASE_TTL_MS=0` faz todo lease nascer vencido,
todo processo se eleger líder e o comportamento anterior voltar.

## Qualidade da busca

`npm run eval -- --base origin/dev` é **portão**: mudança em `src/` que piora o ranking não vira PR.
Quem declara isso é o `CLAUDE.md` do repo, na `## A esteira`. Nenhum hook barra a PR fisicamente; o
que a barra é a regra escrita lá.

**O que ele mede.** `scripts/golden.json` guarda casos com o documento que deveria vir no topo. A
métrica é **nDCG@5** com relevância binária: um caso positivo vale `1 / log2(rank + 1)` se o alvo vem
no top-5 e `0` fora dele; um caso negativo vale `1` quando a busca volta vazia. O número do portão é
a média. `hit@1`, `hit@5` e MRR continuam impressos, mas não decidem nada. O `hit@5` saturou em 10/10
e deixou de acusar regressão, e é por isso que o portão desconta a posição.

**De onde vêm os casos.** `npm run colher` pareia, na tabela `uso`, cada `search_context` com o
primeiro `read_doc` que veio até 90 s depois: a pergunta que o Claude fez de verdade e o documento
que ele abriu em seguida. Os filtros da chamada vão junto, porque uma busca sem eles é uma busca que
ninguém fez. Alvo que não está mais indexado, ou que não satisfaz os próprios filtros, é descartado
com aviso. Casos `origem: "manual"` sobrevivem intactos a toda recolheita: é onde ficam os de
`source: code`, que a telemetria nunca produz, e os dois negativos, um estrutural e um de assunto
ausente. O script falha sem tocar no arquivo se render menos de 60 casos ou perder a cobertura.

**Como ele compara.** Toda rodada, com ou sem `--base`, mede um **snapshot** do índice
(`VACUUM INTO` num temporário), nunca o índice vivo. Com `--base <ref>`, o eval compila o ref a partir
do git do checkout e sobe dois servidores, um de cada vez, contra esse mesmo snapshot, ambos com
`BRAIN_SOMENTE_CONSULTA=1`. Como base e head leem o mesmo arquivo, deriva do corpus não se confunde com
regressão de ranking. Antes de medir, cada servidor aquece até a busca semântica responder (teto de
60 s). Descartado o ruído da semântica, a busca é determinística, e por isso o portão é **estrito**:
qualquer queda barra, sem faixa de tolerância. A saída traz base, head, delta e os casos que mudaram
de posição.

Duas guardas rodam antes de qualquer trabalho, porque sem elas o portão diria "não caiu" sobre a
coisa errada. A branch de onde o `dist/` veio tem de ser a do checkout, e o `dist/` não pode ser mais
velho que o `src/` (se for, rode `npm run build`). O checkout vem de `--repo`, depois `BRAIN_REPO`,
depois a worktree git onde o eval roda, e por último a linha `worktree=` do
`~/.claude/brain-sync-origem.txt`.

| código | quer dizer | a PR |
|---|---|---|
| `0` | não caiu (sem `--base`: medição válida, só relatório) | abre |
| `1` | **regrediu**: nDCG@5 do head abaixo do base | não abre |
| `2` | **não consegui medir**: semântica não respondeu, negativo apodreceu, base não compilou, checkout não resolvido, branch ou build desencontrados | não abre |

Código `2` não diz que o ranking piorou, diz que a medição não aconteceu. **Não é licença para
seguir.**

**Dois modos a mais, para quando o base não é um ref do git.**

- `node scripts/eval.mjs --base-artefato <pasta> [--head-artefato <pasta>] [--config-base <json>] [--config-head <json>]`
  compara dois **artefatos** (pasta com `package.json` e `dist/index.js`) contra o mesmo snapshot, com
  os mesmos códigos `0/1/2`. Não usa git: cada servidor sobe com a pasta do artefato como `cwd` e com a
  config do seu lado (padrão: `BRAIN_CONFIG`). O head padrão é o `dist/` desta instalação. Exclui
  `--base` e `--repo`, e as guardas de branch e de `dist/` velho só valem no modo `--base`.
  `node scripts/artefato.mjs --ref <ref> --repo <checkout> --node-modules <dir> --saida <dir>` monta o
  artefato de um ref: extrai a pasta do pacote (`packages/brain-mcp` ou `brain-mcp`), copia o
  `node_modules` dado (não roda `npm ci`), compila com o `tsc` dele e grava `ARTEFATO.txt` com ref, sha e
  data. Recusa uma `--saida` que não esteja vazia (código `2`).
- `npm run eval:exemplo [-- <argumentos do eval>]` indexa o workspace fictício `examples/loja-exemplo`
  num banco temporário e mede o `scripts/golden-exemplo.json` (25 casos, 2 negativos). Depois sobe o
  servidor e confere que a pergunta-demo ("por que o cancelamento de um pedido exige revisão?") traz a
  decisão esperada no **rank 1**. Sai `0` só com as duas coisas; demo fora do rank 1 sai `1`; o código do
  eval vale quando não é `0`. O temporário some também em erro. Referência de hoje: **nDCG@5 0.945**
  (`hit@1` 21/23, `hit@5` 22/23, negativos vazios 2/2).

**O papel de cada golden.** O `golden-exemplo.json` é **exemplo**: roda em qualquer máquina, sem dado
de ninguém, e mostra o formato de um caso e o que o portão mede. O `golden.json` do consumidor, apontado
por `BRAIN_GOLDEN`, é o **portão de regressão dele**: casos colhidos do uso real do próprio índice. Um
não substitui o outro. Os dois smokes seguem a mesma divisão: `BRAIN_SMOKE_CASOS=<json>` troca as
consultas fixas do `npm run smoke` (`busca`, `buscaCodigo`, `buscaGithub`, `vizinhanca`,
`buscaNatural`) e o mínimo de features (`minFeatures`); chave ausente no arquivo mantém o literal, e sem
a variável o smoke é o de sempre. O exemplo traz o seu `examples/loja-exemplo/smoke-casos.json`.

Rode de onde o modelo de embeddings está em cache, com `BRAIN_DB` e `BRAIN_CONFIG` apontando para o
seu índice. Sem o cache, o aquecimento tenta baixar ~465 MB, estoura o teto e toda rodada sai com `2`.

> **Na sua máquina o portão ainda não mede nada.** O `golden.json` versionado aponta para documentos
> do workspace do mantenedor. Num índice que não tem esses documentos, o alvo ausente vale `0` no
> base e no head, e o portão sai com `0` sem ter medido nada. Troque os casos pelos seus antes de
> confiar nele. O `colher` ainda exige cobertura presa ao workspace de origem, o que está registrado
> em [#22](https://github.com/leonardo-amaral-3/brain-for-work/issues/22).

A tabela `uso` registra toda chamada de tool: qual, argumentos, ms, tamanho da resposta, se veio
vazia e, no `search_context`, se a semântica respondeu. `npm run uso` mostra p50 e p90 de verdade e a
fração de buscas que saíram só com léxico. É o que transforma "acho que o Claude não usa o cérebro"
em número, e é dela que o `colher` tira o golden set.

### Roteador de source

Quando o Claude chama `search_context` **sem nenhum filtro** (`source`, `repo`, `feature` ou
`doc_type`), o roteador pergunta ao Jev, antes da busca, em qual fonte do índice (`planning`, `github`,
`code`, `git`…) o documento deve estar. Com confiança de pelo menos 0,8, a busca restringe-se a essa
fonte; a resposta traz a linha final
`(roteador: busca restrita a source="…" nesta consulta — para outra fonte, passe source)`.
**Vem desligado.**

- **Ligar**: `roteador` em `BRAIN_JEV`, no ambiente do processo `claude` (ou no `env` do servidor `brain`
  em `~/.claude.json`), mais `TYPESAFE_API_KEY`. Os dois ficam no parágrafo do Jev acima; o contrato do
  cliente está em a spec do card #42 (fora do repo). Tirar `roteador` da lista e reabrir a sessão desliga.
- **O que vai ao Jev**: a query sem os espaços das pontas e cortada em 500 code points (um emoji fora
  do BMP conta como um, e o corte nunca parte um par surrogate), a instrução fixa e a lista de fontes
  com as descrições. Nunca trecho do corpus.
- **Limiar e teto**: 0,8 de probabilidade e 1 s de orçamento. São valores de partida, não calibrados.
- **Cai para a busca como veio** quando: o roteador está desligado; a chamada já traz `source`,
  `repo`, `feature` ou `doc_type` (o Jev não sabe desses filtros, e aí nem é consultado); não há
  cliente, chave ou resposta dentro do teto; a probabilidade fica abaixo do limiar; a escolha é
  `qualquer` ou uma fonte fora da lista; ou a busca restrita não acha nada.
- **A volta por busca vazia é estreita.** A metade semântica devolve sempre os K trechos mais
  próximos, sem corte de score, então a busca restrita só sai vazia quando a fonte escolhida não tem
  embeddings ou a busca semântica está fora do ar. O roteador é um **filtro duro**: uma rota
  confiante e errada (0,8 ou mais na fonte errada) traz K trechos da fonte errada e **esconde o
  documento certo**, sem volta. Esse risco é pendência da calibração com o Jev real (grupo B do
  card), junto do limiar e do teto.
- **`uso`** grava os argumentos como chegaram: o filtro do roteador não entra na tabela nem no golden
  set que o `colher` tira dela.
- **`eval`, `smoke` e `concorrencia`** limpam o Jev do ambiente dos filhos que sobem, para a medição não
  depender de chave nem de rede.
- **Atualizar o `jev.js`** só vale depois de reabrir a sessão: o `require` guarda o módulo.
- **`BRAIN_JEV_FALSO`** numa sessão real, com `roteador` na lista, desvia **toda** busca sem filtro
  pelo roteiro do falso, sem rede. Serve para teste, não para uso diário.
- **Medir o ganho (B1)**: não há comando nesta versão. Fica para o card de calibração do Jev. O aviso
  que vai junto: só 7 dos casos do golden sem `source` têm o alvo neste índice, e o teto do ganho é de
  0,101 para 0,121 de nDCG@5. Um eval com código `0` diria "não piorou nesses casos", e não "o
  roteador ajuda".

`npm run roteador` roda a suíte do roteador com um Jev falso, sem rede.

## Comandos

```sh
npm run build              # tsc -> dist/
npm run index              # varredura incremental + estatísticas
npm run index:full         # reindexação do zero (APAGA os embeddings — precisa rodar embed depois)
npm run embed              # gera embeddings dos chunks que ainda não têm (retomável)
npm run grafo              # reconstrói o grafo de entidades
npm run eval               # golden set: nDCG@5 sobre snapshot (--base <ref> ou --base-artefato <pasta> é o portão)
npm run eval:exemplo       # mede o golden público no workspace fictício examples/loja-exemplo
npm run artefato -- --ref <ref> --repo <checkout> --node-modules <dir> --saida <dir>   # monta o artefato de um ref
npm run colher             # recolhe o golden set da tabela uso, preservando os casos manuais
npm run contradicao -- --enviar   # critério 4 do #46: mede a marca do Jev em substituições conhecidas (manda fatos à TypeSafe AI)
npm run uso                # quantas vezes o Claude chamou cada tool
npm run smoke              # sobe o servidor por stdio e testa as tools
npm run jev                # cliente do Jev e filtro do hook (T1-T16), com o cliente falso e um índice de prova montado pelo teste: sem rede e sem o índice vivo
npm run roteador           # roteador de source (limiar, teto, quedas), só com o Jev falso, sem rede
node scripts/injecao.mjs --desde <dia> --ate <dia> --base origin/dev --portao jev   # portão do filtro do Jev no hook
node dist/cli.js --git     # relê o histórico de git dos repos
node dist/cli.js --github  # força sync de cards/PRs
node dist/cli.js --force   # toma a liderança de um servidor vivo em vez de recusar
```

Variáveis de ambiente: `BRAIN_CONFIG` aponta para outro `brain.config.json` e `BRAIN_DB` para outro
banco (úteis para testar sem mexer no seu índice); `BRAIN_LEASE_TTL_MS` ajusta o TTL do lease.
`BRAIN_CLI_ESPERA_MS` muda os 10 s que a CLI espera antes de recusar (0 = recusa na hora).
`BRAIN_CONTRADICAO_PRAZO_MS` é o prazo do julgamento de contradição no `lembrar` (padrão 4000; só inteiro de 1 a 2147483647 vale, o teto do `setTimeout`).
`BRAIN_SOMENTE_CONSULTA=1` sobe um servidor que só consulta: não disputa o lease, não varre, não gera
embeddings, e a tool `reindex` recusa até com `forcar: true`. Ele ainda aquece o modelo, porque a
busca semântica continua valendo. É o modo que o `eval --base` usa contra o snapshot.

### Jev (opcional, desligado)

O hook `brain-contexto.js` e outros consumidores podem consultar o Jev (TypeSafe AI) por um cliente único,
`plugins/brain/hooks/jev.js`. **Vem desligado**: sem a variável abaixo o hook injeta exatamente como antes, e nada sai
da máquina sem o uso em `BRAIN_JEV` e `TYPESAFE_API_KEY`.

- `BRAIN_JEV`: lista, separada por vírgula, dos usos ligados. Usos: `contexto`, `triagem`, `spec`, `parada`, `roteador`, `lembrar`. Sem curinga.
- `TYPESAFE_API_KEY`: a chave. Nunca em arquivo do repo nem de config.
- `BRAIN_JEV_FALSO`: cliente falso (nunca toca a rede), usado nos testes. Definida, mesmo vazia, o real não roda.
  Para forçar o falso, use sempre um valor **não vazio** (`sim`, `nao`, `indisponivel`, `lento` ou o caminho de um
  roteiro): no Windows, definir vazio apaga a variável (`set BRAIN_JEV_FALSO=` no cmd, `$env:BRAIN_JEV_FALSO=''` no
  PowerShell), e com o uso em `BRAIN_JEV` e a chave definidos o cliente real rodaria.
- `BRAIN_JEV_LIMIAR_CONTEXTO`: limiar de P(sim) do filtro do hook, entre 0 e 1 (padrão 0,5).

O contrato do cliente está em a spec do card #42 (fora do repo), § *Contrato do cliente do Jev (estável)*.

## Registro no Claude Code

```sh
claude mcp add --scope user brain -- node <caminho>/packages/brain-mcp/dist/index.js
```

Depois de mudar o código: `npm run build` (o servidor novo sobe na próxima sessão). Depois de mudar
a config: **reinicie todas as sessões abertas.** Cada servidor lê o `brain.config.json` uma vez, no
boot, e o watcher e a varredura periódica só varrem os roots que ele leu. Um líder que subiu com a
config antiga não enxerga root novo, e a varredura seguinte dele remove do índice tudo o que estiver
fora dos roots que conhece, inclusive o que um `node dist/cli.js --force` acabou de indexar.

## Próximos passos possíveis

- Busca vetorial por ANN (sqlite-vec) quando o índice passar de ~100k chunks.
- Ligar `commit → arquivo` ao *blame* para responder "quem decidiu esta linha".
- Golden set maior, alimentado automaticamente pelas buscas que voltaram vazias em `uso`.
