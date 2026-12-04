#!/usr/bin/env node
// Portão da spec sensível do passo `especificar` da esteira (antes /gm-spec; card #43).
//
// Por quê: quem escreve a spec não deve julgar sozinho se o próprio portão se aplica. Aqui a regra é
// invertida e fail-closed — uma categoria só fica limpa quando o autor disse "nao" E o Jev respondeu
// "nao" com confiança suficiente; qualquer outra coisa (inclusive o Jev fora do ar) deixa a spec
// sensível. O Jev só acrescenta exigência, nunca dispensa o que o autor marcou (cofre #1375, #1404,
// #1405).
//
// Este arquivo traz as constantes, a normalização da resposta do Jev, a classificação (uma pergunta
// ao cliente por categoria), a regra de decisão, a união com rodadas anteriores, o texto da linha de
// registro, o registro `sensibilidade.json` e o CLI. As categorias não são constantes: vêm da política
// do workspace da spec (`politicaDaSpec`, que carrega o resolvedor `hooks/config-efetiva.cjs`). Não faz
// rede nem processo por conta própria; o único contato com o cliente do Jev é `carregarJev`.
//
// Uso:
//   node sensivel.mjs --spec <caminho do spec.md> --autor <categoria>=<sim|nao>,...  (as categorias efetivas)
//   node sensivel.mjs --consultar --spec <caminho do spec.md>
//   node sensivel.mjs --categorias --spec <caminho do spec.md>
// O segundo só lê: responde se a spec, como está agora, já foi classificada e saiu limpa (card #81, F3
// do #78 — é a condição `sensivel` do merge na dev do passo `entregar`). Não chama o Jev, não escreve nada e não
// lê a política: só o registro. Diz também `soFailClosed` (#177): sensível só por motivos de `FAIL_CLOSED`,
// com o `jev` (motivo do Jev da última rodada) nesse caso. O terceiro imprime as categorias efetivas do workspace da spec.
// Saída: uma linha JSON no stdout, código 0 com qualquer veredito; código 2 é erro de uso ou de
// ambiente (a mensagem em pt-BR vai ao stderr); qualquer outro código é falha do script.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { acharConfigEfetiva } from "./caminhos.mjs";

export const LIMIAR = 0.9; // confiança mínima de um "não" do Jev; cofre #1393
export const ORCAMENTO_MS = 20000; // teto de carregar o cliente + as perguntas (uma por categoria)
// Ordem fixa: é a ordem em que os motivos aparecem na saída e na linha.
export const MOTIVOS = ["autor", "jev-sim", "confianca-baixa", "jev-indisponivel"];
export const ROTULOS = {
  "autor": "autor",
  "jev-sim": "Jev sim",
  "confianca-baixa": "confiança baixa",
  "jev-indisponivel": "Jev indisponível",
};
export const OPT_IN = "gm-spec-jev.json"; // em <CLAUDE_HOME>; conteúdo {"enviarSpecAoJev": true}
export const REGISTRO = "sensibilidade.json"; // ao lado do spec.md
// O rótulo de "todas as categorias" na linha do registro; acima de dez, `todas as <n>`.
export const EXTENSO = { 2: "duas", 3: "três", 4: "quatro", 5: "cinco", 6: "seis", 7: "sete", 8: "oito", 9: "nove", 10: "dez" };
// O `cliente` de cada rodada no registro: o literal com o placeholder, nunca o caminho absoluto. O
// registro mora ao lado do spec.md, que neste repo público fica em planning/, e o caminho levaria o
// usuário e o home da máquina junto (achado 6 do G4 da PR #53). A linha JSON do stdout mantém o
// caminho absoluto, para o G4 conferir qual módulo foi carregado (cofre #1404).
export const CLIENTE_NO_REGISTRO = "<CLAUDE_HOME>/hooks/jev.js";

/** @typedef {{estado:"ok", resposta:"sim"|"nao", confianca:number} | {estado:"indisponivel", motivo:string}} RespostaJev */
/** @typedef {{perguntar:(pergunta:string, trecho:string)=>Promise<unknown>, cabe?:(trecho:string)=>boolean, origem:string}} Jev */

// Autorização própria para mandar texto de spec ao Jev nesta máquina (cofre #1404). Estrito: só o
// literal `true` liga; arquivo ausente, JSON quebrado ou qualquer outro valor deixa desligado — o que
// só torna o portão mais estrito.
export function optInLigado(claudeHome) {
  try {
    const conteudo = JSON.parse(readFileSync(join(claudeHome, OPT_IN), "utf8"));
    return conteudo?.enviarSpecAoJev === true;
  } catch {
    return false;
  }
}

// Pasta de configuração do Claude Code, como em hooks/brain-config.js.
export function claudeHomePadrao() {
  return process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude");
}

// A fronteira com o cliente do Jev do #42: a única função que o conhece. Devolve o cliente adaptado à
// forma `Jev`, `null` quando o arquivo não existe, e rejeita quando ele existe mas não carrega ou não
// tem a forma do contrato — `classificar` traduz a rejeição em "falhou ao carregar o cliente (<name>)".
// Separar os dois casos é o que impede a mensagem de dizer que o cliente não existe quando ele está lá
// (achado 7 do G4 da PR #53); os dois continuam fail-closed.
//
// O contrato (planning/42-filtro-jev/spec.md, § "Contrato do cliente do Jev (estável)"), ponto a ponto:
//  - R1: o cliente é `<CLAUDE_HOME>/hooks/jev.js`, um módulo CommonJS sem dependência, carregado com
//    `createRequire(import.meta.url)(caminho)`, como o contrato fixa para skills com script. O caminho
//    vem da instalação, nunca da posição deste script no repo.
//  - R2: usa `decidir` com uma pergunta `noul`, cuja `probabilidade` é P(sim). O limiar de decisão é
//    de quem chama: `sim` quando p >= 0,5 e `confianca = max(p, 1 - p)`.
//  - R3: flag (`BRAIN_JEV` com o uso `spec`) e chave (`TYPESAFE_API_KEY`) são do cliente, que responde
//    `indisponivel`; aqui não se lê nenhuma das duas.
//  - R4: `decidir` não trunca o estado, mas o recusa (`entrada_invalida`) acima de `MAX_ESTADO`
//    caracteres do `JSON.stringify`. `julgar` cortaria o texto em `MAX_TEXTO` (4000) sem recusar, e uma
//    spec é maior que isso: por isso não é ele. `cabe` mede o mesmo que o cliente mede.
//  - Orçamento: o cliente aceita `timeoutMs` por chamada e o recebe como `ORCAMENTO_MS`.
export async function carregarJev({ claudeHome = claudeHomePadrao() } = {}) {
  const caminho = join(claudeHome, "hooks", "jev.js");
  if (!existsSync(caminho)) return null;
  // Um `require` que lança (sintaxe, módulo lido como ESM, erro no topo) rejeita com o erro original;
  // só o `name` dele chega à saída.
  const cliente = createRequire(import.meta.url)(caminho);
  if (typeof cliente?.decidir !== "function" || !Number.isInteger(cliente.MAX_ESTADO)) {
    throw new ClienteForaDoContrato();
  }
  const maximoDoEstado = cliente.MAX_ESTADO;
  return {
    origem: caminho,
    cabe: (texto) => JSON.stringify(texto).length <= maximoDoEstado,
    perguntar: async (pergunta, texto) => {
      const respostas = await cliente.decidir(
        texto,
        { sensivel: { tipo: "noul", instrucao: pergunta } },
        { uso: "spec", timeoutMs: ORCAMENTO_MS },
      );
      const resposta = respostas?.sensivel;
      if (resposta?.estado === "indisponivel") {
        // `detalhe` é um status HTTP ou uma frase curta; o contrato garante que nunca traz chave nem corpo.
        const detalhe = typeof resposta.detalhe === "string" ? ` (${resposta.detalhe})` : "";
        return { estado: "indisponivel", motivo: `${resposta.motivo}${detalhe}` };
      }
      const p = resposta?.probabilidade;
      if (resposta?.estado === "ok" && resposta.tipo === "noul" && Number.isFinite(p) && p >= 0 && p <= 1) {
        return { estado: "ok", resposta: p >= 0.5 ? "sim" : "nao", confianca: Math.max(p, 1 - p) };
      }
      return { estado: "indisponivel", motivo: "resposta inválida" };
    },
  };
}

// O arquivo existe e carrega, mas não exporta `decidir` e `MAX_ESTADO` como o contrato manda.
class ClienteForaDoContrato extends Error {
  name = "ClienteForaDoContrato";
}

// A política do workspace da spec: o resolvedor da F1 (três níveis acima desta pasta, o primeiro que existir:
// `<raiz>/lib/config-efetiva.cjs` no plugin, `plugins/gm/skills/_esteira/lib` → `plugins/gm/lib`, ou
// `<raiz>/hooks/config-efetiva.cjs` na instalação, `~/.claude/skills/_esteira/lib` → `~/.claude/hooks`) aplicado ao diretório da spec. Devolve as categorias
// efetivas e a versão da política (`<id>@<version>` ou null) que cada rodada grava no registro. Módulo
// ausente ou ilegível, ou `ErroConfig` → ErroDeUso (código 2); pelo passo 3 da skill, a spec conta como
// sensível. Aceita `caminhoModulo` só para o teste.
export function politicaDaSpec(
  caminhoSpec,
  caminhoModulo = acharConfigEfetiva(import.meta.url, 3),
) {
  const ilegivel = (mensagem) => new ErroDeUso(`política do workspace ilegível: ${mensagem}`);
  let modulo;
  try {
    modulo = createRequire(import.meta.url)(caminhoModulo);
  } catch (erro) {
    throw ilegivel(`não consegui carregar o resolvedor (${nomeDoErro(erro)})`);
  }
  let efetiva;
  try {
    efetiva = modulo.resolverWorkspace({ cwd: dirname(resolve(caminhoSpec)) });
  } catch (erro) {
    throw ilegivel(typeof erro?.message === "string" && erro.message !== "" ? erro.message : nomeDoErro(erro));
  }
  const lista = efetiva?.politica?.categoriasSensiveis;
  if (!Array.isArray(lista) || lista.length === 0) throw ilegivel("a política não traz categorias sensíveis");
  const versao = (x) => (x && typeof x.id === "string" ? `${x.id}@${x.version}` : null);
  return {
    id: { preset: versao(efetiva.preset), pack: versao(efetiva.pack) },
    categorias: lista.map(({ id, rotulo, pergunta }) => ({ id, rotulo, pergunta })),
  };
}

// As funções puras aceitam a lista de categorias como objetos da política ou só como ids.
const idsDe = (categorias) => categorias.map((c) => (typeof c === "string" ? c : c.id));

// Aceita só a forma do contrato; qualquer outra coisa vira "indisponível", nunca um "nao" por acidente.
/** @returns {RespostaJev} */
export function normalizar(bruta) {
  if (bruta !== null && typeof bruta === "object") {
    if (bruta.estado === "ok" && (bruta.resposta === "sim" || bruta.resposta === "nao")) {
      const { confianca } = bruta;
      if (typeof confianca === "number" && Number.isFinite(confianca) && confianca >= 0 && confianca <= 1) {
        return { estado: "ok", resposta: bruta.resposta, confianca };
      }
    } else if (bruta.estado === "indisponivel" && typeof bruta.motivo === "string") {
      return { estado: "indisponivel", motivo: bruta.motivo };
    }
  }
  return { estado: "indisponivel", motivo: "resposta inválida" };
}

// O `process.stdout.write` original, guardado no carregamento do módulo: enquanto `classificar` roda,
// o stdout aponta para o stderr, e é por este que o CLI escreve a única linha de saída (task 3).
export const escreverNoStdoutOriginal = process.stdout.write.bind(process.stdout);

const MOTIVO_SEM_OPT_IN = "envio de spec ao Jev não autorizado nesta máquina";

const nomeDoErro = (erro) => (typeof erro?.name === "string" && erro.name !== "" ? erro.name : "desconhecido");

// Enquanto o cliente roda, nada dele pode chegar ao stdout: a saída do script é uma linha JSON e um
// `console.log` do cliente a corromperia. `console.*` e `process.stdout.write` passam a escrever no
// stderr; o stderr é resolvido a cada chamada, não aqui. Devolve a função que desfaz.
function desviarStdoutParaStderr() {
  const gravados = {
    write: process.stdout.write,
    log: console.log,
    info: console.info,
    debug: console.debug,
  };
  const paraStderr = (...argumentos) => process.stderr.write(argumentos.join(" ") + "\n");
  process.stdout.write = (pedaco, ...resto) => process.stderr.write(pedaco, ...resto);
  console.log = console.info = console.debug = paraStderr;
  return () => {
    process.stdout.write = gravados.write;
    console.log = gravados.log;
    console.info = gravados.info;
    console.debug = gravados.debug;
  };
}

// Faz ao Jev uma pergunta por categoria (a `pergunta` da política) e devolve uma resposta por categoria;
// nunca lança. Um único temporizador de `orcamentoMs` cobre carregar o cliente e as perguntas (o hook que o #42
// serve tem teto próprio e o passo `especificar` não espera indefinidamente). O `texto` vai inteiro e sem
// alteração a cada pergunta: truncar calado esconderia justamente o trecho que torna a spec sensível.
/** @returns {Promise<{jev: Record<string, RespostaJev>, cliente: string|null}>} */
export async function classificar({ texto, carregar = carregarJev, optIn, orcamentoMs = ORCAMENTO_MS, categorias }) {
  const nasTodas = (motivo) =>
    Object.fromEntries(categorias.map((c) => [c.id, { estado: "indisponivel", motivo }]));

  // Sem autorização para mandar spec, o cliente nem é carregado. Só o literal `true` liga: quem chama
  // sem `optIn` (undefined) também fica de fora (CA10; achado 8 do G4 da PR #53).
  if (optIn !== true) return { jev: nasTodas(MOTIVO_SEM_OPT_IN), cliente: null };

  const ESGOTOU = Symbol("esgotou");
  let temporizador;
  const esgotou = new Promise((resolver) => {
    temporizador = setTimeout(() => resolver(ESGOTOU), orcamentoMs);
  });
  const desfazerDesvio = desviarStdoutParaStderr();
  try {
    let jev;
    try {
      jev = await Promise.race([Promise.resolve().then(() => carregar()), esgotou]);
    } catch (erro) {
      return { jev: nasTodas(`falhou ao carregar o cliente (${nomeDoErro(erro)})`), cliente: null };
    }
    if (jev === ESGOTOU) return { jev: nasTodas("tempo esgotado ao carregar o cliente"), cliente: null };
    if (jev === null || jev === undefined) return { jev: nasTodas("cliente do Jev não encontrado"), cliente: null };
    const cliente = typeof jev.origem === "string" ? jev.origem : null;

    try {
      if (typeof jev.cabe === "function" && jev.cabe(texto) === false) {
        return { jev: nasTodas("spec maior que o limite do cliente"), cliente };
      }
    } catch (erro) {
      return { jev: nasTodas(`erro do cliente (${nomeDoErro(erro)})`), cliente };
    }

    const respostas = await Promise.all(
      categorias.map(async ({ id, pergunta }) => {
        try {
          // `.then` faz um throw síncrono de `perguntar` virar rejeição.
          const bruta = await Promise.race([
            Promise.resolve().then(() => jev.perguntar(pergunta, texto)),
            esgotou,
          ]);
          if (bruta === ESGOTOU) return [id, { estado: "indisponivel", motivo: "tempo esgotado" }];
          return [id, normalizar(bruta)];
        } catch (erro) {
          // Só o `name`: a `message` pode trazer chave de API ou trecho do corpus para um card público.
          return [id, { estado: "indisponivel", motivo: `erro do cliente (${nomeDoErro(erro)})` }];
        }
      }),
    );
    return { jev: Object.fromEntries(respostas), cliente };
  } finally {
    clearTimeout(temporizador);
    desfazerDesvio();
  }
}

// Ordena e deduplica motivos pela ordem fixa de MOTIVOS.
const emOrdem = (conjunto) => MOTIVOS.filter((m) => conjunto.has(m));

// A regra de CA1, fechada por inversão: a categoria é limpa só quando tudo confirma "nao"; o que não
// foi positivamente confirmado gera motivo. Por isso `!(confianca >= limiar)` e não `confianca < limiar`:
// NaN tem de cair em "confiança baixa" (e, antes disso, `normalizar` já o recusa).
export function decidir({ autor, jev, limiar = LIMIAR, categorias: lista }) {
  const categorias = {};
  const todos = new Set();
  for (const categoria of idsDe(lista)) {
    const resposta = normalizar(jev?.[categoria]);
    const motivos = new Set();
    if (autor?.[categoria] !== "nao") motivos.add("autor");
    if (resposta.estado === "ok" && resposta.resposta === "sim") motivos.add("jev-sim");
    if (resposta.estado === "ok" && resposta.resposta === "nao" && !(resposta.confianca >= limiar)) {
      motivos.add("confianca-baixa");
    }
    if (resposta.estado !== "ok") motivos.add("jev-indisponivel");
    const ordenados = emOrdem(motivos);
    ordenados.forEach((m) => todos.add(m));
    categorias[categoria] = { autor: autor?.[categoria] ?? null, jev: resposta, motivos: ordenados };
  }
  const motivos = emOrdem(todos);
  return { categorias, motivos, sensivel: motivos.length > 0 };
}

// Lê os motivos de uma categoria tanto de `{cat: [..]}` quanto de `{cat: {motivos: [..]}}`.
function motivosDe(entrada, categoria) {
  const valor = entrada?.[categoria];
  const lista = Array.isArray(valor) ? valor : valor?.motivos;
  return Array.isArray(lista) ? lista : [];
}

// O veredito só cresce (CA9): motivos = união da rodada anterior com a atual. `novos` lista só os pares
// `autor` e `jev-sim` que aparecem agora e não estavam antes — é o que obriga o revisor a rodar de novo;
// `jev-indisponivel` e `confianca-baixa` oscilam com a rede e não valem isso.
export function unir(anterior, atual, categorias) {
  const uniao = {};
  const novos = [];
  for (const categoria of idsDe(categorias)) {
    const antes = new Set(motivosDe(anterior, categoria));
    const agora = new Set(motivosDe(atual, categoria));
    uniao[categoria] = emOrdem(new Set([...antes, ...agora]));
    for (const motivo of ["autor", "jev-sim"]) {
      if (agora.has(motivo) && !antes.has(motivo)) novos.push(`${motivo}:${categoria}`);
    }
  }
  return { uniao, novos };
}

// A linha que a sessão copia verbatim: assim ela não compõe o texto do motivo (CA2).
export function montarLinha(motivosPorCategoria, categorias) {
  const todas = idsDe(categorias);
  const todasRotulo = todas.length > 10 ? `todas as ${todas.length}` : todas.length === 1 ? todas[0] : `as ${EXTENSO[todas.length]}`;
  const partes = [];
  for (const motivo of MOTIVOS) {
    const afetadas = todas.filter((c) => motivosDe(motivosPorCategoria, c).includes(motivo));
    if (afetadas.length === 0) continue;
    const onde = afetadas.length === todas.length ? todasRotulo : afetadas.join(", ");
    partes.push(`${ROTULOS[motivo]} (${onde})`);
  }
  return partes.length === 0 ? "Spec sensível: não" : `Spec sensível: sim — ${partes.join("; ")}`;
}

// ---------------------------------------------------------------------------------------------
// Registro `sensibilidade.json` e CLI
// ---------------------------------------------------------------------------------------------

// Erro que o CLI traduz em código 2: a causa é do chamador ou do ambiente, não do veredito.
class ErroDeUso extends Error {}

const MENSAGEM_REGISTRO_ILEGIVEL =
  "sensibilidade.json ilegível — não apague nem edite à mão; mostre ao humano";

// As categorias que um registro já nomeia: as chaves de `uniao`, as `politica.categorias` de qualquer
// rodada e as chaves de `categorias` de cada rodada sem `politica` (o formato de antes da F2). Na ordem
// das chaves de `uniao`, e as que só uma rodada nomeia depois. Nunca lança; `lerRegistro` valida.
function categoriasDoRegistro(registro) {
  const nomes = new Set(Object.keys(registro?.uniao ?? {}));
  for (const rodada of Array.isArray(registro?.rodadas) ? registro.rodadas : []) {
    for (const c of nomesDaRodada(rodada)) nomes.add(c);
  }
  return [...nomes];
}

function nomesDaRodada(rodada) {
  const lista = rodada?.politica?.categorias;
  if (Array.isArray(lista)) return lista.filter((c) => typeof c === "string");
  if (rodada?.politica === undefined && rodada?.categorias !== null && typeof rodada?.categorias === "object") {
    return Object.keys(rodada.categorias);
  }
  return [];
}

// Lê o registro ao lado do spec.md. Ausente → sem rodadas anteriores. Presente mas fora da forma →
// erro: apagar ou ignorar um registro quebrado devolveria à spec a chance de "voltar a não sensível".
export function lerRegistro(caminho) {
  let conteudo;
  try {
    conteudo = readFileSync(caminho, "utf8");
  } catch (erro) {
    if (erro?.code === "ENOENT") return { rodadas: [], uniao: {} };
    throw new ErroDeUso(MENSAGEM_REGISTRO_ILEGIVEL);
  }
  let registro;
  try {
    registro = JSON.parse(conteudo);
  } catch {
    throw new ErroDeUso(MENSAGEM_REGISTRO_ILEGIVEL);
  }
  const uniao = registro?.uniao;
  if (!Array.isArray(registro?.rodadas) || uniao === null || typeof uniao !== "object" || Array.isArray(uniao)) {
    throw new ErroDeUso(MENSAGEM_REGISTRO_ILEGIVEL);
  }
  // Cada valor da união tem de ser um array só de motivos conhecidos: uma entrada que `motivosDe`
  // descartaria em silêncio (uma string, um motivo desconhecido) apagaria o que ela guardava e
  // deixaria a spec voltar a "não sensível" (achado 5 do G4 da PR #53).
  for (const lista of Object.values(uniao)) {
    if (!Array.isArray(lista) || !lista.every((m) => MOTIVOS.includes(m))) {
      throw new ErroDeUso(MENSAGEM_REGISTRO_ILEGIVEL);
    }
  }
  // Toda categoria que uma rodada nomeia (pelas duas formas) tem de estar na união: não há mais lista
  // fixa, mas uma rodada que cita o que a união esqueceu é registro adulterado.
  for (const rodada of registro.rodadas) {
    const formaNova = rodada?.politica;
    if (formaNova !== undefined && (formaNova === null || !Array.isArray(formaNova.categorias) || !formaNova.categorias.every((c) => typeof c === "string"))) {
      throw new ErroDeUso(MENSAGEM_REGISTRO_ILEGIVEL);
    }
    if (!nomesDaRodada(rodada).every((c) => Object.hasOwn(uniao, c))) throw new ErroDeUso(MENSAGEM_REGISTRO_ILEGIVEL);
  }
  // Toda rodada que este script grava põe ao menos uma categoria na união (a política exige lista não
  // vazia). União sem chave com rodada presente é registro truncado ou adulterado: sem isto, `{}` faria
  // o `--consultar` dizer "não sensível" (achado do G4 da F2).
  if (registro.rodadas.length > 0 && Object.keys(uniao).length === 0) {
    throw new ErroDeUso(MENSAGEM_REGISTRO_ILEGIVEL);
  }
  return registro;
}

// Grava por arquivo temporário + rename: uma queda no meio não deixa um registro pela metade, que
// viraria "ilegível" e travaria a spec.
function gravarRegistro(caminho, registro) {
  const temporario = `${caminho}.${process.pid}.tmp`;
  try {
    writeFileSync(temporario, JSON.stringify(registro, null, 2) + "\n", "utf8");
    renameSync(temporario, caminho);
  } catch (erro) {
    throw new ErroDeUso(`não consegui gravar ${REGISTRO}: ${erro.message}`);
  }
}

// `--spec <caminho> --autor cat=sim|nao,...`: exatamente um de cada, com exatamente as categorias efetivas.
export function lerArgumentos(argv, categorias) {
  const ids = idsDe(categorias);
  let spec;
  let autorBruto;
  for (let i = 0; i < argv.length; i++) {
    const nome = argv[i];
    if (nome !== "--spec" && nome !== "--autor") {
      throw new ErroDeUso(`argumento inesperado: ${nome}. Uso: --spec <spec.md> --autor ${ids.map((c) => `${c}=<sim|nao>`).join(",")}`);
    }
    const valor = argv[++i];
    if (valor === undefined || valor.startsWith("--")) throw new ErroDeUso(`${nome} precisa de um valor`);
    if (nome === "--spec") {
      if (spec !== undefined) throw new ErroDeUso("--spec repetido");
      spec = valor;
    } else {
      if (autorBruto !== undefined) throw new ErroDeUso("--autor repetido");
      autorBruto = valor;
    }
  }
  if (spec === undefined) throw new ErroDeUso("falta --spec <caminho do spec.md>");
  if (autorBruto === undefined) throw new ErroDeUso(`falta --autor com as categorias: ${ids.join(", ")}`);

  const autor = {};
  for (const par of autorBruto.split(",")) {
    const [categoria, valor, ...sobra] = par.split("=");
    if (!ids.includes(categoria)) throw new ErroDeUso(`categoria desconhecida em --autor: "${categoria}"`);
    if (categoria in autor) throw new ErroDeUso(`categoria repetida em --autor: ${categoria}`);
    if (sobra.length > 0 || (valor !== "sim" && valor !== "nao")) {
      throw new ErroDeUso(`valor de ${categoria} em --autor deve ser sim ou nao`);
    }
    autor[categoria] = valor;
  }
  const faltando = ids.filter((c) => !(c in autor));
  if (faltando.length > 0) throw new ErroDeUso(`--autor sem: ${faltando.join(", ")}`);
  return { spec, autor };
}

// O valor que segue `--spec` em `argv`, só para achar a spec antes de saber as categorias (a política
// depende do diretório dela). A validação de verdade é de `lerArgumentos`.
function especDe(argv) {
  const i = argv.indexOf("--spec");
  if (i === -1) throw new ErroDeUso("falta --spec <caminho do spec.md>");
  const valor = argv[i + 1];
  if (valor === undefined || valor.startsWith("--")) throw new ErroDeUso("--spec precisa de um valor");
  return valor;
}

// O caminho feliz, na ordem da spec: lê e resume o spec.md, lê e valida o registro, classifica, decide,
// une, grava o registro e só então devolve a saída (que o chamador imprime). O registro vem antes do
// classificar: um registro que barraria a rodada tem de barrá-la antes de a spec sair da máquina
// (achado 9 do G4 da PR #53).
async function executar(argv) {
  const caminhoSpec = resolve(especDe(argv));
  if (basename(caminhoSpec) !== "spec.md") throw new ErroDeUso("--spec deve apontar para um arquivo chamado spec.md");
  const politica = politicaDaSpec(caminhoSpec);
  const { autor } = lerArgumentos(argv, politica.categorias);
  let bytesDoSpec;
  try {
    bytesDoSpec = readFileSync(caminhoSpec);
  } catch (erro) {
    throw new ErroDeUso(`não consegui ler ${caminhoSpec}: ${erro.message}`);
  }
  const texto = bytesDoSpec.toString("utf8");
  if (texto.trim() === "") throw new ErroDeUso(`${caminhoSpec} está vazio`);
  const sha256 = createHash("sha256").update(bytesDoSpec).digest("hex");

  const caminhoRegistro = join(dirname(caminhoSpec), REGISTRO);
  const registro = lerRegistro(caminhoRegistro);

  const optIn = optInLigado(claudeHomePadrao());
  const { jev, cliente } = await classificar({ texto, optIn, categorias: politica.categorias });
  const rodada = decidir({ autor, jev, categorias: politica.categorias });

  // Categorias de saída: as do registro, na ordem das chaves de `uniao`, e as efetivas que ainda não
  // estão lá, na ordem efetiva. Categoria que uma rodada antiga nomeou nunca sai.
  const efetivas = idsDe(politica.categorias);
  const doRegistro = categoriasDoRegistro(registro);
  const deSaida = [...doRegistro, ...efetivas.filter((c) => !doRegistro.includes(c))];
  const { uniao, novos } = unir(registro.uniao, rodada.categorias, deSaida);
  registro.rodadas.push({
    data: new Date().toISOString(),
    sha256,
    autor,
    cliente: cliente === null ? null : CLIENTE_NO_REGISTRO,
    politica: { preset: politica.id.preset, pack: politica.id.pack, categorias: efetivas },
    // O que fica no registro é só o veredito da rodada e os motivos fixos do Jev, nunca texto da spec.
    categorias: Object.fromEntries(
      efetivas.map((c) => [c, { motivos: rodada.categorias[c].motivos, jev: rodada.categorias[c].jev }]),
    ),
  });
  registro.uniao = uniao;
  gravarRegistro(caminhoRegistro, registro);

  // `sensivel`, `motivos` e `categorias[c].motivos` são os da união; o da rodada ficou no registro.
  const motivos = MOTIVOS.filter((m) => deSaida.some((c) => uniao[c].includes(m)));
  return {
    sensivel: motivos.length > 0,
    motivos,
    novos,
    linha: montarLinha(uniao, deSaida),
    spec: caminhoSpec,
    bytes: bytesDoSpec.length,
    sha256,
    cliente,
    optIn,
    limiar: LIMIAR,
    categorias: Object.fromEntries(
      deSaida.map((c) => [c, { autor: autor[c] ?? null, jev: rodada.categorias[c]?.jev ?? null, motivos: uniao[c] }]),
    ),
  };
}

// Os motivos que vêm só da regra fail-closed (o Jev fora do ar, sem opt-in ou sem certeza), e não de um
// "sim" de alguém: `autor` e `jev-sim` nunca entram (#177, decisão 2 da spec).
export const FAIL_CLOSED = ["jev-indisponivel", "confianca-baixa"];

// Os rótulos que a nota do merge (pública) pode levar: os motivos do contrato do cliente (`jev.js`) e os que
// este módulo escreve. O que vier depois de " (" (detalhe) cai; o resto que não está aqui vira "outro".
// (Numa string só: o teste estático do CA6 recusa o nome de módulo de rede entre aspas.)
const ROTULOS_DO_JEV = new Set(
  "desligado|sem_chave|timeout|http|rede|resposta_invalida|entrada_invalida|tempo esgotado|resposta inválida|erro do cliente|confiança baixa".split("|"),
);
const rotuloDoJev = (motivo) => {
  const base = motivo.split(" (")[0].trim();
  return ROTULOS_DO_JEV.has(base) ? base : "outro";
};

// O motivo do Jev na rodada (o que a nota do merge mostra, para quem ler saber que o classificador não
// rodou): os rótulos de indisponibilidade distintos, e "confiança baixa" quando ele respondeu "não" sem
// certeza. Só rótulo da lista fechada: o registro é escrito pela sessão e a nota vai a um repo que pode ser
// público (#177). Rodada sem o campo (registro antigo) → "desconhecido". Nunca lança.
export function motivoDoJev(rodada) {
  const motivos = new Set();
  const categorias = rodada?.categorias !== null && typeof rodada?.categorias === "object" ? Object.values(rodada.categorias) : [];
  for (const c of categorias) {
    const jev = c?.jev;
    if (jev?.estado === "indisponivel" && typeof jev.motivo === "string" && jev.motivo !== "") motivos.add(rotuloDoJev(jev.motivo));
    else if (jev?.estado === "ok" && jev.resposta === "nao" && !(jev.confianca >= LIMIAR)) motivos.add("confiança baixa");
  }
  return motivos.size > 0 ? [...motivos].join(", ") : "desconhecido";
}

// `--consultar --spec <caminho>`: só esses dois, em qualquer ordem, sem repetição.
function lerArgumentosConsulta(argv) {
  let spec;
  let consultar = false;
  for (let i = 0; i < argv.length; i++) {
    const nome = argv[i];
    if (nome === "--consultar") {
      if (consultar) throw new ErroDeUso("--consultar repetido");
      consultar = true;
    } else if (nome === "--spec") {
      const valor = argv[++i];
      if (valor === undefined || valor.startsWith("--")) throw new ErroDeUso("--spec precisa de um valor");
      if (spec !== undefined) throw new ErroDeUso("--spec repetido");
      spec = valor;
    } else {
      throw new ErroDeUso(`argumento inesperado: ${nome}. Uso: --consultar --spec <spec.md>`);
    }
  }
  if (spec === undefined) throw new ErroDeUso("falta --spec <caminho do spec.md>");
  return { spec };
}

// Só lê o registro ao lado da spec e compara. `sensivel: false` exige as três coisas juntas: registro
// legível, última rodada com o sha256 do spec.md de agora, e a união vazia em todas as categorias do
// registro (não lê a política, nem carrega o resolvedor: o `merge-dev.mjs` só lê). Tudo
// o mais é `true` com o motivo; nada aqui dispensa uma spec. Único erro (código 2): argumento.
function consultar(argv) {
  const { spec } = lerArgumentosConsulta(argv);
  const caminhoSpec = resolve(spec);
  if (basename(caminhoSpec) !== "spec.md") throw new ErroDeUso("--spec deve apontar para um arquivo chamado spec.md");
  let bytesDoSpec;
  try {
    bytesDoSpec = readFileSync(caminhoSpec);
  } catch (erro) {
    throw new ErroDeUso(`não consegui ler ${caminhoSpec}: ${erro.message}`);
  }
  const sha256 = createHash("sha256").update(bytesDoSpec).digest("hex");

  // `soFailClosed` (#177) só é `true` no ramo "união não vazia" com todo motivo de toda categoria afetada em
  // FAIL_CLOSED; em todo o resto é `false`, e o `merge-dev` não dispensa nada.
  const sensivel = (motivo, linha = `Spec sensível: sim — ${motivo}`) => ({ sensivel: true, motivo, linha, soFailClosed: false });
  let registro;
  try {
    registro = lerRegistro(join(dirname(caminhoSpec), REGISTRO));
  } catch (erro) {
    if (erro instanceof ErroDeUso) return sensivel("registro ilegível");
    throw erro;
  }
  const ultima = registro.rodadas.at(-1);
  if (ultima === undefined) return sensivel("sem registro");
  if (ultima?.sha256 !== sha256) return sensivel("spec mudou depois da classificação");
  const doRegistro = categoriasDoRegistro(registro);
  const afetadas = doRegistro.filter((c) => registro.uniao[c].length > 0);
  if (afetadas.length > 0) {
    const saida = sensivel(`união não vazia: ${afetadas.join(", ")}`, montarLinha(registro.uniao, doRegistro));
    if (afetadas.every((c) => registro.uniao[c].every((m) => FAIL_CLOSED.includes(m)))) {
      saida.soFailClosed = true;
      saida.jev = motivoDoJev(ultima);
    }
    return saida;
  }
  return { sensivel: false, motivo: "classificada sem motivo", linha: montarLinha(registro.uniao, doRegistro), soFailClosed: false };
}

// `--categorias --spec <caminho>`: só esses dois, em qualquer ordem, sem repetição. Imprime as categorias
// efetivas do workspace da spec, para a skill montar o `--autor` sem lista fixa.
function categoriasEfetivas(argv) {
  let spec;
  let pedido = false;
  for (let i = 0; i < argv.length; i++) {
    const nome = argv[i];
    if (nome === "--categorias") {
      if (pedido) throw new ErroDeUso("--categorias repetido");
      pedido = true;
    } else if (nome === "--spec") {
      const valor = argv[++i];
      if (valor === undefined || valor.startsWith("--")) throw new ErroDeUso("--spec precisa de um valor");
      if (spec !== undefined) throw new ErroDeUso("--spec repetido");
      spec = valor;
    } else {
      throw new ErroDeUso(`argumento inesperado: ${nome}. Uso: --categorias --spec <spec.md>`);
    }
  }
  if (spec === undefined) throw new ErroDeUso("falta --spec <caminho do spec.md>");
  const caminhoSpec = resolve(spec);
  if (basename(caminhoSpec) !== "spec.md") throw new ErroDeUso("--spec deve apontar para um arquivo chamado spec.md");
  const politica = politicaDaSpec(caminhoSpec);
  return {
    categorias: politica.categorias.map((c) => c.id),
    rotulos: Object.fromEntries(politica.categorias.map((c) => [c.id, c.rotulo])),
    politica: politica.id,
  };
}

// Exportada para quem roda a mesma CLI de dentro de outro script.
export async function main() {
  let saida;
  try {
    const argv = process.argv.slice(2);
    saida = argv.includes("--consultar")
      ? consultar(argv)
      : argv.includes("--categorias")
        ? categoriasEfetivas(argv)
        : await executar(argv);
  } catch (erro) {
    if (!(erro instanceof ErroDeUso)) throw erro; // falha do script: exceção não tratada, código 1
    process.stderr.write(`sensivel.mjs: ${erro.message}\n`, () => process.exit(2));
    return;
  }
  // Pelo callback de escrita, para o pipe esvaziar antes de sair e para um handle aberto do cliente
  // não segurar o processo.
  escreverNoStdoutOriginal(JSON.stringify(saida) + "\n", () => process.exit(0));
}

// Só roda como script, não ao ser importado pelo teste. Compara caminhos reais para que um link
// simbólico para este arquivo também conte como ponto de entrada.
function ehPontoDeEntrada() {
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (ehPontoDeEntrada()) await main();
