// O semáforo global de sessões da F4a (#113, E2): quantas sessões `claude` a esteira tem abertas ao mesmo
// tempo, somando todos os processos (um condutor por frente, o painel, o QA).
//
// Uma vaga é o arquivo `<CLAUDE_HOME>/esteira/vagas/<k>` (k de 1 ao teto), com `<pid> <ficha> <inicio>`.
// `<inicio>` é o instante de partida do processo (campo 22 de `/proc/<pid>/stat`): um PID reaproveitado
// pelo kernel tem outro início, e a vaga dele vale como morta (sem `/proc`, só o PID; arquivo antigo, de
// dois campos, idem). O Node não tem `flock`, e um processo-guarda por vaga seria mais um órfão possível;
// por isso o padrão é o da trava de QA (`qa/nucleo.mjs`, `comTrava`): o conteúdo é escrito à parte e ligado
// com `link` (atômico, falha se a vaga existe).
//
// Quem apaga uma vaga (o dono que a solta, quem recolhe vaga morta) e quem troca o PID dela faz isso sob a
// trava curta da vaga (`<k>.trava`, também por `link`): relê, confere e só então apaga. Como criar uma vaga
// só acontece com o arquivo ausente, nada muda entre a conferência e a remoção — a corrida em que um
// recolhedor levava a vaga viva de outro (rename seguido de devolução) não existe mais. Resta uma janela:
// o dono da trava curta morrer dentro dela (microssegundos) e dois processos a tomarem ao mesmo tempo.
//
// `<CLAUDE_HOME>` = `CLAUDE_CONFIG_DIR` ou `~/.claude`, como em `lib/qa-evidencia.mjs`.
import { randomBytes } from "node:crypto";
import { linkSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export const TETO_PADRAO = 3;
const SOBRA_MS = 60_000; // `.novo`/`.velha` mais velhos que isto são de processo que caiu no meio

export const pastaDeVagas = (env = process.env) => join(env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude"), "esteira", "vagas");

/** Instante de partida do processo (em ticks desde o boot), ou null sem `/proc` ou sem o processo. */
export function inicioDoProcesso(pid) {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
    // O nome do comando vem entre parênteses e pode ter espaço: os campos contam depois do último ')'.
    const campos = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
    return campos[19] || null; // campo 22 do stat; aqui o 3º é o índice 0
  } catch {
    return null;
  }
}

/** O processo `pid` existe e é o mesmo que partiu em `inicio` (quando ele foi gravado e há `/proc`). */
export function processoVivo(pid, inicio = null) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
  } catch (err) {
    if (err.code !== "EPERM") return false;
  }
  if (!inicio) return true;
  const atual = inicioDoProcesso(pid);
  return atual === null ? true : atual === String(inicio);
}

const ler = (f) => {
  try {
    return readFileSync(f, "utf8");
  } catch {
    return null;
  }
};
const campos = (conteudo) => String(conteudo).trim().split(/\s+/);
const vivoPelo = (conteudo) => {
  const [pid, , inicio] = campos(conteudo);
  return processoVivo(Number(pid), inicio || null);
};
const dormirSync = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

/** Liga `conteudo` em `arq` só se `arq` não existe. true se ligou. Arquivo com modo 0600. */
function ligarSeAusente(arq, conteudo) {
  const meu = `${arq}.${randomBytes(6).toString("hex")}.novo`;
  writeFileSync(meu, conteudo, { mode: 0o600 });
  try {
    linkSync(meu, arq);
    return true;
  } catch (err) {
    if (err.code !== "EEXIST") throw err;
    return false;
  } finally {
    rmSync(meu, { force: true });
  }
}

/**
 * Trava curta de processo por arquivo (`link` exclusivo, `<pid> <ficha> <inicio>`). Trava de dono morto é
 * tomada. Devolve a função que solta, ou null se outro processo vivo a segura. Usada sob a vaga (a trava
 * curta) e pelo condutor (um condutor por frente).
 */
export function tomarTravaDeProcesso(arq, { pid = process.pid } = {}) {
  const ficha = randomBytes(8).toString("hex");
  const conteudo = `${pid} ${ficha} ${inicioDoProcesso(pid) ?? ""}`.trim();
  for (let i = 0; i < 3; i++) {
    if (ligarSeAusente(arq, conteudo)) {
      return () => {
        const atual = ler(arq);
        if (atual !== null && campos(atual)[1] === ficha) rmSync(arq, { force: true });
      };
    }
    const visto = ler(arq);
    if (visto === null) continue;
    if (vivoPelo(visto)) return null;
    // Dono morto: tira por rename e só apaga o que foi conferido como o morto visto.
    const velha = `${arq}.${randomBytes(6).toString("hex")}.velha`;
    try {
      renameSync(arq, velha);
    } catch (err) {
      if (err.code === "ENOENT") continue;
      throw err;
    }
    if (ler(velha) !== visto) ligarSeAusente(arq, ler(velha) ?? ""); // levou a de outro: devolve
    rmSync(velha, { force: true });
  }
  return null;
}

/** Roda `fn` sob a trava curta da vaga `arq` (espera ativa curta: a seção crítica é de microssegundos). */
function sobTrava(arq, fn) {
  const limite = Date.now() + 5_000;
  for (;;) {
    const soltar = tomarTravaDeProcesso(`${arq}.trava`);
    if (soltar) {
      try {
        return fn();
      } finally {
        soltar();
      }
    }
    if (Date.now() > limite) throw new Error(`trava da vaga ${arq} presa por um processo vivo há mais de 5 s`);
    dormirSync(2);
  }
}

/**
 * Tenta tomar a vaga `arq` uma vez. Devolve `true` se agora é do dono da `ficha`, `false` se está ocupada
 * por processo vivo. Recolhe a vaga de processo morto (sob a trava curta, conferida antes de apagar).
 */
function tentar(arq, conteudo) {
  for (let i = 0; i < 3; i++) {
    if (ligarSeAusente(arq, conteudo)) return true;
    const visto = ler(arq);
    if (visto === null) continue; // sumiu entre o link e a leitura
    if (vivoPelo(visto)) return false;
    sobTrava(arq, () => {
      if (ler(arq) === visto) rmSync(arq, { force: true });
    });
  }
  return false;
}

/** Faxina: `.novo`/`.velha` que um processo caído deixou na pasta de vagas. */
function faxina(dir) {
  let nomes = [];
  try {
    nomes = readdirSync(dir);
  } catch {
    return;
  }
  const limite = Date.now() - SOBRA_MS;
  for (const n of nomes) {
    if (!/\.(novo|velha)$/.test(n)) continue;
    try {
      if (statSync(join(dir, n)).mtimeMs < limite) rmSync(join(dir, n), { force: true });
    } catch {
      /* outro já tirou */
    }
  }
}

/**
 * Cria o semáforo.
 *  - `teto`: número de vagas (padrão 3, a linha `Paralelo`);
 *  - `esperaMs` / `passoMs`: espera máxima e passo do sondador (o teste não dorme de verdade);
 *  - `antes(papel)`: gancho chamado antes de cada vaga tomada (o orçamento da task 4 pendura-se aqui); se
 *    lançar, a vaga não é tomada.
 * `reservar(papel)` devolve a função que solta (a forma que `executarPainel` aceita); ela traz `.vaga` e
 * `.trocarPid(pid)`, para passar a vaga do condutor à sessão filha sem soltá-la.
 */
export function criarVagas({ env = process.env, teto = TETO_PADRAO, esperaMs = 30 * 60 * 1000, passoMs = 100, antes = null, pid = process.pid } = {}) {
  if (!Number.isInteger(teto) || teto < 1) throw new Error(`teto de vagas inválido: ${teto}`);
  const dir = pastaDeVagas(env);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  faxina(dir);

  async function reservar(papel) {
    if (antes) await antes(papel);
    const ficha = randomBytes(8).toString("hex");
    const conteudo = `${pid} ${ficha} ${inicioDoProcesso(pid) ?? ""}`.trim();
    const limite = Date.now() + esperaMs;
    for (;;) {
      for (let k = 1; k <= teto; k++) {
        const arq = join(dir, String(k));
        if (tentar(arq, conteudo)) return entregar(arq, ficha, k);
      }
      if (Date.now() > limite) throw new Error(`sem vaga de sessão: as ${teto} estão ocupadas há mais de ${esperaMs} ms`);
      await dormir(passoMs);
    }
  }

  function entregar(arq, ficha, k) {
    let solta = false;
    const minha = () => {
      const atual = ler(arq);
      return atual !== null && campos(atual)[1] === ficha;
    };
    const liberar = () => {
      if (solta) return;
      solta = true;
      // Só solta a que ainda é sua: se foi recolhida e tomada por outro, a ficha não confere.
      sobTrava(arq, () => {
        if (minha()) rmSync(arq, { force: true });
      });
    };
    liberar.vaga = k;
    liberar.ficha = ficha;
    /** Troca o PID gravado (o do condutor pelo da filha). Falso se a vaga já não é nossa. */
    liberar.trocarPid = (novoPid) => {
      if (solta) return false;
      return sobTrava(arq, () => {
        if (!minha()) return false;
        const meu = `${arq}.${randomBytes(6).toString("hex")}.novo`;
        writeFileSync(meu, `${novoPid} ${ficha} ${inicioDoProcesso(novoPid) ?? ""}`.trim(), { mode: 0o600 });
        try {
          renameSync(meu, arq); // atômico: a vaga nunca fica sem dono
        } finally {
          rmSync(meu, { force: true });
        }
        return true;
      });
    };
    return liberar;
  }

  /** Quantas vagas estão ocupadas por processo vivo agora. */
  function ocupadas() {
    let n = 0;
    for (let k = 1; k <= teto; k++) {
      const c = ler(join(dir, String(k)));
      if (c !== null && vivoPelo(c)) n++;
    }
    return n;
  }

  return { dir, teto, reservar, ocupadas };
}
