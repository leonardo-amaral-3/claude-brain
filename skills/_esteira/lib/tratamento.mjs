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
// Prefixo de lista (`- `, `* `) e crases em volta do id são aceitos.

// Associação de escrita com o repo: o repo pode ser público, e comentário de terceiro nunca vale.
export const ASSOCIACOES_DE_ESCRITA = new Set(["OWNER", "MEMBER", "COLLABORATOR"]);

const SHA = /^[0-9a-f]{7,40}$/i;
// `arquivo:linha` (com extensão) ou a saída de um comando (`$ cmd`, bloco de código ou `saída: …`).
const EVIDENCIA_ARQUIVO_LINHA = /[\w./@-]+\.[A-Za-z0-9]+:\d+/;
const EVIDENCIA_SAIDA = /(?:^|\s)\$\s+\S|```|\bsa[ií]da(?:\s+de\s+\S+)?\s*:\s*\S/i;

/** O dono do repo é o autor padrão quando a política não traz `autores`. */
export function autoresPermitidos(autores, dono) {
  const lista = Array.isArray(autores) && autores.length > 0 ? autores : dono ? [dono] : [];
  return new Set(lista.map((l) => String(l).toLowerCase()));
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
  const linhas = new Map();
  if (permitidos.length === 0) return { linhas, comentarioEncontrado: false, ignorados: comMarcador.length };
  for (const bruta of permitidos.at(-1).body.split("\n")) {
    const linha = bruta.trim().replace(/^[-*]\s+/, "");
    const m = linha.match(/^([^:]+?)\s*:\s*(\S.*)$/);
    if (!m) continue;
    for (const id of m[1].split(",").map((s) => s.trim().replace(/^`|`$/g, ""))) {
      if (id !== "" && !/\s/.test(id)) linhas.set(id, m[2].trim());
    }
  }
  return { linhas, comentarioEncontrado: true, ignorados: comMarcador.length - permitidos.length };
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
 *   - `parecer(idParecer)`      → o JSON do parecer v1, ou `null`.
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
