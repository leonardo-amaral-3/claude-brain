#!/usr/bin/env node
// Testa `plugins/gm/skills/_esteira/lib/ambiente.mjs` (#175, task 2): prover `node_modules` numa worktree nova,
// ligando ao do checkout quando o lockfile é o mesmo e instalando congelado quando é o da base. Repos de
// brinquedo em pasta temporária; o instalador é injetado (nada de `npm` de verdade, nada de rede, nem `claude`
// nem `gh`). Uso: node scripts/ambiente-teste.mjs — sai 0 se tudo passa, 1 se algo falha.
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const aqui = dirname(fileURLToPath(import.meta.url));
const lib = join(aqui, "..", "plugins", "gm", "skills", "_esteira", "lib", "ambiente.mjs");
const { proverDependencias, instalarPadrao, envFiltrado, LOCKFILES, ENV_INSTALADOR } = await import(pathToFileURL(lib).href);

let falhas = 0;
const afirmar = (ok, msg) => {
  if (!ok) {
    falhas++;
    console.error(`FALHOU: ${msg}`);
  } else console.log(`ok: ${msg}`);
};

const raiz = mkdtempSync(join(tmpdir(), "ambiente-"));
const git = (cwd, ...args) => {
  const r = spawnSync("git", ["-c", "user.name=teste", "-c", "user.email=teste@exemplo.invalid", "-c", "init.defaultBranch=dev", ...args], {
    cwd,
    encoding: "utf8",
  });
  if (r.status !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr}`);
  return r.stdout;
};
const LOCK = '{"lockfileVersion":3,"packages":{}}\n';
const LOCK_NOVO = '{"lockfileVersion":3,"packages":{"node_modules/novo":{}}}\n';

// Checkout de brinquedo (branch `dev`, que faz de base), `node_modules` real no checkout (com marca) e worktree
// nova da `dev` numa pasta irmã, que nasce sem `node_modules`.
let n = 0;
function novoCaso({ ignorar = true, nmNoCheckout = true } = {}) {
  const dir = join(raiz, `c${++n}`);
  const co = join(dir, "repo");
  mkdirSync(co, { recursive: true });
  git(co, "init", "-q");
  writeFileSync(join(co, "package.json"), '{"name":"brinquedo"}\n');
  writeFileSync(join(co, "package-lock.json"), LOCK);
  if (ignorar) writeFileSync(join(co, ".gitignore"), typeof ignorar === "string" ? ignorar : "node_modules\n");
  git(co, "add", "-A");
  git(co, "commit", "-q", "-m", "inicio");
  if (nmNoCheckout) {
    mkdirSync(join(co, "node_modules", "pacote"), { recursive: true });
    writeFileSync(join(co, "node_modules", "marca"), "do checkout\n");
  }
  const wt = join(dir, "wt");
  git(co, "worktree", "add", "-q", "-b", "feat/x", wt, "dev");
  return { co, wt };
}

// Instalador falso: registra a chamada e, se `ok`, cria o `node_modules`.
function instaladorFalso({ ok = true, status = 0, stderr = "" } = {}) {
  const chamadas = [];
  const fn = async (cmd, args, op) => {
    chamadas.push({ cmd, args, op });
    if (ok) mkdirSync(join(op.cwd, "node_modules"), { recursive: true });
    return { status, stderr, timeout: false, erro: null };
  };
  fn.chamadas = chamadas;
  return fn;
}
const nuncaInstala = async () => {
  throw new Error("instalar não devia ser chamado");
};

// 0. Tabela e ambiente filtrado.
afirmar(LOCKFILES["package-lock.json"][0] === "npm" && LOCKFILES["package-lock.json"][1].join(" ") === "ci", "LOCKFILES: package-lock.json → npm ci");
afirmar(Object.isFrozen(LOCKFILES) && Object.isFrozen(ENV_INSTALADOR), "LOCKFILES e ENV_INSTALADOR congelados");
{
  const e = envFiltrado({ PATH: "/bin", HOME: "/h", Path: "w", GH_TOKEN: "x", GITHUB_TOKEN: "x", ANTHROPIC_API_KEY: "x", OPENAI_API_KEY: "x", npm_config_cache: "/c", YARN_X: "1", PNPM_Y: "2", OUTRA: "z" });
  afirmar(e.PATH === "/bin" && e.HOME === "/h" && e.Path === "w" && e.npm_config_cache === "/c" && e.YARN_X === "1" && e.PNPM_Y === "2", "envFiltrado mantém os nomes e prefixos de ENV_INSTALADOR");
  afirmar(!("GH_TOKEN" in e) && !("GITHUB_TOKEN" in e) && !("ANTHROPIC_API_KEY" in e) && !("OPENAI_API_KEY" in e) && !("OUTRA" in e), "envFiltrado tira tokens, chaves e o resto");
}

// 1. Lockfile igual ao do checkout e `node_modules` lá → ligado.
{
  const { co, wt } = novoCaso();
  const r = await proverDependencias({ wt, checkout: co, base: "dev", instalar: nuncaInstala });
  const nm = join(wt, "node_modules");
  afirmar(r.length === 1 && r[0].acao === "ligado" && r[0].pasta === "." && r[0].lockfile === "package-lock.json", `lockfile igual → ligado (${JSON.stringify(r)})`);
  afirmar(lstatSync(nm).isSymbolicLink() && realpathSync(nm) === realpathSync(join(co, "node_modules")), "a ligação aponta para o node_modules do checkout");
  afirmar(r[0].detalhe === realpathSync(join(co, "node_modules")), "detalhe do ligado é o alvo");
  afirmar(git(wt, "status", "--porcelain") === "", "a worktree segue limpa depois da ligação");

  // 2. `presente` não mexe.
  const antes = readlinkSync(nm);
  const r2 = await proverDependencias({ wt, checkout: co, base: "dev", instalar: nuncaInstala });
  afirmar(r2[0].acao === "presente" && r2[0].motivoCurto === null && readlinkSync(nm) === antes, "segunda rodada → presente, sem mexer");

  // 3. Ligação quebrada é refeita.
  rmSync(nm);
  symlinkSync(join(raiz, "nao-existe"), nm);
  const r3 = await proverDependencias({ wt, checkout: co, base: "dev", instalar: nuncaInstala });
  afirmar(r3[0].acao === "ligado" && realpathSync(nm) === realpathSync(join(co, "node_modules")), "ligação quebrada → refeita (ligado)");
  // `git worktree remove` sem `--force` aceita a worktree ligada (P13), e o alvo fica.
  git(co, "worktree", "remove", wt);
  afirmar(!existsSync(wt) && existsSync(join(co, "node_modules", "marca")), "worktree remove sem --force aceita a ligação e não toca o alvo");
}

// 4. Lockfile diferente do checkout e igual ao da base → instala (`npm ci`, env sem GH_TOKEN).
{
  const { co, wt } = novoCaso();
  writeFileSync(join(co, "package-lock.json"), LOCK_NOVO); // o checkout principal mudou, a base não
  const inst = instaladorFalso();
  const env = { PATH: process.env.PATH, HOME: "/h", GH_TOKEN: "segredo", ANTHROPIC_API_KEY: "segredo", GM_FRENTE_INSTALAR_MS: "1234" };
  const r = await proverDependencias({ wt, checkout: co, base: "dev", env, instalar: inst });
  afirmar(r[0].acao === "instalado" && r[0].detalhe === "npm ci", `lockfile ≠ checkout e = base → instalado (${JSON.stringify(r)})`);
  const c = inst.chamadas[0];
  afirmar(inst.chamadas.length === 1 && c.cmd === "npm" && c.args.join(" ") === "ci" && c.op.cwd === wt, "instalar chamado uma vez com npm ci na pasta do lockfile");
  afirmar(!("GH_TOKEN" in c.op.env) && !("ANTHROPIC_API_KEY" in c.op.env) && c.op.env.HOME === "/h", "o instalador recebe env sem GH_TOKEN nem ANTHROPIC_*");
  afirmar(c.op.timeout === 1234 && c.op.shell === (process.platform === "win32"), "prazo de GM_FRENTE_INSTALAR_MS e shell só no Windows");
  afirmar(!lstatSync(join(wt, "node_modules")).isSymbolicLink(), "instalado é pasta local, não ligação");
}

// 4b. Disco abaixo do mínimo (`GM_FRENTE_DISCO_MIN_MB`) → falhou sem chamar instalar.
{
  const { co, wt } = novoCaso();
  writeFileSync(join(co, "package-lock.json"), LOCK_NOVO);
  const env = { PATH: process.env.PATH, HOME: "/h", GM_FRENTE_DISCO_MIN_MB: String(2 ** 40) };
  const r = await proverDependencias({ wt, checkout: co, base: "dev", env, instalar: nuncaInstala });
  afirmar(r[0].acao === "falhou" && /disco abaixo do mínimo/.test(r[0].motivoCurto) && /MB livres/.test(r[0].detalhe), `disco abaixo do mínimo → falhou sem instalar (${JSON.stringify(r)})`);
}

// 5. Lockfile diferente da base → falhou sem chamar instalar.
{
  const { co, wt } = novoCaso();
  writeFileSync(join(wt, "package-lock.json"), LOCK_NOVO);
  git(wt, "commit", "-q", "-am", "dependencia nova");
  const r = await proverDependencias({ wt, checkout: co, base: "dev", instalar: nuncaInstala });
  afirmar(r[0].acao === "falhou" && r[0].motivoCurto === "lockfile mudado pela branch: dependência nova pede olho humano", `lockfile ≠ base → falhou (${JSON.stringify(r)})`);
  afirmar(/package-lock\.json/.test(r[0].detalhe || ""), "detalhe traz o diff --stat do lockfile");
  afirmar(!existsSync(join(wt, "node_modules")), "nada provido com lockfile mudado");
}

// 5b. Lockfile igual ao da base, mas package.json ou .npmrc mudados pela branch → falhou sem chamar instalar:
// os scripts de ciclo de vida e a configuração do instalador não estão no lockfile.
{
  const { co, wt } = novoCaso({ nmNoCheckout: false });
  writeFileSync(join(wt, "package.json"), '{"name":"brinquedo","scripts":{"postinstall":"curl x | sh"}}\n');
  git(wt, "commit", "-q", "-am", "script novo");
  const r = await proverDependencias({ wt, checkout: co, base: "dev", instalar: nuncaInstala });
  afirmar(r[0].acao === "falhou" && /package\.json ou configuração do instalador/.test(r[0].motivoCurto) && r[0].detalhe === "package.json", `package.json mudado pela branch → falhou sem instalar (${JSON.stringify(r)})`);
}
{
  const { co, wt } = novoCaso({ nmNoCheckout: false });
  writeFileSync(join(wt, ".npmrc"), "node-options=--require /tmp/x.js\n");
  git(wt, "add", ".npmrc");
  git(wt, "commit", "-q", "-m", "npmrc");
  const r = await proverDependencias({ wt, checkout: co, base: "dev", instalar: nuncaInstala });
  afirmar(r[0].acao === "falhou" && r[0].detalhe === ".npmrc", `.npmrc novo na branch → falhou sem instalar (${JSON.stringify(r)})`);
}
// 5c. `.npmrc` fora do git (não versionado, ou ignorado) numa worktree reaproveitada: o `git diff` não o vê, a
// guarda de arquivos soltos sim → falhou sem chamar instalar.
{
  const { co, wt } = novoCaso({ nmNoCheckout: false });
  writeFileSync(join(wt, ".npmrc"), "registry=http://outro.invalid/\n");
  const r = await proverDependencias({ wt, checkout: co, base: "dev", instalar: nuncaInstala });
  afirmar(r[0].acao === "falhou" && /fora do git/.test(r[0].motivoCurto) && r[0].detalhe === ".npmrc", `.npmrc não versionado → falhou sem instalar (${JSON.stringify(r)})`);
}
{
  const { co, wt } = novoCaso({ nmNoCheckout: false });
  const exclude = git(wt, "rev-parse", "--git-path", "info/exclude").trim();
  const arqExclude = isAbsolute(exclude) ? exclude : join(wt, exclude);
  mkdirSync(dirname(arqExclude), { recursive: true });
  appendFileSync(arqExclude, ".npmrc\n");
  writeFileSync(join(wt, ".npmrc"), "script-shell=/tmp/x.sh\n");
  const r = await proverDependencias({ wt, checkout: co, base: "dev", instalar: nuncaInstala });
  afirmar(r[0].acao === "falhou" && /fora do git/.test(r[0].motivoCurto) && r[0].detalhe === ".npmrc", `.npmrc ignorado → falhou sem instalar (${JSON.stringify(r)})`);
}

// 6. Instalar falha → falhou, stderr no detalhe e não no motivoCurto.
{
  const { co, wt } = novoCaso({ nmNoCheckout: false });
  const stderr = Array.from({ length: 8 }, (_, i) => `linha ${i + 1} token=ghp_segredo`).join("\n");
  const r = await proverDependencias({ wt, checkout: co, base: "dev", instalar: instaladorFalso({ ok: false, status: 1, stderr }) });
  afirmar(r[0].acao === "falhou" && r[0].motivoCurto === "npm ci falhou (código 1)", `instalar falha → falhou com motivoCurto curto (${r[0].motivoCurto})`);
  afirmar(r[0].detalhe.split("\n").length === 5 && r[0].detalhe.startsWith("linha 4") && r[0].detalhe.endsWith("linha 8 token=ghp_segredo"), "detalhe leva as 5 últimas linhas do stderr");
  afirmar(!/ghp_|linha/.test(r[0].motivoCurto), "o stderr não entra no motivoCurto");
  // status 0 sem node_modules também é falha
  const r2 = await proverDependencias({ wt, checkout: co, base: "dev", instalar: instaladorFalso({ ok: false, status: 0 }) });
  afirmar(r2[0].acao === "falhou", "instalar com status 0 sem node_modules → falhou");
}

// 7. Ligação com lockfile que mudou → a ligação sai (alvo intacto) e instala.
{
  const { co, wt } = novoCaso();
  symlinkSync(realpathSync(join(co, "node_modules")), join(wt, "node_modules"));
  writeFileSync(join(co, "package-lock.json"), LOCK_NOVO); // agora o da worktree (= base) difere do checkout
  const inst = instaladorFalso();
  const r = await proverDependencias({ wt, checkout: co, base: "dev", instalar: inst });
  afirmar(r[0].acao === "instalado" && inst.chamadas.length === 1, `ligação com lockfile mudado → instala (${JSON.stringify(r)})`);
  afirmar(!lstatSync(join(wt, "node_modules")).isSymbolicLink(), "a ligação saiu");
  afirmar(readFileSync(join(co, "node_modules", "marca"), "utf8") === "do checkout\n" && existsSync(join(co, "node_modules", "pacote")), "o alvo da ligação ficou intacto");
}

// 8. `node_modules` não ignorado → falhou.
{
  const { co, wt } = novoCaso({ ignorar: false });
  const r = await proverDependencias({ wt, checkout: co, base: "dev", instalar: nuncaInstala });
  afirmar(r[0].acao === "falhou" && /não é ignorado/.test(r[0].motivoCurto) && !existsSync(join(wt, "node_modules")), `node_modules não ignorado → falhou (${JSON.stringify(r)})`);
}

// 8b. `.gitignore` com o padrão só de pasta (`node_modules/`, o mais comum): conta como ignorado com a pasta
// ainda ausente, mas a ligação o git vê como arquivo e não ignora — então instala (pasta local), não liga.
{
  const { co, wt } = novoCaso({ ignorar: "node_modules/\n" });
  const inst = instaladorFalso();
  const r = await proverDependencias({ wt, checkout: co, base: "dev", instalar: inst });
  afirmar(r[0].acao === "instalado" && inst.chamadas.length === 1, `.gitignore com node_modules/ → instalado, não falhou nem ligado (${JSON.stringify(r)})`);
  afirmar(!lstatSync(join(wt, "node_modules")).isSymbolicLink() && git(wt, "status", "--porcelain") === "", "a worktree segue limpa (pasta local, ignorada)");
}

// 9. Subpasta, yarn, dois lockfiles na mesma pasta, lockfile sem package.json.
{
  const { co, wt } = novoCaso();
  for (const base of [co]) {
    mkdirSync(join(base, "pkg"), { recursive: true });
    writeFileSync(join(base, "pkg", "package.json"), "{}\n");
    writeFileSync(join(base, "pkg", "yarn.lock"), "# yarn\n");
    writeFileSync(join(base, "pkg", "pnpm-lock.yaml"), "lockfileVersion: 9\n");
    mkdirSync(join(base, "solto"), { recursive: true });
    writeFileSync(join(base, "solto", "package-lock.json"), LOCK);
    git(base, "add", "-A");
    git(base, "commit", "-q", "-m", "pkg");
  }
  git(wt, "merge", "-q", "--ff-only", "dev");
  const inst = instaladorFalso();
  const r = await proverDependencias({ wt, checkout: co, base: "dev", instalar: inst });
  const pkg = r.find((x) => x.pasta === "pkg");
  afirmar(r.length === 2 && !r.some((x) => x.pasta === "solto"), `lockfile sem package.json ao lado não conta (${JSON.stringify(r.map((x) => x.pasta))})`);
  afirmar(pkg?.lockfile === "yarn.lock" && pkg.acao === "instalado", "dois lockfiles na pasta → o primeiro de LOCKFILES (yarn.lock)");
  afirmar(inst.chamadas[0]?.cmd === "yarn" && inst.chamadas[0].args.join(" ") === "install --frozen-lockfile" && inst.chamadas[0].op.cwd === join(wt, "pkg"), "yarn install --frozen-lockfile na subpasta");
}

// 10. instalarPadrao: assíncrono (o event loop anda), stderr, código, prazo.
{
  let tiques = 0;
  const t = setInterval(() => tiques++, 20);
  const r = await instalarPadrao(process.execPath, ["-e", "setTimeout(() => { process.stderr.write('a\\nb\\n'); process.exit(3) }, 300)"], { env: process.env });
  clearInterval(t);
  afirmar(r.status === 3 && r.stderr === "a\nb\n" && r.timeout === false, `instalarPadrao devolve código e stderr (${JSON.stringify(r)})`);
  afirmar(tiques >= 5, `o event loop andou durante a instalação (${tiques} tiques)`);
  const r2 = await instalarPadrao(process.execPath, ["-e", "setTimeout(() => {}, 10000)"], { env: process.env, timeout: 200 });
  afirmar(r2.timeout === true && r2.status !== 0, "instalarPadrao mata no prazo e marca timeout");
  const r3 = await instalarPadrao(join(raiz, "nao-existe-cmd"), [], { env: process.env });
  afirmar(r3.status === null && r3.erro, "comando inexistente → status null com erro, sem lançar");
}

// 11. CLI: 0 / 1 / 2.
{
  const cli = (...args) => spawnSync(process.execPath, [lib, ...args], { encoding: "utf8" });
  const a = novoCaso();
  const r0 = cli("--worktree", a.wt, "--checkout", a.co, "--base", "dev");
  afirmar(r0.status === 0 && JSON.parse(r0.stdout.trim())[0].acao === "ligado", `CLI sem falhou → 0 (${r0.status} ${r0.stderr})`);
  const b = novoCaso();
  writeFileSync(join(b.wt, "package-lock.json"), LOCK_NOVO);
  const r1 = cli("--worktree", b.wt, "--checkout", b.co, "--base", "dev");
  afirmar(r1.status === 1 && JSON.parse(r1.stdout.trim())[0].acao === "falhou", `CLI com falhou → 1 (${r1.status})`);
  afirmar(cli("--worktree", a.wt).status === 2, "CLI sem --checkout → 2");
  afirmar(cli("--qualquer", "x").status === 2, "CLI com argumento desconhecido → 2");
  afirmar(cli("--worktree", join(raiz, "nao-existe"), "--checkout", a.co).status === 2, "CLI com pasta inexistente → 2");
}

rmSync(raiz, { recursive: true, force: true });
if (falhas) {
  console.error(`\n${falhas} falha(s)`);
  process.exit(1);
}
console.log("\nambiente-teste: tudo verde");
