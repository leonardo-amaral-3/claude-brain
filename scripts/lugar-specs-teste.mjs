#!/usr/bin/env node
// Testa `plugins/gm/skills/_esteira/lib/lugar-specs.mjs` (#175, critério 4): a linha `Specs` de
// `## Convenções da esteira`, repo antes do workspace, `<WS>`, valores não suportados, leitura por
// `ref` e a CLI. Usa pastas temporárias e um `brain-workspaces.json` temporário (nunca o real).
// Sem rede, sem `claude`, sem `gh`.
// Uso: node scripts/lugar-specs-teste.mjs — sai 0 se tudo passa, 1 se algo falha.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const aqui = dirname(fileURLToPath(import.meta.url));
const lib = join(aqui, "..", "plugins", "gm", "skills", "_esteira", "lib", "lugar-specs.mjs");
const { lugarDasSpecs } = await import(pathToFileURL(lib).href);

let falhas = 0;
const afirmar = (ok, msg) => {
  if (!ok) {
    falhas++;
    console.error(`FALHOU: ${msg}`);
  } else console.log(`ok: ${msg}`);
};

const casa = realpathSync(mkdtempSync(join(tmpdir(), "lugar-specs-")));
const ws = join(casa, "ws");
const repo = join(ws, "repo");
const outro = join(casa, "outro");
mkdirSync(repo, { recursive: true });
mkdirSync(outro, { recursive: true });

const claude = (linhaSpecs, { fora = false } = {}) =>
  [
    "# Repo",
    "",
    fora && linhaSpecs ? linhaSpecs : "",
    "## Convenções da esteira",
    "",
    "- **Portão de teste**: `local`",
    !fora && linhaSpecs ? linhaSpecs : "",
    "",
    "## Board",
    "",
    "- Project: number `9`",
    "",
  ].join("\n");
const escrever = (pasta, texto) => writeFileSync(join(pasta, "CLAUDE.md"), texto);
const wsJson = (prefixos) => {
  const f = join(casa, `ws-${Math.random().toString(36).slice(2)}.json`);
  writeFileSync(f, JSON.stringify({ workspaces: prefixos.map((p, i) => ({ nome: `w${i}`, prefixo: p })) }));
  return f;
};
const wsUm = wsJson([ws, outro]);

// Linha no repo vence a do workspace.
escrever(repo, claude("- **Specs**: `/abs/do-repo/` — do repo"));
escrever(ws, claude("- **Specs**: `/abs/do-ws`"));
{
  const r = lugarDasSpecs({ repo, workspacesArquivo: wsUm });
  afirmar(r.declarada === true && r.raiz === "/abs/do-repo" && r.fonte === join(repo, "CLAUDE.md"), "linha do repo vence a do workspace (barra final tirada)");
}

// Sem linha no repo → a do workspace; relativo resolve pela pasta do CLAUDE.md que declarou.
escrever(repo, claude(null));
escrever(ws, claude("- **Specs**: `notas/planning`"));
{
  const r = lugarDasSpecs({ repo, workspacesArquivo: wsUm });
  afirmar(r.declarada && r.raiz === join(ws, "notas", "planning") && r.fonte === join(ws, "CLAUDE.md"), "relativo do workspace resolve pela pasta do workspace");
}
escrever(repo, claude("- **Specs**: `docs/specs`"));
{
  const r = lugarDasSpecs({ repo, workspacesArquivo: wsUm });
  afirmar(r.declarada && r.raiz === join(repo, "docs", "specs"), "relativo do repo resolve pela pasta do repo");
}

// <WS>: um workspace fora do repo resolve; zero ou dois → erro.
escrever(repo, claude("- **Specs**: `<WS>/claude/privado/planning`"));
{
  const r = lugarDasSpecs({ repo, workspacesArquivo: wsUm });
  afirmar(r.declarada && r.raiz === join(outro, "claude", "privado", "planning"), "<WS> com um workspace de fora resolve para o prefixo dele");
  const zero = lugarDasSpecs({ repo, workspacesArquivo: wsJson([ws]) });
  afirmar(typeof zero.erro === "string" && /<WS> sem resolução: 0 workspaces/.test(zero.erro), "<WS> com zero workspaces de fora → erro");
  const dois = lugarDasSpecs({ repo, workspacesArquivo: wsJson([ws, outro, join(casa, "terceiro")]) });
  afirmar(typeof dois.erro === "string" && /<WS> sem resolução: 2 workspaces/.test(dois.erro), "<WS> com dois workspaces de fora → erro");
  const fronteira = lugarDasSpecs({ repo, workspacesArquivo: wsJson([ws, `${repo}-x`]) });
  afirmar(fronteira.declarada && fronteira.raiz === join(`${repo}-x`, "claude", "privado", "planning"), "<WS>: prefixo vizinho sem fronteira de pasta não conta como contendo o repo");
  const semArquivo = lugarDasSpecs({ repo, workspacesArquivo: join(casa, "nao-existe.json") });
  afirmar(typeof semArquivo.erro === "string" && /0 workspaces/.test(semArquivo.erro), "<WS> sem brain-workspaces.json legível → erro");
}

// Valores não suportados.
for (const v of ["~/planning", "<OUTRO>/planning", "<WS>/x/<Y>", "<WS>x"]) {
  escrever(repo, claude(`- **Specs**: \`${v}\``));
  const r = lugarDasSpecs({ repo, workspacesArquivo: wsUm });
  afirmar(typeof r.erro === "string" && r.erro.startsWith("valor de Specs não suportado"), `valor não suportado (${v}) → erro`);
}

// Sem linha em lugar nenhum → busca de hoje.
escrever(repo, claude(null));
escrever(ws, claude(null));
{
  const r = lugarDasSpecs({ repo, workspacesArquivo: wsUm });
  afirmar(r.declarada === false && r.raiz === join(repo, "planning") && r.fonte === null, "sem linha → declarada: false e repo/planning");
}

// Linha fora de `## Convenções da esteira` não conta.
escrever(repo, claude("- **Specs**: `/abs/fora`", { fora: true }));
{
  const r = lugarDasSpecs({ repo, workspacesArquivo: wsUm });
  afirmar(r.declarada === false, "linha fora de `## Convenções da esteira` não conta");
}

// `workspace` explícito.
const wsAlt = join(casa, "alt");
mkdirSync(wsAlt);
escrever(wsAlt, claude("- **Specs**: `planning`"));
{
  const r = lugarDasSpecs({ repo, workspace: wsAlt, workspacesArquivo: wsUm });
  afirmar(r.declarada && r.raiz === join(wsAlt, "planning"), "--workspace explícito é o lido");
}

// Leitura por `ref`: o CLAUDE.md commitado vence o do disco; ref inválida → como ausente.
const git = (...a) => spawnSync("git", ["-C", repo, ...a], { encoding: "utf8" });
git("init", "-q");
git("config", "user.email", "t@t");
git("config", "user.name", "t");
escrever(repo, claude("- **Specs**: `/abs/commitado`"));
git("add", "CLAUDE.md");
git("commit", "-q", "-m", "x");
escrever(repo, claude("- **Specs**: `/abs/do-disco`"));
{
  const r = lugarDasSpecs({ repo, ref: "HEAD", workspacesArquivo: wsUm });
  afirmar(r.declarada && r.raiz === "/abs/commitado" && r.fonte === `${join(repo, "CLAUDE.md")}@HEAD`, "com ref, lê o CLAUDE.md commitado e a fonte leva @ref");
  escrever(ws, claude("- **Specs**: `/abs/ws-por-ref`"));
  const r2 = lugarDasSpecs({ repo, ref: "nao-existe", workspacesArquivo: wsUm });
  afirmar(r2.declarada && r2.raiz === "/abs/ws-por-ref", "ref que falha → repo como ausente, vale o workspace");
  const r3 = lugarDasSpecs({ repo, workspacesArquivo: wsUm });
  afirmar(r3.raiz === "/abs/do-disco", "sem ref, lê o CLAUDE.md do disco");
}

// CLI.
const cli = (...a) => spawnSync(process.execPath, [lib, ...a], { encoding: "utf8", env: { ...process.env, BRAIN_WORKSPACES: wsUm } });
{
  const r = cli("--repo", repo, "--ref", "HEAD");
  let j = null;
  try {
    j = JSON.parse(r.stdout);
  } catch {}
  afirmar(r.status === 0 && j && j.raiz === "/abs/commitado" && j.fonte.endsWith("@HEAD"), "CLI imprime { raiz, fonte } e sai 0");
  escrever(repo, claude("- **Specs**: `~/x`"));
  const e = cli("--repo", repo);
  afirmar(e.status === 2 && /não suportado/.test(e.stderr) && e.stdout === "", "CLI com erro → stderr e código 2");
  const u = cli();
  afirmar(u.status === 2 && /--repo/.test(u.stderr), "CLI sem --repo → código 2");
  escrever(repo, claude(null));
  escrever(ws, claude(null));
  const s = cli("--repo", repo);
  afirmar(s.status === 0 && JSON.parse(s.stdout).fonte === null, "CLI sem linha → raiz repo/planning, fonte null, código 0");
}

rmSync(casa, { recursive: true, force: true });
process.exit(falhas ? 1 : 0);
