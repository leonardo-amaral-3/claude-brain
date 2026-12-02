// O semáforo global de sessões da F4a (#113, E2): quantas sessões `claude` a esteira tem abertas ao mesmo
// tempo, somando todos os processos (um condutor por frente, o painel, o QA).
//
// Uma vaga é o arquivo `<CLAUDE_HOME>/esteira/vagas/<k>` (k de 1 ao teto), com `<pid> <ficha>`. O Node não
// tem `flock`, e um processo-guarda por vaga seria mais um órfão possível; por isso o padrão é o da trava
// de QA (`qa/nucleo.mjs`, `comTrava`): o conteúdo é escrito à parte e ligado com `link` (atômico, falha se
// a vaga existe); vaga de PID morto é tomada por `rename` e conferida (se o rename levou uma vaga viva
// recém-criada, devolve-a); só se solta a vaga que ainda é sua (a ficha confere).
//
// `<CLAUDE_HOME>` = `CLAUDE_CONFIG_DIR` ou `~/.claude`, como em `lib/qa-evidencia.mjs`.
import { randomBytes } from "node:crypto";
import { linkSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export const TETO_PADRAO = 3;

export const pastaDeVagas = (env = process.env) => join(env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude"), "esteira", "vagas");

function vivo(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code === "EPERM";
  }
}

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
const ler = (f) => {
  try {
    return readFileSync(f, "utf8");
  } catch {
    return null;
  }
};
const pidDe = (conteudo) => Number(String(conteudo).trim().split(/\s+/)[0]);

/**
 * Tenta tomar a vaga `arq` uma vez. Devolve `true` se agora é do dono da `ficha`, `false` se está ocupada
 * por PID vivo. Recolhe a vaga de PID morto (rename conferido).
 */
function tentar(arq, pid, ficha) {
  for (;;) {
    const meu = `${arq}.${randomBytes(6).toString("hex")}.novo`;
    writeFileSync(meu, `${pid} ${ficha}`);
    let peguei = false;
    try {
      linkSync(meu, arq);
      peguei = true;
    } catch (err) {
      if (err.code !== "EEXIST") throw err;
    } finally {
      rmSync(meu, { force: true });
    }
    if (peguei) return true;

    const visto = ler(arq);
    if (visto === null) continue; // sumiu entre o link e a leitura
    const dono = pidDe(visto);
    if (Number.isInteger(dono) && dono > 0 && vivo(dono)) return false;
    const velha = `${arq}.${randomBytes(6).toString("hex")}.velha`;
    try {
      renameSync(arq, velha);
    } catch (err) {
      if (err.code === "ENOENT") continue; // outro já a recolheu
      throw err;
    }
    if (ler(velha) !== visto) {
      // Entre a leitura e o rename a vaga morta saiu e outra, viva, entrou: devolve-a.
      try {
        linkSync(velha, arq);
      } catch {
        /* já há outra no lugar */
      }
    }
    rmSync(velha, { force: true });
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
  mkdirSync(dir, { recursive: true });

  async function reservar(papel) {
    if (antes) await antes(papel);
    const ficha = randomBytes(8).toString("hex");
    const limite = Date.now() + esperaMs;
    for (;;) {
      for (let k = 1; k <= teto; k++) {
        const arq = join(dir, String(k));
        if (tentar(arq, pid, ficha)) return entregar(arq, ficha, k);
      }
      if (Date.now() > limite) throw new Error(`sem vaga de sessão: as ${teto} estão ocupadas há mais de ${esperaMs} ms`);
      await dormir(passoMs);
    }
  }

  function entregar(arq, ficha, k) {
    let solta = false;
    const liberar = () => {
      if (solta) return;
      solta = true;
      // Só solta a que ainda é sua: se foi recolhida e tomada por outro, a ficha não confere.
      const atual = ler(arq);
      if (atual !== null && atual.trim().split(/\s+/)[1] === ficha) rmSync(arq, { force: true });
    };
    liberar.vaga = k;
    liberar.ficha = ficha;
    /** Troca o PID gravado (o do condutor pelo da filha). Falso se a vaga já não é nossa. */
    liberar.trocarPid = (novoPid) => {
      if (solta) return false;
      const atual = ler(arq);
      if (atual === null || atual.trim().split(/\s+/)[1] !== ficha) return false;
      const meu = `${arq}.${randomBytes(6).toString("hex")}.novo`;
      writeFileSync(meu, `${novoPid} ${ficha}`);
      try {
        renameSync(meu, arq); // atômico: a vaga nunca fica sem dono
      } finally {
        rmSync(meu, { force: true });
      }
      return true;
    };
    return liberar;
  }

  /** Quantas vagas estão ocupadas por PID vivo agora. */
  function ocupadas() {
    let n = 0;
    for (let k = 1; k <= teto; k++) {
      const c = ler(join(dir, String(k)));
      if (c !== null && vivo(pidDe(c))) n++;
    }
    return n;
  }

  return { dir, teto, reservar, ocupadas };
}
