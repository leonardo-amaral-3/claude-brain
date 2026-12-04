// O que o portão da F2 lê da config efetiva (`### Config` do contrato): os papéis da etapa `codigo`, os
// `autores` e o `qa`. Quem responde é o modo de consulta do resolvedor da config (`config-efetiva.cjs painel
// --cwd <dir> [--repo <owner/repo>]`), o mesmo que o `painel.mjs` usa por dentro. Quando ele não responde
// (sem preset, no CI, sem o arquivo), vale o padrão escrito no contrato, e a saída diz isso (`origem`).
// Nunca uma lista vazia: sem papéis o portão aprovaria no vazio.
//
// Tudo que toca o mundo (rodar a CLI) entra por `executar`, injetável; o resto é puro.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { acharConfigEfetiva } from "./caminhos.mjs";

const AQUI = dirname(fileURLToPath(import.meta.url));
// O resolvedor da config, nos dois layouts (plugin: `<raiz>/lib/`, instalação: `<raiz>/hooks/`); de `lib/` são 3 níveis.
export const RESOLVEDOR_CLI = acharConfigEfetiva(AQUI, 3);

// Os padrões do contrato (`### Config`). `seguranca?` = só quando a spec é sensível.
export const PADRAO_POR_ETAPA = Object.freeze({
  "spec-feature": ["produto", "arquiteto", "seguranca"],
  "spec-correcao": ["dev-dominio", "qa", "seguranca?"],
  plano: ["arquiteto", "dev-dominio"],
  codigo: ["revisor", "arquiteto", "seguranca?"],
  "sob-demanda": ["arquiteto", "seguranca"],
  qa: ["qa"],
});

/**
 * Pede a config efetiva ao resolvedor (`config-efetiva.cjs painel`). Devolve `{ config, origem, nota }`:
 * `origem` é "painel" quando ele respondeu com JSON, "padrao-do-contrato" quando não. `repo` (owner/repo)
 * resolve os `autores` não declarados como o dono do repo, sem depender do `origin` do cwd.
 */
export function lerConfig({ cwd, repo = null, executar = executarPadrao, cli = RESOLVEDOR_CLI, existe = existsSync } = {}) {
  if (!existe(cli)) return padrao(`o resolvedor da config (${cli}) não existe`);
  let r;
  try {
    r = executar(process.execPath, [cli, "painel", "--cwd", cwd, ...(repo ? ["--repo", repo] : [])]);
  } catch (erro) {
    return padrao(`o resolvedor da config não rodou: ${erro.message}`);
  }
  if (r.status !== 0) {
    const motivo = String(r.stderr ?? "").trim().split("\n")[0];
    return padrao(`o resolvedor da config saiu com ${r.status}${motivo ? ` (${motivo})` : ""}`);
  }
  try {
    // A saída é um JSON indentado, em várias linhas: o stdout inteiro é o documento.
    const config = JSON.parse(String(r.stdout).trim());
    if (config === null || typeof config !== "object" || Array.isArray(config)) return padrao("o resolvedor da config respondeu fora da forma");
    return { config, origem: "painel", nota: null };
  } catch {
    return padrao("o resolvedor da config respondeu algo que não é JSON");
  }
}

function padrao(motivo) {
  return { config: {}, origem: "padrao-do-contrato", nota: `${motivo}; valem os padrões do contrato` };
}

function executarPadrao(comando, argumentos) {
  const r = spawnSync(comando, argumentos, { encoding: "utf8", timeout: 60000 });
  if (r.error) throw r.error;
  return r;
}

/**
 * Os papéis da etapa, com `seguranca?` resolvido: entra só com spec sensível, e perde o `?`.
 * `config` é o objeto lido por `lerConfig`; lista ausente ou vazia cai no padrão, nunca no vazio.
 */
export function papeisDaEtapa({ config, etapa = "codigo", sensivel }) {
  const doConfig = config?.painel?.por_etapa?.[etapa];
  const lista = Array.isArray(doConfig) && doConfig.length > 0 ? doConfig : PADRAO_POR_ETAPA[etapa];
  if (!lista) throw new Error(`etapa desconhecida: ${etapa}`);
  const papeis = [];
  for (const item of lista) {
    if (typeof item !== "string" || item === "") continue;
    if (item.endsWith("?")) {
      if (sensivel === true) papeis.push(item.slice(0, -1));
    } else papeis.push(item);
  }
  return { papeis, doPadrao: !(Array.isArray(doConfig) && doConfig.length > 0) };
}

/** `autores` da política; ausente → o chamador usa o dono do repo (`autoresPermitidos`). */
export const autoresDaConfig = (config) => (Array.isArray(config?.autores) && config.autores.length > 0 ? config.autores : null);

/** `qa` da política; `null` quando o repo não declara superfície (a condição de QA não se aplica). */
export function qaDaConfig(config) {
  const qa = config?.qa;
  if (qa === null || typeof qa !== "object" || typeof qa.superficie !== "string" || qa.superficie === "") return null;
  return { superficie: qa.superficie, evidencia: qa.evidencia === "repo" ? "repo" : "local", console_allowlist: qa.console_allowlist ?? null };
}

/** A spec é sensível? Pergunta ao `sensivel.mjs --consultar` (o mesmo que o `merge-dev.mjs` usa). */
export function consultarSensivel({ spec, executar = executarPadrao, cli = join(AQUI, "sensivel.mjs") }) {
  const r = executar(process.execPath, [cli, "--consultar", "--spec", spec]);
  if (r.status !== 0) throw new Error(`sensivel.mjs --consultar saiu com código ${r.status}: ${String(r.stderr).trim()}`);
  const saida = JSON.parse(String(r.stdout).trim().split("\n").at(-1) ?? "");
  if (typeof saida?.sensivel !== "boolean") throw new Error("sensivel.mjs --consultar: saída fora da forma");
  return saida.sensivel;
}
