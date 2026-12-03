// Critério de aceite no cérebro (R4 da spec do #113, contrato `### Critério (versao: 1)`).
//
// Cada critério de um card é uma entidade `criterio:<repo>#<card>/<k>` ligada a `card:<repo>#<card>`.
// O grafo apaga e reconstrói todas as entidades a cada passada (ver `grafo.ts`), então a fonte de
// verdade NÃO é a entidade: é uma tabela de eventos que este módulo cria (`CREATE TABLE IF NOT
// EXISTS`, aditivo) e em que só se acrescenta linha. Estado, evidência e histórico saem do replay
// dos eventos; o grafo apenas lê o resultado (`lerParaGrafo`). `db.ts` não é tocado (Emenda F3-2).
//
// Tudo aqui é puro de rede: o `gh` do comentário público entra por injeção, e o opt-in de quem
// pode receber comentário é o mesmo do `lembrar` (`alvoDoEscopo`, de `memoria.ts`).

import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { alvoDoEscopo, type EntradaAlvo } from "./memoria.js";

export const ESTADOS = ["aberto", "verificado", "reprovado", "inconclusivo", "pulado"] as const;
export type Estado = (typeof ESTADOS)[number];

export interface Evidencia {
  arquivos: string[];
  sha256: string[];
  head: string;
  executor: string;
}

export interface EventoHistorico {
  id: number;
  ts: number;
  tipo: "registrado" | "transicao" | "texto-alterado" | "push";
  estado: Estado;
  motivo: string | null;
  head: string | null;
  fala_id: string | null;
  evidencia: Evidencia | null;
}

export interface Criterio {
  repo: string;
  card: number;
  k: number;
  texto: string;
  texto_sha256: string;
  estado: Estado;
  evidencia: Evidencia | null;
  fala_id: string | null;
  historico: EventoHistorico[];
}

export type Resultado<T> = { ok: true; valor: T } | { ok: false; motivo: string };

const recusa = (motivo: string): { ok: false; motivo: string } => ({ ok: false, motivo });
const SHA_HEX = /^[0-9a-f]{64}$/;

export const sha256 = (texto: string): string => createHash("sha256").update(texto, "utf8").digest("hex");

/**
 * Cria a tabela de eventos. Os gatilhos fazem o "só de acréscimo" valer no banco, e não só neste
 * módulo: um UPDATE ou DELETE nela aborta, venha de quem vier.
 */
export function prepararTabela(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS criterio_eventos (
      id INTEGER PRIMARY KEY,
      ts INTEGER NOT NULL,
      repo TEXT NOT NULL,
      card INTEGER NOT NULL,
      k INTEGER NOT NULL,
      tipo TEXT NOT NULL,
      estado TEXT NOT NULL,
      texto TEXT,
      texto_sha256 TEXT,
      motivo TEXT,
      head TEXT,
      fala_id TEXT,
      evidencia_json TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_criterio_card ON criterio_eventos(repo, card, k, id);
    CREATE TRIGGER IF NOT EXISTS criterio_eventos_sem_update BEFORE UPDATE ON criterio_eventos
      BEGIN SELECT RAISE(ABORT, 'criterio_eventos so recebe acrescimo'); END;
    CREATE TRIGGER IF NOT EXISTS criterio_eventos_sem_delete BEFORE DELETE ON criterio_eventos
      BEGIN SELECT RAISE(ABORT, 'criterio_eventos so recebe acrescimo'); END;
  `);
}

interface Linha {
  id: number;
  ts: number;
  repo: string;
  card: number;
  k: number;
  tipo: EventoHistorico["tipo"];
  estado: Estado;
  texto: string | null;
  texto_sha256: string | null;
  motivo: string | null;
  head: string | null;
  fala_id: string | null;
  evidencia_json: string | null;
}

function acrescentar(
  db: DatabaseSync,
  e: {
    repo: string;
    card: number;
    k: number;
    tipo: EventoHistorico["tipo"];
    estado: Estado;
    texto?: string;
    motivo?: string | null;
    head?: string | null;
    fala_id?: string | null;
    evidencia?: Evidencia | null;
  }
): void {
  db.prepare(
    `INSERT INTO criterio_eventos (ts, repo, card, k, tipo, estado, texto, texto_sha256, motivo, head, fala_id, evidencia_json)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    Date.now(),
    e.repo,
    e.card,
    e.k,
    e.tipo,
    e.estado,
    e.texto ?? null,
    e.texto === undefined ? null : sha256(e.texto),
    e.motivo ?? null,
    e.head ?? null,
    e.fala_id ?? null,
    e.evidencia ? JSON.stringify(e.evidencia) : null
  );
}

/** Replay dos eventos de um card: o estado de cada critério é o do último evento. */
function reproduzir(linhas: Linha[]): Criterio[] {
  const porK = new Map<number, Criterio>();
  for (const l of linhas) {
    const evidencia = l.evidencia_json ? (JSON.parse(l.evidencia_json) as Evidencia) : null;
    const ev: EventoHistorico = {
      id: l.id,
      ts: l.ts,
      tipo: l.tipo,
      estado: l.estado,
      motivo: l.motivo,
      head: l.head,
      fala_id: l.fala_id,
      evidencia,
    };
    let c = porK.get(l.k);
    if (!c) {
      c = {
        repo: l.repo,
        card: l.card,
        k: l.k,
        texto: l.texto ?? "",
        texto_sha256: l.texto_sha256 ?? sha256(l.texto ?? ""),
        estado: "aberto",
        evidencia: null,
        fala_id: null,
        historico: [],
      };
      porK.set(l.k, c);
    }
    if (l.texto !== null) {
      c.texto = l.texto;
      c.texto_sha256 = l.texto_sha256 ?? sha256(l.texto);
    }
    c.estado = l.estado;
    // Só `verificado`, `reprovado` e `inconclusivo` carregam evidência; `aberto` a perde, e o
    // `pulado` guarda a fala de origem no lugar dela.
    c.evidencia = evidencia;
    c.fala_id = l.estado === "pulado" ? l.fala_id : null;
    c.historico.push(ev);
  }
  return [...porK.values()].sort((a, b) => a.k - b.k);
}

function linhasDoCard(db: DatabaseSync, repo: string, card: number): Linha[] {
  return db
    .prepare("SELECT * FROM criterio_eventos WHERE repo = ? AND card = ? ORDER BY id")
    .all(repo, card) as unknown as Linha[];
}

export interface AlvoCard {
  repo: string;
  card: number;
}

/** `repo` curto (sem owner), como a chave do grafo: `criterio:<repo>#<card>/<k>`. */
export function normalizarRepo(repo: string): string {
  return repo.includes("/") ? repo.split("/").pop()! : repo;
}

export function listar(db: DatabaseSync, alvo: AlvoCard): Criterio[] {
  prepararTabela(db);
  return reproduzir(linhasDoCard(db, normalizarRepo(alvo.repo), alvo.card));
}

/**
 * Registra os critérios de um card, numerados a partir de 1 na ordem dada.
 *
 * Chamar de novo com o mesmo `k` e o texto igual não faz nada. Com o texto diferente, é um texto
 * alterado: a evidência antiga fala de outra frase, então o critério volta a `aberto` sem ela,
 * e o evento `texto-alterado` fica no histórico. Sem `k`, o texto entra como critério novo.
 */
export function registrar(
  db: DatabaseSync,
  alvo: AlvoCard,
  criterios: { texto: string; k?: number }[]
): Resultado<Criterio[]> {
  prepararTabela(db);
  const repo = normalizarRepo(alvo.repo);
  if (!repo) return recusa("repo vazio");
  if (!Number.isInteger(alvo.card) || alvo.card <= 0) return recusa("card inválido");
  if (criterios.length === 0) return recusa("nenhum critério para registrar");
  for (const c of criterios) {
    if (typeof c.texto !== "string" || c.texto.trim() === "") return recusa("critério com texto vazio");
    if (c.k !== undefined && (!Number.isInteger(c.k) || c.k <= 0)) return recusa(`k inválido: ${c.k}`);
  }

  db.exec("BEGIN IMMEDIATE");
  try {
    const atuais = reproduzir(linhasDoCard(db, repo, alvo.card));
    const porK = new Map(atuais.map((c) => [c.k, c]));
    let proximo = atuais.reduce((m, c) => Math.max(m, c.k), 0) + 1;
    const head = ultimoHead(db, repo, alvo.card);
    for (const c of criterios) {
      const texto = c.texto.trim();
      const existente = c.k === undefined ? undefined : porK.get(c.k);
      if (!existente) {
        const k = c.k ?? proximo++;
        if (c.k !== undefined && c.k >= proximo) proximo = c.k + 1;
        acrescentar(db, { repo, card: alvo.card, k, tipo: "registrado", estado: "aberto", texto, head });
        porK.set(k, { repo, card: alvo.card, k, texto } as Criterio);
        continue;
      }
      if (existente.texto === texto) continue;
      acrescentar(db, {
        repo,
        card: alvo.card,
        k: existente.k,
        tipo: "texto-alterado",
        estado: "aberto",
        texto,
        head,
        motivo: "o texto do critério mudou; a evidência anterior vale para a frase antiga",
      });
    }
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
  return { ok: true, valor: listar(db, alvo) };
}

/** O head mais recente que o card viu (um `push` ou uma evidência aceita), ou null. */
function ultimoHead(db: DatabaseSync, repo: string, card: number): string | null {
  const r = db
    .prepare("SELECT head FROM criterio_eventos WHERE repo = ? AND card = ? AND tipo = 'push' ORDER BY id DESC LIMIT 1")
    .get(repo, card) as { head: string } | undefined;
  return r?.head ?? null;
}

export interface PedidoTransicao {
  k: number;
  estado: Estado;
  evidencia?: Evidencia | null;
  fala_id?: string | null;
  motivo?: string | null;
}

/** Confere a evidência de `verificado`: arquivos, um sha256 por arquivo, head e executor. */
export function conferirEvidencia(e: unknown): string | null {
  if (!e || typeof e !== "object") return "verificado exige evidência (arquivos, sha256, head, executor)";
  const ev = e as Partial<Evidencia>;
  if (!Array.isArray(ev.arquivos) || ev.arquivos.length === 0 || ev.arquivos.some((a) => typeof a !== "string" || a === ""))
    return "evidência sem arquivos";
  if (!Array.isArray(ev.sha256) || ev.sha256.length !== ev.arquivos.length)
    return "evidência precisa de um sha256 por arquivo";
  if (ev.sha256.some((h) => typeof h !== "string" || !SHA_HEX.test(h))) return "sha256 inválido (64 hexadecimais minúsculos)";
  if (typeof ev.head !== "string" || ev.head.trim() === "") return "evidência sem head";
  if (typeof ev.executor !== "string" || ev.executor.trim() === "") return "evidência sem executor";
  return null;
}

/**
 * Move um critério de estado. As regras do R4, e cada recusa volta com o motivo:
 *   - de `aberto` para `verificado | reprovado | inconclusivo | pulado`; qualquer estado não-aberto
 *     só sai reabrindo (`estado: "aberto"`, com motivo), porque o histórico é de acréscimo e um
 *     veredito não se reescreve por cima;
 *   - `verificado` exige evidência completa, e o head dela tem de ser o do card (se o card já viu
 *     um push, evidência de outro head é velha);
 *   - `pulado` exige `fala_id`, o id da fala humana que pediu para não testar (conferir esse id
 *     contra o log de falas é do portão da F2).
 */
export function transicionar(db: DatabaseSync, alvo: AlvoCard, p: PedidoTransicao): Resultado<Criterio> {
  prepararTabela(db);
  const repo = normalizarRepo(alvo.repo);
  if (!ESTADOS.includes(p.estado)) return recusa(`estado desconhecido: ${String(p.estado)}`);

  db.exec("BEGIN IMMEDIATE");
  try {
    const criterios = reproduzir(linhasDoCard(db, repo, alvo.card));
    const c = criterios.find((x) => x.k === p.k);
    const falha = (motivo: string) => {
      db.exec("ROLLBACK");
      return recusa(motivo);
    };
    if (!c) return falha(`critério ${repo}#${alvo.card}/${p.k} não existe`);

    if (p.estado === "aberto") {
      if (c.estado === "aberto") return falha("o critério já está aberto");
      if (!p.motivo || p.motivo.trim() === "") return falha("reabrir exige motivo");
    } else {
      if (c.estado !== "aberto") return falha(`o critério está ${c.estado}: reabra antes de dar outro veredito`);
      if (p.estado === "verificado") {
        const erro = conferirEvidencia(p.evidencia);
        if (erro) return falha(erro);
        const head = ultimoHead(db, repo, alvo.card);
        if (head && head !== p.evidencia!.head)
          return falha(`evidência de outro head (${p.evidencia!.head}); o head atual do card é ${head}`);
      }
      if (p.estado === "pulado" && (!p.fala_id || p.fala_id.trim() === ""))
        return falha("pulado exige fala_id: só um pedido humano pula critério");
      if ((p.estado === "reprovado" || p.estado === "inconclusivo") && p.evidencia) {
        const erro = conferirEvidencia(p.evidencia);
        if (erro) return falha(erro);
      }
    }

    acrescentar(db, {
      repo,
      card: alvo.card,
      k: c.k,
      tipo: "transicao",
      estado: p.estado,
      motivo: p.motivo ?? null,
      head: p.evidencia?.head ?? null,
      fala_id: p.estado === "pulado" ? p.fala_id! : null,
      evidencia: p.estado === "aberto" || p.estado === "pulado" ? null : (p.evidencia ?? null),
    });
    db.exec("COMMIT");
  } catch (err) {
    try {
      db.exec("ROLLBACK");
    } catch {
      /* já desfeito */
    }
    throw err;
  }
  const atual = listar(db, alvo).find((x) => x.k === p.k)!;
  return { ok: true, valor: atual };
}

/**
 * Um push novo na PR: o head do card mudou, e todo `verificado` fica com evidência velha, então
 * volta a `aberto`. `reprovado`, `inconclusivo` e `pulado` ficam como estão. Devolve quais
 * critérios foram reabertos. Repetir o mesmo head não reabre nada.
 */
export function novoHead(db: DatabaseSync, alvo: AlvoCard, head: string): Resultado<number[]> {
  prepararTabela(db);
  const repo = normalizarRepo(alvo.repo);
  if (!head || head.trim() === "") return recusa("head vazio");
  const reabertos: number[] = [];
  db.exec("BEGIN IMMEDIATE");
  try {
    const criterios = reproduzir(linhasDoCard(db, repo, alvo.card));
    if (criterios.length === 0) {
      db.exec("ROLLBACK");
      return recusa(`o card ${repo}#${alvo.card} não tem critérios`);
    }
    if (ultimoHead(db, repo, alvo.card) !== head) {
      const k0 = criterios[0].k;
      // O evento `push` é do card, mas a tabela é por critério: ele entra no primeiro `k`, sem
      // texto, e `ultimoHead` o lê pelo tipo. Os reabertos ganham o seu evento próprio.
      acrescentar(db, { repo, card: alvo.card, k: k0, tipo: "push", estado: criterios[0].estado, head, evidencia: criterios[0].evidencia, fala_id: criterios[0].fala_id });
      for (const c of criterios) {
        if (c.estado !== "verificado") continue;
        // Evidência já tirada neste head não ficou velha (o primeiro `novo_head` de um card que
        // já tinha `verificado` cai aqui).
        if (c.evidencia?.head === head) continue;
        acrescentar(db, {
          repo,
          card: alvo.card,
          k: c.k,
          tipo: "push",
          estado: "aberto",
          head,
          motivo: "push novo na PR: a evidência ficou velha",
        });
        reabertos.push(c.k);
      }
    }
    db.exec("COMMIT");
  } catch (err) {
    try {
      db.exec("ROLLBACK");
    } catch {
      /* já desfeito */
    }
    throw err;
  }
  return { ok: true, valor: reabertos };
}

/** O que a passada do grafo lê: todos os critérios de todos os cards, sem exigir que a tabela exista. */
export function lerParaGrafo(db: DatabaseSync): Criterio[] {
  const existe = db
    .prepare("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = 'criterio_eventos'")
    .get();
  if (!existe) return [];
  const cards = db
    .prepare("SELECT DISTINCT repo, card FROM criterio_eventos ORDER BY repo, card")
    .all() as unknown as { repo: string; card: number }[];
  return cards.flatMap((c) => reproduzir(linhasDoCard(db, c.repo, c.card)));
}

export const chaveCriterio = (c: Pick<Criterio, "repo" | "card" | "k">): string => `criterio:${c.repo}#${c.card}/${c.k}`;
export const chaveCard = (c: Pick<Criterio, "repo" | "card">): string => `card:${c.repo}#${c.card}`;

const ICONE: Record<Estado, string> = {
  aberto: "⬜",
  verificado: "✅",
  reprovado: "❌",
  inconclusivo: "❔",
  pulado: "⏭️",
};

/**
 * O corpo do comentário público: estado de cada critério e, de evidência, só o head e os hashes.
 * O print e o log ficam onde a política do repo manda (`local` ou `repo`), nunca no comentário.
 */
/**
 * Texto livre (do critério, do executor, da fala) vai para um comentário público: sem quebra de
 * linha, sem HTML, sem crase que abra código e sem menção que notifique alguém.
 */
function neutro(t: string): string {
  return String(t)
    .replace(/\s+/g, " ")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/@/g, "@\u200b")
    .replace(/`/g, "'");
}

export function montarComentario(criterios: Criterio[]): string {
  const linhas = criterios.map((c) => {
    const detalhe =
      c.estado === "pulado"
        ? ` — pulado a pedido humano (fala ${neutro(c.fala_id ?? "")})`
        : c.evidencia
          ? ` — head \`${neutro(c.evidencia.head.slice(0, 7))}\`, ${c.evidencia.arquivos.length} arquivo(s), executor ${neutro(c.evidencia.executor)}`
          : "";
    const hashes = c.evidencia ? c.evidencia.sha256.map((h) => `\`${neutro(h.slice(0, 12))}\``).join(" ") : "";
    return `- ${ICONE[c.estado]} **${c.k}.** ${neutro(c.texto)} _(${c.estado})_${detalhe}${hashes ? `\n  - sha256: ${hashes}` : ""}`;
  });
  return (
    `<!-- gm:criterios -->\n## Critérios de aceite\n\n${linhas.join("\n")}\n\n` +
    `<sub>Registrado pelo \`criterio\` do brain. A evidência (print, passos, log) fica fora do comentário; aqui vão só o estado e os hashes.</sub>\n`
  );
}

export interface Publicacao {
  onde: string | null;
  motivo: string;
}

/**
 * Publica o comentário público no card, e só onde `escrita.comentarioNoCard` deixa (o mesmo
 * opt-in e a mesma `alvoDoEscopo` do `lembrar`). O `gh` entra por `comentar`; com a config
 * legada (`escrita` ausente) ou fora do opt-in não publica e devolve o motivo — escopo que
 * parece card e não publica nunca falha em silêncio. Falha do `comentar` também não derruba nada:
 * o estado já está gravado.
 */
export function publicarComentario(
  criterios: Criterio[],
  escopo: string,
  entrada: EntradaAlvo,
  comentar: (alvo: string, numero: string, corpo: string) => void
): Publicacao {
  if (criterios.length === 0) return { onde: null, motivo: "sem critérios para publicar" };
  const r = alvoDoEscopo(escopo, entrada);
  if (!r.alvo || !r.numero) return { onde: null, motivo: r.motivo || "escopo não é um card" };
  try {
    comentar(r.alvo, r.numero, montarComentario(criterios));
  } catch (err) {
    return { onde: null, motivo: `falha ao comentar no GitHub: ${(err as Error).message}` };
  }
  return { onde: `${r.alvo}#${r.numero}`, motivo: "" };
}
