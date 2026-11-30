// A régua do peso por card (card #96): funções puras, sem rede e sem disco. Quem fala com o GitHub é
// `github.mjs`; quem orquestra é `peso.mjs`.
//
// Entra: lista de arquivos `{ repo, caminho, tipo }` (tipo = `changeType` do GraphQL) e o arquivo de regras
// (`carregarRegras`). Sai: dimensões 0..2 (superfície, regra, dados, risco), a soma e o peso 1/2/3/5/8.
// O que cada classe de caminho é (ignorados, camadas, regra de negócio…) vem inteiro do arquivo de regras;
// aqui só há as fórmulas. Erro de regra é `ErroDeUso` (código 2) e cita o caminho da chave, nunca o valor.
//
// Exporta tudo para `scripts/peso-teste.mjs`.

export class ErroDeUso extends Error {
  codigo = 2;
}

const CHAVES_DO_TOPO = ["versao", "ignorar", "prs", "bug", "camadas", "regraDeNegocio", "migracao", "leituraDeDado", "risco", "repoDosCards"];

// --- arquivo de regras -----------------------------------------------------------------------------

function regex(valor, caminho) {
  if (typeof valor !== "string") throw new ErroDeUso(`regras: ${caminho}: deve ser texto`);
  try {
    return new RegExp(valor, "i");
  } catch {
    throw new ErroDeUso(`regras: ${caminho}: regex inválida`);
  }
}

function listaDeRegex(valor, caminho) {
  if (!Array.isArray(valor)) throw new ErroDeUso(`regras: ${caminho}: deve ser lista`);
  return valor.map((v, i) => regex(v, `${caminho}[${i}]`));
}

function listaDeTextos(valor, caminho) {
  if (!Array.isArray(valor) || valor.some((v) => typeof v !== "string")) {
    throw new ErroDeUso(`regras: ${caminho}: deve ser lista de textos`);
  }
  return valor;
}

function objeto(valor, caminho) {
  if (valor === null || typeof valor !== "object" || Array.isArray(valor)) {
    throw new ErroDeUso(`regras: ${caminho}: deve ser objeto`);
  }
  return valor;
}

function obrigatoria(regras, chave) {
  if (!(chave in regras)) throw new ErroDeUso(`regras: ${chave}: obrigatória`);
  return regras[chave];
}

function casador(valor, caminho) {
  const c = objeto(valor, caminho);
  const repos = c.repos === undefined ? null : new Set(listaDeTextos(c.repos, `${caminho}.repos`).map((r) => r.toLowerCase()));
  const cam = c.caminho === undefined ? null : regex(c.caminho, `${caminho}.caminho`);
  const exceto = c.exceto === undefined ? null : regex(c.exceto, `${caminho}.exceto`);
  if (!repos && !cam) throw new ErroDeUso(`regras: ${caminho}: casador sem repos nem caminho`);
  return { repos, caminho: cam, exceto };
}

function listaDeCasadores(valor, caminho) {
  if (!Array.isArray(valor)) throw new ErroDeUso(`regras: ${caminho}: deve ser lista`);
  return valor.map((v, i) => casador(v, `${caminho}[${i}]`));
}

// `repoDosCards`: repo da PR (minúsculas) → repo dos cards. A mensagem não cita chave nem valor: são nomes de repo.
function mapaDeRepos(valor) {
  const falha = () => new ErroDeUso("regras: repoDosCards: deve ser objeto de nome de repo para nome de repo");
  if (valor === undefined) return new Map();
  if (valor === null || typeof valor !== "object" || Array.isArray(valor)) throw falha();
  const mapa = new Map();
  for (const [de, para] of Object.entries(valor)) {
    if (!/^[\w.-]+$/.test(de) || typeof para !== "string" || !/^[\w.-]+$/.test(para)) throw falha();
    const chave = de.toLowerCase();
    if (mapa.has(chave)) throw falha();
    mapa.set(chave, para);
  }
  return mapa;
}

export function carregarRegras(texto) {
  let bruto;
  try {
    bruto = JSON.parse(texto);
  } catch {
    throw new ErroDeUso("regras: JSON inválido");
  }
  const r = objeto(bruto, "raiz");
  for (const chave of Object.keys(r)) {
    if (!CHAVES_DO_TOPO.includes(chave)) throw new ErroDeUso(`regras: chave desconhecida: ${chave}`);
  }
  if (r.versao !== 1) throw new ErroDeUso("regras: versao: só 1 é aceito");

  const prsBruto = r.prs === undefined ? {} : objeto(r.prs, "prs");
  const prs = {
    bases: prsBruto.bases === undefined ? null : listaDeTextos(prsBruto.bases, "prs.bases"),
    ignorarHead: prsBruto.ignorarHead === undefined ? [] : listaDeRegex(prsBruto.ignorarHead, "prs.ignorarHead"),
    ignorarBots: prsBruto.ignorarBots === undefined ? true : prsBruto.ignorarBots,
  };
  if (typeof prs.ignorarBots !== "boolean") throw new ErroDeUso("regras: prs.ignorarBots: deve ser booleano");

  const bugBruto = objeto(obrigatoria(r, "bug"), "bug");
  for (const k of ["campo", "opcao"]) {
    if (typeof bugBruto[k] !== "string" || bugBruto[k] === "") throw new ErroDeUso(`regras: bug.${k}: deve ser texto`);
  }

  const camadasBruto = obrigatoria(r, "camadas");
  if (!Array.isArray(camadasBruto)) throw new ErroDeUso("regras: camadas: deve ser lista");
  const camadas = camadasBruto.map((v, i) => {
    const caminho = `camadas[${i}]`;
    const c = objeto(v, caminho);
    if (typeof c.nome !== "string" || c.nome === "") throw new ErroDeUso(`regras: ${caminho}.nome: deve ser texto`);
    return { nome: c.nome, casador: casador(c, caminho) };
  });

  return {
    versao: 1,
    ignorar: listaDeRegex(obrigatoria(r, "ignorar"), "ignorar"),
    prs,
    bug: { campo: bugBruto.campo, opcao: bugBruto.opcao },
    camadas,
    regraDeNegocio: listaDeCasadores(obrigatoria(r, "regraDeNegocio"), "regraDeNegocio"),
    migracao: listaDeCasadores(obrigatoria(r, "migracao"), "migracao"),
    leituraDeDado: listaDeCasadores(obrigatoria(r, "leituraDeDado"), "leituraDeDado"),
    risco: listaDeCasadores(obrigatoria(r, "risco"), "risco"),
    repoDosCards: mapaDeRepos(r.repoDosCards),
  };
}

// --- a régua -----------------------------------------------------------------------------------------

function casa(c, arquivo) {
  if (c.repos && !c.repos.has(arquivo.repo.toLowerCase())) return false;
  if (c.caminho && !c.caminho.test(arquivo.caminho)) return false;
  if (c.exceto && c.exceto.test(arquivo.caminho)) return false;
  return true;
}

const daClasse = (lista, arquivo) => lista.some((c) => casa(c, arquivo));

export function ignorado(caminho, regras) {
  return regras.ignorar.some((re) => re.test(caminho));
}

function camadaDe(arquivo, regras) {
  const camada = regras.camadas.find((c) => casa(c.casador, arquivo));
  return camada ? camada.nome.replaceAll("{repo}", arquivo.repo) : null;
}

export function dimensoes(arquivos, regras) {
  const uteis = arquivos.filter((a) => !ignorado(a.caminho, regras));

  const camadas = new Set(uteis.map((a) => camadaDe(a, regras)).filter((c) => c !== null));
  const repos = new Set(uteis.map((a) => a.repo));
  const superficie = camadas.size >= 3 || repos.size > 1 ? 2 : camadas.size === 2 ? 1 : 0;

  const deRegra = uteis.filter((a) => daClasse(regras.regraDeNegocio, a));
  const regra = deRegra.some((a) => a.tipo === "ADDED") ? 2 : deRegra.length > 0 ? 1 : 0;

  const dados = uteis.some((a) => daClasse(regras.migracao, a)) ? 2 : uteis.some((a) => daClasse(regras.leituraDeDado, a)) ? 1 : 0;

  const temRisco = uteis.some((a) => daClasse(regras.risco, a));
  const risco = temRisco && dados === 2 ? 2 : temRisco ? 1 : 0;

  return { superficie, regra, dados, risco };
}

export function escala(soma) {
  if (soma <= 1) return 1;
  if (soma === 2) return 2;
  if (soma <= 4) return 3;
  if (soma <= 6) return 5;
  return 8;
}

export const somaDe = (d) => d.superficie + d.regra + d.dados + d.risco;

export function pesoDe(arquivos, regras) {
  const d = dimensoes(arquivos, regras);
  const soma = somaDe(d);
  return { dimensoes: d, soma, peso: escala(soma) };
}

// Mesmo `repo`+`caminho` uma vez só, `ADDED` vencendo (previsto da spec e entregue do card).
export function uniaoDeArquivos(arquivos) {
  const porChave = new Map();
  for (const a of arquivos) {
    const chave = `${a.repo}\u0000${a.caminho}`;
    const atual = porChave.get(chave);
    if (!atual || (a.tipo === "ADDED" && atual.tipo !== "ADDED")) porChave.set(chave, { repo: a.repo, caminho: a.caminho, tipo: a.tipo });
  }
  return [...porChave.values()];
}

// --- previsto: a spec do G2 ----------------------------------------------------------------------------

function secao(corpo, titulo) {
  const linhas = corpo.split("\n");
  const inicio = linhas.findIndex((l) => l.trimEnd() === `## ${titulo}`);
  if (inicio < 0) return null;
  let fim = linhas.length;
  for (let i = inicio + 1; i < linhas.length; i++) {
    if (/^## /.test(linhas[i])) {
      fim = i;
      break;
    }
  }
  return linhas.slice(inicio + 1, fim);
}

const trechos = (texto) => [...texto.matchAll(/`([^`]+)`/g)].map((m) => m[1]);

function reposDaSpec(corpo) {
  const linhas = secao(corpo, "Execution") ?? [];
  const linha = linhas.find((l) => /^\s*-\s*Repo:/.test(l));
  if (!linha) return [];
  const repos = [];
  for (const t of trechos(linha)) {
    const m = /^([\w.-]+)\/([\w.-]+)$/.exec(t);
    if (m) repos.push(m[2]);
  }
  return repos;
}

function comoCaminho(trecho) {
  const t = trecho.replace(/:\d+(?:-\d+)?$/, "");
  if (/\s/.test(t) || t.startsWith("-")) return null;
  return t.includes("/") || /\.[A-Za-z0-9]+$/.test(t) ? t : null;
}

function tipoDaMudanca(resto) {
  if (/\b(nov[oa]s?|criad[oa]s?|new|added)\b/i.test(resto)) return "ADDED";
  if (/\b(removid[oa]s?|apagad[oa]s?|deleted|removed)\b/i.test(resto)) return "DELETED";
  return "MODIFIED";
}

export function arquivosDaSpec(corpo, repoDoCard) {
  const linhas = secao(corpo, "File Change Summary");
  if (!linhas) return [];
  const repos = reposDaSpec(corpo);
  if (repos.length === 0) repos.push(repoDoCard);

  const cabecalhos = new Set();
  linhas.forEach((l, i) => {
    if (/^\|[\s:|-]+\|?\s*$/.test(l.trim())) cabecalhos.add(i - 1);
  });

  const achados = [];
  linhas.forEach((linha, i) => {
    let candidatos;
    let resto;
    if (linha.trimStart().startsWith("|")) {
      if (cabecalhos.has(i) || /^\|[\s:|-]+\|?\s*$/.test(linha.trim())) return;
      const [primeira, ...demais] = linha.trim().replace(/^\|/, "").replace(/\|$/, "").split("|");
      candidatos = trechos(primeira);
      resto = demais.join("|");
    } else if (/^\s*[-*]\s+/.test(linha)) {
      const texto = linha.replace(/^\s*[-*]\s+/, "");
      const corte = /\s[—–-]\s/.exec(texto);
      const antes = corte ? texto.slice(0, corte.index) : texto;
      candidatos = corte ? trechos(antes) : trechos(antes).slice(0, 1);
      resto = corte ? texto.slice(corte.index + corte[0].length) : "";
    } else {
      return;
    }
    const tipo = tipoDaMudanca(resto);
    for (const t of candidatos) {
      let caminho = comoCaminho(t);
      if (caminho === null) continue;
      let repo = repos[0];
      if (repos.length > 1) {
        const [primeiro, ...cauda] = caminho.split("/");
        const dono = repos.find((r) => r.toLowerCase() === primeiro.toLowerCase());
        if (dono && cauda.length > 0) {
          repo = dono;
          caminho = cauda.join("/");
        }
      }
      achados.push({ repo, caminho, tipo });
    }
  });
  return uniaoDeArquivos(achados);
}

// `comentario`: `{ body, createdAt, lastEditedAt, edicoes? }`; `edicoes` são os nós de `userContentEdits`
// (`{ editedAt, deletedAt, diff }`), lidos só quando o comentário foi editado. Devolve o texto da primeira
// versão ou `null` quando não há versão legível (quem chama distingue `semHistorico` por `lastEditedAt`).
export function primeiraVersao(comentario) {
  if (!comentario.lastEditedAt) return comentario.body;
  const criado = Date.parse(comentario.createdAt);
  const no = (comentario.edicoes ?? []).find((e) => Date.parse(e.editedAt) === criado && !e.deletedAt && e.diff);
  return no ? no.diff : null;
}

// --- patch, card da PR, crédito, semana ----------------------------------------------------------------

// Números de linha do lado antigo de cada `-` de um patch unificado.
export function linhasAntigas(patch) {
  const achadas = [];
  let antigo = 0;
  let dentro = false;
  for (const linha of patch.split("\n")) {
    const cab = /^@@ -(\d+)(?:,\d+)? \+\d+(?:,\d+)? @@/.exec(linha);
    if (cab) {
      antigo = Number(cab[1]);
      dentro = true;
      continue;
    }
    if (!dentro || linha === "" || linha.startsWith("\\")) continue;
    if (linha.startsWith("-")) achadas.push(antigo++);
    else if (linha.startsWith(" ")) antigo++;
  }
  return achadas;
}

const REGEX_CARD = /\bcard\b\W{0,4}(?:https:\/\/github\.com\/([\w.-]+)\/([\w.-]+)\/issues\/(\d+)|(?:([\w.-]+)\/)?([\w.-]+)?#(\d+))/i;

// `pr`: `{ number, body, headRefName, repo, owner }` (ou `repository{name owner{login}}` do GraphQL);
// `dono` é o dono usado quando a PR não o traz. `repoDosCards` (repo da PR em minúsculas → repo dos cards)
// vale para `#n` sem repo e para o número da branch; card citado com repo explícito nunca é reescrito.
// Devolve `{ chave, avulso, owner, repo, numero, traduzido }`.
export function cardDaPr(pr, dono, repoDosCards = new Map()) {
  const repoDaPr = pr.repo ?? pr.repository?.name;
  const donoDaPr = pr.owner ?? pr.repository?.owner?.login ?? dono;
  const repoDoCard = repoDosCards.get(String(repoDaPr).toLowerCase()) ?? repoDaPr;
  const traduzido = String(repoDoCard).toLowerCase() !== String(repoDaPr).toLowerCase();
  const ligar = (owner, repo, numero, trad = false) => ({
    chave: `${owner}/${repo}#${numero}`.toLowerCase(),
    avulso: false,
    owner,
    repo,
    numero: Number(numero),
    traduzido: trad,
  });
  const m = REGEX_CARD.exec(pr.body ?? "");
  if (m) {
    if (m[3]) return ligar(m[1], m[2], m[3]);
    if (m[5]) return ligar(m[4] ?? donoDaPr, m[5], m[6]);
    return ligar(m[4] ?? donoDaPr, repoDoCard, m[6], traduzido);
  }
  const b = /^[a-z]+\/(\d+)/i.exec(pr.headRefName ?? "");
  if (b) return ligar(donoDaPr, repoDoCard, b[1], traduzido);
  return { chave: `${donoDaPr}/${repoDaPr}!pr${pr.number}`.toLowerCase(), avulso: true, owner: donoDaPr, repo: repoDaPr, numero: pr.number, traduzido: false };
}

// Card que o comentário `gm:spec-ref` aponta (link de issue, depois `#n`), para ler o `gm:spec` de lá.
// `card`: `{ owner, repo, numero }`, o dono do comentário; completa dono e repo da referência curta (sem
// `repoDosCards`: o comentário mora na issue). Devolve `{ owner, repo, numero, chave }` ou `null` (nada achado
// ou o próprio card).
export function refDaSpec(corpo, card) {
  const ligar = (owner, repo, numero) => ({ owner, repo, numero: Number(numero), chave: `${owner}/${repo}#${numero}`.toLowerCase() });
  const texto = corpo ?? "";
  const link = /https:\/\/github\.com\/([\w.-]+)\/([\w.-]+)\/issues\/(\d+)/.exec(texto);
  let achado = null;
  if (link) {
    achado = ligar(link[1], link[2], link[3]);
  } else {
    const curta = /(?:([\w.-]+)\/)?([\w.-]+)?#(\d+)\b/.exec(texto);
    if (curta) achado = ligar(curta[1] ?? card.owner, curta[2] ?? card.repo, curta[3]);
  }
  if (!achado) return null;
  return achado.chave === `${card.owner}/${card.repo}#${card.numero}`.toLowerCase() ? null : achado;
}

// Parte de cada PR do card: `oficial × k / Σk`, com `k = soma das dimensões da PR + 1`.
// `prs`: `[{ arquivos, … }]`. Devolve `[{ pr, k, parte }]` na mesma ordem.
export function dividirCredito(peso, prs, regras) {
  const ks = prs.map((pr) => somaDe(dimensoes(pr.arquivos, regras)) + 1);
  const total = ks.reduce((a, b) => a + b, 0);
  return prs.map((pr, i) => ({ pr, k: ks[i], parte: (peso * ks[i]) / total }));
}

// Segunda-feira UTC da data, `AAAA-MM-DD`.
export function semanaDe(dataIso) {
  const d = new Date(Date.parse(dataIso));
  d.setUTCHours(0, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}
