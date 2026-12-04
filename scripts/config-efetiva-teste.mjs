#!/usr/bin/env node
// Testa plugins/brain/hooks/config-efetiva.cjs (o resolvedor da config efetiva) sem rede, sem `gh` e sem `claude`.
// Uso: node scripts/config-efetiva-teste.mjs
// Sai 0 se tudo passa, 1 se algum caso falha (vermelho: a PR não abre), 2 se o ambiente não deixa medir.
// Modo privado (só na máquina do mantenedor): `--pack <pasta do pack> --referencia <pasta congelada>`
// confere a equivalência com o pack (R1.5a e R1.5b); sem eles, só o modo público, que depende
// apenas do módulo e dos fixtures do repo.
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const aqui = dirname(fileURLToPath(import.meta.url));
const raiz = join(aqui, "..");
const caminhoModulo = join(raiz, "plugins", "brain", "hooks", "config-efetiva.cjs");
const require = createRequire(import.meta.url);
let M;
try {
  M = require(caminhoModulo);
} catch (e) {
  console.error(`não consegui carregar ${caminhoModulo}: ${e.message}`);
  process.exit(2);
}

const { PADRAO_POR_ETAPA } = await import(pathToFileURL(join(raiz, "plugins", "gm", "skills", "_esteira", "lib", "portao-config.mjs")).href);

let falhas = 0;
function afirmar(ok, msg) {
  console.log(`  ${ok ? "ok  " : "FALHA"} ${msg}`);
  if (!ok) falhas++;
}
const igual = (a, b) => JSON.stringify(canonico(a)) === JSON.stringify(canonico(b));
function canonico(v) {
  if (Array.isArray(v)) return v.map(canonico);
  if (v && typeof v === "object") return Object.fromEntries(Object.keys(v).sort().map((k) => [k, canonico(v[k])]));
  return v;
}
const lanca = (fn) => {
  try {
    fn();
    return null;
  } catch (e) {
    return e;
  }
};

const tmp = mkdtempSync(join(tmpdir(), "config-efetiva-teste-"));
process.on("exit", () => rmSync(tmp, { recursive: true, force: true }));
const gravar = (nome, conteudo) => {
  const p = join(tmp, nome);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, typeof conteudo === "string" ? conteudo : JSON.stringify(conteudo, null, 2));
  return p;
};
// O ambiente do filho nunca herda a config viva da máquina.
const ambienteLimpo = (extra = {}) => {
  const env = { ...process.env };
  delete env.BRAIN_WORKSPACES;
  delete env.CLAUDE_CONFIG_DIR;
  return { ...env, ...extra };
};
const cli = (args, extraEnv = {}) =>
  spawnSync("node", [caminhoModulo, ...args], { encoding: "utf8", env: ambienteLimpo(extraEnv) });

const exemplo = JSON.parse(readFileSync(join(raiz, "packs", "exemplo-comercio", "pack.json"), "utf8"));
const presetGm = M.PRESETS["gm-github"];
const copia = (o) => JSON.parse(JSON.stringify(o));

// ------------------------------------------------------------------------------------------
console.log("validarPack: o exemplo é válido e cada regra recusada tem a sua mensagem");
{
  afirmar(igual(M.validarPack(exemplo), []), "packs/exemplo-comercio/pack.json é válido");
  const erros = (mut) => {
    const p = copia(exemplo);
    mut(p);
    return M.validarPack(p);
  };
  const tem = (lista, trecho) => lista.some((e) => e.includes(trecho));

  afirmar(tem(erros((p) => (p.schemaVersion = 2)), "schemaVersion"), "schemaVersion ≠ 1 → erro");
  afirmar(tem(erros((p) => delete p.schemaVersion), "schemaVersion"), "sem schemaVersion → erro");
  afirmar(tem(erros((p) => (p.id = "Maiuscula")), "id fora do formato"), "id fora do formato → erro");
  afirmar(tem(erros((p) => (p.id = "a")), "id fora do formato"), "id curto demais → erro");
  afirmar(tem(erros((p) => (p.version = "1.0")), "version fora do formato"), "version fora do formato → erro");
  afirmar(tem(erros((p) => (p.escrita = { comentarioNoCard: ["a/b"] })), "chave não permitida em pack: escrita"), "chave `escrita` → erro");
  afirmar(tem(erros((p) => (p.permissoes = {})), "chave não permitida em pack: permissoes"), "chave desconhecida → erro");
  afirmar(tem(erros((p) => (p.politica.x = 1)), "chave não permitida em politica: x"), "chave desconhecida em politica → erro");
  afirmar(tem(erros((p) => (p.politica.severidade.S4 = {})), "chave não permitida em politica.severidade: S4"), "severidade só aceita S1, S2 e S3");
  afirmar(tem(erros((p) => (p.politica.severidade.S2.criterios = ["x"])), "criterios só existe em S1"), "`criterios` só em S1");
  afirmar(tem(erros((p) => (p.nome = "")), "nome"), "string vazia → erro");
  afirmar(tem(erros((p) => (p.sinonimos = { a: "b" })), "sinonimos.a"), "sinonimos com valor que não é lista → erro");
  afirmar(tem(erros((p) => (p.sinonimos = { a: [1] })), "sinonimos.a[0]"), "sinonimos com item que não é texto → erro");
  afirmar(tem(erros((p) => (p.exemplos.repos = "loja-api")), "exemplos.repos"), "exemplos.repos tem de ser lista");
  afirmar(tem(erros((p) => (p.exemplos.card = 214)), "exemplos.card"), "exemplos.card tem de ser texto");
  afirmar(tem(erros((p) => (p.politica.janelas[0].id = "Black")), "janelas[0].id fora do formato"), "id de janela fora do formato");
  afirmar(
    tem(erros((p) => p.politica.janelas.push({ id: "black-friday", texto: "x" })), "id repetido: black-friday"),
    "id de janela repetido → erro"
  );
  afirmar(tem(erros((p) => (p.politica.categoriasSensiveis[0].id = "1x")), "categoriasSensiveis[0].id fora do formato"), "id de categoria fora do formato");
  afirmar(
    tem(erros((p) => p.politica.categoriasSensiveis.push({ ...p.politica.categoriasSensiveis[0] })), "id repetido: precificacao"),
    "id de categoria repetido → erro"
  );
  afirmar(tem(erros((p) => (p.politica.ordemCategorias = ["dado", "dado"])), "ordemCategorias tem id repetido"), "ordemCategorias com repetição → erro");
  afirmar(M.validarPack([]).length === 1 && M.validarPack(null).length === 1, "pack que não é objeto → um erro");
}

// ------------------------------------------------------------------------------------------
console.log("mesclarPolitica: categorias, ordem e campos (regras de mescla)");
{
  const pp = (extra) => ({ ...exemplo, politica: { ...copia(exemplo.politica), ...extra } });
  const erro1 = lanca(() => M.mesclarPolitica(presetGm, pp({ categoriasSensiveis: [{ id: "dado", rotulo: "d", pergunta: "p" }], ordemCategorias: undefined })));
  afirmar(erro1 && erro1.codigo === "pack-invalido" && erro1.message.includes('categoria "dado" já é do preset'), 'id de categoria do preset no pack → pack-invalido');

  const erro2 = lanca(() => M.mesclarPolitica(presetGm, pp({ ordemCategorias: ["dado", "deploy", "migration"] })));
  afirmar(erro2 && erro2.message.includes("permutação exata"), "ordemCategorias que não é permutação → erro");
  const erro3 = lanca(() => M.mesclarPolitica(null, exemplo));
  afirmar(erro3 && erro3.codigo === "pack-invalido" && erro3.message.includes("exige um preset"), "política de pack sem preset → erro");
  afirmar(M.mesclarPolitica(null, { ...exemplo, politica: undefined }) === null, "sem preset e sem política de pack → null");

  const m = M.mesclarPolitica(presetGm, exemplo);
  afirmar(igual(m.categoriasSensiveis.map((c) => c.id), ["dado", "precificacao", "deploy", "migration"]), "com ordemCategorias: a ordem do pack");
  const semOrdem = M.mesclarPolitica(presetGm, pp({ ordemCategorias: undefined }));
  afirmar(igual(semOrdem.categoriasSensiveis.map((c) => c.id), ["dado", "deploy", "migration", "precificacao"]), "sem ordemCategorias: preset e depois pack");
  afirmar(m.fluxoCritico === "a venda" && igual(m.prazosExternos, ["Black Friday", "contrato"]), "fluxoCritico e prazos: a última camada vence");
  afirmar(igual(m.evidencias, exemplo.politica.evidencias), "evidências: a última camada vence");
  afirmar(igual(m.janelas.map((j) => j.id), ["black-friday"]), "janelas: união por id");

  // Severidade campo a campo: o pack só troca o resumo do S2, o resto vem do preset.
  const parcial = M.mesclarPolitica(presetGm, { ...exemplo, politica: { severidade: { S2: { resumo: "novo" }, S1: { complemento: "outro" } } } });
  afirmar(parcial.severidade.S2.resumo === "novo" && parcial.severidade.S3.resumo === presetGm.politica.severidade.S3.resumo, "severidade: nível a nível");
  afirmar(
    parcial.severidade.S1.complemento === "outro" && parcial.severidade.S1.resumo === presetGm.politica.severidade.S1.resumo && parcial.severidade.S1.criterios.length === 2,
    "severidade: campo a campo dentro do nível"
  );
  // Janela com o mesmo id: a última vence, na posição da primeira.
  const comJanelaDoPreset = { ...presetGm, politica: { ...copia(presetGm.politica), janelas: [{ id: "black-friday", texto: "velha" }, { id: "outra", texto: "o" }] } };
  const jj = M.mesclarPolitica(comJanelaDoPreset, { ...exemplo, politica: { janelas: [{ id: "black-friday", texto: "nova" }] } });
  afirmar(jj.janelas[0].texto === "nova" && jj.janelas.length === 2, "janela de mesmo id: a última vence");
  afirmar(M.PRESETS["gm-github"].politica.janelas.length === 0 && Object.isFrozen(M.PRESETS), "mesclar não muta o preset embutido");
}

// ------------------------------------------------------------------------------------------
console.log("sinônimos, exemplos e glossário: união e precedência");
{
  const arq = gravar("m/brain.config.json", {
    vars: {},
    produto: "Meu Produto",
    sinonimos: { Pedido: ["ENTREGA"], novo: ["Ação"], spec: ["esp"] },
    exemplos: { card: "7" },
    roots: [],
    git: { repos: [] },
    pack: join(raiz, "packs", "exemplo-comercio"),
  });
  const { efetiva: e } = M.resolverMcp({ arquivo: arq, builtins: { HOME: "/h", CLAUDE_HOME: "/h/.claude", BRAIN_ROOT: "/b" } });
  afirmar(e.produto === "Meu Produto" && e.origem.produto === "workspace", "produto: o workspace vence o pack");
  afirmar(igual(e.sinonimos.pedido, ["ordem", "compra", "entrega"]), "sinônimos: união por chave normalizada, valores únicos na ordem de chegada");
  afirmar(igual(e.sinonimos.novo, ["acao"]), "sinônimos: valor normalizado (sem acento, minúsculo)");
  afirmar(igual(e.sinonimos.spec, ["especificacao", "tech-spec", "esp"]) && igual(e.sinonimos.esteira, ["gm", "fluxo"]), "sinônimos: padrão e preset entram");
  afirmar(e.exemplos.card === "7" && e.exemplos.arquivo === "estornoParcial.ts" && e.origem["exemplos.card"] === "workspace" && e.origem["exemplos.arquivo"] === "pack", "exemplos: campo a campo, a última camada vence");
  afirmar(igual(e.glossario.map((g) => g.termo), ["estorno"]) && e.pack.id === "exemplo-comercio" && e.pack.version === "1.0.0", "glossário e identidade do pack");
}

// ------------------------------------------------------------------------------------------
console.log("resolverMcp: config legada (sem chave nova) devolve o `bruto` de hoje (R1.4)");
{
  const fixture = join(raiz, "scripts", "fixtures", "config-legado", "brain.config.json");
  const { bruto, efetiva } = M.resolverMcp({
    arquivo: fixture,
    builtins: { HOME: "/home/teste", CLAUDE_HOME: "/home/teste/.claude", BRAIN_ROOT: "/brain-raiz" },
  });
  // Gerado uma vez com o `loadConfig` do `dist/` de origin/dev (c538920), HOME=/home/teste,
  // CLAUDE_CONFIG_DIR=/home/teste/.claude, a raiz do pacote trocada por /brain-raiz.
  const ESPERADO = {
    "_comentario": [
      "Copie para brain.config.json e ajuste. Caminhos aceitam ${VAR}:",
      "  ${HOME}         -> pasta do usuario",
      "  ${CLAUDE_HOME}  -> ~/.claude (ou $CLAUDE_CONFIG_DIR)",
      "  ${BRAIN_ROOT}   -> a pasta deste brain-mcp",
      "  qualquer chave do bloco vars abaixo, e qualquer variavel de ambiente",
      "Caminho absoluto tambem funciona; a variavel so evita reescrever o arquivo em cada maquina.",
      "",
      "produto   -> citado na descricao das tools, para o modelo saber de que indice se trata.",
      "sinonimos -> termos do SEU dominio, somados aos embutidos em src/search.ts. Entram so na",
      "             passada OR da busca: e o que faz a pergunta alcancar o jeito que o documento",
      "             foi escrito. No AND destruiriam a precisao."
    ],
    "vars": {
      "WS": "${HOME}/meu-workspace"
    },
    "produto": "Meu Produto (o que ele faz em 3 palavras)",
    "sinonimos": {
      "nfe": [
        "nota",
        "fiscal"
      ],
      "conciliacao": [
        "conciliar",
        "conciliado"
      ]
    },
    "roots": [
      {
        "path": "/home/teste/meu-workspace/planning",
        "source": "planning",
        "repo": "meu-repo",
        "recursive": true
      },
      {
        "path": "/home/teste/meu-workspace/meu-repo/planning",
        "source": "planning",
        "repo": "meu-repo",
        "recursive": true
      },
      {
        "path": "/home/teste/meu-workspace/meu-repo/docs",
        "source": "docs",
        "repo": "meu-repo",
        "recursive": true
      },
      {
        "path": "/home/teste/meu-workspace/meu-repo",
        "source": "docs",
        "repo": "meu-repo",
        "recursive": false
      },
      {
        "path": "/home/teste/meu-workspace/claude/diario",
        "source": "diario",
        "repo": null,
        "excludeFiles": [
          "index.md"
        ],
        "recursive": true
      },
      {
        "path": "/home/teste/meu-workspace/claude/decisoes",
        "source": "decisao",
        "repo": null,
        "recursive": true
      },
      {
        "path": "/home/teste/meu-workspace/claude/mapas",
        "source": "mapa",
        "repo": null,
        "recursive": true
      },
      {
        "path": "/home/teste/.claude/projects/C--Users-voce-meu-workspace/memory",
        "source": "memoria",
        "repo": null,
        "excludeFiles": [
          "MEMORY.md"
        ],
        "recursive": true
      },
      {
        "path": "/home/teste/meu-workspace/notas",
        "source": "notas",
        "repo": null,
        "recursive": true
      },
      {
        "path": "/home/teste/meu-workspace/meu-repo",
        "source": "code",
        "repo": "meu-repo",
        "kind": "code",
        "recursive": true
      },
      {
        "path": "/brain-raiz/data/github/docs",
        "source": "github",
        "repo": null,
        "recursive": true
      },
      {
        "path": "/brain-raiz/data/git/docs",
        "source": "git",
        "repo": null,
        "recursive": true
      }
    ],
    "github": {
      "repos": [
        "minha-org/meu-repo"
      ],
      "syncIntervalMin": 30,
      "commentsSinceDays": 180,
      "maxItems": 2000
    },
    "codeExtensions": [
      ".ts",
      ".tsx",
      ".js",
      ".jsx",
      ".mjs",
      ".cjs",
      ".py",
      ".sql",
      ".prisma",
      ".zmodel",
      ".sh",
      ".ps1",
      ".yml",
      ".yaml",
      ".toml"
    ],
    "excludeDirs": [
      "node_modules",
      ".git",
      "cdk.out",
      "dist",
      "coverage",
      ".obsidian",
      ".pytest_cache",
      "__pycache__",
      ".venv",
      "build",
      ".next",
      ".serverless",
      ".turbo",
      "out",
      ".worktrees",
      ".agents",
      ".claude"
    ],
    "excludeFiles": [],
    "maxCodeFileBytes": 400000,
    "git": {
      "repos": [
        {
          "path": "/home/teste/meu-workspace/meu-repo",
          "repo": "meu-repo"
        }
      ],
      "desde": "24 months ago",
      "maximo": 4000
    }
  };
  afirmar(igual(bruto, ESPERADO), "bruto = loadConfig de origin/dev para o fixture legado");
  afirmar(efetiva.pack === null && efetiva.escrita === null && efetiva.dados === null, "sem pack, sem escrita, sem dados");
  afirmar(efetiva.preset.id === "gm-github", "o preset padrão é o gm-github");
  afirmar(efetiva.produto === ESPERADO.produto && igual(efetiva.sinonimos.nfe, ["nota", "fiscal"]), "produto e sinônimos do config entram na efetiva");
  afirmar(efetiva.exemplos.card === "123", "sem exemplos no config: o vocabulário genérico");
  afirmar(efetiva.schemaVersion === 1, "schemaVersion da efetiva é 1");
}

// ------------------------------------------------------------------------------------------
console.log("resolverMcp: erros de config e de pack");
{
  const base = { roots: [], git: { repos: [] } };
  const b = { HOME: "/h", CLAUDE_HOME: "/h/.claude", BRAIN_ROOT: "/b" };
  const e1 = lanca(() => M.resolverMcp({ arquivo: join(tmp, "nao-existe.json"), builtins: b }));
  afirmar(e1 && e1.codigo === "config-ilegivel", "arquivo ausente → config-ilegivel");
  const e2 = lanca(() => M.resolverMcp({ arquivo: gravar("c2.json", "{ nao é json"), builtins: b }));
  afirmar(e2 && e2.codigo === "config-ilegivel", "JSON quebrado → config-ilegivel");
  const e3 = lanca(() => M.resolverMcp({ arquivo: gravar("c3.json", { ...base, roots: [{ path: "${NAO_DEFINIDA_XYZ}/a", source: "docs", repo: null }] }), builtins: b }));
  afirmar(e3 && e3.codigo === "var-indefinida" && e3.message.includes("NAO_DEFINIDA_XYZ"), "variável indefinida → var-indefinida");
  const e4 = lanca(() => M.resolverMcp({ arquivo: gravar("c4.json", { ...base, roots: [{ path: "${WS-1}/a", source: "docs", repo: null }] }), builtins: b }));
  afirmar(e4 && e4.codigo === "var-malformada", "variável malformada → var-malformada");
  const e5 = lanca(() => M.resolverMcp({ arquivo: gravar("c5.json", { ...base, pack: join(tmp, "nao-existe") }), builtins: b }));
  afirmar(e5 && e5.codigo === "pack-ilegivel", "pack ausente → pack-ilegivel");
  const e6 = lanca(() => M.resolverMcp({ arquivo: gravar("c6.json", { ...base, pack: gravar("p6/pack.json", { ...exemplo, escrita: {} }) }), builtins: b }));
  afirmar(e6 && e6.codigo === "pack-invalido" && e6.message.includes("escrita"), "pack com `escrita` → pack-invalido");
  const e7 = lanca(() => M.resolverMcp({ arquivo: gravar("c7.json", { ...base, preset: "nao-existe" }), builtins: b }));
  afirmar(e7 && e7.codigo === "preset-desconhecido", "preset desconhecido → preset-desconhecido");
  const e8 = lanca(() => M.resolverMcp({ arquivo: gravar("c8.json", { ...base, preset: null, pack: join(raiz, "packs", "exemplo-comercio") }), builtins: b }));
  afirmar(e8 && e8.codigo === "pack-invalido" && e8.message.includes("exige um preset"), "pack com política e preset null → pack-invalido");
  const ok = M.resolverMcp({ arquivo: gravar("c9.json", { ...base, preset: null }), builtins: b }).efetiva;
  afirmar(ok.politica === null && ok.preset === null && !("esteira" in ok.sinonimos), "preset null: sem política e sem `esteira`");

  // escrita e dados só do config da máquina; o pack nunca os fornece.
  const m = M.resolverMcp({ arquivo: gravar("c10.json", { ...base, escrita: { comentarioNoCard: ["a/b"] }, dados: "${HOME}/dados" }), builtins: b }).efetiva;
  afirmar(igual(m.escrita, { comentarioNoCard: ["a/b"] }) && m.dados === "/h/dados", "escrita e dados vêm do config da máquina (dados expandido)");
  // pack declarado por pasta ou por arquivo, com ${VAR} do bloco vars
  const viaVar = M.resolverMcp({ arquivo: gravar("c11.json", { ...base, vars: { PK: join(raiz, "packs") }, pack: "${PK}/exemplo-comercio/pack.json" }), builtins: b }).efetiva;
  afirmar(viaVar.pack && viaVar.pack.caminho.endsWith("pack.json"), "pack aceita arquivo e ${VAR} do bloco vars");
}

// ------------------------------------------------------------------------------------------
console.log("expandir: estrito lança, não estrito esvazia");
{
  afirmar(M.expandir("${A}/x", { A: "C:\\p" }, { estrito: true }) === "C:/p/x", "estrito: barras normalizadas");
  afirmar(lanca(() => M.expandir("${QQ_NAO_EXISTE}", {}, { estrito: true })).codigo === "var-indefinida", "estrito: indefinida lança");
  afirmar(lanca(() => M.expandir("${a-b}", {}, { estrito: true })).codigo === "var-malformada", "estrito: malformada lança");
  afirmar(M.expandir("${QQ_NAO_EXISTE}/x", {}) === "/x", "não estrito: ausente vira vazio");
  afirmar(M.expandir("${a-b}", {}) === "${a-b}", "não estrito: malformada passa reto (como o hook de hoje)");
  process.env.QQ_TESTE_ENV = "do-ambiente";
  afirmar(M.expandir("${QQ_TESTE_ENV}", {}) === "do-ambiente" && M.expandir("${QQ_TESTE_ENV}", { QQ_TESTE_ENV: "da-tabela" }) === "da-tabela", "ambiente serve, a tabela vence");
  delete process.env.QQ_TESTE_ENV;
}

// ------------------------------------------------------------------------------------------
console.log("workspaceDoCwd: fronteira de pasta (R1.7) e workspaces legados");
{
  const arq = gravar("ws/brain-workspaces.json", {
    db: "/tmp/x/brain.db",
    workspaces: [
      { nome: "trabalho", prefixo: "/ws/pessoal-x", exceto: ["a"] },
      { nome: "pessoal", prefixo: "/ws/Pessoal/", repos: ["b"] },
    ],
  });
  const nome = (cwd) => (M.workspaceDoCwd(cwd, { arquivo: arq }) || {}).nome ?? null;
  afirmar(nome("/ws/pessoal") === "pessoal", "~/pessoal casa ~/pessoal");
  afirmar(nome("/ws/pessoal/x") === "pessoal", "~/pessoal casa ~/pessoal/x");
  afirmar(nome("/ws/pessoal-y") === null, "~/pessoal NÃO casa ~/pessoal-y");
  afirmar(nome("/ws/pessoal-x/a") === "trabalho", "o prefixo mais longo só casa o próprio");
  afirmar(nome("C:\\ws\\PESSOAL\\z") === null && nome("\\ws\\pessoal\\z") === "pessoal", "barra invertida e caixa são normalizadas");
  afirmar(M.workspaceDoCwd("/ws/pessoal", { arquivo: arq }).db === "/tmp/x/brain.db", "o db vem junto");
  afirmar(M.lerWorkspaces({ arquivo: join(tmp, "nao-existe.json") }) === null, "sem arquivo → null, sem lançar");
  afirmar(M.lerWorkspaces({ arquivo: gravar("ws/ruim.json", "{{") }) === null, "arquivo ilegível → null");
  afirmar(M.lerWorkspaces({ arquivo: gravar("ws/vazio.json", { workspaces: [] }) }) === null, "sem workspaces → null");
  process.env.BRAIN_WORKSPACES = arq;
  afirmar(M.lerWorkspaces().workspaces.length === 2, "sem `arquivo`, vale BRAIN_WORKSPACES");
  delete process.env.BRAIN_WORKSPACES;
}

// ------------------------------------------------------------------------------------------
console.log("renderizarPolitica: textos literais");
{
  const semPack = M.resolverWorkspace({ cwd: "/nada", arquivo: join(tmp, "nao-existe.json") });
  const ESPERADO_PRESET = [
    "Política: preset gm-github@1 · sem pack",
    "### Fluxo crítico",
    "o fluxo principal do produto",
    "### Severidade",
    "- **S1** — o fluxo principal parado ou dado corrompido em produção. Sem workaround, ou o workaround é reparar dado à mão.",
    "  Critério do trilho expedite (precisa de ao menos um, em produção):",
    "  - fluxo principal parado — o usuário não consegue concluir a operação central do produto; ou",
    "  - dado corrompido — o sistema gravou algo errado que exige reparo, e cada minuto aberto amplia o estrago.",
    "- **S2** — resultado errado ou fluxo travado, **com** workaround praticável.",
    "- **S3** — incômodo, cosmético, ou dor sem prazo.",
    "### Janelas de negócio",
    "Nenhuma janela declarada: a severidade não muda com o calendário.",
    "### Prazos externos",
    "contrato, obrigação regulatória",
    "### Evidências",
    "identificador do registro afetado, data e hora, ambiente, print, trecho do log",
    "### Categorias sensíveis",
    "- `dado` — dado: A mudança descrita nesta spec altera dados já gravados, o formato em que são gravados, ou como dados existentes são lidos, tratados ou apagados?",
    "- `deploy` — deploy: A mudança descrita nesta spec altera como o sistema é implantado: infraestrutura, configuração de ambiente, pipeline de deploy ou o processo de instalação?",
    "- `migration` — migration: A mudança descrita nesta spec inclui uma migration: mudança de schema, de formato em disco, ou script que converte dados existentes?",
  ].join("\n");
  afirmar(M.renderizarPolitica(semPack) === ESPERADO_PRESET, "preset sem pack, texto literal");

  const arq = gravar("pol/brain-workspaces.json", { workspaces: [{ nome: "loja", prefixo: "/lj", pack: join(raiz, "packs", "exemplo-comercio") }] });
  const comPack = M.resolverWorkspace({ cwd: "/lj/api", arquivo: arq });
  const ESPERADO_EXEMPLO = ESPERADO_PRESET.split("\n")
    .map((l) => l)
    .join("\n")
    .replace("sem pack", "pack exemplo-comercio@1.0.0")
    .replace("o fluxo principal do produto", "a venda")
    .replace("o fluxo principal parado ou dado corrompido em produção.", "venda parada ou dado corrompido em produção.")
    .replace("fluxo principal parado — o usuário não consegue concluir a operação central do produto", "venda parada — o cliente não consegue fechar nem pagar um pedido")
    .replace("Nenhuma janela declarada: a severidade não muda com o calendário.", "Na semana da Black Friday, o que atrapalha o checkout sobe uma faixa e cai de volta depois dela.")
    .replace("contrato, obrigação regulatória", "Black Friday, contrato")
    .replace("identificador do registro afetado, data e hora, ambiente, print, trecho do log", "nº do pedido, data e hora, loja, print, trecho do log")
    .replace(
      "- `deploy` —",
      "- `precificacao` — precificação: A mudança descrita nesta spec altera como um preço, desconto ou frete é calculado?\n- `deploy` —"
    );
  afirmar(M.renderizarPolitica(comPack) === ESPERADO_EXEMPLO, "pack de exemplo, texto literal (categoria na ordem do pack)");

  // Casos de borda do formato: três critérios, sem complemento, duas janelas.
  const e = copia(comPack);
  e.politica.severidade.S1.criterios = ["a", "b", "c"];
  delete e.politica.severidade.S1.complemento;
  e.politica.janelas = [{ id: "j1", texto: "Um." }, { id: "j2", texto: "Dois." }];
  e.pack = null;
  const t = M.renderizarPolitica(e);
  afirmar(t.includes("  - a; ou\n  - b; ou\n  - c\n"), "mais de dois critérios: todos menos o último terminam em `; ou`");
  afirmar(t.includes("- **S1** — venda parada ou dado corrompido em produção.\n"), "complemento vazio some com o espaço");
  afirmar(t.includes("Um.\n\nDois.\n"), "uma janela por parágrafo, separadas por linha em branco");
  afirmar(t.split("\n")[0].endsWith("· sem pack"), "sem pack: a primeira linha termina em `· sem pack`");
  e.preset = null;
  afirmar(M.renderizarPolitica(e).split("\n")[0].includes("preset nenhum"), "sem preset: `preset nenhum`");
}

// ------------------------------------------------------------------------------------------
console.log("CLI: códigos 0/1/2, avisos e `mostrar`");
{
  const semWs = join(tmp, "nao-existe-ws.json");
  const wsExemplo = gravar("cli/ws-exemplo.json", {
    db: "${HOME}/brain.db",
    workspaces: [{ nome: "loja", prefixo: "/lj", pack: join(raiz, "packs", "exemplo-comercio") }],
  });
  let r = cli(["validar-pack", join(raiz, "packs", "exemplo-comercio")]);
  afirmar(r.status === 0 && r.stderr === "", "validar-pack do exemplo (pasta) → 0");
  r = cli(["validar-pack", join(raiz, "packs", "exemplo-comercio", "pack.json")]);
  afirmar(r.status === 0, "validar-pack do exemplo (arquivo) → 0");

  const ruim = gravar("cli/ruim/pack.json", { ...exemplo, id: "X", escrita: {}, politica: { ...exemplo.politica, categoriasSensiveis: [{ id: "dado", rotulo: "d", pergunta: "p" }], ordemCategorias: undefined } });
  r = cli(["validar-pack", ruim]);
  afirmar(r.status === 1 && r.stderr.includes("id fora do formato") && r.stderr.includes("chave não permitida em pack: escrita"), "pack inválido → 1, um erro por linha no stderr");
  const duplicada = gravar("cli/dup/pack.json", { ...exemplo, politica: { ...exemplo.politica, categoriasSensiveis: [{ id: "dado", rotulo: "d", pergunta: "p" }], ordemCategorias: undefined } });
  r = cli(["validar-pack", duplicada]);
  afirmar(r.status === 1 && r.stderr.includes('categoria "dado" já é do preset'), "categoria de id do preset → 1 (regra de mescla)");
  r = cli(["validar-pack", join(tmp, "nada")]);
  afirmar(r.status === 1 && r.stderr.includes("ilegível"), "pack ausente → 1");
  r = cli(["validar-pack"]);
  afirmar(r.status === 2 && r.stderr.includes("uso:"), "validar-pack sem caminho → 2, com uso");
  r = cli(["nao-existe"]);
  afirmar(r.status === 2, "comando desconhecido → 2");
  r = cli([]);
  afirmar(r.status === 2, "sem comando → 2");
  r = cli(["politica", "--cwd"]);
  afirmar(r.status === 2, "opção sem valor → 2");
  r = cli(["politica", "--xyz"]);
  afirmar(r.status === 2, "opção desconhecida → 2");

  r = cli(["politica", "--cwd", "/lj/api"], { BRAIN_WORKSPACES: wsExemplo });
  afirmar(r.status === 0 && r.stdout.startsWith("Política: preset gm-github@1 · pack exemplo-comercio@1.0.0\n") && r.stdout.includes("- `precificacao`"), "politica com pack → 0 e o texto do pack");
  r = cli(["politica", "--cwd", "/fora"], { BRAIN_WORKSPACES: wsExemplo });
  afirmar(r.status === 0 && r.stdout.includes("sem pack"), "politica fora do workspace → política do preset");
  const wsPackRuim = gravar("cli/ws-ruim.json", { workspaces: [{ nome: "loja", prefixo: "/lj", pack: join(tmp, "nao-existe") }] });
  r = cli(["politica", "--cwd", "/lj"], { BRAIN_WORKSPACES: wsPackRuim });
  afirmar(r.status === 1 && r.stderr.includes("pack ilegível"), "pack do workspace ilegível → 1");
  const wsSemPreset = gravar("cli/ws-sem-preset.json", { workspaces: [{ nome: "x", prefixo: "/x", preset: null }] });
  r = cli(["politica", "--cwd", "/x"], { BRAIN_WORKSPACES: wsSemPreset });
  afirmar(r.status === 1 && r.stderr.includes("sem preset não há política"), "preset null → politica sai 1");
  const wsPresetRuim = gravar("cli/ws-preset-ruim.json", { workspaces: [{ nome: "x", prefixo: "/x", preset: "zzz" }] });
  r = cli(["politica", "--cwd", "/x"], { BRAIN_WORKSPACES: wsPresetRuim });
  afirmar(r.status === 1 && r.stderr.includes("preset desconhecido"), "preset desconhecido → 1");

  // mostrar
  const cfgMcp = gravar("cli/mcp/brain.config.json", {
    vars: { SEGREDO_PATH: "${BRAIN_TESTE_SEGREDO}" },
    produto: "Teste",
    roots: [{ path: "${HOME}/meu/decisoes", source: "decisao", repo: null }],
    git: { repos: [] },
    escrita: { comentarioNoCard: ["org/repo"] },
  });
  r = cli(["mostrar", "--cwd", "/lj/api", "--mcp", cfgMcp], { BRAIN_WORKSPACES: wsExemplo, BRAIN_TESTE_SEGREDO: "valor-secreto-123" });
  afirmar(r.status === 0, "mostrar → 0");
  afirmar(r.stdout.includes("pack: exemplo-comercio@1.0.0 (") && r.stdout.includes("pack.json)"), "mostrar: o pack com id@version e caminho");
  afirmar(r.stdout.includes("db: ") && r.stdout.includes("brain.db"), "mostrar: o banco");
  afirmar(r.stdout.includes("decisoes: ") && r.stdout.includes("/meu/decisoes"), "mostrar: a pasta de decisões (primeira raiz decisao)");
  afirmar(r.stdout.includes("org/repo"), "mostrar: o alvo de escrita externa");
  afirmar(/produto: .*\[origem: (pack|workspace|padrao)\]/.test(r.stdout), "mostrar: cada valor com a camada de origem");
  afirmar(!r.stdout.includes("valor-secreto-123") && !r.stderr.includes("valor-secreto-123"), "mostrar: nunca imprime o valor de BRAIN_TESTE_SEGREDO (R1.8)");
  afirmar(r.stdout.includes("aviso: pack do MCP (sem pack) difere do pack do workspace loja (exemplo-comercio@1.0.0)"), "mostrar: aviso quando o pack do MCP difere do do workspace");

  const cfgMcpComPack = gravar("cli/mcp2/brain.config.json", { roots: [], git: { repos: [] }, pack: join(raiz, "packs", "exemplo-comercio") });
  r = cli(["mostrar", "--cwd", "/lj/api", "--mcp", cfgMcpComPack], { BRAIN_WORKSPACES: wsExemplo });
  afirmar(r.status === 0 && !r.stdout.includes("aviso:"), "mostrar: packs iguais → sem aviso");
  r = cli(["mostrar", "--cwd", "/fora", "--mcp", cfgMcp], { BRAIN_WORKSPACES: wsExemplo, BRAIN_TESTE_SEGREDO: "valor-secreto-123" });
  afirmar(r.status === 0 && !r.stdout.includes("aviso:"), "mostrar: cwd fora de todo workspace → sem aviso");
  r = cli(["mostrar", "--cwd", "/lj/api", "--json"], { BRAIN_WORKSPACES: wsExemplo, BRAIN_TESTE_SEGREDO: "valor-secreto-123" });
  afirmar(r.status === 0 && JSON.parse(r.stdout).workspace.pack.id === "exemplo-comercio" && !r.stdout.includes("valor-secreto-123"), "mostrar --json → JSON válido, sem segredo");
  r = cli(["mostrar", "--cwd", "/lj", "--mcp", gravar("cli/mcp3/brain.config.json", { roots: [{ path: "${QQ_NAO_EXISTE}/a", source: "docs", repo: null }], git: { repos: [] } })], { BRAIN_WORKSPACES: wsExemplo });
  afirmar(r.status === 1 && r.stderr.includes("QQ_NAO_EXISTE"), "mostrar com config inválido → 1");
  r = cli(["mostrar", "--cwd", "/lj"], { BRAIN_WORKSPACES: semWs });
  afirmar(r.status === 0 && r.stdout.includes("workspace: nenhum"), "mostrar sem arquivo de workspaces → padrão + preset");
}

// ------------------------------------------------------------------------------------------
console.log("fachada hooks/brain-config.js: com o .cjs, sem o .cjs (cai no legado) e a API de sempre");
{
  const copiar = (comResolvedor) => {
    const d = mkdtempSync(join(tmp, "fachada-"));
    writeFileSync(join(d, "brain-config.js"), readFileSync(join(raiz, "plugins", "brain", "hooks", "brain-config.js")));
    if (comResolvedor) writeFileSync(join(d, "config-efetiva.cjs"), readFileSync(caminhoModulo));
    return join(d, "brain-config.js");
  };
  const arq = gravar("fachada/ws.json", {
    db: "${HOME}/x/brain.db",
    workspaces: [
      { nome: "trabalho", prefixo: "${HOME}/trabalho", exceto: ["a"] },
      { nome: "pessoal", prefixo: "${HOME}/pessoal", repos: ["b"], pack: "${HOME}/qualquer/pack/que/nao/existe" },
    ],
  });
  const sonda = (fachada, cwd) => {
    const codigo = `const c=require(${JSON.stringify(fachada)});
      const ws=c.doCwd(process.argv[1]);
      console.log(JSON.stringify({nome:ws&&ws.nome,db:ws&&ws.db,prefixo:ws&&ws.prefixo,
        exp:c.expandir("${"$"}{HOME}/a/${"$"}{NAO_EXISTE_QQ}"),barras:c.barras(["C:","x","y"].join(String.fromCharCode(92))),
        carregar:Object.keys(c.carregar()||{}),exports:Object.keys(c).sort()}))`;
    const r = spawnSync("node", ["-e", codigo, cwd], { encoding: "utf8", env: ambienteLimpo({ BRAIN_WORKSPACES: arq, HOME: "/home/teste" }) });
    return r.status === 0 ? JSON.parse(r.stdout) : { erro: r.stderr };
  };
  const com = copiar(true);
  const sem = copiar(false);
  for (const cwd of ["/home/teste/trabalho/x", "/home/teste/pessoal", "/home/teste/pessoal/y/z", "/fora"]) {
    afirmar(igual(sonda(com, cwd), sonda(sem, cwd)), `com e sem o .cjs: o mesmo doCwd para ${cwd}`);
  }
  const a = sonda(com, "/home/teste/pessoal/y");
  afirmar(a.nome === "pessoal" && a.db === "/home/teste/x/brain.db", "doCwd devolve o workspace com o db junto (pack declarado passa sem ser lido)");
  afirmar(igual(a.exports, ["ARQUIVO", "barras", "carregar", "doCwd", "expandir"]), "a fachada exporta os mesmos nomes de sempre");
  afirmar(a.exp === "/home/teste/a/" && a.barras === "C:/x/y", "expandir não estrito e barras como antes");
  afirmar(igual(a.carregar, ["db", "workspaces"]), "carregar devolve {db, workspaces}");
  // a única diferença sabida entre as duas: a fronteira de pasta (R1.7) só existe com o resolvedor.
  afirmar(sonda(com, "/home/teste/pessoal-x").nome === null, "com o resolvedor: ~/pessoal-x não casa ~/pessoal (R1.7)");
  afirmar(sonda(sem, "/home/teste/pessoal-x").nome === "pessoal", "legado: mantém o casamento por prefixo de antes (sem fronteira)");
  const fachadaSemArquivo = spawnSync("node", ["-e", `console.log(JSON.stringify(require(${JSON.stringify(com)}).carregar()))`], { encoding: "utf8", env: ambienteLimpo({ BRAIN_WORKSPACES: join(tmp, "nao-existe.json") }) });
  afirmar(fachadaSemArquivo.status === 0 && fachadaSemArquivo.stdout.trim() === "null", "sem arquivo de workspaces: carregar → null, sem lançar");
}

console.log("cópias de hooks para pasta temporária e listas do sync levam o config-efetiva.cjs");
{
  const le = (...p) => readFileSync(join(raiz, ...p), "utf8");
  for (const f of ["injecao.mjs", "jev.mjs", "telemetria.mjs"]) {
    afirmar(le("packages", "brain-mcp", "scripts", f).includes("config-efetiva.cjs"), `packages/brain-mcp/scripts/${f} copia o config-efetiva.cjs`);
  }
  // Desde a F4c do #113 a lista de hooks versionados mora em manifesto.json; os dois sync leem de lá.
  const manifesto = JSON.parse(le("manifesto.json"));
  afirmar(manifesto.hooks.includes("config-efetiva.cjs"), "manifesto.json: hooks inclui config-efetiva.cjs");
  afirmar(/manifesto\.json/.test(le("sync.sh")) && /manifesto\.json/.test(le("sync.ps1")), "sync.sh e sync.ps1 leem os hooks do manifesto.json");
}

// ------------------------------------------------------------------------------------------
console.log("painel, qa e autores: padrão do preset, pack, workspace, listas e CLI `painel`");
{
  const tem = (lista, trecho) => lista.some((e) => e.includes(trecho));
  const base = (politica) => ({ schemaVersion: 1, id: "pack-teste", version: "1.0.0", politica });
  const errosPack = (politica) => M.validarPack(base(politica));
  // Passa pelo caminho público: um brain-workspaces.json temporário.
  const arqWs = (entrada, pack) => {
    const dir = mkdtempSync(join(tmp, "painel-"));
    const e = { nome: "t", prefixo: dir, ...entrada };
    if (pack) {
      writeFileSync(join(dir, "pack.json"), JSON.stringify(pack));
      e.pack = join(dir, "pack.json");
    }
    return { dir, arq: gravar(`${dir.split("/").pop()}/ws.json`, { workspaces: [e] }) };
  };
  const resolver = (entrada, pack, repo = "dono/repo") => {
    const { dir, arq } = arqWs(entrada, pack);
    return M.resolverPainel({ cwd: dir, repo, arquivo: arq });
  };

  // Padrão do preset
  const pad = resolver({});
  afirmar(pad.painel.gpt === false && pad.painel.versao === 1, "padrão: gpt desligado, versao 1");
  afirmar(igual(pad.painel.por_etapa["spec-feature"], ["produto", "arquiteto", "seguranca", "dados?", "ux?", "operacao?"]), "padrão: spec-feature tem 3 papéis e dados?, ux?, operacao? condicionais");
  afirmar(igual(pad.painel.por_etapa["spec-correcao"], ["dev-dominio", "qa", "seguranca?", "dados?", "ux?", "operacao?"]), "padrão: spec-correcao ganha dados?, ux?, operacao?");
  afirmar(igual(pad.painel.por_etapa.plano, ["arquiteto", "dev-dominio", "dados?", "operacao?"]), "padrão: plano ganha dados? e operacao?");
  // Critério 2 do #176: o especialista de norma só entra pela declaração de um pack.
  afirmar(
    Object.values(pad.painel.por_etapa).every((l) => !l.some((p) => p.replace(/\?$/, "") === "norma-dominio")),
    "padrão sem pack: nenhuma etapa lista norma-dominio",
  );
  // O portão lê só `codigo`, com `?` = sensível (P7 do #176): papel com `area` nunca pode chegar lá.
  afirmar(igual(pad.painel.por_etapa.codigo, PADRAO_POR_ETAPA.codigo), "padrão: codigo do preset = PADRAO_POR_ETAPA.codigo do portao-config.mjs");
  afirmar(igual(pad.painel.por_etapa.qa, ["qa"]) && igual(pad.painel.distribuicao, { arquiteto: "alternar", revisor: "alternar" }), "padrão: etapa qa e distribuição");
  afirmar(pad.painel.teto_sessoes === null && igual(pad.painel.orcamento_por_frente, { sessoes: 40, usd: null }), "padrão: teto null, orçamento de 40 sessões");
  afirmar(pad.painel.sem_progresso_min === 20 && pad.origem["painel.sem_progresso_min"] === "preset", "padrão: vigia de 20 min, origem preset");
  afirmar(igual(pad.qa, { superficie: null, evidencia: "local", console_allowlist: null }), "padrão do qa: evidência local");
  afirmar(pad.origem["painel.gpt"] === "preset" && pad.origem["qa.evidencia"] === "preset", "origem: preset");

  // Autores: padrão resolvido pelo --repo
  afirmar(igual(pad.autores, ["dono"]) && pad.origem.autores === "repo", "autores sem declaração → [owner do repo], origem repo");
  afirmar(igual(resolver({}, null, "outro/x").autores, ["outro"]), "autores acompanha o --repo");

  // Pack: cada chave muda e a origem diz pack
  const pk = resolver({}, base({
    painel: { gpt: false, distribuicao: { revisor: "claude" }, por_etapa: { plano: ["arquiteto"] }, teto_sessoes: 2, orcamento_por_frente: { sessoes: 9, usd: 3.5 } },
    qa: { superficie: "cli", evidencia: "repo", console_allowlist: "qa/allow.txt" },
    autores: ["fulano", "ciclana"],
  }));
  afirmar(igual(pk.painel.distribuicao, { revisor: "claude" }), "pack: a distribuicao do pack substitui a do preset (mescla de primeiro nível)");
  afirmar(igual(pk.painel.por_etapa, { plano: ["arquiteto"] }), "pack: o por_etapa do pack substitui o inteiro do preset");
  afirmar(pk.painel.versao === 1 && pk.painel.gpt === false, "pack: as chaves que ele não trouxe seguem do preset");
  afirmar(pk.painel.teto_sessoes === 2 && igual(pk.painel.orcamento_por_frente, { sessoes: 9, usd: 3.5 }), "pack: teto e orçamento");
  afirmar(igual(pk.qa, { superficie: "cli", evidencia: "repo", console_allowlist: "qa/allow.txt" }), "pack: qa");
  afirmar(igual(pk.autores, ["fulano", "ciclana"]) && pk.origem.autores === "pack", "pack: autores declarados, origem pack");
  afirmar(pk.origem["painel.teto_sessoes"] === "pack" && pk.origem["painel.gpt"] === "pack" && pk.origem["qa.superficie"] === "pack", "origem: pack nas chaves que ele trouxe");
  afirmar(pk.origem["painel.versao"] === "preset", "origem: preset nas que ele não trouxe");
  const pkV = resolver({}, base({ painel: { sem_progresso_min: 7 } }));
  afirmar(pkV.painel.sem_progresso_min === 7 && pkV.origem["painel.sem_progresso_min"] === "pack", "pack: sem_progresso_min, origem pack");
  afirmar(resolver({ painel: { sem_progresso_min: 0 } }, base({ painel: { sem_progresso_min: 7 } })).painel.sem_progresso_min === 0, "workspace desliga o vigia com 0");

  // Workspace vence o pack; lista substitui; gpt e gpt_repos só aqui
  const ws = resolver(
    { painel: { gpt: true, gpt_repos: ["dono/repo"], por_etapa: { plano: ["dev-dominio", "arquiteto"] }, teto_sessoes: 5 }, qa: { superficie: "electron" }, autores: ["so-eu"] },
    base({ painel: { por_etapa: { plano: ["arquiteto"] }, teto_sessoes: 2 }, qa: { superficie: "cli", evidencia: "repo" }, autores: ["fulano"] })
  );
  afirmar(ws.painel.gpt === true && igual(ws.painel.gpt_repos, ["dono/repo"]), "workspace libera o gpt com a allowlist");
  afirmar(igual(ws.painel.por_etapa.plano, ["dev-dominio", "arquiteto"]) && ws.painel.teto_sessoes === 5, "workspace vence o pack; lista substitui a lista");
  afirmar(ws.qa.superficie === "electron" && ws.qa.evidencia === "repo", "qa: o workspace troca só a chave que traz");
  afirmar(igual(ws.autores, ["so-eu"]) && ws.origem.autores === "workspace" && ws.origem["painel.gpt"] === "workspace", "autores e gpt: origem workspace");
  afirmar(ws.workspace === "t", "a saída diz o workspace");

  // Pack que tenta liberar o gpt, ou outra permissão, é inválido
  afirmar(tem(errosPack({ painel: { gpt: true } }), "painel.gpt: true só vale na camada de workspace"), "pack com painel.gpt: true → inválido");
  afirmar(tem(errosPack({ painel: { gpt_repos: ["a/b"] } }), "gpt_repos só vale na camada de workspace"), "pack com gpt_repos → inválido");
  afirmar(errosPack({ painel: { gpt: false } }).length === 0, "pack com gpt: false é aceito");
  const eP = lanca(() => resolver({}, base({ painel: { gpt: true } })));
  afirmar(eP && eP.codigo === "pack-invalido", "resolver com pack que liga o gpt → pack-invalido");
  afirmar(tem(errosPack({ painel: { x: 1 } }), "chave não permitida em politica.painel: x"), "painel: chave desconhecida → erro");
  afirmar(tem(errosPack({ painel: { versao: 2 } }), "painel.versao"), "painel.versao ≠ 1 → erro");
  afirmar(tem(errosPack({ painel: { por_etapa: { deploy: ["qa"] } } }), "etapa desconhecida: deploy"), "etapa desconhecida → erro");
  afirmar(tem(errosPack({ painel: { por_etapa: { plano: [] } } }), "lista não vazia"), "etapa sem papéis → erro");
  afirmar(tem(errosPack({ painel: { por_etapa: { plano: ["Maius"] } } }), "fora do formato de papel"), "papel fora do formato → erro");
  afirmar(tem(errosPack({ painel: { distribuicao: { revisor: "gemini" } } }), "distribuicao.revisor"), "executor desconhecido → erro");
  afirmar(tem(errosPack({ painel: { teto_sessoes: 0 } }), "teto_sessoes"), "teto_sessoes 0 → erro");
  // 0 desliga o vigia (é o caminho do rollback na spec do card) e null é o padrão; o resto é erro.
  afirmar(errosPack({ painel: { sem_progresso_min: 0 } }).length === 0 && errosPack({ painel: { sem_progresso_min: null } }).length === 0, "sem_progresso_min 0 ou null → aceito");
  for (const ruim of [-1, 1.5, "20", true])
    afirmar(tem(errosPack({ painel: { sem_progresso_min: ruim } }), "sem_progresso_min"), `sem_progresso_min ${JSON.stringify(ruim)} → erro`);
  afirmar(tem(errosPack({ painel: { orcamento_por_frente: { usd: -1 } } }), "orcamento_por_frente.usd"), "usd negativo → erro");
  afirmar(tem(errosPack({ painel: { orcamento_por_frente: { reais: 1 } } }), "orcamento_por_frente: reais"), "orcamento com chave estranha → erro");
  afirmar(tem(errosPack({ qa: { superficie: "mobile" } }), "qa.superficie"), "superfície desconhecida → erro");
  afirmar(tem(errosPack({ qa: { evidencia: "nuvem" } }), "qa.evidencia"), "evidência desconhecida → erro");
  afirmar(tem(errosPack({ qa: { x: 1 } }), "chave não permitida em politica.qa: x"), "qa: chave desconhecida → erro");
  afirmar(tem(errosPack({ autores: [] }), "politica.autores"), "autores vazio → erro");
  afirmar(tem(errosPack({ autores: "eu" }), "politica.autores"), "autores que não é lista → erro");
  // Camada de workspace inválida: código config-invalida
  const eW = lanca(() => resolver({ painel: { gpt_repos: ["sem-barra"] } }));
  afirmar(eW && eW.codigo === "config-invalida" && eW.message.includes("gpt_repos[0]"), "workspace com gpt_repos fora do formato → config-invalida");

  // CLI: códigos 0/1/2 e sem segredo na saída
  const dirCli = mkdtempSync(join(tmp, "painel-cli-"));
  const wsCli = gravar("painel-cli/ws.json", { workspaces: [{ nome: "cli", prefixo: dirCli, painel: { gpt: true, gpt_repos: ["dono/repo"] } }] });
  const env = { BRAIN_WORKSPACES: wsCli, SEGREDO_DE_TESTE: "owner-secreto" };
  const ok = cli(["painel", "--cwd", dirCli, "--repo", "dono/repo"], env);
  const j = ok.status === 0 ? JSON.parse(ok.stdout) : null;
  afirmar(ok.status === 0 && j && j.painel.gpt === true && igual(j.autores, ["dono"]) && j.origem.autores === "repo", "CLI painel: código 0 e JSON com painel, qa, autores e origem");
  const mascarado = cli(["painel", "--cwd", dirCli, "--repo", "owner-secreto/x"], env);
  afirmar(mascarado.status === 0 && !mascarado.stdout.includes("owner-secreto") && mascarado.stdout.includes("***"), "CLI painel: valor de variável com cara de segredo sai mascarado");
  const semRepo = cli(["painel", "--cwd", dirCli], env);
  afirmar(semRepo.status === 1 && semRepo.stderr.includes("--repo"), "CLI painel: autores sem declaração e sem repo → código 1");
  const comAutores = gravar("painel-cli/ws2.json", { workspaces: [{ nome: "cli", prefixo: dirCli, autores: ["x"] }] });
  const semRepoOk = cli(["painel", "--cwd", dirCli], { BRAIN_WORKSPACES: comAutores });
  afirmar(semRepoOk.status === 0 && igual(JSON.parse(semRepoOk.stdout).autores, ["x"]), "CLI painel: autores declarados dispensam o repo");
  const ruim = gravar("painel-cli/ws3.json", { workspaces: [{ nome: "cli", prefixo: dirCli, qa: { superficie: "x" } }] });
  const r1 = cli(["painel", "--cwd", dirCli, "--repo", "a/b"], { BRAIN_WORKSPACES: ruim });
  afirmar(r1.status === 1 && r1.stderr.includes("qa.superficie"), "CLI painel: config inválida → código 1");
  afirmar(cli(["painel", "--repo", "sem-barra"]).status === 2, "CLI painel: --repo fora do formato → código 2");
  afirmar(cli(["painel", "--x"]).status === 2, "CLI painel: opção desconhecida → código 2");
  afirmar(cli(["painel", "--cwd"]).status === 2, "CLI painel: opção sem valor → código 2");
}

console.log("as três cópias do resolvedor (hooks do plugin brain, MCP, lib do plugin gm) e as duas do helper de caminhos são idênticas (R1.3, F5)");
{
  const a = readFileSync(join(raiz, "plugins", "brain", "hooks", "config-efetiva.cjs"));
  const b = readFileSync(join(raiz, "packages", "brain-mcp", "src", "config-efetiva.cjs"));
  const c = readFileSync(join(raiz, "plugins", "gm", "lib", "config-efetiva.cjs"));
  afirmar(a.equals(b), "plugins/brain/hooks/config-efetiva.cjs e packages/brain-mcp/src/config-efetiva.cjs são iguais byte a byte");
  afirmar(a.equals(c), "plugins/brain/hooks/config-efetiva.cjs e plugins/gm/lib/config-efetiva.cjs são iguais byte a byte");
  const h1 = readFileSync(join(raiz, "plugins", "gm", "lib", "caminhos.mjs"));
  const h2 = readFileSync(join(raiz, "plugins", "gm", "skills", "_esteira", "lib", "caminhos.mjs"));
  afirmar(h1.equals(h2), "plugins/gm/lib/caminhos.mjs e plugins/gm/skills/_esteira/lib/caminhos.mjs são iguais byte a byte");
}

// ---- modo privado: só na máquina do mantenedor ----
const argValor = (nome) => {
  const i = process.argv.indexOf(nome);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const packPrivado = argValor("--pack");
const referencia = argValor("--referencia");
if (packPrivado || referencia) {
  console.log("modo privado: equivalência com o pack (R1.5a e R1.5b)");
  if (!packPrivado || !referencia || !existsSync(referencia) || !existsSync(join(packPrivado))) {
    console.error("modo privado: use --pack <pasta do pack> --referencia <pasta congelada>, as duas existentes");
    process.exit(2);
  }
  const dist = join(raiz, "packages", "brain-mcp", "dist", "descricoes.js");
  if (!existsSync(dist)) {
    console.error("modo privado: falta brain-mcp/dist (rode `npm run build` em brain-mcp/)");
    process.exit(2);
  }
  const lerRef = (n) => JSON.parse(readFileSync(join(referencia, n), "utf8"));
  const cfg = lerRef("brain.config.json");
  cfg.pack = packPrivado;
  const arqCfg = gravar("privado/brain.config.json", cfg);
  const { efetiva } = M.resolverMcp({ arquivo: arqCfg, builtins: { HOME: process.env.HOME, CLAUDE_HOME: join(process.env.HOME, ".claude"), BRAIN_ROOT: join(raiz, "packages", "brain-mcp") } });
  // (a) sinônimos como mapa de conjuntos
  const conjuntos = (m) => Object.fromEntries(Object.keys(m).sort().map((k) => [k, [...new Set(m[k])].sort()]));
  const esperado = conjuntos(lerRef("sinonimos.json"));
  const obtido = conjuntos(efetiva.sinonimos);
  // o padrão e o preset trazem `spec` e `esteira`, que a referência já tem embutidos no search.ts de origin/dev
  afirmar(igual(obtido, esperado), "sinônimos efetivos (config viva + pack) iguais a sinonimos.json, como mapa de conjuntos");
  if (!igual(obtido, esperado)) {
    for (const k of new Set([...Object.keys(obtido), ...Object.keys(esperado)])) {
      if (!igual(obtido[k], esperado[k])) console.log(`    ${k}: obtido=${JSON.stringify(obtido[k])} esperado=${JSON.stringify(esperado[k])}`);
    }
  }
  // (b) as quatro strings das descrições
  const { descricoes } = await import(pathToFileURL(dist).href);
  const lista = lerRef("tools-list.json");
  const tool = (n) => lista.tools.find((t) => t.name === n);
  const d = descricoes(efetiva.produto, efetiva.exemplos);
  afirmar(d.search === tool("search_context").description, "descrição de search_context igual à de tools-list.json");
  afirmar(d.repo === tool("search_context").inputSchema.properties.repo.description, "descrição do parâmetro repo igual");
  afirmar(d.vizinhanca === tool("vizinhanca").description, "descrição de vizinhanca igual");
  // O `alvo` mudou de propósito (F3 do #100: `repo#<card>`): compara com o texto novo da spec, não com a referência.
  const ex = efetiva.exemplos;
  afirmar(
    d.alvo === `número do card (${ex.card}), #${ex.card}, repo#${ex.card}, slug da feature, ou nome de arquivo (${ex.arquivo})`,
    "descrição do parâmetro alvo igual ao texto da F3 do #100"
  );
}

console.log(falhas === 0 ? "\nTudo verde." : `\n${falhas} caso(s) falharam.`);
process.exit(falhas === 0 ? 0 : 1);
