#!/usr/bin/env node
// Onde moram as specs de um repo (critério 4 do #175): a linha `- **Specs**: `<caminho>`` de
// `## Convenções da esteira`, no `CLAUDE.md` do repo e, sem ela, no do workspace. O condutor
// (`localizarSpec`) e o passo `especificar` resolvem pelo mesmo script, para nunca divergirem.
//
// - Com `ref`, o `CLAUDE.md` do repo vem de `git show <ref>:CLAUDE.md` (falha → como ausente); sem,
//   do disco. O do workspace é sempre do disco (não é versionado).
// - `<WS>` no começo do valor vira o `prefixo` do único workspace de `brain-workspaces.json` que não
//   contém o repo; zero ou mais de um → erro. Outro `<…>` ou `~` → erro. Relativo → pela pasta do
//   `CLAUDE.md` que o declarou. Sem a linha → `declarada: false` e `<repo>/planning` (a busca de hoje).
//
// Uso: node lugar-specs.mjs --repo <dir> [--workspace <dir>] [--ref <ref>]
// Saída: `{ raiz, fonte }` numa linha e código 0; erro → mensagem no stderr e código 2.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { acharConfigEfetiva } from "./caminhos.mjs";

export const CAMINHO_RESOLVEDOR = acharConfigEfetiva(import.meta.url, 3);
const RE_SPECS = /^\s*-\s*\*\*Specs\*\*:\s*`([^`]+)`/m;

function carregarResolvedor() {
  return createRequire(import.meta.url)(CAMINHO_RESOLVEDOR);
}

const barras = (p) => String(p).split("\\").join("/");

/** O trecho de `## Convenções da esteira` até o próximo `## `, ou null. */
export function secaoConvencoes(texto) {
  const linhas = String(texto).split(/\r?\n/);
  const ini = linhas.findIndex((l) => /^##\s+Convenções da esteira\s*$/.test(l));
  if (ini < 0) return null;
  let fim = linhas.findIndex((l, i) => i > ini && /^## /.test(l));
  if (fim < 0) fim = linhas.length;
  return linhas.slice(ini + 1, fim).join("\n");
}

/** O valor cru da linha `Specs` num `CLAUDE.md`, ou null. */
export function valorDeSpecs(texto) {
  const secao = secaoConvencoes(texto);
  if (secao == null) return null;
  const m = secao.match(RE_SPECS);
  return m ? m[1].trim() : null;
}

function lerDisco(arquivo) {
  try {
    return readFileSync(arquivo, "utf8");
  } catch {
    return null;
  }
}

function lerPorRef(repo, ref) {
  const r = spawnSync("git", ["-C", repo, "show", `${ref}:CLAUDE.md`], { encoding: "utf8" });
  return r.status === 0 ? r.stdout : null;
}

/** `p` contém `alvo` (fronteira de pasta, sem caixa, como `workspaceDoCwd`). */
function contem(p, alvo) {
  const a = barras(alvo).toLowerCase().replace(/\/+$/, "");
  const b = barras(p).toLowerCase().replace(/\/+$/, "");
  return a === b || a.startsWith(b + "/");
}

function resolverWS(repo, workspacesArquivo) {
  const arquivo =
    workspacesArquivo ||
    process.env.BRAIN_WORKSPACES ||
    join(process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude"), "brain-workspaces.json");
  const c = carregarResolvedor().lerWorkspaces({ arquivo: workspacesArquivo });
  const fora = c ? c.workspaces.filter((w) => w.prefixo && !contem(w.prefixo, repo)) : [];
  if (fora.length !== 1) return { erro: `<WS> sem resolução: ${fora.length} workspaces fora de ${repo} em ${arquivo}` };
  return { prefixo: fora[0].prefixo.replace(/[\\/]+$/, "") };
}

/**
 * A raiz das specs do repo.
 * → `{ declarada: true, raiz, fonte }` | `{ declarada: false, raiz: <repo>/planning, fonte: null }` | `{ erro }`
 */
export function lugarDasSpecs({ repo, workspace, ref = null, workspacesArquivo } = {}) {
  if (!repo) return { erro: "lugarDasSpecs: falta o repo" };
  const repoAbs = resolve(repo);
  const wsAbs = resolve(workspace || dirname(repoAbs));
  const candidatos = [
    ref
      ? { texto: lerPorRef(repoAbs, ref), base: repoAbs, fonte: `${join(repoAbs, "CLAUDE.md")}@${ref}` }
      : { texto: lerDisco(join(repoAbs, "CLAUDE.md")), base: repoAbs, fonte: join(repoAbs, "CLAUDE.md") },
    { texto: lerDisco(join(wsAbs, "CLAUDE.md")), base: wsAbs, fonte: join(wsAbs, "CLAUDE.md") },
  ];
  for (const c of candidatos) {
    if (c.texto == null) continue;
    const cru = valorDeSpecs(c.texto);
    if (cru == null) continue;
    let valor = cru.replace(/[\\/]+$/, "") || cru;
    if (valor.startsWith("<WS>") && (valor.length === 4 || /^<WS>[\\/]/.test(valor))) {
      const resto = valor.slice(4);
      if (/<[^>]*>|~/.test(resto)) return { erro: `valor de Specs não suportado: ${cru}` };
      let ws;
      try {
        ws = resolverWS(repoAbs, workspacesArquivo);
      } catch (e) {
        return { erro: `não consegui carregar o resolvedor da config (${CAMINHO_RESOLVEDOR}): ${e.message}` };
      }
      if (ws.erro) return { erro: ws.erro };
      valor = ws.prefixo + resto;
    } else if (/<[^>]*>|~/.test(valor)) {
      return { erro: `valor de Specs não suportado: ${cru}` };
    }
    const raiz = isAbsolute(valor) ? valor : resolve(c.base, valor);
    return { declarada: true, raiz, fonte: c.fonte };
  }
  return { declarada: false, raiz: join(repoAbs, "planning"), fonte: null };
}

function lerArgs(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const nome = { "--repo": "repo", "--workspace": "workspace", "--ref": "ref" }[a];
    if (!nome || argv[i + 1] === undefined) throw new Error(`argumento inválido: ${a}`);
    o[nome] = argv[++i];
  }
  if (!o.repo) throw new Error("falta --repo <dir>");
  return o;
}

export function main(argv) {
  let args;
  try {
    args = lerArgs(argv);
  } catch (e) {
    process.stderr.write(`lugar-specs: ${e.message}\nUso: node lugar-specs.mjs --repo <dir> [--workspace <dir>] [--ref <ref>]\n`);
    return 2;
  }
  const r = lugarDasSpecs(args);
  if (r.erro) {
    process.stderr.write(`lugar-specs: ${r.erro}\n`);
    return 2;
  }
  process.stdout.write(JSON.stringify({ raiz: r.raiz, fonte: r.fonte }) + "\n");
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
