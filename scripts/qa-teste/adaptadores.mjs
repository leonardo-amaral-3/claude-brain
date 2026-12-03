#!/usr/bin/env node
// Prova os adaptadores `web-url` e `electron` (R5) com um driver FALSO, com a mesma forma do
// Playwright (`chromium.launchPersistentContext`, `_electron.launch`): print com a asserção nomeada,
// console capturado, perfil limpo e apagado, falta de Playwright e falta de display viram motivo (não
// exceção), host de produção nunca é aberto. A execução com navegador real é item da Validação em Dev
// (Emenda F3-3): este módulo não instala nem abre navegador. Uso: node scripts/qa-teste/adaptadores.mjs
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const raiz = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const qaDir = join(raiz, "plugins", "gm", "skills", "_esteira", "qa");
const imp = (n) => import(pathToFileURL(join(qaDir, n)).href);
const N = await imp("nucleo.mjs");
const P = await imp("playwright.mjs");
const W = await imp("web-url.mjs");
const E = await imp("electron.mjs");

let falhas = 0;
const afirmar = (ok, msg) => {
  console.log(`  ${ok ? "ok  " : "FALHA"} ${msg}`);
  if (!ok) falhas++;
};
const tmp = mkdtempSync(join(tmpdir(), "qa-adapt-"));

/** Página falsa: `textos` por seletor, `cliques` que mudam o texto, e eventos de console no goto. */
function paginaFalsa(cfg) {
  const ouvintes = {};
  const p = {
    leituras: 0,
    visitou: [],
    on: (ev, fn) => (ouvintes[ev] ??= []).push(fn),
    goto: async (url) => {
      p.visitou.push(url);
      for (const m of cfg.console ?? []) (ouvintes[m.evento] ??= []).forEach((fn) => fn(m.evento === "pageerror" ? new Error(m.texto) : { type: () => m.tipo, text: () => m.texto }));
    },
    click: async (sel) => {
      if (cfg.cliques?.[sel]) Object.assign(cfg.textos, cfg.cliques[sel]);
    },
    fill: async () => {},
    press: async () => {},
    waitForLoadState: async () => {},
    textContent: async (sel) => {
      p.leituras++;
      return cfg.textos[sel] ?? null;
    },
    screenshot: async () => Buffer.from("PNG-FALSO"),
  };
  return p;
}

function driverFalso(cfg) {
  const reg = { perfis: [], existiaAntes: [], existiaDurante: [], lancamentos: [], fechados: 0, paginas: [] };
  const novaPagina = () => {
    const p = paginaFalsa({ ...cfg, textos: { ...cfg.textos } });
    reg.paginas.push(p);
    return p;
  };
  return {
    reg,
    chromium: {
      launchPersistentContext: async (dir, op) => {
        reg.perfis.push(dir);
        reg.opcoesWeb = [...(reg.opcoesWeb ?? []), op];
        reg.existiaAntes.push(existsSync(dir) ? readdirSync(dir).length : -1);
        reg.existiaDurante.push(existsSync(dir));
        const p = novaPagina();
        return { pages: () => [], newPage: async () => p, close: async () => reg.fechados++, op };
      },
    },
    _electron: {
      launch: async (op) => {
        reg.lancamentos.push(op);
        const p = novaPagina();
        return { firstWindow: async () => p, close: async () => reg.fechados++ };
      },
    },
  };
}

// O ctx.env é o que o qa.mjs monta: a casa temporária, sem token.
const ctx = { repoDir: tmp, head: "abc", executor: "claude", hostsEnsaio: [], env: { PATH: "/casa/bin:/usr/bin", HOME: "/casa", CLAUDE_CONFIG_DIR: "/casa/.claude", QA_CASA: "/casa" } };
const critWeb = (url = "http://127.0.0.1:4173/") => ({
  k: 2,
  web: { url, passos: [{ acao: "clicar", seletor: "#add" }], asercao: { nome: "total de dois itens", seletor: "#total", texto: "R$ 22,40" } },
});

console.log("web-url");
let d = driverFalso({ textos: { "#total": "R$ 0,00" }, cliques: { "#add": { "#total": "R$ 22,40" } }, console: [{ evento: "console", tipo: "error", texto: "boom" }, { evento: "pageerror", texto: "Uncaught x" }] });
let a = await W.criar({ repoDir: tmp, driver: d });
afirmar((await a.preparar()).ok, "com driver injetado, preparar passa");
let t = await a.executar(critWeb(), ctx);
afirmar(t.passou && t.asercao === "total de dois itens", "passa e nomeia a asserção");
afirmar(t.print.nome === "print-total-de-dois-itens.png" && Buffer.isBuffer(t.print.conteudo), "print do estado final, com a asserção no nome");
afirmar(t.passos[0].startsWith("abrir http://127.0.0.1:4173/") && t.passos.includes("clicar #add") && t.passos.at(-1).startsWith("asserir #total"), "passos na ordem: abrir, clicar, asserir");
afirmar(t.console.length === 2 && t.console[0].tipo === "error" && t.console[1].tipo === "pageerror", "console e erros de página capturados");
afirmar(d.reg.paginas[0].leituras === 1, "a asserção lê o estado uma vez (sem retry)");
afirmar(d.reg.opcoesWeb[0].env?.HOME === "/casa" && d.reg.opcoesWeb[0].env.QA_CASA === "/casa" && !("GH_TOKEN" in d.reg.opcoesWeb[0].env), "o navegador recebe o ctx.env (a casa), não o process.env");
let semEnv = null;
try {
  await a.executar(critWeb(), { ...ctx, env: undefined });
} catch (err) {
  semEnv = err.message;
}
afirmar(/não recebeu ctx\.env/.test(semEnv ?? ""), "web-url sem ctx.env: recusa (falha fechada)");
await a.executar(critWeb(), ctx);
afirmar(d.reg.perfis.length === 2 && d.reg.perfis[0] !== d.reg.perfis[1], "cada execução abre um perfil novo");
afirmar(d.reg.existiaAntes.every((n) => n === 0) && d.reg.perfis.every((p) => !existsSync(p)) && d.reg.fechados === 2, "o perfil nasce vazio, é apagado e o contexto fechado no fim");
d = driverFalso({ textos: { "#total": "R$ 18,90" }, cliques: {} });
a = await W.criar({ repoDir: tmp, driver: d });
t = await a.executar(critWeb(), ctx);
afirmar(!t.passou && /mostra "R\$ 18,90", esperado conter "R\$ 22,40"/.test(t.detalhe) && t.print, "asserção que falha: passou=false, o detalhe diz o que viu, e o print sai igual");
let r = await N.executarCriterio(a, critWeb(), ctx);
afirmar(r.estado === "reprovado" && d.reg.paginas.length === 3, "pelo núcleo: reprovado em duas execuções, sem mais");
let erro = null;
d = driverFalso({ textos: {} });
a = await W.criar({ repoDir: tmp, driver: d });
try {
  await a.executar(critWeb("https://app.exemplo.com.br/"), ctx);
} catch (e) {
  erro = e;
}
afirmar(erro && /PARADA caso=c/.test(erro.message) && d.reg.perfis.length === 0, "host de produção: recusa antes de abrir qualquer navegador");
afirmar(!!(await a.executar(critWeb("https://ensaio.exemplo.com.br/"), { ...ctx, hostsEnsaio: ["ensaio.exemplo.com.br"] })), "host de ensaio da política é aberto");
erro = null;
try {
  await a.executar({ k: 1 }, ctx);
} catch (e) {
  erro = e;
}
afirmar(!!erro, "critério sem bloco web é erro de uso");

console.log("sem Playwright");
const semPw = await W.criar({ repoDir: tmp });
const prep = await semPw.preparar();
afirmar(prep.ok === false && /Playwright não resolve/.test(prep.motivo) && /PARADA caso=c/.test(prep.motivo), "repo sem Playwright: preparar devolve o motivo, sem exceção");
const semPwE = await (await E.criar({ repoDir: tmp })).preparar();
afirmar(semPwE.ok === false && /Playwright não resolve/.test(semPwE.motivo), "o mesmo para o electron");
const viaFalso = await P.resolverPlaywright(tmp, { resolver: (p) => (p === "playwright" ? "/falso/playwright/index.js" : (() => { throw Object.assign(new Error("x"), { code: "MODULE_NOT_FOUND" }); })()), importar: async () => ({ chromium: {}, _electron: {} }) });
afirmar(viaFalso.ok && !!viaFalso.driver.chromium, "resolverPlaywright usa o resolver do repo (injetado) e devolve o driver");
const quebrado = await P.resolverPlaywright(tmp, { resolver: () => "/falso/x.js", importar: async () => { throw new Error("binário faltando"); } });
afirmar(quebrado.ok === false && /binário faltando/.test(quebrado.motivo), "pacote que resolve mas não carrega vira motivo");
// Ponta a ponta pelo qa.mjs: a falta do Playwright é PARADA caso=c (3), nunca pulo.
const repoQa = join(tmp, "repo-qa");
mkdirSync(repoQa);
spawnSync("git", ["init", "-q"], { cwd: repoQa });
spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "x"], { cwd: repoQa });
const critArq = join(tmp, "c.json");
writeFileSync(critArq, JSON.stringify({ criterios: [critWeb()] }));
const cfgArq = join(tmp, "qa.json");
writeFileSync(cfgArq, JSON.stringify({ qa: { superficie: "web-url" } }));
const qa = spawnSync(process.execPath, [join(qaDir, "qa.mjs"), "--repo", repoQa, "--card", "5", "--criterios", critArq, "--config", cfgArq, "--workspace", join(tmp, "ws")], {
  encoding: "utf8",
  env: { ...process.env, HOME: join(tmp, "home-qa"), CLAUDE_CONFIG_DIR: join(tmp, "home-qa", ".claude") },
});
afirmar(qa.status === 3 && JSON.parse(qa.stdout).parada.caso === "c" && /Playwright não resolve/.test(qa.stderr), "qa.mjs sem Playwright: saída 3 com PARADA caso=c e o motivo");
afirmar(!existsSync(join(tmp, "ws")), "e nada é gravado como evidência");

console.log("electron");
const critEl = { k: 3, electron: { app: ".", passos: [{ acao: "clicar", seletor: "#abrir" }], asercao: { nome: "janela aberta", seletor: "h1", texto: "Painel" } } };
const cfgEl = { textos: { h1: "Painel de controle" }, cliques: {} };
d = driverFalso(cfgEl);
a = await E.criar({ repoDir: tmp, driver: d, plataforma: "linux", env: { DISPLAY: ":0", XDG_RUNTIME_DIR: "/run/user/1" } });
afirmar((await a.preparar()).ok, "com display, preparar passa");
t = await a.executar(critEl, ctx);
afirmar(t.passou && t.print.nome === "print-janela-aberta.png" && t.asercao === "janela aberta", "passa, com print e asserção nomeada");
const op = d.reg.lancamentos[0];
afirmar(op.args[0] === tmp && op.args.some((x) => x.startsWith("--user-data-dir=")) && !op.executablePath, "lança o app com perfil limpo (--user-data-dir) e sem ponte quando há display");
afirmar(op.env.HOME === "/casa" && op.env.CLAUDE_CONFIG_DIR === "/casa/.claude" && op.env.DISPLAY === ":0" && !("GH_TOKEN" in op.env) && !("XDG_RUNTIME_DIR" in op.env), "o app Electron recebe o ctx.env (a casa) mais o DISPLAY, sem token e, no X11, sem XDG_RUNTIME_DIR");
{
  const dw = driverFalso(cfgEl);
  const aw = await E.criar({ repoDir: tmp, driver: dw, plataforma: "linux", env: { WAYLAND_DISPLAY: "wayland-1", XDG_RUNTIME_DIR: "/run/user/1" } });
  await aw.executar(critEl, ctx);
  afirmar(dw.reg.lancamentos[0].env.XDG_RUNTIME_DIR === "/run/user/1", "com Wayland, o XDG_RUNTIME_DIR passa (o socket mora nele)");
  afirmar(dw.reg.lancamentos[0].env.DBUS_SESSION_BUS_ADDRESS === "disabled:", "mas o D-Bus de sessão vem desligado (o chaveiro fica fora)");
}
const perfilEl = op.args.find((x) => x.startsWith("--user-data-dir=")).split("=")[1];
afirmar(!existsSync(perfilEl) && d.reg.fechados === 1, "o perfil é apagado e o app fechado no fim");
d = driverFalso(cfgEl);
const sem = await E.criar({ repoDir: tmp, driver: d, plataforma: "linux", env: {}, xvfb: () => false });
const pSem = await sem.preparar();
afirmar(pSem.ok === false && /sem display/.test(pSem.motivo) && /xvfb-run/.test(pSem.motivo), "Linux sem display e sem xvfb-run: motivo claro, sem exceção");
let ponte = null;
d = driverFalso(cfgEl);
const comX = await E.criar({ repoDir: tmp, driver: d, plataforma: "linux", env: {}, xvfb: () => true, binarioElectron: "/opt/electron/electron" });
afirmar((await comX.preparar()).ok, "sem display mas com xvfb-run: preparar passa");
const origLaunch = d._electron.launch;
d._electron.launch = async (o) => {
  ponte = { caminho: o.executablePath, existe: existsSync(o.executablePath), texto: readFileSync(o.executablePath, "utf8") };
  return origLaunch(o);
};
await comX.executar(critEl, ctx);
afirmar(ponte && ponte.existe && ponte.texto.includes(`exec xvfb-run -a '/opt/electron/electron' "$@"`), "sem display: o Electron sobe por uma ponte que faz exec xvfb-run -a <electron>");
afirmar(!existsSync(ponte.caminho), "a ponte some com o perfil");
// Caminho com `$`, crase e aspas simples: na ponte, tudo entre aspas simples, nada expandido.
d = driverFalso(cfgEl);
const estranho = "/opt/a$HOME`x`'b/electron";
const comEstranho = await E.criar({ repoDir: tmp, driver: d, plataforma: "linux", env: {}, xvfb: () => true, binarioElectron: estranho });
await comEstranho.preparar();
let ponte2 = null;
const orig2 = d._electron.launch;
d._electron.launch = async (o) => {
  ponte2 = readFileSync(o.executablePath, "utf8");
  return orig2(o);
};
await comEstranho.executar(critEl, ctx);
const eco = spawnSync("sh", ["-c", ponte2.split("\n")[1].replace("exec xvfb-run -a ", "printf '%s' ").replace(' "$@"', "")], { encoding: "utf8" });
afirmar(eco.stdout === estranho, "ponte: o caminho do Electron chega ao sh literal, sem expansão de $ nem crase");
// Sem display e sem Electron no repo: falta de como testar, em `preparar`, não critério inconclusivo.
const semEl = await E.criar({ repoDir: tmp, driver: driverFalso(cfgEl), plataforma: "linux", env: {}, xvfb: () => true });
const pSemEl = await semEl.preparar();
afirmar(pSemEl.ok === false && /Electron não resolve/.test(pSemEl.motivo), "sem display e sem Electron no repo: preparar devolve o motivo (PARADA caso=c)");

// Seletor que não aparece (TimeoutError do Playwright) é o app falhando: tentativa reprovada, com print.
{
  const pg = paginaFalsa({ textos: {} });
  const timeout = (sel) => Object.assign(new Error(`Timeout 30000ms exceeded waiting for ${sel}`), { name: "TimeoutError" });
  pg.textContent = async (sel) => {
    throw timeout(sel);
  };
  const t1 = await P.executarPassos(pg, { asercao: { nome: "total", seletor: "#total", texto: "R$ 30" } }, []);
  afirmar(t1.passou === false && /#total não apareceu/.test(t1.detalhe) && t1.print?.conteudo, "asserção sem o elemento (TimeoutError): passou=false com print, não exceção");
  const pg2 = paginaFalsa({ textos: {} });
  pg2.click = async (sel) => {
    throw timeout(sel);
  };
  const t2 = await P.executarPassos(pg2, { passos: [{ acao: "clicar", seletor: "#somar" }], asercao: { seletor: "#total", texto: "x" } }, []);
  afirmar(t2.passou === false && /#somar não apareceu/.test(t2.detalhe), "passo sem o elemento (TimeoutError): passou=false");
  const pg3 = paginaFalsa({ textos: {} });
  pg3.textContent = async () => {
    throw new Error("Target closed");
  };
  let subiu = false;
  try {
    await P.executarPassos(pg3, { asercao: { seletor: "#total", texto: "x" } }, []);
  } catch {
    subiu = true;
  }
  afirmar(subiu, "outro erro (o app caiu) continua subindo: o núcleo o trata como inconclusivo");
}

const mac = await E.criar({ repoDir: tmp, driver: driverFalso(cfgEl), plataforma: "darwin", env: {}, xvfb: () => false });
afirmar((await mac.preparar()).ok, "fora do Linux, a falta de DISPLAY não conta");

rmSync(tmp, { recursive: true, force: true });
console.log(falhas === 0 ? "\nOK" : `\n${falhas} falha(s)`);
process.exit(falhas === 0 ? 0 : 1);
