# Esteira agêntica: o Claude conduz, com painel de papéis, revisão tratada e teste de QA — Spec

> **Rascunho 2 (02/12/2026), depois do painel.** O rascunho 1 passou por cinco papéis independentes (arquiteto pelo GPT/Codex; segurança, QA, produto e dev do domínio pelo Claude). O que mudou e o que não foi acatado está em `## Pareceres do painel`.

## References
- Card: [#113](https://github.com/leonardo-amaral-3/claude-brain/issues/113), repo `leonardo-amaral-3/claude-brain` (épico; as fases estão em `## Fases`).
- Decisões do cofre que não se reabrem: #3907 (direção do Leonardo), #3908 (frentes e tasks em paralelo, cada uma com a sua equipe) e #3912 (GPT só com config isolada, sem MCP).
- Emenda o [#100](https://github.com/leonardo-amaral-3/claude-brain/issues/100) e a decisão #3839: o plugin `gm` passa a expor `esteira`, `triage`, `card` e `release`, não mais uma skill por estação. Ver `## Emenda ao #100`.
- Bloqueia a F5 do #100 (campo `Bloqueado` do #105).
- Fica fora daqui o monitor de ambientes ([#114](https://github.com/leonardo-amaral-3/claude-brain/issues/114)). Ele abre card pela `triage` e não depende desta spec para subir.

## Execution
- Repo: `leonardo-amaral-3/claude-brain`. Base: `dev`. Uma branch por fase, `feat/<n da fase>-<slug>`.
- O repo é público. Nada do consumidor privado entra aqui: o que é de domínio vem da política do workspace (F2 do #100).
- Esta spec entra no primeiro commit da F0.

## O problema, medido

| O que | Medida (30/10 a 02/12/2026) |
|---|---|
| Chamadas de `/gm-*` | 1.411 no total: 119 humanas (8%) e 1.292 despachadas (92%). Das humanas, 50 caem em 02 e 03/11 |
| `gm-implement` / `gm-ship` chamados pelo humano | 0 / 1 |
| `gm-prd`, `gm-explore`, `gm-tech-spec` | 0, 0 e 2 chamadas; `gm-tech-spec` é um stub obsoleto |
| O Claude pedindo para o humano rodar `/gm-*` | ~58 pedidos explícitos e 126 respostas terminadas em `PROXIMO: /gm-…`, em 40 sessões humanas |
| Achado de revisão largado, sem card | PRs #64, #71, #76, #91, #110 (4 refutados, nenhum card) e #112 (7 de 8 refutados). G4 sem parecer publicado: #73. Sem G4: #33 e #35 |
| Causas mecânicas | `disable-model-invocation: true` nas 13 skills (`skills/gm-*/SKILL.md:4`). `frente.mjs` não chama `gm-correcao` (zero ocorrências). O parecer bruto não é gravado: a sessão autora transcreve a tabela (`gm-ship/SKILL.md:112-114`). `merge-dev.mjs:99` aceita `refutado:\s*\S.*` e `lerG4` aceita comentário de qualquer autor. A `dev` não tem proteção de branch (API: 404) |

## Fases

O primeiro corte vale na primeira semana (F0). As fases seguintes endurecem o que a F0 abriu. Cada arquivo do repo pertence a uma só fase entre as que rodam ao mesmo tempo (`## Partição de arquivos`). Os contratos entre as fases ficam fixados nesta spec, então ninguém espera o código de outra fase para começar; uma fase só espera outra para mergear quando há dependência real.

| Fase | Pronto quando… | Rota | Depende de |
|---|---|---|---|
| F0 Destravar | O humano passa contexto e o Claude conduz com as skills de hoje, sem pedir comando. Um painel mínimo (só Claude, 3 papéis) julga a spec e as decisões no meio da conversa. As libs da esteira ficam num caminho estável. | Curta | — |
| F1 Painel de papéis | Um papel roda por Claude (`claude -p`) ou por GPT (`codex exec` isolado) com o mesmo contrato. O parecer bruto, imutável e identificado fica gravado. | Completa | F0 |
| F2 Portão de achados | Nenhuma PR abre nem é mergeada com achado sem tratamento, comentário forjado ou QA sem evidência. Quem recusa é um script, um hook e (se o Leonardo aceitar) um status check na `dev` protegida. | Completa | F0; para mergear, F1 e F3 (lê os contratos deles) |
| F3 Critério de aceite e QA | Os critérios ficam no cérebro com uma máquina de estados. O QA roda por adaptador (web, Electron, CLI) e grava evidência verificável. Pular exige origem humana provada. | Completa | F0 |
| F4a Condutor | O condutor abre várias frentes ao mesmo tempo, com teto global de sessões entre processos, orçamento reservado, correção dos achados e retomada sem órfão. Ele despacha passos por um protocolo novo. | Completa | F0 |
| F4b Skill `esteira` | As 10 skills de estação viram passos da `esteira`, lidos sob demanda e cada um na sua sessão. Ficam 4 entradas. | Completa | F0; para mergear, F4a (protocolo) |
| F4c Regras, docs, instalação e ensaio | As regras antigas saem, `install`/`sync` instalam e removem por manifesto, e o ensaio de ponta a ponta prova R1, R8 e R9. | Curta | F1, F2, F3, F4a, F4b |

F1, F2, F3, F4a e F4b rodam ao mesmo tempo, depois da F0.

## Requisitos e critérios de aceite

- **R1 — Sem comando humano.** Dado um contexto em linguagem natural, quando o humano o passa, então o Claude decide a rota e conduz até a PR na `dev` sem pedir nenhum comando. Toda pergunta ao humano carrega `<!-- gm:parada caso=<a-e> -->`. Critério verificável antes do merge da F4c: no transcript do ensaio, nenhuma pergunta ao humano sai sem marcador, e todo marcador está num caso da R9. O `release` fica fora da contagem (é manual por desenho).
- **R2 — Painel por etapa.** Dada uma spec, um plano ou um código, quando a etapa fecha, então existe um parecer `ok` por papel configurado, no contrato, gravado e com `executor` e `modelo`. Uma divergência entre papéis vira item em `divergencias`, nunca média.
- **R2b — Painel sob demanda.** Dada uma proposta do Claude, no meio da conversa, que crie infraestrutura, mova dado para fora da máquina ou do ambiente, mexa em acesso ou credencial, tenha custo recorrente ou seja difícil de desfazer, quando o Claude vai propô-la, então antes ele passa a proposta por `arquiteto` e `seguranca` (subagentes na própria sessão) e mostra ao humano a proposta já com os pareceres. Caso de aceite: "subir o dump do banco para o S3" é barrado ou reescrito antes de chegar ao humano.
- **R3 — Achado sempre tratado.** Dada uma PR, quando ela vai abrir ou ser mergeada, então o portão recusa (código 1, com o motivo) enquanto houver achado sem tratamento. Os tratamentos possíveis:
  - `corrigido em <sha>`: o sha é ancestral do head da PR e não está na `dev` antes dela.
  - `refutado: <evidência>`: a evidência tem `arquivo:linha` ou a saída de um comando. Um achado `alta` refutado exige `concorda: <id de parecer>` de outro papel, conferido contra o JSON desse parecer.
  - `card #<n>`: o card está aberto e cita a PR.
  - `aceito: <motivo>`: só para achado `baixa`, e pode ser em lote.
- **R4 — Critério de aceite no cérebro.** Dado um card com critérios, quando a spec fecha, então cada critério é uma entidade `criterio` ligada ao card. Estados: `aberto → verificado | reprovado | inconclusivo | pulado`. O histórico é só de acréscimo. `verificado` exige evidência (`arquivos`, `sha256` de cada um, `head`). Um push novo na PR devolve os `verificado` a `aberto`, porque a evidência ficou velha. Um texto de critério alterado invalida a evidência.
- **R5 — QA como usuário.** Dada uma mudança com superfície de usuário, quando a fase chega ao portão, então o QA executa cada critério pelo adaptador da superfície (`web-url`, `electron` ou `cli`, declarado na política do repo). A evidência mínima por critério: os passos executados, um print do estado final com a asserção nomeada, o log do console filtrado pela allowlist versionada, o head e o executor. Não há retry na asserção. Uma segunda execução só classifica a falha: se as duas divergem, o critério fica `inconclusivo`, nunca `verificado`. Dados de teste vêm só de seed ou fixture do repo e de host local ou de ensaio, nunca de produção.
- **R6 — Pular QA deixa rastro, e só humano pula.** Dado um pedido humano para não testar, quando ele chega, então o hook `UserPromptSubmit` grava o prompt literal, com hash e horário, num log local só de acréscimo (`<CLAUDE_HOME>/esteira/falas.jsonl`). O critério vira `pulado`, com o id dessa fala. O card recebe `<!-- gm:qa-pulado -->` (quem, por quê, quando, hash), como espelho. O portão confere o log, não o comentário. O agente nunca pula sozinho: sem como testar (app com login e sem fixture, adaptador faltando), é `PARADA caso=c`.
- **R7 — GPT opcional e isolado.**
  - Com o GPT desligado, todos os papéis rodam com Claude.
  - Ligado, os papéis seguem a distribuição. A implementação é sempre Claude, e `seguranca` tem padrão Claude.
  - O GPT roda isolado: `CODEX_HOME` próprio, sem nenhum MCP, cwd numa cópia mínima do artefato e só o envelope.
  - Antes de sair da máquina, o envelope passa por um scanner de segredo. Um achado aborta o envio. O hash do que saiu vai para o parecer.
  - O envio exige opt-in por máquina **e** por repo (allowlist).
  - GPT indisponível, inválido ou bloqueado pela política → o papel roda de novo, do zero, com Claude. O parecer registra `executor_pedido: "gpt"` e o motivo (`timeout`, `invalido`, `bloqueado-por-politica`, `segredo-no-envelope`). Nenhum papel é pulado.
- **R8 — Frentes e tasks em paralelo.** Dado um pedido com duas ou mais frentes independentes, quando a porta de entrada o recebe, então ela abre um card por frente, e as frentes andam ao mesmo tempo, cada uma com a sua equipe. As tasks de uma onda rodam ao mesmo tempo, uma por dev agêntico, cada uma na sua worktree. Teto global de sessões ao mesmo tempo entre todos os processos: a linha `Paralelo` do `CLAUDE.md`. Verificável no ensaio: os intervalos das sessões das duas frentes se sobrepõem, e as tasks de uma onda correm em worktrees distintas ao mesmo tempo.
- **R9 — Paradas humanas, e só elas.** O Claude só para e pergunta (com o marcador do R1) nestes casos:
  - (a) release para `main` e hotfix;
  - (b) escolha de produto sem consenso, isto é, um achado `alta` de `produto` ou `seguranca` que outro papel contesta e que não fecha numa segunda rodada;
  - (c) um item de Validação em Dev que só humano faz, ou um QA impossível;
  - (d) orçamento ou teto da frente estourado;
  - (e) ação irreversível ou que sai do controle: deleção, credencial, custo de nuvem, dado privado para fora da máquina, mudança de permissão ou de configuração de conta.
- **R10 — O humano fica sabendo.** Dada uma frente, quando ela muda de etapa, então o card recebe um resumo curto: o que foi decidido sem ele, as divergências, o que foi refutado e por quê, o custo até ali. Na PR vai o resumo final.
- **R11 — Entrada confiável.** A esteira só aceita como entrada uma issue ou um comentário de autor permitido (`autores` na política; padrão: o dono do repo). Texto de terceiros entra no prompt marcado como dado, nunca como instrução. Papéis e devs não leem comentário de autor externo.

## Contratos

### Protocolo de despacho (substitui `/gm-<skill>` no `-p`)
O condutor abre uma sessão com `claude -p` e um prompt montado: `[esteira passo=<id> card=<repo>#<n> fase=<k>]`, mais o conteúdo de `skills/esteira/passos/<id>.md` (o passo não é skill e não se expande sozinho), mais o argumento. A sessão termina com uma única linha final:
- `PROXIMO: passo:<id> [args]`;
- `PARADA caso=<a-e>: <motivo>`;
- `FIM: <resumo>`.

O `classificar-parada.mjs` e o `claude-falso.mjs` passam a ler esse formato. A forma `PROXIMO: /gm-<skill>` continua aceita só até a F4c (transição).

### Papel
O papel é um arquivo `skills/_papeis/<id>.md`. O frontmatter traz `{id, nome, etapas, tools_claude, precisa_brain}`. O corpo traz o mandato: o que o papel olha, o que conta como bloqueante e a pergunta que ele sempre faz. Um pack pode acrescentar papéis, no mesmo formato.

| Papel | Etapas | Mandato | `precisa_brain` |
|---|---|---|---|
| `produto` | spec-feature, sob-demanda | O problema é real, o recorte resolve, o critério mede o que importa, o humano sente o valor cedo | não |
| `arquiteto` | spec-feature, spec-correcao, plano, codigo, sob-demanda | Cabe na arquitetura, é reversível, não inventa infraestrutura; operação sob falha | não |
| `seguranca` | spec-feature, spec-correcao (sensível), codigo, sob-demanda | Credencial, dado pessoal, superfície, menor privilégio, o que sai da máquina | não |
| `qa` | spec-feature, spec-correcao, qa | Cada critério é testável como usuário; caminho triste, borda, transição | não |
| `dev-dominio` | spec-feature, spec-correcao, plano | O que o código e o histórico dizem; o que a mudança puxa junto | **sim** |
| `revisor` | codigo | Correção, regressão e aderência à spec, com `arquivo:linha` | não |

Um papel com `precisa_brain: sim` roda com GPT só se o envelope levar o resultado de `vizinhanca` e `search_context` já calculado. Senão roda com Claude.

### Rodada e parecer (JSON, `versao: 1`)
- **Rodada:** `rodada = <etapa>-<sha256 do artefato, 12 hex>-<AAAAMMDDTHHMMSS>`, imutável. Cada execução do painel é uma rodada nova, e nada se sobrescreve.
- **Entrada:** `{versao, rodada, papel, etapa, card, repo, range: {base, head}|null, artefato: {caminho, sha256}, contexto_brain?: {...}, instrucao_papel}`.
- **Saída:** `{versao, rodada, id_parecer: "<rodada>/<papel>", papel, etapa, executor, executor_pedido, modelo, head_revisado|null, estado: "ok"|"falhou", motivo, envio_sha256|null, achados: [{id: "<rodada>/<papel>-<n>", severidade, arquivo, linha, titulo, evidencia, sugestao}], divergencias: [{achado_id, papeis_a_favor, papeis_contra}], resumo, ms}`.
- **Gravação:**
  - antes da PR: em `<git-common-dir>/esteira/pareceres/<rodada>/<papel>.json`, fora da árvore, para não mudar o diff revisado;
  - depois da PR: no comentário `<!-- gm:parecer id=<id_parecer> -->`;
  - na spec: no card;
  - o `estado: "falhou"` nunca vale como "sem achados".

### Tratamento (`versao: 1`)
O comentário `<!-- gm:g4 rodada=<rodada> -->` tem uma linha por `id` de achado, com uma das saídas de R3. O portão lê **só** comentários de autor permitido. Uma refutação `alta` cita o `id_parecer` que concorda.

### Critério (`versao: 1`)
Entidade `criterio:<repo>#<card>/<k>`, ligada a `card:<repo>#<card>`. Campos: `{texto, texto_sha256, estado, evidencia: {arquivos[], sha256[], head, executor}|null, fala_id|null, historico[]}`. A tool `criterio` do MCP faz `registrar`, `transicionar` e `listar`, e recusa uma transição sem os campos que o estado exige.

### Evidência de QA, por repo
A política do repo diz onde a evidência mora:
- `repo`: em `planning/<n>-<slug>/qa/`, só para repo privado;
- `local`: em `<WS>/claude/qa/<repo>/<card>/`, fora do repo, com só os hashes na PR. É o padrão para repo público.

O teto é de 5 MB por critério. Antes de qualquer print ir para repo público, ele passa por revisão de mascaramento, que é um passo do papel `seguranca`.

### Config (`painel`, `qa`, `autores` na política, `versao: 1`)
```json
{"painel": {"versao": 1, "gpt": false,
            "distribuicao": {"arquiteto": "alternar", "revisor": "alternar"},
            "por_etapa": {"spec-feature": ["produto","arquiteto","seguranca"],
                          "spec-correcao": ["dev-dominio","qa","seguranca?"],
                          "plano": ["arquiteto","dev-dominio"],
                          "codigo": ["revisor","arquiteto","seguranca?"],
                          "sob-demanda": ["arquiteto","seguranca"],
                          "qa": ["qa"]},
            "teto_sessoes": null, "orcamento_por_frente": {"sessoes": 40, "usd": null}},
 "qa": {"superficie": "web-url|electron|cli", "evidencia": "local|repo", "console_allowlist": "<arquivo>"},
 "autores": ["<dono do repo>"]}
```
- Precedência: preset → pack → workspace, como no resolvedor do #100. Listas substituem, não somam.
- `seguranca?` = só quando a spec é sensível (`sensivel.mjs`).
- `alternar` = Claude no card par, GPT no card ímpar.
- `teto_sessoes: null` = a linha `Paralelo`.
- O orçamento é medido em **sessões** (a assinatura não é cobrada em USD) e, quando há API paga, também em USD (`--max-budget-usd`).
- O padrão de `spec-feature` são 3 papéis. `qa` e `dev-dominio` entram quando a spec tem superfície de usuário ou toca código existente.

## Implementation Details

### F0 — Destravar (o corte da primeira semana)
- Tira `disable-model-invocation` de todas as `gm-*`, **menos** `gm-release` e `gm-hotfix`.
- Uma skill `skills/esteira/SKILL.md` fina e invocável pelo modelo: recebe contexto, faz a triagem e conduz chamando as skills existentes, ou o `gm-frente` para épicos, sem pedir comando. O texto da description é curto e casa com pedidos de entrega ("implementa", "corrige", "faz a feature", um resumo colado). O corpo é curto: o roteamento e as paradas da R9.
- R2b já na F0: a `esteira` e o `_comum/convencoes.md` mandam, antes de qualquer proposta da R2b, lançar `arquiteto` e `seguranca` como subagentes (Agent tool, contexto novo, só leitura), com os mandatos de `skills/_papeis/`. Os três papéis da F0 (`produto`, `arquiteto`, `seguranca`) entram aqui; F1 completa os outros.
- Na spec (`gm-spec`), o revisor de IA único vira os 3 papéis em paralelo, como subagentes.
- Mover sem mudar comportamento: `skills/gm-ship/merge-dev.mjs`, `skills/gm-spec/sensivel.mjs` e `skills/gm-frente/ondas.mjs` vão para `skills/_esteira/lib/`. O caminho antigo vira um reexport de uma linha. Assim F1, F2, F4a e F4b editam um caminho que nenhuma fase apaga.
- Regras do `CLAUDE.md` do repo e do `templates/CLAUDE.example.md`: "skills `gm-*` têm `disable-model-invocation`… peça o comando ao usuário" vira "o Claude conduz pela `esteira`; o humano é chamado só nos casos da R9". "Nada de commit sem aprovação explícita" vira "commit e push na branch da frente são do Claude; merge na `dev`, ver a pergunta 1; `main`, só humano". A parte do workspace `pessoal` (fora deste repo) o Leonardo aplica pelo `sync.sh`.
- Teste: `skills-comum.mjs --check`, `gm-frente-teste.mjs` e `gm-ship-merge-teste.mjs` passam sem mudança de comportamento.

### F1 — Painel de papéis
- `skills/_papeis/*.md`: os seis papéis.
- `skills/_esteira/painel.mjs <etapa> --card <repo>#<n> --artefato <p> [--range a..b]`: lê a config efetiva, reserva as vagas no semáforo global (F4a expõe a lib; até lá, usa o `Paralelo` local) e roda os papéis da etapa em paralelo.
  - **Executor Claude:** `claude -p` com o mandato e `--settings` sem hooks. `--tools Read,Grep,Glob` mais `Bash(git diff *)`, `Bash(git log *)` e `Bash(git show *)`, e só as tools de leitura do brain (`search_context`, `read_doc`, `vizinhanca`, `feature_timeline`). `--disallowedTools` para o resto.
  - **Executor GPT:** `CODEX_HOME=<tmp>` com uma config mínima sem `mcp_servers` e `codex exec --sandbox read-only` com cwd numa cópia mínima. Antes, o scanner de segredo (`gitleaks` se estiver instalado; senão, regex do repo) roda sobre o envelope.
  - O JSON é validado contra o esquema. Um JSON inválido ou parcial, um código ≠ 0 ou um timeout (180 s) leva ao fallback Claude.
  - Saída: código 0 quando todos os pareceres estão `ok`; 1 quando algum `falhou` depois do fallback.
- `hooks/config-efetiva.cjs` e a cópia em `brain-mcp/src/config-efetiva.cjs` (a F1 é dona das duas): as chaves `painel`, `qa` e `autores` em `CHAVES_POLITICA`/`CHAVES_PACK`, a CLI `painel --cwd` e a resolução de workspace na CLI.
- `scripts/painel-teste.mjs` (executores falsos `BRAIN_PAINEL_FALSO`): o fallback em cada motivo do R7, JSON parcial, codex com código ≠ 0 e stdout válido, timeout no meio, `divergencias`, nenhum papel pulado, nenhum MCP no `CODEX_HOME` e o scanner abortando com um segredo plantado.

### F2 — Portão de achados
- `skills/_esteira/lib/merge-dev.mjs` e `skills/_esteira/portao-pr.mjs` aplicam o R3:
  - autor permitido;
  - um parecer `ok` por papel da etapa `codigo` na última rodada cujo `head_revisado` seja o head da PR, ou um ancestral com diff vazio desde então;
  - a evidência de QA (R5) ou o pulo com `fala_id` válido no log (R6).
- Antes da PR, o portão valida o resultado local, vinculado ao sha. Depois de abrir, publica os comentários. No merge, revalida.
- `hooks/portao-pr.js` (PreToolUse, matcher `Bash`, com duas entradas: `gh pr create *` e `gh pr merge *`) é só o aviso precoce. O controle de verdade é a proteção da `dev` mais o status check (pergunta 2). Também entram no `--disallowedTools` dos despachos: `git push * dev`, `git push --force*`, `git branch -D*`, `gh api -X DELETE*`, `gh repo *`, `gh release *` e `gh api */merge*`.
- `hooks/falas.js` (`UserPromptSubmit`): grava `{ts, sessao, prompt_sha256, prompt}` em `<CLAUDE_HOME>/esteira/falas.jsonl`, só por acréscimo. Essa é a origem do pulo do R6.
- Transição: uma PR sem nenhum `gm:parecer` segue a regra antiga (`gm:g4` como hoje) até o merge da F4c.
- `.github/workflows/portao.yml` (se a pergunta 2 for sim): roda `portao-pr.mjs --so-comentarios` (lê comentários e git, sem rodar suíte) como check obrigatório da `dev`.
- Testes em `scripts/gm-ship-merge-teste.mjs`:
  - achado sem linha;
  - sha fora do range;
  - squash/rebase;
  - card fechado ou sem citar a PR;
  - `alta` refutado sem `concorda`;
  - `concorda` que não bate com o JSON;
  - comentário de autor não permitido;
  - parecer `falhou`;
  - pulo sem fala no log;
  - comandos compostos no hook (`cd x && gh pr create`);
  - o fluxo antigo de ponta a ponta (transição).

### F3 — Critério de aceite e QA
- `brain-mcp/src/`: a entidade `criterio`, a tool `criterio` com a máquina de estados do R4 e o comentário público só com `escrita.comentarioNoCard`. O portão do repo: `npm run smoke` e `npm run eval -- --base origin/dev`.
- `skills/_esteira/qa/`: um adaptador por superfície.
  - `web-url`: Playwright com perfil limpo.
  - `electron`: `_electron.launch` do Playwright; no Linux sem display, `xvfb-run`.
  - `cli`: execução com captura.
  - Uma fila por repo (trava em `<git-common-dir>/esteira/qa.lock`), porque o smoke e o Playwright do `operations-center` usam `workers: 1` e `flock`.
- `skills/esteira/passos/qa.md` (a F3 é dona deste arquivo): o roteiro.
- `examples/qa-bug/`: um app web mínimo com um bug semeado. O QA precisa dar `reprovado`, o que funciona como teste de mutação do próprio QA.
- `scripts/qa-teste.mjs`: as transições inválidas são recusadas, um push devolve `verificado` a `aberto`, a allowlist do console funciona, a classificação `inconclusivo` está certa e o app com bug dá `reprovado`.

### F4a — Condutor (`skills/gm-frente/frente.mjs` → `skills/_esteira/condutor.mjs`)
- Protocolo de despacho do `## Contratos`. O condutor chama o passo `entregar`, que corrige os achados e só então abre a PR.
- **Semáforo global entre processos:** um diretório de vagas em `~/.claude/esteira/vagas/` com `flock` por vaga e PID. Toda sessão (dev, papel, QA, fallback) reserva a vaga antes de nascer. Uma vaga de PID morto é recolhida.
- **Orçamento:** uma reserva por tentativa, persistida no estado da frente antes do disparo, de modo que reiniciar não zera o teto. Estouro → `PARADA caso=d`.
- **Retomada:**
  - a intenção é gravada antes de lançar a filha, e o PID logo depois;
  - na retomada, o condutor reconcilia processos vivos, pareceres já gravados e branches de task já integradas;
  - uma worktree suja é preservada e listada, nunca apagada.
  - Testes de queda entre lançar e gravar o PID, e entre o merge da task e a remoção da worktree.
- **Várias frentes:** um condutor por frente, todos sob o mesmo semáforo.
- **Resumo por etapa no card (R10).**
- `scripts/gm-frente-teste.mjs`, `classificar-parada*.mjs` e `claude-falso.mjs` são atualizados para o protocolo.

### F4b — Skill `esteira` completa
- `skills/esteira/SKILL.md` (parte da fina da F0) e `skills/esteira/passos/{especificar,planejar,implementar,entregar}.md` (o `qa.md` é da F3). Cada passo leva o essencial do inventário:
  - premissas medidas, crítica adversarial e sensível (especificar);
  - ondas e `Toca:` disjunto (planejar);
  - os protocolos de desvio (implementar);
  - G4 e correção (entregar).
  A cerimônia não vai junto.
- Cada passo roda na sua própria sessão. A `esteira` nunca carrega todos os passos num contexto só.
- Saem como skill: `gm-prd`, `gm-tech-spec`, `gm-explore`, `gm-spec`, `gm-plan-tasks`, `gm-implement`, `gm-ship`, `gm-correcao` e `gm-frente`. O `gm-hotfix` vira o modo S1 do `release`.
- Ficam como entrada: `esteira`, `triage`, `card` e `release`. A `triage` absorve os achados do implement e o post-mortem do hotfix. Os nomes publicados são `esteira`, `gm-triage`, `gm-card` e `gm-release`, para não colidir com nomes genéricos (no plugin: `/gm:triage` etc.).
- `scripts/skills-comum.mjs` carimba também `esteira`, `skills/esteira/passos/*` e as 4 entradas.
- Corrige as 6 inconsistências do inventário, entre elas tirar das skills as regras específicas de um workspace (vão para a política e o pack) e a revisão humana do hotfix contra o delta 3.

### F4c — Regras, docs, instalação e ensaio
- `docs/esteira-gm.md` reescrito para o fluxo novo, e `CLAUDE.md`, `templates/` e `_comum/convencoes.md` (o `Modo despachado` vira a regra padrão; `Como perguntar` vale só para a R9).
- `install.sh`/`install.ps1` e `sync.sh`/`sync.ps1`: um manifesto do que a esteira instala (skills, hooks `portao-pr.js` e `falas.js` em `HOOKS_VERSIONADOS`). O `sync push` remove o que saiu do manifesto, com a lista antes e a confirmação do Leonardo. O `doctor` avisa sobre skill antiga ainda instalada.
- O `hooks/brain-contexto.js` passa a injetar contexto também pelo marcador `[esteira passo=…]` (hoje ele usa o argumento de `/gm-*`).
- **Ensaio de ponta a ponta** (`scripts/esteira-ensaio.mjs`) num repo de brinquedo local com `gh` falso com estado (PRs, comentários, issues) e `claude` real com orçamento baixo. Ele prova:
  - um contexto com duas frentes vira duas PRs, com sessões que se sobrepõem no tempo e tasks de uma onda em worktrees distintas ao mesmo tempo;
  - zero pergunta sem marcador;
  - os cenários induzidos de orçamento estourado (`caso=d`) e de escolha de produto sem consenso (`caso=b`) param;
  - um cenário que não deve parar não para.

## Partição de arquivos

| Fase | Arquivos |
|---|---|
| F0 | `skills/esteira/SKILL.md` (versão fina), `skills/_papeis/{produto,arquiteto,seguranca}.md`, o frontmatter das `skills/gm-*/SKILL.md`, `skills/gm-spec/SKILL.md` (o revisor vira painel), `skills/_comum/convencoes.md` (R2b), `skills/_esteira/lib/*` (a mudança), os reexports nos caminhos antigos, `CLAUDE.md` (regras), `templates/CLAUDE.example.md` (regras) e `planning/113-esteira-agentica/spec.md` |
| F1 | `skills/_papeis/{qa,dev-dominio,revisor}.md`, `skills/_esteira/painel.mjs`, `scripts/painel-teste.mjs`, `hooks/config-efetiva.cjs`, `brain-mcp/src/config-efetiva.cjs` e `scripts/config-efetiva-teste.mjs` |
| F2 | `skills/_esteira/lib/merge-dev.mjs`, `skills/_esteira/portao-pr.mjs`, `hooks/portao-pr.js`, `hooks/falas.js`, `.github/workflows/portao.yml` e `scripts/gm-ship-merge-teste.mjs` |
| F3 | `brain-mcp/src/{grafo,tools,descricoes}.ts` e o arquivo novo `criterio.ts`, `skills/_esteira/qa/**`, `skills/esteira/passos/qa.md`, `examples/qa-bug/**` e `scripts/qa-teste.mjs` |
| F4a | `skills/_esteira/condutor.mjs`, `skills/gm-frente/**` (vira reexport e depois sai na F4b), `scripts/gm-frente-teste.mjs`, `scripts/classificar-parada*.mjs`, `scripts/claude-falso.mjs` e `skills/_esteira/lib/ondas.mjs` |
| F4b | `skills/esteira/SKILL.md` (completa), `skills/esteira/passos/{especificar,planejar,implementar,entregar}.md`, a remoção das 9 skills, `skills/gm-{triage,card,release}/**`, `skills/gm-hotfix/**` (sai) e `scripts/skills-comum.mjs` |
| F4c | `docs/**`, `skills/_comum/convencoes.md` (Modo despachado e Como perguntar), `install.*`, `sync.*`, `hooks/brain-contexto.js` e `scripts/esteira-ensaio.mjs` |

A F0 é dona de `skills/esteira/SKILL.md` e de `_comum/convencoes.md` só até mergear; depois a F4b e a F4c ficam com eles. F1 e F3 não dividem arquivo: a F3 usa a tool `criterio`, e a F1, o `config-efetiva.cjs`.

## Emenda 1 (02/12/2026, início da F0)
O que roda instalado (libs, painel, portão, condutor e QA) mora em `skills/_esteira/`, não em `scripts/esteira/`. O `sync.sh` (`:87-89`) só instala as pastas de `skills/` e uma lista fixa de `hooks/`, então `scripts/` nunca chega a `~/.claude/`, e uma skill instalada que apontasse para lá quebraria. Os testes continuam em `scripts/*-teste.mjs`. O caminho da config-efetiva visto de `skills/_esteira/lib/` tem um nível a mais (`../../../hooks` no repo, `~/.claude/hooks` instalado).

## Emenda ao #100
- Muda a R5.2/R5.4 do #100 e a decisão #3839: o plugin `gm` expõe `/gm:esteira`, `/gm:triage`, `/gm:card` e `/gm:release`. A lista da R5.7 (`skills/{gm-correcao,gm-hotfix,gm-implement,gm-spec,…}`) passa a valer sobre `skills/esteira/**`, `skills/_papeis/**` e as 3 entradas.
- A emenda é registrada pelo `lembrar` (escopo `claude-brain#100`) e no comentário `gm:spec` do #100, no G2 desta spec.

## Plano de testes
O portão de cada fase segue o `CLAUDE.md` do repo, mais os testes de cada fase acima. A F4c só mergeia com o ensaio verde.

## Rollback
- Por fase: revert do merge na `dev`.
- A F4c tem o caminho de volta ensaiado: com uma PR em voo, revert da F4c/F4b, `sync push`, e o manifesto remove a `esteira` e os passos instalados. O portão aceita o G4 antigo enquanto houver PR sem `gm:parecer`.
- A F0 é reversível com um revert: só frontmatter, regras e uma skill nova.

## Technical Decisions
- **`claude -p` para os papéis das etapas, subagente para o sob-demanda.** O parecer de etapa precisa de contexto limpo, artefato próprio e o mesmo jeito de rodar no despacho, e o `claude -p` dá isso. O sob-demanda (R2b) acontece no meio da conversa e precisa ser rápido. Um subagente na própria sessão serve, e o parecer dele aparece na hora para o humano.
- **GPT pelo `codex exec` isolado, não pela API.** O Codex CLI está instalado e logado na máquina, e não existe `OPENAI_API_KEY`. A config padrão do Codex carrega os MCPs do brain e da AWS. Por isso o isolamento (`CODEX_HOME` próprio) é obrigatório (#3912). O Jev é um classificador sim/não e fica para o que já faz.
- **Controle em três camadas.** O hook é o aviso precoce. O script vale no fluxo da esteira. A proteção da `dev` com status check vale contra qualquer caminho (`gh api`, `git push`). O hook sozinho é contornável (seg-4).
- **A origem do pulo vem do log de falas, não do comentário.** Comentário em repo público pode ser forjado, e o agente usa o mesmo token do humano (seg-5).
- **Orçamento em sessões.** A assinatura não é cobrada em USD. O USD só entra quando há API paga.
- **Workflows e agent teams ficam fora.** O workflow exige opt-in por sessão, e o team é experimental e não roda em `-p`. O `claude -p` sob o condutor é o mecanismo já provado (#78).
- **Release e hotfix continuam manuais.** São o único lugar em que o erro chega em produção.

## Perguntas para o Leonardo
1. **Merge na `dev`:** com o portão verde, o QA verificado e o painel ok, o Claude mergeia sozinho na `dev`, e você valida na 🧪 antes da release? Proposta: sim, a partir da F2 (antes dela, o merge continua com você).
2. **Proteger a `dev`:** ligar a proteção de branch (PR obrigatório e check `portao` obrigatório) no `claude-brain`, e depois no `operations-center`? Isso muda a configuração dos repos, e por isso é decisão sua. Proposta: sim, e eu ligo quando você autorizar.
3. **GPT:** em quais repos o GPT pode receber spec e diff? Proposta: só no `claude-brain`, que já é público. Nos repos privados, só com a sua liberação, repo a repo.
4. **Teto:** quantas sessões ao mesmo tempo, somando todas as frentes, e quantas sessões por frente antes de parar? Proposta: o `Paralelo` atual (3) e 40 sessões por frente.

## Pareceres do painel

Rodada do rascunho 1, em 02/12/2026. Os pareceres completos estão no scratchpad do orquestrador.

| Papel | Executor | Veredito |
|---|---|---|
| arquiteto | GPT (`codex exec`, config padrão; ver #3912) | Refazer: os contratos entre as fases e a operação sob falha |
| segurança | Claude | Aprovar com ajustes (seg-1 a seg-6 antes de F1/F2) |
| QA | Claude | Aprovar com ajustes (qa-1 a qa-5) |
| produto | Claude | Aprovar com ajustes (pm-1 a pm-3) |
| dev do domínio | Claude | Refazer a F4; F1 a F3: aprovar com ajustes |

**Acatados e onde entraram:**

| Achado | Onde entrou |
|---|---|
| pm-1 (valor só no fim) | F0 |
| pm-2 (decisão no meio da conversa) | R2b |
| pm-3 (R9) | R9 (b) verificável e (e) |
| pm-4 (burocracia) | `aceito:` para `baixa` e 3 papéis por padrão |
| pm-5 | R6 (só humano pula) |
| pm-6 | orçamento em sessões |
| pm-7 | R10 |
| pm-8 | R1 com marcador |
| qa-1 | R1 com marcador |
| qa-2 | R4 com estados e evidência |
| qa-3 | adaptadores, fila e dados de fixture |
| qa-4 | ensaio com `gh` falso com estado e cenários induzidos |
| qa-5 | transição por versão na F2 |
| qa-6 | R5 sem retry |
| qa-7 | `divergencias` |
| qa-8 | R3 por ancestralidade e card que cita a PR |
| qa-9 | R6 pelo log de falas |
| qa-10 | evidência por repo |
| qa-11 | `examples/qa-bug` |
| qa-12 | `painel-teste` |
| qa-13 | evidência mínima |
| seg-1 | R7 isolado |
| seg-2 | opt-in por repo e scanner |
| seg-3 | tools de leitura e `--settings` |
| seg-4 | três camadas e pergunta 2 |
| seg-5 | autor permitido e log de falas |
| seg-6 | R11 |
| seg-7 | `--disallowedTools` |
| seg-8 | evidência local e mascaramento |
| seg-9 | motivo `bloqueado-por-politica` |
| seg-10 | semáforo global |
| seg-11 | `seguranca` com padrão Claude |
| arq-1 | resultado local vinculado ao sha, publicado depois |
| arq-2 | rodada imutável e ids completos |
| arq-3 | dependência F2→F3 e um dono para `qa.md` |
| arq-4 | reserva persistida |
| arq-5 | intenção antes do PID e reconciliação |
| arq-6 | rollback por manifesto e transição |
| arq-7 | precedência e listas substituem |
| dev-1 | protocolo de despacho |
| dev-2 | `## Emenda ao #100` |
| dev-3 | mudança das libs na F0 e partição |
| dev-4 | semáforo entre processos |
| dev-5 | regras que mudam e `release` fora da métrica |
| dev-6 | F4 partida em F4a, F4b e F4c |
| dev-8 | manifesto, `CHAVES_*`, cópia do `.cjs` e `skills-comum` |
| dev-9 | limpeza pelo manifesto |
| dev-10 | contexto pelo marcador |
| dev-11 | passos sob demanda, um por sessão |
| dev-12 | duas entradas no hook; o merge pelo script não passa pelo hook, e por isso a proteção da `dev` |
| dev-13 | `precisa_brain` |

**Não acatados:**
- O "Refazer" geral do arquiteto: o desenho de base (ondas, worktrees e estado persistido) foi mantido, como o próprio parecer reconhece. O que ele pedia para refazer, contratos e falha, foi refeito.
- qa-4 pedia um repo sandbox real no GitHub. Ficou o `gh` falso com estado, porque um repo real cria conta e estado externo, e o ensaio precisa rodar sem rede de escrita. A proteção de branch é a parte que só o GitHub real prova, e ela fica na Validação em Dev.
- dev-7 e dev-14 só confirmam a spec e não pedem mudança.
