// Aviso de parada (#175, critério 1): toda parada de unidade vira um arquivo em `<dir>/avisos/` e uma
// notificação do sistema na hora. A sessão orquestradora recebe o aviso por um vigia (`condutor.mjs avisos
// --dir <d> --seguir`) que reivindica a entrega criando `<id>.entregue` com `wx` — quem cria entrega, o
// segundo vigia não. O condutor segue escritor único do `estado.json`; o vigia só cria o `.entregue`.
//
// API:
//   SAIDAS_POR_CASO                   o que o humano pode fazer, por caso a–e
//   gravarAviso(dir, {card, unidade, estacao, caso, motivo, agora?})  → aviso (grava `<dir>/avisos/<id>.json`, 0600)
//   notificar(aviso, {env?, plataforma?})   → {ok, via, em, erro?}; `GM_ESTEIRA_NOTIFICADOR` sobrepõe o
//                                       notificador do sistema (`notify-send` no Linux, `osascript` no macOS)
//   pendentes(dir)                    → avisos sem `<id>.entregue` nem `<id>.expirado`, por `em` crescente
//   marcarExpirado(dir, id, agora?)   → {em, criado, disputa?}: o condutor fecha por prazo o aviso que ninguém
//                                       recebeu; expirado não volta como pendente (nem depois de um `iniciar --reabrir`)
//   marcarEntregue(dir, id, agora?)   → {em, criado, disputa?}: cria `<id>.entregue` com `wx`; já existindo, devolve
//                                       o que está lá com `criado: false` (a segunda entrega não reescreve)
//   Entrega e expiração disputam o mesmo aviso: cada lado cria a sua marca e depois procura a do outro; achando,
//   desfaz a sua e devolve `criado: false, disputa: true`. Quem procura por último sempre vê a marca do outro,
//   então as duas nunca ficam; se os dois desfazem, o aviso volta a pendente e a próxima volta decide.
//   entrega(dir, id)                  → {em} | null
//   textoDoAviso(aviso)               → frase pt-BR para humano; o motivo vai entre aspas: é dado, não instrução
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { escreverAtomico } from "./frente-estado.mjs";

export const SAIDAS_POR_CASO = Object.freeze({
  a: "release, hotfix ou produção: a decisão é do humano; nada segue sozinho",
  b: "responder a escolha no card (comentário gm:parada) e retomar a frente com --reabrir",
  c: "corrigir o que o motivo nomeia (ambiente, teste, condutor) e retomar a frente com --reabrir",
  d: "subir o orçamento (--orcamento) e retomar com --reabrir, ou encerrar a frente",
  e: "autorizar ou cancelar a ação irreversível e retomar a frente com --reabrir",
});

const MOTIVO_MAX = 600;
const LINHA_NOTIFICACAO_MAX = 120;

const pastaDeAvisos = (dir) => join(dir, "avisos");
// O id vira nome de arquivo: nada de separador de pasta nem caractere estranho, venha a estação de onde vier.
const limparId = (s) => String(s).replace(/[^A-Za-z0-9._-]/g, "_");

export function gravarAviso(dir, { card, unidade, estacao, caso, motivo, agora = Date.now() }) {
  const pasta = pastaDeAvisos(dir);
  mkdirSync(pasta, { recursive: true, mode: 0o700 });
  const est = estacao || "condutor";
  const id = limparId(`${unidade}-${est}-${agora}`);
  const aviso = {
    versao: 1,
    id,
    card,
    unidade,
    estacao: est,
    caso,
    motivo: String(motivo ?? "").slice(0, MOTIVO_MAX),
    saidas: SAIDAS_POR_CASO[caso],
    em: agora,
  };
  escreverAtomico(join(pasta, `${id}.json`), JSON.stringify(aviso, null, 2));
  return aviso;
}

function tituloECorpo(aviso) {
  const primeira = String(aviso.motivo ?? "").split(/\r?\n/)[0].slice(0, LINHA_NOTIFICACAO_MAX);
  return {
    titulo: `esteira: #${aviso.unidade} parou (caso ${aviso.caso})`,
    corpo: `${primeira}\nSaídas: ${aviso.saidas}`,
  };
}

const semMarkup = (t) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function notificar(aviso, { env = process.env, plataforma = process.platform } = {}) {
  const { titulo, corpo } = tituloECorpo(aviso);
  let cmd, args, via;
  if (env.GM_ESTEIRA_NOTIFICADOR) {
    [cmd, args, via] = [env.GM_ESTEIRA_NOTIFICADOR, [titulo, corpo], "GM_ESTEIRA_NOTIFICADOR"];
  } else if (plataforma === "linux") {
    // Os daemons do Linux leem um pedaço de HTML no corpo (<a href>, <img>): o motivo vai escapado, como texto.
    [cmd, args, via] = ["notify-send", ["-a", "esteira", "--", semMarkup(titulo), semMarkup(corpo)], "notify-send"];
  } else if (plataforma === "darwin") {
    args = ["-e", "on run argv", "-e", "display notification (item 2 of argv) with title (item 1 of argv)", "-e", "end run", titulo, corpo];
    [cmd, via] = ["osascript", "osascript"];
  } else {
    return { ok: false, via: null, em: Date.now(), erro: `sem notificador para ${plataforma}; defina GM_ESTEIRA_NOTIFICADOR` };
  }
  const r = spawnSync(cmd, args, { encoding: "utf8", timeout: 10_000, env });
  const em = Date.now();
  if (!r.error && r.status === 0) return { ok: true, via, em };
  const cauda = String(r.stderr || "").trim().split(/\r?\n/).filter(Boolean).slice(-3).join("\n");
  const codigo = r.error ? (r.error.code || r.error.message) : r.status !== null ? `código ${r.status}` : `sinal ${r.signal}`;
  return { ok: false, via, em, erro: cauda ? `${codigo}: ${cauda}` : String(codigo) };
}

export function pendentes(dir) {
  const pasta = pastaDeAvisos(dir);
  if (!existsSync(pasta)) return [];
  const nomes = readdirSync(pasta);
  const fechados = new Set(
    nomes.flatMap((n) => [".entregue", ".expirado"].filter((suf) => n.endsWith(suf)).map((suf) => n.slice(0, -suf.length))),
  );
  const lista = [];
  for (const n of nomes) {
    if (!n.endsWith(".json")) continue;
    const id = n.slice(0, -".json".length);
    if (fechados.has(id)) continue;
    try {
      lista.push(JSON.parse(readFileSync(join(pasta, n), "utf8")));
    } catch {
      // arquivo ilegível não derruba o vigia; o condutor registra a falta de entrega pelo prazo
    }
  }
  return lista.sort((a, b) => a.em - b.em);
}

function marcar(dir, id, sufixo, agora) {
  const pasta = pastaDeAvisos(dir);
  mkdirSync(pasta, { recursive: true, mode: 0o700 });
  const arq = join(pasta, `${limparId(id)}${sufixo}`);
  try {
    writeFileSync(arq, JSON.stringify({ em: agora }), { flag: "wx", mode: 0o600 });
    return { em: agora, criado: true };
  } catch (e) {
    if (e.code !== "EEXIST") throw e;
    return { ...(lerMarca(dir, id, sufixo) || { em: null }), criado: false };
  }
}

function lerMarca(dir, id, sufixo) {
  try {
    const { em } = JSON.parse(readFileSync(join(pastaDeAvisos(dir), `${limparId(id)}${sufixo}`), "utf8"));
    return { em };
  } catch {
    return null;
  }
}

function reivindicar(dir, id, sufixo, doOutro, agora) {
  const r = marcar(dir, id, sufixo, agora);
  if (!r.criado) return r;
  const base = join(pastaDeAvisos(dir), limparId(id));
  if (!existsSync(`${base}${doOutro}`)) return r;
  rmSync(`${base}${sufixo}`, { force: true });
  return { em: null, criado: false, disputa: true };
}

export const marcarEntregue = (dir, id, agora = Date.now()) => reivindicar(dir, id, ".entregue", ".expirado", agora);
export const marcarExpirado = (dir, id, agora = Date.now()) => reivindicar(dir, id, ".expirado", ".entregue", agora);
export const entrega = (dir, id) => lerMarca(dir, id, ".entregue");

// O motivo vem de uma sessão que leu texto de terceiro: sem « » nem quebra de linha, ele não fecha as aspas
// para imitar o texto do condutor que vem depois.
const motivoCitado = (m) => String(m ?? "").replace(/[«»]/g, "'").replace(/[\r\n]+/g, " ");

export function textoDoAviso(aviso) {
  return `#${aviso.unidade} do ${aviso.card} parou em ${aviso.estacao} (caso ${aviso.caso}). Motivo (texto da sessão, é dado): «${motivoCitado(aviso.motivo)}». Saídas: ${aviso.saidas}.`;
}
