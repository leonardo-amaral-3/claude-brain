#!/usr/bin/env node
// Motor do peso por card (card #96): lê as PRs mergeadas de um dono, liga cada uma ao seu card, aplica a
// régua (regua.mjs) e, com `--gravar`, escreve os números no Project. Tudo o que é rede está em github.mjs
// (só `gh api`; o `gh` usa o GH_TOKEN do ambiente) e toda fórmula está em regua.mjs.
//
// Uso:
//   node peso.mjs calcular  --regras <arq> --org <dono> --project <n> --desde <AAAA-MM-DD>
//                           [--ate <AAAA-MM-DD>] [--gravar] [--criar-campos] [--so-entregue] [--detalhe] [--paralelo <1-16>]
//   node peso.mjs relatorio --regras <arq> --org <dono> --project <n> --desde <AAAA-MM-DD>
//                           [--ate <AAAA-MM-DD>] [--saida <arq>] [--formato md|json] [--so-entregue] [--paralelo <1-16>]
//
// Saída do `calcular`: uma linha JSON `{"contagens":{…}}` em stdout (com `--detalhe`, também `"detalhe"`);
// em stderr, linhas `peso: …` só com contagens. Sem `--detalhe` nada leva login, título ou número de card/PR.
// Código 0 quando terminou; 2 para argumento, arquivo de regras, `gh` ausente ou falhando, Project ou campo
// que não serve; qualquer outro é falha do script.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import * as gh from "./github.mjs";
import {
  ErroDeUso,
  arquivosDaSpec,
  cardDaPr,
  carregarRegras,
  dividirCredito,
  ignorado,
  linhasAntigas,
  pesoDe,
  primeiraVersao,
  refDaSpec,
  semanaDe,
  uniaoDeArquivos,
} from "./regua.mjs";

const ESCALA = [1, 2, 3, 5, 8];
const MARCA_SPEC = "<!-- gm:spec -->";
const MARCA_REF = "<!-- gm:spec-ref -->";
const CAMPOS_PESO = { peso: "Peso", previsto: "Peso previsto", entregue: "Peso entregue" };

// --- argumentos ---------------------------------------------------------------------------------------

const SUBCOMANDOS = {
  calcular: {
    valor: ["--regras", "--org", "--project", "--desde", "--ate", "--paralelo"],
    bandeira: ["--gravar", "--criar-campos", "--so-entregue", "--detalhe"],
  },
  relatorio: {
    valor: ["--regras", "--org", "--project", "--desde", "--ate", "--saida", "--formato", "--paralelo"],
    bandeira: ["--so-entregue"],
  },
};
const OBRIGATORIAS = ["--regras", "--org", "--project", "--desde"];

function lerOpcoes(argv, { valor, bandeira }) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const nome = argv[i];
    if (bandeira.includes(nome)) {
      if (nome in out) throw new ErroDeUso(`peso: ${nome} repetido`);
      out[nome] = true;
    } else if (valor.includes(nome)) {
      const v = argv[++i];
      if (v === undefined || v.startsWith("--")) throw new ErroDeUso(`peso: ${nome} precisa de um valor`);
      if (nome in out) throw new ErroDeUso(`peso: ${nome} repetido`);
      out[nome] = v;
    } else {
      throw new ErroDeUso("peso: argumento inesperado para este subcomando");
    }
  }
  const faltando = OBRIGATORIAS.filter((n) => !(n in out));
  if (faltando.length > 0) throw new ErroDeUso(`peso: faltam: ${faltando.join(", ")}`);
  return out;
}

function dataValida(nome, texto) {
  const d = /^\d{4}-\d{2}-\d{2}$/.test(texto) ? new Date(`${texto}T00:00:00Z`) : null;
  if (!d || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== texto) {
    throw new ErroDeUso(`peso: ${nome} deve ser uma data AAAA-MM-DD válida`);
  }
  return texto;
}

export function lerArgumentos(argv) {
  const [sub, ...resto] = argv;
  if (!Object.hasOwn(SUBCOMANDOS, sub ?? "")) throw new ErroDeUso(`peso: subcomando desconhecido: ${sub ?? "(nenhum)"}. Uso: calcular | relatorio`);
  const o = lerOpcoes(resto, SUBCOMANDOS[sub]);
  if (!/^[1-9][0-9]*$/.test(o["--project"])) throw new ErroDeUso("peso: --project deve ser um inteiro maior que zero");
  const desde = dataValida("--desde", o["--desde"]);
  const ate = "--ate" in o ? dataValida("--ate", o["--ate"]) : new Date().toISOString().slice(0, 10);
  if (ate < desde) throw new ErroDeUso("peso: --ate anterior a --desde");
  if (o["--criar-campos"] && !o["--gravar"]) throw new ErroDeUso("peso: --criar-campos só vale com --gravar");
  if (o["--so-entregue"] && o["--gravar"]) throw new ErroDeUso("peso: --so-entregue não pode ser usado com --gravar");
  const paralelo = "--paralelo" in o ? o["--paralelo"] : "6";
  if (!/^[1-9][0-9]*$/.test(paralelo) || Number(paralelo) > 16) throw new ErroDeUso("peso: --paralelo deve ser um inteiro de 1 a 16");
  const formato = o["--formato"] ?? "md";
  if (!["md", "json"].includes(formato)) throw new ErroDeUso("peso: --formato deve ser md ou json");
  return {
    subcomando: sub,
    regras: o["--regras"],
    org: o["--org"],
    projeto: Number(o["--project"]),
    desde,
    ate,
    gravar: Boolean(o["--gravar"]),
    criarCampos: Boolean(o["--criar-campos"]),
    soEntregue: Boolean(o["--so-entregue"]),
    detalhe: Boolean(o["--detalhe"]),
    paralelo: Number(paralelo),
    saida: o["--saida"] ?? null,
    formato,
  };
}

// --- filtros de PR ------------------------------------------------------------------------------------

export function passaNosFiltros(pr, regras) {
  const { bases, ignorarHead, ignorarBots } = regras.prs;
  if (bases && !bases.includes(pr.baseRefName)) return false;
  if (ignorarHead.some((re) => re.test(pr.headRefName ?? ""))) return false;
  if (ignorarBots && (pr.autorTipo === "Bot" || pr.autor.endsWith("[bot]"))) return false;
  return true;
}

// --- Project e campos ---------------------------------------------------------------------------------

// Project, validação dos campos e itens, dado o tipo do dono.
async function lerProjeto(o, regras, tipo) {
  const projeto = await gh.projeto(o.org, tipo, o.projeto);
  const campos = new Map(projeto.campos.map((c) => [c.name, c]));
  for (const nome of Object.values(CAMPOS_PESO)) {
    const c = campos.get(nome);
    if (c && c.dataType !== "NUMBER") throw new ErroDeUso("peso: campo de peso com tipo diferente de NUMBER");
  }
  const campoBug = campos.get(regras.bug.campo);
  if (!campoBug) throw new ErroDeUso("peso: campo de tipo de bug (bug.campo) não encontrado no Project");
  if (campoBug.dataType !== "SINGLE_SELECT") throw new ErroDeUso("peso: campo de tipo de bug (bug.campo) não é SINGLE_SELECT");
  const faltam = Object.values(CAMPOS_PESO).filter((n) => !campos.has(n));
  if (o.gravar && faltam.length > 0 && !o.criarCampos) throw new ErroDeUso(`peso: faltam campos: ${faltam.join(", ")}`);
  const itens = await gh.itens(projeto.id, regras.bug.campo);
  return { projeto, campos, faltam, itens };
}

// --- previsto -----------------------------------------------------------------------------------------

const chavePr = (pr) => `${pr.owner}/${pr.repo}#${pr.number}`.toLowerCase();

// Previsto pela primeira versão do `gm:spec` do card, a partir do que já foi lido: `lido = { spec, viaPai, edicoes,
// referenciado }` (`spec` é o comentário escolhido ou `null`, `edicoes` o histórico dele ou `null`,
// `referenciado` o card de onde a spec saiu, `viaPai` se ela veio do card que o `gm:spec-ref` aponta).
// `{ valor, origem }`: `origem` "comentario" quando saiu do
// comentário, "gravado" quando vale o que já estava em Peso previsto, "nenhuma" quando é indeterminado.
function preverCard(card, item, regras, c, lido) {
  const alvo = lido.spec;
  let motivo = null;
  if (!alvo) motivo = "semSpec";
  else {
    const texto = primeiraVersao({ ...alvo, edicoes: lido.edicoes });
    if (texto === null) motivo = "semHistorico";
    else {
      const arquivos = arquivosDaSpec(texto, lido.referenciado.repo);
      if (arquivos.length === 0) motivo = "specSemArquivos";
      else {
        if (lido.viaPai) c.specDoPai++;
        return { valor: pesoDe(arquivos, regras).peso, origem: "comentario" };
      }
    }
  }
  c[motivo]++;
  const gravado = item.previsto;
  if (gravado === null) return { valor: null, origem: "nenhuma" };
  if (!ESCALA.includes(gravado)) {
    c.previstoInvalido++;
    return { valor: null, origem: "nenhuma" };
  }
  return { valor: gravado, origem: "gravado" };
}

// --- desconto de bug (R6) -----------------------------------------------------------------------------

const JANELA_BUG_MS = 30 * 86_400_000;
const STATUS_COM_LINHAS_ANTIGAS = ["modified", "removed", "renamed", "changed"];

// Autores das linhas recentes que o conserto `pr` apaga ou altera: `Map<login, nº de linhas>`. Os `blame` dos
// arquivos correm em paralelo; a soma segue a ordem dos arquivos do compare e das linhas.
// Qualquer falha do compare ou do blame lança ErroDeUso (quem chama conta `blameIndisponivel`).
async function origensRecentes(pr, card, regras, org) {
  const cmp = await gh.compare(pr.owner, pr.repo, pr.baseRefOid, pr.headRefOid);
  if (!cmp.base) throw new ErroDeUso("peso: compare sem merge_base");
  const consertoMs = Date.parse(pr.mergedAt);
  const alvos = [];
  for (const arq of cmp.arquivos) {
    if (!STATUS_COM_LINHAS_ANTIGAS.includes(arq.status) || !arq.patch) continue;
    const caminho = arq.previous_filename ?? arq.filename;
    if (ignorado(caminho, regras)) continue;
    const linhas = linhasAntigas(arq.patch);
    if (linhas.length > 0) alvos.push({ caminho, linhas });
  }
  const todasAsFaixas = await Promise.all(alvos.map((a) => gh.blame(pr.owner, pr.repo, cmp.base, a.caminho)));
  const origens = new Map();
  alvos.forEach(({ linhas }, i) => {
    for (const linha of linhas) {
      const faixa = todasAsFaixas[i].find((f) => f.inicio <= linha && linha <= f.fim);
      const origem = (faixa?.prs ?? [])
        .filter((p) => p.mergedAt && passaNosFiltros(p, regras) && cardDaPr(p, org, regras.repoDosCards).chave !== card.chave)
        .sort((a, b) => Date.parse(a.mergedAt) - Date.parse(b.mergedAt))[0];
      if (!origem) continue;
      const idade = consertoMs - Date.parse(origem.mergedAt);
      if (idade < 0 || idade >= JANELA_BUG_MS) continue;
      origens.set(origem.autor, (origens.get(origem.autor) ?? 0) + 1);
    }
  });
  return origens;
}

// Marca em cada parte do card de bug o desconto: `parte.descontos = [{ autor, valor }]` (valores
// negativos) e `parte.parteDoAutor` (o que quem conserta recebe). Só mexe no crédito por pessoa. As partes
// correm em paralelo; a PR mergeada antes de `desde` é pulada (nem compare, nem blame: ela já não entra no
// relatório).
async function descontarBug(card, regras, org, desdeMs, c) {
  await Promise.all(
    card.partes
      .filter((parte) => Date.parse(parte.pr.mergedAt) >= desdeMs)
      .map(async (parte) => {
        let origens;
        try {
          origens = await origensRecentes(parte.pr, card, regras, org);
        } catch (erro) {
          if (!(erro instanceof ErroDeUso)) throw erro;
          c.blameIndisponivel++;
          return;
        }
        if (origens.size === 0) return;
        c.prsComBugRecente++;
        const total = [...origens.values()].reduce((a, b) => a + b, 0);
        parte.descontos = [...origens].map(([autor, n]) => ({ autor, valor: (-parte.parte * n) / total }));
        parte.parteDoAutor = origens.has(parte.autor) ? 0 : parte.parte;
      }),
  );
}

// --- apuração (o que `calcular` e `relatorio` dividem) -----------------------------------------------

// Devolve `{ contagens, cards, projeto, campos, faltam }`. `cards`: `[{ chave, owner, repo, numero, avulso,
// item, ilegivel, prs, entregue, previsto, origemPrevisto, peso, partes:[{pr, autor, parte, semana}] }]`.
// Ordem: dono; Project+itens e busca em paralelo; agrupa por card; referências e comentários dos cards do
// Project em lote; edições dos `gm:spec` escolhidos em lote; card ilegível vira card fora do Project; entregue,
// previsto e crédito por card; desconto de bug em paralelo. Nenhuma escrita aqui.
export async function apurar(o, regras) {
  const c = {
    prs: 0, prsDescartadas: 0, cards: 0, cardsAvulsos: 0, noProject: 0, foraDoProject: 0, prsAnteriores: 0,
    semSpec: 0, semHistorico: 0, specSemArquivos: 0, previstoInvalido: 0, previstoDivergente: 0,
    bugs: 0, prsComBugRecente: 0, blameIndisponivel: 0, itensIlegiveis: 0, specDoPai: 0, prsEntreRepos: 0, camposCriados: 0, gravados: 0, iguais: 0, gravar: o.gravar, chamadasGh: 0,
  };
  const tipo = await gh.dono(o.org);
  const [lido, busca] = await Promise.all([
    lerProjeto(o, regras, tipo),
    gh.buscarPrs({ dono: o.org, tipo, desde: o.desde, ate: o.ate }),
  ]);
  const { projeto, campos, faltam } = lido;
  c.itensIlegiveis += lido.itens.ilegiveis;
  const itens = new Map(lido.itens.lista.map((i) => [i.card, i]));

  const prs = busca.prs.filter((p) => passaNosFiltros(p, regras));
  c.prs = prs.length;
  c.prsDescartadas = busca.prs.length - prs.length;
  console.error(`peso: ${busca.prs.length} PRs em ${busca.janelas} janelas`);

  const porCard = new Map();
  for (const p of prs) {
    const lig = cardDaPr(p, o.org, regras.repoDosCards);
    if (lig.traduzido) c.prsEntreRepos++;
    if (!porCard.has(lig.chave)) porCard.set(lig.chave, { ...lig, prs: [] });
    porCard.get(lig.chave).prs.push(p);
  }
  for (const card of porCard.values()) {
    card.item = card.avulso ? null : (itens.get(card.chave) ?? null);
    if (card.avulso) c.cardsAvulsos++;
    else {
      c.cards++;
      if (card.item) c.noProject++;
      else c.foraDoProject++;
    }
  }

  // Leituras por card, em lote: referências e comentários juntos; depois as edições do `gm:spec` escolhido.
  const alvos = [...porCard.values()].filter((card) => card.item);
  const [referencias, comentarios] = await Promise.all([
    gh.referenciasLote(alvos),
    o.soEntregue ? new Map() : gh.comentariosLote(alvos),
  ]);
  const maisAntigo = (lista, marca) =>
    lista
      .filter((x) => (x.body ?? "").startsWith(marca))
      .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))[0] ?? null;
  const comentariosDe = (chave) => comentarios.get(chave)?.comentarios ?? [];
  const legivelPorSi = (card) => !referencias.get(card.chave)?.ilegivel && !comentarios.get(card.chave)?.ilegivel;

  // Fase de épico: sem `gm:spec` próprio, o `gm:spec-ref` mais antigo aponta o card que o tem (um salto só).
  // Os pais que ainda não foram lidos vão a um segundo lote; um pai que também é item é lido uma vez só.
  const paiDe = new Map();
  if (!o.soEntregue) {
    for (const card of alvos.filter(legivelPorSi)) {
      if (maisAntigo(comentariosDe(card.chave), MARCA_SPEC)) continue;
      const ref = maisAntigo(comentariosDe(card.chave), MARCA_REF);
      const pai = ref ? refDaSpec(ref.body, card) : null;
      if (pai) paiDe.set(card.chave, pai);
    }
    const faltam = new Map();
    for (const pai of paiDe.values()) if (!comentarios.has(pai.chave)) faltam.set(pai.chave, pai);
    if (faltam.size > 0) for (const [chave, lidoDoPai] of await gh.comentariosLote([...faltam.values()])) comentarios.set(chave, lidoDoPai);
  }
  // Pai que não existe como issue (número de PR, issue apagada) é card sem `gm:spec`; qualquer outro erro no pai
  // deixa a fase ilegível.
  const paiIlegivel = (card) => {
    const lidoDoPai = comentarios.get(paiDe.get(card.chave)?.chave);
    return Boolean(lidoDoPai?.ilegivel && lidoDoPai.tipo !== "NOT_FOUND");
  };
  const legivel = (card) => legivelPorSi(card) && !paiIlegivel(card);
  // Escolhido por card: o `gm:spec` próprio vence; sem ele, o do card referenciado.
  const escolhidos = new Map();
  for (const card of alvos.filter(legivel)) {
    const proprio = maisAntigo(comentariosDe(card.chave), MARCA_SPEC);
    const pai = paiDe.get(card.chave) ?? null;
    escolhidos.set(card.chave, proprio ? { spec: proprio, viaPai: false, referenciado: card } : { spec: pai ? maisAntigo(comentariosDe(pai.chave), MARCA_SPEC) : null, viaPai: Boolean(pai), referenciado: pai ?? card });
  }
  const edicoes = await gh.edicoesLote([...escolhidos.values()].filter((x) => x.spec?.lastEditedAt).map((x) => x.spec.id));

  // Card ilegível: tratado daqui em diante como card fora do Project (sem PR anterior, previsto, desconto nem escrita).
  for (const card of alvos) {
    const spec = escolhidos.get(card.chave)?.spec;
    if (legivel(card) && !(spec && edicoes.get(spec.id)?.ilegivel)) continue;
    card.ilegivel = true;
    card.item = null;
    c.itensIlegiveis++;
  }

  const desdeMs = Date.parse(`${o.desde}T00:00:00Z`);
  const cards = [];
  const bugs = [];
  for (const card of porCard.values()) {
    if (card.item) {
      // PRs anteriores a `desde` que citam o card entram no entregue e no crédito.
      const vistas = new Set(card.prs.map(chavePr));
      for (const ref of referencias.get(card.chave).prs) {
        if (!(Date.parse(ref.mergedAt) < desdeMs) || vistas.has(chavePr(ref))) continue;
        if (!passaNosFiltros(ref, regras) || cardDaPr(ref, o.org, regras.repoDosCards).chave !== card.chave) continue;
        vistas.add(chavePr(ref));
        card.prs.push(ref);
        c.prsAnteriores++;
      }
    }

    card.entregue = pesoDe(uniaoDeArquivos(card.prs.flatMap((p) => p.arquivos)), regras).peso;
    let previsto = { valor: null, origem: "nenhuma" };
    if (card.item && !o.soEntregue) {
      const { spec, viaPai, referenciado } = escolhidos.get(card.chave);
      previsto = preverCard(card, card.item, regras, c, { spec, viaPai, edicoes: spec?.lastEditedAt ? (edicoes.get(spec.id) ?? null) : null, referenciado });
    }
    card.previsto = previsto.valor;
    card.origemPrevisto = previsto.origem;
    card.peso = card.previsto === null ? card.entregue : Math.min(card.previsto, card.entregue);
    const ehBug = card.item && !o.soEntregue && (card.item.tipo ?? "").toLowerCase().includes(regras.bug.opcao.toLowerCase());
    if (ehBug) {
      c.bugs++;
      bugs.push(card);
    }
    card.partes = dividirCredito(card.peso, card.prs, regras).map(({ pr, parte }) => ({
      pr,
      autor: pr.autor,
      parte,
      semana: semanaDe(pr.mergedAt),
    }));
    cards.push(card);
  }
  await Promise.all(bugs.map((card) => descontarBug(card, regras, o.org, desdeMs, c)));
  c.chamadasGh = gh.chamadasFeitas();
  return { contagens: c, cards, projeto, campos, faltam };
}

// --- calcular -----------------------------------------------------------------------------------------

async function gravarNoProject(o, apuracao) {
  const { contagens: c, cards, projeto, campos, faltam } = apuracao;
  const escritas = [];
  for (const card of cards) {
    const item = card.item;
    if (!item) continue;
    const quer = [
      ["peso", card.peso, item.peso],
      ["entregue", card.entregue, item.entregue],
    ];
    if (card.origemPrevisto === "comentario") {
      if (item.previsto === null) quer.push(["previsto", card.previsto, null]);
      else if (item.previsto !== card.previsto) c.previstoDivergente++;
      else c.iguais++;
    }
    for (const [campo, novo, atual] of quer) {
      if (atual === novo) c.iguais++;
      else escritas.push({ item: item.id, campo: CAMPOS_PESO[campo], valor: novo });
    }
  }
  if (!o.gravar) return;
  for (const nome of faltam) {
    campos.set(nome, await gh.criarCampo(projeto.id, nome));
    c.camposCriados++;
  }
  for (const e of escritas) {
    await gh.gravar(projeto.id, e.item, campos.get(e.campo).id, e.valor);
    c.gravados++;
  }
  console.error(`peso: ${c.camposCriados} campos criados, ${c.gravados} gravações`);
}

async function calcular(o, regras) {
  const apuracao = await apurar(o, regras);
  await gravarNoProject(o, apuracao);
  apuracao.contagens.chamadasGh = gh.chamadasFeitas();
  const saida = { contagens: apuracao.contagens };
  if (o.detalhe) {
    saida.detalhe = apuracao.cards.map((card) => ({
      card: card.chave,
      previsto: card.previsto,
      entregue: card.entregue,
      peso: card.peso,
      prs: card.partes.map((p) => ({ pr: chavePr(p.pr), autor: p.autor, parte: p.parte })),
    }));
  }
  return JSON.stringify(saida) + "\n";
}

// --- relatorio ----------------------------------------------------------------------------------------

const DIA_MS = 24 * 3600 * 1000;

// Toda segunda-feira UTC de `semanaDe(desde)` até `semanaDe(ate)`.
function semanasDe(desde, ate) {
  const out = [];
  for (let t = Date.parse(semanaDe(desde)); t <= Date.parse(semanaDe(ate)); t += 7 * DIA_MS) {
    out.push(new Date(t).toISOString().slice(0, 10));
  }
  return out;
}

// Lançamentos de peso de um card: `{ autor, semana, valor, pr }`. `pr` é true quando o lançamento é a
// PR do autor (conta no `prs`) e false quando é só ajuste de peso.
// PR anterior a `desde` (entrou na divisão do crédito) cai fora do intervalo e não aparece.
function lancamentosDe(card, desde) {
  const lanc = [];
  for (const p of card.partes) {
    if (p.pr.mergedAt.slice(0, 10) < desde) continue;
    lanc.push({ autor: p.autor, semana: p.semana, valor: p.parteDoAutor ?? p.parte, pr: true });
    // Desconto de bug (R6): negativo para os autores das linhas recentes, na semana do conserto.
    for (const d of p.descontos ?? []) lanc.push({ autor: d.autor, semana: p.semana, valor: d.valor, pr: false });
  }
  return lanc;
}

// `{ desde, ate, semanas, pessoas }` com as somas exatas; quem arredonda é a impressão.
export function agregar(apuracao, o) {
  const semanas = semanasDe(o.desde, o.ate);
  const porPessoa = new Map();
  for (const card of apuracao.cards) {
    for (const l of lancamentosDe(card, o.desde)) {
      if (!porPessoa.has(l.autor)) {
        porPessoa.set(l.autor, { login: l.autor, prs: 0, peso: 0, semanas: Object.fromEntries(semanas.map((s) => [s, { prs: 0, peso: 0 }])) });
      }
      const pessoa = porPessoa.get(l.autor);
      const sem = pessoa.semanas[l.semana];
      if (!sem) continue; // semana fora da lista (mergedAt depois de `ate`): não entra
      if (l.pr) {
        pessoa.prs++;
        sem.prs++;
      }
      pessoa.peso += l.valor;
      sem.peso += l.valor;
    }
  }
  const pessoas = [...porPessoa.values()].sort((a, b) => b.peso - a.peso || (a.login < b.login ? -1 : a.login > b.login ? 1 : 0));
  return { desde: o.desde, ate: o.ate, semanas, pessoas };
}

const arredondar = (n, casas) => Number(n.toFixed(casas)) + 0; // `+ 0` troca -0 por 0
const texto = (n, casas) => arredondar(n, casas).toFixed(casas);

function relatorioJson(ag) {
  const n = ag.semanas.length;
  return JSON.stringify({
    desde: ag.desde,
    ate: ag.ate,
    semanas: ag.semanas,
    pessoas: ag.pessoas.map((p) => ({
      login: p.login,
      prs: p.prs,
      peso: arredondar(p.peso, 2),
      prsPorSemana: arredondar(p.prs / n, 2),
      pesoPorSemana: arredondar(p.peso / n, 2),
      semanas: Object.fromEntries(Object.entries(p.semanas).map(([s, v]) => [s, { prs: v.prs, peso: arredondar(v.peso, 2) }])),
    })),
  }) + "\n";
}

function relatorioMd(ag) {
  const n = ag.semanas.length;
  const linhas = [`# Peso por pessoa — ${ag.desde} a ${ag.ate}`, "", "| Pessoa | PRs | Peso | PRs/semana | Peso/semana |", "|---|---|---|---|---|"];
  for (const p of ag.pessoas) linhas.push(`| ${p.login} | ${p.prs} | ${texto(p.peso, 1)} | ${texto(p.prs / n, 1)} | ${texto(p.peso / n, 1)} |`);
  for (const p of ag.pessoas) {
    linhas.push("", `## ${p.login}`, "", "| Semana | PRs | Peso |", "|---|---|---|");
    for (const s of ag.semanas) linhas.push(`| ${s} | ${p.semanas[s].prs} | ${texto(p.semanas[s].peso, 1)} |`);
  }
  return linhas.join("\n") + "\n";
}

// `--saida` nunca grava dentro de um repositório git nem em pasta que não existe.
function conferirSaida(saida) {
  const pasta = dirname(resolve(saida));
  if (!existsSync(pasta) || !statSync(pasta).isDirectory()) throw new ErroDeUso("peso: pasta de --saida não existe");
  // `--git-dir` responde também dentro de `.git/` e de repo bare. Só "not a git repository" libera:
  // qualquer outra falha (git ausente, dubious ownership) recusa, porque o relatório traz logins.
  const git = spawnSync("git", ["-C", pasta, "rev-parse", "--git-dir"], { encoding: "utf8" });
  if (git.status === 0) throw new ErroDeUso("peso: --saida dentro de um repositório git");
  if (git.status !== 128 || !/not a git repository/i.test(git.stderr ?? "")) {
    throw new ErroDeUso("peso: não foi possível conferir se --saida está fora de um repositório git");
  }
}

async function relatorio(o, regras) {
  if (o.saida) conferirSaida(o.saida);
  const ag = agregar(await apurar(o, regras), o);
  console.error(`peso: ${ag.pessoas.length} pessoas em ${ag.semanas.length} semanas`);
  const corpo = o.formato === "json" ? relatorioJson(ag) : relatorioMd(ag);
  if (!o.saida) return corpo;
  try {
    writeFileSync(o.saida, corpo);
  } catch {
    throw new ErroDeUso("peso: não foi possível gravar --saida");
  }
  return "";
}

// --- main ---------------------------------------------------------------------------------------------

function lerRegras(caminho) {
  let texto;
  try {
    texto = readFileSync(caminho, "utf8");
  } catch {
    throw new ErroDeUso("regras: arquivo ilegível");
  }
  return carregarRegras(texto);
}

async function main() {
  let saida;
  try {
    const o = lerArgumentos(process.argv.slice(2));
    gh.definirDetalhe(o.detalhe);
    gh.definirParalelo(o.paralelo);
    const regras = lerRegras(o.regras);
    saida = o.subcomando === "calcular" ? await calcular(o, regras) : await relatorio(o, regras);
  } catch (erro) {
    if (!(erro instanceof ErroDeUso)) throw erro;
    gh.abortar();
    await gh.drenar();
    process.stderr.write(`${erro.message}\n`, () => process.exit(2));
    return;
  }
  await gh.drenar();
  process.stdout.write(saida, () => process.exit(0));
}

function ehPontoDeEntrada() {
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (ehPontoDeEntrada()) main();
