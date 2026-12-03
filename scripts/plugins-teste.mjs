#!/usr/bin/env node
// Testa os dois plugins (`brain` e `gm`) e o marketplace (F5, R5.2): os JSON são válidos, cada comando de hook
// aponta para arquivo que existe, os hooks dos dois plugins juntos são os do `registro` do manifesto, nenhum
// plugin declara servidor MCP, as versões conferem com a do package.json do brain-mcp e cada skill tem SKILL.md com `name:` igual à pasta.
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

// divergências [{ onde, versao }] contra `fonte`; fonte ausente conta tudo como divergente (sem ok falso)
function divergencias(fonte, leituras) {
  return leituras.filter(([, v]) => !fonte || v !== fonte).map(([onde, versao]) => ({ onde, versao }));
}

const pacote = json("packages", "brain-mcp", "package.json");
const lock = json("packages", "brain-mcp", "package-lock.json");
const VERSAO = pacote?.version;
const semver = /^\d+\.\d+\.\d+$/.test(VERSAO ?? "");
const manifesto = json("manifesto.json");
const mkt = json(".claude-plugin", "marketplace.json");

console.log("versões");
afirmar(semver, `package.json do brain-mcp tem versão semver (${VERSAO})`);
if (semver) {
  const doPlugin = (nome) => json("plugins", nome, ".claude-plugin", "plugin.json")?.version;
  const doMkt = (nome) => mkt?.plugins?.find((p) => p.name === nome)?.version;
  const leituras = [
    ["packages/brain-mcp/package-lock.json (raiz)", lock?.version],
    ['packages/brain-mcp/package-lock.json (packages[""])', lock?.packages?.[""]?.version],
    ["plugins/brain/.claude-plugin/plugin.json", doPlugin("brain")],
    ["plugins/gm/.claude-plugin/plugin.json", doPlugin("gm")],
    [".claude-plugin/marketplace.json (brain)", doMkt("brain")],
    [".claude-plugin/marketplace.json (gm)", doMkt("gm")],
  ];
  const d = divergencias(VERSAO, leituras);
  for (const { onde, versao } of d) afirmar(false, `${onde}: versão ${versao}, e o package.json do brain-mcp diz ${VERSAO}`);
  if (d.length === 0) afirmar(true, `as ${leituras.length} leituras batem com ${VERSAO}`);
}
afirmar(divergencias("0.2.0", [["a", "0.2.0"], ["b", "0.1.0"]]).map((x) => x.onde).join() === "b", "conferência pega uma versão divergente");
afirmar(divergencias("0.2.0", [["a", "0.2.0"], ["b", "0.2.0"]]).length === 0, "conferência aceita versões iguais");
afirmar(divergencias(undefined, [["a", undefined]]).length === 1, "conferência sem fonte não dá ok");

console.log("marketplace.json");
afirmar(mkt?.plugins?.map((p) => p.name).sort().join() === "brain,gm", "lista os plugins brain e gm");
for (const p of mkt?.plugins ?? []) {
  afirmar(existsSync(join(raiz, p.source, ".claude-plugin", "plugin.json")), `${p.name}: source ${p.source} tem .claude-plugin/plugin.json`);
  if (semver) afirmar(p.version === VERSAO, `${p.name}: versão ${p.version} no marketplace é ${VERSAO}`);
}

const doRegistro = [];
const dosPlugins = [];
for (const nome of ["brain", "gm"]) {
  console.log(`plugin ${nome}`);
  const pj = json("plugins", nome, ".claude-plugin", "plugin.json");
  const hj = json("plugins", nome, "hooks", "hooks.json");
  afirmar(pj?.name === nome, `plugin.json: name ${nome}`);
  if (semver) afirmar(pj?.version === VERSAO, `plugin.json: versão ${pj?.version} é ${VERSAO}`);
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
