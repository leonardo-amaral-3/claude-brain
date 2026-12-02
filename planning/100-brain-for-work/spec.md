# Brain for Work: núcleo genérico, pack de domínio só de dados e empacotamento — Spec

## References
- Card: [#100](https://github.com/leonardo-amaral-3/claude-brain/issues/100) — repo `leonardo-amaral-3/claude-brain` (épico; fases em `## Fases`)
- PRD: não há. A proposta aprovada no G1 é https://claude.ai/artifact/GMef9cpB8LEQZvtrgxhjdV.
- Decisões que não se reabrem (cofre): #3821 (núcleo + preset `gm-github` + pack só de dados + config de workspace, distribuídos como plugins), #3822 (MIT no nome do Leonardo, histórico reescrito, inglês primeiro com pt-BR ao lado, `gm-*` como preset oficial na v0.2), #3828 (nome Brain for Work; repo, org e npm `brain-for-work`; MCP e CLI continuam `brain`), #3832 (o que fica com o Leonardo).
- Decisões desta spec (cofre, escopo `claude-brain#100`): #3833 e #3834 (medições), #3835 (recorte), #3836 (resolvedor), #3837 (política nas skills), #3838 e #3841 (destino dos dados; a #3841 emenda a #3838), #3839 (empacotamento e nome MCP), #3840 (critério 1 e `planning/`).
- Insumo: parecer estratégico independente de 02/12/2026 (arquivo local do mantenedor, fora do repo). As divergências estão em `## Technical Decisions` › *Onde esta spec diverge do parecer*.

## Execution
- Repo: `leonardo-amaral-3/claude-brain` (working dir `claude-brain/` no workspace)
- Base branch: `dev`
- Feature branch: uma por fase, `feat/<n da fase>-<slug>`, com a linha `Branch:` do `gm:spec-ref` de cada sub-issue. O épico não tem branch própria.
- Esta spec e `planning/100-brain-for-work/spec.md` entram no primeiro commit da F1. O `sensibilidade.json` desta pasta **não** entra em commit (a chave de categoria dele é de domínio). Sem ele, o `--consultar` responde "sem registro", ou seja, sensível, que é o veredito verdadeiro desta spec. Cada fase grava as suas tasks em `planning/100-brain-for-work/tasks/f<k>/`. Emendas à spec durante a janela paralela vão para `planning/100-brain-for-work/emendas/f<k>.md` e para o comentário `gm:spec`; o `spec.md` só é reescrito pela F1 (dona dele na partição) ou depois que a janela paralela fechar.
- Marcadores desta spec, para nenhum nome do consumidor privado entrar no repo público: `<WS>` = o `prefixo` do workspace de `~/.claude/brain-workspaces.json` que não é `pessoal`; `<ID>` = o `nome` desse workspace, que é também o `id` do pack privado; `<INSTALACAO>` = a pasta da instalação do MCP (dois níveis acima de `mcpServers.brain.args[0]` em `~/.claude.json`, como faz `sync.sh:73-80`); `<categoria do pack>` = a categoria sensível de domínio de `sensivel.mjs:29`. Corpo de PR, comentário de card e arquivo novo do repo usam só os marcadores.

## Fases

| Fase | Card | Pontos | Pronto quando… | Rota | Bloqueio |
|---|---|---|---|---|---|
| F1 Referência, resolvedor e pack | [#101](https://github.com/leonardo-amaral-3/claude-brain/issues/101) | 1, 2 | MCP e hooks leem a config efetiva única. Com o pack privado declarado, busca e descrições das tools ficam idênticas à referência congelada. | Completa | — |
| F2 Política nas skills e no portão de spec sensível | [#102](https://github.com/leonardo-amaral-3/claude-brain/issues/102) | 2 | Severidade, janelas, evidências, fluxo crítico e categorias sensíveis vêm da política efetiva. Spec antiga sensível continua sensível, com a mesma `linha`. | Completa | F1 |
| F3 Destino dos dados | [#103](https://github.com/leonardo-amaral-3/claude-brain/issues/103) | 2 | O `lembrar` publica só no alvo qualificado e permitido. Os espelhos saem de um diretório de dados configurável. | Completa | F1 |
| F4 Golden sintético e eval entre artefatos | [#104](https://github.com/leonardo-amaral-3/claude-brain/issues/104) | 3 | Há um workspace fictício com golden público, e o eval compara dois artefatos sem depender do git do checkout. | Curta | — |
| F5 Monorepo, plugins, npm e docs | [#105](https://github.com/leonardo-amaral-3/claude-brain/issues/105) | 3 | O repo tem a estrutura alvo, os plugins `brain` e `gm`, o pacote npm instalável e docs EN + pt-BR. A varredura de domínio sai limpa. | Completa | F2, F3, F4 |
| F6 Lançamento | [#106](https://github.com/leonardo-amaral-3/claude-brain/issues/106) | 3 | Histórico reescrito, org e repos criados, npm e marketplace publicados, instalação viva migrada. | Curta | Leonardo |
| F7 Canário | [#107](https://github.com/leonardo-amaral-3/claude-brain/issues/107) | 4 | Um dev e um repo do consumidor privado fecham um ciclo real de entrega na versão publicada, com volta ensaiada. | Curta | Leonardo |
| F8 Adoção externa | [#108](https://github.com/leonardo-amaral-3/claude-brain/issues/108) | 5 | Um time de outro domínio recupera uma decisão com PR e arquivo ligados, partindo só do quickstart. | Curta | Leonardo |

Partição de arquivos: cada arquivo do repo pertence a **uma** fase entre as que podem rodar ao mesmo tempo. F1 e F4 rodam juntas; depois F2, F3 e o que restar da F4. A F5 vem sozinha e pode tocar qualquer arquivo.

| Fase | Arquivos (só ela os toca enquanto houver fase paralela) |
|---|---|
| F1 | `hooks/config-efetiva.cjs` (novo), `brain-mcp/src/config-efetiva.cjs` (novo), `brain-mcp/src/config.ts`, `brain-mcp/src/search.ts`, `brain-mcp/src/tools.ts`, `brain-mcp/src/descricoes.ts` (novo), `brain-mcp/tsconfig.json`, `hooks/brain-config.js`, `sync.sh`, `sync.ps1`, `packs/exemplo-comercio/pack.json` (novo), `docs/pack.md` (novo), `scripts/config-efetiva-teste.mjs` (novo), `scripts/fixtures/config-legado/**` (novo), `brain-mcp/scripts/injecao.mjs`, `brain-mcp/scripts/jev.mjs`, `brain-mcp/scripts/telemetria.mjs`, `CLAUDE.md`, `planning/100-brain-for-work/spec.md`, `planning/100-brain-for-work/{tasks,emendas}/f1/**` |
| F2 | `skills/_comum/opcionais.md`, `skills/gm-triage/SKILL.md`, `skills/gm-hotfix/SKILL.md`, `skills/gm-card/SKILL.md`, `skills/gm-release/SKILL.md`, `skills/gm-implement/SKILL.md`, `skills/gm-spec/SKILL.md`, `skills/gm-spec/sensivel.mjs`, `scripts/gm-spec-sensivel-teste.mjs`, `scripts/gm-ship-merge-teste.mjs`, `scripts/politica-teste.mjs` (novo), `docs/esteira-gm.md`, `templates/CLAUDE.example.md`, `CLAUDE.md` (só as linhas de portão da F2), `planning/100-brain-for-work/{tasks,emendas}/f2/**` |
| F3 | `brain-mcp/src/memoria.ts`, `brain-mcp/src/index.ts`, `brain-mcp/src/grafo.ts`, `brain-mcp/src/githubSync.ts`, `brain-mcp/src/tools.ts`, `brain-mcp/src/descricoes.ts`, `brain-mcp/src/config.ts`, `brain-mcp/src/cli.ts`, `brain-mcp/scripts/memoria-teste.mjs` (novo), `planning/100-brain-for-work/{tasks,emendas}/f3/**` |
| F4 | `examples/loja-exemplo/**` (novo), `brain-mcp/scripts/eval.mjs`, `brain-mcp/scripts/artefato.mjs` (novo), `brain-mcp/scripts/eval-exemplo.mjs` (novo), `brain-mcp/scripts/golden-exemplo.json` (novo), `brain-mcp/scripts/smoke.mjs`, `brain-mcp/scripts/concorrencia.mjs`, `brain-mcp/package.json`, `brain-mcp/README.md`, `planning/100-brain-for-work/{tasks,emendas}/f4/**` |

F3 toca `tools.ts`, `descricoes.ts` e `config.ts`, que também são da F1. Por isso a F3 espera a F1 fechar (`Bloqueado`), e então não há paralelo nesses arquivos. F2 e F3 não dividem arquivo. A F4 não toca `brain-mcp/src/` nem `CLAUDE.md`. Fora do repo, a F1 escreve o pack privado e a referência congelada (ver F1). Nenhuma fase escreve na instalação: `sync.sh push` e `npm run build` na instalação são do Leonardo, na Validação em dev.

## Requisitos & critérios de aceite

Critérios do card (épico): **E1.** Nenhum arquivo do repo público cita o consumidor privado, a empresa, a categoria de domínio ou o sistema do governo que o pack privado descreve, fora de exemplos marcados como tal. **E2.** No golden privado, `nDCG@5` não cai e os casos críticos se mantêm em cada fase (nesta spec, "casos críticos se mantêm" quer dizer: a comparação imprime "Nenhum caso mudou de posição.", porque o golden não marca casos críticos); triagem, S1 e spec sensível se comportam igual com o pack privado. **E3.** Um time de outro domínio recupera uma decisão com o PR e o arquivo ligados, partindo só do quickstart.

Requisitos verificáveis, por fase. Cada um diz o que o prova em `## Plano de testes`.

**F1**
- **R1.1 — Referência congelada.** Dada a instalação viva desta máquina, quando a task 1 roda, então existe `<WS>/claude/brain-referencia/<AAAA-MM-DD>/` com: `origem.txt` (cópia de `~/.claude/brain-sync-origem.txt`, `git rev-parse origin/dev` e `sha256sum` de cada arquivo de `<instalação>/dist/`); cópias de `brain.config.json` e `brain-workspaces.json`; `hooks.json` (o bloco `hooks` de `~/.claude/settings.json`); `brain.db` (snapshot por `VACUUM INTO`, com a fonte aberta em `readOnly`); `decisoes.sha256` (`sha256sum` de cada arquivo da primeira raiz `decisao`); `tools-list.json` (resposta de `tools/list` e `instructions` do `initialize`, do `dist/` da instalação contra o snapshot, com `BRAIN_SOMENTE_CONSULTA=1`); `sinonimos.json` (o `SINONIMOS` embutido de `brain-mcp/src/search.ts` em `origin/dev` somado ao `sinonimos` do config, normalizados como em `registrarSinonimos` (`search.ts:70-75`)); `eval.txt` (saída do `node scripts/eval.mjs` da instalação contra o snapshot); `consultar.jsonl` (uma linha para cada uma das cinco specs `planning/{66-telemetria,74-jev-t4-tmp,78-esteira-paralela,96-peso-por-card,98-peso-entre-repos-e-rapido}/spec.md`: caminho e a saída de `sensivel.mjs --consultar`; a pasta `100-brain-for-work` fica de fora, porque o sha dela muda a cada emenda); `termos.txt` (a lista de termos de domínio, um por linha, nas classes de R5.7) e `ocorrencias.txt` (saída de `git grep -n -i -F -f termos.txt` no `HEAD`, a medição de partida do E1); `buscas.jsonl` (top-5 de `search_context`, com caminhos, para as 10 primeiras consultas de `golden.json`, na ordem do arquivo, gravadas também em `buscas.txt`); e `blocos/`, com duas subpastas: `linhas/<skill>-<linha>.txt` (cada linha de R2.1, inteira, como está em `origin/dev`) e `dados/<skill>-<linha>.txt`, só para `gm-triage:144,145,146,148,150,161` e `gm-hotfix:75,76`: o trecho exato da linha que o marcador da F2 substitui. Em `gm-hotfix:75` é o texto entre `- ` e `; ou`; em `gm-hotfix:76`, o texto depois de `- `. Nas outras trocas, o texto de domínio era paráfrase do critério e passa a ser o critério canônico da política; a equivalência delas é a da Validação em dev (triagem real). Nada disso entra no repo.
- **R1.2 — Pack privado.** Existe `<WS>/claude/packs/<ID>/pack.json`, válido pelo `validar-pack`, com `id` `<ID>` e `version` `1.0.0`. Ele carrega, ao pé da letra, os sinônimos de domínio removidos de `search.ts`, os exemplos de `tools.ts:113,118,505-511` e a política de domínio que a F2 tira das skills (R2.1). Nada dele entra no repo.
- **R1.3 — Resolvedor único.** Dado o mesmo par de arquivos (`brain.config.json`, `brain-workspaces.json`), MCP, hooks e scripts obtêm a mesma config efetiva, porque todos chamam `config-efetiva.cjs`. As duas cópias são idênticas byte a byte.
- **R1.4 — Compatibilidade.** Dado um `brain.config.json` e um `brain-workspaces.json` sem nenhuma chave nova, quando o MCP sobe e os hooks rodam, então nada falha e nenhuma chave nova é exigida. O briefing e o contexto por prompt continuam iguais. O MCP responde com o vocabulário genérico (padrão + preset). Os exemplos que `install.sh:73,87` e `install.ps1:92,104` copiam (`brain.config.example.json`, `templates/brain-workspaces.example.json`) continuam sem chave `pack` ativa.
- **R1.5 — Equivalência com o pack.** Dado o config vivo mais a chave `pack` apontando para o pack privado, quando a F1 compara contra `origin/dev`: (a) o conjunto de sinônimos efetivo é igual, como mapa de conjuntos, a `sinonimos.json`; (b) as descrições e `instructions` das 8 tools são iguais byte a byte às de `tools-list.json`; (c) `npm run eval -- --base origin/dev` sai `0`, com delta `+0.000` e "Nenhum caso mudou de posição."
- **R1.6 — Pack só de dados.** Pack com chave fora do esquema, tipo errado, `id` ou `version` fora do formato, categoria sensível com id de categoria do preset, ou chave `escrita` → `validar-pack` sai `1` com a lista de erros, e o MCP com esse pack declarado não sobe (mensagem no stderr, como as variáveis indefinida e malformada de `config.ts:72-73,79-80`).
- **R1.7 — Fronteira de workspace.** `doCwd` casa `~/pessoal` com `~/pessoal` e com `~/pessoal/x`, mas não com `~/pessoal-x`.
- **R1.8 — `mostrar`.** `node hooks/config-efetiva.cjs mostrar --cwd <dir>` lista cada valor efetivo com a camada de onde veio, o pack (`id@version` e caminho), o banco, a pasta de decisões e os alvos de escrita externa. Não imprime variável de ambiente nem credencial.

**F2**
- **R2.1 — Política nas skills.** Nenhuma das seis skills (`gm-triage`, `gm-hotfix`, `gm-card`, `gm-release`, `gm-implement`, `gm-spec`) traz critério de severidade, calendário, evidência, fluxo crítico ou categoria de domínio no próprio texto. Os trechos que saem (os de `origin/dev`): `gm-triage/SKILL.md:69,144,148,150,152,161,170`, `gm-hotfix/SKILL.md:3,67,75-76,102,105-106,122`, `gm-card/SKILL.md:59,113,119,138`, `gm-implement/SKILL.md:167`, `gm-release/SKILL.md:72,155,163,177,261`, `gm-spec/SKILL.md:176,205-206,213`. As linhas 59/67/69/72 ("não assuma o board de <consumidor>") viram "não assuma o board de outro workspace", e a 152 ("Módulo") passa a ler as opções do campo `Módulo` na seção `## Board`. O resto vira marcador da política (`### Implementation Details` › F2).
- **R2.2 — Mesma triagem com o pack.** Com o pack privado, a saída de `config-efetiva.cjs politica --cwd <WS>` contém, ao pé da letra, cada arquivo de `blocos/dados/` (critério de S1 com o complemento, S2, S3, calendário, prazos externos, evidências e os dois critérios do trilho expedite).
- **R2.3 — Categorias pela política.** Sem pack, as categorias são `dado`, `deploy`, `migration`, com as perguntas atuais de `sensivel.mjs:33-37`. Com o pack privado são quatro, na ordem `dado, <categoria do pack>, deploy, migration`, com a pergunta do pack igual à atual.
- **R2.4 — Spec antiga continua sensível.** Para cada linha de `consultar.jsonl`, `sensivel.mjs --consultar` depois da F2 devolve o mesmo `sensivel`, `motivo` e `linha`, em qualquer workspace e com ou sem pack.
- **R2.5 — Versão da política no registro.** Cada rodada nova de `sensibilidade.json` grava `politica: {preset, pack, categorias}`. A `uniao` passa a ser a união por categoria de todas as rodadas, e categoria que aparece numa rodada antiga nunca sai.
- **R2.6 — Sem Jev, igual.** Sem cliente, sem chave ou sem opt-in, cada categoria efetiva leva `jev-indisponivel`. Com o pack privado, a `linha` é `Spec sensível: sim — Jev indisponível (as quatro)`, idêntica à de hoje.

**F3**
- **R3.1 — Alvo qualificado só com opt-in.** `lembrar` com escopo `owner/repo#n` publica em `owner/repo` se, e só se, ele estiver em `escrita.comentarioNoCard`. Com escopo `repo#n`, publica no único repo dessa lista com esse nome curto. Sem a chave, as formas qualificadas **não publicam** (como hoje: `memoria.ts:127-128` só aceita número puro). Medido no cofre vivo: há centenas de decisões com escopo `repo#n`, inclusive do repo público; publicá-las sem opt-in seria vazamento novo.
- **R3.2 — Opt-in.** A lista é `escrita.comentarioNoCard`. `escrita` presente sem `comentarioNoCard` = `[]` (nunca publica). `escrita` ausente = config legada.
- **R3.3 — Número puro.** Com `escrita` ausente (legado), `n`/`#n` publica só se exatamente um repo de `github.repos` tem o card. Com dois ou mais, não publica, e a resposta da tool diz `Não publicada: escopo ambíguo — use owner/repo#n (candidatos: …)`. Com `escrita` presente, número puro nunca publica.
- **R3.4 — Resposta da tool.** O texto do `lembrar` ganha uma linha `Publicada em owner/repo#n` ou `Não publicada: <motivo>`.
- **R3.5 — Grafo qualificado.** `grafo.resolver("owner/repo#n")` e `resolver("repo#n")` devolvem só `card:repo#n` e `pr:repo#n`. O `lembrar` liga a decisão só a esses.
- **R3.6 — Diretório de dados.** Os espelhos (`git`, `github`) e a busca do card no espelho usam `BRAIN_DATA` → `dados` do config → `<packageRoot>/data`, nessa ordem. Sem as duas, o caminho é o de hoje.
- **R3.7 — `read_doc` canônico.** `read_doc` resolve `realpath` antes de checar se o caminho está sob uma raiz. Um link simbólico para fora das raízes é recusado como hoje um caminho de fora.

**F4**
- **R4.1 — Workspace fictício.** `examples/loja-exemplo/` tem planning (2 features com spec e tasks), 6 decisões, um espelho GitHub estático (6 cards e 4 PRs no formato de `data/github/docs/<repo>/{cards,prs}/<n>.md`), código (≥ 8 arquivos TS) e um mapa. Uma das decisões responde "por que o cancelamento de um pedido exige revisão?", ligada a um card, um PR e um arquivo.
- **R4.2 — Golden público.** `golden-exemplo.json` tem ≥ 20 casos no formato de `golden.json` (`q, filtros, esperado, tipo, estilo, origem`), com ≥ 2 negativos. `npm run eval:exemplo` monta um índice novo em pasta temporária e roda o eval; depois confere, por uma chamada direta a `search_context`, que a pergunta-demo traz a decisão esperada no rank 1. Sai `0` só com as duas coisas; rank diferente de 1 sai `1`.
- **R4.3 — Eval entre artefatos.** `node scripts/eval.mjs --base-artefato <dir> [--head-artefato <dir>] [--config-base <f>] [--config-head <f>]` compara dois artefatos contra o mesmo snapshot, com os mesmos códigos `0/1/2`. Não usa git.
- **R4.4 — Artefato de referência.** `node scripts/artefato.mjs --ref <ref> --repo <checkout> --node-modules <dir> --saida <dir>` monta um artefato autocontido. O de `c538920` fica guardado em `<WS>/claude/brain-eval/artefatos/c538920/`, fora do repo, antes de qualquer reescrita de histórico.
- **R4.5 — Smoke parametrizável.** `BRAIN_SMOKE_CASOS=<arquivo>` troca as consultas de domínio do smoke e o mínimo de features. Sem a variável, o smoke faz exatamente o que faz hoje.

**F5**
- **R5.1 — Estrutura alvo** de `### Implementation Details` › F5, com o histórico preservado por `git mv`.
- **R5.2 — Plugins.** `.claude-plugin/marketplace.json` lista `brain` e `gm`. O plugin `brain` registra os hooks e as skills `diario`, `mapear` e `defuddle`. O plugin `gm` expõe `/gm:<skill>`. Nenhum plugin declara servidor MCP.
- **R5.3 — MCP `brain`.** `npx brain-for-work install-mcp` registra o servidor em escopo de usuário com o nome `brain`, e as tools aparecem como `mcp__brain__*`.
- **R5.4 — Transição.** `sync.sh`/`sync.ps1` continuam instalando `skills/gm-*` em `~/.claude/skills/`, então `/gm-<skill>` continua valendo. O condutor (`frente.mjs`) aceita `PROXIMO: /gm-x` e `PROXIMO: /gm:x`. `brain doctor` avisa quando as duas formas estão instaladas.
- **R5.5 — npm.** O pacote `brain-for-work` tem `private: false`, `bin.brain`, `files` explícito, `engines.node` igual ao menor Node em que a suíte passa, e licença MIT.
- **R5.6 — Docs.** `README.md` e `docs/{quickstart,configuration,pack,security,contributing}.md` em inglês, cada um com `.pt-BR.md` ao lado. `docs/esteira-gm.md` fica em pt-BR, com resumo em inglês em `docs/gm-pipeline.md`.
- **R5.7 — Varredura de domínio (E1).** O arquivo de termos é `<WS>/claude/brain-referencia/<data>/termos.txt` (R1.1), com estas classes, todas obrigatórias: (1) o nome do consumidor e o da empresa; (2) as orgs GitHub de `github.repos` do config vivo cujo owner não é o mantenedor; (3) os nomes curtos desses repos; (4) as palavras do `produto` do config vivo que não são genéricas; (5) as siglas e os nomes dos sistemas do governo que aparecem nos sinônimos e exemplos removidos; (6) a `<categoria do pack>`. `node scripts/sem-dominio.mjs --termos <esse arquivo>` sai `0` no `HEAD`. Antes, `planning/` histórico, `golden.json`, os `sensibilidade.json` antigos e as consultas de domínio do smoke são movidos para `<WS>/claude/brain-for-work-privado/`. O caminho de cada um vai para `purgar.txt` nessa pasta, que é a entrada do `filter-repo` da F6. Fora de `planning/`, a medição de 02/12 com termos das classes (1)–(6) achou 34 arquivos; cada um é tratado na fase dona dele, e o que sobrar é tratado pela F5, trocando o termo por equivalente fictício (comentário, exemplo, fixture, teste) ou genérico: `brain-mcp/scripts/{fixtures/telemetria/prova/*,golden.json,painel-prova-teste.mjs,smoke.mjs}`, `brain-mcp/src/{embeddings,githubSync,grafo,memoria,search,tools,vigia}.ts`, `CLAUDE.md`, `docs/{esteira-gm,workspace-e-obsidian}.md`, `hooks/{brain-config,brain-contexto,obsidian-diario-titulo}.js`, `scripts/{gm-ship-merge-teste,gm-spec-sensivel-teste,gm-triage-jev-teste}.mjs`, `skills/{diario,gm-card,gm-correcao,gm-hotfix,gm-implement,gm-release,gm-spec,gm-triage,mapear}/SKILL.md`, `skills/gm-spec/sensivel.mjs`, `skills/gm-triage/jev-triagem.mjs`, `templates/{CLAUDE.example,mapas-README}.md`. A lista definitiva é o `ocorrencias.txt` da referência. `sem-dominio.mjs --github <owner/repo>` lista também títulos, corpos e comentários de issues e PRs com termo (só leitura, via `gh api`); essa lista é a entrada da F6.

**F6–F8**: sem código. Os critérios estão no card de cada fase e em `## Verificação pós-deploy`.

## Premissas medidas

Todas medidas em 02/12/2026, nesta sessão, contra `origin/dev` `c538920` (esta worktree) e a instalação viva (só leitura).

- 73 arquivos no `HEAD` citam os termos de domínio · `git grep -il -E "<os quatro termos>" | wc -l` · `73` (lista: `brain-mcp/src/{search,githubSync,grafo,memoria,vigia}.ts`, `brain-mcp/scripts/{golden.json,smoke.mjs,painel-prova-teste.mjs}`, fixtures de telemetria, 6 skills, `sensivel.mjs`, 3 hooks, `docs/esteira-gm.md`, `CLAUDE.md`, `templates/CLAUDE.example.md`, 2 testes e 44 arquivos em `planning/`).
- A instalação roda o mesmo `src/` deste ref · `diff -rq <INSTALACAO>/src brain-mcp/src` e `./sync.sh status` · sem diferença em `src/`; só `brain-mcp/scripts/jev.mjs` diverge; o marcador diz `worktree=~/pessoal/claude-brain`, `branch=dev`, 27/11.
- Um processo MCP atende os dois workspaces · leitura das chaves do `brain.config.json` vivo · tem `produto` e `sinonimos` (3 chaves), raízes de `<ID>` e de `pessoal` no mesmo arquivo, 19 repos GitHub de dois donos.
- `brain-workspaces.json` vivo tem 2 workspaces · leitura · `<ID>` (`exceto`) e `pessoal` (`repos`), um `db` só.
- O golden mede pouco neste índice · `node <INSTALACAO>/scripts/eval.mjs` (relatório) · código `0`, `nDCG@5 0.099`, `hit@5 7/80`, negativos vazios `2/2`, 82 casos (cofre #3833).
- Escopo numérico puro é ambíguo · `SELECT chave FROM entidades WHERE chave LIKE '%#100'` e `ls data/github/docs/*/cards/100.md` · 8 entidades; o espelho só tem `operations-center/cards/100.md`; `claude-brain` tem 56 cards no grafo (cofre #3834).
- `memoria.ts` publica pelo primeiro repo com o card e só com escopo numérico · leitura de `brain-mcp/src/memoria.ts:126-171` · regex `^#?(\d+)$` e laço em `github.repos`, que procura em `<packageRoot>/data/github/docs`.
- Os espelhos não seguem `BRAIN_DB` · `brain-mcp/src/index.ts:34-40` · `join(packageRoot, "data", "git")` e `join(packageRoot, "data", "github")`.
- O `--consultar` das 5 specs com registro anterior a esta (há um sexto, `100-brain-for-work`, criado nesta sessão e fora da comparação) · `node skills/gm-spec/sensivel.mjs --consultar --spec planning/<x>/spec.md` · as 5 dão `sensivel: true`; as linhas são as de `consultar.jsonl`, com `as quatro` em 66 e 96. A ordem das chaves de `uniao` nos arquivos é `dado, <domínio>, deploy, migration`.
- `lerRegistro` exige exatamente as quatro categorias · `sensivel.mjs:327-333` · laço em `CATEGORIAS`.
- `tsc` com `allowJs` emite `.cjs` no `dist` e `createRequire(import.meta.url)("./x.cjs")` carrega · experimento com o `tsc` 5.9.3 da instalação, num tsconfig igual ao do repo mais `allowJs` e `include` de `src/**/*.cjs` · `dist/r.cjs` emitido (com `"use strict"` na frente), `node dist/m.js` imprime `1`.
- `compilarBase` usa o tsconfig do ref e só `brain-mcp/src` · `brain-mcp/scripts/eval.mjs:432-462` · `git archive <ref> brain-mcp/src brain-mcp/tsconfig.json`.
- O cache do modelo mora dentro de `node_modules` · `ls <INSTALACAO>/node_modules/@huggingface/transformers/.cache` · `Xenova`; não há `~/.cache/huggingface`.
- Servidor MCP declarado por plugin ganha prefixo · lista de tools desta sessão · `mcp__plugin_bio-research_biorxiv__*` (prefixo `mcp__plugin_<plugin>_<servidor>__`).
- Skills podem injetar saída de comando (`!`comando``) · `skills-reference.md` do plugin oficial `claude-code-setup` · documentado. Não medido: a permissão em `claude -p` e a expansão de caminho dentro do comando. Por isso a F2 não usa o recurso.
- As opções de `Módulo` no `## Board` do workspace privado são as mesmas de `gm-triage/SKILL.md:152` · `grep` no `CLAUDE.md` do workspace privado · a mesma lista de 6.
- `install.sh` copia a pasta `hooks/` inteira e o `sync.sh` usa uma lista fixa · `install.sh:99` (`cp -R "$REPO"/hooks/.`) e `sync.sh:93` (`HOOKS_VERSIONADOS`), `sync.ps1:142` · lista fixa nos dois sync.
- Smoke não chama `lembrar` nem `reindex`, mas sobe servidor que escreve · `grep 'name: "' brain-mcp/scripts/smoke.mjs` · só `search_context`, `list_features`, `feature_timeline`, `vizinhanca`, `recent_activity`; o servidor escreve `uso` e, como líder, varre.
- Claude Code desta máquina · `claude --version` · `2.1.334`.

## Technical Overview

Três camadas de dado e uma de código. O **núcleo** (`brain-mcp`) e o **preset** `gm-github` ficam genéricos. O **pack** é um JSON só de dados com o vocabulário e a política de um domínio. A **config de workspace e de máquina** continua nos arquivos de hoje (`brain.config.json`, `brain-workspaces.json` e as seções `## Board`/`## Convenções da esteira` do `CLAUDE.md`), com três chaves opcionais novas (`pack`, `preset`, `escrita`) e uma de caminho (`dados`).

Um módulo só, `config-efetiva.cjs` (CommonJS, sem dependência), calcula a config efetiva: padrão do produto → preset → pack → workspace. O MCP o carrega pelo `dist/` (cópia em `brain-mcp/src/`, emitida pelo `tsc`), os hooks por `~/.claude/hooks/` e os scripts das skills pelo caminho relativo `../../hooks/`. Um teste garante que as cópias são idênticas.

O pack privado do consumidor de produção mora fora do repo. Declarado, ele devolve ao MCP os sinônimos e os exemplos de hoje (F1), e às skills e ao `sensivel.mjs` a política de hoje (F2). A equivalência é provada por igualdade determinística (conjunto de sinônimos, descrições das tools, saída do `--consultar`, trechos de texto), além do eval sem queda e sem caso mudando de posição.

A F3 fecha o destino dos dados. A F4 cria o golden público e o eval entre artefatos, que sobrevive à separação dos repos. A F5 empacota. F6–F8 são do Leonardo e de pessoas.

## Implementation Details

### F1 — Referência congelada (task 1)

O script fica fora do repo, em `<WS>/claude/brain-referencia/congelar.sh`, porque escreve dado privado. Ele produz exatamente os arquivos de R1.1, nesta ordem e com estas regras:
- Snapshot: `node -e` com `new DatabaseSync(<vivo>, {readOnly: true}).exec("VACUUM INTO '<destino>'")`. Nunca abrir o banco vivo em escrita.
- `tools-list.json`: sobe `<instalação>/dist/index.js` com `BRAIN_DB=<snapshot>`, `BRAIN_SOMENTE_CONSULTA=1` e `BRAIN_CONFIG=<config vivo>`. Faz `initialize` e `tools/list` e grava `{instructions, tools:[{name, description, inputSchema}]}`.
- `blocos/linhas/` e `blocos/dados/`: extraídos de `git show origin/dev:skills/<skill>/SKILL.md`, pela regra de R1.1 e pelas trocas de `### F2 — Política nas skills`.
- `buscas.jsonl`: com o mesmo servidor, `search_context {query, limit: 5}` para cada linha de `buscas.txt`, gravando os 5 `path`.
- `eval.txt`: `node <instalação>/scripts/eval.mjs` com `BRAIN_DB=<snapshot>`.
- Nada escreve em `<instalação>/` nem em `~/.claude/`.

### F1 — Formato do pack (`schemaVersion` 1)

Arquivo `pack.json` numa pasta. `pack` no config aceita a pasta ou o arquivo, com `${VAR}`. Chaves (todas as não marcadas são opcionais; chave desconhecida é erro):

```json
{
  "schemaVersion": 1,
  "id": "exemplo-comercio",
  "version": "1.0.0",
  "nome": "Loja de exemplo (fictícia)",
  "produto": "Loja Exemplo: pedidos, pagamentos e entregas",
  "glossario": [{ "termo": "estorno", "definicao": "Devolução total ou parcial do valor de um pedido pago." }],
  "sinonimos": { "pedido": ["ordem", "compra"], "estorno": ["reembolso", "devolucao"] },
  "exemplos": {
    "buscaPalavraChave": "estorno parcial",
    "buscaPergunta": "por que o pedido aparece duas vezes?",
    "repos": ["loja-api", "loja-web"],
    "card": "214",
    "arquivo": "estornoParcial.ts"
  },
  "politica": {
    "fluxoCritico": "a venda",
    "evidencias": ["nº do pedido", "data e hora", "loja", "print", "trecho do log"],
    "severidade": {
      "S1": {
        "resumo": "venda parada ou dado corrompido em produção",
        "complemento": "Sem workaround, ou o workaround é reparar dado à mão.",
        "criterios": [
          "venda parada — o cliente não consegue fechar nem pagar um pedido",
          "dado corrompido — o sistema gravou algo errado que exige reparo, e cada minuto aberto amplia o estrago."
        ]
      },
      "S2": { "resumo": "resultado errado ou fluxo travado, **com** workaround praticável." },
      "S3": { "resumo": "incômodo, cosmético, ou dor sem prazo." }
    },
    "janelas": [{ "id": "black-friday", "texto": "Na semana da Black Friday, o que atrapalha o checkout sobe uma faixa e cai de volta depois dela." }],
    "prazosExternos": ["Black Friday", "contrato"],
    "categoriasSensiveis": [
      { "id": "precificacao", "rotulo": "precificação", "pergunta": "A mudança descrita nesta spec altera como um preço, desconto ou frete é calculado?" }
    ],
    "ordemCategorias": ["dado", "precificacao", "deploy", "migration"]
  }
}
```

Regras de esquema (`validarPack(obj) → string[]`, vazio = válido; não depende do preset):
- `schemaVersion` inteiro `=== 1`; `id` casa `^[a-z0-9][a-z0-9-]{1,40}$`; `version` casa `^\d+\.\d+\.\d+$`.
- Todas as strings são não vazias. `sinonimos` é `Record<string, string[]>`. `exemplos.repos` é `string[]`.
- `severidade` só aceita as chaves `S1`, `S2` e `S3`. Cada nível aceita `resumo`, `complemento` e `criterios` (este só em `S1`).
- `janelas[].id` e `categoriasSensiveis[].id` casam `^[a-z][a-z0-9-]{1,30}$` e não se repetem. `ordemCategorias` é `string[]` sem repetição.

Regras de mescla (checadas pelo resolvedor ao combinar pack e preset; erro = `ErroConfig` com `codigo: "pack-invalido"`; o `validar-pack` da CLI roda as duas, contra o preset de `--preset`, padrão `gm-github`):
- Um id de categoria do pack igual ao de uma categoria do preset é erro (`categoria "<id>" já é do preset`).
- `ordemCategorias`, se presente, é uma permutação exata dos ids efetivos (preset + pack).
- Chave `escrita`, `permissoes` ou qualquer outra fora da lista acima → erro (`chave não permitida em pack: <k>`).

O pack de exemplo público fica em `packs/exemplo-comercio/pack.json`, exatamente o JSON acima. O pack privado segue o mesmo esquema. Os valores dele são os trechos de domínio de hoje, copiados ao pé da letra de `search.ts:29-49` (menos `spec` e `esteira`), `tools.ts:113,118,505-511` e dos blocos de R2.1. `fluxoCritico` leva artigo, como o valor do preset: é o artigo mais o substantivo que hoje nomeia o processo de negócio em `gm-release/SKILL.md:261` ("o <processo> passa a rodar"), e a `ordemCategorias` é a de `sensivel.mjs:29`.

### F1 — Camadas embutidas em `config-efetiva.cjs`

```js
const SCHEMA_VERSION = 1;
const PADRAO = Object.freeze({
  produto: "deste workspace",
  sinonimos: { spec: ["especificacao", "tech-spec"] },
  exemplos: {
    buscaPalavraChave: "retry webhook",
    buscaPergunta: "por que o job roda duas vezes?",
    repos: ["api", "web"],
    card: "123",
    arquivo: "retryPolicy.ts",
  },
});
const PRESETS = Object.freeze({
  "gm-github": {
    id: "gm-github",
    version: "1",
    sinonimos: { esteira: ["gm", "fluxo"] },
    politica: {
      fluxoCritico: "o fluxo principal do produto",
      evidencias: ["identificador do registro afetado", "data e hora", "ambiente", "print", "trecho do log"],
      severidade: {
        S1: {
          resumo: "o fluxo principal parado ou dado corrompido em produção",
          complemento: "Sem workaround, ou o workaround é reparar dado à mão.",
          criterios: [
            "fluxo principal parado — o usuário não consegue concluir a operação central do produto",
            "dado corrompido — o sistema gravou algo errado que exige reparo, e cada minuto aberto amplia o estrago.",
          ],
        },
        S2: { resumo: "resultado errado ou fluxo travado, **com** workaround praticável." },
        S3: { resumo: "incômodo, cosmético, ou dor sem prazo." },
      },
      janelas: [],
      prazosExternos: ["contrato", "obrigação regulatória"],
      categoriasSensiveis: [
        { id: "dado", rotulo: "dado", pergunta: "<texto atual de sensivel.mjs:33, ao pé da letra>" },
        { id: "deploy", rotulo: "deploy", pergunta: "<texto atual de sensivel.mjs:35>" },
        { id: "migration", rotulo: "migration", pergunta: "<texto atual de sensivel.mjs:36>" },
      ],
    },
  },
});
```

`"preset": null` no config desliga o preset: a config efetiva fica sem `esteira` e com `politica: null`. Um pack com `politica` exige preset (sem preset → `ErroConfig pack-invalido`, "política de pack exige um preset"). Com `politica: null`, a CLI `politica` sai `1` ("sem preset não há política") e o `sensivel.mjs` sai `2`, ou seja, spec sensível. Preset desconhecido é erro.

### F1 — Regras de mescla

Na ordem padrão → preset → pack → workspace:
- `produto`: a última camada que define vence. No MCP, `brain.config.json` é a camada de workspace.
- `sinonimos`: união por chave, com chave e valores normalizados por `normalizar` (NFD, sem acento, minúsculo, a mesma de `search.ts:51`). Valores únicos, na ordem de chegada.
- `exemplos`: campo a campo, a última camada vence.
- `politica.fluxoCritico`, `evidencias` e `prazosExternos`: a última camada que define vence.
- `politica.severidade`: nível a nível e campo a campo; a última vence.
- `politica.janelas`: união por `id`. Mesmo id: a última vence.
- `politica.categoriasSensiveis`: união por `id`, preset primeiro. O pack não redefine id do preset (é erro de validação). A ordem vem de `ordemCategorias`, se houver; senão, preset e depois pack, na ordem declarada.
- `glossario`: união por `termo` normalizado; a última vence.
- `escrita` e `dados`: só da camada de workspace/máquina (`brain.config.json`). O resolvedor nunca os lê de pack nem de preset.

### F1 — API de `config-efetiva.cjs`

```js
module.exports = {
  SCHEMA_VERSION, PADRAO, PRESETS,
  ErroConfig,                    // class extends Error; .codigo: "pack-ilegivel"|"pack-invalido"|"var-indefinida"|"var-malformada"|"preset-desconhecido"|"config-ilegivel"
  normalizar,                    // (s) => string
  barras,                        // (p) => string, como hoje em brain-config.js
  expandir,                      // (valor, vars, {estrito}) => string; estrito: lança var-indefinida/var-malformada (regra de config.ts:70-82); não estrito: var ausente vira "" (regra de brain-config.js:30-36)
  validarPack,                   // (obj) => string[]   (só esquema)
  mesclarPolitica,               // (preset, pack) => politica | lança ErroConfig (regras de mescla)
  lerPack,                       // (caminho) => pack validado; lança ErroConfig
  resolverMcp,                   // ({arquivo, builtins}) => { bruto, efetiva }
  lerWorkspaces,                 // ({arquivo}) => {db, workspaces[]} | null (null = sem arquivo, ilegível ou sem workspaces)
  workspaceDoCwd,                // (cwd, {arquivo}) => ws com db | null; casamento com fronteira (R1.7)
  resolverWorkspace,             // ({cwd, arquivo}) => efetiva (workspace pode ser null → padrão + preset)
  renderizarPolitica,            // (efetiva) => string (markdown, formato abaixo)
};
```

- `resolverMcp`: lê `arquivo` (`ErroConfig config-ilegivel` se falhar). Monta as vars como `construirVars` faz hoje (`config.ts:58-68`), com `builtins = {HOME, CLAUDE_HOME, BRAIN_ROOT}` vindos do chamador. Expande em modo estrito `roots[].path`, `git.repos[].path` e `pack`. Mescla padrão → preset (`cfg.preset`, padrão `"gm-github"`) → pack → `{produto, sinonimos, exemplos}` do próprio cfg. `bruto` é o cfg com os caminhos expandidos e `roots[].recursive` com padrão `true` (o que `loadConfig` devolve hoje). `efetiva` = `{schemaVersion: 1, produto, sinonimos, exemplos, glossario, politica, preset: {id, version}|null, pack: {id, version, caminho}|null, escrita: cfg.escrita ?? null, dados: cfg.dados ? expandir(estrito) : null, origem: {<campo>: "padrao"|"preset"|"pack"|"workspace"}}`.
- `lerWorkspaces`: a regra de `carregar()` de hoje (`brain-config.js:38-49`), com o caminho do arquivo em `BRAIN_WORKSPACES` → `<CLAUDE_HOME>/brain-workspaces.json` quando `arquivo` não vem. Cada entrada aceita também `pack` e `preset` (expandidos sem modo estrito). Erro de leitura → `null`; nunca lança.
- `workspaceDoCwd`: `alvo = barras(cwd).toLowerCase()`, `p = barras(prefixo).toLowerCase().replace(/\/+$/, "")`, e casa se `alvo === p || alvo.startsWith(p + "/")`. Vence o primeiro na ordem do arquivo (como hoje).
- `resolverWorkspace`: ws = `workspaceDoCwd`. Mescla padrão → preset (`ws?.preset`, padrão `"gm-github"`) → pack (`ws?.pack`). Lança `ErroConfig` se o pack declarado for inválido. A camada de workspace aqui só escolhe pack e preset.
- CLI (só quando `require.main === module`):
  - `mostrar [--cwd <dir>] [--mcp <brain.config.json>] [--brain-root <dir>] [--json]`: com `--mcp`, usa `resolverMcp` com `BRAIN_ROOT = --brain-root ?? dirname(realpath(--mcp))` (o config vivo mora na raiz do pacote, como em `config.ts:85`), e mostra também `resolverWorkspace` do `--cwd`; se o pack do MCP e o do workspace do cwd diferirem (`id@version`, ou um com pack e outro sem), imprime `aviso: pack do MCP (<a>) difere do pack do workspace <nome> (<b>)`. Sem `--mcp`, usa só `resolverWorkspace`. Imprime cada campo e a origem dele, o pack, o preset, o `db`, a primeira raiz `decisao` (com `--mcp`) e `escrita`. Código `0`, ou `1` com `ErroConfig`.
  - `politica [--cwd <dir>]`: `renderizarPolitica(resolverWorkspace(...))` no stdout. Código `0`, ou `1` com a mensagem do `ErroConfig` no stderr.
  - `validar-pack <caminho>`: `0` se válido; `1` com um erro por linha no stderr.
  - argumento inválido: `2`, com uso no stderr.
  - `--cwd` ausente: `process.cwd()`.

Formato de `renderizarPolitica` (exato; `<…>` são os valores; listas juntadas com `", "`):

```markdown
Política: preset <preset.id>@<preset.version> · pack <pack.id>@<pack.version>
### Fluxo crítico
<fluxoCritico>
### Severidade
- **S1** — <S1.resumo>. <S1.complemento>
  Critério do trilho expedite (precisa de ao menos um, em produção):
  - <S1.criterios[0]>; ou
  - <S1.criterios[1]>
- **S2** — <S2.resumo>
- **S3** — <S3.resumo>
### Janelas de negócio
<janelas[i].texto, um parágrafo por janela, separados por linha em branco>
### Prazos externos
<prazosExternos>
### Evidências
<evidencias>
### Categorias sensíveis
- `<id>` — <rotulo>: <pergunta>
```

Sem pack, a primeira linha termina em `· sem pack`; sem preset, `preset nenhum`. Sem janelas, o corpo é `Nenhuma janela declarada: a severidade não muda com o calendário.` Com mais de dois critérios de S1, todos menos o último terminam em `; ou`. O complemento vazio some junto com o espaço antes dele.

### F1 — MCP

- `brain-mcp/tsconfig.json`: `"allowJs": true`, `"checkJs": false`, e `"include": ["src/**/*.ts", "src/**/*.cjs"]`.
- `brain-mcp/src/config-efetiva.cjs`: cópia byte a byte de `hooks/config-efetiva.cjs`.
- `config.ts`: carrega com `createRequire(import.meta.url)("./config-efetiva.cjs")` e declara a interface TS do que usa. `BrainConfig` ganha `schemaVersion?`, `pack?`, `preset?: string | null`, `exemplos?`, `escrita?` e `dados?`, todas opcionais. `loadConfig()` passa a ser `const {bruto, efetiva} = resolverMcp({arquivo: configPath, builtins: {HOME, CLAUDE_HOME, BRAIN_ROOT: packageRoot}}); return {...bruto, produto: efetiva.produto, sinonimos: efetiva.sinonimos, efetiva}`, com o `ErroConfig` relançado como `Error` de mensagem `brain.config.json: <mensagem>`. `construirVars` e `expandir` saem de `config.ts` (vão para o módulo). `BrainConfig.produto` passa a ser `string` não opcional (o padrão é `"deste workspace"`). `loadConfig()` guarda o primeiro resultado bem-sucedido num cache de módulo e o devolve nas chamadas seguintes (`memoria.ts:40,133` e `tools.ts` passam a ler a config do boot, sem revalidar o pack: um pack movido depois do boot não derruba o `lembrar`). `export function recarregarConfig()` limpa o cache, só para teste.
- `index.ts`: não muda. `config.produto || "deste workspace"` e `registrarSinonimos(config.sinonimos)` continuam valendo, agora com o mapa efetivo inteiro.
- `search.ts`: o `SINONIMOS` embutido nasce `{}`, e o comentário de `:27-28` passa a dizer que o vocabulário vem da config efetiva. Nada mais muda.
- `descricoes.ts` (novo): `export function descricoes(produto: string, ex: Exemplos): {search: string; repo: string; vizinhanca: string; alvo: string}`, que devolve as quatro strings que hoje estão literais em `tools.ts:111-114`, `:118`, `:503-507` e `:511`, com os exemplos interpolados no mesmo lugar e na mesma pontuação. `tools.ts` usa `descricoes(produto, config.efetiva.exemplos)`, com o `config` do boot (ver cache abaixo). A assinatura de `registerTools` não muda.
- Com o pack privado declarado, as quatro strings saem iguais às de `origin/dev` (R1.5b).

### F1 — Hooks

- `hooks/brain-config.js` vira uma fachada fina. Exporta os mesmos nomes (`carregar, doCwd, expandir, barras, ARQUIVO`), com `carregar = () => lerWorkspaces({arquivo: ARQUIVO})` e `doCwd = (cwd) => workspaceDoCwd(cwd, {arquivo: ARQUIVO})`. `expandir(valor)` mantém a regra não estrita de hoje. O comentário de cabeçalho troca os exemplos de workspace por nomes fictícios (`trabalho`, `pessoal`) e documenta `pack`/`preset`. Nenhum hook lê pack: pack inválido não pode calar o briefing. O `require("./config-efetiva.cjs")` da fachada fica num `try/catch`: se o módulo faltar (instalação com `brain-config.js` novo e sem o `.cjs`), a fachada usa a implementação de hoje, mantida no próprio arquivo como `legado` (as funções `carregar`/`doCwd`/`expandir` de `brain-config.js:30-58` em `origin/dev`, sem a fronteira de R1.7). `brain-briefing.js:13` e `brain-contexto.js:26` não mudam.
- Os três scripts que copiam hooks para pasta temporária passam a copiar também `config-efetiva.cjs`: `brain-mcp/scripts/injecao.mjs:405-406`, `brain-mcp/scripts/jev.mjs:561-565` (a referência de `origin/dev` não o tem, e a fachada cai no `legado`) e `brain-mcp/scripts/telemetria.mjs:383`. Eles entram na partição da F1.
- `sync.sh:93` e `sync.ps1:142`: `HOOKS_VERSIONADOS` ganha `config-efetiva.cjs`.

### F1 — Docs, exemplos e portão

- `docs/pack.md` (pt-BR; a F5 traduz): o formato, as regras de mescla, a CLI e os passos para declarar um pack. Diz que o MCP lê o pack do `brain.config.json` e as skills o do `brain-workspaces.json`, que um processo MCP atende todos os workspaces da config dele, e que o `mostrar --mcp` avisa quando os dois divergem.
- `scripts/fixtures/config-legado/brain.config.json` e `brain-workspaces.json`: cópias do `brain.config.example.json` e do `templates/brain-workspaces.example.json` de `origin/dev`, que são o fixture legado do teste de R1.4.
- `brain-mcp/brain.config.example.json` e `templates/brain-workspaces.example.json`: **não** ganham `pack` (um caminho que não existe derrubaria a instalação nova, que os copia). O `docs/pack.md` mostra as duas linhas, apontando para `packs/exemplo-comercio`.
- `CLAUDE.md`, item 3 de `## A esteira`: acrescenta "mudou `hooks/config-efetiva.cjs`, `brain-mcp/src/config-efetiva.cjs`, `hooks/brain-config.js` ou `packs/` → `node scripts/config-efetiva-teste.mjs`; código `1` é **vermelho**". Isto vale também para as fases seguintes.
- As duas linhas que o Leonardo aplica na Validação em dev (`"pack": "<WS>/claude/packs/<ID>"` no `brain.config.json` vivo e na entrada `<ID>` do `brain-workspaces.json`, com os caminhos reais) vão num arquivo privado, `<WS>/claude/packs/<ID>/LEIA.md`, escrito na task do pack. O corpo da PR diz só "declarar o pack privado: ver LEIA.md do pack", sem caminho nem nome.

### F2 — Política nas skills

- `skills/_comum/opcionais.md` ganha a seção `## Política do workspace`, carimbada por `node scripts/skills-comum.mjs` nas seis skills, que passam a ter o cabeçalho. Texto do bloco (instrução em inglês; o que o humano lê fica em pt-BR):

  > Before the first step that uses severity, business windows, evidence, the critical flow, external deadlines or sensitive categories, run once, with a 60 s timeout: `node "<Base directory for this skill>/../../hooks/config-efetiva.cjs" politica --cwd "<the session's working directory>"`. It prints `Política: …` and the sections `### Fluxo crítico`, `### Severidade`, `### Janelas de negócio`, `### Prazos externos`, `### Evidências` and `### Categorias sensíveis`. Wherever this skill writes a marker, use exactly what the policy printed for it: ⟨fluxo crítico⟩ = the body of `### Fluxo crítico`; ⟨S1⟩ = the text after `**S1** — ` up to the end of that line; ⟨critério expedite⟩ = the indented list under `Critério do trilho expedite`; ⟨S2⟩, ⟨S3⟩ = the text after `**S2** — ` / `**S3** — `; ⟨janelas⟩ = the body of `### Janelas de negócio`; ⟨prazos externos⟩, ⟨evidências⟩ = the body of those sections; ⟨categorias sensíveis⟩ = the list under `### Categorias sensíveis`. Any exit code other than 0, or empty output → stop: say what failed (no human → `PARADA: política do workspace ilegível — <stderr>`). Never fall back to a policy remembered from another session or from this file.

- Trocas, por arquivo (linhas de `origin/dev`):
  - `gm-triage`: `:144` → `- **S1** — ⟨S1⟩ → Classe 🔴 Expedite, Rota Hotfix.`; `:145-146` → `⟨S2⟩`, `⟨S3⟩`; `:148` → `**As janelas de negócio pesam na severidade.** ⟨janelas⟩ Registre isso como data, não como urgência genérica — \`S2 hoje; vira S1 se não sair antes de <a data da janela>\`. Uma severidade que sobe por calendário é 📅 Data fixa na Classe.`; `:150` → `📅 Data fixa (prazo externo: ⟨prazos externos⟩)`; `:152` → `**Módulo** — as opções do campo \`Módulo\` na seção \`## Board\` do \`CLAUDE.md\` do workspace.`; `:161` → `com evidência concreta: ⟨evidências⟩`; `:170` → `se depende de uma janela de negócio, a data que vira o jogo`.
  - `gm-hotfix`: `:3` (description) → `Drive a real S1 production emergency — the workspace policy's S1 criterion — down the expedite rail…` (o resto igual); `:75-76` (os dois itens da lista sob `**S1 criterion**`) → uma linha só, `⟨critério expedite⟩`; `:74` e `:78` ficam como estão; `:105-106` → `<a que ritmo — por registro afetado, por janela de negócio, por minuto>`; `:122` → `com evidência: ⟨evidências⟩, log, horário de início`; `:102` troca "block the affected instituição" por "block the affected tenant or record".
  - `gm-card`: `:113` → `evidência: ⟨evidências⟩, arquivo:linha`; `:119` → `[S1 (⟨S1⟩) · S2 (errado com workaround) · S3 · quem reportou/canal]`; `:138` → `com ⟨fluxo crítico⟩ parado ou dado corrompendo em produção agora.` (com artigo, como todo valor de ⟨fluxo crítico⟩)
  - `gm-implement`: `:167` → `**S1 live in production** (⟨S1⟩) → …`.
  - `gm-release`: `:155` → `comparing ⟨fluxo crítico⟩ before and after`; `:163` → `quando o trem toca ⟨fluxo crítico⟩ ou reescreve dado`; `:177` → `When the train touches data or ⟨fluxo crítico⟩`; `:261` → `⟨fluxo crítico⟩ passa a rodar este código em minutos`.
  - `gm-spec`: `:176` → `toca uma das ⟨categorias sensíveis⟩ (Fase 4)`; `:205-206` → `A spec is sensitive when it touches any of the ⟨categorias sensíveis⟩ the policy lists (in pt-BR, use the \`rotulo\` of each).`; `:211-213` (passo 2) → antes do `--autor`, rodar `node "<Base directory for this skill>/sensivel.mjs" --categorias --spec <path>` e usar exatamente as categorias da linha JSON: `--autor <id>=<sim|nao>,…`.
  - `gm-card:59`, `gm-hotfix:67`, `gm-release:72`, `gm-triage:69`: `não assuma o da <consumidor>` → `não assuma o de outro workspace`.
- `docs/esteira-gm.md:93`: "Spec sensível é a que toca uma das categorias sensíveis da política do workspace — no preset `gm-github`, **dado, deploy ou migration**; um pack pode acrescentar as do seu domínio — …". Mais um parágrafo novo, `### A política do workspace`, apontando para `docs/pack.md`.
- `skills/gm-triage/jev-triagem.mjs:36-40` (descrições de S1–S3 mandadas ao Jev) fica como está: já é genérico e o Jev está fora do escopo do card. O comentário de `:104` é tratado na F5 (R5.7).
- `templates/CLAUDE.example.md:86`: "spec sensível (uma das categorias sensíveis da política)".
- `CLAUDE.md`: item 3 acrescenta "mudou `skills/_comum/opcionais.md` (bloco da política) ou uma das seis skills → `node scripts/politica-teste.mjs`; código `1` é **vermelho**".

### F2 — `sensivel.mjs`

- `CATEGORIAS` e `PERGUNTAS` deixam de ser constantes de módulo e passam a vir de `politicaDaSpec(caminhoSpec)`. Ela carrega `join(dirname(fileURLToPath(import.meta.url)), "..", "..", "hooks", "config-efetiva.cjs")` com `createRequire` e devolve `{id: {preset, pack}, categorias: [{id, rotulo, pergunta}]}` de `resolverWorkspace({cwd: dirname(caminhoSpec)})`. Falha ao carregar o módulo ou `ErroConfig` → `ErroDeUso("política do workspace ilegível: <mensagem>")` (código 2). Pelo passo 3 da skill, a spec conta como sensível.
- As funções puras recebem as categorias por parâmetro: `classificar({texto, optIn, categorias})` (uma pergunta ao Jev por categoria, com a `pergunta` da política), `decidir({autor, jev, limiar, categorias})`, `unir(anterior, atual, categorias)`, `montarLinha(motivosPorCategoria, categorias)` e `lerArgumentos(argv, categorias)`. Os testes passam listas explícitas.
- **Categorias da rodada** = as efetivas da política. **Categorias do registro** = as chaves de `uniao` do arquivo lido, mais as `politica.categorias` de qualquer rodada, mais as chaves de `categorias` de cada rodada sem `politica`. **Categorias de saída** = as do registro, na ordem das chaves de `uniao` no arquivo, seguidas das efetivas que ainda não estão lá, na ordem efetiva.
- `lerRegistro`: sem arquivo → `{rodadas: [], uniao: {}}`. Com arquivo, exige `rodadas` array e `uniao` objeto. Cada valor de `uniao` tem de ser array só de `MOTIVOS`. Toda categoria nomeada por qualquer rodada (pelas duas formas acima) tem de estar em `uniao`. Qualquer violação → `MENSAGEM_REGISTRO_ILEGIVEL`. Não há mais lista fixa de categorias na validação.
- `unir`: para cada categoria de saída, `uniao[c] = emOrdem(antes[c] ∪ agora[c])`, onde `agora[c]` é vazio para categoria que não é da rodada. `novos` continua listando só `autor`/`jev-sim` novos.
- Rodada gravada: `{data, sha256, autor, cliente, politica: {preset: "<id>@<version>"|null, pack: "<id>@<version>"|null, categorias: [<ids efetivos>]}, categorias: {…}}`. A `uniao` é gravada com as chaves na ordem das categorias de saída.
- `montarLinha`: o rótulo de "todas" passa a ser `as ${EXTENSO[n]}`, com `EXTENSO = {2: "duas", 3: "três", 4: "quatro", 5: "cinco", 6: "seis", 7: "sete", 8: "oito", 9: "nove", 10: "dez"}`, e `todas as ${n}` acima de 10. Aplica-se quando as afetadas são todas as categorias de saída.
- `--consultar`: igual ao de hoje, sobre as categorias do registro. Não lê a política. Não carrega o módulo, para o `merge-dev.mjs` continuar só lendo.
- `--categorias --spec <p>` (novo modo; os dois, em qualquer ordem): imprime `{"categorias": ["<id>", …], "rotulos": {"<id>": "<rotulo>"}, "politica": {"preset": …, "pack": …}}` com as categorias efetivas. Código `2` com `ErroDeUso`.
- A mensagem de uso de `lerArgumentos` lista as categorias efetivas.

### F3 — Destino dos dados

- `config.ts`: `export function dataDir(cfg?: BrainConfig): string`, que devolve `process.env.BRAIN_DATA || cfg?.efetiva.dados || join(packageRoot, "data")`. Não há variável `${BRAIN_DATA}` nos caminhos do config: as raízes `github`/`git` de hoje continuam com `${BRAIN_ROOT}/data/...`, e quem muda `dados` muda essas duas raízes junto (dito em `docs/pack.md`).
- `index.ts:34-40` e `cli.ts:73,84,128`: `join(dataDir(config), "git")` e `join(dataDir(config), "github")`.
- `githubSync.ts:6`: o comentário de exemplo troca o repo real por `"minha-org/meu-repo"`.
- `grafo.ts`: `resolver(consulta)` testa primeiro `/^(?:([\w.-]+)\/)?([\w.-]+)#(\d+)$/`. Se casar, faz `SELECT * FROM entidades WHERE chave IN (?, ?)` com os parâmetros `card:<repo>#<n>` e `pr:<repo>#<n>`, e devolve só isso, mesmo vazio. A chave do grafo não tem owner (`grafo.ts:209`), então o owner de `owner/repo#n` é descartado na resolução (dois repos de mesmo nome curto em donos diferentes se confundem no grafo, como hoje). Os comentários de `:4,8,184,384` trocam os exemplos reais por fictícios (`#214`, `estornoParcial.ts`, `loja-api`).
- `memoria.ts`:
  - `export function alvoDoEscopo(escopo, {repos, permitidos, legado, temCard}): {alvo: string|null, motivo: string}` é pura e testável. `repos` = `github.repos`. `legado = escrita === null`. `permitidos` = `legado ? repos : (escrita.comentarioNoCard ?? [])`. `temCard(repoFull, n) → boolean` olha `join(dataDir, "github", "docs", curto, "cards", n + ".md")` e, se não achar, faz o probe `gh issue view` de hoje.
  - `owner/repo#n` e `repo#n` com `legado` → `null`, com `motivo = "alvo qualificado só publica com escrita.comentarioNoCard"`.
  - `owner/repo#n` sem `legado`: `alvo = owner/repo` se estiver em `permitidos`; senão `null`, com `motivo = "repo fora do opt-in escrita.comentarioNoCard"`.
  - `repo#n` sem `legado`: os `permitidos` com esse nome curto. Exatamente um → ele. Nenhum → `"nenhum repo permitido com esse nome"`. Dois ou mais → `"nome curto ambíguo — use owner/repo#n (candidatos: …)"`.
  - `n`/`#n`: só com `legado`. Os `permitidos` com `temCard`. Exatamente um → ele. Nenhum → `"card não encontrado nos repos permitidos"`. Dois ou mais → `"escopo ambíguo — use owner/repo#n (candidatos: …)"`. Sem `legado` → `"número puro não publica: use owner/repo#n"`.
  - Outro escopo (feature ou arquivo) → `null`, com `motivo = ""` (não é card; nenhuma linha extra na resposta).
  - `publicarDecisaoNoCard` usa `alvoDoEscopo` e devolve `{onde, motivo}`. `registrarDecisao` devolve também `publicacao: {onde: string|null, motivo: string}`.
  - O comentário de `:116` troca o caminho real por `<workspace>/claude/decisoes`.
- `tools.ts`: o handler do `lembrar` acrescenta ao texto `Publicada em <onde>` ou `Não publicada: <motivo>` (só quando o motivo não é vazio). A descrição de `escopo` passa a ser `"a que se refere: owner/repo#n (card ou PR — é o único que publica no GitHub), repo#n, slug da feature ou arquivo (liga no grafo)"`. Em `descricoes.ts`, a de `alvo` do `vizinhanca` passa a ser `` `número do card (${ex.card}), #${ex.card}, repo#${ex.card}, slug da feature, ou nome de arquivo (${ex.arquivo})` ``, e o resto das quatro strings não muda. Daqui em diante, a referência de R1.5b vale para as outras três strings e para as `instructions`; a de `alvo` é comparada com esse texto novo. `read_doc` (`:189-192`) faz `realpathSync` do alvo antes de comparar; alvo inexistente (`ENOENT`) continua com a resposta de hoje. Cada raiz passa por `realpathSync` dentro de `try`, e a raiz que não resolve é ignorada, como hoje uma raiz inexistente nunca casa.

### F4 — Golden sintético e eval entre artefatos

- `examples/loja-exemplo/`: `brain.config.json` com raízes relativas a `${EXEMPLO}` (var definida pelo `eval-exemplo.mjs` como o caminho absoluto da pasta), `github.repos: []`, `git.repos: []`, e as pastas `planning/`, `decisoes/`, `github/docs/loja-api/{cards,prs}/`, `src/` (código TS), `mapas/loja-api.md` e `README.md`, que diz que tudo é fictício. Sem `pack` (a F5 o liga ao `packs/exemplo-comercio`).
- `golden-exemplo.json`: os casos de R4.2. `origem: "sintetico"`. Os caminhos esperados são relativos ao exemplo, no formato que o eval compara (sufixo do caminho, como em `golden.json`).
- `eval-exemplo.mjs`: cria uma pasta temporária, roda `node dist/cli.js --full --embed --grafo` com `BRAIN_CONFIG=examples/loja-exemplo/brain.config.json`, `BRAIN_DB=<tmp>/brain.db` e `EXEMPLO=<abs>`, depois `node scripts/eval.mjs` com `BRAIN_GOLDEN=scripts/golden-exemplo.json` e o mesmo banco, repassando os argumentos (`--base-artefato` etc.). Depois do eval, sobe o servidor contra o mesmo banco, chama `search_context` com a pergunta-demo e `limit: 5`, e confere que o primeiro caminho termina no arquivo de decisão esperado (o `esperado` do caso marcado `"demo": true` no `golden-exemplo.json`). Código: o do eval quando ele não é 0; senão `1` se o rank da demo não for 1; senão `0`. Apaga o temporário no fim, também em erro.
- `eval.mjs`: novos argumentos `--base-artefato`, `--head-artefato`, `--config-base` e `--config-head`. `--base-artefato` exclui `--base` e `--repo` (código 2 se vierem juntos). O artefato é uma pasta com `package.json` e `dist/index.js`; os dois têm de existir (senão código 2). O head padrão é o `dist/` da instalação. Cada rodada sobe o servidor do artefato com `cwd` igual à pasta do artefato e `BRAIN_CONFIG` igual a `--config-<lado>` (padrão: `BRAIN_CONFIG`). Snapshot, aquecimento, métrica, comparação e códigos são os de hoje. As guardas de branch e de `dist/` velho só valem no modo `--base`.
- `artefato.mjs`: descobre a pasta do pacote no ref (`git -C <repo> ls-tree -d --name-only <ref> packages/brain-mcp brain-mcp`; a primeira que existir), faz `git archive <ref> <pasta>` e extrai em `<saida>` sem o prefixo (`tar -x --strip-components=<profundidade>`, com o mesmo cuidado de Windows de `eval.mjs:448-449`), para que `<saida>/package.json` e `<saida>/dist/index.js` fiquem na raiz. O `node_modules` é copiado com `fs.cpSync(<origem>, <saida>/node_modules, {recursive: true, verbatimSymlinks: true})` a partir da pasta dada (não roda `npm ci`; cofre de 24/11 sobre o `sharp` no Node 26), `tsc -p tsconfig.json` com o `tsc` desse `node_modules`, e grava `<saida>/ARTEFATO.txt` com ref, sha e data. Recusa `<saida>` não vazia (código 2).
- `smoke.mjs`: `BRAIN_SMOKE_CASOS=<json>` com `{"busca": "<q>", "buscaCodigo": "<q>", "buscaGithub": "<q>", "vizinhanca": "<alvo>", "buscaNatural": "<q>", "minFeatures": <n>}` troca as consultas fixas de `:74`, `:135`, `:142`, `:146` e `:153` e o mínimo de features de `:131`. Chave ausente no arquivo = o literal de hoje. Sem a variável, tudo como hoje. O exemplo da F4 traz o seu `smoke-casos.json` com `minFeatures: 2`.
- `package.json`: scripts `"eval:exemplo": "node scripts/eval-exemplo.mjs"` e `"artefato": "node scripts/artefato.mjs"`.
- `README.md` do `brain-mcp`, em `## Qualidade da busca`: os dois modos novos e o papel de cada golden (o público é exemplo; o privado é o portão de regressão do consumidor).
- `concorrencia.mjs`: só se algum caso existente quebrar por causa dos argumentos novos; nenhum caso existente pode ser apagado.

### F5 — Estrutura alvo e empacotamento

```text
brain-for-work/
├── .claude-plugin/marketplace.json     # plugins brain e gm
├── packages/brain-mcp/                 # = brain-mcp/ (git mv); bin "brain"
├── plugins/brain/                      # .claude-plugin/plugin.json, hooks/hooks.json, hooks/*.js|cjs, skills/{diario,mapear,defuddle}
├── plugins/gm/                         # .claude-plugin/plugin.json, skills/<skill sem prefixo gm->/, lib/config-efetiva.cjs
├── presets/gm-github/                  # skills/_comum (fontes do carimbo) e docs do preset
├── packs/exemplo-comercio/
├── examples/loja-exemplo/
├── scripts/                            # testes da esteira, carimbo, cópias do resolvedor, sem-dominio
├── docs/                               # EN + .pt-BR.md
├── planning/                           # só specs novas, sem domínio
├── install.sh / install.ps1 / sync.sh / sync.ps1   # legado da transição
└── LICENSE (MIT, Leonardo)
```

- `git mv` de tudo, sem cópia. `sync.*` e `install.*` passam a ler os caminhos novos, com o mesmo destino na instalação (`~/.claude/skills/gm-*`, `~/.claude/hooks/*`).
- Uma terceira cópia do resolvedor, `plugins/gm/lib/config-efetiva.cjs`, também conferida pelo teste. Os dois layouts precisam funcionar: o legado (`~/.claude/skills/gm-<x>/`, resolvedor em `~/.claude/hooks/`) e o do plugin (`plugins/gm/skills/<x>/`, resolvedor em `plugins/gm/lib/`). Regra única, num helper `plugins/gm/lib/caminhos.mjs` copiado por quem precisa (e conferido pelo mesmo teste de cópias): o resolvedor é o primeiro que existir entre `<dir do script>/../../lib/config-efetiva.cjs` e `<dir do script>/../../hooks/config-efetiva.cjs`; a skill irmã `<x>` é a primeira que existir entre `<dir do script>/../gm-<x>` e `<dir do script>/../<x>`. Usam o helper: `sensivel.mjs` (resolvedor), `merge-dev.mjs:20` (irmã `spec`) e o texto de `gm-implement/SKILL.md:235` (irmã `frente`). O bloco `## Política do workspace` passa a dizer "o primeiro que existir entre `<Base directory>/../../lib/config-efetiva.cjs` e `<Base directory>/../../hooks/config-efetiva.cjs`". No layout do plugin, o cliente do Jev (`<CLAUDE_HOME>/hooks/jev.js`, `sensivel.mjs:93`) não existe, e o `sensivel` responde `jev-indisponivel` (fail-closed, aceito: o Jev está fora do escopo).
- `eval.mjs` `--base`: o `compilarBase` (`:440,455`) descobre a pasta do pacote no ref como o `artefato.mjs` (`packages/brain-mcp` ou `brain-mcp`), para o portão da PR da F5 compilar a `origin/dev` de antes do `git mv`.
- CLI `brain` (`packages/brain-mcp/dist/cli.js` ganha subcomandos): `brain mcp` (sobe o servidor), `brain index [--full]`, `brain doctor` (= `config-efetiva.cjs mostrar` + MCP registrado como `brain` + aviso de skills duplicadas `/gm-x` e `/gm:x`), `brain install-mcp` (`claude mcp add --scope user brain -- node <caminho absoluto de dist/index.js>`; se já existir, só confere).
- `frente.mjs`: o parser de `PROXIMO:` aceita `/gm-<x>` e `/gm:<x>` e normaliza para `<x>`. `gm-frente-teste.mjs` ganha os dois casos.
- `scripts/sem-dominio.mjs --termos <arquivo> [--permitir <glob>…]`: `git ls-files`, e cada arquivo é lido e comparado sem distinguir maiúscula nem acento. Lista `arquivo:linha:termo` e sai `1` se houver ocorrência; `0` se não houver; `2` com arquivo de termos ausente ou vazio. `--permitir` padrão: nenhum.
- Antes da varredura, sai do repo público, movido para `<WS>/claude/brain-for-work-privado/`: `planning/` inteiro (o histórico, inclusive esta pasta), `brain-mcp/scripts/golden.json` e as consultas de domínio do smoke (`smoke-casos.json`). As fixtures de telemetria e o `painel-prova-teste.mjs` têm os termos trocados por dados fictícios equivalentes, mantendo os testes verdes. O `CLAUDE.md` deste repo vira genérico: os fatos da máquina do mantenedor vão para um `CLAUDE.privado.md` local, montado pelo `sync push` como já se faz com `workspaces/pessoal/`. `purgar.txt` lista os caminhos para o `filter-repo`.
- Artefato de release: o `npm pack` de cada versão vai anexado ao release do GitHub (F6). Quem contribui monta o base com `artefato.mjs --ref v<última versão>`. Até existir o primeiro release, o portão público é `npm run eval:exemplo -- --base origin/dev`.
- `CLAUDE.md`, itens 2 e 3: o portão da busca passa a ser `npm run eval:exemplo -- --base-artefato <artefato da última versão>` (público) e, na máquina do mantenedor, também `BRAIN_GOLDEN=<WS>/claude/brain-for-work-privado/golden.json npm run eval -- --base origin/dev` e `BRAIN_SMOKE_CASOS=…/smoke-casos.json npm run smoke`. Acrescenta as linhas de teste da F3 (`brain-mcp/scripts/memoria-teste.mjs`) e da F4.
- Versões: pacote npm e plugin `brain` em `0.1.0`; plugin `gm` em `0.2.0` (#3822). `schemaVersion` do pack e da config: `1`.

### F6–F8

Sem código. F6 é a lista de ações do Leonardo (`## Verificação pós-deploy`). F7 e F8 têm roteiro nos cards.

## File Change Summary

**F1** — criados: `hooks/config-efetiva.cjs` (resolvedor e CLI); `brain-mcp/src/config-efetiva.cjs` (cópia); `brain-mcp/src/descricoes.ts` (descrições com exemplos); `packs/exemplo-comercio/pack.json`; `docs/pack.md`; `scripts/config-efetiva-teste.mjs`; `planning/100-brain-for-work/spec.md` e `tasks/`. Alterados: `brain-mcp/src/config.ts` (delegar ao resolvedor; tipos novos); `brain-mcp/src/search.ts` (`SINONIMOS` vazio); `brain-mcp/src/tools.ts` (descrições pelo `descricoes.ts`); `brain-mcp/tsconfig.json` (`allowJs`, include `.cjs`); `hooks/brain-config.js` (fachada); `sync.sh` e `sync.ps1` (lista de hooks); `brain-mcp/scripts/{injecao,jev,telemetria}.mjs` (copiam o `.cjs`); `CLAUDE.md` (portão do resolvedor). Criados também: `scripts/fixtures/config-legado/*`. Fora do repo: `<WS>/claude/packs/<ID>/pack.json` e `<WS>/claude/brain-referencia/<data>/`.

**F2** — alterados: `skills/_comum/opcionais.md` (bloco da política); as seis `SKILL.md` (marcadores, bloco carimbado, passo `--categorias`); `skills/gm-spec/sensivel.mjs` (categorias pela política, registro versionado, `--categorias`); `scripts/gm-spec-sensivel-teste.mjs` e `scripts/gm-ship-merge-teste.mjs` (casos novos; nenhum termo de domínio nos fixtures novos); `docs/esteira-gm.md`; `templates/CLAUDE.example.md`; `CLAUDE.md` (portão da política). Criado: `scripts/politica-teste.mjs`.

**F3** — alterados: `brain-mcp/src/config.ts` (`dataDir`); `index.ts` e `cli.ts` (espelhos em `dataDir`); `descricoes.ts` (texto de `alvo`); `grafo.ts` (resolução qualificada; comentários); `githubSync.ts` (comentário); `memoria.ts` (`alvoDoEscopo`, opt-in, resposta); `tools.ts` (texto do `lembrar`, descrições, `read_doc` com `realpath`). Criado: `brain-mcp/scripts/memoria-teste.mjs`.

**F4** — criados: `examples/loja-exemplo/**`, `brain-mcp/scripts/{artefato.mjs,eval-exemplo.mjs,golden-exemplo.json}`. Alterados: `brain-mcp/scripts/eval.mjs` (modo artefato), `smoke.mjs` (`BRAIN_SMOKE_CASOS`), `package.json` (scripts), `README.md` do `brain-mcp`; `concorrencia.mjs` só se preciso. Fora do repo: `<WS>/claude/brain-eval/artefatos/c538920/`.

**F5** — movidos: árvore inteira para a estrutura alvo. Criados: `.claude-plugin/marketplace.json`, `plugins/*/.claude-plugin/plugin.json`, `plugins/brain/hooks/hooks.json`, `plugins/gm/lib/config-efetiva.cjs`, `scripts/sem-dominio.mjs`, `scripts/prova-instalacao.mjs`, `plugins/gm/lib/caminhos.mjs`, docs EN + pt-BR. Alterados: `frente.mjs` e `gm-frente-teste.mjs`, `merge-dev.mjs`, `sensivel.mjs`, `eval.mjs`, `artefato.mjs`, `sync.*`, `install.*`, `cli.ts`, os 34 arquivos de R5.7 que ainda tiverem termo, `package.json`, `CLAUDE.md`, fixtures de telemetria, `painel-prova-teste.mjs`, `smoke.mjs` (padrão sem domínio). Removidos do repo público (movidos para a pasta privada): `planning/` histórico, `golden.json`, `sensibilidade.json` antigos.

## Migrations & compatibilidade

- **Config (expand, sem contract nesta épica).** Todas as chaves novas são opcionais. Config de hoje sobe e lê igual (R1.4); a única diferença sem `pack` é o vocabulário genérico no MCP e na política das skills. `schemaVersion` ausente = legado. Nenhum script reescreve `brain.config.json` nem `brain-workspaces.json`: declarar o pack é a edição de duas linhas que o Leonardo faz na Validação em dev da F1. Janela de risco: entre o `sync push` da F1 e essa edição, a busca do consumidor perde os sinônimos de domínio. Por isso as duas coisas acontecem no mesmo passo.
- **`sensibilidade.json` (formato em disco).** Leitura compatível com todo registro antigo (sem `politica`). Escrita acrescenta `politica` por rodada. O registro só cresce: nenhuma categoria sai da `uniao`. Spec antiga em workspace sem pack continua sensível (R2.4).
- **Skills.** O texto muda; o comportamento com o pack privado declarado é o de hoje (R2.2). Sem pack, a política é a genérica do preset.
- **`lembrar`.** Config legada continua publicando só com número puro, como hoje, e só quando um único repo tem o card. O caso ambíguo, que hoje publica no primeiro repo, deixa de publicar; é correção de vazamento, assumida (cofre #3838). As formas qualificadas, que hoje nunca publicam, continuam sem publicar até o opt-in `escrita.comentarioNoCard` ser declarado. Nenhum escopo que hoje fica local passa a ir para o GitHub.
- **Espelhos.** `dataDir` padrão = caminho de hoje.
- **Empacotamento (F5).** `sync.*` e `install.*` continuam funcionando. Plugins e npm são caminho novo, para instalação nova. A migração da instalação viva para plugin + npm é da F6, com backup de `~/.claude/skills/gm-*`, `~/.claude/hooks/` e da instalação do MCP.
- **Histórico (F6).** `git filter-repo` com `purgar.txt` e force-push são do Leonardo. Antes dele: o artefato de `c538920` guardado (F4/R4.4), um clone espelho privado do repo atual guardado, e `planning/` copiado para a pasta privada (F5).

## Rollback

- **F1–F3:** reverter a PR da fase na `dev` (`git revert -m 1 <merge>`) e o Leonardo roda `sync.sh push` + `npm run build` na instalação. As chaves `pack` e `escrita` nos arquivos locais ficam inofensivas para o código antigo, que as ignora (JSON lido sem esquema). `sensibilidade.json` escrito pela F2 é lido pelo `sensivel.mjs` antigo? Não: o antigo exige as quatro chaves e falharia com "registro ilegível" num registro novo de workspace sem pack (3 categorias). O efeito é fail-closed (spec sensível), mas a spec fica sem saída: o código antigo não reclassifica um registro que ele não lê. Por isso o rollback da F2 tem um passo do Leonardo: listar os registros com rodada nova (`grep -l '"politica"' planning/*/sensibilidade.json`) e, em cada um, acrescentar à `uniao` as categorias legadas que faltam (`dado`, `<categoria do pack>`, `deploy`, `migration`) com `["jev-indisponivel"]`. Isso mantém a spec sensível e a devolve legível ao código antigo. Fica escrito aqui porque é a única edição de registro à mão que esta épica autoriza. Os registros antigos não são reescritos pela F2, a não ser quando a spec deles roda de novo.
- **F4:** reverter a PR; nada roda fora do repo além do artefato guardado, que é só leitura.
- **F5:** reverter a PR da reestruturação na `dev`; a instalação legada não muda até a F6.
- **F6:** com o clone espelho e o backup da instalação: restaurar o repo pelo espelho (force-push do Leonardo) e a instalação pelos backups. Publicação no npm: `npm deprecate` (unpublish só nas primeiras 72 h). Marketplace: retirar a entrada.
- **F7:** a volta ensaiada é critério da fase: o dev volta à versão anterior e as decisões criadas durante o canário ficam no cofre.

## Verificação pós-deploy

A spec é sensível (dado, deploy, migration). Em cada fase, a verificação roda na 🧪 Validação em Dev contra a instalação viva atualizada. Quem valida é o Leonardo, e ela é bloqueante.

- **F1:** depois de `sync.sh push`, `npm run build` na instalação e das duas linhas `pack`: (1) `node ~/.claude/hooks/config-efetiva.cjs mostrar --mcp <INSTALACAO>/brain.config.json` mostra `pack <ID>@1.0.0` e `sinonimos` vindos de `pack`; (2) `mostrar --cwd ~/pessoal` mostra `sem pack`; (3) numa sessão nova, as `instructions` do MCP e a descrição de `search_context` são as de `tools-list.json`; (4) as 10 consultas de `buscas.txt` repetidas por `search_context` devolvem os mesmos 5 caminhos de `buscas.jsonl`, na mesma ordem (diferença só em doc novo indexado depois do congelamento vale, citando o doc); (5) briefing e contexto por prompt aparecem nos dois workspaces.
- **F2:** (1) `config-efetiva.cjs politica --cwd <WS>` contém cada arquivo de `blocos/dados/` (R2.2); (2) `--consultar` das 5 specs de `consultar.jsonl` dá saída idêntica; (3) `/gm-triage` no workspace privado, com o texto de um S1 histórico do consumidor, propõe S1, 🔴 Expedite e Rota Hotfix; o validador responde *Rejeitar* no G1, e nenhum card nasce; (4) `sensivel.mjs --categorias` numa spec em `~/pessoal` lista 3 categorias, e numa spec do workspace privado lista 4.
- **F3:** com a config viva sem `escrita`: (1) `lembrar` com escopo `leonardo-amaral-3/claude-brain#<n da F3>` responde `Não publicada: alvo qualificado só publica com escrita.comentarioNoCard` e não comenta; (2) `lembrar` com escopo `100` responde `Não publicada: escopo ambíguo …` e não comenta em lugar nenhum (conferir com `gh api` nos repos candidatos). Depois, com `"escrita": {"comentarioNoCard": ["leonardo-amaral-3/claude-brain"]}` acrescentado pelo Leonardo, se ele quiser manter o opt-in: (3) o mesmo escopo qualificado comenta naquele card, e a resposta diz `Publicada em …`; (4) `vizinhanca` com `claude-brain#100` traz só entidades do `claude-brain`.
- **F4:** `npm run eval:exemplo` numa worktree limpa sai `0`, e `node scripts/eval.mjs --base-artefato <WS>/claude/brain-eval/artefatos/c538920` contra o snapshot congelado sai `0`.
- **F5:** num `CLAUDE_CONFIG_DIR` e num `HOME` temporários, instalar o pacote (`npm pack` + `npm i -g <tgz>` com prefixo temporário), rodar `brain install-mcp`, adicionar o marketplace local e os dois plugins, e abrir uma sessão em `examples/loja-exemplo`. A pergunta-demo chega à decisão, ao PR e ao arquivo. `brain doctor` não mostra erro, e `sem-dominio.mjs` sai `0`.
- **F6 (Leonardo):** o repo é **renomeado/transferido no lugar** (decisão #3822: mantém issues, estrelas e forks), então issues, PRs e comentários vão junto e não são apagados pelo `filter-repo`. Depois do `filter-repo` e do push: `git log --all -- <cada caminho de purgar.txt>` sai vazio num clone novo; `git ls-remote origin 'refs/pull/*'` é conferido, e, como as refs de PR antigas continuam apontando para os commits antigos, o Leonardo abre o pedido ao suporte do GitHub para remover as refs de PR e as views em cache dos commits purgados; `sem-dominio.mjs --github <repo>` sai `0` depois que o Leonardo editou (ou ocultou) cada issue, PR e comentário da lista da F5. `npm view brain-for-work version` mostra `0.1.0`. O marketplace instala os dois plugins numa máquina limpa. A instalação viva migrada passa no `brain doctor`, e as verificações da F1 (3) e (4) se repetem iguais. Inclui o teste em Windows nativo (PowerShell, caminho com espaço), que não há como rodar nesta máquina.

## Plano de testes

Portão de cada fase, pelo `CLAUDE.md` deste repo (`## A esteira`, itens 2 e 3). Sempre com `dist/` recompilado (`npm run build` na worktree). Os testes que sobem servidor apontam `BRAIN_DB` para um snapshot em pasta temporária (feito com `VACUUM INTO` a partir do banco vivo aberto em `readOnly`), nunca para o banco vivo. Código `1` ou `2` em qualquer um: a PR não abre.

**F1**
- `node scripts/config-efetiva-teste.mjs` (novo; sem `gh`, sem `claude`, sem rede). Casos: cópias idênticas (R1.3); `validarPack` aceita o exemplo e recusa cada regra de R1.6 com a mensagem certa, um caso por regra; mescla de cada campo pela regra (sinônimos em união normalizada, severidade campo a campo, categorias com `ordemCategorias` e sem); `resolverMcp` com `scripts/fixtures/config-legado/brain.config.json` (sem chave nova) devolve `bruto` igual a um esperado literal no teste, gerado uma vez na task com o `loadConfig` do `dist/` de `origin/dev` e colado no teste (R1.4); `expandir` estrito lança nos dois casos de hoje e o não estrito devolve `""`; `workspaceDoCwd` com os três casos de R1.7; `renderizarPolitica` do preset sem pack e do pack de exemplo é igual a dois textos esperados literais no teste; CLI `mostrar`, `politica` e `validar-pack` com os códigos `0/1/2`; o aviso de pack divergente; `preset: null` → `politica` sai 1; a fachada `brain-config.js` com o `.cjs` ausente (cópia temporária só com a fachada) cai no `legado` e devolve o mesmo `doCwd`; `injecao.mjs`, `jev.mjs` e `telemetria.mjs` citam `config-efetiva.cjs` na lista do que copiam (asserção estática sobre o texto); `mostrar` não contém o valor de uma variável de ambiente plantada (`BRAIN_TESTE_SEGREDO=xyz`) (R1.8).
- Modo privado do mesmo teste, `--pack <pack privado> --referencia <pasta congelada>`, que roda só nesta máquina: sinônimos efetivos de `resolverMcp` com o config vivo + `pack` iguais, como mapa de conjuntos, a `sinonimos.json` (R1.5a); `descricoes()` com os exemplos efetivos igual às quatro strings de `tools-list.json` (R1.5b).
- `npm run smoke` (snapshot) e `npm run eval -- --base origin/dev` com `BRAIN_DB=<snapshot>` e `BRAIN_CONFIG=<cópia do config vivo + "pack">` em pasta temporária: código `0`, delta `+0.000` e "Nenhum caso mudou de posição." (R1.5c). O mesmo arquivo serve para base e head, porque o código de `origin/dev` ignora a chave `pack`.
- `node scripts/skills-comum.mjs --check` não é exigido (a F1 não toca `skills/`).

**F2**
- `node scripts/politica-teste.mjs` (novo; também com `BRAIN_WORKSPACES` temporário): o bloco `## Política do workspace` existe, carimbado, nas seis skills; cada marcador `⟨…⟩` usado nelas é um dos nove do bloco, e cada uma das seis usa ao menos um; `gm-triage` não traz mais a lista literal de módulos e manda ler o `## Board`; a saída de `politica --cwd` com um `brain-workspaces.json` temporário apontando `packs/exemplo-comercio` é igual ao texto esperado literal do teste. Modo privado `--pack <privado> --referencia <pasta>`, só nesta máquina: (a) nenhum arquivo de `blocos/dados/` aparece mais no texto das seis skills (R2.1); (b) a saída de `politica --cwd` apontando o pack privado contém cada arquivo de `blocos/dados/` (R2.2).
- `node scripts/gm-spec-sensivel-teste.mjs`: os casos de hoje continuam (com a lista de categorias passada explicitamente), menos as asserções de `:701-713`, que exigem a lista literal de categorias em `gm-spec/SKILL.md`, `docs/esteira-gm.md` e no template: elas passam a exigir o marcador ⟨categorias sensíveis⟩ na skill e a frase nova de `docs/esteira-gm.md:93`. Todo caso que chama o CLI exporta `BRAIN_WORKSPACES` para um arquivo temporário (nunca a config viva da máquina). Casos novos: registro legado de 4 chaves numa política de 3 → `consultar` igual e `uniao` mantém a 4ª (R2.4); rodada nova grava `politica` (R2.5); ordem das categorias de saída pela regra; `as três`/`as quatro`/`todas as 11` em `montarLinha`; sem Jev, com 4 categorias, a linha `Jev indisponível (as quatro)` (R2.6); `--categorias` com e sem pack; módulo do resolvedor ausente → código 2. Fixtures novos usam a categoria fictícia `precificacao`.
- Modo privado do teste anterior, ou um script avulso fora do repo: as 5 linhas de `consultar.jsonl` reproduzidas (R2.4).
- `node scripts/gm-ship-merge-teste.mjs` (o `--consultar` continua o contrato do `merge-dev.mjs`).
- `node scripts/skills-comum.mjs --check` e `node scripts/skills-comum-teste.mjs`. `node scripts/gm-triage-jev-teste.mjs`, porque `skills/gm-triage/` muda.
- `node scripts/config-efetiva-teste.mjs` (o portão da F1, porque o teste da política o usa).

**F3**
- `node brain-mcp/scripts/memoria-teste.mjs` (novo; usa `scripts/gh-falso.mjs` pelo `PATH`, sem rede): `alvoDoEscopo` em cada linha de R3.1–R3.3, inclusive `escrita: {}`, `escrita.comentarioNoCard: []`, forma qualificada em config legada (não publica) e o caso de dois repos com o mesmo número; `registrarDecisao` contra banco temporário devolve `publicacao` e o `gh` falso recebe exatamente um `issue comment` no repo certo (ou nenhum); `grafo.resolver` qualificado (R3.5) num banco temporário com `card:a#7` e `card:b#7`; `dataDir` com e sem `BRAIN_DATA` e `dados` (R3.6); `read_doc` recusa link simbólico para fora e tolera raiz inexistente (R3.7); `cli.ts` grava os espelhos em `dataDir`.
- `npm run smoke` e `npm run eval -- --base origin/dev`, como na F1 (o eval tem de dar código `0` e "Nenhum caso mudou de posição.").
- `node scripts/config-efetiva-teste.mjs` (a F3 lê `escrita`/`dados` pelo resolvedor).

**F4**
- `npm run eval:exemplo`: código `0`, a pergunta-demo no rank 1, e o `nDCG@5` obtido registrado no README como referência (R4.1, R4.2).
- `npm run concorrencia` (cobre o `eval.mjs`), mais casos novos nele para `--base-artefato` com pasta sem `dist/index.js` (código 2), `--base-artefato` junto com `--base` (código 2) e argumento desconhecido (código 2).
- `node scripts/artefato.mjs --ref c538920 …` e `node scripts/eval.mjs --base-artefato <ele>` contra o snapshot com o golden privado: código `0`, delta `+0.000` (o head é o mesmo código) (R4.3, R4.4).
- `npm run smoke` sem `BRAIN_SMOKE_CASOS` igual a hoje, e com um arquivo de casos do exemplo contra o índice do exemplo (R4.5).
- `npm run eval -- --base origin/dev` continua saindo `0` (o modo antigo não quebrou).

**F5**
- Tudo das fases anteriores, nos caminhos novos. `node scripts/gm-frente-teste.mjs` com os dois formatos de `PROXIMO` (R5.4). `node scripts/sem-dominio.mjs --termos <privado>` sai `0` (R5.7). Instalação limpa da `## Verificação pós-deploy` F5, roteirizada num script de prova (`scripts/prova-instalacao.mjs`) que usa `claude-falso.mjs` para a sessão e confere `claude mcp list`, `plugin.json` e `brain doctor` (R5.2, R5.3, R5.5). `npm pack --dry-run` lista só o que está em `files` (R5.5).

**F6–F8**: a verificação de cada uma é a da seção acima e os critérios do card.

## Technical Decisions

- **Profundidade Completa, 8 fases** (cofre #3835). Mexe no formato da config e do `sensibilidade.json`, na superfície das tools e no processo de instalação. Pela regra do `CLAUDE.md` deste repo, cada um desses já pede rota Completa. F4 é Curta: só acrescenta exemplo e um modo de comparação, sem formato em disco nem tool. F6–F8 são Curta porque não têm código; a rota ali só registra que não há spec nova a fazer.
- **Resolvedor CJS em cópias conferidas** (cofre #3836). É o único formato que os três consumidores carregam sem build próprio. Com `allowJs`, cada ref compila o seu, e o `--base` não mistura versões (medido).
- **Pack explícito, sem descoberta por convenção** (cofre #3836). O repo público não pode guardar o vocabulário de domínio, então ele só volta por um arquivo privado declarado. O "sem mexer em nada" do argumento fica atendido assim: nada quebra e nada novo é obrigatório. A equivalência de domínio pede as duas linhas `pack`, aplicadas no mesmo passo do `sync push`, que já é do Leonardo.
- **Política nas skills por passo explícito de Bash** (cofre #3837). As skills instaladas valem para os dois workspaces da máquina; só a resolução por `cwd` na hora de rodar dá a política certa a cada um. A injeção `!` fica para depois de medida em `claude -p`.
- **Categorias do preset: dado, deploy, migration** (cofre #3837). São as três da norma que não dependem de domínio. A quarta de hoje é de domínio e vai para o pack privado. Nada de categoria genérica inventada.
- **Ordem e união pelo registro** (cofre #3837). Mantém a `linha` das specs antigas byte a byte e torna "sensível uma vez, sensível sempre" independente da política vigente.
- **Alvo qualificado e opt-in de escrita** (cofre #3838, emendado pelo #3841). Ambiguidade medida (#3834). Permissão de escrita só na config da máquina, nunca no pack. Forma qualificada publica só com opt-in explícito, porque o cofre vivo tem centenas de decisões com escopo `repo#n`, inclusive do repo público, que hoje ficam locais.
- **MCP fora do plugin, com o nome `brain`** (cofre #3839). Plugin prefixa o nome das tools (medido), e a #3828 exige `mcp__brain__*`.
- **`planning/` histórico sai do repo público** (cofre #3840). Só assim E1 vale sem reescrever registro histórico.
- **Prova de equivalência por igualdade determinística, além do eval** (cofre #3833). O golden atual discrimina uns 11 casos neste índice; sinônimo perdido pode passar pela média.
- **Eval entre artefatos (parecer §5).** Antes de mover pastas ou reescrever o histórico, o artefato de `c538920` é montado e guardado (F4). Depois, toda comparação é `--base-artefato <release anterior>` contra o head, com `--config-*` para a config equivalente de cada lado e o mesmo snapshot. Quando os repos se separarem, o repo privado roda o mesmo `eval.mjs` do pacote publicado (que vai em `files`) com o golden privado e dois artefatos: o último release fixado pela empresa e o candidato.

### Onde esta spec diverge do parecer

1. **npm primeiro, plugins depois** → plugins e npm na mesma fase (F5), com o plugin como caminho de instalação principal. Motivo: decisão #3821. O npm continua existindo porque a CLI `brain` (servidor, doctor, `install-mcp`) precisa de um `bin`.
2. **Plugins `claude-context` e `gm`, com o MCP dentro do plugin** → plugins `brain` e `gm`, e o MCP registrado fora do plugin. Motivo: "claude" no nome fere a #3828, e servidor dentro de plugin muda o nome das tools (medido).
3. **Repo novo a partir de snapshot revisado, sem force-push** → histórico do repo atual reescrito pelo Leonardo (F6). Motivo: decisão #3822. O que o parecer protege (o histórico de trabalho) fica num clone espelho privado guardado antes.
4. **Um processo MCP e um diretório de dados por workspace já** → diretório de dados configurável e alvo qualificado agora (F3); um workspace por config só para instalação nova (quickstart, F5). Motivo: separar o índice vivo desta máquina é migração sem prova de equivalência, e a busca cruzada entre os dois workspaces é usada hoje.
5. **Idioma das mensagens como configuração do preset, com golden nos dois idiomas** → mensagens das skills seguem em pt-BR na v0.x; docs em inglês com pt-BR ao lado; nenhuma promessa de paridade de busca em inglês. Motivo: #3822 decide o idioma do lançamento, não o das mensagens; traduzir as skills é outro épico.
6. **Desligar o registro de conteúdo da tabela `uso` na distribuição pública** → fica como está; a F5 só documenta, em `docs/security.md`, o que `uso` grava. Motivo: o card põe telemetria fora do escopo, e o `colher` do golden depende desses argumentos.
7. **Separar `peso/` como projeto próprio** → `peso/` fica onde está, sem mudança. Motivo: fora do escopo do card, e ele não tem termo de domínio.
8. **Validação de workspace em `read_doc` e fronteira na seleção de workspace** → adotado: fronteira de pasta em `workspaceDoCwd` (F1) e `realpath` em `read_doc` (F3).
9. **`brain doctor`** → adotado: `config-efetiva.cjs mostrar` na F1, exposto como `brain doctor` na F5.
10. **Pack que não concede permissão** → adotado e endurecido: `escrita` em pack é erro de validação.

## Coding Standards

- Mesmo estilo do repo: comentários em pt-BR explicando o porquê, sem dependência nova (o resolvedor é Node puro), `node:` nos imports, LF, sem BOM.
- Os testes novos seguem o molde de `scripts/gm-spec-sensivel-teste.mjs`: script Node único, `afirmar`, código `1` vermelho e `2` erro de ambiente, sem `gh`, `claude` ou rede de verdade (falsos de `scripts/`).
- Nenhum termo de domínio do consumidor privado entra em arquivo novo do repo. Exemplos usam a loja fictícia (`loja-api`, `#214`, `estornoParcial.ts`, `precificacao`).
- Nada além do especificado: sem esquema JSON separado, sem comando de migração de config, sem injeção `!`, sem novo idioma de mensagem.
- Bloco comum só se edita na fonte (`skills/_comum/`) e se carimba com `node scripts/skills-comum.mjs`.
