# Emendas da F4c (#121) — regras, docs, instalação e ensaio

Desvios da spec registrados na quebra em tasks (02/12/2026). Nenhum muda contrato com outra fase:
a F4c é a última do #113, todas as outras (F0 a F4b) já estão na integração de onde ela parte, e
nenhuma outra fase corre ao mesmo tempo.

## Emenda F4c-1: não existe `doctor`; o aviso de skill antiga fica no `sync status` e no `sync push`

A seção `### F4c` diz "o `doctor` avisa sobre skill antiga ainda instalada". Medido: `git grep -n doctor`
fora de `planning/` não devolve nada, não há comando com esse nome. O aviso vai para onde o
mantenedor já olha: `./sync.sh status` (e `sync.ps1 status`) lista a skill ou o hook que saiu do
manifesto e continua instalado, e o `push` repete a lista. Criar um comando novo só para isso seria
superfície a mais sem pedido.

## Emenda F4c-2: a "confirmação do Leonardo" na remoção é a flag `--remover-antigas`

A seção `### F4c` diz que o `sync push` remove o que saiu do manifesto "com a lista antes e a
confirmação do Leonardo". O despacho desta fase fixa a forma: sem a flag, o `push` só lista e avisa;
com `--remover-antigas`, lista e remove. Nenhuma pergunta interativa: o `push` roda também sem
terminal.

O manifesto carrega, além do que a esteira instala, a lista do que **saiu** (`antigas`): a instalação
não distingue uma skill que saiu do repo de uma skill de terceiro que o usuário instalou à mão, e o
`sync` nunca remove o que não está nessa lista.

## Emenda F4c-3: o ensaio desta fase roda com `claude-falso`, não com `claude` real

A seção `### F4c` pede o ensaio "com `claude` real com orçamento baixo". O despacho desta fase proíbe
chamar o `claude` real (e nenhum teste do repo chama `claude`, `gh` ou a rede). O
`scripts/esteira-ensaio.mjs` desta fase prova R1, R8 e R9 com `gh` falso com estado e `claude-falso`;
a rodada com `claude` real é do braço direito, depois desta fase, e fica fora do portão local.

## Emenda F4c-4: arquivos fora da partição que a F4c toca

A `## Partição de arquivos` dá à F4c `docs/**`, `skills/_comum/convencoes.md`, `install.*`, `sync.*`,
`hooks/brain-contexto.js` e `scripts/esteira-ensaio.mjs`. Fechar o #113 obriga a tocar também, só no que
cada task declara no `Toca:`:

- `skills/gm-frente/**` (sai) e o que aponta para ela: `scripts/gm-frente-teste.mjs` (vira
  `scripts/condutor-teste.mjs`), `scripts/esteira-lib-teste.mjs` (o caso do shim de `ondas.mjs`),
  comentários e textos de `skills/_esteira/condutor.mjs` e `skills/_esteira/lib/ondas.mjs`;
- o fim da transição do protocolo (`### Protocolo de despacho`: "a forma `PROXIMO: /gm-<skill>` continua
  aceita só até a F4c"): `skills/_esteira/lib/despacho.mjs` e `scripts/claude-falso.mjs`;
- as cópias carimbadas da fonte `skills/_comum/convencoes.md` (as skills `gm-*` que ficam, a `esteira` e
  os passos), mais `scripts/classificar-parada*.mjs`, que leem a tabela do `## Modo despachado`;
- `skills/esteira/passos/qa.md` (da F3): o caminho `skills/_esteira/qa/qa.mjs` relativo ao repo não
  existe numa worktree de repo consumidor (achado do G4 da F4b, comentário no #121);
- `CLAUDE.md`, `workspaces/pessoal/CLAUDE.md`, `templates/**` e `README.md`, que o despacho desta fase
  nomeia;
- `scripts/config-efetiva-teste.mjs`: conferia a lista `HOOKS_VERSIONADOS` dentro do `sync.sh`/`sync.ps1`, que
  passou a morar no `manifesto.json` (task 4); a conferência agora lê o manifesto;
- os arquivos novos `manifesto.json`, `scripts/sync-teste.mjs` e `scripts/brain-contexto-teste.mjs`.

## Emenda F4c-5: a pasta de estado do condutor mantém o nome `gm-frente/`

O condutor grava em `${CLAUDE_CONFIG_DIR:-~/.claude}/gm-frente/<owner>-<repo>-<n>/` e trava em
`<git-common-dir>/gm-frente/<n>.lock` (`skills/_esteira/condutor.mjs:126`, `:471`). É formato em disco: trocar o
nome junto com a remoção da skill deixaria órfão o estado de uma frente em voo e quebraria a retomada.
Sai a skill e o shim; o nome da pasta de estado fica.

## Emenda F4c-6: os `.ps1` não rodam nesta máquina

`pwsh` não está instalado (medido: `which pwsh` vazio). `install.ps1` e `sync.ps1` recebem a mesma mudança
que os `.sh`, conferida por leitura lado a lado; o teste do `sync` (`scripts/sync-teste.mjs`) roda o
`sync.sh` e pula o `.ps1` com aviso quando não há `pwsh`.
