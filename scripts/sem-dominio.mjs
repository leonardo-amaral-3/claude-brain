#!/usr/bin/env node
// Varredura de domínio (F5, R5.7): nenhum termo do consumidor privado pode estar no repo público.
// Uso: node scripts/sem-dominio.mjs --termos <arquivo> [--permitir <glob>]... [--github <dono/repo>] [--raiz <pasta>]
//   --termos    arquivo com um termo por linha (linhas vazias e `#` ignoradas). Obrigatório; ausente ou vazio → 2.
//   --permitir  caminho (glob com `*` e `**`) que pode conter termo; repetível.
//   --github    além dos arquivos, lê título, corpo e comentários das issues e PRs de <dono/repo> (`gh api`, só leitura).
//   --raiz      pasta a varrer (padrão: a raiz do repo deste script).
// Casamento (decisão #3952): o termo vale como PALAVRA INTEIRA, sem caixa e sem acento. A fronteira é qualquer
// caractere que não seja letra ou dígito; `camelCase` e `_` quebram palavras antes de comparar, e um `s` final
// (plural) é aceito. `precificacao` não casa `precificacaoX`, mas casa `estornoParcial` com o termo `parcial`.
// Uma linha com `sem-dominio:ignorar` é pulada: serve a palavra comum que é também termo (uma chave de YAML, um
// nome de modo da CLI) e não pode mudar; fica à vista na revisão, e não revela o termo.
// A saída diz ONDE (arquivo:linha) e QUAL número de termo, nunca o termo: o log pode ir parar numa PR pública.
// Códigos: 0 limpo · 1 achou termo · 2 uso errado, termos ilegíveis ou vazios, ou leitura que falhou.
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

/** Texto comparável: sem acento, `_` e camelCase viram espaço, minúsculas. */
export function normalizar(texto) {
  return texto
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/_/g, " ")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .toLowerCase();
}

const escapar = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Compila os termos em regex de palavra inteira (plural `s` aceito). */
export function compilarTermos(termos) {
  return termos.map((t) => new RegExp(`(?<![a-z0-9])${escapar(normalizar(t).trim())}s?(?![a-z0-9])`, "u"));
}

/** Os números (a partir de 1) dos termos que aparecem no texto. */
export function termosEm(texto, regexes) {
  const n = normalizar(texto);
  const achados = [];
  regexes.forEach((r, i) => {
    if (r.test(n)) achados.push(i + 1);
  });
  return achados;
}

export function globParaRegex(glob) {
  const g = glob.split(sep).join("/");
  let re = "";
  for (let i = 0; i < g.length; i++) {
    if (g[i] === "*" && g[i + 1] === "*") {
      re += ".*";
      i++;
      if (g[i + 1] === "/") i++;
    } else if (g[i] === "*") re += "[^/]*";
    else re += escapar(g[i]);
  }
  return new RegExp(`^${re}$`);
}

export function lerArgumentos(argv) {
  const r = { termos: null, permitir: [], github: null, raiz: null, erros: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (["--termos", "--permitir", "--github", "--raiz"].includes(a)) {
      const v = argv[++i];
      if (!v || v.startsWith("--")) r.erros.push(`${a} precisa de um valor`);
      else if (a === "--permitir") r.permitir.push(v);
      else r[a.slice(2)] = v;
    } else r.erros.push(`argumento não reconhecido: ${a}`);
  }
  if (!r.termos) r.erros.push("--termos é obrigatório");
  return r;
}

const MARCADOR = "sem-dominio:ignorar";
const IGNORADAS = new Set([".git", "node_modules", "dist", "dist-base", ".eval-base", "data"]);

/** Os arquivos do repo: os que o git conhece (versionados e novos), ou a árvore inteira fora de git. */
export function listarArquivos(raiz) {
  const g = spawnSync("git", ["-C", raiz, "ls-files", "-z", "--cached", "--others", "--exclude-standard"], { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  if (g.status === 0) return g.stdout.split("\0").filter(Boolean).filter((f) => { try { return statSync(join(raiz, f)).isFile(); } catch { return false; } });
  const out = [];
  const andar = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (IGNORADAS.has(e.name)) continue;
      const c = join(dir, e.name);
      if (e.isDirectory()) andar(c);
      else if (e.isFile()) out.push(relative(raiz, c).split(sep).join("/"));
    }
  };
  andar(raiz);
  return out;
}

function lerTermos(caminho) {
  let texto;
  try {
    texto = readFileSync(caminho, "utf8");
  } catch (e) {
    return { erro: `não li o arquivo de termos ${caminho}: ${e.message}` };
  }
  const termos = texto.split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));
  return termos.length === 0 ? { erro: `o arquivo de termos ${caminho} está vazio: sem termo não há o que varrer` } : { termos };
}

function achadosNoGithub(repo, regexes) {
  const achados = [];
  for (const [rotulo, rota] of [["issue/PR", `repos/${repo}/issues?state=all&per_page=100`], ["comentario", `repos/${repo}/issues/comments?per_page=100`], ["comentario-de-PR", `repos/${repo}/pulls/comments?per_page=100`]]) {
    const r = spawnSync("gh", ["api", "--paginate", "--slurp", rota], { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
    if (r.status !== 0) return { erro: `gh api ${rota} falhou: ${(r.stderr || r.error?.message || "").trim()}` };
    let itens;
    try {
      itens = JSON.parse(r.stdout).flat();
    } catch {
      return { erro: `gh api ${rota} devolveu algo que não é JSON` };
    }
    for (const it of itens) {
      const ts = termosEm(`${it.title ?? ""}\n${it.body ?? ""}`, regexes);
      if (ts.length) achados.push(`github:${rotulo} ${it.html_url ?? `#${it.number ?? it.id}`}: termo(s) ${ts.join(",")}`);
    }
  }
  return { achados };
}

export function varrer({ raiz, termos, permitir = [] }) {
  const regexes = compilarTermos(termos);
  const permitidos = permitir.map(globParaRegex);
  const achados = [];
  for (const arq of listarArquivos(raiz)) {
    if (permitidos.some((p) => p.test(arq))) continue;
    const noNome = termosEm(arq, regexes);
    if (noNome.length) achados.push(`${arq}: no caminho: termo(s) ${noNome.join(",")}`);
    let texto;
    try {
      const buf = readFileSync(join(raiz, arq));
      if (buf.length > 4 * 1024 * 1024 || buf.includes(0)) continue; // binário ou enorme
      texto = buf.toString("utf8");
    } catch {
      continue;
    }
    texto.split("\n").forEach((linha, i) => {
      if (linha.includes(MARCADOR)) return;
      const ts = termosEm(linha, regexes);
      if (ts.length) achados.push(`${arq}:${i + 1}: termo(s) ${ts.join(",")}`);
    });
  }
  return achados;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = lerArgumentos(process.argv.slice(2));
  if (args.erros.length) {
    console.error(`sem-dominio: ${args.erros.join("; ")}\nuso: node scripts/sem-dominio.mjs --termos <arquivo> [--permitir <glob>]... [--github <dono/repo>] [--raiz <pasta>]`);
    process.exit(2);
  }
  const t = lerTermos(args.termos);
  if (t.erro) {
    console.error(`sem-dominio: ${t.erro}`);
    process.exit(2);
  }
  const raiz = args.raiz ?? join(dirname(fileURLToPath(import.meta.url)), "..");
  const achados = varrer({ raiz, termos: t.termos, permitir: args.permitir });
  if (args.github) {
    const g = achadosNoGithub(args.github, compilarTermos(t.termos));
    if (g.erro) {
      console.error(`sem-dominio: ${g.erro}`);
      process.exit(2);
    }
    achados.push(...g.achados);
  }
  for (const a of achados) console.log(a);
  console.log(achados.length === 0 ? `sem-dominio: limpo (${t.termos.length} termos)` : `sem-dominio: ${achados.length} ocorrência(s) — a saída não repete o termo, só o número dele no arquivo de termos`);
  process.exit(achados.length === 0 ? 0 : 1);
}
