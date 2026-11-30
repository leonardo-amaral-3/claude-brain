// Toda a conversa do motor de peso (card #96) com o GitHub: só `gh api`, nada de regra de peso aqui.
// O `gh` usa o GH_TOKEN do ambiente quando existe (token de GitHub App no Action) e o login local quando não.
//
// Entra: nomes de dono/repo/Project, datas `AAAA-MM-DD` (UTC, inclusivas) e ids. Sai: objetos já
// normalizados (PR = `{number, body, mergedAt, baseRefName, headRefName, baseRefOid, headRefOid, repo, owner,
// autor, autorTipo, arquivos:[{repo, caminho, tipo}]}`, autor nulo vira `ghost`).
// Toda query GraphQL tem nome de operação (`PesoDono` … `PesoGravar`): é por ele que o `gh` falso responde.
// Falha do `gh` é `ErroDeUso` (código 2), com `peso: gh falhou (código <c>) em <operação>`; o stderr do `gh`
// (que pode citar caminho de repo) só entra depois de `definirDetalhe(true)`.
// Erro transitório (`rate limit`, `secondary rate`, HTTP 502/503/504, `timeout`, `Something went wrong` e o
// processo morto pelo timeout local) é repetido até 3 vezes, esperando 5 s, 15 s e 45 s; `PESO_ESPERA_MS`
// troca as três esperas por esse valor (o teste usa 0). Mutation só repete em `rate limit`: nos outros casos a
// escrita pode ter acontecido.
// Tudo é assíncrono: no máximo `paralelo` processos `gh` vivos ao mesmo tempo (semáforo), e as mutations
// passam por uma fila de escrita, uma por vez, com pausa entre elas (`PESO_PAUSA_ESCRITA_MS`, padrão 1000).
import { execFile } from "node:child_process";
import { ErroDeUso } from "./regua.mjs";

const LIMITE_BUSCA = 1000;
const DIA = 86400000;
const ESPERAS_MS = [5000, 15000, 45000];
const TRANSITORIO = /rate limit|secondary rate|HTTP 50[234]|timeout|timed out|something went wrong/i;
const TRANSITORIO_MUTACAO = /rate limit|secondary rate/i;
const ESTOURO_BUFFER = "ERR_CHILD_PROCESS_STDIO_MAXBUFFER";

let detalhe = false;
export function definirDetalhe(ligado) {
  detalhe = Boolean(ligado);
}

// --- semáforo e processos vivos -----------------------------------------------------------------------

let paralelo = 6;
let vagasUsadas = 0;
const filaDeVagas = [];
let iniciados = 0;
const vivos = new Set();

export function definirParalelo(n) {
  paralelo = n;
}

// Quantos processos `gh` foram iniciados.
export function chamadasFeitas() {
  return iniciados;
}

function pedirVaga() {
  if (vagasUsadas < paralelo) {
    vagasUsadas++;
    return Promise.resolve();
  }
  return new Promise((resolve) => filaDeVagas.push(resolve));
}

function soltarVaga() {
  const proxima = filaDeVagas.shift();
  if (proxima) proxima(); // a vaga passa direto para quem esperava
  else vagasUsadas--;
}

// Espera todo processo `gh` vivo sair: nenhum sobrevive ao motor (o `main` chama antes de `process.exit`).
export async function drenar() {
  while (vivos.size > 0) await Promise.allSettled([...vivos]);
}

// --- chamada ao gh ------------------------------------------------------------------------------------

const dormir = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function timeoutLocal() {
  const t = process.env.PESO_GH_TIMEOUT_MS;
  return t !== undefined && t !== "" ? Number(t) : 120000;
}

// Um processo `gh`. Nunca rejeita: `{ status, stdout, stderr, error }`.
function rodarGh(args) {
  iniciados++;
  const p = new Promise((resolve) => {
    execFile("gh", args, { encoding: "utf8", timeout: timeoutLocal(), maxBuffer: 64 * 1024 * 1024 }, (error, stdout, stderr) => {
      resolve({ status: error ? (typeof error.code === "number" ? error.code : null) : 0, stdout: stdout ?? "", stderr: stderr ?? "", error });
    });
  });
  vivos.add(p);
  p.then(() => vivos.delete(p));
  return p;
}

// Pausa entre mutations: `ultimaEscrita` é gravada depois que o processo da tentativa sai.
let ultimaEscrita = 0;
function pausaDeEscrita() {
  const t = process.env.PESO_PAUSA_ESCRITA_MS;
  return t !== undefined && t !== "" ? Number(t) : 1000;
}

function parcialValido(stdout) {
  try {
    const j = JSON.parse(stdout);
    return j !== null && typeof j === "object" && j.data != null && Array.isArray(j.errors) && j.errors.length > 0;
  } catch {
    return false;
  }
}

async function executar(args, nome, { parcial = false, mutacao = false } = {}) {
  for (let tentativa = 0; ; tentativa++) {
    if (mutacao) {
      const falta = ultimaEscrita + pausaDeEscrita() - Date.now();
      if (ultimaEscrita > 0 && falta > 0) await dormir(falta);
    }
    await pedirVaga();
    let r;
    try {
      r = await rodarGh(args);
    } finally {
      soltarVaga();
      if (mutacao) ultimaEscrita = Date.now();
    }
    if (r.error?.code === "ENOENT") throw new ErroDeUso("peso: gh não encontrado no PATH");
    if (!r.error && r.status === 0) return r.stdout;
    const morto = r.error?.killed === true && r.error.code !== ESTOURO_BUFFER;
    const transitorio = mutacao ? TRANSITORIO_MUTACAO.test(r.stderr) : morto || TRANSITORIO.test(r.stderr);
    if (tentativa < ESPERAS_MS.length && transitorio) {
      const fixa = process.env.PESO_ESPERA_MS;
      await dormir(fixa !== undefined && fixa !== "" ? Number(fixa) : ESPERAS_MS[tentativa]);
      continue;
    }
    if (parcial && r.status === 1 && parcialValido(r.stdout)) return r.stdout;
    const base = `peso: gh falhou (código ${r.status}) em ${nome}`;
    throw new ErroDeUso(detalhe ? `${base}\n${r.stderr.trim()}` : base);
  }
}

function lerJson(texto, nome) {
  try {
    return JSON.parse(texto);
  } catch {
    throw new ErroDeUso(`peso: resposta ilegível do gh em ${nome}`);
  }
}

// Variável nula é omitida; número vai por `-F`, o resto por `-f`. Sem `parcial` devolve `data` e recusa
// `errors` em qualquer status; com `parcial` devolve `{ data, errors }` (`errors` sempre lista).
export async function graphql(nome, query, variaveis = {}, { parcial = false, mutacao = false } = {}) {
  const args = ["api", "graphql", "-f", `query=${query}`];
  for (const [k, v] of Object.entries(variaveis)) {
    if (v === null || v === undefined) continue;
    args.push(typeof v === "number" ? "-F" : "-f", `${k}=${v}`);
  }
  const resposta = lerJson(await executar(args, nome, { parcial, mutacao }), nome);
  const erros = Array.isArray(resposta?.errors) ? resposta.errors : [];
  if (parcial) return { data: resposta?.data, errors: erros };
  if (erros.length > 0) throw new ErroDeUso(`peso: gh falhou (código 0) em ${nome}`);
  return resposta?.data;
}

export async function rest(caminho, nome = "rest") {
  return lerJson(await executar(["api", caminho], nome), nome);
}

// --- normalização -------------------------------------------------------------------------------------

const CAMPOS_PR = `number body mergedAt baseRefName headRefName baseRefOid headRefOid
  author { login __typename } repository { name owner { login } }`;
const PAGINA = "pageInfo { hasNextPage endCursor }";
const ARQUIVOS_PRIMEIRA = `files(first: 100) { ${PAGINA} nodes { path changeType } }`;

function normalizarPr(no) {
  const repo = no.repository?.name;
  return {
    number: no.number,
    body: no.body ?? "",
    mergedAt: no.mergedAt ?? null,
    baseRefName: no.baseRefName,
    headRefName: no.headRefName,
    baseRefOid: no.baseRefOid,
    headRefOid: no.headRefOid,
    repo,
    owner: no.repository?.owner?.login,
    autor: no.author?.login ?? "ghost",
    autorTipo: no.author?.__typename ?? "User",
    arquivos: (no.files?.nodes ?? []).map((a) => ({ repo, caminho: a.path, tipo: a.changeType })),
  };
}

const chavePr = (pr) => `${pr.owner}/${pr.repo}#${pr.number}`.toLowerCase();

// Completa os arquivos de uma PR cujo `files` tem mais de uma página.
const Q_ARQUIVOS = `query PesoArquivos($owner: String!, $nome: String!, $numero: Int!, $cursor: String) {
  repository(owner: $owner, name: $nome) { pullRequest(number: $numero) {
    files(first: 100, after: $cursor) { ${PAGINA} nodes { path changeType } } } } }`;

// Completa os arquivos de `p` (já normalizada) a partir da `pageInfo` da primeira página, em série.
async function completarArquivos(p, pageInfo) {
  let pagina = pageInfo;
  while (pagina?.hasNextPage) {
    const d = await graphql("PesoArquivos", Q_ARQUIVOS, { owner: p.owner, nome: p.repo, numero: p.number, cursor: pagina.endCursor });
    const files = d.repository.pullRequest.files;
    for (const a of files.nodes) p.arquivos.push({ repo: p.repo, caminho: a.path, tipo: a.changeType });
    pagina = files.pageInfo;
  }
  return p;
}

async function pr(no) {
  return completarArquivos(normalizarPr(no), no.files?.pageInfo);
}

// --- dono, Project e itens ----------------------------------------------------------------------------

const Q_DONO = "query PesoDono($login: String!) { repositoryOwner(login: $login) { __typename } }";

// "Organization" ou "User". Dono inexistente → código 2.
export async function dono(login) {
  const d = await graphql("PesoDono", Q_DONO, { login });
  if (!d?.repositoryOwner) throw new ErroDeUso("peso: dono não encontrado");
  return d.repositoryOwner.__typename;
}

const CAMPOS_DO_PROJECT = `id fields(first: 100) { nodes {
  ... on ProjectV2Field { id name dataType } ... on ProjectV2SingleSelectField { id name dataType } } }`;

// `{ id, campos:[{id, name, dataType}] }`. Project inexistente → código 2.
export async function projeto(login, tipo, numero) {
  const raiz = tipo === "Organization" ? "organization" : "user";
  const query = `query PesoProjeto($login: String!, $numero: Int!) {
    ${raiz}(login: $login) { projectV2(number: $numero) { ${CAMPOS_DO_PROJECT} } } }`;
  const p = (await graphql("PesoProjeto", query, { login, numero }))?.[raiz]?.projectV2;
  if (!p) throw new ErroDeUso("peso: Project não encontrado");
  return { id: p.id, campos: p.fields.nodes.filter((c) => c?.id) };
}

const valorNumerico = "... on ProjectV2ItemFieldNumberValue { number }";
const Q_ITENS = `query PesoItens($projeto: ID!, $cursor: String, $campoBug: String!) {
  node(id: $projeto) { ... on ProjectV2 { items(first: 100, after: $cursor) { ${PAGINA} nodes {
    id
    content { ... on Issue { number repository { name owner { login } } } }
    tipo: fieldValueByName(name: $campoBug) { ... on ProjectV2ItemFieldSingleSelectValue { name } }
    peso: fieldValueByName(name: "Peso") { ${valorNumerico} }
    previsto: fieldValueByName(name: "Peso previsto") { ${valorNumerico} }
    entregue: fieldValueByName(name: "Peso entregue") { ${valorNumerico} }
  } } } } }`;

// Itens do Project que são Issue: `{ id, card, tipo, peso, previsto, entregue }` (`card` = `dono/repo#n` em
// minúsculas; os valores vazios são `null`). Item que não é Issue é ignorado.
export async function itens(projetoId, campoBug) {
  const lista = [];
  let cursor = null;
  do {
    const items = (await graphql("PesoItens", Q_ITENS, { projeto: projetoId, cursor, campoBug }))?.node?.items;
    if (!items) throw new ErroDeUso("peso: itens do Project ilegíveis (token sem acesso ao Project?)");
    for (const no of items.nodes) {
      const c = no.content;
      if (!c?.number) continue;
      lista.push({
        id: no.id,
        card: `${c.repository.owner.login}/${c.repository.name}#${c.number}`.toLowerCase(),
        tipo: no.tipo?.name ?? null,
        peso: no.peso?.number ?? null,
        previsto: no.previsto?.number ?? null,
        entregue: no.entregue?.number ?? null,
      });
    }
    cursor = items.pageInfo.hasNextPage ? items.pageInfo.endCursor : null;
  } while (cursor);
  return lista;
}

const Q_CRIAR_CAMPO = `mutation PesoCriarCampo($projeto: ID!, $nome: String!) {
  createProjectV2Field(input: { projectId: $projeto, dataType: NUMBER, name: $nome }) {
    projectV2Field { ... on ProjectV2Field { id name dataType } } } }`;

// Uma mutation por vez, com pausa entre elas: a corrente nunca fica envenenada por uma falha.
let filaDeEscrita = Promise.resolve();
function escrever(fn) {
  const p = filaDeEscrita.then(fn);
  filaDeEscrita = p.catch(() => {});
  return p;
}

export async function criarCampo(projetoId, nome) {
  const d = await escrever(() => graphql("PesoCriarCampo", Q_CRIAR_CAMPO, { projeto: projetoId, nome }, { mutacao: true }));
  const c = d?.createProjectV2Field?.projectV2Field;
  if (!c?.id) throw new ErroDeUso("peso: não foi possível criar campo no Project");
  return { id: c.id, name: c.name, dataType: c.dataType };
}

const Q_GRAVAR = `mutation PesoGravar($projeto: ID!, $item: ID!, $campo: ID!, $numero: Float!) {
  updateProjectV2ItemFieldValue(input: { projectId: $projeto, itemId: $item, fieldId: $campo, value: { number: $numero } }) {
    projectV2Item { id } } }`;

export async function gravar(projetoId, itemId, campoId, numero) {
  await escrever(() => graphql("PesoGravar", Q_GRAVAR, { projeto: projetoId, item: itemId, campo: campoId, numero }, { mutacao: true }));
}

// --- busca das PRs ------------------------------------------------------------------------------------

const Q_BUSCA = `query PesoBusca($q: String!, $cursor: String) {
  search(type: ISSUE, query: $q, first: 50, after: $cursor) { issueCount ${PAGINA} nodes {
    ... on PullRequest { ${CAMPOS_PR} ${ARQUIVOS_PRIMEIRA} } } } }`;

const diaDe = (iso) => Math.floor(Date.parse(`${iso}T00:00:00Z`) / DIA);
const isoDe = (dia) => new Date(dia * DIA).toISOString().slice(0, 10);

// Nós de uma janela, na ordem. Janela com mais de 1000 é partida ao meio: as duas metades correm juntas e a de
// baixo vem antes. As páginas de uma janela seguem em série (o cursor depende da anterior).
async function buscarJanela(qualificador, primeiroDia, ultimoDia, saida) {
  const q = `${qualificador} is:pr is:merged merged:${isoDe(primeiroDia)}T00:00:00Z..${isoDe(ultimoDia)}T23:59:59Z`;
  let busca = (await graphql("PesoBusca", Q_BUSCA, { q })).search;
  if (busca.issueCount > LIMITE_BUSCA) {
    if (primeiroDia === ultimoDia) throw new ErroDeUso("peso: mais de 1000 PRs num dia");
    const meio = primeiroDia + Math.floor((ultimoDia - primeiroDia) / 2);
    const [baixo, cima] = await Promise.all([
      buscarJanela(qualificador, primeiroDia, meio, saida),
      buscarJanela(qualificador, meio + 1, ultimoDia, saida),
    ]);
    return [...baixo, ...cima];
  }
  saida.janelas++;
  const nos = [];
  for (;;) {
    for (const no of busca.nodes) if (no?.number) nos.push(no);
    if (!busca.pageInfo.hasNextPage) return nos;
    busca = (await graphql("PesoBusca", Q_BUSCA, { q, cursor: busca.pageInfo.endCursor })).search;
  }
}

// PRs mergeadas do dono entre `desde` e `ate` (datas UTC inclusivas), em janelas de 7 dias (lançadas juntas)
// partidas ao meio quando passam de 1000. Devolve `{ prs, janelas }` na ordem das janelas; PR com `mergedAt`
// fora do intervalo é descartada e a repetida entra uma vez. Os filtros de `prs` das regras não são daqui.
export async function buscarPrs({ dono: login, tipo, desde, ate }) {
  const primeiro = diaDe(desde);
  const ultimo = diaDe(ate);
  const qualificador = `${tipo === "Organization" ? "org" : "user"}:${login}`;
  const saida = { janelas: 0 };
  const lancadas = [];
  for (let ini = primeiro; ini <= ultimo; ini += 7) lancadas.push(buscarJanela(qualificador, ini, Math.min(ini + 6, ultimo), saida));
  const nos = (await Promise.all(lancadas)).flat();
  const minimo = Date.parse(`${desde}T00:00:00Z`);
  const maximo = Date.parse(`${ate}T23:59:59.999Z`);
  const vistas = new Set();
  const escolhidas = [];
  for (const no of nos) {
    const quando = Date.parse(no.mergedAt);
    if (!(quando >= minimo && quando <= maximo)) continue;
    const p = normalizarPr(no);
    if (vistas.has(chavePr(p))) continue;
    vistas.add(chavePr(p));
    escolhidas.push([p, no.files?.pageInfo]);
  }
  // A paginação de arquivos de PRs diferentes corre em paralelo; a de uma PR, em série.
  const prs = await Promise.all(escolhidas.map(([p, pagina]) => completarArquivos(p, pagina)));
  return { prs, janelas: saida.janelas };
}

// --- previsto: comentários da issue e histórico de edição --------------------------------------------

const Q_COMENTARIOS = `query PesoComentarios($owner: String!, $nome: String!, $numero: Int!, $cursor: String) {
  repository(owner: $owner, name: $nome) { issue(number: $numero) {
    comments(first: 100, after: $cursor) { ${PAGINA} nodes { id body createdAt lastEditedAt } } } } }`;

// `[{ id, body, createdAt, lastEditedAt }]` de todos os comentários da issue.
export async function comentarios(owner, repo, numero) {
  const lista = [];
  let cursor = null;
  do {
    const c = (await graphql("PesoComentarios", Q_COMENTARIOS, { owner, nome: repo, numero, cursor })).repository?.issue?.comments;
    if (!c) break;
    lista.push(...c.nodes);
    cursor = c.pageInfo.hasNextPage ? c.pageInfo.endCursor : null;
  } while (cursor);
  return lista;
}

const Q_EDICOES = `query PesoEdicoes($id: ID!) {
  node(id: $id) { ... on IssueComment { userContentEdits(last: 100) { nodes { editedAt deletedAt diff } } } } }`;

// Histórico de edição do comentário (`[{ editedAt, deletedAt, diff }]`), ou `null` quando o GitHub não devolve.
export async function edicoes(comentarioId) {
  const nos = (await graphql("PesoEdicoes", Q_EDICOES, { id: comentarioId })).node?.userContentEdits?.nodes;
  return Array.isArray(nos) && nos.length > 0 ? nos : null;
}

// --- PRs anteriores a `desde`, ligadas ao card pela timeline -----------------------------------------

const Q_REFERENCIAS = `query PesoReferencias($owner: String!, $nome: String!, $numero: Int!, $cursor: String) {
  repository(owner: $owner, name: $nome) { issue(number: $numero) {
    timelineItems(itemTypes: [CROSS_REFERENCED_EVENT], first: 100, after: $cursor) { ${PAGINA} nodes {
      ... on CrossReferencedEvent { source { ... on PullRequest { ${CAMPOS_PR} ${ARQUIVOS_PRIMEIRA} } } } } } } } }`;

// PRs mergeadas que citam a issue (referência cruzada), com todos os arquivos. Quem filtra por data, regras
// e `cardDaPr` é o chamador.
export async function referencias(owner, repo, numero) {
  const lista = [];
  const vistas = new Set();
  let cursor = null;
  do {
    const t = (await graphql("PesoReferencias", Q_REFERENCIAS, { owner, nome: repo, numero, cursor })).repository?.issue?.timelineItems;
    if (!t) break;
    for (const no of t.nodes) {
      const fonte = no?.source;
      if (!fonte?.number || !fonte.mergedAt) continue;
      const p = await pr(fonte);
      if (vistas.has(chavePr(p))) continue;
      vistas.add(chavePr(p));
      lista.push(p);
    }
    cursor = t.pageInfo.hasNextPage ? t.pageInfo.endCursor : null;
  } while (cursor);
  return lista;
}

// --- desconto de bug: compare e blame -----------------------------------------------------------------

// `{ base, arquivos:[{filename, previous_filename, status, patch}] }`. O GitHub devolve no máximo 300
// arquivos, em páginas de 100.
export async function compare(owner, repo, baseOid, headOid) {
  const caminho = `repos/${owner}/${repo}/compare/${baseOid}...${headOid}`;
  let base = null;
  const arquivos = [];
  for (let pagina = 1; pagina <= 3; pagina++) {
    const r = await rest(`${caminho}?per_page=100&page=${pagina}`, "Compare");
    base ??= r.merge_base_commit?.sha ?? null;
    const files = r.files ?? [];
    arquivos.push(...files);
    if (files.length < 100) break;
  }
  return { base, arquivos };
}

// O blame pede, além do spec, `body`, `repository` e o tipo do autor das PRs associadas: sem eles não há
// `cardDaPr` nem filtro de bot sobre a PR de origem.
const Q_BLAME = `query PesoBlame($owner: String!, $nome: String!, $oid: GitObjectID!, $caminho: String!) {
  repository(owner: $owner, name: $nome) { object(oid: $oid) { ... on Commit { blame(path: $caminho) { ranges {
    startingLine endingLine commit { associatedPullRequests(first: 10) { nodes {
      number body mergedAt baseRefName headRefName author { login __typename } repository { name owner { login } } } } } } } } } } }`;

// `[{ inicio, fim, prs:[PR sem arquivos] }]` do arquivo no commit.
export async function blame(owner, repo, oid, caminho) {
  const b = (await graphql("PesoBlame", Q_BLAME, { owner, nome: repo, oid, caminho })).repository?.object?.blame;
  if (!b) throw new ErroDeUso("peso: gh falhou (código 0) em PesoBlame");
  return b.ranges.map((r) => ({
    inicio: r.startingLine,
    fim: r.endingLine,
    prs: (r.commit?.associatedPullRequests?.nodes ?? []).filter((n) => n?.number).map(normalizarPr),
  }));
}
