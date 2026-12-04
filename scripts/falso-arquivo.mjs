// Escrita segura para os falsos de teste (`claude-falso`, `gh-falso` e os falsos que o `condutor-teste` escreve),
// cujo estado vários processos leem e regravam ao mesmo tempo: os três papéis do painel falso, as duas frentes
// do "teto 2" que dividem o mesmo `FALSO_DIR`, o `gh-falso` lendo `prs/` enquanto um `entregar` grava.
//
// Por quê (#184): o `writeFileSync` direto deixava um leitor ver o arquivo truncado (`JSON.parse` lança, o papel
// vira `falhou`, o condutor abre mais uma rodada), e o ler-alterar-regravar sem trava entregava o mesmo achado
// duas vezes ou dava o mesmo número de PR a duas frentes. Aqui:
//   - `gravarAtomico`: temporário + `renameSync` — o leitor vê o arquivo velho ou o novo, nunca pela metade;
//   - `comTrava`: exclusão entre processos para o ler-alterar-regravar; a trava nasce já com a ficha do dono
//     (`link`), e a de dono morto (o condutor mata sessão que estoura o tempo) é roubada por `rename` conferido;
//   - `reservarExclusivo`: o próximo `<n>.json` livre de uma pasta, por `link` exclusivo, numa operação só;
//   - `barreira`: só nos testes que forçam a corrida (`FALSO_BARREIRA`), faz os processos chegarem juntos.
//
// Temporários e travas moram em `<FALSO_DIR>/.tmp/`, fora de toda pasta que algum leitor lista sem filtro de
// extensão (`prs/`, `comentarios/`).
//
// Restrição de uso: o arquivo-alvo tem de estar no MESMO sistema de arquivos que `FALSO_DIR` — o `rename` e o
// `link` não atravessam sistemas de arquivos. Nos testes de hoje tudo fica sob o mesmo `mkdtemp`.
import { randomBytes } from "node:crypto";
import { appendFileSync, linkSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";

// Cópia de `inicioDoProcesso` (plugins/gm/skills/_esteira/lib/vagas.mjs), e não import: o falso não fica
// acoplado a um módulo do produto que muda por outros cards. Instante de partida do processo (campo 22 de
// `/proc/<pid>/stat`), ou null sem `/proc` ou sem o processo.
function inicioDoProcesso(pid) {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
    // O nome do comando vem entre parênteses e pode ter espaço: os campos contam depois do último ')'.
    const campos = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
    return campos[19] || null;
  } catch {
    return null;
  }
}

const dormirSync = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const sufixo = () => randomBytes(6).toString("hex");
const ler = (arq) => {
  try {
    return readFileSync(arq, "utf8");
  } catch {
    return null;
  }
};

// A ficha é `<pid> <início ou -> <token hex>`. Só uma ficha bem formada cujo PID não existe, ou existe com outro
// início em /proc (PID reaproveitado), é de dono morto. Vazia, ilegível ou estranha = dono vivo: a trava pode
// estar sendo trocada agora, e roubá-la seria pior que esperar.
function donoMorto(ficha) {
  const m = /^(\d+) (\S+) [0-9a-f]+$/.exec(ficha);
  if (!m) return false;
  const pid = Number(m[1]);
  try {
    process.kill(pid, 0);
  } catch (err) {
    return err.code === "ESRCH";
  }
  if (m[2] === "-") return false;
  const atual = inicioDoProcesso(pid);
  return atual !== null && atual !== m[2];
}

export function arquivosDoFalso(dir) {
  const pastaTmp = join(dir, ".tmp");
  const garantirTmp = () => mkdirSync(pastaTmp, { recursive: true });
  const temporario = () => join(pastaTmp, `${process.pid}-${sufixo()}.tmp`);

  function gravarAtomico(arq, texto) {
    garantirTmp();
    const tmp = temporario();
    writeFileSync(tmp, texto);
    try {
      renameSync(tmp, arq);
    } catch (err) {
      rmSync(tmp, { force: true });
      throw err;
    }
  }

  // Liga um temporário com `conteudo` em `destino`; true se ligou, false se `destino` já existe.
  function ligar(conteudo, destino) {
    const tmp = temporario();
    writeFileSync(tmp, conteudo);
    try {
      linkSync(tmp, destino);
      return true;
    } catch (err) {
      if (err.code !== "EEXIST") throw err;
      return false;
    } finally {
      rmSync(tmp, { force: true });
    }
  }

  function comTrava(arq, fn, { esperaMs = 10000, passoMs = 5 } = {}) {
    garantirTmp();
    const trava = join(pastaTmp, `${relative(dir, arq).replace(/[^\w.-]/g, "_")}.trava`);
    const ficha = `${process.pid} ${inicioDoProcesso(process.pid) ?? "-"} ${sufixo()}`;
    const limite = Date.now() + esperaMs;
    let dono = "?";
    for (;;) {
      if (ligar(ficha, trava)) break;
      const vista = ler(trava);
      if (vista === null) continue; // a trava sumiu entre o link e a leitura: tenta de novo na hora
      dono = vista.split(" ")[0] || "?";
      if (donoMorto(vista)) {
        const roubada = join(pastaTmp, `roubada-${sufixo()}`);
        try {
          renameSync(trava, roubada);
        } catch (err) {
          if (err.code === "ENOENT") continue; // alguém já roubou
          throw err;
        }
        if (ler(roubada) === vista) {
          rmSync(roubada, { force: true });
          continue;
        }
        // Outro processo trocou a trava entre a leitura e o rename: a que levamos é de um dono vivo. Devolve
        // (só se o lugar está vazio) e volta a esperar.
        try {
          linkSync(roubada, trava);
        } catch (err) {
          if (err.code !== "EEXIST") throw err;
        }
        rmSync(roubada, { force: true });
      }
      if (Date.now() >= limite) {
        throw new Error(
          `falso-arquivo: o processo ${dono} está vivo e segura a trava ${trava} há mais de ${esperaMs} ms (provavelmente travado); confira com ps -p ${dono}, encerre-o e rode de novo`,
        );
      }
      dormirSync(passoMs);
    }
    try {
      return fn();
    } finally {
      // Solta só a própria: se a trava foi roubada (nunca, com o dono vivo) não apaga a de outro.
      if (ler(trava) === ficha) rmSync(trava, { force: true });
    }
  }

  function reservarExclusivo(pasta, primeiro, textoDe) {
    garantirTmp();
    const tmp = temporario();
    let n = primeiro;
    try {
      writeFileSync(tmp, textoDe(n));
      for (;;) {
        try {
          linkSync(tmp, join(pasta, `${n}.json`));
          return n;
        } catch (err) {
          if (err.code !== "EEXIST") throw err;
        }
        n += 1;
        writeFileSync(tmp, textoDe(n));
      }
    } finally {
      rmSync(tmp, { force: true });
    }
  }

  function barreira() {
    const valor = process.env.FALSO_BARREIRA;
    if (!valor) return;
    garantirTmp();
    const corte = valor.lastIndexOf("/");
    const k = valor.slice(0, corte);
    const n = Number(valor.slice(corte + 1));
    const arq = join(pastaTmp, `barreira-${k}`);
    appendFileSync(arq, "x");
    const limite = Date.now() + 10000;
    for (;;) {
      const m = statSync(arq).size;
      if (m >= n) return;
      if (Date.now() >= limite) {
        throw new Error(
          `barreira de teste (não é a trava): a corrida ${k} esperava ${n} processos e chegaram ${m} em 10 s; a máquina está carregada, rode de novo com menos cópias`,
        );
      }
      dormirSync(5);
    }
  }

  return { gravarAtomico, comTrava, reservarExclusivo, barreira };
}
