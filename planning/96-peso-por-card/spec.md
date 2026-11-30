# Peso por card calculado pelos arquivos, com crédito por dev — Spec

## References
- Card: [#96](https://github.com/leonardo-amaral-3/claude-brain/issues/96) — repo `leonardo-amaral-3/claude-brain`
- PRD: não há.
- Decisões do cofre que amarram o card: #1843 (proposta), #1979 (sem IA na régua), #1980 (peso olhado por
  pessoa), desconto de bug (13/11), "sem defesa contra roubo de crédito" (13/11), #3673, #3678; e as desta
  sessão: #3679 (profundidade e critérios genéricos), #3680 (previsto pela primeira versão do `gm:spec`),
  #3681 (desconto de bug), #3682 (forma do motor).

## Execution
- Repo: `leonardo-amaral-3/claude-brain` (working dir `claude-brain/` no workspace `pessoal`)
- Base branch: `dev`
- Feature branch: `feat/96-peso-por-card`

## Escopo e limite público

Este card entrega **só o motor genérico**. O repo é público: nada de empresa, nome de repo de org, termo de
domínio, nome de pessoa ou dado real de PR entra em código, teste, fixture, doc ou planning. Toda fixture é
inventada (logins como `pessoa-alfa`, repos como `loja`, `motor-a`). As regras por caminho reais, o workflow
de Action e a chave de GitHub App vivem num repo privado, feito **fora** deste card; o motor só lê um
arquivo de regras cujo caminho chega por argumento.

Os critérios do card falam de um Project específico, dos números do teste de 13/11 e da revisão obrigatória do
arquivo de regras: os três são verificados no repo privado. Aqui eles viram as versões genéricas abaixo
(decisão #3679), e o motor ganha `--so-entregue` para o repo privado reproduzir o teste de 13/11.

## Requisitos & critérios de aceite

**R1 — Peso gravado sem ação humana.** Dado um Project com cards e PRs mergeadas que citam esses cards,
quando `node peso/peso.mjs calcular … --gravar` roda, então cada card do Project com ao menos uma PR
mergeada no intervalo recebe os campos numéricos **Peso**, **Peso entregue** e (se vazio) **Peso
previsto**, e cada valor é igual ao que `regua.mjs` dá sobre os mesmos arquivos e o mesmo arquivo de
regras.

**R2 — Escala.** A soma das quatro dimensões (0 a 8) vira peso: 0–1 → 1, 2 → 2, 3–4 → 3, 5–6 → 5,
7–8 → 8. Não existe 13.

**R3 — Oficial é o menor.** Peso = `min(previsto, entregue)`. Previsto indeterminado (sem versão do G2
legível — card sem `gm:spec`, `gm:spec` sem nenhum arquivo, histórico ausente — **e** sem valor válido
gravado em Peso previsto) → Peso = entregue.

**R4 — Previsto pela versão do G2.** O previsto é a régua sobre os arquivos do `## File Change Summary` da
**primeira** versão publicada do comentário `<!-- gm:spec -->` (a que o G2 aprovou). Comentário editado com
histórico devolvido → a primeira versão sai do histórico; sem versão legível (comentário ausente ou apagado,
sem arquivos, editado sem histórico) → vale o valor já gravado em Peso previsto. O motor **nunca sobrescreve** Peso previsto preenchido.

**R5 — Crédito por PR.** O Peso oficial do card é dividido entre as PRs dele no intervalo na proporção de
`soma das dimensões da PR + 1`, e cada parte vai para o autor da PR.

**R6 — Desconto de bug recente.** Card cujo campo de tipo (nome no arquivo de regras) contém a opção de bug:
PR dele que altera ou apaga ao menos uma linha, de arquivo não ignorado, entregue por PR mergeada **menos
de 30 dias** antes do merge do conserto → a parte dessa PR vira desconto (valor negativo) para os autores
das linhas recentes, proporcional às linhas de cada um; quem conserta fica com 0 se for autor de alguma
linha recente, e com a parte normal se não for. Bug em código com 30 dias ou mais rende a parte normal e
não desconta ninguém.

**R7 — Relatório por pessoa.** `relatorio` imprime, para o intervalo `--desde`..`--ate`, por pessoa e por
semana (segunda a domingo, UTC): PRs e peso (créditos e descontos), mais o total e a média por semana. Sai
em stdout ou no arquivo de `--saida`; `--saida` dentro de qualquer repositório git é recusado.

**R8 — Logs sem nomes.** Sem `--detalhe`, nada que o motor escreve em stderr, e nada que `calcular` escreve
em stdout, contém login, título ou número de card/PR: só contagens. Mensagens de erro de regra citam o
caminho da chave, nunca o valor.

**R9 — Idempotente e sem horário.** Rodar `calcular --gravar` duas vezes seguidas sobre o mesmo estado faz
zero escritas na segunda rodada e deixa o Project igual.

**R10 — Campos.** Campo que falta só é criado com `--criar-campos`; sem a flag, `--gravar` para com código 2
antes de qualquer escrita.

**R11 — Calibração.** `--so-entregue` ignora previsto e desconto de bug (Peso = entregue, crédito sem
desconto) e é recusado junto com `--gravar`.

## Premissas medidas

Todas rodadas em 2026-11-30 com o `gh` logado desta máquina, contra o GitHub real.

- O histórico de edição de comentário vem em `userContentEdits`, do mais novo para o mais antigo, e o nó
  cujo `editedAt` é igual ao `createdAt` do comentário traz em `diff` o **corpo inteiro** original ·
  GraphQL nos comentários `gm:spec` do #43 e #44 deste repo · ambos editados, `totalCount` 2, o nó com
  `editedAt` = `createdAt` tem 36082 e 35293 caracteres, o outro tem o corpo atual · 2026-11-30.
- Comentário nunca editado tem `lastEditedAt: null` e `userContentEdits.totalCount` 0 · mesma consulta no
  #66 e #78 · confirmado · 2026-11-30.
- O `## File Change Summary` das specs deste repo é tabela (`| \`caminho\` | … |`, às vezes vários caminhos
  na primeira célula e a palavra "novo" na mudança) e o `## Execution` traz `- Repo: \`owner/repo\`` ·
  `awk` sobre `planning/43-*/spec.md`, `66-*`, `78-*` · confirmado · 2026-11-30.
- PR mergeada expõe `baseRefOid`, `headRefOid`, `mergedAt`, `author{login __typename}` e `files{path
  changeType}`; a linha de card é `**Card:** #74` (negrito) · GraphQL na PR #92 · confirmado · 2026-11-30.
- `GET repos/O/R/compare/<baseRefOid>...<headRefOid>` devolve `merge_base_commit.sha` e `files[]` com
  `patch` e `status` · REST na PR #92 · `merge_base` = `a6bcb8c…`, patch com hunks `@@ -151,9 +151,9 @@` ·
  2026-11-30.
- `Commit.blame(path)` devolve `ranges{startingLine endingLine commit{associatedPullRequests{number
  mergedAt baseRefName author{login}}}}` · GraphQL no `a6bcb8c` de `brain-mcp/scripts/jev.mjs` · faixa
  150–351 → PR #48 mergeada em 2026-11-10 · 2026-11-30.
- Busca de PR mergeada por dono: `search(type: ISSUE, query: "user:<o> is:pr is:merged merged:A..B")`
  (dono usuário) e `org:<o>` (dono organização) devolvem `issueCount` · GraphQL com `user:leonardo-amaral-3`
  (12 em 20–30/11) e `org:nodejs` (273 em 01–07/11) · 2026-11-30.
- O qualificador aceita data e hora em UTC: `merged:2026-11-20T00:00:00Z..2026-11-30T23:59:59Z` devolve as
  mesmas 12 PRs · GraphQL `search` com `user:leonardo-amaral-3`, rodado pelo revisor independente desta
  sessão · 12 · 2026-11-30.
- `repositoryOwner(login).__typename` diz `User` ou `Organization` · GraphQL · `leonardo-amaral-3` → User,
  `nodejs` → Organization · 2026-11-30.
- As mutations `createProjectV2Field` e `updateProjectV2ItemFieldValue` existem e `ProjectV2FieldValue`
  aceita `number` · introspecção GraphQL · confirmado · 2026-11-30.
- O Project 3 deste repo não tem campo Peso hoje (o motor precisará de `--criar-campos` num Project novo) ·
  `user.projectV2(number:3).fields` · nenhum campo NUMBER · 2026-11-30.
- `sync.sh`/`sync.ps1` e `install.sh`/`install.ps1` só copiam `skills/`, `hooks/` e partes de `brain-mcp/`:
  uma pasta nova `peso/` não entra na instalação · `grep` em `sync.sh:87-101`, `install.sh:98-99`,
  `install.ps1:113-130` · confirmado · 2026-11-30.
- Node da máquina é v26.12.0; os scripts do repo são `.mjs` sem dependência · `node -v` · 2026-11-30.

## Technical Overview

Um comando Node sem dependências, em `peso/`, que fala com o GitHub só por `gh api` (o `gh` usa o
`GH_TOKEN` do ambiente quando existe — token de GitHub App no Action — e o login local quando não). A cada
disparo ele relê tudo do intervalo e recalcula; não guarda estado em disco.

1. Lê e valida o arquivo de regras (JSON).
2. Descobre se o dono é usuário ou organização, acha o Project e os três campos.
3. Busca as PRs mergeadas do dono no intervalo, em janelas de datas abaixo do teto de 1000 da busca, com
   os arquivos de cada uma; filtra pelas regras (`prs`).
4. Liga cada PR ao card: primeira ocorrência de `card…#n` no corpo; sem ela, o número da branch
   `<tipo>/<n>…`; sem os dois, a PR é um card avulso (só conta no relatório).
5. Para cada card do Project com PR: entregue (régua na união dos arquivos), previsto (primeira versão do
   `gm:spec`), oficial = menor, crédito por PR, e o desconto de bug quando o card é bug.
6. `calcular` grava (com `--gravar`) só o que mudou e imprime contagens; `relatorio` agrega por pessoa e
   semana e imprime.

A régua (as fórmulas das dimensões e a escala) é código; **o que cada classe de caminho é** — ignorados,
camadas, regra de negócio, migração, leitura de dado, risco — vem inteiro do arquivo de regras.

## Implementation Details

### Arquivos e responsabilidades

- `peso/regua.mjs` — funções puras, sem I/O de rede: `carregarRegras(texto)`, `dimensoes(arquivos,
  regras)`, `escala(soma)`, `pesoDe(arquivos, regras)`, `arquivosDaSpec(corpo, repoDoCard)`,
  `primeiraVersao(comentario)`, `linhasAntigas(patch)`, `cardDaPr(pr, dono)`, `dividirCredito(peso, prs,
  regras)`, `semanaDe(dataIso)`. Exporta tudo para o teste.
- `peso/github.mjs` — toda chamada ao `gh`: `graphql(nome, query, variaveis)`, `rest(caminho)` e as
  leituras/escritas nomeadas abaixo. Nenhuma regra de peso aqui.
- `peso/peso.mjs` — CLI: argumentos, orquestração, `calcular`, `relatorio`, saída e códigos.
- `peso/regras-exemplo.json` — arquivo de regras **inventado**, o mesmo do exemplo do doc.
- `scripts/peso-gh-falso.mjs` — `gh` falso do teste (superfície exata do `github.mjs`).
- `scripts/peso-teste.mjs` — o teste, sem rede, sai 0/1.
- `docs/peso.md` — como rodar e o formato das regras.

Estilo: o de `skills/gm-release/trem.mjs` — `#!/usr/bin/env node`, cabeçalho de comentário dizendo uso,
saída e códigos, `spawnSync` com `encoding: "utf8"`, `timeout: 120000`, `maxBuffer: 64 * 1024 * 1024`,
classe `ErroDeUso` para tudo que sai com código 2, parser de opções no molde de `lerOpcoes` de lá.

### CLI (`peso/peso.mjs`)

```
node peso/peso.mjs calcular  --regras <arq> --org <dono> --project <n> --desde <AAAA-MM-DD>
                             [--ate <AAAA-MM-DD>] [--gravar] [--criar-campos] [--so-entregue] [--detalhe]
node peso/peso.mjs relatorio --regras <arq> --org <dono> --project <n> --desde <AAAA-MM-DD>
                             [--ate <AAAA-MM-DD>] [--saida <arq>] [--formato md|json] [--so-entregue]
```

- `--org` é o login do dono do Project, usuário ou organização (o nome vem da decisão; o motor aceita os
  dois tipos).
- `--desde` e `--ate` são datas UTC inclusivas (`desde` 00:00:00Z, `ate` 23:59:59.999Z); `--ate` padrão =
  hoje UTC. Formato inválido, data impossível ou `ate < desde` → código 2.
- `--project`: inteiro ≥ 1. `--formato` padrão `md`.
- `--criar-campos` sem `--gravar` → código 2 ("`--criar-campos` só vale com `--gravar`").
- `--so-entregue` com `--gravar` → código 2.
- `--detalhe` só existe em `calcular`; `--saida`/`--formato` só em `relatorio`. Opção de outro subcomando,
  repetida, sem valor ou desconhecida → código 2.
- **Códigos:** 0 terminou; 2 argumento, arquivo de regras, `gh` ausente ou falhando (leitura ou escrita),
  Project ou campo não encontrado, campo com tipo errado, `--saida` em repo git; qualquer outro é falha do
  script.
- Mensagem de erro do `gh`: sem `--detalhe` sai só `peso: gh falhou (código <c>) em <nome da operação>`;
  com `--detalhe` acrescenta o stderr do `gh`. (O stderr do `gh` pode citar caminho de repo.)

### Arquivo de regras (`versao: 1`)

JSON. Texto que não é JSON → código 2 com só `regras: JSON inválido` (nunca o `e.message` do `JSON.parse`,
que ecoa um trecho do arquivo). Chaves desconhecidas no topo → código 2 (`chave desconhecida: <nome>`). Toda regex é compilada com
flag `i`; regex inválida → código 2 citando o caminho da chave (`camadas[1].caminho: regex inválida`), sem
ecoar o valor.

```json
{
  "versao": 1,
  "ignorar": ["(^|/)(tests?|docs?|fixtures)/", "\\.test\\.", "\\.md$", "(^|/)package-lock\\.json$"],
  "prs": { "bases": ["dev", "main"], "ignorarHead": ["^dev$", "^release"], "ignorarBots": true },
  "bug": { "campo": "Tipo", "opcao": "Bug" },
  "camadas": [
    { "nome": "modulo:{repo}", "repos": ["motor-a", "motor-b"] },
    { "nome": "banco", "caminho": "(^|/)db/" },
    { "nome": "tela", "caminho": "^web/" },
    { "nome": "api", "caminho": "^api/" }
  ],
  "regraDeNegocio": [{ "repos": ["motor-a"], "exceto": "(^|/)utils/" }, { "caminho": "regras?/", "exceto": "^web/" }],
  "migracao": [{ "caminho": "(^|/)db/migrations/" }],
  "leituraDeDado": [{ "caminho": "^api/.*(consulta|repositorio)" }],
  "risco": [{ "repos": ["motor-a"] }, { "caminho": "^api/.*pagamento" }]
}
```

| Chave | Tipo | Obrigatória | Significado |
|---|---|---|---|
| `versao` | número | sim | só `1` é aceito |
| `ignorar` | lista de regex | sim (pode ser `[]`) | caminho que casa qualquer uma não conta em nada |
| `prs.bases` | lista de nomes | não | PR cuja base não está na lista é descartada; ausente = toda base |
| `prs.ignorarHead` | lista de regex | não | PR cuja branch de origem casa é descartada |
| `prs.ignorarBots` | booleano | não (padrão `true`) | descarta PR de autor `__typename` `Bot` ou login terminado em `[bot]` |
| `bug.campo` / `bug.opcao` | texto | sim | card é bug quando o valor do campo single-select `campo` contém `opcao` (sem caixa) |
| `camadas` | lista de `{nome, …casador}` | sim | a primeira que casa dá a camada do arquivo; `{repo}` em `nome` vira o nome do repo |
| `regraDeNegocio`, `migracao`, `leituraDeDado`, `risco` | lista de casadores | sim (pode ser `[]`) | o arquivo é da classe se casa qualquer um |

**Casador:** `{ "repos"?: [nomes], "caminho"?: regex, "exceto"?: regex }`, com ao menos `repos` ou
`caminho`. Casa quando (sem `repos` ou o repo do arquivo está em `repos`, comparação exata sem caixa) **e**
(sem `caminho` ou o caminho casa) **e** (sem `exceto` ou o caminho não casa). Casador sem `repos` nem
`caminho` → código 2.

### A régua (`regua.mjs`)

Arquivo = `{ repo, caminho, tipo }`, `tipo` ∈ `ADDED | MODIFIED | DELETED | RENAMED | COPIED | CHANGED`
(os valores do GraphQL `changeType`). `uteis` = arquivos cujo caminho não casa `ignorar`.

- **superfície**: `camadas` = conjunto das camadas não nulas dos úteis; `repos` = conjunto dos repos dos
  úteis. `2` se `camadas ≥ 3` ou `repos > 1`; `1` se `camadas == 2`; senão `0`.
- **regra**: úteis da classe `regraDeNegocio`. `2` se algum tem tipo `ADDED`; `1` se há algum; senão `0`.
- **dados**: `2` se algum útil é `migracao`; `1` se algum é `leituraDeDado`; senão `0`.
- **risco**: `r` = algum útil é `risco`. `2` se `r` e `dados == 2`; `1` se `r`; senão `0`.
- `escala(soma)`: `soma ≤ 1 → 1`, `2 → 2`, `≤ 4 → 3`, `≤ 6 → 5`, senão `8`.
- `pesoDe(arquivos)` devolve `{ dimensoes, soma, peso }`. Lista vazia (ou só ignorados) → soma 0, peso 1.

Essas fórmulas são as da referência calibrada em 13/11 (um script avulso de calibração, fora deste repo), reescritas, sem nada de caminho.

### Busca das PRs (`github.mjs`)

Toda query GraphQL tem **nome de operação** (é por ele que o `gh` falso responde): `PesoDono`,
`PesoProjeto`, `PesoItens`, `PesoBusca`, `PesoArquivos`, `PesoReferencias`, `PesoComentarios`, `PesoEdicoes`, `PesoBlame`,
`PesoCriarCampo`, `PesoGravar`. Chamada: `gh api graphql -f query=<q>` mais `-f nome=valor` para texto e
`-F nome=valor` para número; variável nula é omitida (as queries declaram cursores como `String` opcional).

1. `PesoDono`: `repositoryOwner(login:$login){__typename}`. Nulo → código 2 (`dono não encontrado`).
   `Organization` → qualificador `org:`; `User` → `user:`.
2. `PesoBusca`: `search(type: ISSUE, query: $q, first: 50, after: $cursor){ issueCount pageInfo{hasNextPage
   endCursor} nodes{ ... on PullRequest { number body mergedAt baseRefName headRefName baseRefOid
   headRefOid author{login __typename} repository{name owner{login}} files(first:100){ pageInfo{hasNextPage
   endCursor} nodes{path changeType} } } } }` com `q = "<org:|user:><dono> is:pr is:merged
   merged:<AAAA-MM-DD>T00:00:00Z..<AAAA-MM-DD>T23:59:59Z"` (início e fim da janela, sempre em UTC).
   - Janelas: começa em blocos de 7 dias a partir de `desde`. A primeira página de cada janela traz
     `issueCount`; se `> 1000`, a janela é partida ao meio (em dias) e refeita; janela de 1 dia com mais de
     1000 → código 2 (`mais de 1000 PRs num dia`). Janela aceita é paginada até o fim.
   - Depois da busca, PR com `mergedAt` fora de `[desde, ate]` é descartada (defesa) e PR repetida (mesmo
     `owner/repo#n`) entra uma vez.
3. `PesoArquivos`: PR com `files.pageInfo.hasNextPage` → `repository(owner,name){pullRequest(number){
   files(first:100, after:$cursor){…}}}` até o fim.
4. Filtros de `prs` aplicados em seguida. Autor nulo → login `ghost`.

### Card de cada PR (`cardDaPr`)

- Corpo: primeira ocorrência de
  `/\bcard\b\W{0,4}(?:https:\/\/github\.com\/([\w.-]+)\/([\w.-]+)\/issues\/(\d+)|(?:([\w.-]+)\/)?([\w.-]+)?#(\d+))/i`.
  Forma URL: grupos 1–3 = dono, repo, número. Forma curta: grupo 4 = dono, grupo 5 = repo, grupo 6 =
  número; dono/repo ausentes → os da PR. Aceita `Card: #7`, `**Card:** #7`, `Card: loja#7`,
  `Card: org/loja#7`, `Card: https://github.com/org/loja/issues/7`; não casa `discard #7` nem `scorecard #7`.
- Sem ocorrência: branch `/^[a-z]+\/(\d+)/i` → card `#<n>` no repo da PR.
- Sem os dois: card avulso, chave `<dono>/<repo>!pr<n>`.
- Chave do card: `<dono>/<repo>#<n>` em minúsculas.

### Project e campos

- `PesoProjeto`: `organization(login){projectV2(number){id fields(first:100){nodes{... on ProjectV2Field{id
  name dataType} ... on ProjectV2SingleSelectField{id name dataType}}}}}` (ou `user(login)` pelo tipo do
  passo 1). Nulo → código 2 (`Project não encontrado`).
- Campos `Peso`, `Peso previsto`, `Peso entregue` (nomes fixos, comparação exata). Existente com `dataType`
  ≠ `NUMBER` → código 2. Faltando: com `--gravar --criar-campos`, `PesoCriarCampo`
  (`createProjectV2Field(input:{projectId, dataType: NUMBER, name})`) antes de qualquer outra escrita; com
  `--gravar` sem a flag → código 2 (`faltam campos: Peso entregue` — o nome do campo não é dado de pessoa);
  sem `--gravar` → segue, tratando o valor atual como vazio. O campo de `bug.campo` faltando no Project,
  ou com `dataType` ≠ `SINGLE_SELECT` → código 2.
- `PesoItens`: `node(id:$projeto){... on ProjectV2{items(first:100, after:$cursor){pageInfo{…} nodes{ id
  content{ ... on Issue { number repository{name owner{login}} } } tipo: fieldValueByName(name:$campoBug){
  ... on ProjectV2ItemFieldSingleSelectValue{name} } peso: fieldValueByName(name:"Peso"){ ... on
  ProjectV2ItemFieldNumberValue{number} } previsto: fieldValueByName(name:"Peso previsto"){…}
  entregue: fieldValueByName(name:"Peso entregue"){…} }}}}`. Item que não é Issue é ignorado.

### Previsto

Só para cards do Project com PR no intervalo, e nunca com `--so-entregue`.

1. `PesoComentarios`: `repository(owner,name){issue(number){comments(first:100, after:$cursor){… nodes{id
   body createdAt lastEditedAt}}}}`. Alvo = comentário cujo corpo começa com `<!-- gm:spec -->`; se houver
   mais de um, o de `createdAt` mais antigo. Nenhum → `semSpec` (vai ao passo 5).
2. `primeiraVersao`: `lastEditedAt` nulo → o `body`. Senão `PesoEdicoes`:
   `node(id){... on IssueComment{userContentEdits(last:100){nodes{editedAt deletedAt diff}}}}`; o nó com
   `editedAt == createdAt` do comentário, `deletedAt` nulo e `diff` não vazio → o `diff`. Não achou →
   `semHistorico` (vai ao passo 5).
3. `arquivosDaSpec(corpo, repoDoCard)`:
   - Repos da spec: na seção `## Execution`, a primeira linha que casa `/^\s*-\s*Repo:/m`; cada trecho
     entre crases que casa inteiro `/^([\w.-]+)\/([\w.-]+)$/` dá um repo (grupo 2). `` `claude-brain/` ``
     não casa (lado direito vazio). Nenhum → o repo do card.
   - Seção `## File Change Summary` até o próximo `## `. Linha de tabela (começa com `|`): pula a linha
     separadora (`/^\|[\s:|-]+\|?\s*$/`) e a linha logo antes dela (cabeçalho); caminhos = trechos entre
     crases da **primeira célula**; resto = as demais células. Linha de lista (`/^\s*[-*]\s+/`): corta no
     primeiro ` — `, ` – ` ou ` - `; caminhos = trechos entre crases antes do corte (sem corte: só o
     primeiro trecho); resto = depois do corte.
   - Trecho é caminho se não tem espaço, não começa com `-` e tem `/` ou termina em `.<letras ou dígitos>`.
     Sufixo `:<linha>` ou `:<a>-<b>` é tirado.
   - Mais de um repo na spec: caminho cujo primeiro segmento é o nome de um deles vai para esse repo, sem o
     segmento; senão, para o primeiro.
   - Tipo: `ADDED` se o resto casa `/\b(nov[oa]s?|criad[oa]s?|new|added)\b/i`; `DELETED` se casa
     `/\b(removid[oa]s?|apagad[oa]s?|deleted|removed)\b/i`; senão `MODIFIED`. Mesmo caminho repetido entra
     uma vez, `ADDED` vencendo.
   - Nenhum caminho → `specSemArquivos` (vai ao passo 5).
4. Previsto = `pesoDe(arquivosDaSpec(…)).peso`.
5. Sem versão legível (`semSpec`, `semHistorico`, `specSemArquivos`): vale o número em Peso previsto do
   item, se for um de `1, 2, 3, 5, 8`; outro número (fracionário, fora da escala) conta `previstoInvalido`
   e é tratado como vazio; vazio → previsto indeterminado. Valor gravado inválido **nunca** é sobrescrito
   nem usado.

### Entregue, oficial e crédito

- Entregue do card = `pesoDe` da união dos arquivos das suas PRs no intervalo (mesmo `repo`+`caminho` uma
  vez, `ADDED` vencendo).
- **PRs anteriores a `desde`.** Para cada card do Project com PR no intervalo, `PesoReferencias`:
  `repository(owner,name){issue(number){timelineItems(itemTypes:[CROSS_REFERENCED_EVENT], first:100,
  after:$cursor){… nodes{... on CrossReferencedEvent{source{... on PullRequest{number body mergedAt
  baseRefName headRefName baseRefOid headRefOid author{login __typename} repository{name owner{login}}
  files(first:100){…}}}}}}}}}`. Toda PR mergeada antes de `desde`, que passa nos filtros `prs` e cujo
  `cardDaPr` é este card, entra na união do entregue e na divisão do crédito (o crédito dela cai fora do
  intervalo e não aparece no relatório). Assim um `--desde` móvel não rebaixa o Peso de card que começou
  antes. PR ligada só pelo número da branch, sem citar o card no corpo, não gera referência e não é achada
  — limite documentado no doc. Contagem `prsAnteriores`.
- **Card fora do Project** (citado por PR, mas sem item no Project): oficial = entregue, sem previsto nem
  desconto; entra no relatório como qualquer card; conta `foraDoProject`.
- Oficial = previsto indeterminado ? entregue : `min(previsto, entregue)`. Card avulso: oficial = entregue.
- `dividirCredito`: para cada PR do card (as do intervalo e as anteriores), `k = soma(dimensoes(arquivos da PR)) + 1`; parte = `oficial × k / Σk`. (O
  `+1` é o da referência calibrada: evita divisão por zero e dá parte a PR só de arquivos ignorados.)
- Crédito vai para `author.login` da PR, na semana de `mergedAt` (`semanaDe`: a segunda-feira UTC da data,
  `AAAA-MM-DD`).

### Desconto de bug (R6)

Só para card do Project cujo valor de `bug.campo` contém `bug.opcao`, e nunca com `--so-entregue`. Para
cada PR do card:

1. `rest("repos/<dono>/<repo>/compare/<baseRefOid>...<headRefOid>")`. Falhou → a PR fica com a parte
   normal e conta em `blameIndisponivel` (não é código 2). O compare devolve no máximo 300 arquivos; os
   que ficarem de fora não são examinados.
2. Para cada arquivo com `status` ∈ `modified | removed | renamed | changed`, com `patch`, cujo caminho
   antigo (`previous_filename` se existir, senão `filename`) não casa `ignorar` — é esse caminho antigo que
   vai ao blame: `linhasAntigas(patch)` = números de linha
   do lado antigo de cada `-` (percorrendo os hunks `@@ -a,b +c,d @@`: espaço avança o antigo, `-` registra
   e avança, `+` não avança, `\ No newline` é pulado).
3. `PesoBlame` no `merge_base_commit.sha`: `repository(owner,name){object(oid){... on Commit{blame(path){
   ranges{startingLine endingLine commit{associatedPullRequests(first:10){nodes{number mergedAt
   baseRefName headRefName author{login}}}}}}}}}`. Falha do `PesoBlame` (inclusive timeout ou erro de
   arquivo grande) → a PR inteira fica com a parte normal e conta `blameIndisponivel`, como a falha do
   compare. Para cada linha antiga, a faixa que a contém; PR de origem = entre as associadas com `mergedAt`
   não nulo, que passam nos filtros `prs` e cujo `cardDaPr` **não** é o próprio card do bug, a de
   `mergedAt` mais antigo (linha entregue pelo mesmo card é parte da mesma entrega, não origem do bug).
   Sem nenhuma → linha não conta. Autor nulo → `ghost`.
4. Linha recente: `0 ≤ mergedAt(conserto) − mergedAt(origem) < 30 × 86 400 000 ms`. (Janela entre os dois
   merges, nunca contra hoje: o recálculo dá sempre o mesmo.)
5. Sem linha recente → parte normal. Com linhas recentes: `c` = a parte da PR; para cada autor de origem
   `a` com `n_a` linhas recentes, `−c × n_a / Σn` vai para `a` na semana do merge do conserto; quem
   conserta recebe `0` se está entre os autores de origem, senão `c`. A PR continua contando 1 PR para quem
   a abriu.
6. O desconto mexe só no crédito por pessoa (relatório). Peso, Peso previsto e Peso entregue do card não
   mudam por ele.

### `calcular`

- Sem `--gravar`: lê e calcula tudo, não escreve.
- Com `--gravar`, para cada item do Project com PR no intervalo, comparando com o valor atual do item:
  - `Peso` ← oficial, se diferente; `Peso entregue` ← entregue, se diferente.
  - `Peso previsto` ← previsto, **só** se o atual está vazio e o previsto foi determinado pelo comentário.
    Atual preenchido e diferente do calculado → não escreve, conta `previstoDivergente`.
  - Escrita: `PesoGravar` = `updateProjectV2ItemFieldValue(input:{projectId, itemId, fieldId,
    value:{number}})`.
- Item sem PR no intervalo não é tocado. Card com PR mas fora do Project conta em `foraDoProject`.
- **stdout**: uma linha JSON `{"contagens":{…}}` com `prs`, `prsDescartadas`, `cards`, `cardsAvulsos`,
  `noProject`, `foraDoProject`, `prsAnteriores`, `semSpec`, `semHistorico`, `specSemArquivos`, `previstoInvalido`, `previstoDivergente`,
  `bugs`, `prsComBugRecente`, `blameIndisponivel`, `camposCriados`, `gravados`, `iguais`, `gravar`
  (booleano). Com `--detalhe`, também `"detalhe":[{card, previsto, entregue, peso, prs:[{pr, autor,
  parte}]}]`.
- **stderr**: linhas `peso: …` só com contagens (ex.: `peso: 42 PRs em 9 janelas`, `peso: 3 gravações`).

### `relatorio`

- Mesmo cálculo de `calcular` (inclusive previsto e desconto), sem escrever no Project.
- Semanas = toda segunda-feira UTC de `semanaDe(desde)` até `semanaDe(ate)`.
- Por pessoa: `prs` = PRs de que é autor no intervalo (inclui avulsas), `peso` = créditos + descontos, por
  semana e no total; `mediaSemanal` = total ÷ número de semanas listadas (as parciais de `desde` e de
  `ate` contam como semana inteira — com `desde` numa segunda e `ate` num domingo não há parcial).
- Somas sempre com os valores exatos; arredondamento só na impressão, cada número arredondado a partir da
  sua soma exata (o total pode diferir da soma das semanas impressas em 0,1); `-0` impresso como `0`.
- `--formato md` (padrão): título `# Peso por pessoa — <desde> a <ate>`, uma tabela resumo `| Pessoa |
  PRs | Peso | PRs/semana | Peso/semana |` ordenada por peso total decrescente (empate: login), e uma
  tabela por pessoa `| Semana | PRs | Peso |`. Peso com 1 casa decimal.
- `--formato json`: `{"desde","ate","semanas":[…],"pessoas":[{"login","prs","peso","prsPorSemana",
  "pesoPorSemana","semanas":{"<segunda>":{"prs","peso"}}}]}`, peso com 2 casas.
- `--saida <arq>`: se `git -C <pasta do arquivo> rev-parse --show-toplevel` sai 0, código 2 (`--saida
  dentro de um repositório git`); pasta inexistente → código 2. Senão grava o arquivo e o stdout fica
  vazio. Sem `--saida`, o relatório vai para stdout.
- stderr: só contagens, como em `calcular`.

### Repetição em erro transitório

`github.mjs` repete a mesma chamada até 3 vezes quando o `gh` sai ≠ 0 e o stderr contém `rate limit`,
`secondary rate`, `HTTP 502`, `HTTP 503` ou `HTTP 504`, esperando 5 s, 15 s e 45 s
(`Atomics.wait` num `SharedArrayBuffer`); a variável de ambiente `PESO_ESPERA_MS`, quando definida, troca as
três esperas por esse valor (o teste usa `0`). Outras falhas: código 2 na hora.

## File Change Summary

| Arquivo | Mudança |
|---|---|
| `peso/peso.mjs` | **novo** — CLI `calcular` e `relatorio`, opções, orquestração, saída e códigos |
| `peso/regua.mjs` | **novo** — régua, escala, regras, parser da spec, patch, card da PR, crédito, semana |
| `peso/github.mjs` | **novo** — chamadas ao `gh` (GraphQL nomeado e REST), paginação, janelas, repetição |
| `peso/regras-exemplo.json` | **novo** — arquivo de regras inventado, o do doc |
| `scripts/peso-gh-falso.mjs` | **novo** — `gh` falso do teste, responde pelas operações nomeadas |
| `scripts/peso-teste.mjs` | **novo** — teste sem rede, sai 0/1 |
| `docs/peso.md` | **novo** — como rodar (local e Action), formato das regras, saídas, privacidade |
| `README.md` | `peso/` e `docs/peso.md` na `## Estrutura do repo` |
| `CLAUDE.md` | no parágrafo de testes do item 3 de `## A esteira`, depois de `gm-release-trem-teste.mjs`: mudou `peso/`, `scripts/peso-teste.mjs` ou `scripts/peso-gh-falso.mjs` → `node scripts/peso-teste.mjs`, código `1` vermelho |

Nenhum arquivo em `skills/`, `hooks/` ou `brain-mcp/`.

## Migrations & compatibilidade

Sem migration de índice nem de formato em disco do claude-brain. Os campos novos nascem no Project que o
operador indicar, só com `--gravar --criar-campos`; o motor nunca apaga campo nem item. O formato do
arquivo de regras nasce em `versao: 1`; versão diferente é recusada com código 2, o que deixa espaço para
uma `2` sem quebrar quem está na `1`.

## Rollback

Reverter a PR tira `peso/`, os scripts e o doc; nada mais depende deles neste repo. No Project onde rodou,
os três campos ficam com o último valor gravado: apagá-los é ação manual na UI do Project (o motor não
apaga, de propósito).

## Verificação pós-deploy

Obrigatória (a spec escreve dado em board). Roda na 🧪 Validação em Dev, pelo mantenedor, com o `gh` logado,
contra este repo e um arquivo de regras inventado fora de qualquer repo (`/tmp/regras.json`, cópia de
`peso/regras-exemplo.json` com camadas `skills/`, `hooks/`, `brain-mcp/`, `docs/`):

1. `node peso/peso.mjs calcular --regras /tmp/regras.json --org leonardo-amaral-3 --project 3 --desde
   2026-11-01` sai 0, stdout é uma linha JSON com `gravar: false`, `prs > 0`, e stdout+stderr não contêm
   `leonardo-amaral-3` nem `#`.
2. Com `--detalhe`, o card #74 aparece com `entregue` igual à régua rodada à mão sobre os arquivos da PR
   #92 (`gh pr view 92 --json files`), aplicando as mesmas regras.
3. `relatorio … --saida /tmp/peso.md` sai 0 e grava a tabela; `--saida ./x.md` (dentro do checkout) sai 2.
4. Num Project de teste criado para isso (dono `leonardo-amaral-3`, com um campo single-select `Tipo` que
   tenha a opção `Bug`, criado à mão antes, e 2 cards do claude-brain que têm PR mergeada),
   `calcular --gravar --criar-campos` cria os três campos e grava; a segunda rodada imprime
   `gravados: 0`. O Project de teste é apagado depois.

A reprodução do teste de 13/11 (`--so-entregue`) e a gravação no Project real são verificação do repo
privado, fora deste card.

## Plano de testes

`scripts/peso-teste.mjs`, no molde de `scripts/gm-release-trem-teste.mjs` (`afirmar`, sai 0/1, nada fora de
`tmpdir()`, pasta apagada no `exit`). Monta numa pasta temporária um shim `gh` que roda
`scripts/peso-gh-falso.mjs`, à frente do `PATH`, com `PESO_FALSO_DIR` apontando para a pasta. Os cenários
importam `regua.mjs` para os casos puros e rodam `peso.mjs` por `spawnSync` para os de ponta a ponta.

**O `gh` falso** (`scripts/peso-gh-falso.mjs`) lê `$PESO_FALSO_DIR/mundo.json`:
`{ dono:{login,tipo}, projeto:{number,id,campos:[{id,name,dataType}],itens:[{id,card,tipo,valores:{}}]},
prs:[{repo,owner,number,author,authorTipo,body,mergedAt,baseRefName,headRefName,baseRefOid,headRefOid,
files:[{path,changeType}]}], comentarios:{"<card>":[{id,body,createdAt,lastEditedAt,edicoes}]},
compare:{"<dono>/<repo>:<base>...<head>":{merge_base_commit:{sha},files:[…]}},
blame:{"<dono>/<repo>@<sha>:<caminho>":[ranges]}, referencias:{"<card>":[<pr>]}, contagemForcada:{"<AAAA-MM-DD>":n},
falhas:[{operacao, vezes, stderr}] }` (`edicoes: null` = histórico ausente; `contagemForcada` soma `n` ao
`issueCount` de toda janela que contém o dia; `falhas` faz a operação sair 1 com o `stderr` dado nas
primeiras `vezes` chamadas). Responde pelas
operações nomeadas (lê `query=` e as variáveis de `-f`/`-F`), respeita `merged:A..B`, `first`/`after`;
as mutations alteram `mundo.json`; cada chamada vira uma linha em `gh-chamadas.log`; comando fora da
superfície sai 3. Fixtures com logins `pessoa-alfa`, `pessoa-beta`, `pessoa-gama`, repo `loja`, card
`#4242`, títulos "Título Zeta" — inventados e procurados no teste de logs.

| Critério | Cenário |
|---|---|
| R2 | `escala(0..8)` = `1,1,2,3,3,5,5,8,8`; `dimensoes` em listas inventadas cobre cada ramo das quatro (camadas ≥3, 2 repos, regra `ADDED`, migração, leitura, risco com e sem dados 2, tudo ignorado → peso 1) |
| R1 | ponta a ponta: 3 cards no Project com PRs; `--gravar` grava os valores que `pesoDe` dá sobre os mesmos arquivos (o teste calcula com `regua.mjs` e compara com `mundo.json`) |
| R3 | card com previsto 5 e entregue 3 → Peso 3; card com previsto 2 e entregue 5 → Peso 2; card sem `gm:spec` → Peso = entregue e Peso previsto vazio; `gm:spec` sem caminho → `specSemArquivos` e Peso = entregue |
| R4 | comentário editado cuja primeira versão lista 1 arquivo e a atual 6 → previsto da primeira; `edicoes: null` com Peso previsto gravado 3 → oficial usa 3; sem valor → `semHistorico`; Peso previsto preenchido e diferente → não escrito, `previstoDivergente` 1; `arquivosDaSpec` sobre tabela (célula com 2 caminhos, "**novo**"), lista com ` — `, `## Execution` com 2 repos |
| R5 | card com PRs de `pessoa-alfa` (soma 3) e `pessoa-beta` (soma 1), oficial 3 → partes 2 e 1 no `relatorio --formato json` |
| R6 | card bug, conserto de `pessoa-alfa` sobre linhas de PR de `pessoa-beta` mergeada 10 dias antes → alfa recebe a parte, beta recebe −parte; o mesmo com linhas da própria alfa → alfa 0 e −parte; linhas de PR de 40 dias antes → parte normal, sem desconto; compare falhando → parte normal e `blameIndisponivel` 1; card que não é bug → nenhuma chamada `compare` no log; `linhasAntigas` sobre patch com 2 hunks |
| R7 | `relatorio` md com semanas segunda a domingo e média; `--saida` dentro de um `git init` temporário → código 2 e arquivo não criado; `--saida` em pasta temporária sem git → arquivo gravado, stdout vazio |
| R8 | stdout+stderr de `calcular` (sem `--detalhe`) e stderr de `relatorio` não contêm `pessoa-`, `loja`, `4242` nem `Zeta`; com `--detalhe`, `4242` aparece; regra com regex inválida → código 2 com `camadas[0].caminho` e sem o texto da regex |
| R9 | `calcular --gravar` duas vezes: na segunda, `gravados: 0`, nenhuma `PesoGravar` no log depois da primeira rodada, `mundo.json` idêntico |
| R10 | Project sem `Peso entregue`: `--gravar` → código 2 e nenhuma mutation no log; `--gravar --criar-campos` → `PesoCriarCampo` 1 vez e gravação; campo existente com tipo `TEXT` → código 2 |
| R11 | `--so-entregue`: Peso = entregue mesmo com previsto menor, card bug sem desconto; com `--gravar` → código 2 |
| filtros | PR com head `release/x`, PR de bot e PR com base fora de `bases` não contam; PR sem card e sem branch numerada vira avulsa: conta no relatório, não é gravada; `**Card:** loja#7` e branch `feat/7-x` ligam ao mesmo card |
| R1 (`desde` móvel) | card com PR antes de `desde` citada no corpo (via `referencias`) e outra no intervalo → entregue sobre a união das duas, igual ao de um `--desde` que cobre as duas; `prsAnteriores` 1 |
| R3/R4 (gravado) | `gm:spec` apagado com Peso previsto 2 gravado → oficial usa 2; Peso previsto gravado `2.5` → `previstoInvalido` 1, tratado como vazio, não sobrescrito |
| R6 (bordas) | `PesoBlame` falhando → parte normal e `blameIndisponivel` 1, rodada sai 0; arquivo renomeado → blame pedido pelo `previous_filename` (no log); linha de origem numa PR do próprio card do bug → não desconta; PR associada com `mergedAt` nulo e autor nulo → ignorada / `ghost` |
| card fora do Project | PR cita `loja#9`, que não está no Project → entra no relatório com oficial = entregue, não é gravada, `foraDoProject` 1 |
| busca | `contagemForcada` de 1500 num dia de uma janela de 7 → janela partida (mais de uma `PesoBusca` com intervalos menores no log) e o resultado igual ao sem forçar; 1500 numa janela de 1 dia → código 2; PR com `files.hasNextPage` → `PesoArquivos` e todos os arquivos contam; mais de 50 PRs → segunda página; PR em `desde`T00:00:00Z e em `ate`T23:59:59Z contam; autor nulo → `ghost` |
| `gh` | `falhas` com `rate limit` 1 vez e `PESO_ESPERA_MS=0` → passa na segunda, sai 0; `falhas` com stderr contendo `motor-segredo` → código 2 e `motor-segredo` ausente da saída sem `--detalhe`, presente com `--detalhe`; dono inexistente e Project inexistente → código 2 |
| regras | JSON quebrado começando por `{"motor-segredo"` → código 2, mensagem sem `motor-segredo`; `bug.campo` com tipo `TEXT` → código 2; casador sem `repos` nem `caminho` → código 2 |
| card da PR | `discard #7` não liga; `Card: https://github.com/org/loja/issues/7` liga a `org/loja#7`; `## Execution` com `` `claude-brain/` `` na linha `Repo:` não vira repo |
| argumentos | data inválida, `ate < desde`, `--criar-campos` sem `--gravar`, `--saida` em `calcular` → código 2 |

## Technical Decisions

- **Motor em `peso/`, fora de `scripts/`.** `scripts/` guarda testes e ferramentas do próprio repo; o motor
  é uma ferramenta que outro repo executa (o Action privado faz checkout deste e roda `node
  peso/peso.mjs`). Não entra no `sync`/`install`: não é skill nem hook.
- **`gh api` em vez de `fetch` com token.** O `gh` já lê `GH_TOKEN`, serve ao token de App no Action e ao
  login local, e o teste usa o padrão de `gh` falso do repo. (#3682)
- **`gh` falso próprio**, não `scripts/gh-falso.mjs`: aquele tem a superfície exata do `frente.mjs` e sai 3
  fora dela; estendê-lo acoplaria dois testes. (#3682)
- **PRs pela busca do dono, não pela timeline do card**: cobre PR sem card e o fallback da branch, como a
  referência, e o relatório por pessoa precisa de todas as PRs. (#3682)
- **Previsto = primeira versão do `gm:spec`**: o `/gm-spec` publica o comentário depois do G2, então a
  primeira versão é a aprovada; medido que o histórico guarda o corpo inteiro. Com histórico, o calculado
  vale para o oficial mesmo que o campo gravado divirja (só acontece se as regras mudarem); o campo não é
  sobrescrito e a divergência aparece na contagem. (#3680)
- **Ninguém confirma o previsto à parte** (questão 3 da proposta #1843): a aprovação do G2 já o fixa. (#3678)
- **Desconto de bug**: a regra concilia o resumo da decisão no argumento da sessão com o texto de 13/11 ("bug em código mais
  antigo, ou de outra pessoa, rende peso normal para quem conserta"); a janela é entre merges para o
  recálculo ser idempotente; "qualquer linha recente" decide a PR inteira, sem fração por linhas. (#3681)
- **`+1` no crédito**: o da referência calibrada. (#3682)
- **`--so-entregue`**: existe para o repo privado reproduzir o teste de 13/11 (só entregue, sem desconto);
  proibido com `--gravar` para nunca gravar um Peso que ignora o previsto. (#3679)
- **JSON nas regras**: sem dependência; `versao` para evoluir.
- **Erros de regra sem o valor** e **erro de `gh` sem o stderr** por padrão: o arquivo de regras real e as
  mensagens do `gh` citam nomes de repo, e os logs do Action precisam ficar sem eles.

## Coding Standards

- Node `.mjs`, ESM, só módulos `node:*`, sem dependência nova. Nomes e comentários em pt-BR, como os
  scripts do repo.
- Funções puras em `regua.mjs`; I/O só em `github.mjs` e `peso.mjs`.
- Nenhum login, título ou número em `console.error`/stdout fora dos caminhos de `--detalhe` e da saída do
  `relatorio`.
- Nada além do especificado: sem cache em disco, sem agendamento, sem mexer em `skills/gm-*`.
- Nenhum dado real em fixture, exemplo ou doc: só os nomes inventados acima.
