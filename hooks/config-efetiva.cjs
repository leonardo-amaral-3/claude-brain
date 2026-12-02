// Resolvedor da config efetiva do brain: um módulo só, em CommonJS e sem dependência, que o
// servidor MCP, os hooks e os scripts das skills chamam para obter a MESMA resposta.
//
// Por que CJS e por que cópias: é o único formato que os três consumidores carregam sem build
// próprio (o MCP o recebe pelo `dist/`, os hooks por `~/.claude/hooks/`, as skills pelo caminho
// relativo). As cópias são conferidas byte a byte pelo scripts/config-efetiva-teste.mjs, porque
// duas implementações que divergem em silêncio é exatamente o defeito que este módulo existe
// para impedir.
//
// Camadas, da menos para a mais específica: padrão do produto → preset → pack → workspace.
// O pack é só dado (JSON): vocabulário e política de um domínio. Ele nunca concede permissão —
// `escrita` e `dados` só vêm do `brain.config.json` da máquina, e pack com `escrita` é inválido.
//
// CLI (só quando executado direto): `mostrar`, `politica` e `validar-pack`. Códigos: 0 ok,
// 1 erro de config, 2 argumento inválido.
"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");

const SCHEMA_VERSION = 1;

const congelar = (o) => {
  if (o && typeof o === "object" && !Object.isFrozen(o)) {
    Object.freeze(o);
    for (const v of Object.values(o)) congelar(v);
  }
  return o;
};

const PADRAO = congelar({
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

const PRESETS = congelar({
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
        {
          id: "dado",
          rotulo: "dado",
          pergunta:
            "A mudança descrita nesta spec altera dados já gravados, o formato em que são gravados, ou como dados existentes são lidos, tratados ou apagados?",
        },
        {
          id: "deploy",
          rotulo: "deploy",
          pergunta:
            "A mudança descrita nesta spec altera como o sistema é implantado: infraestrutura, configuração de ambiente, pipeline de deploy ou o processo de instalação?",
        },
        {
          id: "migration",
          rotulo: "migration",
          pergunta:
            "A mudança descrita nesta spec inclui uma migration: mudança de schema, de formato em disco, ou script que converte dados existentes?",
        },
      ],
    },
  },
});

const PRESET_PADRAO = "gm-github";

class ErroConfig extends Error {
  constructor(codigo, mensagem) {
    super(mensagem);
    this.name = "ErroConfig";
    this.codigo = codigo;
  }
}

// ---------------------------------------------------------------------------------------------
// Utilidades de texto e de caminho
// ---------------------------------------------------------------------------------------------

/** NFD, sem acento, minúsculo: a mesma normalização da busca (search.ts). */
function normalizar(s) {
  return String(s)
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
}

const BS = String.fromCharCode(92);
const barras = (p) => String(p == null ? "" : p).split(BS).join("/");

const claudeHome = () => process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), ".claude");

/**
 * `${VAR}` em caminho. Duas políticas, porque as duas existem hoje e uma não pode herdar o
 * defeito da outra:
 *  - estrito (servidor MCP): variável indefinida ou malformada LANÇA. Um caminho meio-expandido
 *    vira pasta literal na primeira escrita, e a tool que escreveu jura que gravou.
 *  - não estrito (hooks): variável ausente vira "". Hook que lança cala o briefing, e hook mudo
 *    é o pior modo de falhar.
 * `vars` tem precedência sobre o ambiente do processo.
 */
function expandir(valor, vars, { estrito = false } = {}) {
  const tabela = vars || {};
  const saida = String(valor).replace(/\$\{(\w+)\}/g, (_todo, nome) => {
    const v = tabela[nome] !== undefined ? tabela[nome] : process.env[nome];
    if (v === undefined) {
      if (estrito) throw new ErroConfig("var-indefinida", `variavel \${${nome}} nao definida (veja o bloco "vars")`);
      return "";
    }
    return barras(v);
  });
  // Sobrou um `${`? O nome não casou o \w+ (`${WS-1}`, `${ WS }`) e passaria reto.
  if (estrito && saida.includes("${")) {
    throw new ErroConfig(
      "var-malformada",
      `"${valor}" tem variavel malformada — use \${NOME} com letras, numeros ou _`
    );
  }
  return saida;
}

const ehObjeto = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const ehTexto = (v) => typeof v === "string" && v.trim() !== "";
const unicos = (lista) => [...new Set(lista)];
const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

// ---------------------------------------------------------------------------------------------
// Esquema do pack (só dado)
// ---------------------------------------------------------------------------------------------

const RE_ID_PACK = /^[a-z0-9][a-z0-9-]{1,40}$/;
const RE_VERSAO = /^\d+\.\d+\.\d+$/;
const RE_ID_ITEM = /^[a-z][a-z0-9-]{1,30}$/;

const CHAVES_PACK = ["schemaVersion", "id", "version", "nome", "produto", "glossario", "sinonimos", "exemplos", "politica"];
const CHAVES_EXEMPLOS = ["buscaPalavraChave", "buscaPergunta", "repos", "card", "arquivo"];
const CHAVES_POLITICA = [
  "fluxoCritico",
  "evidencias",
  "severidade",
  "janelas",
  "prazosExternos",
  "categoriasSensiveis",
  "ordemCategorias",
];
const NIVEIS = ["S1", "S2", "S3"];
const CHAVES_NIVEL = ["resumo", "complemento", "criterios"];

/**
 * Valida o ESQUEMA de um pack (não olha o preset). Devolve a lista de erros; vazia = válido.
 * Chave desconhecida é erro em todo nível: um pack que "funciona" com uma chave ignorada é um
 * pack que o autor acha que concede algo (`escrita`, `permissoes`) e não concede.
 */
function validarPack(obj) {
  const erros = [];
  if (!ehObjeto(obj)) return ["pack deve ser um objeto JSON"];

  const so = (o, permitidas, onde) => {
    for (const k of Object.keys(o)) if (!permitidas.includes(k)) erros.push(`chave não permitida em ${onde}: ${k}`);
  };
  const texto = (v, onde) => {
    if (!ehTexto(v)) erros.push(`${onde} deve ser um texto não vazio`);
  };
  const listaDeTextos = (v, onde) => {
    if (!Array.isArray(v)) return erros.push(`${onde} deve ser uma lista de textos`);
    v.forEach((x, i) => texto(x, `${onde}[${i}]`));
  };

  so(obj, CHAVES_PACK, "pack");

  if (obj.schemaVersion !== SCHEMA_VERSION) erros.push(`schemaVersion deve ser o inteiro ${SCHEMA_VERSION}`);
  if (typeof obj.id !== "string" || !RE_ID_PACK.test(obj.id)) erros.push(`id fora do formato ${RE_ID_PACK}`);
  if (typeof obj.version !== "string" || !RE_VERSAO.test(obj.version)) erros.push(`version fora do formato ${RE_VERSAO}`);

  if (obj.nome !== undefined) texto(obj.nome, "nome");
  if (obj.produto !== undefined) texto(obj.produto, "produto");

  if (obj.glossario !== undefined) {
    if (!Array.isArray(obj.glossario)) erros.push("glossario deve ser uma lista de {termo, definicao}");
    else
      obj.glossario.forEach((g, i) => {
        if (!ehObjeto(g)) return erros.push(`glossario[${i}] deve ser um objeto {termo, definicao}`);
        so(g, ["termo", "definicao"], `glossario[${i}]`);
        texto(g.termo, `glossario[${i}].termo`);
        texto(g.definicao, `glossario[${i}].definicao`);
      });
  }

  if (obj.sinonimos !== undefined) {
    if (!ehObjeto(obj.sinonimos)) erros.push("sinonimos deve ser um mapa termo → lista de textos");
    else
      for (const [k, v] of Object.entries(obj.sinonimos)) {
        if (!ehTexto(k)) erros.push("sinonimos tem uma chave vazia");
        listaDeTextos(v, `sinonimos.${k}`);
      }
  }

  if (obj.exemplos !== undefined) {
    if (!ehObjeto(obj.exemplos)) erros.push("exemplos deve ser um objeto");
    else {
      so(obj.exemplos, CHAVES_EXEMPLOS, "exemplos");
      for (const k of CHAVES_EXEMPLOS) {
        if (obj.exemplos[k] === undefined) continue;
        if (k === "repos") listaDeTextos(obj.exemplos[k], "exemplos.repos");
        else texto(obj.exemplos[k], `exemplos.${k}`);
      }
    }
  }

  if (obj.politica !== undefined) {
    const p = obj.politica;
    if (!ehObjeto(p)) erros.push("politica deve ser um objeto");
    else {
      so(p, CHAVES_POLITICA, "politica");
      if (p.fluxoCritico !== undefined) texto(p.fluxoCritico, "politica.fluxoCritico");
      if (p.evidencias !== undefined) listaDeTextos(p.evidencias, "politica.evidencias");
      if (p.prazosExternos !== undefined) listaDeTextos(p.prazosExternos, "politica.prazosExternos");

      if (p.severidade !== undefined) {
        if (!ehObjeto(p.severidade)) erros.push("politica.severidade deve ser um objeto com S1, S2 e S3");
        else {
          so(p.severidade, NIVEIS, "politica.severidade");
          for (const nivel of NIVEIS) {
            const n = p.severidade[nivel];
            if (n === undefined) continue;
            if (!ehObjeto(n)) {
              erros.push(`politica.severidade.${nivel} deve ser um objeto`);
              continue;
            }
            so(n, CHAVES_NIVEL, `politica.severidade.${nivel}`);
            if (n.resumo !== undefined) texto(n.resumo, `politica.severidade.${nivel}.resumo`);
            if (n.complemento !== undefined) texto(n.complemento, `politica.severidade.${nivel}.complemento`);
            if (n.criterios !== undefined) {
              if (nivel !== "S1") erros.push(`politica.severidade.${nivel}.criterios só existe em S1`);
              else listaDeTextos(n.criterios, "politica.severidade.S1.criterios");
            }
          }
        }
      }

      const itens = (lista, onde, campos) => {
        if (!Array.isArray(lista)) return erros.push(`${onde} deve ser uma lista`);
        const vistos = new Set();
        lista.forEach((it, i) => {
          if (!ehObjeto(it)) return erros.push(`${onde}[${i}] deve ser um objeto`);
          so(it, campos, `${onde}[${i}]`);
          if (typeof it.id !== "string" || !RE_ID_ITEM.test(it.id)) erros.push(`${onde}[${i}].id fora do formato ${RE_ID_ITEM}`);
          else if (vistos.has(it.id)) erros.push(`${onde}[${i}].id repetido: ${it.id}`);
          else vistos.add(it.id);
          for (const c of campos) if (c !== "id") texto(it[c], `${onde}[${i}].${c}`);
        });
      };
      if (p.janelas !== undefined) itens(p.janelas, "politica.janelas", ["id", "texto"]);
      if (p.categoriasSensiveis !== undefined)
        itens(p.categoriasSensiveis, "politica.categoriasSensiveis", ["id", "rotulo", "pergunta"]);

      if (p.ordemCategorias !== undefined) {
        listaDeTextos(p.ordemCategorias, "politica.ordemCategorias");
        if (Array.isArray(p.ordemCategorias) && new Set(p.ordemCategorias).size !== p.ordemCategorias.length)
          erros.push("politica.ordemCategorias tem id repetido");
      }
    }
  }
  return erros;
}

// ---------------------------------------------------------------------------------------------
// Mescla
// ---------------------------------------------------------------------------------------------

/** Erros de mescla pack × preset (o pack já passou pelo esquema). */
function errosDeMescla(preset, pack) {
  const erros = [];
  for (const k of Object.keys(pack || {})) if (!CHAVES_PACK.includes(k)) erros.push(`chave não permitida em pack: ${k}`);
  const pp = pack && pack.politica;
  if (!pp) return erros;
  if (!preset) {
    erros.push("política de pack exige um preset");
    return erros;
  }
  const doPreset = preset.politica.categoriasSensiveis.map((c) => c.id);
  const doPack = (pp.categoriasSensiveis || []).map((c) => c.id);
  for (const id of doPack) if (doPreset.includes(id)) erros.push(`categoria "${id}" já é do preset`);
  if (pp.ordemCategorias) {
    const efetivos = [...doPreset, ...doPack];
    const ordem = pp.ordemCategorias;
    const ok = ordem.length === efetivos.length && efetivos.every((id) => ordem.includes(id));
    if (!ok)
      erros.push(`ordemCategorias deve ser uma permutação exata das categorias efetivas (${efetivos.join(", ")})`);
  }
  return erros;
}

/** Última camada que define o campo vence; `camadas` vem da mais genérica para a mais específica. */
function mesclarPolitica(preset, pack) {
  const erros = errosDeMescla(preset, pack);
  if (erros.length) throw new ErroConfig("pack-invalido", erros.join("\n"));
  const base = preset ? clone(preset.politica) : null;
  const pp = pack && pack.politica ? clone(pack.politica) : null;
  if (!base) return null;
  if (!pp) return base;

  const saida = base;
  for (const campo of ["fluxoCritico", "evidencias", "prazosExternos"]) if (pp[campo] !== undefined) saida[campo] = pp[campo];

  for (const nivel of NIVEIS) {
    if (!pp.severidade || !pp.severidade[nivel]) continue;
    saida.severidade[nivel] = Object.assign({}, saida.severidade[nivel], pp.severidade[nivel]);
  }

  // Janelas: união por id; mesmo id, a última vence, na posição da primeira.
  for (const j of pp.janelas || []) {
    const i = saida.janelas.findIndex((x) => x.id === j.id);
    if (i >= 0) saida.janelas[i] = j;
    else saida.janelas.push(j);
  }

  // Categorias: preset primeiro, depois pack; `ordemCategorias` (permutação já validada) manda.
  const todas = [...saida.categoriasSensiveis, ...(pp.categoriasSensiveis || [])];
  if (pp.ordemCategorias) {
    const porId = new Map(todas.map((c) => [c.id, c]));
    saida.categoriasSensiveis = pp.ordemCategorias.map((id) => porId.get(id));
  } else saida.categoriasSensiveis = todas;
  return saida;
}

const CAMADAS = ["padrao", "preset", "pack", "workspace"];

/** Sinônimos: união por chave normalizada, valores normalizados e únicos, na ordem de chegada. */
function unirSinonimos(destino, origem) {
  for (const [k, lista] of Object.entries(origem || {})) {
    const chave = normalizar(k);
    destino[chave] = unicos([...(destino[chave] || []), ...lista.map(normalizar)]);
  }
}

/**
 * Funde as camadas já lidas. `camadas` é uma lista de {nome, produto?, sinonimos?, exemplos?,
 * glossario?}; a política vem pronta (mesclarPolitica) porque ela tem regras próprias.
 */
function fundir(camadas, politica) {
  const origem = {};
  let produto;
  const sinonimos = {};
  const exemplos = {};
  const glossario = new Map();
  for (const c of camadas) {
    if (c.produto !== undefined) {
      produto = c.produto;
      origem.produto = c.nome;
    }
    if (c.sinonimos) {
      unirSinonimos(sinonimos, c.sinonimos);
      origem.sinonimos = c.nome;
    }
    for (const [k, v] of Object.entries(c.exemplos || {})) {
      exemplos[k] = Array.isArray(v) ? v.slice() : v;
      origem[`exemplos.${k}`] = c.nome;
    }
    for (const g of c.glossario || []) {
      glossario.set(normalizar(g.termo), g);
      origem.glossario = c.nome;
    }
  }
  return { produto, sinonimos, exemplos, glossario: [...glossario.values()], politica, origem };
}

// ---------------------------------------------------------------------------------------------
// Pack e preset
// ---------------------------------------------------------------------------------------------

function obterPreset(id) {
  if (id === null) return null;
  const nome = id === undefined ? PRESET_PADRAO : id;
  if (typeof nome !== "string" || !Object.prototype.hasOwnProperty.call(PRESETS, nome))
    throw new ErroConfig("preset-desconhecido", `preset desconhecido: "${nome}"`);
  return PRESETS[nome];
}

/** Aceita a pasta do pack ou o arquivo. */
function caminhoDoPack(caminho) {
  try {
    if (fs.statSync(caminho).isDirectory()) return path.join(caminho, "pack.json");
  } catch {
    /* o erro de leitura sai em lerPack, com a mensagem certa */
  }
  return caminho;
}

/** Lê e valida o esquema. Lança ErroConfig (pack-ilegivel ou pack-invalido). */
function lerPack(caminho) {
  const arquivo = caminhoDoPack(caminho);
  let obj;
  try {
    obj = JSON.parse(fs.readFileSync(arquivo, "utf8"));
  } catch (e) {
    throw new ErroConfig("pack-ilegivel", `pack ilegível (${arquivo}): ${e.message}`);
  }
  const erros = validarPack(obj);
  if (erros.length) throw new ErroConfig("pack-invalido", `pack inválido (${arquivo}):\n${erros.join("\n")}`);
  return obj;
}

const resumoPack = (pack, caminho) => (pack ? { id: pack.id, version: pack.version, caminho } : null);
const resumoPreset = (p) => (p ? { id: p.id, version: p.version } : null);

/** padrão → preset → pack → (camada de workspace, se vier). */
function montarEfetiva({ preset, pack, caminhoPack, workspace }) {
  const camadas = [{ nome: "padrao", produto: PADRAO.produto, sinonimos: PADRAO.sinonimos, exemplos: PADRAO.exemplos }];
  if (preset) camadas.push({ nome: "preset", sinonimos: preset.sinonimos });
  if (pack)
    camadas.push({
      nome: "pack",
      produto: pack.produto,
      sinonimos: pack.sinonimos,
      exemplos: pack.exemplos,
      glossario: pack.glossario,
    });
  if (workspace) camadas.push(Object.assign({ nome: "workspace" }, workspace));
  const politica = mesclarPolitica(preset, pack);
  const f = fundir(camadas, politica);

  // De onde veio cada pedaço da política.
  if (politica) {
    const pp = (pack && pack.politica) || {};
    for (const campo of ["fluxoCritico", "evidencias", "prazosExternos", "severidade", "janelas"])
      f.origem[`politica.${campo}`] = pp[campo] !== undefined ? "pack" : "preset";
    f.origem["politica.categoriasSensiveis"] = pp.categoriasSensiveis ? "pack" : "preset";
  }
  return {
    schemaVersion: SCHEMA_VERSION,
    produto: f.produto,
    sinonimos: f.sinonimos,
    exemplos: f.exemplos,
    glossario: f.glossario,
    politica: f.politica,
    preset: resumoPreset(preset),
    pack: resumoPack(pack, caminhoPack),
    escrita: null,
    dados: null,
    origem: f.origem,
  };
}

// ---------------------------------------------------------------------------------------------
// MCP: brain.config.json
// ---------------------------------------------------------------------------------------------

/**
 * Lê o `brain.config.json` do servidor. `builtins` = {HOME, CLAUDE_HOME, BRAIN_ROOT}, vindos do
 * chamador (só ele sabe onde está o pacote). Devolve:
 *  - `bruto`: o config com os caminhos expandidos e `roots[].recursive` com padrão `true` — o que
 *    o `loadConfig` devolvia antes deste módulo;
 *  - `efetiva`: a config efetiva (produto, sinônimos, exemplos, política, pack, escrita, dados).
 */
function resolverMcp({ arquivo, builtins }) {
  let cfg;
  try {
    cfg = JSON.parse(fs.readFileSync(arquivo, "utf8"));
  } catch (e) {
    throw new ErroConfig("config-ilegivel", `não consegui ler ${arquivo}: ${e.message}`);
  }
  if (!ehObjeto(cfg)) throw new ErroConfig("config-ilegivel", `${arquivo} deve conter um objeto JSON`);

  const vars = {};
  for (const k of ["HOME", "CLAUDE_HOME", "BRAIN_ROOT"]) vars[k] = barras((builtins || {})[k]);
  // Duas passadas bastam para `vars` citar embutidas e umas as outras sem virar resolvedor de grafo.
  for (const [k, v] of Object.entries(cfg.vars || {})) vars[k] = expandir(v, vars, { estrito: true });
  for (const k of Object.keys(cfg.vars || {})) vars[k] = expandir(vars[k], vars, { estrito: true });
  const est = (v) => expandir(v, vars, { estrito: true });

  const bruto = clone(cfg);
  for (const r of bruto.roots || []) {
    r.path = est(r.path);
    if (r.recursive === undefined) r.recursive = true;
  }
  for (const r of (bruto.git && bruto.git.repos) || []) r.path = est(r.path);

  const preset = obterPreset(cfg.preset);
  let pack = null;
  let caminhoPack = null;
  if (cfg.pack !== undefined && cfg.pack !== null) {
    bruto.pack = est(cfg.pack);
    caminhoPack = caminhoDoPack(path.resolve(path.dirname(arquivo), bruto.pack));
    pack = lerPack(caminhoPack);
  }

  const efetiva = montarEfetiva({
    preset,
    pack,
    caminhoPack,
    workspace: { produto: cfg.produto, sinonimos: cfg.sinonimos, exemplos: cfg.exemplos },
  });
  // `escrita` e `dados` só da máquina: nunca de pack nem de preset.
  efetiva.escrita = cfg.escrita === undefined ? null : clone(cfg.escrita);
  efetiva.dados = cfg.dados ? est(cfg.dados) : null;
  if (efetiva.escrita !== null) efetiva.origem.escrita = "workspace";
  if (efetiva.dados !== null) efetiva.origem.dados = "workspace";
  return { bruto, efetiva };
}

// ---------------------------------------------------------------------------------------------
// Hooks e skills: brain-workspaces.json
// ---------------------------------------------------------------------------------------------

function arquivoDeWorkspaces(arquivo) {
  return arquivo || process.env.BRAIN_WORKSPACES || path.join(claudeHome(), "brain-workspaces.json");
}

/**
 * Config dos workspaces, ou null (sem arquivo, ilegível ou sem workspaces). Nunca lança: hook sem
 * config não faz nada, de propósito.
 */
function lerWorkspaces({ arquivo } = {}) {
  const alvo = arquivoDeWorkspaces(arquivo);
  try {
    const c = JSON.parse(fs.readFileSync(alvo, "utf8"));
    const vars = { HOME: os.homedir(), CLAUDE_HOME: claudeHome() };
    const exp = (v) => expandir(v, vars);
    const workspaces = (c.workspaces || []).map((w) => {
      const x = Object.assign({}, w, { prefixo: exp(w.prefixo) });
      if (typeof w.pack === "string") x.pack = exp(w.pack);
      if (typeof w.preset === "string") x.preset = exp(w.preset);
      return x;
    });
    if (!workspaces.length) return null;
    return { db: c.db ? exp(c.db) : null, workspaces, arquivo: alvo };
  } catch {
    return null;
  }
}

/**
 * O workspace que contém o cwd, com `db`, ou null. O casamento respeita a fronteira de pasta:
 * `~/pessoal` casa `~/pessoal` e `~/pessoal/x`, mas não `~/pessoal-x`. Vence o primeiro na ordem
 * do arquivo.
 */
function workspaceDoCwd(cwd, { arquivo } = {}) {
  const c = lerWorkspaces({ arquivo });
  if (!c) return null;
  const alvo = barras(cwd).toLowerCase();
  const ws = c.workspaces.find((w) => {
    const p = barras(w.prefixo).toLowerCase().replace(/\/+$/, "");
    return alvo === p || alvo.startsWith(p + "/");
  });
  return ws ? Object.assign({}, ws, { db: c.db }) : null;
}

/** Config efetiva do workspace do cwd (sem workspace: padrão + preset). Lança ErroConfig. */
function resolverWorkspace({ cwd, arquivo } = {}) {
  const ws = workspaceDoCwd(cwd === undefined ? process.cwd() : cwd, { arquivo });
  const preset = obterPreset(ws ? ws.preset : undefined);
  let pack = null;
  let caminhoPack = null;
  if (ws && typeof ws.pack === "string" && ws.pack) {
    const base = path.dirname(arquivoDeWorkspaces(arquivo));
    caminhoPack = caminhoDoPack(path.resolve(base, ws.pack));
    pack = lerPack(caminhoPack);
  }
  const efetiva = montarEfetiva({ preset, pack, caminhoPack, workspace: null });
  efetiva.workspace = ws ? { nome: ws.nome, prefixo: ws.prefixo, db: ws.db } : null;
  return efetiva;
}

// ---------------------------------------------------------------------------------------------
// Política em markdown (o que as skills leem)
// ---------------------------------------------------------------------------------------------

function renderizarPolitica(efetiva) {
  const p = efetiva.politica;
  if (!p) throw new ErroConfig("preset-desconhecido", "sem preset não há política");
  const presetTxt = efetiva.preset ? `preset ${efetiva.preset.id}@${efetiva.preset.version}` : "preset nenhum";
  const packTxt = efetiva.pack ? `pack ${efetiva.pack.id}@${efetiva.pack.version}` : "sem pack";
  const fecha = (t) => (/[.!?]$/.test(t) ? t : `${t}.`);

  const s = p.severidade;
  const linhas = [`Política: ${presetTxt} · ${packTxt}`, "### Fluxo crítico", p.fluxoCritico, "### Severidade"];
  linhas.push(`- **S1** — ${fecha(s.S1.resumo)}${s.S1.complemento ? ` ${s.S1.complemento}` : ""}`);
  const crit = s.S1.criterios || [];
  if (crit.length) {
    linhas.push("  Critério do trilho expedite (precisa de ao menos um, em produção):");
    crit.forEach((c, i) => linhas.push(`  - ${c}${i < crit.length - 1 ? "; ou" : ""}`));
  }
  linhas.push(`- **S2** — ${s.S2.resumo}`, `- **S3** — ${s.S3.resumo}`);
  linhas.push("### Janelas de negócio");
  linhas.push(
    p.janelas.length
      ? p.janelas.map((j) => j.texto).join("\n\n")
      : "Nenhuma janela declarada: a severidade não muda com o calendário."
  );
  linhas.push("### Prazos externos", p.prazosExternos.join(", "));
  linhas.push("### Evidências", p.evidencias.join(", "));
  linhas.push("### Categorias sensíveis");
  for (const c of p.categoriasSensiveis) linhas.push(`- \`${c.id}\` — ${c.rotulo}: ${c.pergunta}`);
  return linhas.join("\n");
}

// ---------------------------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------------------------

const USO = [
  "uso: config-efetiva.cjs <comando> [opções]",
  "  mostrar [--cwd <dir>] [--mcp <brain.config.json>] [--brain-root <dir>] [--json]",
  "  politica [--cwd <dir>]",
  "  validar-pack <caminho> [--preset <id>]",
].join("\n");

class ErroDeUso extends Error {}

function lerOpcoes(argv, comValor, comFlag, posicionais = 0) {
  const opts = {};
  const pos = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (comValor.includes(a)) {
      if (i + 1 >= argv.length) throw new ErroDeUso(`${a} pede um valor`);
      opts[a.slice(2)] = argv[++i];
    } else if (comFlag.includes(a)) opts[a.slice(2)] = true;
    else if (a.startsWith("--")) throw new ErroDeUso(`opção desconhecida: ${a}`);
    else pos.push(a);
  }
  if (pos.length !== posicionais) throw new ErroDeUso(`esperava ${posicionais} argumento(s) posicional(is), vieram ${pos.length}`);
  return { opts, pos };
}

/** Valores de variáveis de ambiente que parecem credencial: nunca saem no `mostrar`. */
function segredosDoAmbiente() {
  const re = /(SECRET|SEGREDO|TOKEN|PASSWORD|PASSWD|SENHA|CREDENTIAL|API_?KEY|PRIVATE)/i;
  return Object.entries(process.env)
    .filter(([k, v]) => re.test(k) && typeof v === "string" && v.length >= 3)
    .map(([, v]) => v);
}

const rotuloPack = (e) => (e.pack ? `${e.pack.id}@${e.pack.version}` : "sem pack");

function descreverEfetiva(titulo, e, extras = []) {
  const o = e.origem;
  const linhas = [titulo];
  linhas.push(`  preset: ${e.preset ? `${e.preset.id}@${e.preset.version}` : "nenhum"}`);
  linhas.push(`  pack: ${e.pack ? `${e.pack.id}@${e.pack.version} (${e.pack.caminho})` : "sem pack"}`);
  linhas.push(`  produto: ${e.produto}  [origem: ${o.produto}]`);
  linhas.push(`  sinonimos: ${Object.keys(e.sinonimos).length} chave(s)  [origem: ${o.sinonimos}]`);
  for (const [k, v] of Object.entries(e.exemplos)) linhas.push(`  exemplos.${k}: ${JSON.stringify(v)}  [origem: ${o[`exemplos.${k}`]}]`);
  linhas.push(`  glossario: ${e.glossario.length} termo(s)${o.glossario ? `  [origem: ${o.glossario}]` : ""}`);
  if (e.politica) {
    const c = e.politica.categoriasSensiveis.map((x) => x.id).join(", ");
    linhas.push(`  politica.fluxoCritico: ${e.politica.fluxoCritico}  [origem: ${o["politica.fluxoCritico"]}]`);
    linhas.push(`  politica.severidade: S1/S2/S3  [origem: ${o["politica.severidade"]}]`);
    linhas.push(`  politica.janelas: ${e.politica.janelas.length}  [origem: ${o["politica.janelas"]}]`);
    linhas.push(`  politica.categoriasSensiveis: ${c}  [origem: ${o["politica.categoriasSensiveis"]}]`);
  } else linhas.push("  politica: nenhuma (sem preset)");
  linhas.push(...extras.map((x) => `  ${x}`));
  return linhas.join("\n");
}

function comandoMostrar(argv, saida) {
  const { opts } = lerOpcoes(argv, ["--cwd", "--mcp", "--brain-root"], ["--json"]);
  const cwd = opts.cwd || process.cwd();
  const ws = resolverWorkspace({ cwd });
  let mcp = null;
  if (opts.mcp) {
    const arquivo = path.resolve(opts.mcp);
    let raiz = opts["brain-root"];
    if (!raiz) {
      try {
        raiz = path.dirname(fs.realpathSync(arquivo));
      } catch {
        raiz = path.dirname(arquivo);
      }
    }
    const r = resolverMcp({
      arquivo,
      builtins: { HOME: os.homedir(), CLAUDE_HOME: claudeHome(), BRAIN_ROOT: raiz },
    });
    mcp = { arquivo, bruto: r.bruto, efetiva: r.efetiva };
  }

  const avisos = [];
  if (mcp && ws.workspace && rotuloPack(mcp.efetiva) !== rotuloPack(ws)) {
    avisos.push(
      `aviso: pack do MCP (${rotuloPack(mcp.efetiva)}) difere do pack do workspace ${ws.workspace.nome} (${rotuloPack(ws)})`
    );
  }

  if (opts.json) {
    saida(JSON.stringify({ cwd, workspace: ws, mcp: mcp && { arquivo: mcp.arquivo, efetiva: mcp.efetiva }, avisos }, null, 2));
    return 0;
  }
  const wsInfo = ws.workspace;
  saida(
    descreverEfetiva(`Workspace do cwd (${cwd})`, ws, [
      `workspace: ${wsInfo ? `${wsInfo.nome} (${wsInfo.prefixo})` : "nenhum (cwd fora de todos os workspaces)"}`,
      `db: ${wsInfo && wsInfo.db ? wsInfo.db : "(nenhum)"}`,
      "escrita: não se aplica ao workspace (só o brain.config.json da máquina)",
    ])
  );
  if (mcp) {
    const e = mcp.efetiva;
    const dec = (mcp.bruto.roots || []).find((r) => r.source === "decisao");
    saida(
      descreverEfetiva(`MCP (${mcp.arquivo})`, e, [
        `decisoes: ${dec ? dec.path : "(nenhuma raiz decisao)"}`,
        `dados: ${e.dados || "(padrão: <pacote>/data)"}`,
        `escrita: ${e.escrita === null ? "ausente (config legada)" : JSON.stringify(e.escrita)}`,
        `alvos de escrita externa: ${
          e.escrita && Array.isArray(e.escrita.comentarioNoCard) ? e.escrita.comentarioNoCard.join(", ") || "(nenhum)" : "(nenhum declarado)"
        }`,
      ])
    );
  }
  for (const a of avisos) saida(a);
  return 0;
}

function comandoPolitica(argv, saida) {
  const { opts } = lerOpcoes(argv, ["--cwd"], []);
  const e = resolverWorkspace({ cwd: opts.cwd || process.cwd() });
  if (!e.politica) {
    process.stderr.write("sem preset não há política\n");
    return 1;
  }
  saida(renderizarPolitica(e));
  return 0;
}

function comandoValidarPack(argv) {
  const { opts, pos } = lerOpcoes(argv, ["--preset"], [], 1);
  const arquivo = caminhoDoPack(pos[0]);
  let obj;
  try {
    obj = JSON.parse(fs.readFileSync(arquivo, "utf8"));
  } catch (e) {
    process.stderr.write(`pack ilegível (${arquivo}): ${e.message}\n`);
    return 1;
  }
  const erros = validarPack(obj);
  if (!erros.length) {
    const preset = obterPreset(opts.preset);
    erros.push(...errosDeMescla(preset, obj));
  }
  const unicosErros = unicos(erros);
  if (unicosErros.length) {
    process.stderr.write(unicosErros.join("\n") + "\n");
    return 1;
  }
  return 0;
}

function main(argv) {
  const [comando, ...resto] = argv;
  const segredos = segredosDoAmbiente();
  const saida = (txt) => {
    let t = txt;
    for (const s of segredos) t = t.split(s).join("***");
    process.stdout.write(t + "\n");
  };
  try {
    if (comando === "mostrar") return comandoMostrar(resto, saida);
    if (comando === "politica") return comandoPolitica(resto, saida);
    if (comando === "validar-pack") return comandoValidarPack(resto);
    throw new ErroDeUso(comando ? `comando desconhecido: ${comando}` : "faltou o comando");
  } catch (e) {
    if (e instanceof ErroDeUso) {
      process.stderr.write(`${e.message}\n${USO}\n`);
      return 2;
    }
    if (e instanceof ErroConfig) {
      let m = e.message;
      for (const s of segredos) m = m.split(s).join("***");
      process.stderr.write(`erro: ${m}\n`);
      return 1;
    }
    throw e;
  }
}

module.exports = {
  SCHEMA_VERSION,
  PADRAO,
  PRESETS,
  ErroConfig,
  normalizar,
  barras,
  expandir,
  validarPack,
  mesclarPolitica,
  lerPack,
  resolverMcp,
  lerWorkspaces,
  workspaceDoCwd,
  resolverWorkspace,
  renderizarPolitica,
};

if (require.main === module) process.exitCode = main(process.argv.slice(2));
