// O tratamento dos achados (R3) e o autor permitido (R11) do portão da F2 do #113, em módulo puro:
// nada aqui chama `gh`, `git` nem lê arquivo. A consulta externa (ancestralidade no git, estado do card,
// JSON do parecer) entra por funções injetadas, e quem chama (`portao-pr.mjs`, `merge-dev.mjs`) liga cada
// uma ao comando de verdade. É isso que deixa o módulo testável sem rede.
//
// O contrato é `### Tratamento` da spec: o comentário `<!-- gm:g4 rodada=<rodada> -->` tem uma linha por
// `id` de achado, com uma das saídas do R3:
//   <id>: corrigido em <sha>
//   <id>: refutado: <evidência>                      (alta: com `concorda: <id_parecer>` de outro papel)
//   <id>: card #<n>
//   <id1>, <id2>, ...: aceito: <motivo>              (só `baixa`; vale em lote)
//   <id>: refutado: já refutado em <id anterior>     (#177: o mesmo achado, refutado numa rodada anterior;
//                                                      alta: com `concorda: <id_parecer>` da rodada atual)
// Prefixo de lista (`- `, `* `) e crases em volta do id são aceitos.
//
// Este módulo é também o dono único do formato de `rodadas/` (#177): o tratamento julgado de cada rodada,
// arquivado em `<git-common-dir>/esteira/card/<n>/rodadas/<rodada>.md`, com as mesmas linhas `<id>: <tratamento>`.
import { join } from "node:path";

// Associação de escrita com o repo: o repo pode ser público, e comentário de terceiro nunca vale.
export const ASSOCIACOES_DE_ESCRITA = new Set(["OWNER", "MEMBER", "COLLABORATOR"]);

const SHA = /^[0-9a-f]{7,40}$/i;
// `arquivo:linha` (com extensão) ou a saída de um comando (`$ cmd`, bloco de código ou `saída: …`).
export const EVIDENCIA_ARQUIVO_LINHA = /[\w./@-]+\.[A-Za-z0-9]+:\d+/;
export const EVIDENCIA_SAIDA = /(?:^|\s)\$\s+\S|```|\bsa[ií]da(?:\s+de\s+\S+)?\s*:\s*\S/i;

/** O dono do repo é o autor padrão quando a política não traz `autores`. */
export function autoresPermitidos(autores, dono) {
  const lista = Array.isArray(autores) && autores.length > 0 ? autores : dono ? [dono] : [];
  return new Set(lista.map((l) => String(l).toLowerCase()));
}

/**
 * O card de um tratamento `card #n`, a partir do JSON do `gh issue view --json state,author,body,comments`.
 * A citação da PR só conta em texto de autor permitido: o corpo, se quem abriu a issue está em `autores`,
 * e os comentários de `comentarioPermitido`. Em repo público, qualquer um comenta. `pr === null` (a PR
 * ainda não existe) → a citação fica para o `--publicar` e o merge.
 */
export function cardDaIssue(issue, { pr, autores }) {
  const donoDoCorpo = autores.has(String(issue?.author?.login ?? "").toLowerCase());
  const comentarios = Array.isArray(issue?.comments) ? issue.comments.filter((c) => comentarioPermitido(c, autores)) : [];
  const textos = [donoDoCorpo ? issue?.body ?? "" : "", ...comentarios.map((c) => c?.body ?? "")].join("\n");
  return { estado: issue?.state, citaPr: pr === null ? true : new RegExp(`(?:#|/pull/)${pr}(?![0-9])`).test(textos) };
}

/** O card da própria PR: a linha `Card: #n` (com ou sem negrito) na primeira linha do corpo. */
export function cardDoCorpoDaPr(corpo) {
  const m = String(corpo ?? "").split("\n")[0].match(/^\W*Card:\W*#(\d+)\b/i);
  return m ? Number(m[1]) : null;
}

/**
 * O card da PR conferido: o `Card: #n` do corpo (que o autor da PR edita) e o `<n>` da branch `feat|fix/<n>-`.
 * Os dois presentes e diferentes → `null` (desconhecido: `card #n` é recusado). Só um → ele. Nenhum → `null`.
 */
export function cardDaPrConferido(corpo, branch) {
  const doCorpo = cardDoCorpoDaPr(corpo);
  const m = String(branch ?? "").match(/^(?:feat|fix)\/([1-9][0-9]*)-/);
  const daBranch = m ? Number(m[1]) : null;
  if (doCorpo !== null && daBranch !== null && doCorpo !== daBranch) return null;
  return doCorpo ?? daBranch;
}

/** Comentário vale só se o login está em `autores` E a associação é de escrita. */
export function comentarioPermitido(comentario, autores) {
  const login = comentario?.author?.login ?? comentario?.user?.login;
  if (typeof login !== "string" || !autores.has(login.toLowerCase())) return false;
  return ASSOCIACOES_DE_ESCRITA.has(comentario?.authorAssociation);
}

/**
 * Lê o tratamento da rodada: o último comentário permitido que traz o marcador dela.
 * Devolve `{ linhas: Map<id, texto>, comentarioEncontrado, ignorados }`; `ignorados` conta os
 * comentários com o marcador que vieram de autor não permitido (para a mensagem de recusa).
 */
export function lerTratamento({ comentarios, rodada, autores }) {
  const marcador = new RegExp(`<!--\\s*gm:g4\\s+rodada=${escapar(rodada)}\\s*-->`);
  const comMarcador = (Array.isArray(comentarios) ? comentarios : []).filter((c) => typeof c?.body === "string" && marcador.test(c.body));
  const permitidos = comMarcador.filter((c) => comentarioPermitido(c, autores));
  if (permitidos.length === 0) return { linhas: new Map(), comentarioEncontrado: false, ignorados: comMarcador.length };
  return { linhas: linhasDoTratamento(permitidos.at(-1).body), comentarioEncontrado: true, ignorados: comMarcador.length - permitidos.length };
}

/** As linhas `<id>: <tratamento>` de um texto (comentário `gm:g4` ou arquivo de `rodadas/`) → `Map<id, texto>`. */
export function linhasDoTratamento(texto) {
  const linhas = new Map();
  for (const bruta of String(texto ?? "").split("\n")) {
    const linha = bruta.trim().replace(/^[-*]\s+/, "");
    const m = linha.match(/^([^:]+?)\s*:\s*(\S.*)$/);
    if (!m) continue;
    for (const id of m[1].split(",").map((s) => s.trim().replace(/^`|`$/g, ""))) {
      if (id !== "" && !/\s/.test(id)) linhas.set(id, m[2].trim());
    }
  }
  return linhas;
}

// `rodada` vira nome de arquivo: só letras, dígitos e hífen (a mesma regra do parecer).
const NOME_RODADA = /^[A-Za-z0-9][A-Za-z0-9-]*$/;

/** `<dirComum>/esteira/card/<n>/rodadas`. `card` precisa ser inteiro positivo (vira caminho). */
export function pastaDeRodadas({ dirComum, card }) {
  if (!/^[1-9][0-9]*$/.test(String(card))) throw new Error(`card inválido para rodadas/: ${card}`);
  return join(dirComum, "esteira", "card", String(card), "rodadas");
}

/** `<dirComum>/esteira/card/<n>/rodadas/<rodada>.md`. */
export function caminhoDaRodada({ dirComum, card, rodada }) {
  if (!NOME_RODADA.test(String(rodada ?? ""))) throw new Error(`rodada inválida para rodadas/: ${rodada}`);
  return join(pastaDeRodadas({ dirComum, card }), `${rodada}.md`);
}

/** O nome de um arquivo da pasta `rodadas/` → a rodada; o que não é `<rodada>.md` → null. */
export function rodadaDoArquivo(nome) {
  const m = String(nome ?? "").match(/^([A-Za-z0-9][A-Za-z0-9-]*)\.md$/);
  return m ? m[1] : null;
}

/**
 * Lê o texto de um arquivo de `rodadas/` (os mesmos bytes do arquivo de tratamento julgado) →
 * `{ rodada, linhas }`: `rodada` do marcador `gm:g4 rodada=` (null sem ele) e as linhas `<id>: <tratamento>`.
 */
export function lerRodadaArquivada(texto) {
  const m = String(texto ?? "").match(/<!--\s*gm:g4\s+rodada=([A-Za-z0-9][A-Za-z0-9-]*)\s*-->/);
  return { rodada: m ? m[1] : null, linhas: linhasDoTratamento(texto) };
}

function escapar(texto) {
  return String(texto).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Decide um achado contra a sua linha. Devolve `{ ok, motivo, tratamento }`.
 * `achado`: `{id, severidade, papel}`. `ctx` (tudo injetado):
 *   - `ehAncestralDoHead(sha)`  → o sha está no histórico do head da PR;
 *   - `estaNaBase(sha)`         → o sha já estava na `dev` antes da PR;
 *   - `card(n)`                 → `{estado: "OPEN"|…, citaPr: boolean}` ou `null` se não existe;
 *   - `cardDaPr`                → o número do card da própria PR (`Card: #n`), que não adia nada; `null` se
 *                                 não se sabe (então `card #n` é recusado); ausente = não se aplica;
 *   - `parecer(idParecer)`      → o JSON do parecer v1, ou `null`;
 *   - `refutadoAntes(id, ctx)`  → o achado `{id, papel, severidade, titulo, arquivo, linha}` de uma rodada anterior
 *                                 (da cadeia ou de `rodadas/`) cujo tratamento foi `refutado` válido, ou `null`;
 *                                 ausente = `já refutado em` não é verificável aqui (recusa).
 * `achado` traz também `titulo`, `arquivo` e `linha` (do parecer) para a correspondência do `já refutado em`.
 */
export function avaliarAchado(achado, linha, ctx) {
  if (linha === undefined) return recusa("sem linha no gm:g4");

  let m = linha.match(/^corrigido em\s+`?([0-9a-f]{7,40})`?(?![0-9a-z])/i);
  if (m) {
    if (!SHA.test(m[1])) return recusa(`sha inválido: ${m[1]}`);
    if (!ctx.ehAncestralDoHead(m[1])) return recusa(`${m[1]} não é ancestral do head da PR (squash, rebase ou commit de outra branch)`);
    if (ctx.estaNaBase(m[1])) return recusa(`${m[1]} já estava na dev antes da PR: não corrige nada nela`);
    return aceita("corrigido", m[1]);
  }

  m = linha.match(/^refutado:\s*j[áa]\s+refutado\s+em\s+`?([^\s`]+?)`?(?=[\s,;]|$)(.*)$/i);
  if (m) return jaRefutado(achado, m[1], m[2], ctx);

  m = linha.match(/^refutado:\s*(\S.*)$/i);
  if (m) {
    const corpo = m[1];
    const concorda = corpo.match(/\bconcorda:\s*`?([^\s`,;)]+)`?/i)?.[1] ?? null;
    const evidencia = corpo.replace(/\bconcorda:\s*`?[^\s`,;)]+`?/i, "");
    if (!EVIDENCIA_ARQUIVO_LINHA.test(evidencia) && !EVIDENCIA_SAIDA.test(evidencia)) {
      return recusa("refutação sem evidência: precisa de arquivo:linha ou da saída de um comando");
    }
    if (achado.severidade === "alta") {
      if (concorda === null) return recusa("achado alta refutado exige `concorda: <id de parecer>` de outro papel");
      const falha = conferirConcorda(achado, concorda, ctx);
      if (falha) return recusa(falha);
    }
    return aceita("refutado", concorda);
  }

  m = linha.match(/^card\s+#(\d+)\b/i);
  if (m) {
    // `cardDaPr === null`: quem chama não achou o card da PR (sem `Card: #n` na primeira linha, nem `--card`):
    // sem ele não há como saber se o card é o da própria PR, e a recusa fecha. `undefined` = não se aplica.
    // Achado do `seguranca` nunca vai a card (#177): o repo pode ser público, e o card publicaria título e
    // arquivo:linha. Só `corrigido` ou `refutado`.
    if (achado.papel === "seguranca") return recusa(`card #${m[1]}: achado do seguranca não vai a card (repo pode ser público); só corrigido ou refutado`);
    if (ctx.cardDaPr === null) return recusa(`card #${m[1]}: o card da PR não é conhecido (\`Card: #n\` na primeira linha do corpo, ou --card)`);
    if (ctx.cardDaPr !== undefined && Number(m[1]) === Number(ctx.cardDaPr)) return recusa(`card #${m[1]} é o card da própria PR: não adia nada`);
    const card = ctx.card(Number(m[1]));
    if (!card) return recusa(`card #${m[1]} não existe`);
    if (card.estado !== "OPEN") return recusa(`card #${m[1]} não está aberto (${card.estado})`);
    if (!card.citaPr) return recusa(`card #${m[1]} não cita a PR`);
    return aceita("card", `#${m[1]}`);
  }

  m = linha.match(/^aceito:\s*(\S.*)$/i);
  if (m) {
    if (achado.severidade !== "baixa") return recusa(`aceito: só vale para achado baixa, e este é ${achado.severidade}`);
    return aceita("aceito", m[1]);
  }

  return recusa(`tratamento não reconhecido: «${linha.slice(0, 60)}»`);
}

// `refutado: já refutado em <id>` (#177): o achado repete um que já foi refutado numa rodada anterior. Vale só se
// a refutação anterior existe e foi válida (`ctx.refutadoAntes`), o achado não pede para retomá-la (`[retoma `) e
// corresponde mecanicamente ao anterior; em `alta`, a rodada atual ainda precisa de um `concorda:` de outro papel.
function jaRefutado(achado, idAnterior, resto, ctx) {
  if (typeof ctx.refutadoAntes !== "function") return recusa("já refutado em: refutação anterior não verificável aqui");
  if (String(achado.titulo ?? "").trimStart().toLowerCase().startsWith("[retoma ")) {
    return recusa("o achado pede para retomar a refutação ([retoma …]): precisa de tratamento próprio");
  }
  if (String(idAnterior).split("/")[0] === String(achado.id).split("/")[0]) return recusa(`já refutado em ${idAnterior}: é da mesma rodada do achado`);
  // O ctx vai junto: quem responde reavalia a refutação anterior com ele (`refutacaoAnteriorValida`).
  const anterior = ctx.refutadoAntes(idAnterior, ctx);
  if (!anterior) return recusa(`já refutado em ${idAnterior}: não há refutação válida desse achado numa rodada anterior`);
  const diferente = divergenciaDoAnterior(achado, anterior);
  if (diferente) return recusa(`já refutado em ${idAnterior}: não é o mesmo achado (${diferente})`);
  if (achado.severidade === "alta") {
    const concorda = resto.match(/\bconcorda:\s*`?([^\s`,;)]+)`?/i)?.[1] ?? null;
    if (concorda === null) return recusa("achado alta já refutado exige também `concorda: <id de parecer>` de outro papel desta rodada");
    const falha = conferirConcorda(achado, concorda, ctx);
    if (falha) return recusa(falha);
  }
  return aceita("refutado", `já refutado em ${idAnterior}`);
}

/**
 * A refutação anterior vale? `linha` é o tratamento que o `achado` (de uma rodada anterior) recebeu na rodada
 * dele. Vale só quando, reavaliada com `ctx` (o `concorda` de um `alta` conferido, um `já refutado em` seguido),
 * ela é um `refutado` aceito: uma linha `refutado:` sem evidência, ou um `alta` sem `concorda`, não encadeia.
 * Devolve o `achado` ou null. `ctx.visitados` guarda os ids já no caminho (ciclo de `já refutado em` = null).
 */
export function refutacaoAnteriorValida(achado, linha, ctx) {
  if (!achado || typeof linha !== "string" || !/^refutado:/i.test(linha)) return null;
  const visitados = ctx?.visitados ?? new Set();
  if (visitados.has(achado.id)) return null;
  const v = avaliarAchado(achado, linha, { ...ctx, visitados: new Set([...visitados, achado.id]) });
  return v.ok && v.tratamento === "refutado" ? achado : null;
}

// Minúsculas, sem acento, espaços colapsados.
const normalizarTitulo = (t) => String(t ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
const vazio = (v) => v === null || v === undefined || v === "";

// O que impede a correspondência com o achado anterior (null = corresponde): mesmo papel, mesmo arquivo (ou os
// dois sem), linha a até 10 de distância (ou as duas sem) e título igual depois de normalizado.
function divergenciaDoAnterior(achado, anterior) {
  if (String(achado.papel ?? "") !== String(anterior.papel ?? "") || vazio(achado.papel)) return "outro papel";
  const [a, b] = [achado.arquivo, anterior.arquivo];
  if (vazio(a) !== vazio(b) || (!vazio(a) && String(a) !== String(b))) return "outro arquivo";
  const [la, lb] = [achado.linha, anterior.linha];
  if (vazio(la) !== vazio(lb)) return "outra linha";
  if (!vazio(la) && !(Number.isFinite(Number(la)) && Number.isFinite(Number(lb)) && Math.abs(Number(la) - Number(lb)) <= 10)) return "linha a mais de 10 de distância";
  if (normalizarTitulo(achado.titulo) !== normalizarTitulo(anterior.titulo)) return "outro título";
  return null;
}

// `concorda` vale quando o JSON do parecer citado, e não o texto do comentário, diz que concorda:
// o id confere, é da mesma rodada do achado, o papel é outro, o estado é `ok` e o parecer registra
// a divergência sobre este achado com o seu papel entre `papeis_contra` (contra o achado).
function conferirConcorda(achado, idParecer, ctx) {
  const parecer = ctx.parecer(idParecer);
  if (!parecer) return `concorda: ${idParecer} não existe`;
  if (parecer.id_parecer !== idParecer) return `concorda: ${idParecer} não bate com o JSON do parecer`;
  if (parecer.estado !== "ok") return `concorda: ${idParecer} é um parecer que falhou`;
  if (achado.papel && parecer.papel === achado.papel) return `concorda: ${idParecer} é do mesmo papel do achado`;
  const rodadaDoAchado = String(achado.id).split("/")[0];
  if (String(parecer.rodada) !== rodadaDoAchado) return `concorda: ${idParecer} é de outra rodada`;
  const diverge = (parecer.divergencias ?? []).find((d) => d?.achado_id === achado.id);
  if (!diverge || !(diverge.papeis_contra ?? []).includes(parecer.papel)) {
    return `concorda: ${idParecer} não registra discordância do achado ${achado.id}`;
  }
  return null;
}

/**
 * O R3 inteiro: cada achado precisa de linha válida. `achados` vem dos pareceres da rodada.
 * Devolve `{ ok, pendentes: [{id, motivo}], tratados: [{id, tratamento, detalhe}] }`.
 */
export function validarTratamento({ achados, linhas, ctx }) {
  const pendentes = [];
  const tratados = [];
  for (const achado of achados) {
    const r = avaliarAchado(achado, linhas.get(achado.id), ctx);
    if (r.ok) tratados.push({ id: achado.id, tratamento: r.tratamento, detalhe: r.detalhe });
    else pendentes.push({ id: achado.id, motivo: r.motivo });
  }
  return { ok: pendentes.length === 0, pendentes, tratados };
}

const recusa = (motivo) => ({ ok: false, motivo });
const aceita = (tratamento, detalhe) => ({ ok: true, tratamento, detalhe });
