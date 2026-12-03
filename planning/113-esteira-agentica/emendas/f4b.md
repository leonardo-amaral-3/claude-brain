# Emendas da F4b (#120) — skill `esteira` completa

Desvios da spec registrados na quebra em tasks (02/12/2026). Nenhum muda contrato com outra fase:
o `### Protocolo de despacho` fica como está, e a F4a (que corre ao mesmo tempo) não é dona de
nenhum arquivo tocado aqui.

## Emenda F4b-1: o inventário das 6 inconsistências foi medido de novo, na quebra

A seção `### F4b` manda corrigir "as 6 inconsistências do inventário", mas o inventário era um
parecer do painel do rascunho 1, guardado no scratchpad do orquestrador, fora do repo e do cofre.
As duas que a spec nomeia continuam valendo; as outras quatro foram medidas no código da branch de
integração, com a prova ao lado:

| # | Inconsistência | Prova | Onde se corrige |
|---|---|---|---|
| I1 | Regra de um workspace dentro de skill: o arquivo e o comando de deploy de um consumidor e a migration do ORM dele no boot | `skills/gm-release/SKILL.md:60`, `skills/gm-hotfix/SKILL.md:55` | task 5: vira leitura do `CLAUDE.md`/política do workspace |
| I2 | O hotfix exige revisão humana do PR, contra o delta 3 (G4 só com revisão de IA) dos workspaces sem segundo humano | `skills/gm-hotfix/SKILL.md:3`, `:234` | task 5: a revisão humana só onde o workspace declara segundo humano |
| I3 | Skill que enumera os repos de um workspace consumidor | `skills/gm-correcao/SKILL.md:75` | task 4 não a herda; some com a pasta na task 8 |
| I4 | Skills que apontam para os shims (`gm-frente/ondas.mjs`) em vez de `_esteira/lib/` | `skills/gm-implement/SKILL.md:242`, `skills/gm-plan-tasks/SKILL.md:154` | tasks 2 e 3: os passos usam `_esteira/lib/ondas.mjs` |
| I5 | A `esteira` da F0 invoca as `gm-*` pela Skill tool na mesma sessão, carregando todas as estações num contexto só | `skills/esteira/SKILL.md`, passo 5 | task 7: cada passo na sua sessão |
| I6 | O fechamento carimbado diz `PROXIMO: /gm-<skill>`, e o protocolo novo é `PROXIMO: passo:<id>` | `skills/_comum/convencoes.md` › `## Convenções de saída` | Emenda F4b-3 |

## Emenda F4b-2: arquivos fora da partição que a remoção obriga a tocar

A remoção das 9 skills quebraria testes e caminhos de arquivos que a `## Partição de arquivos` não
dá a ninguém, ou dá à F4c (que só começa depois da F4b). A task 8 toca, só no que aponta para o que
saiu: `scripts/esteira-lib-teste.mjs` (os shims de `gm-ship` e `gm-spec`), `scripts/gm-spec-sensivel-teste.mjs`
(lê o texto da Fase 4 do `gm-spec`), `scripts/politica-teste.mjs` (a lista das seis skills com a
política), `skills/_comum/opcionais.md` (cita `gm-correcao`), `skills/_esteira/lib/{merge-dev,sensivel}.mjs`
(comentário que cita o shim), `skills/diario/SKILL.md` (exemplo `/gm-spec`), as linhas de suíte e de
regra do `CLAUDE.md` que nomeiam skill removida e a linha 98 de `docs/esteira-gm.md` (caminho do shim).
A task 7 toca `scripts/skills-comum-teste.mjs`, que usa `gm-ship`, `gm-explore` e `gm-correcao` como
fixture. A reescrita narrativa de `docs/**`, `templates/`, `README.md` e `hooks/brain-contexto.js`
continua da F4c; menção a nome de skill removida nesses arquivos, sem caminho, fica para ela.

## Emenda F4b-3: o passo fecha pelo protocolo, não pela `## Convenções de saída` carimbada

Os passos recebem os três blocos comuns (a `## Política do workspace` só existe onde a skill tem os
três, `scripts/skills-comum.mjs` › "todos ou nenhum"), e o bloco `## Convenções de saída` ainda manda
fechar com `PROXIMO: /gm-<skill>` até a F4c reescrevê-lo. Cada passo traz uma seção própria de
fechamento que manda a linha do protocolo (`PROXIMO: passo:<id> [args]`, `PARADA caso=<a-e>: <motivo>`
ou `FIM: <resumo>`) e diz que ela prevalece sobre o item 1 do bloco carimbado. É a transição que o
contrato já prevê ("a forma `/gm-<skill>` continua aceita só até a F4c").

## Emenda F4b-4: o recarimbo dos passos que levam o `## Ambiente na entrada`

A F4b-2 dá à task 8 a linha de `skills/_comum/opcionais.md` que citava `gm-correcao`. Esse bloco é
carimbado nos passos `entregar` e `implementar` (task 7), e o `scripts/skills-comum.mjs --check`
exige a cópia igual à fonte: mudar a fonte obriga a regravar a linha nos dois. A task 8 passa a tocar
também `skills/esteira/passos/entregar.md` e `skills/esteira/passos/implementar.md`, **só** na linha
recarimbada pelo script. Nenhum dos dois é de outra fase; nenhum contrato muda.

## Emenda F4b-5: o que o painel do G4 fez a F4b tocar a mais

O painel `codigo` (revisor, `arquiteto`, `seguranca`) sobre o head `7f1351c` apontou pontos que a remoção deixou
quebrados e que nenhuma outra fase pega antes do merge. Tocados, só no que o achado nomeia, nenhum contrato muda:

- `docs/esteira-gm.md`, tabela de modelos: saem as linhas das nove skills removidas, porque o
  `scripts/prova-modelo.mjs` (o guarda do #21) acusava cada uma como "na tabela e não existe". A reescrita
  narrativa do documento continua da F4c.
- `CLAUDE.md`, as três menções a `/gm-ship` como dono do portão local passam a nomear o passo `entregar`.
- `skills/gm-triage/SKILL.md` (description) e `skills/gm-release/SKILL.md`: os exemplos com o vocabulário de um
  consumidor viram genéricos (o repo é público). O mesmo nas citações da I1 nesta emenda e na task 5.
- `skills/esteira/passos/entregar.md` ganha `## PR já aberta`, o essencial do `gm-correcao` que a task 4 tinha
  deixado de fora (a spec manda o `entregar` levar "G4 e correção"), e a precedência explícita sobre a linha
  `Merge na dev` da tabela carimbada, no mesmo molde da F4b-3.
- Os quatro passos passam a citar scripts por `<skills>/_esteira/…`, um caminho absoluto já expandido, no lugar
  de três convenções relativas que erravam quando rodadas da worktree; o `<Base directory for this skill>` dos
  blocos carimbados passa a ser `<skills>/esteira`.
- `skills/esteira/passos/entregar.md`: o arquivo de tratamento ganha a linha `Portão local: verde em <sha>`, que o
  `merge-dev.mjs` lê com `--ci nao` e que o `gm-ship` antigo escrevia; o `atualizar` e a `## PR já aberta`
  abrem uma rodada nova do painel sobre a faixa nova e publicam o `gm:g4 rodada=<nova>` (o `escolherRodada` não aceita
  a rodada antiga depois de um merge da `dev`); o `PROXIMO` para task pendente nomeia o arquivo da task.
- `skills/esteira/passos/especificar.md`: o card `gm:fase` vai ao item *Promotion* do passo 11, não ao 9.
- `skills/esteira/passos/implementar.md`: o `PROXIMO` para o `entregar` leva `--card <n>`.
- `skills/gm-card/SKILL.md`: o fechamento pelo protocolo prevalece sobre o item 1 do bloco carimbado, e o S1 é
  `PARADA caso=a`.
- `skills/gm-release/SKILL.md`, modo `s1`: *Segundo humano* tem três casos — declarado sim (humano aprova),
  declarado `não` (revisão de IA e verificação bloqueante) e ausente (para e pergunta), na regra dura e na Fase S4.

O texto obsoleto da tabela carimbada (`_comum/convencoes.md`) **não** muda aqui: o `gm-frente` é alvo do carimbo
(`node scripts/skills-comum.mjs --check`), e a F4b não pode tocar `skills/gm-frente/**`. Fica com a F4c (#121).
