*English: [pack.md](pack.md)*

# Pack de domínio

O núcleo do Brain não sabe nada do seu negócio. Um **pack** é uma pasta com um `pack.json`, só de
dados, que ensina ao núcleo o vocabulário e a política do seu domínio: sinônimos de busca, exemplos
das descrições das tools, e a política que as skills `gm-*` usam (severidade, evidências, janelas de
negócio, categorias sensíveis). Pack não carrega código nem permissão.

O pack de exemplo, de uma loja fictícia, está em `packs/exemplo-comercio/pack.json`.

## Formato (`schemaVersion` 1)

Chaves obrigatórias: `schemaVersion` (inteiro `1`), `id` (`^[a-z0-9][a-z0-9-]{1,40}$`) e `version`
(`^\d+\.\d+\.\d+$`). As demais são opcionais, e **chave desconhecida é erro**:

| Chave | O que é |
|---|---|
| `nome`, `produto` | texto livre; `produto` entra nas descrições das tools |
| `glossario` | lista de `{termo, definicao}` |
| `sinonimos` | `{palavra: [sinônimos]}`, usado só na passada OR da busca |
| `exemplos` | `buscaPalavraChave`, `buscaPergunta`, `repos` (lista), `card`, `arquivo` |
| `politica` | veja abaixo |

`politica`: `fluxoCritico` (com artigo: "a venda"), `evidencias` (lista), `severidade` (`S1`, `S2`,
`S3`; cada nível aceita `resumo`, `complemento` e, só em `S1`, `criterios`), `janelas`
(`{id, texto}`), `prazosExternos` (lista), `categoriasSensiveis` (`{id, rotulo, pergunta}`) e
`ordemCategorias`. Ids de janela e de categoria casam `^[a-z][a-z0-9-]{1,30}$` e não se repetem.
Toda string é não vazia.

## Regras de mescla

As camadas, da menos para a mais específica: padrão do produto, preset, pack, workspace.

- `produto` e `exemplos`: a última camada que define vence (`exemplos`, campo a campo).
- `sinonimos`: união por chave, normalizada (sem acento, minúsculo).
- `politica.severidade`: nível a nível e campo a campo. `janelas`: união por `id`.
- `politica.categoriasSensiveis`: união por `id`, preset primeiro. **Um pack não redefine o id de uma
  categoria do preset** (erro: `categoria "<id>" já é do preset`).
- `ordemCategorias`, se presente, é uma permutação exata dos ids efetivos (preset mais pack).
- Chave `escrita`, `permissoes` ou qualquer outra fora da tabela → erro
  (`chave não permitida em pack: <chave>`). `escrita` e `dados` só vêm do `brain.config.json`.
- Política de pack exige preset; `"preset": null` desliga os dois.

## O especialista de norma do domínio (`politica.painel.por_etapa`)

Um pack também pode trazer `politica.painel` (a config do painel da esteira `gm`; `gpt: true` e `gpt_repos`
são recusados ali, só o workspace libera o GPT). O `por_etapa` dele é o lugar onde um domínio liga o
papel `norma-dominio`, o revisor que confere o artefato contra as regras escritas do domínio: o papel
entra **só** quando o `por_etapa` efetivo vem da camada pack, e o painel sai com código `2` se um
workspace ou o preset o listar. O `por_etapa` de uma camada substitui o mapa inteiro da anterior, então
o pack traz todas as etapas — copie o mapa atual do preset e acrescente `norma-dominio` onde quiser:

```json
"politica": {
  "painel": {
    "por_etapa": {
      "spec-feature": ["produto", "arquiteto", "seguranca", "dados?", "ux?", "operacao?"],
      "spec-correcao": ["dev-dominio", "qa", "seguranca?", "dados?", "ux?", "operacao?"],
      "plano": ["arquiteto", "dev-dominio", "dados?", "operacao?", "norma-dominio"],
      "codigo": ["revisor", "arquiteto", "seguranca?"],
      "sob-demanda": ["arquiteto", "seguranca"],
      "qa": ["qa"]
    }
  }
}
```

Esse mapa precisa acompanhar o preset: um papel que o preset ganhar depois não chega a um pack que
declara o próprio `por_etapa`. `exige_pack` é regra de escopo e de opt-in, não controle de acesso: quem
controla a config do workspace controla o pack; não use para decidir permissão ou envio de dado.

## CLI

```
node plugins/brain/hooks/config-efetiva.cjs validar-pack <pasta-ou-arquivo> [--preset <id>]
node plugins/brain/hooks/config-efetiva.cjs politica [--cwd <dir>]
node plugins/brain/hooks/config-efetiva.cjs mostrar [--cwd <dir>] [--mcp <brain.config.json>] [--json]
```

`validar-pack` roda o esquema e as regras de mescla contra o preset (padrão `gm-github`): código `0`
se válido, `1` com um erro por linha. `politica` imprime a política efetiva do workspace do `--cwd`.

## Declarar um pack

1. Copie `packs/exemplo-comercio/` para uma pasta sua e ajuste o `pack.json`.
2. `node plugins/brain/hooks/config-efetiva.cjs validar-pack <sua-pasta>` até sair `0`.
3. Aponte o pack em **dois** lugares, que são lidos por processos diferentes:
   - `brain.config.json` (o MCP): `"pack": "packs/exemplo-comercio"`
   - `brain-workspaces.json` (hooks e skills), na entrada do workspace:
     `"pack": "packs/exemplo-comercio"`

   O valor aceita a pasta ou o arquivo, com `${VAR}` (`HOME`, `CLAUDE_HOME`, `BRAIN_ROOT`).
4. `node plugins/brain/hooks/config-efetiva.cjs mostrar --mcp <brain.config.json> --cwd <workspace>` confere o
   resultado.

Atenção: um processo MCP atende **todos** os workspaces da config dele, então o pack do MCP vale
para todos eles; já as skills leem o pack do workspace do diretório de trabalho. Quando os dois
divergem, o `mostrar --mcp` imprime `aviso: pack do MCP (<a>) difere do pack do workspace <nome> (<b>)`.

Os arquivos de exemplo (`brain.config.example.json` e `templates/brain-workspaces.example.json`) não
trazem `pack` de propósito: um caminho que não existe derrubaria uma instalação nova, que os copia.
