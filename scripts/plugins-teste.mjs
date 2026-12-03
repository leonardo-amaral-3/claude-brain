#!/usr/bin/env node
// Testa os dois plugins (`brain` e `gm`) e o marketplace (F5, R5.2): os JSON são válidos, cada comando de hook
// aponta para arquivo que existe, os hooks dos dois plugins juntos são os do `registro` do manifesto, nenhum
// plugin declara servidor MCP, as versões conferem e cada skill tem SKILL.md com `name:` igual à pasta.
// Sem rede, sem `claude`. Uso: node scripts/plugins-teste.mjs — sai 0 se tudo passa, 1 se algo falha.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const raiz = join(dirname(fileURLToPath(import.meta.url)), "..");
let falhas = 0;
const afirmar = (ok, msg) => {
  console.log(`  ${ok ? "ok  " : "FALHA"} ${msg}`);
  if (!ok) falhas++;
};
const json = (...p) => {
  try {
    return JSON.parse(readFileSync(join(raiz, ...p), "utf8"));
  } catch (e) {
    afirmar(false, `${p.join("/")} é JSON válido (${e.message})`);
    return null;
  }
};

const VERSOES = { brain: "0.1.0", gm: "0.2.0" };
const manifesto = json("manifesto.json");
const mkt = json(".claude-plugin", "marketplace.json");

console.log("marketplace.json");
afirmar(mkt?.plugins?.map((p) => p.name).sort().join() === "brain,gm", "lista os plugins brain e gm");
for (const p of mkt?.plugins ?? []) {
  afirmar(existsSync(join(raiz, p.source, ".claude-plugin", "plugin.json")), `${p.name}: source ${p.source} tem .claude-plugin/plugin.json`);
  afirmar(p.version === VERSOES[p.name], `${p.name}: versão ${p.version} no marketplace é ${VERSOES[p.name]}`);
}

const doRegistro = [];
const dosPlugins = [];
for (const nome of ["brain", "gm"]) {
  console.log(`plugin ${nome}`);
  const pj = json("plugins", nome, ".claude-plugin", "plugin.json");
  const hj = json("plugins", nome, "hooks", "hooks.json");
  afirmar(pj?.name === nome && pj?.version === VERSOES[nome], `plugin.json: name ${nome}, versão ${VERSOES[nome]}`);
  afirmar(pj?.license === "MIT" && typeof pj?.author?.name === "string", "plugin.json: licença MIT e autor");
  afirmar(!("mcpServers" in (pj ?? {})) && !existsSync(join(raiz, "plugins", nome, ".mcp.json")) && !("mcpServers" in (hj ?? {})), "sem mcpServers: o servidor vem do pacote npm (brain install-mcp)");
  for (const [evento, grupos] of Object.entries(hj?.hooks ?? {})) {
    for (const g of grupos) {
      for (const h of g.hooks) {
        const arq = /^node "\$\{CLAUDE_PLUGIN_ROOT\}\/hooks\/([^"\s]+)"$/.exec(h.command)?.[1]; // caminho entre aspas (aviso do `claude plugin validate`)
        afirmar(arq && existsSync(join(raiz, "plugins", nome, "hooks", arq)), `${evento}: ${h.command} aponta para arquivo que existe`);
        dosPlugins.push([evento, g.matcher ?? "", arq, h.if ?? "", h.timeout, h.statusMessage ?? ""].join("|"));
      }
    }
  }
  const pasta = join(raiz, "plugins", nome, "skills");
  for (const s of existsSync(pasta) ? readdirSync(pasta, { withFileTypes: true }).filter((d) => d.isDirectory() && !d.name.startsWith("_")) : []) {
    const md = join(pasta, s.name, "SKILL.md");
    const nomeNoMd = existsSync(md) ? /^name:\s*(\S+)/m.exec(readFileSync(md, "utf8"))?.[1] : null;
    afirmar(nomeNoMd === s.name, `skill ${s.name}: SKILL.md com name igual à pasta (${nomeNoMd})`);
  }
}
for (const d of manifesto?.registro ?? []) doRegistro.push([d.evento, d.matcher ?? "", d.arquivo, d.if ?? "", d.timeout, d.statusMessage ?? ""].join("|"));
console.log("hooks dos dois plugins x registro do manifesto");
afirmar(JSON.stringify([...dosPlugins].sort()) === JSON.stringify([...doRegistro].sort()), "mesmos eventos, matchers, `if`, timeouts e mensagens");
const gm = json("plugins", "gm", "hooks", "hooks.json");
afirmar(Object.values(gm?.hooks ?? {}).flat().flatMap((g) => g.hooks).every((h) => /(falas|portao-pr)\.js"$/.test(h.command)), "o plugin gm liga só falas.js e portao-pr.js");

console.log(falhas === 0 ? "\ntudo certo" : `\n${falhas} falha(s)`);
process.exit(falhas === 0 ? 0 : 1);
