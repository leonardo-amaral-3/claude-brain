#!/usr/bin/env node
// A ata de decisões do card (#174, R5): um único comentário `<!-- gm:ata -->`, de autor permitido, criado uma
// vez, fixado (melhor-esforço) e editado no lugar a cada decisão da frente.
//
// Uso:
//   node lib/ata.mjs --card <owner>/<repo>#<n> (--relato <arquivo> | --item <arquivo.json>) [--cwd <dir>]
//
// `--relato` lê um relato do `relator.mjs` (versão 1) e gera os itens dele: o item do artefato e um item por
// decisão que não é consenso-aplicar (e toda escolha de produto). `--item` recebe um item avulso (a decisão
// que a sessão tomou pela regra da skill: `fechamento: sessao`) ou uma lista deles.
//
// Saída: uma linha JSON `{ok, comentario, url, itens, novos, atualizados, fixado, aviso}`. Códigos:
//   0 publicado · 1 não publicou (gh falhou, ata cheia, segredo, trava ocupada) · 2 uso (arquivo ilegível,
//   item fora do formato, card fora do formato).
// Item que passou pela validação e pela trava de tamanho fica no diário local
// (`<git-common-dir>/esteira/ata/<owner>__<repo>__<n>.jsonl`) antes do POST/PATCH: uma falha de rede não o
// perde, e a chamada seguinte o publica. Item ruim (formato, segredo, ata cheia) nunca entra no diário.
//
// `fixado` é `true|false` quando esta chamada criou a ata (e tentou fixá-la) e `null` quando só a editou
// (o PATCH não mexe no pino).
//
// Ambiente dos testes: o `gh` é o primeiro do PATH (o falso dos testes, `scripts/gh-falso.mjs`);
// `BRAIN_ATA_ESPERA_MS` troca os 30 s de espera pela trava.
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { appendFileSync, closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, statSync, unlinkSync, utimesSync, writeSync } from "node:fs";
import { hostname, tmpdir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { escanearEnvelope } from "../painel.mjs";
import { autoresDaConfig, lerConfig } from "./portao-config.mjs";
import { caminhosDeMaquina, semCaminhos } from "./sem-caminho.mjs";
import { autoresPermitidos, comentarioPermitido } from "./tratamento.mjs";

export const MARCADOR = "<!-- gm:ata -->";
export const MARCADOR_DUPLICADA = "<!-- gm:ata-duplicada -->";
export const LIMITE_ATA = 60_000;
export const TIMEOUT_GH_MS = 30_000;
export const ESPERA_TRAVA_MS = 30_000;
export const TRAVA_VELHA_MS = 600_000;
export const ETAPAS = ["spec", "plano", "implementar", "entregar", "qa", "spec-feature", "spec-correcao", "codigo", "sob-demanda"];
export const FECHAMENTOS = ["consenso", "segunda-rodada", "relator", "sessao", "aguarda-humano"];
const ID_ITEM = /^[A-Za-z0-9:/._-]{1,160}$/;
const DATA = /^\d{4}-\d{2}-\d{2}$/;
const ZW = "​";
const MAX_ACHADOS_NO_ARTEFATO = 20;

export class ErroDeUso extends Error {}
export class ErroDePublicacao extends Error {
  constructor(mensagem, aviso = null) {
    super(mensagem);
    this.aviso = aviso;
  }
}

// ---------------------------------------------------------------------------------------------
// Card
// ---------------------------------------------------------------------------------------------

export function lerCardAta(texto) {
  const m = /^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)#([1-9][0-9]*)$/.exec(texto || "");
  if (!m) throw new ErroDeUso(`--card deve ser <owner>/<repo>#<n>, veio "${texto}"`);
  return { owner: m[1], repo: m[2], numero: Number(m[3]), texto };
}

// ---------------------------------------------------------------------------------------------
// Limpeza e scanner (§2.2)
// ---------------------------------------------------------------------------------------------

/** Corta em `max` caracteres (pontos de código), com `…` no fim. Acima do teto não é erro. */
export function cortar(texto, max) {
  const cps = Array.from(String(texto));
  return cps.length <= max ? cps.join("") : cps.slice(0, max - 1).join("") + "…";
}

/**
 * Neutraliza o que faria o texto agir no card: marcador de comentário, quebra de linha, menção, referência
 * cruzada a outro repo, tag HTML (`<img src="//host">`, `<a href>`: o `<` de abertura ganha U+200B e deixa de
 * ser tag), imagem e link externo. `repoDoCard` é `<owner>/<repo>`.
 */
export function limparTexto(texto, repoDoCard) {
  let t = String(texto ?? "").replace(/\r?\n|\r/g, " ");
  for (let antes = null; antes !== t; ) {
    antes = t;
    t = t.replace(/<!--/g, "<!—").replace(/-->/g, "—>");
  }
  t = t.replace(/<(?=[A-Za-z\/!?])/g, `<${ZW}`);
  t = t.replace(/@(?=[A-Za-z0-9-])/g, `@${ZW}`);
  const proprio = String(repoDoCard || "").toLowerCase();
  t = t.replace(/([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)#(?=\d)/g, (tudo, repo) => (repo.toLowerCase() === proprio ? tudo : `${repo}#${ZW}`));
  t = t.replace(/!\[/g, `!${ZW}[`);
  t = t.replace(/\b([A-Za-z][A-Za-z0-9+.-]*):\/\/([^\s/?#]*)/g, (tudo, esquema, autoridade) => {
    const host = autoridade.replace(/^[^@]*@/, "").replace(/:\d*$/, "").toLowerCase();
    return host === "github.com" || host === "www.github.com" ? tudo : `${esquema}://${ZW}${autoridade}`;
  });
  return t;
}

/** Padrões genéricos de identificador pessoal: nenhum termo de domínio (o repo é público). */
export const REGRAS_IDENTIFICADOR = [
  ["identificador-11-digitos", /(?<!\d)\d(?:[.\-/ ]?\d){10,}(?!\d)/],
  ["email", /[A-Za-z0-9._%+-]+@​?[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/],
  ["telefone", /(?:\+55\s?)?(?:\(\d{2}\)\s?|\b\d{2}[\s-])9?\d{4}[\s-]\d{4}\b/],
];

// O que a própria esteira escreve e tem dígitos em sequência: o id de rodada do painel
// (`<etapa>-<sha12>-<AAAAMMDDTHHMMSS>`, o sha pode terminar em dígitos) e o link de comentário do GitHub
// (`#issuecomment-<id>`). Saem do texto só para os padrões de identificador; o de segredo vê tudo. Do GitHub,
// só as formas que a esteira escreve (issue, PR e comentário, sem query string nem caminho a mais): o resto da
// URL fica no texto e passa pelos padrões.
const ESTRUTURA_DA_ESTEIRA = [
  /\b[a-z]+(?:-[a-z]+)*-[0-9a-f]{12}-\d{8}T\d{6}\b/g,
  /https:\/\/(?:www\.)?github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/(?:issues|pull)\/\d+(?:#issuecomment-\d+)?(?![\w?&=#/%])/g,
];

/** Os nomes das regras que casaram (segredo ou identificador). Nunca o trecho. */
export function escanearAta(texto, env = process.env) {
  const nomes = escanearEnvelope(texto, env);
  const semEstrutura = ESTRUTURA_DA_ESTEIRA.reduce((t, re) => t.replace(re, " "), String(texto));
  for (const [nome, re] of REGRAS_IDENTIFICADOR) if (re.test(semEstrutura)) nomes.push(nome);
  return nomes;
}

// ---------------------------------------------------------------------------------------------
// Itens (§2.1)
// ---------------------------------------------------------------------------------------------

const ehTexto = (v) => typeof v === "string";
const hoje = () => new Date().toISOString().slice(0, 10);

/**
 * Valida um item no formato do §2.1 e devolve a versão limpa (textos limpos e cortados). Lança `ErroDeUso`
 * com o motivo quando o item está fora do formato.
 */
export function validarItem(bruto, repoDoCard) {
  const erro = (m) => {
    throw new ErroDeUso(`item ${bruto && ehTexto(bruto.id) ? bruto.id : "(sem id)"}: ${m}`);
  };
  if (!bruto || typeof bruto !== "object" || Array.isArray(bruto)) erro("não é um objeto");
  if (!ehTexto(bruto.id) || !ID_ITEM.test(bruto.id)) erro("id fora do formato [A-Za-z0-9:/._-]{1,160}");
  if (!ETAPAS.includes(bruto.etapa)) erro(`etapa deve ser uma de ${ETAPAS.join(", ")}`);
  for (const campo of ["tema", "decisao", "porque", "descartado"]) {
    if (!ehTexto(bruto[campo]) || bruto[campo].trim() === "") erro(`${campo} ausente`);
  }
  if (!FECHAMENTOS.includes(bruto.fechamento)) erro(`fechamento deve ser um de ${FECHAMENTOS.join(", ")}`);
  const votos = bruto.votos ?? [];
  if (!Array.isArray(votos) || votos.some((v) => !v || !ehTexto(v.papel) || !ehTexto(v.voto) || v.papel === "" || v.voto === "")) erro("votos deve ser uma lista de {papel, voto}");
  const vencido = bruto.voto_vencido ?? [];
  if (!Array.isArray(vencido) || vencido.some((v) => !v || !ehTexto(v.papel) || !ehTexto(v.argumento))) erro("voto_vencido deve ser uma lista de {papel, argumento}");
  const refs = bruto.refs ?? [];
  if (!Array.isArray(refs) || refs.some((r) => !ehTexto(r))) erro("refs deve ser uma lista de textos");
  if (bruto.fechamento === "sessao") {
    if (votos.length !== 0) erro("fechamento sessao exige votos: []");
    if (!ehTexto(bruto.regra) || bruto.regra.trim() === "") erro("fechamento sessao exige regra");
  } else if (votos.length === 0) erro(`fechamento ${bruto.fechamento} exige votos`);
  const data = bruto.data ?? hoje();
  if (!ehTexto(data) || !DATA.test(data)) erro("data deve ser AAAA-MM-DD");

  const L = (texto, max) => cortar(limparTexto(texto, repoDoCard), max);
  return {
    id: bruto.id,
    etapa: bruto.etapa,
    tema: L(bruto.tema, 120),
    decisao: L(bruto.decisao, 800),
    porque: L(bruto.porque, 800),
    descartado: L(bruto.descartado, 800),
    fechamento: bruto.fechamento,
    votos: votos.map((v) => ({ papel: L(v.papel, 60), voto: L(v.voto, 120) })),
    voto_vencido: vencido.map((v) => ({ papel: L(v.papel, 60), argumento: L(v.argumento, 400) })),
    regra: bruto.fechamento === "sessao" ? L(bruto.regra, 200) : null,
    refs: refs.map((r) => L(r, 200)),
    data,
  };
}

/** `<rodada>/<papel>-<k>` → `<papel>-<k>`. */
const nomeCurto = (achadoId) => String(achadoId).split("/").at(-1);
const severidadeDoVoto = (voto) => /levantou \((alta|media|baixa)\)/.exec(voto ?? "")?.[1] ?? null;
const sha12 = (texto) => createHash("sha256").update(String(texto)).digest("hex").slice(0, 12);
const ehSha256 = (texto) => /^[0-9a-f]{64}$/i.test(String(texto ?? ""));

/**
 * O trecho do pedido na forma que a regra de origem (§1, "Onde o trecho do pedido pode aparecer") deixa
 * publicar: literal só de `card` (ou `pai` do mesmo repo, que o relato grava literal); do argumento do
 * despacho ou de pai de outro repo, só o sha.
 */
export function trechoPublicavel(decisao) {
  const origem = decisao?.origem_trecho ?? null;
  const trecho = decisao?.trecho_pedido;
  const sha = decisao?.trecho_pedido_sha256;
  if ((origem === "card" || origem === "pai") && ehTexto(trecho) && trecho !== "" && !ehSha256(trecho)) {
    return `trecho do ${origem === "card" ? "card" : "card pai"}: "${trecho}"`;
  }
  const base = ehTexto(sha) && sha !== "" ? sha.slice(0, 12) : ehTexto(trecho) && trecho !== "" ? (ehSha256(trecho) ? trecho.slice(0, 12) : sha12(trecho)) : null;
  if (base === null) return null;
  return origem === "pai" ? `trecho do card pai de outro repo (privado) · sha256 ${base}` : `trecho do argumento do despacho (privado) · sha256 ${base}`;
}

const TEXTO_DECISAO = { aplicar: "aplicar", "nao-aplicar": "não aplicar" };

/**
 * Os itens de um relato (versão 1): 1 item do artefato (`<rodada>/artefato`) e 1 item por decisão que não é
 * consenso-aplicar (todo ponto, todo `nao-aplicar`, toda `escolha_de_produto`, toda que contradiz o pedido).
 * Devolve itens brutos (antes de `validarItem`).
 */
export function itensDoRelato(relato) {
  if (!relato || relato.versao !== 1) throw new ErroDeUso("relato fora do formato: versao deve ser 1");
  if (!ehTexto(relato.rodada) || !ID_ITEM.test(`${relato.rodada}/artefato`)) throw new ErroDeUso("relato fora do formato: rodada");
  if (!ehTexto(relato.etapa) || !ETAPAS.includes(relato.etapa)) throw new ErroDeUso("relato fora do formato: etapa");
  if (!relato.artefato || typeof relato.artefato !== "object") throw new ErroDeUso("relato fora do formato: artefato");
  const decisoes = Array.isArray(relato.decisoes) ? relato.decisoes : [];
  const pontos = new Map((Array.isArray(relato.pontos) ? relato.pontos : []).map((p) => [p?.id, p]));
  const papeis = Array.isArray(relato.papeis) ? relato.papeis : [];
  const data = ehTexto(relato.gravado_em) && DATA.test(relato.gravado_em.slice(0, 10)) ? relato.gravado_em.slice(0, 10) : hoje();
  const refRodada = `rodada \`${relato.rodada}\``;
  const tema = ehTexto(relato.tema) && relato.tema.trim() !== "" ? relato.tema : relato.artefato.tema;

  const achadosDe = (d) =>
    (Array.isArray(d.achados) ? d.achados : []).map((id) => {
      const papel = nomeCurto(id).replace(/-\d+$/, "");
      const sev = severidadeDoVoto((d.votos || []).find((v) => v?.papel === papel)?.voto);
      return sev ? `${nomeCurto(id)} (${sev})` : nomeCurto(id);
    });
  const ehConsensoAplicar = (d) => d.fechamento === "consenso" && d.decisao === "aplicar" && !d.ponto && !d.contradiz_pedido && !d.escolha_de_produto;

  // O item do artefato: os achados aplicados por consenso, só `papel-k (severidade)` (o título veio de um
  // papel que roda com o brain e não vai para a ata).
  const aplicados = decisoes.filter((d) => d.fechamento === "consenso" && d.decisao === "aplicar").flatMap(achadosDe);
  const aprovado = relato.artefato.aprovado !== false;
  let decisaoArtefato = aprovado ? "Aprovado pela equipe" : "Recusado pela equipe";
  if (aplicados.length > 0) {
    const lista = aplicados.slice(0, MAX_ACHADOS_NO_ARTEFATO).join(", ");
    const resto = aplicados.length - MAX_ACHADOS_NO_ARTEFATO;
    decisaoArtefato += `; aplicados por consenso: ${lista}${resto > 0 ? ` e mais ${resto}` : ""}`;
  }
  let porqueArtefato = ehTexto(relato.artefato.porque) && relato.artefato.porque.trim() !== "" ? relato.artefato.porque : "—";
  const falsas = Array.isArray(relato.divergencias_falsas) ? relato.divergencias_falsas : [];
  if (falsas.length > 0) {
    porqueArtefato += ` Divergências do painel fechadas por consenso: ${falsas.map((f) => `${nomeCurto(f?.achado_id)}: ${f?.porque ?? "—"}`).join("; ")}.`;
  }
  const p0 = decisoes.find((d) => d.ponto && pontos.get(d.ponto)?.sobre_emenda);
  const votosArtefato = Array.isArray(relato.artefato.votos) && relato.artefato.votos.length > 0 ? relato.artefato.votos : papeis.map((papel) => ({ papel, voto: "aprova" }));
  const itens = [
    {
      id: `${relato.rodada}/artefato`,
      etapa: relato.etapa,
      tema,
      decisao: decisaoArtefato,
      porque: porqueArtefato,
      descartado: ehTexto(relato.artefato.descartado) && relato.artefato.descartado.trim() !== "" ? relato.artefato.descartado : "—",
      fechamento: p0 ? p0.fechamento : "consenso",
      votos: votosArtefato,
      voto_vencido: p0 ? p0.voto_vencido || [] : [],
      refs: [refRodada],
      data,
    },
  ];

  for (const d of decisoes) {
    if (ehConsensoAplicar(d)) continue;
    if (!ehTexto(d.id)) throw new ErroDeUso("relato fora do formato: decisão sem id");
    const ponto = d.ponto ? pontos.get(d.ponto) : null;
    const achados = achadosDe(d);
    let decisao = `${ponto?.questao ? `${ponto.questao} → ` : ""}${TEXTO_DECISAO[d.decisao] ?? d.decisao}`;
    if (achados.length > 0) decisao += ` (${achados.join(", ")})`;
    if (d.escolha_de_produto) decisao = `Escolha de produto: ${decisao}`;
    let porque = ehTexto(d.porque) && d.porque.trim() !== "" ? d.porque : "—";
    const contradiz = d.contradiz_pedido === true;
    if (contradiz) {
      const trecho = trechoPublicavel(d);
      porque += trecho ? ` Contradiz o pedido — ${trecho}.` : " Contradiz o pedido: os critérios de aceite deixaram de bater com a âncora.";
    }
    const votos = Array.isArray(d.votos) && d.votos.length > 0 ? d.votos : papeis.map((papel) => ({ papel, voto: "sem-objecao" }));
    itens.push({
      id: d.id,
      etapa: relato.etapa,
      tema: ehTexto(d.tema) && d.tema.trim() !== "" ? d.tema : tema,
      decisao,
      porque,
      descartado: ehTexto(d.descartado) && d.descartado.trim() !== "" ? d.descartado : "—",
      fechamento: contradiz ? "aguarda-humano" : d.fechamento,
      votos,
      voto_vencido: Array.isArray(d.voto_vencido) ? d.voto_vencido : [],
      refs: [refRodada, ...(ponto ? [`ponto ${d.ponto}`] : [])],
      data,
    });
  }
  return itens;
}

// ---------------------------------------------------------------------------------------------
// Render (§2.2)
// ---------------------------------------------------------------------------------------------

export function cabecalho(numero, decisoesAntes = 0) {
  const linhas = [
    MARCADOR,
    `## 📜 Ata de decisões · #${numero}`,
    "",
    "Decisões desta frente, tomadas pela equipe de papéis e fechadas pelo Relator. **Esta ata é a fonte**: um comentário `gm:decisao` posterior repete uma decisão que já está aqui. Editada no lugar a cada decisão; o humano só é chamado para release na `main`, ação irreversível ou que sai da máquina, e decisão que contradiz o pedido dele.",
  ];
  if (decisoesAntes > 0) {
    linhas.push(`Antes desta ata, ${decisoesAntes} ${decisoesAntes === 1 ? "decisão foi publicada" : "decisões foram publicadas"} neste card como ${decisoesAntes === 1 ? "comentário" : "comentários"} \`gm:decisao\`; ficam como estão.`);
  }
  return linhas.join("\n");
}

/** A linha **Votos**: quem levantou ou votou, nominalmente; o silêncio, contado à parte. */
export function linhaDeVotos(item) {
  if (item.fechamento === "sessao") return `sem rodada — decidido pela sessão pela regra de ${item.regra}`;
  const nominais = item.votos.filter((v) => v.voto !== "sem-objecao").map((v) => `${v.papel}: ${v.voto}`);
  const calados = item.votos.length - nominais.length;
  if (calados > 0) nominais.push(`demais: não levantaram (${calados})`);
  return nominais.join(" · ");
}

export function linhaComoFechou(item) {
  switch (item.fechamento) {
    case "consenso":
      return "consenso";
    case "segunda-rodada":
      return "2ª rodada (unânime)";
    case "relator":
      return item.voto_vencido.length > 0 ? `Relator — voto vencido: ${item.voto_vencido.map((v) => `${v.papel}: "${v.argumento}"`).join("; ")}` : "Relator";
    case "sessao":
      return `sem rodada — decidido pela sessão pela regra de ${item.regra}`;
    case "aguarda-humano":
      return "aguarda o humano: contradiz o pedido";
    default:
      return item.fechamento;
  }
}

/** O bloco de um item limpo, com o `k` dele. */
export function renderizarItem(item, k) {
  return [
    `<!-- gm:ata-item id=${item.id} k=${k} -->`,
    `### D${k} · ${item.tema} — ${item.etapa} · ${item.data}`,
    `**Decisão:** ${item.decisao}`,
    `**Votos:** ${linhaDeVotos(item)}`,
    `**Por quê:** ${item.porque}`,
    `**Descartado:** ${item.descartado}`,
    `**Como fechou:** ${linhaComoFechou(item)}`,
    `**Refs:** ${item.refs.length > 0 ? item.refs.join(" · ") : "—"}`,
    "<!-- /gm:ata-item -->",
  ].join("\n");
}

/**
 * O corpo da ata. `blocos` é a lista `[{id, k, bloco}]` (o texto de um item já publicado é preservado como
 * está, inclusive edição humana), em ordem de `k`.
 */
export function renderizar({ numero, blocos, decisoesAntes = 0 }) {
  const ordenados = [...blocos].sort((a, b) => a.k - b.k);
  return [cabecalho(numero, decisoesAntes), ...ordenados.map((b) => b.bloco)].join("\n\n") + "\n";
}

const RE_BLOCO = /<!-- gm:ata-item id=([A-Za-z0-9:/._-]{1,160}) k=(\d+) -->[\s\S]*?<!-- \/gm:ata-item -->/g;

/** Os blocos `gm:ata-item` completos de um corpo: `[{id, k, bloco}]`, o primeiro de cada id. */
export function lerItens(corpo) {
  const vistos = new Set();
  const itens = [];
  for (const m of String(corpo ?? "").matchAll(RE_BLOCO)) {
    if (vistos.has(m[1])) continue;
    vistos.add(m[1]);
    itens.push({ id: m[1], k: Number(m[2]), bloco: m[0] });
  }
  return itens;
}

/** O corpo é só render de ata: cabeçalho fixo, a linha opcional "Antes desta ata" e blocos completos. */
export function ehSoRender(corpo, numero) {
  const resto = String(corpo ?? "").replace(RE_BLOCO, "");
  const permitidas = new Set(cabecalho(numero).split("\n").map((l) => l.trim()).filter(Boolean));
  return resto
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .every((l) => permitidas.has(l) || /^Antes desta ata, \d+ decis(?:ão foi publicada|ões foram publicadas) neste card como coment(?:ário|ários) `gm:decisao`; ficam como estão\.$/.test(l));
}

// ---------------------------------------------------------------------------------------------
// Mundo: gh, git, trava e diário (§2.3)
// ---------------------------------------------------------------------------------------------

export function ghPadrao(args) {
  const r = spawnSync("gh", args, { encoding: "utf8", timeout: TIMEOUT_GH_MS, maxBuffer: 64 * 1024 * 1024 });
  return { status: r.error ? null : r.status, stdout: r.stdout ?? "", stderr: r.error ? r.error.message : r.stderr ?? "" };
}

export function pastaDaAta(cwd) {
  const r = spawnSync("git", ["-C", cwd, "rev-parse", "--git-common-dir"], { encoding: "utf8" });
  if (r.status !== 0) throw new ErroDeUso(`${cwd} não está num repositório git (a ata guarda diário e trava em <git-common-dir>/esteira/ata)`);
  return join(resolve(cwd, r.stdout.trim()), "esteira", "ata");
}

/** `--paginate` sem `--slurp` concatena os arrays das páginas (`[...][...]`). */
export function lerPaginas(stdout) {
  const t = String(stdout ?? "").trim();
  if (t === "") return [];
  try {
    const v = JSON.parse(t);
    return Array.isArray(v) ? v.flat() : [v];
  } catch {
    return JSON.parse(`[${t.replace(/\]\s*\[/g, "],[")}]`).flat();
  }
}

const dormir = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

function pidVivo(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code !== "ESRCH";
  }
}

/** Trava da frente: `wx`, com `{pid, host, desde}`. Devolve o caminho; ocupada por mais de `esperaMs` → lança. */
export function travar(arquivo, { esperaMs = ESPERA_TRAVA_MS, agora = () => Date.now() } = {}) {
  const limite = agora() + esperaMs;
  for (;;) {
    try {
      const fd = openSync(arquivo, "wx", 0o600);
      writeSync(fd, JSON.stringify({ pid: process.pid, host: hostname(), desde: new Date(agora()).toISOString() }));
      closeSync(fd);
      return arquivo;
    } catch (e) {
      if (e.code !== "EEXIST") throw e;
    }
    if (travaRetomavel(arquivo, agora())) {
      try {
        unlinkSync(arquivo);
      } catch {}
      continue;
    }
    if (agora() >= limite) throw new ErroDePublicacao(`trava ocupada por mais de ${Math.round(esperaMs / 1000)} s: ${arquivo}`);
    dormir(500);
  }
}

/** Retoma só trava do mesmo host cujo pid não existe, ou com mais de 600 s sem renovar. */
export function travaRetomavel(arquivo, agoraMs = Date.now()) {
  let dono = null;
  let mtime = agoraMs;
  try {
    mtime = statSync(arquivo).mtimeMs;
    dono = JSON.parse(readFileSync(arquivo, "utf8"));
  } catch {
    // ilegível (gravação no meio): vale só a idade
  }
  if (agoraMs - mtime > TRAVA_VELHA_MS) return true;
  return Boolean(dono && dono.host === hostname() && Number.isInteger(dono.pid) && !pidVivo(dono.pid));
}

function lerDiario(arquivo) {
  if (!existsSync(arquivo)) return [];
  const itens = [];
  for (const linha of readFileSync(arquivo, "utf8").split("\n")) {
    if (linha.trim() === "") continue;
    try {
      const e = JSON.parse(linha);
      if (e && e.item && ehTexto(e.item.id)) itens.push(e.item);
    } catch {
      // linha cortada por queda no meio da gravação: as outras valem
    }
  }
  return itens;
}

// ---------------------------------------------------------------------------------------------
// Upsert
// ---------------------------------------------------------------------------------------------

const ordemDoComentario = (a, b) => String(a.created_at ?? "").localeCompare(String(b.created_at ?? "")) || Number(a.id) - Number(b.id);

/** Lê os comentários do card, normaliza `author_association` e separa as atas e as decisões permitidas. */
function lerComentarios({ card, gh, autores, renovar }) {
  renovar();
  const r = gh(["api", "--paginate", `repos/${card.owner}/${card.repo}/issues/${card.numero}/comments`]);
  if (r.status !== 0) throw new ErroDePublicacao(`gh falhou ao ler os comentários do card: ${String(r.stderr).trim()}`);
  let todos;
  try {
    todos = lerPaginas(r.stdout);
  } catch {
    throw new ErroDePublicacao("gh devolveu comentários que não são JSON");
  }
  const normalizados = todos
    .filter((c) => c && typeof c === "object")
    .map((c) => ({ ...c, authorAssociation: c.authorAssociation ?? c.author_association }));
  const permitidos = normalizados.filter((c) => comentarioPermitido(c, autores));
  const atas = permitidos.filter((c) => ehTexto(c.body) && c.body.startsWith(MARCADOR)).sort(ordemDoComentario);
  const decisoesAntes = permitidos.filter((c) => ehTexto(c.body) && c.body.includes("<!-- gm:decisao")).length;
  return { atas, decisoesAntes };
}

/**
 * Junta os itens atuais (§2.3 passo 4): os blocos da ata mais antiga (texto preservado), os das duplicadas
 * só-render, e do diário só os ids enviados agora e os que faltam no comentário. `k` novo = maior + 1.
 */
export function juntar({ atas, numero, novos, diario }) {
  const principal = atas[0] ?? null;
  const blocos = principal ? lerItens(principal.body) : [];
  const ids = new Set(blocos.map((b) => b.id));
  const juntadas = [];
  const comTexto = [];
  for (const outra of atas.slice(1)) {
    if (!ehSoRender(outra.body, numero)) {
      comTexto.push(outra);
      continue;
    }
    juntadas.push(outra);
    for (const b of lerItens(outra.body)) {
      if (ids.has(b.id)) continue;
      ids.add(b.id);
      blocos.push({ ...b, k: null });
    }
  }
  const noComentario = new Set(ids);
  // Versão mais recente de cada id do diário, na ordem da primeira entrada.
  // `Map` guarda a ordem da primeira inserção e o valor da última.
  const doDiario = new Map();
  for (const item of diario) doDiario.set(item.id, item);
  const ordemDiario = [...doDiario.keys()];
  const idsNovos = new Set(novos.map((i) => i.id));
  const aplicar = [
    ...ordemDiario.filter((id) => !noComentario.has(id) && !idsNovos.has(id)).map((id) => doDiario.get(id)),
    ...novos,
  ];
  let maior = blocos.reduce((m, b) => (b.k !== null && b.k > m ? b.k : m), 0);
  // Bloco vindo de uma duplicada ganha `k` novo, e o texto dele (marcador e título) é renumerado.
  for (const b of blocos) {
    if (b.k !== null) continue;
    b.k = ++maior;
    b.bloco = b.bloco.replace(/^(<!-- gm:ata-item id=\S+ )k=\d+( -->)/, `$1k=${b.k}$2`).replace(/^(.*\n### )D\d+( · )/, `$1D${b.k}$2`);
  }
  const novosIds = [];
  const atualizados = [];
  for (const item of aplicar) {
    const existente = blocos.find((b) => b.id === item.id);
    if (existente) {
      existente.bloco = renderizarItem(item, existente.k);
      if (noComentario.has(item.id)) atualizados.push(item.id);
      else novosIds.push(item.id);
    } else {
      const k = ++maior;
      blocos.push({ id: item.id, k, bloco: renderizarItem(item, k) });
      novosIds.push(item.id);
    }
  }
  return { principal, blocos, juntadas, comTexto, novos: novosIds, atualizados };
}

function escreverTemp(corpo) {
  const dir = mkdtempSync(join(tmpdir(), "gm-ata-"));
  const arquivo = join(dir, "corpo.md");
  appendFileSync(arquivo, corpo, { mode: 0o600 });
  return { arquivo, limpar: () => rmSync(dir, { recursive: true, force: true }) };
}

function jsonDe(stdout, oQue) {
  try {
    return JSON.parse(String(stdout).trim().split("\n").at(-1));
  } catch {
    throw new ErroDePublicacao(`gh devolveu uma resposta que não é JSON ao ${oQue}`);
  }
}

/**
 * Publica os itens novos (já validados por `validarItem`) na ata do card. `ctx`:
 * `{card, itens, pasta, autores, gh, env, esperaMs}`. Devolve a saída do CLI; lança `ErroDePublicacao`
 * (código 1) quando não publicou.
 */
export function publicar({ card, itens, pasta, autores, gh = ghPadrao, env = process.env, esperaMs = ESPERA_TRAVA_MS }) {
  const repoDoCard = `${card.owner}/${card.repo}`;
  // Passo 0: cada item limpo passa no scanner antes de tudo; o que não passa nunca chega ao diário.
  for (const item of itens) {
    const achou = escanearAta(renderizarItem(item, 0), env);
    if (achou.length > 0) throw new ErroDePublicacao(`segredo ou identificador pessoal no item ${item.id}: ${[...new Set(achou)].join(", ")}; nada publicado`);
    // Caminho de máquina (#193): item novo é texto da sessão, que pode reescrevê-lo; recusa antes da trava e do diário.
    const nomes = caminhosDeMaquina(renderizarItem(item, 0));
    if (nomes.length > 0) throw new ErroDePublicacao(`caminho de máquina no item novo ${item.id} da ata (${nomes.join(", ")}); nada publicado`);
  }
  mkdirSync(pasta, { recursive: true, mode: 0o700 });
  const base = `${card.owner}__${card.repo}__${card.numero}`;
  const arquivoTrava = join(pasta, `${base}.lock`);
  const arquivoDiario = join(pasta, `${base}.jsonl`);
  travar(arquivoTrava, { esperaMs });
  const renovar = () => {
    const t = new Date();
    try {
      utimesSync(arquivoTrava, t, t);
    } catch {}
  };
  try {
    // Passo 2: a trava de tamanho, com os itens novos, antes do diário.
    const lidos = lerComentarios({ card, gh, autores, renovar });
    const previa = juntar({ atas: lidos.atas, numero: card.numero, novos: itens, diario: lerDiario(arquivoDiario) });
    // O que vem de atas antigas com caminho de máquina sai com o rótulo (#193); a prévia mede o corpo que vai.
    const corpoPrevio = semCaminhos(renderizar({ numero: card.numero, blocos: previa.blocos, decisoesAntes: lidos.decisoesAntes }));
    if (corpoPrevio.length > LIMITE_ATA) {
      const aviso = `ata cheia: ${corpoPrevio.length} caracteres; o item ficou só no relato local`;
      throw new ErroDePublicacao(aviso, aviso);
    }
    for (const item of itens) appendFileSync(arquivoDiario, JSON.stringify({ em: new Date().toISOString(), item }) + "\n", { mode: 0o600 });

    let fixado = null;
    const avisos = [];
    let resultado = null;
    for (let tentativa = 0; tentativa < 2 && !resultado; tentativa++) {
      // Passos 3–5: ler de novo (a outra sessão pode ter publicado), juntar com o diário, renderizar.
      const atual = tentativa === 0 ? lidos : lerComentarios({ card, gh, autores, renovar });
      const j = juntar({ atas: atual.atas, numero: card.numero, novos: itens, diario: lerDiario(arquivoDiario) });
      const corpo = semCaminhos(renderizar({ numero: card.numero, blocos: j.blocos, decisoesAntes: atual.decisoesAntes }));
      if (corpo.length > LIMITE_ATA) {
        const aviso = `ata cheia: ${corpo.length} caracteres; o item ficou no diário local`;
        throw new ErroDePublicacao(aviso, aviso);
      }
      const achou = escanearAta(corpo, env);
      if (achou.length > 0) throw new ErroDePublicacao(`segredo ou identificador pessoal no corpo da ata: ${[...new Set(achou)].join(", ")}; nada publicado`);
      // Trava: depois do `semCaminhos` nada deveria sobrar; se sobrar, não publica.
      const caminhos = caminhosDeMaquina(corpo);
      if (caminhos.length > 0) throw new ErroDePublicacao(`caminho de máquina no corpo da ata (${caminhos.join(", ")}); nada publicado`);

      // Passo 6: publicar. O corpo vai num arquivo, nunca no argumento.
      const tmp = escreverTemp(corpo);
      let comentario;
      try {
        if (!j.principal) {
          renovar();
          const r = gh(["api", "-X", "POST", `repos/${repoDoCard}/issues/${card.numero}/comments`, "-F", `body=@${tmp.arquivo}`]);
          if (r.status !== 0) throw new ErroDePublicacao(`gh falhou ao criar a ata: ${String(r.stderr).trim()}`);
          comentario = jsonDe(r.stdout, "criar a ata");
          renovar();
          const pin = gh(["api", "graphql", "-f", "query=mutation($id: ID!) { pinIssueComment(input: {issueCommentId: $id}) { clientMutationId } }", "-f", `id=${comentario.node_id}`]);
          fixado = pin.status === 0 && !/"errors"\s*:/.test(pin.stdout);
          if (!fixado) avisos.push(`não consegui fixar a ata: ${String(pin.stderr || pin.stdout).trim().slice(0, 200)}`);
        } else {
          renovar();
          const r = gh(["api", "-X", "PATCH", `repos/${repoDoCard}/issues/comments/${j.principal.id}`, "-F", `body=@${tmp.arquivo}`]);
          if (r.status !== 0) throw new ErroDePublicacao(`gh falhou ao editar a ata: ${String(r.stderr).trim()}`);
          comentario = { ...j.principal, ...jsonDe(r.stdout, "editar a ata") };
        }
      } finally {
        tmp.limpar();
      }

      // Passo 7: conferir que todos os ids estão no comentário publicado.
      const conferida = lerComentarios({ card, gh, autores, renovar }).atas.find((c) => String(c.id) === String(comentario.id));
      const publicados = new Set(lerItens(conferida?.body).map((b) => b.id));
      if (conferida && j.blocos.every((b) => publicados.has(b.id))) {
        resultado = { j, comentario: { ...comentario, html_url: comentario.html_url ?? conferida.html_url } };
      }
    }
    if (!resultado) throw new ErroDePublicacao("a ata publicada não tem todos os itens depois de duas tentativas (corrida com outra sessão); os itens ficaram no diário");

    // Passo 8: duplicadas. Só-render → juntada e marcada; com texto a mais → intocada, com aviso.
    const url = resultado.comentario.html_url ?? null;
    for (const dup of resultado.j.juntadas) {
      const tmp = escreverTemp(`${MARCADOR_DUPLICADA}\nEsta ata foi juntada à ata do card: ${url}.\n`);
      try {
        renovar();
        const r = gh(["api", "-X", "PATCH", `repos/${repoDoCard}/issues/comments/${dup.id}`, "-F", `body=@${tmp.arquivo}`]);
        if (r.status !== 0) avisos.push(`não consegui marcar a ata duplicada ${dup.html_url ?? dup.id} como juntada`);
      } finally {
        tmp.limpar();
      }
    }
    for (const dup of resultado.j.comTexto) avisos.push(`ata duplicada com texto fora dos itens: ${dup.html_url ?? dup.id}`);

    return {
      ok: true,
      comentario: resultado.comentario.id,
      url,
      itens: resultado.j.blocos.length,
      novos: resultado.j.novos,
      atualizados: resultado.j.atualizados,
      fixado,
      aviso: avisos.length > 0 ? avisos.join("; ") : null,
    };
  } finally {
    try {
      unlinkSync(arquivoTrava);
    } catch {}
  }
}

// ---------------------------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------------------------

function lerArgumentos(argv) {
  const o = { cwd: process.cwd() };
  const mapa = { "--card": "card", "--relato": "relato", "--item": "item", "--cwd": "cwd" };
  for (let i = 0; i < argv.length; i++) {
    const k = mapa[argv[i]];
    if (!k) throw new ErroDeUso(`argumento inesperado: ${argv[i]}`);
    if (i + 1 >= argv.length) throw new ErroDeUso(`${argv[i]} pede um valor`);
    o[k] = argv[++i];
  }
  if (!o.card) throw new ErroDeUso("faltou --card <owner>/<repo>#<n>");
  if (Boolean(o.relato) === Boolean(o.item)) throw new ErroDeUso("passe --relato <arquivo> ou --item <arquivo.json> (um dos dois)");
  o.cwd = isAbsolute(o.cwd) ? o.cwd : resolve(o.cwd);
  return o;
}

function lerJsonDoDisco(caminho, oQue) {
  let texto;
  try {
    texto = readFileSync(caminho, "utf8");
  } catch (e) {
    throw new ErroDeUso(`${oQue} ilegível (${caminho}): ${e.code ?? e.message}`);
  }
  try {
    return JSON.parse(texto);
  } catch {
    throw new ErroDeUso(`${oQue} não é JSON: ${caminho}`);
  }
}

/** Os itens validados e limpos da chamada (passo 0, parte de formato). */
export function itensDaChamada({ card, relato, item }) {
  const repoDoCard = `${card.owner}/${card.repo}`;
  let brutos;
  if (relato !== undefined) {
    if (relato?.card !== undefined && String(relato.card).toLowerCase() !== card.texto.toLowerCase()) {
      throw new ErroDeUso(`o relato é do card ${relato.card}, não de ${card.texto}`);
    }
    brutos = itensDoRelato(relato);
  } else brutos = Array.isArray(item) ? item : [item];
  if (brutos.length === 0) throw new ErroDeUso("nenhum item para publicar");
  const itens = brutos.map((b) => validarItem(b, repoDoCard));
  const ids = itens.map((i) => i.id);
  if (new Set(ids).size !== ids.length) throw new ErroDeUso("ids repetidos na mesma chamada");
  return itens;
}

export function main(argv, { gh = ghPadrao, env = process.env } = {}) {
  const escrever = (obj) => process.stdout.write(JSON.stringify(obj) + "\n");
  try {
    const a = lerArgumentos(argv);
    const card = lerCardAta(a.card);
    const itens = itensDaChamada({
      card,
      relato: a.relato ? lerJsonDoDisco(a.relato, "--relato") : undefined,
      item: a.item ? lerJsonDoDisco(a.item, "--item") : undefined,
    });
    const pasta = pastaDaAta(a.cwd);
    const { config } = lerConfig({ cwd: a.cwd });
    const autores = autoresPermitidos(autoresDaConfig(config), card.owner);
    const esperaMs = Number(env.BRAIN_ATA_ESPERA_MS) > 0 ? Number(env.BRAIN_ATA_ESPERA_MS) : ESPERA_TRAVA_MS;
    escrever(publicar({ card, itens, pasta, autores, gh, env, esperaMs }));
    return 0;
  } catch (e) {
    if (e instanceof ErroDeUso) {
      process.stderr.write(`${e.message}\nuso: ata.mjs --card <owner>/<repo>#<n> (--relato <arquivo> | --item <arquivo.json>) [--cwd <dir>]\n`);
      return 2;
    }
    if (e instanceof ErroDePublicacao) {
      process.stderr.write(`${e.message}\n`);
      escrever({ ok: false, comentario: null, url: null, itens: null, novos: [], atualizados: [], fixado: null, aviso: e.aviso ?? e.message });
      return 1;
    }
    throw e;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exit(main(process.argv.slice(2)));
}
