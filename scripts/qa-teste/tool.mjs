#!/usr/bin/env node
// Prova a tool `criterio` pelo protocolo MCP: sobe o servidor de verdade (dist/index.js) por stdio
// contra banco, config e pastas temporários, com um `gh` falso à frente do PATH. Exercita registrar,
// uma transição recusada, o push, o comentário só com o opt-in e a entidade na `vizinhanca` do card.
// Confere também que as descrições e os esquemas das tools que já existiam são byte a byte os da
// `origin/dev` (compilada numa pasta temporária a partir do `git archive`).
// Sem rede, sem `gh` nem `claude` de verdade. Uso: node scripts/qa-teste/tool.mjs (precisa de `npm run build` em brain-mcp/).
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const raiz = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const brain = join(raiz, "packages", "brain-mcp");
if (!existsSync(join(brain, "dist", "index.js"))) {
  console.error("dist/ ausente: rode `npm run build` em brain-mcp/ antes deste teste.");
  process.exit(2);
}
let falhas = 0;
const afirmar = (ok, msg) => {
  console.log(`  ${ok ? "ok  " : "FALHA"} ${msg}`);
  if (!ok) falhas++;
};
const tmp = mkdtempSync(join(tmpdir(), "qa-tool-"));

const bin = join(tmp, "bin");
mkdirSync(bin);
const ghLog = join(tmp, "gh.log");
const ghCorpo = join(tmp, "gh.body");
writeFileSync(join(bin, "gh"), `#!/bin/sh\necho "$1 $2 $3 $4 $5 $6" >> "${ghLog}"\nprintf '%s' "$7" > "${ghCorpo}"\nexit 0\n`, { mode: 0o755 });

const cfgBase = (extra = {}) => ({
  produto: "Loja",
  codeExtensions: [".ts"],
  excludeDirs: ["node_modules"],
  excludeFiles: [],
  maxCodeFileBytes: 200000,
  github: { repos: ["org/app"], syncIntervalMin: 60, commentsSinceDays: 30, maxItems: 10 },
  git: { repos: [], desde: "2000-01-01", maximo: 10 },
  roots: [],
  ...extra,
});

/** Sobe um servidor (dist de `pasta`) e devolve { pedir, tools, chamar, fechar }. */
function subir(pasta, cfg, db) {
  const cfgArq = join(tmp, `cfg-${Math.random()}.json`);
  writeFileSync(cfgArq, JSON.stringify(cfg));
  const filho = spawn(process.execPath, [join(pasta, "dist", "index.js")], {
    env: { PATH: `${bin}:${process.env.PATH}`, HOME: tmp, BRAIN_CONFIG: cfgArq, BRAIN_DB: db, BRAIN_DATA: join(tmp, "dados"), BRAIN_SOMENTE_CONSULTA: "1" },
    stdio: ["pipe", "pipe", "ignore"],
  });
  let buf = "";
  const espera = new Map();
  filho.stdout.on("data", (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf("\n")) !== -1) {
      const linha = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      try {
        const m = JSON.parse(linha);
        if (m.id !== undefined) espera.get(m.id)?.(m);
      } catch {
        /* não é JSON-RPC */
      }
    }
  });
  let id = 1;
  const pedir = (method, params) =>
    new Promise((res, rej) => {
      const n = id++;
      espera.set(n, res);
      setTimeout(() => rej(new Error(`timeout em ${method}`)), 60000);
      filho.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: n, method, params }) + "\n");
    });
  const pronto = pedir("initialize", { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "qa-tool", version: "0" } }).then(() => {
    filho.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) + "\n");
  });
  return {
    pronto,
    tools: async () => (await pedir("tools/list", {})).result.tools,
    chamar: async (nome, args) => {
      const r = (await pedir("tools/call", { name: nome, arguments: args })).result;
      return { texto: r.content?.[0]?.text ?? "", erro: !!r.isError };
    },
    fechar: () => filho.kill(),
  };
}

try {
  // ---- a tool pelo protocolo ------------------------------------------------------------------
  console.log("tool criterio");
  const optin = subir(brain, cfgBase({ escrita: { comentarioNoCard: ["org/app"] } }), join(tmp, "a.db"));
  await optin.pronto;
  const nomes = (await optin.tools()).map((t) => t.name);
  afirmar(nomes.includes("criterio") && nomes.length === 9, `9 tools, com a nova \`criterio\` (${nomes.join(", ")})`);

  const A = "org/app#7";
  let r = await optin.chamar("criterio", { acao: "registrar", alvo: A, criterios: [{ texto: "Entrar mostra o painel" }, { texto: "Sair volta ao login" }] });
  afirmar(!r.erro && r.texto.includes("1. [aberto]") && r.texto.includes("2. [aberto]"), "registrar devolve os dois critérios abertos");
  afirmar(r.texto.includes("Publicado em org/app#7"), "com o opt-in, o comentário sai no card");
  let chamadas = readFileSync(ghLog, "utf8").split("\n").filter(Boolean);
  afirmar(chamadas.length === 1 && chamadas[0] === "issue comment 7 --repo org/app --body" && readFileSync(ghCorpo, "utf8").startsWith("<!-- gm:criterios -->"), "o `gh issue comment` foi chamado uma vez, no repo certo, com o marcador");

  r = await optin.chamar("criterio", { acao: "transicionar", alvo: A, k: 1, estado: "verificado" });
  afirmar(r.erro && r.texto.startsWith("Recusado:") && r.texto.includes("evidência"), "verificado sem evidência é recusado, com o motivo");
  r = await optin.chamar("criterio", { acao: "transicionar", alvo: A, k: 2, estado: "pulado" });
  afirmar(r.erro && r.texto.includes("fala_id"), "pulado sem fala_id é recusado");
  chamadas = readFileSync(ghLog, "utf8").split("\n").filter(Boolean);
  afirmar(chamadas.length === 1, "a recusa não publica nada");

  const ev = { arquivos: ["claude/qa/app/7/1/print.png"], sha256: ["a".repeat(64)], head: "abc1234", executor: "claude" };
  r = await optin.chamar("criterio", { acao: "transicionar", alvo: A, k: 1, estado: "verificado", evidencia: ev });
  afirmar(!r.erro && r.texto.includes("1. [verificado]") && r.texto.includes("head abc1234"), "verificado com evidência completa");
  r = await optin.chamar("criterio", { acao: "novo_head", alvo: A, head: "def5678" });
  afirmar(!r.erro && r.texto.includes("1. [aberto]"), "push novo: o verificado volta a aberto");
  r = await optin.chamar("criterio", { acao: "listar", alvo: "app#7" });
  afirmar(!r.erro && r.texto.includes("1. [aberto]") && r.texto.includes("2. [aberto]"), "listar pelo repo#n (sem owner)");
  r = await optin.chamar("criterio", { acao: "listar", alvo: "nao-e-card" });
  afirmar(r.erro, "alvo que não é card é recusado");

  r = await optin.chamar("criterio", { acao: "registrar", alvo: "app#7", criterios: [{ texto: "Terceiro" }] });
  afirmar(r.texto.includes("Publicado em org/app#7"), "repo#n cujo nome curto é único na lista do opt-in publica no repo da lista");
  r = await optin.chamar("criterio", { acao: "registrar", alvo: "outro/repo#7", criterios: [{ texto: "Quarto" }] });
  afirmar(r.texto.includes("Não publicado:") && r.texto.includes("opt-in"), "repo fora do opt-in: grava e diz por que não publicou");

  // Sem mudança, sem comentário: registrar idempotente e novo_head repetido não falam no card.
  let antes = readFileSync(ghLog, "utf8").split("\n").filter(Boolean).length;
  r = await optin.chamar("criterio", { acao: "registrar", alvo: A, criterios: [{ k: 1, texto: "Entrar mostra o painel" }] });
  afirmar(!r.erro && !r.texto.includes("Publicado") && readFileSync(ghLog, "utf8").split("\n").filter(Boolean).length === antes, "registrar idempotente não comenta no card");
  r = await optin.chamar("criterio", { acao: "novo_head", alvo: A, head: "def5678" });
  afirmar(!r.erro && readFileSync(ghLog, "utf8").split("\n").filter(Boolean).length === antes, "novo_head repetido não comenta no card");
  // O listar devolve, em JSON, o que o portão precisa ler: evidência e fala_id.
  r = await optin.chamar("criterio", { acao: "transicionar", alvo: A, k: 1, estado: "verificado", evidencia: { ...ev, head: "def5678" }, publicar: false });
  r = await optin.chamar("criterio", { acao: "listar", alvo: A });
  const json = JSON.parse(r.texto.slice(r.texto.lastIndexOf("\n[") + 1));
  afirmar(json[0].evidencia?.head === "def5678" && json[0].evidencia.sha256.length === 1 && "fala_id" in json[0] && typeof json[0].texto_sha256 === "string", "listar devolve evidência, fala_id e texto_sha256 em JSON");
  // Texto livre no comentário público: sem menção, sem HTML, sem quebra de linha.
  r = await optin.chamar("criterio", { acao: "registrar", alvo: A, criterios: [{ texto: "avisa @alguem <img src=x>\n# titulo" }] });
  const corpo = readFileSync(ghCorpo, "utf8");
  afirmar(r.texto.includes("Publicado") && !corpo.includes("@alguem") && !corpo.includes("<img") && !corpo.includes("\n# titulo"), "o comentário neutraliza menção, HTML e quebra de linha do texto do critério");

  // ---- a entidade na vizinhança do card -----------------------------------------------------------
  const viz = await optin.chamar("vizinhanca", { alvo: A });
  afirmar(viz.texto.includes("[criterio]") && viz.texto.includes("Entrar mostra o painel") && viz.texto.includes("pertence"), "a `vizinhanca` do card lista os critérios ligados a ele");
  optin.fechar();

  // ---- sem o opt-in não há comentário ---------------------------------------------------------------
  console.log("sem o opt-in");
  writeFileSync(ghLog, "");
  const sem = subir(brain, cfgBase({ escrita: { comentarioNoCard: [] } }), join(tmp, "b.db"));
  await sem.pronto;
  r = await sem.chamar("criterio", { acao: "registrar", alvo: A, criterios: [{ texto: "x" }] });
  afirmar(!r.erro && r.texto.includes("Não publicado:") && readFileSync(ghLog, "utf8") === "", "escrita.comentarioNoCard vazio: grava, não publica");
  sem.fechar();
  writeFileSync(ghLog, "");
  const legado = subir(brain, cfgBase(), join(tmp, "c.db"));
  await legado.pronto;
  r = await legado.chamar("criterio", { acao: "registrar", alvo: A, criterios: [{ texto: "x" }] });
  afirmar(!r.erro && r.texto.includes("Não publicado:") && readFileSync(ghLog, "utf8") === "", "config legada (sem escrita): grava, não publica");
  r = await legado.chamar("criterio", { acao: "registrar", alvo: A, criterios: [{ texto: "y" }], publicar: false });
  afirmar(!r.erro && !r.texto.includes("publicado"), "publicar:false nem tenta");
  legado.fechar();

  // ---- as tools que já existiam não mudaram ---------------------------------------------------------
  console.log("tools existentes intactas (contra a origin/dev)");
  const ref = join(tmp, "ref");
  mkdirSync(ref);
  // A pasta do pacote na origin/dev: `packages/brain-mcp` depois da F5 do #100, `brain-mcp` antes.
  const pastaPacote = ["packages/brain-mcp", "brain-mcp"].find(
    (p) => spawnSync("git", ["-C", raiz, "cat-file", "-e", `origin/dev:${p}/package.json`]).status === 0,
  ) ?? "packages/brain-mcp";
  const arq = spawnSync("sh", ["-c", `git -C "${raiz}" archive origin/dev ${pastaPacote} | tar -x -C "${ref}"`], { encoding: "utf8" });
  if (arq.status !== 0) {
    afirmar(false, `não deu para extrair origin/dev: ${arq.stderr}`);
  } else {
    const dir = join(ref, pastaPacote);
    symlinkSync(join(brain, "node_modules"), join(dir, "node_modules"));
    const tsc = spawnSync(process.execPath, [join(brain, "node_modules", "typescript", "bin", "tsc")], { cwd: dir, encoding: "utf8" });
    afirmar(tsc.status === 0, `a origin/dev compila (${tsc.stdout.slice(0, 200)})`);
    const velho = subir(dir, cfgBase(), join(tmp, "d.db"));
    await velho.pronto;
    const novo = subir(brain, cfgBase(), join(tmp, "e.db"));
    await novo.pronto;
    const tv = await velho.tools();
    const tn = await novo.tools();
    velho.fechar();
    novo.fechar();
    afirmar(tv.length >= 8, `a origin/dev tem as 8 tools de antes (${tv.length}; 9 depois que a criterio entrou)`);
    for (const t of tv) {
      const igual = tn.find((x) => x.name === t.name);
      afirmar(igual && JSON.stringify(igual) === JSON.stringify(t), `${t.name}: descrição, título e esquema idênticos`);
    }
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
console.log(falhas === 0 ? "\nOK" : `\n${falhas} falha(s)`);
process.exit(falhas === 0 ? 0 : 1);
