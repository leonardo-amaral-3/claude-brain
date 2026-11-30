#!/usr/bin/env node
// `gh` falso do teste do motor de peso (scripts/peso-teste.mjs, card #96). Nunca chama a rede.
// O teste cria um shim executável `gh` (na pasta temporária, à frente do PATH) que roda este arquivo, com
// PESO_FALSO_DIR apontando para a pasta. A superfície é exatamente a de peso/github.mjs; o resto sai 3.
//
// Estado: $PESO_FALSO_DIR/mundo.json (mutável: as mutations o alteram), gh-chamadas.log (uma linha JSON
// `{operacao, variaveis}` por chamada) e falhas-contagem.json (quantas vezes cada falha forçada já saiu).
//
// mundo.json: { dono:{login,tipo}, projeto:{number,id,campos:[{id,name,dataType}],itens:[{id,card,tipo,valores:{}}]},
//   prs:[{repo,owner,number,author,authorTipo,body,mergedAt,baseRefName,headRefName,baseRefOid,headRefOid,files:[{path,changeType}]}],
//   comentarios:{"<dono/repo#n>":[{id,body,createdAt,lastEditedAt,edicoes}]},
//   compare:{"<dono>/<repo>:<base>...<head>":{merge_base_commit:{sha},files:[…]}},
//   blame:{"<dono>/<repo>@<sha>:<caminho>":[ranges]},
//   referencias:{"<dono/repo#n>":[<pr>|<número de uma pr de prs>]},
//   contagemForcada:{"<AAAA-MM-DD>":n}, falhas:[{operacao,vezes,stderr}], buscaSolta:bool }
// - `author: null` = autor apagado; `edicoes: null` = histórico ausente.
// - `contagemForcada`: soma `n` ao `issueCount` de toda janela de MAIS de um dia que contém o dia; a chave
//   `"AAAA-MM-DD!"` soma também na janela de um dia só (é o que faz a busca desistir com código 2).
// - `falhas`: a operação (nome GraphQL, ou `Compare`) sai 1 com o `stderr` dado nas primeiras `vezes` chamadas.
// - `buscaSolta`: a busca ignora o `merged:A..B` (para provar a defesa de `mergedAt` e a deduplicação).
// - blame sem entrada no mapa → falha 1; compare sem entrada → HTTP 404.
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const dir = process.env.PESO_FALSO_DIR;
if (!dir) {
  console.error("peso-gh-falso: PESO_FALSO_DIR ausente");
  process.exit(2);
}
const args = process.argv.slice(2);
const arqMundo = join(dir, "mundo.json");
const mundo = JSON.parse(readFileSync(arqMundo, "utf8"));
const salvar = () => writeFileSync(arqMundo, JSON.stringify(mundo, null, 2));
const saida = (obj) => {
  process.stdout.write(JSON.stringify(obj) + "\n");
  process.exit(0);
};
const dados = (data) => saida({ data });
const falha = (msg, codigo = 1) => {
  process.stderr.write(msg + "\n");
  process.exit(codigo);
};

const variaveis = {};
let query = "";
for (let i = 1; i < args.length; i++) {
  if (args[i] !== "-f" && args[i] !== "-F") continue;
  const [k, ...resto] = args[i + 1].split("=");
  const v = resto.join("=");
  if (k === "query") query = v;
  else variaveis[k] = args[i] === "-F" ? Number(v) : v;
}

// --- que operação é, e o registro --------------------------------------------------------------------
const [cmd, alvo] = args;
let operacao = null;
let caminhoRest = null;
if (cmd === "api" && alvo === "graphql") {
  operacao = /\b(?:query|mutation)\s+(\w+)/.exec(query)?.[1] ?? null;
} else if (cmd === "api" && /^repos\/[^/]+\/[^/]+\/compare\//.test(alvo || "")) {
  operacao = "Compare";
  caminhoRest = alvo;
}
appendFileSync(join(dir, "gh-chamadas.log"), JSON.stringify({ operacao, variaveis, caminho: caminhoRest, args: operacao ? undefined : args }) + "\n");
if (!operacao) falha(`peso-gh-falso: comando fora da superfície do github.mjs: ${args.join(" ")}`, 3);

// --- falhas forçadas ---------------------------------------------------------------------------------
const arqContagem = join(dir, "falhas-contagem.json");
const contagem = existsSync(arqContagem) ? JSON.parse(readFileSync(arqContagem, "utf8")) : {};
for (const f of mundo.falhas || []) {
  if (f.operacao !== operacao) continue;
  if ((contagem[operacao] || 0) < f.vezes) {
    contagem[operacao] = (contagem[operacao] || 0) + 1;
    writeFileSync(arqContagem, JSON.stringify(contagem));
    falha(f.stderr || "peso-gh-falso: falha forçada");
  }
}

// --- helpers de resposta -----------------------------------------------------------------------------
function pagina(lista, tamanho, cursor) {
  const ini = cursor ? Number(cursor) : 0;
  const fim = ini + tamanho;
  return { nodes: lista.slice(ini, fim), pageInfo: { hasNextPage: fim < lista.length, endCursor: String(fim) } };
}
const noPr = (p, comArquivos = true) => ({
  number: p.number,
  body: p.body ?? "",
  mergedAt: p.mergedAt ?? null,
  baseRefName: p.baseRefName,
  headRefName: p.headRefName,
  baseRefOid: p.baseRefOid,
  headRefOid: p.headRefOid,
  author: p.author == null ? null : { login: p.author, __typename: p.authorTipo || "User" },
  repository: { name: p.repo, owner: { login: p.owner } },
  ...(comArquivos ? { files: pagina(p.files || [], 100, null) } : {}),
});
const minusculo = (s) => String(s).toLowerCase();
const achaPr = (owner, nome, numero) =>
  (mundo.prs || []).find((p) => minusculo(p.owner) === minusculo(owner) && minusculo(p.repo) === minusculo(nome) && p.number === numero);
const dia = (iso) => Math.floor(Date.parse(`${iso}T00:00:00Z`) / 86400000);

// --- operações ---------------------------------------------------------------------------------------
if (operacao === "PesoDono") {
  const ok = minusculo(mundo.dono.login) === minusculo(variaveis.login);
  dados({ repositoryOwner: ok ? { __typename: mundo.dono.tipo } : null });
}

if (operacao === "PesoProjeto") {
  const raiz = /\b(organization|user)\(login/.exec(query)?.[1];
  const certo = (raiz === "organization") === (mundo.dono.tipo === "Organization");
  const p = mundo.projeto;
  const ok = certo && minusculo(mundo.dono.login) === minusculo(variaveis.login) && p && p.number === variaveis.numero;
  dados({ [raiz]: ok ? { projectV2: { id: p.id, fields: { nodes: p.campos } } } : { projectV2: null } });
}

if (operacao === "PesoItens") {
  if (variaveis.projeto !== mundo.projeto.id) dados({ node: null });
  const todos = mundo.projeto.itens.map((it) => {
    const m = it.card ? /^([^/]+)\/([^#]+)#(\d+)$/.exec(it.card) : null;
    const v = it.valores || {};
    const num = (nome) => (v[nome] == null ? null : { number: v[nome] });
    return {
      id: it.id,
      content: m ? { number: Number(m[3]), repository: { name: m[2], owner: { login: m[1] } } } : {},
      tipo: it.tipo == null ? null : { name: it.tipo },
      peso: num("Peso"),
      previsto: num("Peso previsto"),
      entregue: num("Peso entregue"),
    };
  });
  dados({ node: { items: pagina(todos, 100, variaveis.cursor) } });
}

if (operacao === "PesoBusca") {
  const m = /^(org|user):(\S+) is:pr is:merged merged:(\S+)\.\.(\S+)$/.exec(variaveis.q || "");
  if (!m) falha(`peso-gh-falso: busca fora do formato: ${variaveis.q}`, 3);
  const [, , dono, de, ate] = m;
  const ini = Date.parse(de);
  const fim = Date.parse(ate);
  const achadas = (mundo.prs || [])
    .filter((p) => minusculo(p.owner) === minusculo(dono) && p.mergedAt)
    .filter((p) => mundo.buscaSolta || (Date.parse(p.mergedAt) >= ini && Date.parse(p.mergedAt) <= fim))
    .sort((a, b) => Date.parse(a.mergedAt) - Date.parse(b.mergedAt) || a.number - b.number);
  const d0 = dia(de.slice(0, 10));
  const d1 = dia(ate.slice(0, 10));
  let extra = 0;
  for (const [chave, n] of Object.entries(mundo.contagemForcada || {})) {
    const sempre = chave.endsWith("!");
    const d = dia(chave.replace("!", ""));
    if (d >= d0 && d <= d1 && (sempre || d1 > d0)) extra += n;
  }
  const p = pagina(achadas, 50, variaveis.cursor);
  dados({ search: { issueCount: achadas.length + extra, pageInfo: p.pageInfo, nodes: p.nodes.map((x) => noPr(x)) } });
}

if (operacao === "PesoArquivos") {
  const p = achaPr(variaveis.owner, variaveis.nome, variaveis.numero);
  if (!p) dados({ repository: { pullRequest: null } });
  dados({ repository: { pullRequest: { files: pagina(p.files || [], 100, variaveis.cursor) } } });
}

if (operacao === "PesoReferencias") {
  const chave = minusculo(`${variaveis.owner}/${variaveis.nome}#${variaveis.numero}`);
  const lista = (mundo.referencias || {})[chave] || [];
  const nos = pagina(lista, 100, variaveis.cursor);
  dados({
    repository: {
      issue: {
        timelineItems: {
          pageInfo: nos.pageInfo,
          nodes: nos.nodes.map((r) => ({ source: typeof r === "number" ? noPr(mundo.prs.find((p) => p.number === r)) : noPr(r) })),
        },
      },
    },
  });
}

if (operacao === "PesoComentarios") {
  const chave = minusculo(`${variaveis.owner}/${variaveis.nome}#${variaveis.numero}`);
  const lista = (mundo.comentarios || {})[chave] || [];
  const c = pagina(lista, 100, variaveis.cursor);
  dados({
    repository: {
      issue: {
        comments: {
          pageInfo: c.pageInfo,
          nodes: c.nodes.map((x) => ({ id: x.id, body: x.body, createdAt: x.createdAt, lastEditedAt: x.lastEditedAt ?? null })),
        },
      },
    },
  });
}

if (operacao === "PesoEdicoes") {
  const todos = Object.values(mundo.comentarios || {}).flat();
  const c = todos.find((x) => x.id === variaveis.id);
  dados({ node: c ? { userContentEdits: c.edicoes ? { nodes: c.edicoes } : null } : null });
}

if (operacao === "Compare") {
  const m = /^repos\/([^/]+)\/([^/]+)\/compare\/([^.?]+)\.\.\.([^?]+)\?per_page=(\d+)&page=(\d+)$/.exec(caminhoRest);
  if (!m) falha(`peso-gh-falso: compare fora do formato: ${caminhoRest}`, 3);
  const r = (mundo.compare || {})[`${m[1]}/${m[2]}:${m[3]}...${m[4]}`];
  if (!r) falha("gh: Not Found (HTTP 404)");
  const porPagina = Number(m[5]);
  const ini = (Number(m[6]) - 1) * porPagina;
  saida({ merge_base_commit: r.merge_base_commit, files: (r.files || []).slice(ini, ini + porPagina) });
}

if (operacao === "PesoBlame") {
  const r = (mundo.blame || {})[`${variaveis.owner}/${variaveis.nome}@${variaveis.oid}:${variaveis.caminho}`];
  if (!r) falha("gh: Could not resolve blame");
  dados({ repository: { object: { blame: { ranges: r } } } });
}

if (operacao === "PesoCriarCampo") {
  if (variaveis.projeto !== mundo.projeto.id) falha("peso-gh-falso: Project desconhecido");
  const campo = { id: `F_${mundo.projeto.campos.length + 1}`, name: variaveis.nome, dataType: "NUMBER" };
  mundo.projeto.campos.push(campo);
  salvar();
  dados({ createProjectV2Field: { projectV2Field: campo } });
}

if (operacao === "PesoGravar") {
  const campo = mundo.projeto.campos.find((c) => c.id === variaveis.campo);
  const item = mundo.projeto.itens.find((i) => i.id === variaveis.item);
  if (!campo || !item || variaveis.projeto !== mundo.projeto.id) falha("peso-gh-falso: item ou campo desconhecido");
  item.valores = { ...(item.valores || {}), [campo.name]: variaveis.numero };
  salvar();
  dados({ updateProjectV2ItemFieldValue: { projectV2Item: { id: item.id } } });
}

falha(`peso-gh-falso: operação fora da superfície do github.mjs: ${operacao}`, 3);
