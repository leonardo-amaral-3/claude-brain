#!/usr/bin/env node
// Testa `skills/_esteira/lib/vagas.mjs` (F4a, task 1): o semáforo global entre processos. Usa
// CLAUDE_CONFIG_DIR temporário e processos filhos de verdade. Sem rede, sem `claude`, sem `gh`.
// Uso: node scripts/vagas-teste.mjs — sai 0 se tudo passa, 1 se algo falha.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const aqui = dirname(fileURLToPath(import.meta.url));
const lib = join(aqui, "..", "plugins", "gm", "skills", "_esteira", "lib", "vagas.mjs");
const { criarVagas, pastaDeVagas, inicioDoProcesso, processoVivo, tomarTravaDeProcesso } = await import(pathToFileURL(lib).href);

let falhas = 0;
const afirmar = (ok, msg) => {
  if (!ok) {
    falhas++;
    console.error(`FALHOU: ${msg}`);
  } else console.log(`ok: ${msg}`);
};

const casa = mkdtempSync(join(tmpdir(), "vagas-"));
let n = 0;
const novoEnv = () => ({ ...process.env, CLAUDE_CONFIG_DIR: join(casa, `h${++n}`) });

// Filho: pede uma vaga, registra início/fim com o relógio, segura `seg` ms.
const filhoSrc = (env, log, teto, seg) => `
import { appendFileSync } from "node:fs";
const { criarVagas } = await import(${JSON.stringify(pathToFileURL(lib).href)});
const v = criarVagas({ teto: ${teto}, passoMs: 10, esperaMs: 60000 });
const lib = await v.reservar("t");
appendFileSync(${JSON.stringify(log)}, "I " + process.pid + " " + Date.now() + "\\n");
await new Promise((r) => setTimeout(r, ${seg}));
appendFileSync(${JSON.stringify(log)}, "F " + process.pid + " " + Date.now() + "\\n");
lib();
`;
const rodarFilhos = (env, log, teto, qtd, seg) =>
  Promise.all(
    Array.from({ length: qtd }, () =>
      new Promise((res) => spawn(process.execPath, ["--input-type=module", "-e", filhoSrc(env, log, teto, seg)], { env, stdio: "inherit" }).on("exit", res)),
    ),
  );
const intervalos = (log) => {
  const m = new Map();
  for (const l of readFileSync(log, "utf8").trim().split("\n")) {
    const [t, pid, ms] = l.split(" ");
    const o = m.get(pid) || {};
    o[t] = Number(ms);
    m.set(pid, o);
  }
  return [...m.values()];
};
const maxJuntos = (iv) => {
  let max = 0;
  for (const a of iv) max = Math.max(max, iv.filter((b) => b.I <= a.I && b.F > a.I).length);
  return max;
};

// 1. Teto 1, dois processos: nunca juntos.
{
  const env = novoEnv();
  const log = join(casa, "log1");
  writeFileSync(log, "");
  await rodarFilhos(env, log, 1, 2, 300);
  const iv = intervalos(log);
  afirmar(iv.length === 2 && maxJuntos(iv) === 1, "teto 1 com 2 processos: intervalos não se sobrepõem");
}

// 2. Teto 3, 5 pedidos: 3 juntos.
{
  const env = novoEnv();
  const log = join(casa, "log2");
  writeFileSync(log, "");
  await rodarFilhos(env, log, 3, 5, 400);
  const iv = intervalos(log);
  afirmar(iv.length === 5 && maxJuntos(iv) === 3, `teto 3 com 5 pedidos: no máximo 3 juntos (viu ${maxJuntos(iv)})`);
}

// 3. Vaga de PID morto é recolhida.
{
  const env = novoEnv();
  const v = criarVagas({ env, teto: 1, passoMs: 5, esperaMs: 500 });
  const morto = spawnSync(process.execPath, ["-e", "0"]).pid; // já saiu
  writeFileSync(join(v.dir, "1"), `${morto} ficha-velha`);
  const lib = await v.reservar("x");
  afirmar(lib.vaga === 1 && readFileSync(join(v.dir, "1"), "utf8").startsWith(`${process.pid} `), "vaga de PID morto é recolhida");
  lib();
  afirmar(!existsSync(join(v.dir, "1")), "soltar remove a vaga");
}

// 4. Vaga de outro dono nunca é solta; espera estoura com mensagem.
{
  const env = novoEnv();
  const v = criarVagas({ env, teto: 1, passoMs: 5, esperaMs: 100 });
  const lib = await v.reservar("a");
  let erro = null;
  await v.reservar("b").catch((e) => (erro = e));
  afirmar(erro && /sem vaga/.test(erro.message), "teto cheio: a espera desiste com o motivo");
  writeFileSync(join(v.dir, "1"), `${process.pid} outra-ficha`); // outro dono ficou com a vaga
  lib();
  afirmar(existsSync(join(v.dir, "1")) && readFileSync(join(v.dir, "1"), "utf8").includes("outra-ficha"), "só solta a vaga que ainda é sua");
  afirmar(lib.trocarPid(1) === false, "trocarPid recusa vaga que não é mais sua");
}

// 5. Troca de PID mantém a vaga; vaga ocupa enquanto o PID novo viver e vira recolhível quando morre.
{
  const env = novoEnv();
  const v = criarVagas({ env, teto: 1, passoMs: 5, esperaMs: 100 });
  const lib = await v.reservar("a");
  const filha = spawn(process.execPath, ["-e", "setTimeout(()=>{},3000)"]);
  afirmar(lib.trocarPid(filha.pid) === true, "trocarPid devolve true");
  const conteudo = readFileSync(join(v.dir, "1"), "utf8");
  afirmar(conteudo.startsWith(`${filha.pid} `) && conteudo.split(" ")[1] === lib.ficha, "a vaga guarda o PID da filha e a mesma ficha");
  const outro = criarVagas({ env, teto: 1, passoMs: 5, esperaMs: 80 });
  let erro = null;
  await outro.reservar("b").catch((e) => (erro = e));
  afirmar(!!erro && v.ocupadas() === 1, "com a filha viva a vaga segue ocupada (mesmo se o condutor caísse)");
  filha.kill("SIGKILL");
  await new Promise((r) => filha.on("exit", r));
  const lib2 = await outro.reservar("b");
  afirmar(lib2.vaga === 1, "filha morta: a vaga é recolhida");
  lib2();
}

// 6. Gancho antes de cada vaga tomada; se lança, nada é tomado.
{
  const env = novoEnv();
  const vistos = [];
  const v = criarVagas({ env, teto: 2, antes: (p) => { vistos.push(p); if (p === "estoura") throw new Error("orçamento"); } });
  const l = await v.reservar("a");
  let erro = null;
  await v.reservar("estoura").catch((e) => (erro = e));
  afirmar(vistos.join() === "a,estoura" && erro?.message === "orçamento" && v.ocupadas() === 1, "o gancho roda antes da vaga e pode recusá-la");
  l();
}

// 7. Pasta segue CLAUDE_CONFIG_DIR.
{
  const env = novoEnv();
  afirmar(pastaDeVagas(env) === join(env.CLAUDE_CONFIG_DIR, "esteira", "vagas"), "pasta em <CLAUDE_HOME>/esteira/vagas");
}

// 8. PID reaproveitado: a vaga guarda o início do processo; PID vivo com outro início vale como morto.
{
  const env = novoEnv();
  const v = criarVagas({ env, teto: 1, passoMs: 5, esperaMs: 300 });
  const meu = inicioDoProcesso(process.pid);
  afirmar(meu === null || processoVivo(process.pid, meu), "o próprio processo, com o início certo, está vivo");
  if (meu !== null) {
    afirmar(!processoVivo(process.pid, "1"), "mesmo PID com outro início vale como morto (PID reaproveitado)");
    writeFileSync(join(v.dir, "1"), `${process.pid} ficha-de-outro 1`);
    const l = await v.reservar("x");
    afirmar(l.vaga === 1 && readFileSync(join(v.dir, "1"), "utf8").split(" ")[1] === l.ficha, "vaga de PID reaproveitado é recolhida");
    l();
  } else console.log("ok: (sem /proc: o caso do PID reaproveitado não se aplica)");
}

// 9. Vários processos disputando a mesma vaga morta: a recolha nunca dá a vaga a dois (teto 1).
{
  const env = novoEnv();
  const log = join(casa, "log9");
  writeFileSync(log, "");
  const v = criarVagas({ env, teto: 1 });
  const morto = spawnSync(process.execPath, ["-e", "0"]).pid;
  writeFileSync(join(v.dir, "1"), `${morto} ficha-morta`);
  await rodarFilhos(env, log, 1, 6, 60);
  const iv = intervalos(log);
  afirmar(iv.length === 6 && maxJuntos(iv) === 1, `6 processos sobre uma vaga morta: nunca dois juntos (viu ${maxJuntos(iv)})`);
}

// 10. Faxina: `.novo` velho de processo caído sai na criação do semáforo; trava de processo exclusiva.
{
  const env = novoEnv();
  const v0 = criarVagas({ env, teto: 1 });
  const sobra = join(v0.dir, "1.abc.novo");
  writeFileSync(sobra, "x");
  const { utimesSync } = await import("node:fs");
  utimesSync(sobra, new Date(Date.now() - 120_000), new Date(Date.now() - 120_000));
  criarVagas({ env, teto: 1 });
  afirmar(!existsSync(sobra), "`.novo` órfão mais velho que 1 min é removido");
  const trava = join(casa, "trava-condutor");
  const s1 = tomarTravaDeProcesso(trava);
  const s2 = tomarTravaDeProcesso(trava);
  afirmar(typeof s1 === "function" && s2 === null, "trava de processo: o segundo não entra enquanto o primeiro vive");
  s1();
  const morto = spawnSync(process.execPath, ["-e", "0"]).pid;
  writeFileSync(trava, `${morto} ficha`);
  const s3 = tomarTravaDeProcesso(trava);
  afirmar(typeof s3 === "function", "trava de dono morto é tomada");
  s3();
}

rmSync(casa, { recursive: true, force: true });
process.exit(falhas ? 1 : 0);
