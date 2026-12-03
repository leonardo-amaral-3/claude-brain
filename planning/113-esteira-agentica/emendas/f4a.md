# Emendas da F4a (#119) — Condutor

Registradas no plano de tasks (02/12/2026). Nenhuma muda contrato com outra fase: todas preenchem
lacunas da `### F4a` consumindo os contratos de `## Contratos` como estão, e o que a F1, a F2 e a F3
já entregaram (`painel.mjs`, `portao-pr.mjs`, `lib/proibidos.mjs`, `passos/qa.md`) é usado sem
reescrita.

## E1 — A lógica do condutor em módulos novos de `skills/_esteira/lib/`

A partição dá à F4a `skills/_esteira/condutor.mjs`, `skills/gm-frente/**`, `lib/ondas.mjs` e os
scripts de teste. Para que vários devs trabalhem ao mesmo tempo, as peças independentes ficam em
módulos **novos**, que nenhuma outra fase possui:

- `skills/_esteira/lib/vagas.mjs` — o semáforo global entre processos (E2);
- `skills/_esteira/lib/despacho.mjs` — o protocolo de despacho: montar o prompt e julgar a linha final (E3);
- `skills/_esteira/lib/frente-estado.mjs` — o estado da frente: troca atômica, orçamento por tentativa,
  intenção antes do lançamento e PID depois, e as primitivas de reconciliação da retomada.

Cada módulo tem o seu teste (`scripts/<modulo>-teste.mjs`), e o `scripts/gm-frente-teste.mjs` passa a
rodá-los todos. Assim o comando que o `CLAUDE.md` já manda para `skills/_esteira/lib/` e
`skills/gm-frente/` cobre a F4a inteira, sem mudar o `CLAUDE.md` (que é da F0/F4c).

## E2 — A vaga é um arquivo ligado atomicamente com o PID, não um `flock`

**Spec** (`### F4a`): "um diretório de vagas em `~/.claude/esteira/vagas/` com `flock` por vaga e PID".

**Medido:** o Node (v26 nesta máquina) não tem `flock` no `fs`. O `flock(1)` existe
(`/usr/bin/flock`), mas só segura a trava enquanto um processo segura o descritor: cada vaga exigiria
um processo-guarda vivo, que é mais um órfão possível — o problema que a retomada existe para evitar.

**Fechado:** a vaga `<CLAUDE_HOME>/esteira/vagas/<k>` (k de 1 ao teto) é tomada pelo mesmo padrão da
trava de QA da F3 (`skills/_esteira/qa/nucleo.mjs`, `comTrava`): conteúdo `<pid> <ficha>` escrito à
parte e ligado com `link` (atômico, falha se já existe); vaga de PID morto é tomada por `rename` e
conferida; só se solta a vaga que ainda é sua. `<CLAUDE_HOME>` = `CLAUDE_CONFIG_DIR` ou `~/.claude`,
como em `lib/qa-evidencia.mjs`. O PID gravado é o da sessão filha depois do lançamento (antes, o do
condutor), para que a vaga continue ocupada se o condutor cair e a filha seguir viva.

## E3 — Transição do protocolo: passo sem arquivo cai no `/gm-<skill>`

**Spec** (`## Contratos` › `### Protocolo de despacho`): o prompt leva o conteúdo de
`skills/esteira/passos/<id>.md`; "a forma `PROXIMO: /gm-<skill>` continua aceita só até a F4c".

**Medido:** nesta base só existe `skills/esteira/passos/qa.md` (F3). `especificar`, `planejar`,
`implementar` e `entregar` são da F4b, que mergeia **depois** da F4a (a F4b depende do protocolo).

**Fechado:** o condutor despacha pelo protocolo novo quando o arquivo do passo existe; quando não
existe, abre a skill de hoje, pelo mapa `especificar → gm-spec`, `planejar → gm-plan-tasks`,
`implementar → gm-implement`, `entregar → gm-ship` (e `entregar --merge → gm-ship --merge`). A linha
final aceita as duas formas (`PROXIMO: passo:<id>`, `PARADA caso=<a-e>:`, `FIM:` e as antigas
`PROXIMO: /gm-…` e `PARADA:`). A F4c tira o caminho antigo junto com o resto da transição.

## E4 — Quem roda o painel da etapa `codigo` é o condutor

**Spec**: o condutor "chama o passo `entregar`, que corrige os achados e só então abre a PR"; o painel
"reserva as vagas no semáforo global (F4a expõe a lib)"; o portão exige um parecer `ok` por papel da
etapa `codigo` na última rodada do head.

**Fechado:** antes de despachar `entregar`, quando não há rodada `codigo` gravada para o head da
branch, o condutor roda o painel **no próprio processo** (`executarPainel` de `painel.mjs`, com
`reservar` ligado às vagas e ao orçamento) e passa a rodada no argumento do passo
(`rodada=<id>`). Se o `entregar` corrige e o head anda, a volta seguinte roda uma rodada nova. Assim o
painel é usado como a F1 o entregou, sem mexer no `painel.mjs`, e toda sessão de papel ocupa vaga e
conta no orçamento. O painel das etapas `spec-*` e `plano` fica dentro dos passos `especificar` e
`planejar` (F4b), como hoje no `gm-spec` da F0. Um `entregar` que também rode o painel não quebra
nada: o portão lê a última rodada do head.

## E5 — O orçamento conta toda sessão que ocupa vaga

**Spec**: "uma reserva por tentativa, persistida no estado da frente antes do disparo".

**Fechado:** cada sessão que ocupa vaga (passo, papel do painel, fallback do papel, QA) consome uma
unidade do orçamento da frente, reservada e gravada no estado antes do disparo. O teto vem de
`painel.orcamento_por_frente.sessoes` da config efetiva (padrão 40); o teto global de vagas vem de
`painel.teto_sessoes`, e `null` é a linha `Paralelo` do `CLAUDE.md` do workspace (padrão 3). A opção
`--paralelo` do `iniciar` continua aceita e vence as duas, para a frente em voo e para os testes.

## E6 — `--orcamento` no `iniciar` e as variáveis de teste do condutor

Registrada na task 5. Não muda contrato com outra fase: são opções do próprio condutor.

- `iniciar --orcamento <n>` é opcional e vence `painel.orcamento_por_frente.sessoes`, como o
  `--paralelo` vence o teto (E5). Serve à frente em voo e aos testes.
- Sem `--paralelo`, o estado guarda `null` e o teto é resolvido no começo do `conduzir`: `--paralelo`,
  depois `painel.teto_sessoes`, depois a linha `Paralelo` do `CLAUDE.md` do workspace, depois 3.
- `ESTEIRA_PASSOS_DIR` troca a pasta dos passos (os testes apontam para uma pasta controlada, para os
  cenários de hoje não mudarem quando a F4b escrever os passos). `GM_FRENTE_VAGA_ESPERA_MS` (padrão
  24 h) e `GM_FRENTE_VAGA_PASSO_MS` (padrão 250 ms) controlam a espera por vaga.
- `GM_FRENTE_QUEDA` (só para teste: `pid`, `pid:<estação>` ou `merge`) mata o condutor com SIGKILL no
  ponto exato (entre o spawn e a gravação do PID, ou entre o merge da task e a remoção da worktree),
  para os testes de queda da `### F4a` › Retomada não dependerem de corrida. Registrada na task 6.

## E7 — O que o painel do G4 da F4a fechou

Registrada na entrega (`/gm-ship`), depois do painel `revisor` + `arquiteto` + `seguranca`. Nada aqui
muda contrato com outra fase: a pasta de vagas só é lida pela `lib/vagas.mjs`, e o `painel.mjs` segue
intocado.

- **Vaga com o início do processo.** A vaga passa a `<pid> <ficha> <inicio>`, com o campo 22 de
  `/proc/<pid>/stat`. PID vivo com outro início é PID reaproveitado e vale como morto. Arquivo de dois
  campos, e máquina sem `/proc`, ficam no teste só de PID. A sessão no estado ganha `pidInicio`, e a
  retomada só adota, espera ou mata o processo que é de fato a filha.
- **Recolha sob trava curta.** Soltar, recolher e trocar o PID de uma vaga acontecem sob `<k>.trava`
  (também por `link`), relendo e conferindo antes de apagar. Isso troca o rename-e-devolve, que podia
  dar a mesma vaga a dois. A janela que resta é o dono da trava curta morrer dentro dela, que dura
  microssegundos. `.novo` e `.velha` com mais de 1 min são de processo caído e saem na criação do
  semáforo. Vagas e estado ficam com modo 0600, e as pastas com 0700.
- **Um condutor por frente.** `conduzir` toma `<estado>/condutor.trava` (PID e início). Um segundo
  condutor da mesma frente sai sem tocar no estado.
- **Estorno e gasto.** Sem vaga, ou com o `claude` que não abriu (sem PID), a unidade reservada volta
  (`devolverOrcamento`, com o motivo em `orcamento.motivos`). O fallback GPT→Claude de um papel
  acontece por dentro do `painel.mjs`, e o condutor só o vê no parecer (`executor_pedido: gpt`,
  `executor: claude`). Por isso ele conta depois de feito (`registrarGasto`), mesmo acima do teto: o
  orçamento não esconde uma sessão que já aconteceu, e a próxima reserva para em `caso=d`.
- **Órfãos do painel.** As sessões de papel rodam com `GM_ESTEIRA_PAINEL=<estado>#<card>` no ambiente.
  Na retomada, o condutor encerra o grupo de cada processo com essa marca, porque a saída deles ia por
  pipe a um condutor que morreu. O painel então roda de novo no head. Quando um papel estoura o
  orçamento no meio da rodada, o condutor espera os irmãos que já tinham vaga antes de parar.
- **Sem `/proc`, intenção sem PID para.** O condutor não acha a filha nesse caso, e relançar a sessão
  abriria uma segunda na mesma worktree. Por isso ele fecha a unidade em `PARADA` com o motivo.
- **Repo sem painel `codigo`** não passa `rodada=` ao `entregar`. Antes passava um id `sem-painel-…`,
  que não existe em `pareceres/`.
- **Texto de terceiro.** A branch tirada da spec ou do `ls-remote` só passa com `[\w./-]` (ela vai para
  GraphQL e para git). O comentário `gm:tasks` marcado é só o de autor com escrita (`author_association`
  `OWNER`, `MEMBER` ou `COLLABORATOR`). As linhas do resumo no card perdem a menção (`@` com espaço de
  largura zero) e ficam com até 600 caracteres. A spec copiada para a branch não pode ser link
  simbólico.
- **`iniciar` preserva o que não conhece.** Campos de uma fase seguinte e `retomadas` atravessam o
  reinício. Só o que é da partida recomeça: `pid`, `batimento`, `terminal` e `fim`.
- **Migração v1→v2** conta como reservadas as sessões de passo já abertas. O `frente.mjs` antigo não
  rodava painel, então não há sessão de papel a contar.
