# Peso por card

Um comando Node, sem dependências, que calcula o **peso** de cada card de um Project do GitHub pelos
arquivos que as PRs dele mexeram, divide o crédito entre os autores das PRs e grava o resultado no Project
ou imprime um relatório por pessoa. Nenhuma IA entra na conta: a régua são fórmulas sobre a lista de
arquivos, e o que cada caminho significa vem de um **arquivo de regras** que você escreve.

O motor mora em `peso/` e **roda do checkout deste repo**. `sync` e `install` não copiam essa pasta: ela
não é skill nem hook, então não existe cópia instalada para ficar velha.

## Como rodar

Requisitos: Node (testado na v26) e o `gh`. O motor fala com o GitHub só por `gh api`, e o `gh` usa o token
do ambiente quando há um.

**Local.** Com o `gh` logado (o token precisa ler o Project e, com `--gravar`, escrever nele: escopo
`project`):

```
node peso/peso.mjs calcular --regras minhas-regras.json --org <dono> --project <n> --desde 2026-11-01
```

**Num Action.** Faça checkout deste repo, mantenha o arquivo de regras num repo privado seu (ele costuma
citar nomes de repo e de pasta) e exporte `GH_TOKEN` com o token de uma GitHub App com acesso de leitura às
PRs e de leitura e escrita ao Project. Não há horário embutido: o agendamento é do workflow, e cada disparo
recalcula tudo.

```
GH_TOKEN=<token da App> node peso/peso.mjs calcular --regras regras.json --org <dono> --project <n> \
  --desde 2026-11-01 --gravar
```

### Subcomandos e opções

```
node peso/peso.mjs calcular  --regras <arq> --org <dono> --project <n> --desde <AAAA-MM-DD>
                             [--ate <AAAA-MM-DD>] [--gravar] [--criar-campos] [--so-entregue] [--detalhe]
                             [--paralelo <n>]
node peso/peso.mjs relatorio --regras <arq> --org <dono> --project <n> --desde <AAAA-MM-DD>
                             [--ate <AAAA-MM-DD>] [--saida <arq>] [--formato md|json] [--so-entregue]
                             [--paralelo <n>]
```

- `--org`: login do dono do Project, usuário ou organização.
- `--project`: número do Project, inteiro maior ou igual a 1.
- `--desde` e `--ate`: datas UTC inclusivas (`desde` às 00:00:00, `ate` às 23:59:59.999). `--ate` padrão é
  hoje (UTC). Formato inválido, data impossível ou `ate` antes de `desde` saem com código 2.
- `--gravar`: escreve no Project. Sem ela, `calcular` só lê e imprime contagens.
- `--criar-campos`: cria no Project os campos numéricos que faltarem. Só vale junto de `--gravar`.
- `--so-entregue`: ignora o previsto e o desconto de bug (Peso = entregue). Serve para reproduzir uma
  calibração sem a regra do G2. Recusada junto de `--gravar`, para nunca gravar um Peso que ignora o
  previsto.
- `--detalhe` (só `calcular`): imprime o detalhe por card. Ver [Privacidade dos logs](#privacidade-dos-logs).
- `--saida` e `--formato` (só `relatorio`): arquivo de saída e `md` (padrão) ou `json`.
- `--paralelo <n>` (os dois subcomandos): quantas chamadas `gh` rodam ao mesmo tempo. Inteiro de 1 a 16,
  padrão 6; outro valor sai com código 2. Ver [Desempenho](#desempenho).
- Opção de outro subcomando, repetida, sem valor ou desconhecida: código 2.

**Códigos de saída.** `0` terminou. `2` erro de uso: argumento, arquivo de regras, `gh` ausente ou falhando,
Project ou campo não encontrado, campo com tipo errado, `--saida` dentro de um repositório git. Qualquer
outro código é falha do script.

## O que o motor calcula

1. **Entregue.** A régua sobre a união dos arquivos das PRs mergeadas do card.
2. **Previsto.** A régua sobre os arquivos do `## File Change Summary` da **primeira** versão do comentário
   `<!-- gm:spec -->` do card (a aprovada no G2), lida do histórico de edição do comentário. Sem versão
   legível (card sem `gm:spec`, spec sem arquivos, histórico ausente), vale o número que já estiver gravado
   em **Peso previsto**; sem ele, o previsto é indeterminado.
   - **Fase de épico.** Card sem `gm:spec` próprio e com um comentário `<!-- gm:spec-ref -->` (o mais
     antigo) segue a referência: um link de issue (`https://github.com/<dono>/<repo>/issues/<n>`, o
     primeiro do comentário) ou um `#n` (do repo do próprio card). O previsto sai do `gm:spec` daquele
     card, pela mesma regra de primeira versão. Só **um salto**: o `gm:spec-ref` do card apontado nunca é
     seguido, e o `gm:spec` próprio sempre vence. Referência que não aponta para nada, ou para card sem
     `gm:spec`, conta como card sem spec.
3. **Oficial.** O **menor** entre previsto e entregue; previsto indeterminado → o entregue.
4. **Crédito.** O oficial é dividido entre as PRs do card na proporção de `soma das dimensões da PR + 1`,
   e cada parte vai para o autor da PR (não para o responsável do card).
5. **Bug recente.** Em card cujo campo de tipo marca bug, a parte de uma PR que altera ou apaga linhas
   entregues por outra PR **menos de 30 dias antes** do merge do conserto vira desconto para os autores
   dessas linhas, na proporção das linhas de cada um; quem conserta fica com 0 se também for autor de
   alguma linha recente. Código com 30 dias ou mais rende a parte normal. A janela é entre os dois merges,
   nunca contra a data de hoje, para o recálculo dar sempre o mesmo. O desconto mexe só no crédito por
   pessoa, não nos três campos do card.

### A régua

Quatro dimensões de 0 a 2, calculadas sobre os arquivos que **não** casam `ignorar`:

| Dimensão | 0 | 1 | 2 |
|---|---|---|---|
| superfície | até 1 camada | 2 camadas | 3 ou mais camadas, ou mais de um repo |
| regra de negócio | nenhum arquivo da classe | algum arquivo da classe | algum arquivo da classe é novo |
| dados | nada | algum arquivo de `leituraDeDado` | algum arquivo de `migracao` |
| risco | nenhum arquivo de `risco` | algum arquivo de `risco` | `risco` junto de `migracao` |

A soma (0 a 8) vira peso: 0 ou 1 → **1**, 2 → **2**, 3 ou 4 → **3**, 5 ou 6 → **5**, 7 ou 8 → **8**. Não
existe 13. Lista vazia, ou só de arquivos ignorados, pesa 1.

## Arquivo de regras

JSON, `versao: 1`. É aqui, e só aqui, que se diz o que é teste, o que é camada, o que é regra de negócio.
O exemplo abaixo é inventado e acompanha o repo em `peso/regras-exemplo.json`:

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
| `prs.ignorarBots` | booleano | não (padrão `true`) | descarta PR de autor `Bot` ou login terminado em `[bot]` |
| `bug.campo` / `bug.opcao` | texto | sim | o card é bug quando o valor do campo single-select `campo` contém `opcao` (sem caixa) |
| `repoDosCards` | objeto repo → repo | não | por repo de PR, o repo onde ficam os cards dela; ver abaixo |
| `camadas` | lista de `{nome, …casador}` | sim | a primeira que casa dá a camada do arquivo; `{repo}` em `nome` vira o nome do repo |
| `regraDeNegocio`, `migracao`, `leituraDeDado`, `risco` | lista de casadores | sim (pode ser `[]`) | o arquivo é da classe se casa qualquer um |

**Casador:** `{ "repos"?: [nomes], "caminho"?: regex, "exceto"?: regex }`, com ao menos `repos` ou
`caminho`. Casa quando o arquivo é de um dos `repos` (comparação exata, sem caixa; sem `repos`, qualquer
repo) **e** o caminho casa `caminho` (sem `caminho`, qualquer um) **e** o caminho não casa `exceto`.

**`repoDosCards`.** Para quando as PRs de um repo apontam para cards que vivem em outro, por exemplo
`{"satelite-a": "loja"}`: uma PR de `satelite-a` com `Card: #7`, ou sem card citado e com branch `feat/7-…`,
é ligada ao card `loja#7`, do mesmo dono da PR. Três regras:

- Repo sem entrada no mapa (ou a chave ausente) liga ao repo da própria PR, como sempre.
- Card citado com repo explícito (`Card: satelite-a#7`, `Card: <dono>/satelite-a#7` ou o link da issue)
  **nunca** é reescrito.
- Chaves e valores são nomes de repo (`^[\w.-]+$`); duas chaves que só diferem em caixa, ou um valor que não
  seja texto, saem com código 2 (a mensagem não cita os nomes).

Toda regex é compilada sem distinguir caixa. Arquivo que não é JSON, chave desconhecida no topo, versão
diferente de `1`, regex inválida ou casador sem `repos` nem `caminho` saem com código 2 e uma mensagem que
cita o caminho da chave (`camadas[1].caminho`), nunca o valor.

## O que sai

**No Project (`calcular --gravar`).** Os campos numéricos `Peso`, `Peso entregue` e `Peso previsto` (nomes
fixos), de cada card do Project com ao menos uma PR mergeada no intervalo:

- `Peso` e `Peso entregue` recebem o valor calculado quando ele difere do atual.
- `Peso previsto` só é escrito quando está vazio e o previsto veio do comentário `gm:spec`. **Valor já
  preenchido nunca é sobrescrito**; se diferir do calculado, só entra na contagem `previstoDivergente`.
- Quatro contagens novas, só no JSON de `contagens` (números, nunca nomes): `itensIlegiveis` (itens do
  Project ignorados por erro parcial, mais cards marcados ilegíveis), `specDoPai` (cards cujo previsto saiu
  do `gm:spec` de outro card pelo `gm:spec-ref`), `prsEntreRepos` (PRs ligadas a um card pelo
  `repoDosCards`; não conta as anteriores a `--desde`) e `chamadasGh` (chamadas `gh` feitas até o fim da
  leitura, atualizada depois de gravar).
- Campo que falta: sem `--criar-campos`, `--gravar` para com código 2 antes de qualquer escrita; com ela, o
  motor cria o campo numérico e segue. Campo existente com tipo diferente de número também dá código 2.
- Card sem PR no intervalo não é tocado. O motor não apaga campo nem item.

**Relatório (`relatorio`).** Por pessoa e por semana (segunda a domingo, UTC), no intervalo `--desde` a
`--ate`: PRs e peso (créditos e descontos), mais o total e a média por semana. Em `md`, uma tabela resumo
ordenada por peso total e uma tabela por pessoa; em `json`, a mesma coisa estruturada. Vai para o stdout ou
para o arquivo de `--saida`. **`--saida` dentro de qualquer repositório git é recusada** (código 2): o
relatório tem nome de pessoa e não deve ser commitado por acidente.

## Privacidade dos logs

Pensado para rodar em Action, onde o log fica visível. Sem `--detalhe`, nada que o motor escreve em stderr, e
nada que `calcular` escreve em stdout, contém login, título ou número de card ou de PR: só contagens
(`{"contagens":{…}}` no stdout, linhas `peso: …` no stderr). O erro de `gh` sai como `peso: gh falhou
(código <c>) em <operação>`, sem o stderr dele, que pode citar nome de repo. `--detalhe` é para uso local:
acrescenta o detalhe por card e o stderr do `gh`.

## Idempotência

O motor não guarda estado. Cada disparo relê o intervalo inteiro e recalcula; rodar `calcular --gravar`
duas vezes seguidas sobre o mesmo estado faz zero escritas na segunda (`gravados: 0`) e deixa o Project
igual. Para um `--desde` móvel não rebaixar o peso de card que começou antes dele, o motor também busca as
PRs anteriores a `desde` que citam o card no corpo e as soma ao entregue.

## Limites

- PR ligada ao card **só pela branch** (`feat/<n>-…`), sem citar o card no corpo, não é achada como PR
  anterior a `--desde`. Para entrar na conta, ela precisa estar no intervalo ou citar `Card: #n`.
- O `compare` do GitHub devolve no máximo 300 arquivos por PR; os que ficarem de fora não entram no
  desconto de bug. Se o compare ou o blame falhar, a PR fica com a parte normal e a contagem
  `blameIndisponivel` sobe.
- O motor nunca apaga campo, item nem valor: desfazer é manual, na interface do Project.
- A busca de PRs aceita no máximo 1000 resultados por janela; o motor parte a janela até um dia, e um dia
  com mais de 1000 PRs sai com código 2.
- **Erro parcial do GraphQL.** Quando o `gh` sai 1 trazendo `data` e `errors`, o motor segue só se todo erro
  cair num item que ele sabe isolar (um item do Project que o token não lê, ou um card numa leitura por
  card), e conta esses itens em `itensIlegiveis`. O card cuja leitura veio parcial **não é gravado**; só o
  `NOT_FOUND` do card apontado pelo `gm:spec-ref` vale como card sem spec. Qualquer outro erro parcial
  (busca, arquivos, dono, Project, mutation, erro sem `path`) sai com código 2.
- PR de repo satélite que cita só `#n` não aparece na timeline do card de outro repo, então não é achada como
  PR anterior a `--desde`: para entrar na conta, ela precisa estar no intervalo.
- As escritas rodam uma de cada vez, com pausa entre elas (padrão 1 s): uma rodada com muitas gravações é
  mais lenta de propósito, para não bater no limite secundário do GitHub.

## Desempenho

Meta: ler uma janela de cerca de 800 PRs em até 5 minutos. Três coisas a sustentam:

- **Paralelo.** As chamadas `gh` são assíncronas, no máximo `--paralelo` ao mesmo tempo (padrão 6).
- **Lotes.** Comentários, edições e referências de vários cards vão numa só query, com um alias por card.
- **Menos trabalho.** PR mergeada antes de `--desde` não passa por `compare` nem `blame`. Erro com `timeout`,
  `timed out` ou `Something went wrong`, e `gh` morto pelo timeout local, são repetidos como os demais
  transitórios.

A pausa entre escritas é de 1 s por padrão. Duas variáveis de ambiente existem para os testes e servem para
ajuste: `PESO_ESPERA_MS` troca as esperas entre tentativas (5, 15 e 45 s) por um valor fixo, e
`PESO_PAUSA_ESCRITA_MS` troca a pausa entre escritas. A medição é com o `gh` falso (contagem de chamadas e
latência simulada), nunca com a rede; o tempo de ponta a ponta se confere numa rodada real.
