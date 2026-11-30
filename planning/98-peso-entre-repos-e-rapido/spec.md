# Motor do peso: card entre repos, spec do pai nas fases e rodada em minutos — Spec

## References
- Card: [#98](https://github.com/leonardo-amaral-3/claude-brain/issues/98) — repo `leonardo-amaral-3/claude-brain`
- PRD: não há.
- Continuação de [#96](https://github.com/leonardo-amaral-3/claude-brain/issues/96) (motor em `peso/`, na `dev`
  desde a PR #97); a spec de lá, `planning/96-peso-por-card/spec.md`, continua valendo em tudo o que esta
  não muda.
- Decisões do cofre que amarram o card: #3678, #3682 (forma do motor), #3684, #3691 (merge da #97 e os três
  achados que viraram este card) e #3692 (as decisões desta spec).

## Execution
- Repo: `leonardo-amaral-3/claude-brain` (working dir `claude-brain/` no workspace `pessoal`)
- Base branch: `dev`
- Feature branch: `feat/98-peso-entre-repos-e-rapido`

## Escopo e limite público

O repo é público, como no #96: nada de nome de org, repo, pessoa ou termo de domínio real em código, teste,
fixture, doc, planning ou corpo de PR. Toda fixture é inventada (`org-z`, `loja`, `satelite-a`,
`pessoa-alfa`). O arquivo de regras real, o Action e a primeira gravação no Project real ficam no repo
privado, fora deste card. **Fora do escopo:** mudar a régua, a escala, a divisão do crédito ou o desconto
de bug.

## Requisitos & critérios de aceite

**R1 — Card entre repos.** O arquivo de regras ganha a chave opcional `repoDosCards`: um objeto que diz,
por repo de PR, em que repo ficam os cards dela (ex.: `{"satelite-a": "loja"}`).
- Dado `repoDosCards: {"satelite-a": "loja"}`, quando uma PR de `org-z/satelite-a` traz `Card: #7` (ou
  `**Card:** #7`), ou não cita card e tem branch `<tipo>/7-…`, então ela é ligada ao card `org-z/loja#7`.
- Dado um repo sem entrada em `repoDosCards` (ou a chave ausente), então a ligação é a de hoje: o repo da
  PR.
- Dado um card citado com repo explícito (`Card: satelite-a#7`, `Card: org-z/satelite-a#7`, ou o link
  `https://github.com/org-z/satelite-a/issues/7`), então ele **nunca** é reescrito.
- O dono do card traduzido é sempre o dono da PR.
- Provado com gh falso.

**R2 — Fase de épico lê a spec do pai.** Dado um card do Project **sem** comentário `<!-- gm:spec -->` e
com um comentário `<!-- gm:spec-ref -->` que aponta para outro card (link de issue ou `#n`), quando o
motor calcula o previsto, então ele lê o comentário `gm:spec` daquele card pela mesma regra de primeira
versão do #96 (R4 de lá), e o previsto do card da fase é a régua sobre os arquivos dessa versão. O card com
`gm:spec` próprio continua usando o seu. Provado com gh falso.

**R3 — Rodada em minutos.** A leitura de uma janela de ~800 PRs termina em até 5 minutos.
- As chamadas `gh` rodam assíncronas com no máximo `--paralelo` simultâneas (padrão 6).
- Comentários, edições e referências por card vão agrupados, vários cards por query, com aliases.
- Nenhum `compare` nem `blame` roda para PR mergeada antes de `--desde`.
- Erro do `gh` com `timeout`, `timed out` ou `Something went wrong` (e o processo `gh` morto pelo timeout
  local) é repetido como os outros erros transitórios.
- As escritas (mutations) rodam em série, com pausa entre uma e outra.
- Provado com o gh falso: latência simulada nas proporções medidas, contagem de chamadas e de chamadas
  simultâneas. Nenhuma medição usa a rede.

**R4 — Erro parcial de GraphQL.** Quando o `gh` sai 1 trazendo `data` e `errors`:
- O motor segue **só** se todo erro cair num item que ele sabe isolar: um item do Project, ou um card numa
  leitura por card. Ele conta esses itens em `itensIlegiveis`.
- Um card cuja leitura veio parcial (comentários, edições, referências, ou o `gm:spec` do card que o
  `gm:spec-ref` aponta) não recebe **nenhuma** escrita. Exceção: o card apontado pelo `gm:spec-ref` que
  responde `NOT_FOUND` não existe como issue (número de PR, issue apagada) e conta como card sem `gm:spec`
  (`semSpec`); a fase segue gravável. Ele entra no relatório como card fora do Project
  (Peso = entregue das PRs do intervalo).
- Qualquer outro erro parcial (busca, arquivos, dono, Project, mutation, erro sem `path`) sai com código 2,
  como hoje.

**R5 — Nada do #96 regride.** `node scripts/peso-teste.mjs` passa inteiro, com os cenários antigos
ajustados só para a API assíncrona. A idempotência (R9 do #96) e os logs sem nomes (R8 do #96) valem para
as contagens novas.

## Premissas medidas

Rodadas em 2026-11-30 com o `gh` logado desta máquina, contra o GitHub real e contra este repo na `dev`
(`c2c4878`).

- **P1. Erro parcial.** `gh api graphql` com um erro parcial sai com código **1**. O stdout traz o JSON
  completo `{"data":{…},"errors":[…]}`. Cada erro traz `type` (`NOT_FOUND`) e um `path` que começa pelo
  alias (`["a1"]`, `["a2","issue"]`). O alias ilegível vem `null` (ou com o filho `null`) e os outros vêm
  inteiros. O stderr repete as mensagens (que citam o nome do repo).
  - Prova: query com três aliases (`a0` legível, `a1` repo inexistente, `a2` issue inexistente).
  - Resultado: `exit=1`, `a0` com os dados, dois erros com `path` `["a1"]` e `["a2","issue"]`.
- **P2. O motor de hoje para inteiro no erro parcial.** `executar` só aceita `status === 0`; qualquer saída 1
  vira `ErroDeUso`.
  - Prova: leitura de `peso/github.mjs:31-45` (`executar`) e `:56-64` (`graphql`, que só trata
    `errors && !data` em saída 0).
- **P3. Formato do `gm:spec-ref`.** Os quatro comentários reais deste repo (#79–#82) abrem com
  `<!-- gm:spec-ref -->` e, na segunda linha, `**Spec:** https://github.com/<dono>/<repo>/issues/78#issuecomment-<id>`,
  seguido de `#78` em texto. Nenhum deles foi editado (`created_at` = `updated_at`).
  - Prova: `gh api repos/…/issues/{79,80,81,82}/comments`.
- **P4. O motor de hoje cai em `semSpec` na fase.** `preverCard` só procura `MARCA_SPEC` nos comentários
  do próprio card.
  - Prova: leitura de `peso/peso.mjs:144-169` (`preverCard`).
- **P5. O card do PR satélite vai para o repo errado.** `cardDaPr` usa `repoDaPr` para `#n` sem repo e para
  o número da branch.
  - Prova: leitura de `peso/regua.mjs:304-322` (linhas 317 e 320).
- **P6. Leituras em série, uma por card.** `apurar` faz, por card, `referencias` + `comentarios` + `edicoes`
  em série, e o `executar` é `spawnSync`.
  - Prova: leitura de `peso/peso.mjs:252-290` (laço por card, `gh.referencias` na 264, `preverCard` dentro) e `peso/github.mjs:33`.
- **P7. Compare e blame em PR anterior a `--desde`.** `descontarBug` percorre `card.partes`, que inclui as PRs
  anteriores a `desde` vindas da timeline.
  - Prova: leitura de `peso/peso.mjs:206-222` (`descontarBug`) e `:261-271` (PRs anteriores entram em `card.prs`). `lancamentosDe` (`:358-361`) já descarta essas
    partes no relatório, então o desconto delas nunca aparece.
- **P8. Latência real por tipo de chamada.** Medida num repo público grande de terceiros, escolhido só para
  medir:
  | Chamada | Latência |
  |---|---|
  | busca de PRs mergeadas, `first: 50`, com `files(first: 100)` | 2,5 s · 3,7 s · 4,2 s |
  | lote de 25 aliases de `comments(first: 100)` | 1,6 s · 1,7 s (266 comentários) |
  | lote de 10 aliases de `timelineItems(CROSS_REFERENCED_EVENT, first: 50)` com PR e `files(first: 100)` | 3,1 s · 3,7 s |
  | comentários de uma issue | 0,53 s |
  | `repositoryOwner` | 0,45 s |
  | `compare` | 0,77 s |
  | `blame` | 1,1 s · 1,2 s |
  - Prova: `gh api graphql` / `gh api repos/…/compare/…`, cronometrados com `date +%s%N`.
- **P9. Mesmas latências em série batem com a rodada de 11,5 min.** A conta do serial de hoje, com ~400
  cards, é ~16 páginas de busca × 3,5 s + 400 × (referências ~1 s + comentários 0,5 s) ≈ 11 min. Isso
  bate com os 11,5 min da rodada de leitura (decisão #3691). Com lotes e paralelo 6, a mesma leitura dá
  ≈ 16 lotes de comentários × 1,7 s + 40 lotes de referências × 3,5 s, divididos por 6, ≈ 30 s, mais a
  busca e o desconto de bug.
  - Prova: cálculo sobre P8. Não é medição de ponta a ponta: essa é a verificação pós-deploy.
- **P10. `issue(number:)` sobre um número de PR devolve `NOT_FOUND`** com `issue: null` no alias.
  - Prova: os 25 aliases da primeira tentativa de P8 apontavam para números de PR: todos `issue: null`, saída
    1.
- **P11. Os testes chamam o motor nos dois jeitos.** `scripts/peso-teste.mjs` chama funções de
  `github.mjs` direto (`gh.dono`, `gh.buscarPrs`… nas linhas 229–372) e roda a CLI por `spawnSync`. O gh
  falso conta falhas forçadas lendo e regravando `falhas-contagem.json`, o que dá corrida sob chamadas
  simultâneas.
  - Prova: leitura de `scripts/peso-teste.mjs:229-372` e `scripts/peso-gh-falso.mjs:67-77` (linhas 68-74).
- **Sem medir (e o desenho não depende disso):**
  - O formato exato do erro parcial em `PesoItens` quando o token não lê o conteúdo de um item. O desenho
    só isola o erro cujo `path` começa por `["node","items","nodes",<i>]`; qualquer outro formato sai com
    código 2, então um formato diferente só deixa de seguir, nunca grava errado.
  - A latência do lote de edições. O teste usa a do lote de comentários.

## Technical Overview

Três mudanças no motor do #96, mais o teste:

1. **Card entre repos (R1).** `carregarRegras` aceita `repoDosCards` e `cardDaPr` recebe o mapa: ele só
   troca o repo quando o corpo cita `#n` sem repo ou quando cai no número da branch.
2. **Spec do pai (R2).** Uma função pura nova, `refDaSpec`, tira do comentário `gm:spec-ref` o card
   referenciado (um salto só). `peso.mjs` lê os comentários desse card numa segunda rodada de lotes e aplica
   o mesmo `primeiraVersao` + `arquivosDaSpec` do #96.
3. **Desempenho e erro parcial (R3, R4).**
   - `github.mjs` passa a ser assíncrono, com um semáforo de `--paralelo` vagas.
   - Leituras por card passam a ser em lote, uma query com aliases e uma variável por alias.
   - O transitório ganha `timeout` e `Something went wrong`.
   - Saída 1 com `data` + `errors` vira um resultado parcial, que só as leituras isoláveis aceitam.
   - As mutations passam por uma fila em série com pausa.
   - `apurar` busca itens e PRs em paralelo, lê os lotes em paralelo e roda o desconto de bug em paralelo,
     pulando as PRs anteriores a `--desde`.

O gh falso ganha as operações em lote, latência simulada por operação, o registro de início e fim de cada
chamada e a contagem de falhas atômica. Um cenário de desempenho gera um mundo de 800 PRs.

## Implementation Details

### Arquivo de regras (`peso/regua.mjs`)

- `CHAVES_DO_TOPO` ganha `"repoDosCards"`. `versao` continua `1`: a chave é opcional e um arquivo sem ela é
  idêntico ao de hoje.
- **Validação da chave.** `repoDosCards`, quando presente, tem de ser objeto (não lista, não `null`), e
  cada chave e cada valor têm de ser texto casando `^[\w.-]+$`.
  - Duas chaves que só diferem em maiúsculas/minúsculas também são falha.
- Falha → `ErroDeUso("regras: repoDosCards: deve ser objeto de nome de repo para nome de repo")`.
  - A mensagem **não** cita a chave nem o valor: os dois são nomes de repo (R8 do #96).
- **Forma carregada.** `carregarRegras` devolve `repoDosCards: Map<string, string>`, com a chave em
  minúsculas (repo da PR) e o valor como veio. Chave ausente → `Map` vazio.

### `cardDaPr(pr, dono, repoDosCards = new Map())` (`peso/regua.mjs`)

Assinatura nova com o terceiro parâmetro opcional. As chamadas antigas, sem ele, mantêm o comportamento de
hoje.

- `const repoDoCard = repoDosCards.get(repoDaPr.toLowerCase()) ?? repoDaPr`.
- O retorno ganha `traduzido`: `true` só quando a ligação usou `repoDoCard` **e**
  `repoDoCard.toLowerCase() !== repoDaPr.toLowerCase()` (mapa identidade `{"x":"x"}` → `false`); em todo o
  resto, `false`.
- **Corpo com URL** (`m[3]`): sem mudança.
- **Corpo com `dono/repo#n` ou `repo#n`** (`m[5]` presente): sem mudança. O repo explícito vence.
- **Corpo com `#n` sem repo** (`m[5]` ausente): `ligar(m[4] ?? donoDaPr, repoDoCard, m[6])`.
  - Pela regex atual, `m[4]` sem `m[5]` não ocorre; o código continua usando `donoDaPr`.
- **Branch `<tipo>/<n>`:** `ligar(donoDaPr, repoDoCard, b[1])`.
- **Avulsa:** sem mudança (chave `dono/repoDaPr!pr<n>`, com o repo da PR).
- `peso.mjs` passa `regras.repoDosCards` nas três chamadas: agrupar por card, filtrar as referências e a
  origem do blame.

### `refDaSpec(corpo, card)` (`peso/regua.mjs`, nova, pura)

Recebe o corpo de um comentário `gm:spec-ref` e o card dono do comentário (`{ owner, repo, numero }`).
Devolve `{ owner, repo, numero, chave }` ou `null`.

1. **Link primeiro.** Procura a primeira ocorrência de
   `https://github\.com/([\w.-]+)/([\w.-]+)/issues/(\d+)` (o sufixo `#issuecomment-…` é ignorado). Achou →
   esse card.
2. **Senão, referência curta.** Procura a primeira ocorrência de `(?:([\w.-]+)\/)?([\w.-]+)?#(\d+)\b`, com
   dono e repo, quando ausentes, vindo de `card`. **Sem** `repoDosCards` aqui: o comentário mora na issue,
   e `#n` nele quer dizer o repo da issue.
3. **Nada achado**, ou o card achado é o próprio `card` (mesma `chave`) → `null`.
- `chave` = `` `${owner}/${repo}#${numero}`.toLowerCase() ``, como em `cardDaPr`.

### `github.mjs` assíncrono

Toda função exportada que fala com o `gh` passa a devolver `Promise`: `graphql`, `rest`, `dono`, `projeto`,
`itens`, `criarCampo`, `gravar`, `buscarPrs`, `comentarios`, `edicoes`, `referencias`, `compare`, `blame`,
mais as novas abaixo. Os nomes e o formato do que devolvem não mudam.

**Semáforo.**
- `let paralelo = 6`; `export function definirParalelo(n)`.
- Uma fila de espera simples (contador de vagas + lista de `resolve`).
- A vaga só fica presa **enquanto o processo `gh` roda**. A espera da repetição acontece fora dela: solta,
  espera, pede de novo.
- `export function chamadasFeitas()` devolve quantos processos `gh` foram iniciados (para `chamadasGh`).

**`executar(args, nome, { parcial })`.**
- Roda com `execFile("gh", args, { encoding: "utf8", timeout, maxBuffer: 64 * 1024 * 1024 })`,
  embrulhado em `Promise` (sem rejeitar: devolve `{ status, stdout, stderr, error }`). `timeout` =
  `PESO_GH_TIMEOUT_MS` quando definida e não vazia (o teste usa), senão 120000.
- Cada processo vivo fica num `Set` do módulo até sair; `export function drenar()` devolve
  `Promise.allSettled` desses processos (ver `main`).
- `ENOENT` → `ErroDeUso("peso: gh não encontrado no PATH")`, como hoje.
- Status 0 → stdout.
- **Repetição.** `TRANSITORIO = /rate limit|secondary rate|HTTP 50[234]|timeout|timed out|something went wrong/i`.
  São transitórios: stderr casando com ele, **ou** o processo morto pelo timeout local
  (`error.killed === true` com `error.code !== "ERR_CHILD_PROCESS_STDIO_MAXBUFFER"`). Estouro de
  `maxBuffer` **não** é transitório: código 2 na hora.
  - **Mutations (`criarCampo`, `gravar`) só repetem em `rate limit` e `secondary rate`.** Timeout, `Something
    went wrong` e HTTP 50x numa mutation são ambíguos (a escrita pode ter acontecido; `createProjectV2Field`
    repetido criaria campo duplicado) → código 2 na hora. `executar` recebe `{ mutacao: true }` para isso. Mesmas 3 repetições e esperas de hoje
  (5/15/45 s, ou `PESO_ESPERA_MS`). A espera é `await new Promise((r) => setTimeout(r, ms))`; `Atomics.wait`
  sai.
- **Parcial.** Se `parcial` é verdadeiro, o status é 1 e o stdout parseia como objeto com `data` não nulo
  e `errors` lista não vazia → devolve esse stdout (quem chama interpreta).
  - A checagem de transitório vem **antes**: um parcial cujo stderr casa com `TRANSITORIO` é repetido.
- **Resto.** `ErroDeUso` com a mesma mensagem de hoje (`peso: gh falhou (código <c>) em <nome>`, o stderr
  só com `--detalhe`; status `null` de processo morto imprime `código null`, como hoje com `spawnSync`).

**`graphql(nome, query, variaveis, { parcial = false } = {})`.**
- Sem `parcial`: devolve `data`; **qualquer** `errors` não vazio → código 2, seja qual for o status de
  saída. Muda o de hoje, que aceitava em silêncio `data` + `errors` com saída 0.
- Com `parcial`: devolve `{ data, errors }`, com `errors` sempre lista (vazia quando não houve).

**`rest`:** igual, assíncrono.

**Mutations em série com pausa.**
- `criarCampo` e `gravar` passam por `escrever(fn)`: uma corrente de promessas do módulo
  (`const p = filaDeEscrita.then(fn); filaDeEscrita = p.catch(() => {}); return p;`), então nunca há duas
  mutations ao mesmo tempo e uma falha não envenena a fila.
- Antes de cada tentativa (a primeira e cada repetição), espera até `ultimaEscrita + pausa`, com `pausa` =
  `PESO_PAUSA_ESCRITA_MS` quando definida e não vazia, senão **1000 ms**. `ultimaEscrita = Date.now()` é
  gravado **depois que o processo da tentativa sai** (com sucesso ou não).
- A primeira mutation da rodada não espera.

**Busca (`buscarPrs`).**
- As janelas de 7 dias são lançadas juntas (`Promise.all`). Dentro de uma janela, as páginas seguem em série
  (o cursor depende da anterior). As duas metades de uma janela partida também são lançadas juntas.
- Cada janela devolve a sua lista de nós, e a saída concatena as listas **na ordem das janelas**
  (`desde` → `ate`; a metade de baixo antes da de cima). A ordem final é a mesma de hoje.
- A paginação de arquivos (`PesoArquivos`) de PRs diferentes roda em paralelo; a de uma PR, em série.
- A deduplicação e o filtro por `mergedAt` não mudam.

**Leituras por card em lote (novas).** Cada lote é uma query com uma variável por alias, assim o gh falso
continua lendo `-f`/`-F`. `cards` é `[{ chave, owner, repo, numero }]`, sem repetição. Os lotes de uma
chamada rodam em paralelo pelo semáforo.

- **`comentariosLote(cards)`** → `Map<chave, { comentarios: [...] } | { ilegivel: true }>`.
  - Lotes de **25**. Operação `PesoComentariosLote`, variáveis `$o<i>: String!, $r<i>: String!, $n<i>: Int!`.
  - Cada alias é `c<i>: repository(owner: $o<i>, name: $r<i>) { issue(number: $n<i>) { comments(first: 100) { pageInfo… nodes { id body createdAt lastEditedAt } } } }`.
  - Alias com `hasNextPage` → continua com a `PesoComentarios` de hoje (por issue, com `cursor`), em série
    para aquele card. A continuação usa `comments(first: 100, after: <cursor do lote>)`.
- **`referenciasLote(cards)`** → `Map<chave, { prs: [...] } | { ilegivel: true }>`.
  - Lotes de **10**. Operação `PesoReferenciasLote`, mesmas variáveis.
  - Cada alias é `r<i>: repository(…) { issue(…) { timelineItems(itemTypes: [CROSS_REFERENCED_EVENT], first: 50) { pageInfo… nodes { … ${CAMPOS_PR} ${ARQUIVOS_PRIMEIRA} … } } } }`.
  - O tratamento de cada nó é o de `referencias` hoje (só PR mergeada, `pr(no)` completa os arquivos,
    deduplicação).
  - Alias com `hasNextPage` → continua com a `PesoReferencias` de hoje (`first: 100`, sem mudança), a partir
    do cursor do lote. O cursor é posicional, então trocar 50 por 100 entre páginas não pula nem repete nó.
- **`edicoesLote(ids)`** → `Map<id, nós | null | { ilegivel: true }>`.
  - Lotes de **10**. Operação `PesoEdicoesLote`, variáveis `$id<i>: ID!`.
  - Cada alias é `e<i>: node(id: $id<i>) { ... on IssueComment { userContentEdits(last: 100) { nodes { editedAt deletedAt diff } } } }`.
  - `null` quando o GitHub não devolve histórico (mesma regra de `edicoes` hoje).
- **Atribuição dos erros** (`data` + `errors`): todo erro cujo `path[0]` é um alias do lote marca aquele
  item como `{ ilegivel: true }`; quem chama recebe também o `type` do erro (`{ ilegivel: true, tipo }`,
  `tipo` = `NOT_FOUND` só quando todos os erros daquele alias são `NOT_FOUND`). Um erro sem `path`, ou com `path[0]` que não é alias do lote → código 2
  (`peso: gh falhou (código 1) em <operação>`).
  - A continuação por issue (`PesoComentarios` / `PesoReferencias`) também roda com `parcial`: qualquer erro
    nela, com `path`, marca o card ilegível; sem `path` → código 2.
- As funções por item de hoje (`comentarios`, `edicoes`, `referencias`) ficam exportadas, para a
  continuação e para os testes diretos.

**Itens do Project (`itens`).**
- Roda com `parcial`. Erro cujo `path` começa por `["node","items","nodes",<i>]` → o nó `i` daquela página
  é ignorado. `ilegiveis` conta **uma vez por `i` distinto** (vários erros podem cair no mesmo item).
- Nó `null` na lista (com ou sem erro) é pulado antes de ler `no.content`, nunca `TypeError`.
- Qualquer outro erro → código 2.
- Assinatura de saída: `{ lista, ilegiveis }`. Hoje é só a lista. Chamadores: `peso.mjs` e o cenário direto
  de `scripts/peso-teste.mjs:296-297`, que passa a ler `.lista` (a única afirmação antiga que muda de
  forma, sem mudar o que afirma).

**O que não aceita parcial:** `dono`, `projeto`, `buscarPrs` (inclusive `PesoArquivos`), `criarCampo`,
`gravar`, `compare` e `blame`. `compare` e `blame` já viram `blameIndisponivel` em qualquer `ErroDeUso`,
pelo `try` de `descontarBug`.

### `peso/peso.mjs`

**Argumentos.**
- `--paralelo <n>` entra em `valor` dos dois subcomandos. Tem de casar `^[1-9][0-9]*$` e ser ≤ 16, senão
  `ErroDeUso("peso: --paralelo deve ser um inteiro de 1 a 16")`.
- Padrão 6. `lerArgumentos` devolve `paralelo: number`, e `main` chama `gh.definirParalelo(o.paralelo)`
  logo depois de `gh.definirDetalhe`.

**Contagens novas**, todas números e nunca nomes:

| Contagem | O que conta |
|---|---|
| `itensIlegiveis` | itens do Project ignorados por erro parcial + cards do Project marcados ilegíveis |
| `specDoPai` | cards cujo previsto saiu do `gm:spec` de outro card, pelo `gm:spec-ref` |
| `prsEntreRepos` | PRs ligadas a um card cujo repo veio de `repoDosCards` (o repo do card ≠ o repo da PR, e a PR não citava repo explícito) |
| `chamadasGh` | `gh.chamadasFeitas()` no fim de `apurar` (a última contagem antes das escritas; `calcular` atualiza o valor depois de gravar) |

- `prsEntreRepos` soma as PRs **da busca** (passadas pelo filtro) cujo `cardDaPr` deu `traduzido: true`. As
  PRs anteriores a `--desde` vindas da timeline não entram nessa contagem.
- Nenhuma linha nova em stderr: as contagens novas só saem no JSON de `contagens`.

**`apurar` (assíncrona), na ordem:**

1. `tipo = await gh.dono(o.org)`. Depois, em paralelo:
   - (a) `gh.projeto` → validação de campos de hoje → `gh.itens`;
   - (b) `gh.buscarPrs`.
2. `c.itensIlegiveis += itens.ilegiveis`. Agrupar as PRs por `cardDaPr(p, o.org, regras.repoDosCards)`;
   somar `prsEntreRepos`. As contagens `cards`, `cardsAvulsos`, `noProject` e `foraDoProject` ficam como
   hoje.
3. `alvos` = cards com item. Em paralelo:
   - `gh.referenciasLote(alvos)`;
   - quando não é `--so-entregue`, `gh.comentariosLote(alvos)`.
4. Para cada alvo **sem** comentário `gm:spec` e com comentário `gm:spec-ref` (corpo que começa com
   `<!-- gm:spec-ref -->`, mesmo critério `startsWith` do `gm:spec`; o mais antigo pelo
   `createdAt`, corpo atual), `refDaSpec(corpo, card)` → card referenciado.
   - Os referenciados que ainda não estão no mapa de comentários vão a um segundo `comentariosLote`. O
     resultado entra no mesmo mapa, então um pai que também é item é lido uma vez só.
   - Pula quando é `--so-entregue`.
   - **Pai inexistente não é ilegível.** No segundo lote, alias com `{ ilegivel: true, tipo: "NOT_FOUND" }`
     (número de PR, issue apagada ou transferida, repo que não existe para o token) conta como "card sem
     `gm:spec`" → `semSpec`, e a fase segue gravável. Qualquer outro tipo de erro no pai → ilegível (item 6).
5. Para cada alvo, o comentário escolhido é o `gm:spec` mais antigo do próprio card ou, sem ele, o `gm:spec`
   mais antigo do card referenciado. Os escolhidos com `lastEditedAt` vão a `gh.edicoesLote(ids)`.
6. **Ilegível.** Um alvo é ilegível quando qualquer destas leituras deu `{ ilegivel: true }`:
   - as suas referências;
   - os seus comentários;
   - os comentários do card referenciado, salvo o `NOT_FOUND` do item 4;
   - as edições do comentário escolhido.
   
   Ilegível → `card.ilegivel = true`, `card.item = null`, `c.itensIlegiveis++`. O card continua contado em
   `noProject` e daí em diante é tratado como card fora do Project: sem PR anterior, sem previsto, sem
   desconto, sem escrita.
7. Por card, como hoje:
   - PRs anteriores a `desde` vindas das referências (filtro com `cardDaPr(ref, o.org, regras.repoDosCards)`);
   - entregue;
   - previsto por `preverCard`, que passa a receber os dados já lidos em vez de chamar o `gh`;
   - oficial;
   - crédito.
8. **Desconto de bug.** Os cards de bug rodam em paralelo (`Promise.all`), e dentro de cada um as partes
   também.
   - **Parte cuja PR foi mergeada antes de `--desde` é pulada:** nem `compare`, nem `blame`, nem desconto.
     Ela já não entra em `lancamentosDe`.
   - Dentro de uma parte, os `blame` dos arquivos rodam em paralelo pelo semáforo.
   - A ordem de soma em `origens` segue a ordem dos arquivos do compare e das linhas, como hoje
     (resultado determinístico).

**`preverCard(card, item, regras, c, lido)`.** `lido = { spec, viaPai, edicoes, referenciado }`, onde:
- `spec` é o comentário escolhido (ou `null`);
- `viaPai` diz se ele veio do card referenciado;
- `edicoes` são os nós de `edicoesLote` (ou `null`);
- `referenciado` é o card de onde a spec saiu.

A lógica é a mesma de hoje (`semSpec`, `semHistorico`, `specSemArquivos`, `previstoInvalido`, gravado).
Muda só isto:
- `arquivosDaSpec(texto, referenciado.repo)` quando veio do pai;
- `c.specDoPai++` quando o valor sai do comentário do pai.

`origem` continua `"comentario"`, então `gravarNoProject` grava Peso previsto em campo vazio do mesmo jeito.

**Precedência:** o `gm:spec` próprio vence o `gm:spec-ref`. `gm:spec-ref` que não aponta para nada
(`refDaSpec` → `null`), ou que aponta para card sem `gm:spec`, conta `semSpec`, como hoje. Só um salto: o
`gm:spec-ref` do card referenciado nunca é seguido.

**`gravarNoProject` (assíncrona).** Mesma lógica de hoje, com `await` em cada `gh.criarCampo`/`gh.gravar`,
uma por vez. A pausa vem de `github.mjs`.

**`calcular`, `relatorio`, `main`.**
- Todos `async`. `main` faz `await` e mantém os códigos de saída.
- Um `ErroDeUso` dentro de qualquer `Promise.all` rejeita a rodada inteira com código 2. Não há escrita
  antes das leituras acabarem.
- Antes de `process.exit` (no código 0 **e** no 2), `main` faz `await gh.drenar()`: nenhum processo `gh`
  sobrevive ao motor. Sem isso, um `gh` falso ainda dormindo na latência escreveria no log do cenário
  seguinte do teste.

### gh falso (`scripts/peso-gh-falso.mjs`)

**Latência.**
- `mundo.latencia = { padrao: ms, "<Operacao>": ms }`.
- Antes de responder (inclusive falha forçada), dorme `latencia[operacao] ?? latencia.padrao ?? 0` ms com
  `Atomics.wait`.
- `mundo.latenciaPrimeira = { "<Operacao>": ms }`: dorme esse valor só na **primeira** chamada daquela
  operação (marca atômica `lat-<op>` criada com `openSync(…, "wx")`, como a falha forçada). É o que deixa o
  teste provar o timeout local uma vez e o sucesso na repetição.

**Registro.**
- A linha do log passa a ser escrita no `process.on("exit")`, com `inicio` e `fim` (`Date.now()`) além dos
  campos de hoje.
- Uma linha por processo, com `appendFileSync`: uma escrita curta em modo append é atômica no Linux.

**Falha forçada atômica.**
- Para a operação `op` com `vezes: v`, tenta criar `falha-<op>-<k>` em `PESO_FALSO_DIR` com
  `openSync(…, "wx")`, para `k` de 0 a `v-1`. O primeiro que der certo → falha. Todos já existem → segue.
- Sai `falhas-contagem.json`. O teste passa a apagar `falha-*` em `mundo()`.

**Operações novas.**
- `PesoComentariosLote`, `PesoReferenciasLote` e `PesoEdicoesLote` respondem por índice `i` presente nas
  variáveis (`o<i>/r<i>/n<i>` ou `id<i>`), com os dados de `comentarios` / `referencias` / edições do mundo
  com páginas de **100** comentários no lote de comentários e **50** referências no lote de referências.
  `PesoComentarios` e `PesoReferencias` por issue continuam com páginas de 100 a partir do cursor (offset
  numérico, como hoje).
- `referencias` por número continuam resolvidas só pelo número (`scripts/peso-gh-falso.mjs:171`), também no
  lote.
- O alias da resposta é `c<i>` / `r<i>` / `e<i>`.

**Ilegível.**
- `mundo.ilegiveis = ["<dono/repo#n>" | "<id de comentário>" | { alvo, tipo, operacao }]`. A forma de objeto
  escolhe o `type` do erro (padrão `NOT_FOUND`; ex. `FORBIDDEN`) e, com `operacao`, restringe a entrada a uma
  operação só (ex. `PesoReferenciasLote`, ou a continuação `PesoComentarios`). Um alias de lote, ou uma consulta por
  issue (`PesoComentarios`, `PesoReferencias`, `PesoEdicoes`), que bate com uma entrada responde:
  - o alias (ou a raiz `repository`/`node`) `null`;
  - `errors: [{ type: <tipo>, path: [<alias ou raiz>], message: "Could not resolve …" }]`;
  - stdout com `{ data, errors }`, stderr com a mensagem e **saída 1** (P1).
- Item do Project com `ilegivel: true` responde `content: null` e um erro com
  `path: ["node","items","nodes",<i>,"content"]`, saída 1.
- `mundo.parcialSemPath = "<Operacao>"` faz aquela operação responder `data` + um erro **sem** `path`,
  saída 1 (prova do código 2).
- `mundo.errosComSaidaZero = "<Operacao>"` faz aquela operação responder `data` + um erro com `path`, com
  **saída 0** (prova de que `graphql` sem `parcial` recusa `errors` em qualquer status).
- Um alias de lote cujo número não existe no mundo (nem em `comentarios`, nem em `referencias`, nem como
  issue citada) responde normal com lista vazia, como hoje; `NOT_FOUND` só vem por `ilegiveis`.

### Teste (`scripts/peso-teste.mjs`)

- `process.env.PESO_PAUSA_ESCRITA_MS = "0"` no topo, ao lado de `PESO_ESPERA_MS`.
- `rodar(args, env = {})` ganha o segundo parâmetro, mesclado ao `process.env` do `spawnSync`, e `calcular`
  repassa um `env` opcional. É por ele que um cenário liga `PESO_PAUSA_ESCRITA_MS`, `PESO_GH_TIMEOUT_MS` ou
  `--paralelo` só para si.
- Em todo mundo que usa `referencias` por número, os números de PR são únicos entre repos (o gh falso
  resolve número sem repo, `scripts/peso-gh-falso.mjs:171`, e o lote mantém essa regra).
- Se uma contagem nova colidir com uma afirmação antiga de R8 (ex.: `chamadasGh` igual a `50` no mundo do
  `\b50\b`, `scripts/peso-teste.mjs:605`), ajusta-se o mundo do cenário, nunca a afirmação.
- Os cenários que chamam `gh.*` direto passam a usar `await`, e `erroGh` vira `async` (`await fn()` dentro
  do `try`). O arquivo inteiro roda dentro de uma `async function principal()` (ou `await` de topo, que o
  `.mjs` aceita). Nenhum cenário antigo muda de afirmação (o `.lista` de `gh.itens` não muda o que se afirma).
- Os cenários novos estão em `## Plano de testes`.

### Documentação (`docs/peso.md`)

- **`### Subcomandos e opções`:** `--paralelo` nos dois subcomandos.
- **`## Arquivo de regras`:** `repoDosCards` com o exemplo inventado `{"satelite-a": "loja"}` e as três regras
  de R1.
- **`## O que o motor calcula`:** a fase de épico com `gm:spec-ref` (um salto, primeira versão, o `gm:spec`
  próprio vence).
- **`## O que sai`:** as quatro contagens novas.
- **`## Limites`:**
  - erro parcial e `itensIlegiveis` (o card ilegível não é gravado);
  - PR satélite que cita `#n` sem repo não aparece na timeline do card de outro repo, então não é achada como
    PR anterior a `--desde`: para entrar, ela precisa estar no intervalo;
  - a pausa entre escritas.
- **Uma seção curta `## Desempenho`:** paralelo, lotes, a pausa de escrita e as variáveis
  `PESO_ESPERA_MS` / `PESO_PAUSA_ESCRITA_MS`.

## File Change Summary

| Arquivo | Mudança |
|---|---|
| `peso/regua.mjs` | `repoDosCards` em `carregarRegras`; `cardDaPr` com o terceiro parâmetro e `traduzido`; `refDaSpec` nova |
| `peso/github.mjs` | assíncrono; semáforo e `definirParalelo`/`chamadasFeitas`; transitório com timeout; resultado parcial; `comentariosLote`, `referenciasLote`, `edicoesLote` novos; `itens` com `ilegiveis`; fila de escrita com pausa; janelas da busca em paralelo |
| `peso/peso.mjs` | `--paralelo`; `apurar` assíncrona com lotes, `gm:spec-ref`, cards ilegíveis e desconto paralelo que pula PR anterior a `--desde`; contagens novas |
| `peso/regras-exemplo.json` | `"repoDosCards": { "satelite-a": "loja" }` |
| `scripts/peso-gh-falso.mjs` | operações em lote, latência, `inicio`/`fim` no log, falha forçada atômica, `ilegiveis`, `parcialSemPath` |
| `scripts/peso-teste.mjs` | API assíncrona nos cenários diretos; cenários novos de R1–R4 e de desempenho |
| `docs/peso.md` | `--paralelo`, `repoDosCards`, `gm:spec-ref`, contagens novas, erro parcial, desempenho, limites |

## Migrations & compatibilidade

- **Sem banco nem índice.**
- **Arquivo de regras:** só ganha uma chave opcional, `versao` continua `1`, e um arquivo do #96 carrega
  igual.
- **Ida e volta:** um arquivo com `repoDosCards` é recusado pelo motor do #96 (`chave desconhecida`), então
  voltar o motor exige tirar a chave.
- **Campos do Project:** nada muda (mesmos três campos, mesma regra de escrita).
- **Ligação de PR mudada:** com `repoDosCards` declarado, a PR satélite que hoje vai para
  `<satélite>#n` passa a ir para `<repo dos cards>#n`.
  - O motor nunca apaga valor, então um Peso já gravado num card errado por uma rodada anterior continua lá
    e tem de ser limpo à mão.
  - Na `dev` não há gravação real ainda (decisão #3691: a primeira gravação espera este card), então hoje
    não há nada a limpar.
- **Contrato de `github.mjs`:** vira assíncrono. Os únicos consumidores são `peso/peso.mjs` e o teste, os
  dois mudam juntos.
- **JSON de `calcular`:** só ganha campos em `contagens`.

## Rollback

Reverter o merge na `dev` (`git revert -m 1 <merge>`) volta o motor do #96. Antes de rodar o motor revertido,
tire `repoDosCards` do arquivo de regras do repo privado. Nada no Project precisa ser desfeito: este card não
muda o que é gravado num card cuja ligação não mudou.

## Verificação pós-deploy

Obrigatória: o motor escreve em campo visível do time.

O mantenedor roda no repo privado, com o motor da `dev` e o arquivo de regras real já com `repoDosCards`, a
mesma janela de dois meses da rodada de 30/11, **sem `--gravar`**:

```
time node peso/peso.mjs calcular --regras <regras reais> --org <dono> --project <n> \
  --desde <início da janela> --ate <fim da janela> --detalhe > /tmp/peso-98.json
```

Passa quando:
1. `real` ≤ 5 min.
2. `contagens.itensIlegiveis` é 0, ou cada card ilegível foi olhado e se entende por que o token não o lê.
3. `contagens.prsEntreRepos` > 0, e três PRs satélite sorteadas do `detalhe` aparecem sob o card do repo dos
   cards, e não sob `<satélite>#n`.
4. `contagens.specDoPai` > 0, e uma fase de épico sorteada tem `previsto` igual ao Peso que a régua dá sobre
   o `## File Change Summary` da primeira versão do `gm:spec` do pai.
5. `contagens.prs` é igual ao da rodada de 30/11 (788) e o relatório por pessoa da mesma janela só muda
   onde a ligação entre repos ou o previsto da fase mudaram.

Só depois disso vem o primeiro `--gravar` no Project real (fora deste card).

## Plano de testes

Tudo em `scripts/peso-teste.mjs`, contra o gh falso. Nenhuma chamada de rede. Os cenários novos têm o
cabeçalho `console.log` indicado.

| Critério | Cenário (cabeçalho) | O que afirma |
|---|---|---|
| R1 | `card entre repos — cardDaPr` (puro) | Com `Map([["satelite-a","loja"]])`: `Card: #7` e `**Card:** #7` de `satelite-a` → `org-z/loja#7` com `traduzido: true`; branch `fix/7-x` sem card no corpo → `org-z/loja#7`; `Card: satelite-a#7`, `Card: org-z/satelite-a#7` e o link de issue de `satelite-a` ficam em `satelite-a` (`traduzido` falso); PR de `motor-a` (sem entrada) → `motor-a`; avulsa continua com o repo da PR; sem o terceiro argumento → comportamento de hoje. |
| R1 | `regras — repoDosCards` (puro) | Ausente → `Map` vazio; lista, `null`, valor número e nome com espaço → código 2 com `regras: repoDosCards:` e sem o texto da chave nem do valor inventado (ex. `segredo-x`); a chave em maiúsculas casa com o repo da PR em minúsculas; `{"Satelite-A":"loja","satelite-a":"loja"}` → código 2; mapa identidade `{"loja":"loja"}` liga igual e dá `traduzido` falso. |
| R1 | `card entre repos — ponta a ponta` | Mundo com item `org-z/loja#7`, PR em `loja` com `Card: #7` e PR em `satelite-a` com `Card: #7`, regras com `repoDosCards`: `calcular --gravar` grava `I_7` com o entregue da união dos arquivos dos dois repos (superfície 2), `prsEntreRepos` 1, `foraDoProject` 0. As mesmas regras sem a chave: o card `org-z/satelite-a#7` é `foraDoProject` 1 e `I_7` fica com o entregue só da PR de `loja`. |
| R2 | `refDaSpec` (puro) | Link com `#issuecomment-1` → o card do link; corpo só com `#30` → mesmo dono/repo; `outro#30` → repo `outro`; link para o próprio card → `null`; sem referência → `null`. |
| R2 | `fase de épico — gm:spec-ref` | Item `org-z/loja#31` com só `gm:spec-ref` apontando por link para `loja#30` (fora do Project), que tem `gm:spec` editado com histórico cuja primeira versão é `SPEC_2` → `I_31` recebe Peso previsto 2, Peso = min(2, entregue), `specDoPai` 1. Item com `gm:spec` próprio **e** `gm:spec-ref` → usa o próprio (`specDoPai` 0). `gm:spec-ref` para card sem `gm:spec` → `semSpec` 1, Peso = entregue. O pai que também é item do Project é lido uma vez só (uma `PesoComentariosLote` cobrindo os dois, nenhuma segunda). `gm:spec-ref` para `loja#32` com `ilegiveis: [{alvo:"org-z/loja#32", tipo:"NOT_FOUND"}]` → `semSpec`, a fase **é** gravada (Peso = entregue), `itensIlegiveis` 0; o mesmo com `tipo: "FORBIDDEN"` → a fase sem escrita, `itensIlegiveis` 1. |
| R4 | `erro parcial — itens e cards` | Item do Project `ilegivel: true` → ignorado, `itensIlegiveis` 1, código 0, os outros gravados. `ilegiveis: ["org-z/loja#41"]` (comentários) → `I_41` sem nenhuma `PesoGravar`, `itensIlegiveis` 1, `noProject` conta o card, outros cards gravados. O pai de uma fase ilegível → a fase sem escrita, `itensIlegiveis` 1. Comentário escolhido ilegível em `PesoEdicoesLote` → card sem escrita. `relatorio` com o card ilegível: Peso = entregue do intervalo. Item do Project com dois erros no mesmo nó (`content` e `peso`) → `itensIlegiveis` 1. |
| R4 | `erro parcial — o que para` | `parcialSemPath: "PesoComentariosLote"` → código 2 e nenhuma `PesoGravar`; `parcialSemPath: "PesoBusca"` → código 2; R8: a mensagem de código 2 não contém o nome de repo inventado do `message` do erro; `errosComSaidaZero: "PesoDono"` → código 2. |
| R3 | `lotes — continuação da paginação` | Num lote com outros cards: um card com 51 referências e outro com 101 comentários → exatamente uma `PesoReferencias` (com `cursor` "50") e uma `PesoComentarios` (com `cursor` "100"), e as listas completas (51 PRs anteriores consideradas, 101 comentários, o `gm:spec` sendo o 101º). `ilegiveis: [{alvo:"org-z/loja#61", operacao:"PesoComentarios"}]` na continuação → esse card sem escrita, `itensIlegiveis` 1, os outros do lote gravados. |
| R3 | `paralelo não muda o resultado` | Mundo gerado do cenário de desempenho, **sem latência**, com cards de valores distintos (specs e conjuntos de arquivos em rodízio entre `SPEC_2`, `SPEC_5`, `ARQ_1`, `ARQ_3`, `ARQ_5`, de modo que trocar o alias de dois cards muda os números): `calcular --detalhe` com `--paralelo 6` e com `--paralelo 1` dão `detalhe` e `contagens` idênticos, ignorando `chamadasGh`. |
| R3 | `gh — transitórios novos` (direto) | `Something went wrong while executing your query. This may be the result of a timeout` 1 vez em `PesoDono` → passa na 2ª; `timeout` 1 vez → idem; falha não transitória continua sem repetir. Timeout local: `PESO_GH_TIMEOUT_MS=300` e `latenciaPrimeira: {PesoDono: 1000}` → a primeira chamada é morta, a segunda passa, `PesoDono` 2 vezes no log. Mutation: `falhas: [{operacao:"PesoCriarCampo", vezes:1, stderr:"timeout"}]` com `--gravar --criar-campos` → código 2, uma só `PesoCriarCampo`, nenhum campo criado; com `stderr: "secondary rate limit"` → repete e cria um campo só. (Estouro de `maxBuffer` não tem cenário: exigiria 64 MB de saída; a regra fica no código e no review.) |
| R3 | `desconto de bug — nada antes de --desde` | Card de bug com uma PR anterior a `--desde` (pela referência, `baseRefOid`/`headRefOid` `ab1`/`ah1`) e uma no intervalo (`cb1`/`ch1`), oids distintos de propósito: o log tem `Compare` e `PesoBlame` só com o `headRefOid`/merge-base da PR do intervalo; zero para a anterior. |
| R3 | `escritas em série com pausa` | `PESO_PAUSA_ESCRITA_MS=40` só nesta rodada, com 4 escritas: nenhuma `PesoGravar`/`PesoCriarCampo` se sobrepõe a outra (`inicio` de cada uma ≥ `fim` da anterior) e o intervalo entre o `fim` de uma e o `inicio` da seguinte é ≥ 40 ms. |
| R3 | `desempenho — 800 PRs com latência` | Mundo gerado: 800 PRs em 8 semanas (`--desde` 2026-09-07, `--ate` 2026-11-01), 400 cards no Project (2 PRs cada), todos com `gm:spec`, 100 deles editados com histórico, 40 de bug com compare e blame de 1 arquivo: são 80 partes, então 80 entradas em `compare` (`org-z/loja:<base>...<head>` de cada PR, oids únicos por PR) e 80 em `blame` (`org-z/loja@<merge_base>:web/a.js`), e a rodada afirma `blameIndisponivel` 0. Números de PR únicos (1..800), cards `loja#1001..1400`.<br>Latência **escalada 1:10** de P8: `PesoBusca` 350, `PesoReferenciasLote` 350, `PesoComentariosLote` 170, `PesoEdicoesLote` 170, `PesoBlame` 115, `Compare` 80, `padrao` 50.<br>Afirma, em `calcular` sem `--gravar`:<br>(a) tempo de parede ≤ 30 s (= 5 min na escala real);<br>(b) o máximo de chamadas simultâneas pelo log (`inicio`/`fim`) é ≤ 6 e ≥ 2;<br>(c) `PesoComentariosLote` = 16 e `PesoReferenciasLote` = 40, sem nenhuma `PesoComentarios`/`PesoReferencias` por issue;<br>(d) `PesoEdicoesLote` = 10;<br>(e) `contagens.chamadasGh` = número de linhas do log.<br>A mesma rodada com `--paralelo 1` num mundo pequeno (as 20 primeiras PRs do mesmo gerador, os 10 cards delas, mesma latência) tem máximo simultâneo 1. |
| R3 | `argumentos` | `--paralelo 0`, `17`, `x` e sem valor → código 2; `--paralelo 3` aceito nos dois subcomandos. |
| R5 | todos os cenários do #96 | Passam com `await`, sem mudar afirmação. A idempotência (R9) continua com zero escritas na segunda rodada, inclusive com `repoDosCards`. |

Suíte da precondição 4 do `/gm-ship` (CLAUDE.md, item 3: mudou `peso/` e os scripts do peso):
`node scripts/peso-teste.mjs`, código 0.

## Technical Decisions

- **Rota Completa.** O card declarou essa rota, e ela se confirma: muda o formato do arquivo de regras e o
  contrato de `github.mjs` (síncrono → assíncrono).
- **`repoDosCards` por repo de PR, mesmo dono.** É o formato que o argumento do despacho fixou. Cards em
  outro dono não aparecem no Project do dono, então traduzir dono não serviria a nada.
  - A mensagem de erro não cita chave nem valor, porque os dois são nomes de repo.
- **Repo explícito nunca é reescrito.** Quem escreveu `satelite-a#7` quis dizer isso. Só a referência
  ambígua (`#n`, branch) é o que a tradução conserta.
- **`gm:spec-ref` com um salto só, pelo card e não pelo id do comentário.**
  - É o que o `/gm-spec` produz (fase → épico).
  - Seguir em cadeia abriria ciclo sem caso real.
  - O `gm:spec` do pai pode ter sido recriado; a regra de primeira versão do #96 já é por card.
  - O link vence o `#n`, porque o corpo real cita `#78` em texto logo depois do link (P3).
- **O previsto da fase é o do épico inteiro.** O `## File Change Summary` do pai cobre todas as fases, então
  o previsto da fase tende a ser maior que o entregue e o oficial fica no entregue. Isso é o "mesma regra de
  primeira versão" do argumento do despacho, e é o que impede uma fase de ficar sem teto quando entrega
  mais do que o épico previu. Recortar o `## File Change Summary` por fase não existe no formato da spec.
- **Card ilegível vira card fora do Project, sem escrita.** Cumpre "nunca grava sobre dado parcial do card".
  O card aparece no relatório com Peso = entregue, como os de fora do Project, em vez de sumir.
  - A busca e os arquivos não aceitam parcial: uma PR ilegível na busca não diz de que card é, e aceitar
    gravaria entregue parcial em algum card.
- **Uma variável por alias em vez de lista.** Passar lista pelo `gh -f` não foi medido, e uma variável por
  alias mantém o gh falso lendo `-f`/`-F` como hoje.
- **Tamanho dos lotes (25 / 10 / 10).**
  - Comentários: 25 por lote, medido em 1,6 s.
  - Referências: 10 por lote, medido em 3,1–3,7 s (cada uma traz PR com até 100 arquivos). Mais que isso
    chega perto do `Something went wrong` de query pesada.
  - Edições: 10 por lote, porque cada `diff` pode ter o corpo inteiro de uma spec (~36 kB, premissa do #96).
    Pior caso: 10 × 100 edições × 36 kB ≈ 36 MB, abaixo do `maxBuffer` de 64 MB (com 20 seriam ~72 MB).
- **Paralelo padrão 6, teto 16.** É o padrão do argumento do despacho. O teto evita disparar o limite
  secundário de requisições simultâneas, e a repetição de `secondary rate` já existe.
- **Pausa de 1 s entre mutations, em série.** Escrita é o que mais aciona o limite secundário. Em série com
  1 s, ~800 escritas cabem em ~13 min; na prática, a idempotência deixa poucas escritas depois da primeira
  rodada.
  - Assim a meta de 5 min vale para a leitura, não para a primeira gravação.
  - `PESO_PAUSA_ESCRITA_MS` existe para o teste.
- **Desempenho provado com latência escalada 1:10.** Rede é proibida no teste. Escalar mantém o teste em
  segundos e o tempo de parede continua comparável à meta (30 s ↔ 5 min). O custo fixo de subir o processo
  do gh falso (não escalado) só deixa a prova mais conservadora. A prova de verdade é a verificação
  pós-deploy.
- **Descartados:**
  - `fetch` direto na API (decisão #3682);
  - cache em disco entre rodadas, que quebraria o "sem estado" do #96;
  - REST em vez de GraphQL para comentários, que dá uma chamada por card;
  - código 2 em qualquer erro parcial, que derruba a rodada inteira por um card que o token não lê.

## Coding Standards

- **Mesmo estilo do #96:** `.mjs` sem dependência, comentários de cabeçalho dizendo entra/sai, `ErroDeUso`
  para código 2, mensagens sem valor de regra nem nome.
- **Separação mantida:** `regua.mjs` continua puro (sem rede, sem disco); `github.mjs` continua sem regra de
  peso; `peso.mjs` orquestra.
- **Determinismo:** paralelo não pode mudar resultado. Toda lista que vira número ou ordem de saída é
  montada na ordem de entrada (janelas, cards, arquivos), nunca na ordem em que as promessas resolvem.
- **Fixtures inventadas.** Nenhum nome real em teste, doc ou comentário.
- **Nada além do especificado:** sem cache, sem flag nova além de `--paralelo`, sem mexer na régua.
