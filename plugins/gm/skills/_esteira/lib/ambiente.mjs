// Ambiente de uma worktree do condutor (#175, critério 2): prover o `node_modules` de cada lockfile versionado
// antes de despachar a sessão, em vez de parar com "node_modules faltando".
//
// Para cada pasta com lockfile versionado (e `package.json` ao lado):
// - lockfile igual (sha256) ao do checkout principal e `node_modules` lá → ligação (junction no Windows) ao
//   `node_modules` do checkout: não enche disco e a árvore é a mesma;
// - senão, instalação congelada (`npm ci`, `yarn|pnpm install --frozen-lockfile`), e só se o lockfile for o
//   mesmo de `<base>` — dependência que já passou por PR e merge — e o `package.json` e a configuração do
//   instalador (`.npmrc`, `.yarnrc`, `.yarnrc.yml`, `pnpm-workspace.yaml`, na pasta e na raiz) também: os scripts
//   de ciclo de vida do pacote raiz e o `.npmrc` não estão no lockfile. Qualquer um mudado pela branch →
//   `falhou` (pede olho humano). O instalador recebe só as variáveis de `ENV_INSTALADOR`: tokens e chaves do
//   ambiente do condutor não chegam aos scripts dos pacotes. `HOME` passa (o instalador precisa dele), então o
//   que mora em arquivo na casa do usuário continua legível por eles. A guarda cobre o lockfile, o `package.json`
//   e a configuração do instalador — não um arquivo do repo que um script de ciclo de vida chame (`node
//   scripts/x.js` num `postinstall`): esse roda na versão da branch. É o mesmo raio da sessão despachada, que já
//   roda código da branch com o env inteiro.
// - a instalação é `spawn` assíncrono, nunca `spawnSync`: o batimento do condutor segue durante ela.
//
// CUSTO: o condutor chama isto para a worktree da unidade e para cada worktree de task, sempre com o checkout
// principal como fonte. Com o lockfile do checkout diferente do da branch (checkout noutra branch, ou atrás da
// base), nada liga: cada worktree roda a sua instalação, em série, e o disco gasto é N × a árvore (N = unidade +
// tasks da onda). O freio é o mínimo de disco (2 GB, ou `GM_FRENTE_DISCO_MIN_MB`): abaixo dele, antes de cada
// instalação, `falhou` com "disco abaixo do mínimo" em vez de encher o disco no meio do `npm ci`.
//
// ATENÇÃO: numa worktree com `node_modules` LIGADO nunca se roda instalador (`npm install`, `npm ci`, `yarn`,
// `pnpm`): ele escreveria na árvore do checkout principal, que pode ser a da instalação viva. A ligação só confere
// o lockfile contra o da fonte (o checkout), nunca contra `<base>`: com o checkout na mesma dependência nova, a
// worktree liga sem olho humano — e sem instalar nada. Lockfile diferente da fonte tira a ligação, e aí só se
// instala o que é igual a `<base>`.
//
// Uso: node ambiente.mjs --worktree <dir> --checkout <dir> [--base <ref>]   (padrão origin/dev)
//      imprime o resultado em JSON numa linha; sai 0 sem `falhou`, 1 com algum `falhou`, 2 em erro de argumento.
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, lstatSync, readFileSync, realpathSync, rmSync, statfsSync, statSync, symlinkSync } from "node:fs";
import { join, posix, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const LOCKFILES = Object.freeze({
  "package-lock.json": ["npm", ["ci"]],
  "yarn.lock": ["yarn", ["install", "--frozen-lockfile"]],
  "pnpm-lock.yaml": ["pnpm", ["install", "--frozen-lockfile"]],
});

export const ENV_INSTALADOR = Object.freeze({
  nomes: Object.freeze(["PATH", "HOME", "USERPROFILE", "APPDATA", "LOCALAPPDATA", "SYSTEMROOT", "TEMP", "TMP", "TMPDIR", "LANG", "LC_ALL"]),
  prefixos: Object.freeze(["npm_config_", "NPM_CONFIG_", "YARN_", "PNPM_"]),
});

// Arquivos que o instalador lê e que podem rodar código ou mudar de onde ele baixa: na pasta do lockfile e na raiz.
export const CONFIG_INSTALADOR = Object.freeze(["package.json", ".npmrc", ".yarnrc", ".yarnrc.yml", "pnpm-workspace.yaml"]);

const INSTALAR_MS = 900_000;
const DISCO_MIN_MB = 2048; // o mínimo padrão do item Ambiente do CLAUDE.md
const MAX_STDERR = 64 * 1024; // guarda só o fim do stderr: o detalhe leva as 5 últimas linhas

/** O ambiente que passa para o instalador: só os nomes e prefixos de `ENV_INSTALADOR`. */
export function envFiltrado(env = process.env) {
  const fora = {};
  for (const [k, v] of Object.entries(env)) {
    if (v === undefined) continue;
    // No Windows o nome vem como `Path`/`SystemRoot`: os nomes comparam sem caixa, os prefixos como estão.
    if (ENV_INSTALADOR.nomes.includes(k.toUpperCase()) || ENV_INSTALADOR.prefixos.some((p) => k.startsWith(p))) fora[k] = v;
  }
  return fora;
}

/** `spawn` assíncrono promisificado: `{ status, stderr, timeout, erro }`; `SIGTERM` no prazo. Nunca lança. */
export function instalarPadrao(cmd, args, { cwd, env, timeout = INSTALAR_MS, shell = false } = {}) {
  return new Promise((res) => {
    let stderr = "";
    let estourou = false;
    let filho;
    try {
      filho = spawn(cmd, args, { cwd, env, shell, stdio: ["ignore", "ignore", "pipe"] });
    } catch (e) {
      res({ status: null, stderr: "", timeout: false, erro: e.message });
      return;
    }
    filho.stderr.setEncoding("utf8");
    filho.stderr.on("data", (d) => {
      stderr += d;
      if (stderr.length > MAX_STDERR) stderr = stderr.slice(-MAX_STDERR);
    });
    const relogio = setTimeout(() => {
      estourou = true;
      filho.kill("SIGTERM");
    }, timeout);
    let erro = null;
    filho.on("error", (e) => {
      erro = e.message;
    });
    filho.on("close", (status) => {
      clearTimeout(relogio);
      res({ status: erro ? null : status, stderr, timeout: estourou, erro });
    });
  });
}

const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");
const shaDe = (arq) => {
  try {
    return sha256(readFileSync(arq));
  } catch {
    return null;
  }
};

function git(wt, args, { binario = false } = {}) {
  const r = spawnSync("git", ["-C", wt, ...args], { encoding: binario ? "buffer" : "utf8", maxBuffer: 256 * 1024 * 1024 });
  if (r.error) throw new Error(`git ${args[0]}: ${r.error.message}`);
  return r;
}

const ultimasLinhas = (txt, n = 5) => String(txt || "").trimEnd().split(/\r?\n/).slice(-n).join("\n");

/** As pastas (relativas à worktree, `.` para a raiz) com lockfile versionado e `package.json` ao lado. */
export function lockfilesVersionados(wt) {
  const r = git(wt, ["ls-files", "-z"]);
  if (r.status !== 0) throw new Error(`git ls-files em ${wt}: ${(r.stderr || "").trim()}`);
  const ordem = Object.keys(LOCKFILES);
  const porPasta = new Map();
  for (const arq of r.stdout.split("\0")) {
    if (!arq) continue;
    const nome = posix.basename(arq);
    if (!ordem.includes(nome)) continue;
    const pasta = posix.dirname(arq);
    if (!existsSync(join(wt, pasta, "package.json"))) continue;
    const atual = porPasta.get(pasta);
    if (!atual || ordem.indexOf(nome) < ordem.indexOf(atual)) porPasta.set(pasta, nome);
  }
  return [...porPasta.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([pasta, lockfile]) => ({ pasta, lockfile }));
}

const ehLigacao = (p) => {
  try {
    return lstatSync(p).isSymbolicLink();
  } catch {
    return false;
  }
};
const existeLstat = (p) => {
  try {
    lstatSync(p);
    return true;
  } catch {
    return false;
  }
};
const existeStat = (p) => {
  try {
    statSync(p);
    return true;
  } catch {
    return false;
  }
};

async function proverPasta({ wt, checkout, base, env, instalar }, { pasta, lockfile }) {
  const item = (acao, detalhe = null, motivoCurto = null) => ({ pasta, lockfile, acao, detalhe, motivoCurto });
  const relLock = pasta === "." ? lockfile : `${pasta}/${lockfile}`;
  const relNm = pasta === "." ? "node_modules" : `${pasta}/node_modules`;
  const nmWt = join(wt, pasta, "node_modules");
  const lockWt = join(wt, pasta, lockfile);
  const nmCo = join(checkout, pasta, "node_modules");
  const shaWt = shaDe(lockWt);
  const shaCo = shaDe(join(checkout, pasta, lockfile));

  // Ligação com lockfile que a branch mudou: sai (rmSync sem recursive remove a ligação, nunca o alvo).
  if (ehLigacao(nmWt) && shaWt !== shaCo) rmSync(nmWt);
  if (existeStat(nmWt)) return item("presente");
  if (existeLstat(nmWt)) rmSync(nmWt); // ligação quebrada

  // Com a pasta ainda ausente, o git não sabe se é pasta. A ligação o git vê como arquivo: só a forma sem barra
  // diz se ela fica ignorada. O padrão só de pasta (`node_modules/`, o mais comum) casa com a forma com barra e
  // cobre uma pasta instalada, mas não a ligação: aí não se liga, instala-se.
  const ignorado = (rel) => git(wt, ["check-ignore", "-q", rel]).status === 0;
  const ligacaoIgnorada = ignorado(relNm);
  if (!ligacaoIgnorada && !ignorado(`${relNm}/`)) {
    const m = "node_modules não é ignorado pelo git: prover sujaria a worktree";
    return item("falhou", m, m);
  }

  if (ligacaoIgnorada && shaWt && shaWt === shaCo && existeStat(nmCo)) {
    const alvo = realpathSync(nmCo);
    symlinkSync(alvo, nmWt, "junction");
    return item("ligado", alvo);
  }

  const naBase = git(wt, ["show", `${base}:${relLock}`], { binario: true });
  if (naBase.status !== 0 || !shaWt || sha256(naBase.stdout) !== shaWt) {
    const diff = git(wt, ["diff", "--stat", base, "--", relLock]);
    const detalhe =
      naBase.status !== 0
        ? `${relLock} ausente em ${base}`
        : (diff.stdout || "").trim() || `${relLock} difere de ${base}`;
    return item("falhou", detalhe, "lockfile mudado pela branch: dependência nova pede olho humano");
  }

  // O que roda no `npm ci` e não está no lockfile: os scripts do package.json e a configuração do instalador.
  const configs = [...new Set([...CONFIG_INSTALADOR.map((f) => (pasta === "." ? f : `${pasta}/${f}`)), ...CONFIG_INSTALADOR.filter((f) => f !== "package.json")])];
  const dif = git(wt, ["diff", "--quiet", base, "--", ...configs]);
  if (dif.status !== 0) {
    const lista = git(wt, ["diff", "--name-only", base, "--", ...configs]);
    const detalhe = dif.status === 1 ? (lista.stdout || "").trim() : `git diff ${base}: ${(dif.stderr || "").trim()}`;
    return item("falhou", detalhe, "package.json ou configuração do instalador mudados pela branch: pede olho humano");
  }
  // O `git diff <base>` só vê arquivo versionado: um `.npmrc` não versionado (ignorado ou não), deixado numa
  // worktree reaproveitada, mudaria o registry ou os scripts do `npm ci` sem passar pela guarda acima.
  const soltos = git(wt, ["ls-files", "--others", "-z", "--", ...configs]);
  if (soltos.status !== 0) return item("falhou", `git ls-files --others: ${(soltos.stderr || "").trim()}`, "configuração do instalador ilegível: pede olho humano");
  const listaSoltos = soltos.stdout.split("\0").filter(Boolean);
  if (listaSoltos.length) return item("falhou", listaSoltos.join("\n"), "configuração do instalador fora do git na worktree: pede olho humano");

  // Cada worktree instala a sua árvore (ver CUSTO no cabeçalho): sem espaço, para antes de começar.
  const minMb = Number(env.GM_FRENTE_DISCO_MIN_MB) || DISCO_MIN_MB;
  let livreMb = null;
  try {
    const f = statfsSync(join(wt, pasta));
    livreMb = Math.floor((Number(f.bavail) * Number(f.bsize)) / 2 ** 20);
  } catch {
    // sem statfs (plataforma ou permissão) a guarda não mede; a instalação segue e o mínimo da sessão vale
  }
  if (livreMb !== null && livreMb < minMb) {
    return item("falhou", `${livreMb} MB livres em ${join(wt, pasta)}; mínimo ${minMb} MB`, "disco abaixo do mínimo para instalar as dependências");
  }

  const [cmd, args] = LOCKFILES[lockfile];
  const r = await instalar(cmd, args, {
    cwd: join(wt, pasta),
    env: envFiltrado(env),
    timeout: Number(env.GM_FRENTE_INSTALAR_MS) || INSTALAR_MS,
    shell: process.platform === "win32",
  });
  const comando = `${cmd} ${args.join(" ")}`;
  if (r && r.status === 0 && existeStat(nmWt)) return item("instalado", comando);
  const porque = r?.timeout ? "timeout" : r?.status == null ? r?.erro || "não rodou" : `código ${r.status}`;
  return item("falhou", ultimasLinhas(r?.stderr || r?.erro || "") || null, `${comando} falhou (${porque})`);
}

/**
 * Provê o `node_modules` de cada lockfile versionado da worktree `wt`.
 * → `[{ pasta, lockfile, acao: "presente"|"ligado"|"instalado"|"falhou", detalhe, motivoCurto }]`.
 * `detalhe` pode levar stderr e fica no estado e no log; `motivoCurto` é o que pode ir ao motivo da parada.
 */
export async function proverDependencias({ wt, checkout, base, env = process.env, instalar = instalarPadrao }) {
  const fora = [];
  for (const alvo of lockfilesVersionados(wt)) fora.push(await proverPasta({ wt, checkout, base, env, instalar }, alvo));
  return fora;
}

async function principal(argv) {
  const uso = "uso: ambiente.mjs --worktree <dir> --checkout <dir> [--base <ref>]";
  const op = { base: "origin/dev" };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const nome = { "--worktree": "wt", "--checkout": "checkout", "--base": "base" }[a];
    if (!nome || argv[i + 1] === undefined) return erroArg(`${uso}${nome ? "" : ` (argumento desconhecido: ${a})`}`);
    op[nome] = argv[++i];
  }
  if (!op.wt || !op.checkout) return erroArg(uso);
  for (const p of [op.wt, op.checkout]) if (!existeStat(p) || !statSync(p).isDirectory()) return erroArg(`não é pasta: ${p}`);
  let r;
  try {
    r = await proverDependencias({ wt: resolve(op.wt), checkout: resolve(op.checkout), base: op.base });
  } catch (e) {
    return erroArg(`ambiente: ${e.message.split("\n")[0]}`);
  }
  console.log(JSON.stringify(r));
  return r.some((x) => x.acao === "falhou") ? 1 : 0;
}

function erroArg(msg) {
  console.error(msg);
  return 2;
}

export async function main() {
  process.exitCode = await principal(process.argv.slice(2));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) await main();
