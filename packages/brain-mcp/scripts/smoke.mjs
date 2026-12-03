// Smoke test: sobe o servidor por stdio e exercita initialize + tools/list + tools/call.
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { semJev } from "./sem-jev.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const limpeza = semJev(root);
if (limpeza.erro) {
  console.error("FALHOU: " + limpeza.erro);
  process.exit(1);
}
// BRAIN_SMOKE_CASOS=<json> troca as consultas fixas e o mínimo de features por um corpus que não é o
// do mantenedor: {busca, buscaCodigo, buscaGithub, vizinhanca, buscaNatural, minFeatures}. Chave ausente
// no arquivo = o padrão genérico daqui (palavras que qualquer índice com decisões, código e cards tem); o domínio do mantenedor mora num arquivo fora do repo.
const casos = { ...{
  busca: "decisão",
  buscaCodigo: "export",
  buscaGithub: "card",
  vizinhanca: "1",
  buscaNatural: "o que foi decidido sobre isto e por quê?",
  minFeatures: 1,
} };
if (process.env.BRAIN_SMOKE_CASOS) {
  try {
    Object.assign(casos, JSON.parse(readFileSync(process.env.BRAIN_SMOKE_CASOS, "utf8")));
  } catch (err) {
    console.error(`FALHOU: BRAIN_SMOKE_CASOS ilegível em ${process.env.BRAIN_SMOKE_CASOS}: ${err.message}`);
    process.exit(1);
  }
}
const child = spawn(process.execPath, [join(root, "dist", "index.js")], {
  stdio: ["pipe", "pipe", "inherit"],
});

let buf = "";
const pending = new Map();
child.stdout.on("data", (d) => {
  buf += d.toString();
  let idx;
  while ((idx = buf.indexOf("\n")) !== -1) {
    const line = buf.slice(0, idx).trim();
    buf = buf.slice(idx + 1);
    if (!line) continue;
    try {
      const msg = JSON.parse(line);
      if (msg.id !== undefined && pending.has(msg.id)) {
        pending.get(msg.id)(msg);
        pending.delete(msg.id);
      }
    } catch {
      /* ignora linhas não-JSON */
    }
  }
});

let nextId = 1;
function request(method, params) {
  const id = nextId++;
  return new Promise((resolveP, rejectP) => {
    pending.set(id, resolveP);
    setTimeout(() => rejectP(new Error(`timeout em ${method}`)), 90000);
    child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
  });
}
function notify(method, params) {
  child.stdin.write(JSON.stringify({ jsonrpc: "2.0", method, params }) + "\n");
}

function fail(msg) {
  console.error("FALHOU: " + msg);
  child.kill();
  process.exit(1);
}

const init = await request("initialize", {
  protocolVersion: "2025-03-26",
  capabilities: {},
  clientInfo: { name: "smoke", version: "0" },
});
if (!init.result?.serverInfo?.name) fail("initialize sem serverInfo");
const versaoPacote = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).version;
if (init.result.serverInfo.version !== versaoPacote) fail(`initialize anuncia a versão ${init.result.serverInfo.version}, e o package.json diz ${versaoPacote}`);
console.log("initialize OK:", init.result.serverInfo.name, init.result.serverInfo.version, "| instructions:", !!init.result.instructions);
notify("notifications/initialized", {});

const list = await request("tools/list", {});
const names = (list.result?.tools ?? []).map((t) => t.name).sort();
console.log("tools:", names.join(", "));
const expected = ["feature_timeline", "lembrar", "list_features", "read_doc", "recent_activity", "reindex", "search_context", "vizinhanca"];
for (const e of expected) if (!names.includes(e)) fail(`tool ausente: ${e}`);

const search = await request("tools/call", {
  name: "search_context",
  arguments: { query: casos.busca, limit: 5 },
});
const searchText = search.result?.content?.[0]?.text ?? "";
console.log(`\n--- search_context('${casos.busca}') ---\n` + searchText.slice(0, 900));
if (search.result?.isError || !searchText || searchText.startsWith("Nenhum resultado")) {
  fail(`search_context sem resultados para '${casos.busca}'`);
}

// O slug sai do próprio índice (card #55): um slug fixo envelhece com o corpus e deixa a base
// vermelha sem defeito no código. A chamada ao list_features é própria, e não a do bloco de
// baixo, para que um índice sem feature nenhuma falhe AQUI, com a mensagem que diz isso, e não
// como "poucas features".
const catalogo = await request("tools/call", { name: "list_features", arguments: {} });
const catalogoText = catalogo.result?.content?.[0]?.text ?? "";
if (catalogo.error || catalogo.result?.isError) {
  // isError com texto vazio ou ausente: o resultado inteiro é o único sinal da causa.
  const motivo = catalogo.error
    ? JSON.stringify(catalogo.error)
    : catalogoText || JSON.stringify(catalogo.result);
  fail("feature_timeline: o list_features que daria o slug falhou: " + motivo.slice(0, 300));
}
// Índice vazio se reconhece pelo sentinela do list_features (src/tools.ts), e não pela falta de
// slug: um texto que não parseia é outra falha, de formato, e diz o que chegou.
if (catalogoText.startsWith("Nenhuma feature encontrada")) {
  fail(
    "feature_timeline: o índice não tem nenhuma feature (o list_features não listou nenhuma), " +
      "então não há slug para provar a tool"
  );
}
const slug = catalogoText
  .split("\n")
  .map((l) => l.match(/^- (\S+) \[/)?.[1])
  .find(Boolean);
if (!slug) {
  const recebido = catalogoText
    ? JSON.stringify(catalogoText.slice(0, 300))
    : "texto vazio; resultado " + JSON.stringify(catalogo.result ?? null).slice(0, 300);
  fail(
    "feature_timeline: o list_features respondeu num formato inesperado (nenhuma linha " +
      "'- <slug> [' e não é o 'Nenhuma feature encontrada'): " + recebido
  );
}

const tl = await request("tools/call", {
  name: "feature_timeline",
  arguments: { feature: slug },
});
const tlText = tl.result?.content?.[0]?.text ?? "";
console.log(`\n--- feature_timeline('${slug}') ---\n` + tlText.slice(0, 900));
if (!tlText.includes("Documentos:")) {
  fail(`feature_timeline sem documentos para '${slug}', que o list_features listou`);
}

const feats = await request("tools/call", { name: "list_features", arguments: {} });
const featsText = feats.result?.content?.[0]?.text ?? "";
const nFeats = featsText.split("\n").filter((l) => l.startsWith("- ")).length;
console.log(`\nlist_features OK: ${nFeats} features`);
if (nFeats < casos.minFeatures) fail("list_features com poucas features");

const code = await request("tools/call", {
  name: "search_context",
  arguments: { query: casos.buscaCodigo, source: "code", limit: 3 },
});
const codeText = code.result?.content?.[0]?.text ?? "";
console.log("\n--- search_context code ---\n" + codeText.slice(0, 500));

const gh = await request("tools/call", {
  name: "search_context",
  arguments: { query: casos.buscaGithub, source: "github", limit: 3 },
});
console.log("\n--- search_context github ---\n" + (gh.result?.content?.[0]?.text ?? "").slice(0, 600));

const viz = await request("tools/call", { name: "vizinhanca", arguments: { alvo: casos.vizinhanca } });
const vizText = viz.result?.content?.[0]?.text ?? "";
console.log(`\n--- vizinhanca(${casos.vizinhanca}) ---\n` + vizText.slice(0, 900));
if (!vizText.includes("implementa") && !vizText.includes("toca")) fail(`vizinhanca sem arestas para o card ${casos.vizinhanca}`);

const semantica = await request("tools/call", {
  name: "search_context",
  arguments: { query: casos.buscaNatural, limit: 3 },
});
const semText = semantica.result?.content?.[0]?.text ?? "";
console.log("\n--- busca em linguagem natural ---\n" + semText.slice(0, 700));
if (semText.startsWith("Nenhum resultado")) fail("busca em linguagem natural sem resultados");

const recent = await request("tools/call", {
  name: "recent_activity",
  arguments: { dias: 14 },
});
const recentText = recent.result?.content?.[0]?.text ?? "";
console.log("\n--- recent_activity(14) ---\n" + recentText.slice(0, 1400));
if (!recentText.includes("GitHub")) fail("recent_activity sem seção GitHub");

console.log("\nSMOKE OK");
child.kill();
process.exit(0);
