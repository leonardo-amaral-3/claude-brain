#!/usr/bin/env node
// Entrada de linha de comando do QA como usuário (R5). Roda os critérios de um card pelo adaptador
// da superfície e escreve UM resultado por critério, já no formato de `evidencia` do contrato
// `### Critério` — pronto para a tool `criterio` do MCP transicionar. Não toca no banco do brain.
//
// Uso:
//   node qa.mjs --repo <dir> --card <n> --criterios <arquivo.json> --config <qa.json> \
//        [--superficie cli|web-url|electron] [--workspace <dir>] [--repo-nome <nome>] \
//        [--planning <pasta>] [--executor claude] [--head <sha>] [--saida <arquivo>] [--k 1,3]
//
//   --criterios  { "criterios": [ { "k": 1, "texto": "...", "cli": {...} | "web": {...} | "electron": {...} } ] }
//   --config     o bloco `qa` da config efetiva do repo (`{ superficie, evidencia, console_allowlist,
//                hosts_ensaio? }`), ou um objeto com ele em `qa`. `--superficie` sobrepõe.
//
// Saída (stdout, e em --saida): { versao: 1, repo, card, head, superficie, executor, resultados: [
//   { k, estado, motivo, evidencia: { arquivos, sha256, head, executor } | null } ] }
//
// Códigos: 0 = rodou (reprovado e inconclusivo são resultado, não erro; quem transiciona é o
// chamador) · 2 = argumento ou arquivo ilegível · 3 = PARADA caso=c: não há como testar (adaptador
// ausente, Playwright ou display faltando, host de produção). O agente nunca transforma isso em pulo.
import { readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { ALLOWLIST_PADRAO, carregarAllowlist, comTrava, executarCriterio, gravarEvidencia } from "./nucleo.mjs";

const aqui = dirname(fileURLToPath(import.meta.url));
const SUPERFICIES = ["cli", "web-url", "electron"];

function opcoes(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) throw new Error(`argumento solto: ${a}`);
    const v = argv[i + 1];
    if (v === undefined || v.startsWith("--")) throw new Error(`falta o valor de ${a}`);
    o[a.slice(2)] = v;
    i++;
  }
  return o;
}

const uso = (msg) => {
  console.error(`qa.mjs: ${msg}`);
  process.exit(2);
};
const parada = (motivo) => {
  console.log(JSON.stringify({ versao: 1, parada: { caso: "c", motivo } }));
  console.error(`PARADA caso=c: ${motivo}`);
  process.exit(3);
};

let o;
try {
  o = opcoes(process.argv.slice(2));
} catch (err) {
  uso(err.message);
}
for (const f of ["repo", "card", "criterios"]) if (!o[f]) uso(`falta --${f}`);
const repoDir = resolve(o.repo);
const card = Number(o.card);
if (!Number.isInteger(card) || card <= 0) uso(`--card inválido: ${o.card}`);

const lerJson = (arq, rotulo) => {
  try {
    return JSON.parse(readFileSync(arq, "utf8"));
  } catch (err) {
    return uso(`${rotulo} ilegível (${arq}): ${err.message}`);
  }
};
const lista = lerJson(o.criterios, "--criterios");
if (!Array.isArray(lista.criterios) || lista.criterios.length === 0) uso("--criterios sem a lista `criterios`");
const cfgBruta = o.config ? lerJson(o.config, "--config") : {};
const cfg = cfgBruta.qa ?? cfgBruta;
const superficie = o.superficie ?? cfg.superficie;
if (!SUPERFICIES.includes(superficie)) uso(`superfície inválida ou ausente: ${superficie} (use ${SUPERFICIES.join(", ")})`);
const evidenciaModo = cfg.evidencia ?? "local";
const repoNome = o["repo-nome"] ?? basename(repoDir);
// Erro de configuração da evidência aparece antes de rodar qualquer critério, e não depois, como
// um `inconclusivo` que esconde o motivo.
if (evidenciaModo === "local" && !o.workspace) uso("evidencia=local pede --workspace");
if (evidenciaModo === "repo" && !o.planning) uso("evidencia=repo pede --planning");
if (evidenciaModo !== "local" && evidenciaModo !== "repo") uso(`evidencia inválida: ${evidenciaModo} (local ou repo)`);
const nomeOk = (v) => typeof v === "string" && /^[\w.-]+$/.test(v) && !/^\.+$/.test(v);
if (!nomeOk(repoNome)) uso(`--repo-nome inválido: ${repoNome}`);
if (o.planning !== undefined && !nomeOk(o.planning)) uso(`--planning inválido: ${o.planning} (o nome da pasta, sem barra)`);
for (const c of lista.criterios) if (!Number.isInteger(c?.k) || c.k <= 0) uso(`critério com k inválido: ${JSON.stringify(c?.k)} (inteiro positivo)`);
const executor = o.executor ?? "claude";
let head = o.head;
if (!head) {
  const r = spawnSync("git", ["rev-parse", "HEAD"], { cwd: repoDir, encoding: "utf8" });
  if (r.status !== 0) uso("sem --head e o repo não tem HEAD");
  head = r.stdout.trim();
}
const so = o.k ? new Set(o.k.split(",").map(Number)) : null;

let allowlist;
try {
  const arq = cfg.console_allowlist ? (isAbsolute(cfg.console_allowlist) ? cfg.console_allowlist : resolve(repoDir, cfg.console_allowlist)) : ALLOWLIST_PADRAO;
  allowlist = carregarAllowlist(arq);
} catch (err) {
  uso(`allowlist ilegível: ${err.message}`);
}

// O adaptador da superfície. `cli` mora aqui; web-url e electron são módulos irmãos, e a falta de
// um deles é falta de como testar, não motivo para pular.
let adaptador;
try {
  const mod = await import(pathToFileURL(join(aqui, `${superficie}.mjs`)).href);
  adaptador = await mod.criar({ repoDir });
} catch (err) {
  parada(`adaptador ${superficie} indisponível: ${err.message}`);
}
const ctx = { repoDir, head, executor, hostsEnsaio: cfg.hosts_ensaio ?? [] };
const prep = adaptador.preparar ? await adaptador.preparar(ctx) : { ok: true };
if (!prep.ok) {
  await adaptador.encerrar?.();
  parada(prep.motivo);
}

const resultados = [];
let falhou = null;
try {
  await comTrava(repoDir, async () => {
    for (const criterio of lista.criterios) {
      if (so && !so.has(criterio.k)) continue;
      const r = await executarCriterio(adaptador, criterio, ctx);
      let evidencia = null;
      let estado = r.estado;
      let motivo = r.motivo;
      if (r.final) {
        try {
          const ev = gravarEvidencia({
            modo: evidenciaModo,
            workspace: o.workspace && resolve(o.workspace),
            repoDir,
            repoNome,
            card,
            pastaPlanning: o.planning,
            k: criterio.k,
            tentativa: r.final,
            tentativas: r.tentativas,
            estado,
            motivo,
            head,
            executor,
            allowlist,
          });
          const { bytes, ...contrato } = ev;
          evidencia = contrato;
        } catch (err) {
          // Evidência que não coube ou não pôde ser gravada: o veredito não se sustenta.
          estado = "inconclusivo";
          motivo = `evidência não gravada: ${err.message}`;
        }
      }
      resultados.push({ k: criterio.k, estado, motivo, evidencia });
    }
  });
} catch (err) {
  falhou = err;
} finally {
  await adaptador.encerrar?.();
}
// Só depois do `encerrar`: `uso` sai do processo, e o navegador não pode ficar aberto para trás.
if (falhou) uso(falhou.message);

const saida = { versao: 1, repo: repoNome, card, head, superficie, executor, resultados };
if (o.saida) writeFileSync(o.saida, JSON.stringify(saida, null, 2) + "\n");
console.log(JSON.stringify(saida));
