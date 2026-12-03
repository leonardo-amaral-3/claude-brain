#!/usr/bin/env node
// Teste de mutação do próprio QA (R5): o app `examples/qa-bug` tem um bug semeado, e o QA tem de dar
// `reprovado` no critério que o flagra, e `verificado` nos que o app cumpre. Depois, o bug é
// corrigido numa cópia e o MESMO critério tem de virar `verificado` — um QA que só reprova não prova
// nada. Os veredictos entram no banco pelo `criterio.ts` (dist), com a evidência gravada num
// workspace temporário. Com o Playwright resolvível a partir do repo, roda também pelo `web-url`;
// sem ele, diz que pulou essa perna e por quê (Emenda F3-3). No fim confere que a soma dos módulos de
// `scripts/qa-teste/` cobre a lista do item `scripts/qa-teste.mjs` da spec.
// Sem rede, sem `claude`, sem navegador instalado. Uso: node scripts/qa-teste/mutacao.mjs (precisa de `npm run build` em brain-mcp/).
import { spawn, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath, pathToFileURL } from "node:url";

const raiz = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const qaDir = join(raiz, "plugins", "gm", "skills", "_esteira", "qa");
if (!existsSync(join(raiz, "packages", "brain-mcp", "dist", "criterio.js"))) {
  console.error("dist/ ausente: rode `npm run build` em brain-mcp/ antes deste teste.");
  process.exit(2);
}
const C = await import(pathToFileURL(join(raiz, "packages", "brain-mcp", "dist", "criterio.js")).href);
const P = await import(pathToFileURL(join(qaDir, "playwright.mjs")).href);

let falhas = 0;
const afirmar = (ok, msg) => {
  console.log(`  ${ok ? "ok  " : "FALHA"} ${msg}`);
  if (!ok) falhas++;
};
const tmp = mkdtempSync(join(tmpdir(), "qa-mutacao-"));
const sh = (cwd, ...a) => spawnSync("git", a, { cwd, encoding: "utf8" });

/** Um repo git temporário com `examples/qa-bug` (opcionalmente corrigido), para o QA rodar nele. */
function repoComApp(nome, corrigido) {
  const dir = join(tmp, nome);
  mkdirSync(join(dir, "examples"), { recursive: true });
  cpSync(join(raiz, "examples", "qa-bug"), join(dir, "examples", "qa-bug"), { recursive: true });
  if (corrigido) {
    const arq = join(dir, "examples", "qa-bug", "servidor.mjs");
    const antes = readFileSync(arq, "utf8");
    const depois = antes.replace("return itens.length ? itens[itens.length - 1].centavos : 0;", "return itens.reduce((s, i) => s + i.centavos, 0);");
    if (depois === antes) throw new Error("não achei o bug a corrigir em servidor.mjs");
    writeFileSync(arq, depois);
  }
  sh(dir, "init", "-q");
  sh(dir, "-c", "user.name=t", "-c", "user.email=t@t", "add", "-A");
  sh(dir, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", "app");
  return dir;
}

/** Sobe o app da cópia (porta livre) e devolve { url, parar() }; `parar` espera o processo sair. */
async function subirApp(dir) {
  const filho = spawn(process.execPath, [join(dir, "examples", "qa-bug", "servidor.mjs")], { env: { ...process.env, PORT: "0" }, stdio: ["ignore", "pipe", "inherit"] });
  const url = await new Promise((res, rej) => {
    filho.stdout.once("data", (d) => res(String(d).match(/http:\/\/\S+/)?.[0]));
    filho.once("exit", () => rej(new Error("o app saiu antes de subir")));
    const t = setTimeout(() => {
      filho.kill("SIGKILL"); // não deixa o app órfão quando não sobe a tempo
      rej(new Error("o app não subiu em 10 s"));
    }, 10000);
    filho.stdout.once("data", () => clearTimeout(t));
  });
  return {
    url,
    parar: () =>
      new Promise((res) => {
        if (filho.exitCode !== null) return res(filho.exitCode);
        filho.once("exit", (c) => res(c));
        filho.kill("SIGTERM");
      }),
  };
}

function rodarQa({ repo, url, ws, superficie, ks }) {
  const lista = JSON.parse(readFileSync(join(repo, "examples", "qa-bug", "criterios.json"), "utf8").replaceAll("{{URL}}", url));
  const criterios = join(tmp, `crit-${Math.random()}.json`);
  writeFileSync(criterios, JSON.stringify(lista));
  const cfg = join(tmp, `cfg-${Math.random()}.json`);
  writeFileSync(cfg, JSON.stringify({ qa: { superficie, evidencia: "local" } }));
  const args = [join(qaDir, "qa.mjs"), "--repo", repo, "--card", "9", "--repo-nome", "qa-bug", "--criterios", criterios, "--config", cfg, "--workspace", ws, "--executor", "claude"];
  if (ks) args.push("--k", ks);
  const r = spawnSync(process.execPath, args, { encoding: "utf8" });
  return { status: r.status, stderr: r.stderr, saida: r.status === 0 ? JSON.parse(r.stdout) : null };
}

/** Grava os veredictos no banco pelo criterio.ts, como o passo `qa` faz, e devolve o estado de cada k. */
function gravar(db, saida) {
  const alvo = { repo: "qa-bug", card: 9 };
  const lista = JSON.parse(readFileSync(join(raiz, "examples", "qa-bug", "criterios.json"), "utf8"));
  C.registrar(db, alvo, lista.criterios.map((c) => ({ texto: c.texto, k: c.k })));
  C.novoHead(db, alvo, saida.head);
  const recusas = [];
  for (const r of saida.resultados) {
    const x = C.transicionar(db, alvo, { k: r.k, estado: r.estado, motivo: r.motivo, evidencia: r.evidencia ?? undefined });
    if (!x.ok) recusas.push(`${r.k}: ${x.motivo}`);
  }
  return { recusas, criterios: C.listar(db, alvo) };
}

try {
  const db = new DatabaseSync(join(tmp, "mutacao.db"));
  const ws = join(tmp, "ws");

  console.log("app com o bug semeado (perna cli, sem navegador)");
  const repoBug = repoComApp("repo-bug", false);
  const appBug = await subirApp(repoBug);
  const q = rodarQa({ repo: repoBug, url: appBug.url, ws, superficie: "cli", ks: "1,2" });
  afirmar((await appBug.parar()) === 0, "o app sobe e desce com SIGTERM, saída 0, sem processo órfão");
  afirmar(q.status === 0 && q.saida.resultados.length === 2, `qa.mjs roda os critérios do exemplo (saída ${q.status})`);
  const porK = Object.fromEntries((q.saida?.resultados ?? []).map((r) => [r.k, r]));
  afirmar(porK[1]?.estado === "verificado", "critério 1 (um item) fica verificado");
  afirmar(porK[2]?.estado === "reprovado", "critério 2 (soma de dois itens) fica REPROVADO: o QA flagra o bug");
  const saida2 = porK[2]?.evidencia?.arquivos.find((a) => a.endsWith("saida.txt"));
  afirmar(/não contém "total: R\$ 22,40"/.test(porK[2]?.motivo ?? "") && saida2 && readFileSync(join(ws, saida2), "utf8").includes("total: R$ 18,90"), "o motivo diz a asserção que falhou e a evidência guarda o total errado que o app deu (R$ 18,90)");
  const g = gravar(db, q.saida);
  afirmar(g.recusas.length === 0, "o criterio.ts aceita os dois veredictos com a evidência do QA");
  afirmar(g.criterios.find((c) => c.k === 2)?.estado === "reprovado" && g.criterios.find((c) => c.k === 1)?.estado === "verificado", "no banco: k=2 reprovado, k=1 verificado");
  const ev = g.criterios.find((c) => c.k === 1)?.evidencia;
  afirmar(ev && ev.arquivos.length === 3 && ev.arquivos.every((a) => existsSync(join(ws, a))), "a evidência (saída, console, resultado) está gravada no workspace temporário");
  afirmar(g.criterios.find((c) => c.k === 3)?.estado === "aberto", "o critério 3, que o QA não rodou, segue aberto");

  console.log("mutante inverso: o mesmo critério com o bug corrigido");
  const repoOk = repoComApp("repo-ok", true);
  const appOk = await subirApp(repoOk);
  const q2 = rodarQa({ repo: repoOk, url: appOk.url, ws: join(tmp, "ws2"), superficie: "cli", ks: "1,2" });
  await appOk.parar();
  afirmar(q2.status === 0 && q2.saida.resultados.every((r) => r.estado === "verificado"), "com o bug corrigido, os dois critérios ficam verificados: o QA não reprova por reflexo");

  console.log("perna web-url (navegador)");
  const pw = await P.resolverPlaywright(raiz);
  if (!pw.ok) {
    console.log(`  PULOU a perna web-url: ${pw.motivo}`);
    console.log("  (Emenda F3-3: a execução com navegador real é item da Validação em Dev desta fase)");
  } else {
    const app = await subirApp(repoBug);
    const w = rodarQa({ repo: repoBug, url: app.url, ws: join(tmp, "ws3"), superficie: "web-url", ks: "1,2" });
    await app.parar();
    const pk = Object.fromEntries((w.saida?.resultados ?? []).map((r) => [r.k, r]));
    afirmar(w.status === 0 && pk[2]?.estado === "reprovado" && pk[1]?.estado === "verificado", "pelo web-url: critério 1 verificado, critério 2 reprovado");
  }
  db.close();

  console.log("a soma dos módulos cobre a lista da spec");
  const pasta = join(raiz, "scripts", "qa-teste");
  const modulos = readdirSync(pasta).filter((f) => f.endsWith(".mjs")).map((f) => f.replace(/\.mjs$/, "")).sort();
  afirmar(JSON.stringify(modulos) === JSON.stringify(["adaptadores", "criterio", "mutacao", "nucleo", "tool"]), `o corredor roda ${modulos.join(", ")}`);
  const fonte = (m) => readFileSync(join(pasta, `${m}.mjs`), "utf8");
  const cobre = [
    ["as transições inválidas são recusadas", "criterio", "transições inválidas"],
    ["um push devolve verificado a aberto", "criterio", "push devolve verificado a aberto"],
    ["a allowlist do console funciona", "nucleo", "allowlist do console"],
    ["a classificação inconclusivo está certa", "nucleo", "as duas divergem: inconclusivo"],
    ["o app com bug dá reprovado", "mutacao", "critério 2 (soma de dois itens) fica REPROVADO"],
    ["a tool criterio pelo protocolo MCP, sem mudar as outras", "tool", "descrição, título e esquema idênticos"],
    ["web-url e electron com driver falso", "adaptadores", "Linux sem display e sem xvfb-run"],
  ];
  for (const [item, modulo, marca] of cobre) afirmar(fonte(modulo).includes(marca), `${item} — ${modulo}.mjs`);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
console.log(falhas === 0 ? "\nOK" : `\n${falhas} falha(s)`);
process.exit(falhas === 0 ? 0 : 1);
