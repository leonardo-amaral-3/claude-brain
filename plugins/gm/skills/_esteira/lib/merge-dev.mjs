#!/usr/bin/env node
// As condições do merge na dev do passo `entregar` da esteira (antes /gm-ship; card #81, F3 do épico #78), em script: o que é mecânico
// fica aqui, testável sem cota e sem a Validação em dev; a skill só decide o que fazer com a `acao`.
//
// Só lê: `gh pr view`, `gh pr checks`, `git fetch`, `git merge-base`, `git show origin/<base>:CLAUDE.md`,
// `git diff`, os pareceres locais do `<git-common-dir>` e `sensivel.mjs --consultar`.
// Nunca faz merge, push nem escreve em arquivo.
//
// Uso (no cwd da worktree da PR):
//   node merge-dev.mjs --repo <owner>/<repo> --pr <n> --spec <spec.md> --base <dev> --ci <sim|nao>
//        [--criterios <arquivo.json>] [--config <arquivo.json>] [--autores a,b] [--papeis a,b]
// PR com algum `gm:parecer`: a condição `g4` usa o portão da F2 (autor permitido, pareceres `ok` da etapa
// `codigo` no head, tratamento do R3) e entra a condição `qa` (R5/R6) quando a política declara `qa`.
// #177: a rodada e a evidência do QA de um head R valem para H quando H só juntou a base (merge limpo, sem
// tocar arquivo do card); uma rodada delta vale com a cadeia até uma inteira, e o tratamento de cada elo é
// conferido (`já refutado em` pelos comentários de autor permitido). O `Portão local: verde em` não herda.
// PR sem nenhum `gm:parecer` segue a regra antiga (`lerG4`) até a F4c (transição).
// Spec sensível só pelo fail-closed (#177): a condição `sensivel` é dispensada quando o `--consultar` diz
// `soFailClosed`, o `CLAUDE.md` do repo em `origin/<base>` declara `Segundo humano: não`, a PR está no
// portão novo sem `alta` do `seguranca` em nenhuma rodada da cadeia de código, e a rodada do painel da spec
// que revisou a versão atual (por `artefato.sha256_corpo`) tem o `seguranca` `ok` e sem `alta`. A dispensa
// vai em `notas`. Toda PR cujo diff muda a linha `Segundo humano` de um `CLAUDE.md` para (`segundo-humano`).
// Saída: uma linha JSON
//   {pode, head, condicoes:{base, mergeavel, atualizada, ci, g4, sensivel, segundo-humano}, falhas:[..], notas:[..], acao}
// com `acao` em "merge" | "atualizar" | "esperar-ci" | "parar". Código 0 sempre que conseguiu ler;
// código 2 para argumento ou leitura (mensagem em pt-BR no stderr); outro código é falha do script.
import { spawnSync } from "node:child_process";
import { readFileSync, realpathSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { escolherRodada, gitPadrao, lerPareceresDeComentarios, lerPareceresLocais } from "./pareceres.mjs";
import { autoresDaConfig, lerConfig, papeisDaEtapa, qaDaConfig } from "./portao-config.mjs";
import { avaliarQa, caminhoDoLogDeFalas, lerFalas } from "./qa-evidencia.mjs";
import { mesmoCard, mexeNaLinha, rodadaDaSpec, segundoHumano, sha256Corpo } from "./segundo-humano.mjs";
import { autoresPermitidos, cardDaIssue, cardDaPrConferido, comentarioPermitido, lerTratamento, refutacaoAnteriorValida, validarTratamento } from "./tratamento.mjs";

export const ACOES = ["merge", "atualizar", "esperar-ci", "parar"];
// Vizinho nesta mesma pasta (`skills/_esteira/lib/`), no repo e na instalação.
const SENSIVEL = join(dirname(fileURLToPath(import.meta.url)), "sensivel.mjs");

class ErroDeUso extends Error {}

export function lerArgumentos(argv) {
  const valores = {};
  const nomes = ["--repo", "--pr", "--spec", "--base", "--ci"];
  const opcionais = ["--criterios", "--config", "--autores", "--papeis"];
  for (let i = 0; i < argv.length; i++) {
    const nome = argv[i];
    if (!nomes.includes(nome) && !opcionais.includes(nome)) {
      throw new ErroDeUso(`argumento inesperado: ${nome}. Uso: ${nomes.map((n) => `${n} <valor>`).join(" ")} [${opcionais.join("|")} <valor>]`);
    }
    const valor = argv[++i];
    if (valor === undefined || valor.startsWith("--")) throw new ErroDeUso(`${nome} precisa de um valor`);
    if (nome in valores) throw new ErroDeUso(`${nome} repetido`);
    valores[nome] = valor;
  }
  const faltando = nomes.filter((n) => !(n in valores));
  if (faltando.length > 0) throw new ErroDeUso(`faltam: ${faltando.join(", ")}`);
  if (!/^[^/\s]+\/[^/\s]+$/.test(valores["--repo"])) throw new ErroDeUso("--repo deve ser <owner>/<repo>");
  if (!/^[1-9][0-9]*$/.test(valores["--pr"])) throw new ErroDeUso("--pr deve ser um número de PR");
  if (valores["--ci"] !== "sim" && valores["--ci"] !== "nao") throw new ErroDeUso("--ci deve ser sim ou nao");
  const lista = (v) => (v ? v.split(",").map((x) => x.trim()).filter(Boolean) : null);
  return {
    repo: valores["--repo"], pr: valores["--pr"], spec: valores["--spec"], base: valores["--base"], ci: valores["--ci"],
    criterios: valores["--criterios"] ?? null, config: valores["--config"] ?? null, autores: lista(valores["--autores"]), papeis: lista(valores["--papeis"]),
  };
}

function executar(comando, argumentos) {
  const r = spawnSync(comando, argumentos, { encoding: "utf8", timeout: 120000 });
  if (r.error) throw new ErroDeUso(`não consegui rodar ${comando}: ${r.error.message}`);
  return r;
}

const gh = (argumentos) => executar("gh", argumentos);
const git = (argumentos) => executar("git", argumentos);

function jsonDe(texto, rotulo) {
  try {
    return JSON.parse(texto);
  } catch {
    throw new ErroDeUso(`${rotulo}: resposta que não é JSON`);
  }
}

// `## Execution` da spec: só o corpo dessa seção conta, e a linha precisa ter texto depois dos dois pontos.
export function temMotivoDaBase(textoDaSpec) {
  const linhas = textoDaSpec.split("\n");
  const inicio = linhas.findIndex((l) => /^##\s+Execution\s*$/.test(l));
  if (inicio === -1) return false;
  for (const linha of linhas.slice(inicio + 1)) {
    if (/^##\s/.test(linha)) break;
    if (/^\s*(?:[-*]\s*)?\**Motivo da base:\**\s*\S/.test(linha)) return true;
  }
  return false;
}

// O último comentário `<!-- gm:g4 -->` da PR (create-or-update deixa um só, mas o último vence), lido nos
// campos que a condição confere. Todo `achado` precisa de tratamento: `corrigido em <sha>` ou
// `refutado: <porquê>` (o `corrigido` pode seguir com uma nota depois de `:`) — qualquer outra coisa
// conta como sem tratamento.
// Só vale comentário de quem tem associação de escrita com o repo (OWNER, MEMBER, COLLABORATOR): o
// repo pode ser público, e um gm:g4 de terceiro não pode liberar merge (painel de segurança, F0 do #113).
export const AUTORES_G4 = new Set(["OWNER", "MEMBER", "COLLABORATOR"]);
export function lerG4(comentarios) {
  const corpos = comentarios
    .filter((c) => AUTORES_G4.has(c?.authorAssociation))
    .map((c) => c?.body)
    .filter((b) => typeof b === "string" && b.includes("<!-- gm:g4 -->"));
  if (corpos.length === 0) return null;
  const corpo = corpos.at(-1);
  const campo = (rotulo) => corpo.match(new RegExp(`^\\W*${rotulo}:\\s*\`?([0-9a-f]{7,40})\`?`, "im"))?.[1] ?? null;
  const portao = corpo.match(/^\W*Portão local:\s*verde em\s*`?([0-9a-f]{7,40})`?/im)?.[1] ?? null;
  const semTratamento = [];
  let naTabela = false;
  for (const linha of corpo.split("\n")) {
    const t = linha.trim();
    if (!t.startsWith("|")) {
      naTabela = false;
      continue;
    }
    const celulas = t.replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
    if (celulas.every((c) => /^:?-{2,}:?$/.test(c))) continue; // separador
    if (!naTabela) {
      naTabela = true;
      if (/^achado$/i.test(celulas[0])) continue; // cabeçalho
    }
    const tratamento = celulas.slice(2).join("|").trim();
    if (!/^(corrigido em\s+`?[0-9a-f]{7,40}`?(?![0-9a-z])(?:\s*[:;,.(—-].*)?|refutado:\s*\S.*)$/i.test(tratamento)) semTratamento.push(celulas[0]);
  }
  return { headFinal: campo("Head final"), portaoVerdeEm: portao, semTratamento };
}

// Prefixo de sha: o comentário pode abreviar.
const mesmoSha = (curto, longo) => typeof curto === "string" && typeof longo === "string" && curto.length >= 7 && longo.startsWith(curto);

// `g4Novo` (PR com `gm:parecer`): `{falhas[], portaoVerdeEm, qa: {aplica, ok, motivos[]}}`; com ele, `g4` e (se
// a política declara `qa`) `qa` vêm do portão da F2, e `g4` (o comentário antigo) fica de lado.
// `dispensa` (de `avaliarDispensa`): `{ok, nota, motivo}` ou null; `mexeNaLinha`: a PR muda `Segundo humano`.
export function avaliar({ pr, checks, atualizada, g4, g4Novo = null, sensivel, dispensa = null, mexeNaLinha = false, motivoDaBase, base, ci }) {
  const notas = [];
  const falhas = [];
  const condicoes = {};
  const fixa = (nome, ok, falha) => {
    condicoes[nome] = ok;
    if (!ok) falhas.push(`${nome}: ${falha}`);
  };

  fixa("base", pr.state === "OPEN" && (pr.baseRefName === base || motivoDaBase),
    pr.state !== "OPEN" ? `PR não está aberta (${pr.state})` : `base da PR é ${pr.baseRefName}, esperada ${base}, e a spec não traz Motivo da base`);
  fixa("mergeavel", pr.mergeable === "MERGEABLE", `mergeable é ${pr.mergeable}`);
  fixa("atualizada", atualizada, `origin/${base} tem commit que o head não tem`);

  let pendente = false;
  let ciRuim = false;
  if (ci === "sim") {
    const buckets = checks.map((c) => c?.bucket);
    pendente = buckets.length === 0 || buckets.includes("pending");
    const ruins = buckets.filter((b) => b !== "pass" && b !== "skipping" && b !== "pending");
    ciRuim = ruins.length > 0;
    fixa("ci", !pendente && !ciRuim,
      ruins.length > 0 ? `checks em ${[...new Set(ruins)].join(", ")}` : buckets.length === 0 ? "nenhum check ainda" : "checks pendentes");
  } else {
    const verde = g4Novo ? g4Novo.portaoVerdeEm : g4?.portaoVerdeEm;
    fixa("ci", mesmoSha(verde, pr.headRefOid), "o Portão local do gm:g4 não está verde no head atual");
  }

  if (g4Novo) fixa("g4", g4Novo.falhas.length === 0, g4Novo.falhas.join("; "));
  else if (g4 === null) fixa("g4", false, "a PR não tem comentário gm:g4");
  else if (g4.semTratamento.length > 0) fixa("g4", false, `achado sem tratamento: ${g4.semTratamento.join("; ")}`);
  else fixa("g4", mesmoSha(g4.headFinal, pr.headRefOid), `Head final do gm:g4 (${g4.headFinal ?? "ausente"}) não é o head atual`);

  const dispensou = sensivel.sensivel === true && dispensa?.ok === true;
  fixa("sensivel", sensivel.sensivel === false || dispensou,
    `spec sensível: ${sensivel.motivo}${dispensa && !dispensa.ok && dispensa.motivo ? `; dispensa negada: ${dispensa.motivo}` : ""}`);
  if (dispensou) notas.push(dispensa.nota);
  fixa("segundo-humano", !mexeNaLinha, "a PR muda a linha Segundo humano de um CLAUDE.md: passa por humano");
  if (g4Novo?.qa?.aplica) fixa("qa", g4Novo.qa.ok, g4Novo.qa.motivos.join("; "));

  const pode = falhas.length === 0;
  // `parar` ganha de tudo que a sessão não conserta sozinha; depois atualizar (muda o head e o CI recomeça,
  // esperar antes seria esperar o head errado); só então esperar o CI.
  const duras = ["base", "mergeavel", "g4", "sensivel", "segundo-humano", "qa"].some((n) => condicoes[n] === false) || (ci === "nao" && !condicoes.ci) || ciRuim;
  let acao = "merge";
  if (!pode) acao = duras ? "parar" : !condicoes.atualizada ? "atualizar" : "esperar-ci";
  return { pode, condicoes, falhas, notas, acao };
}

/**
 * A dispensa da condição `sensivel` (#177, critério 1). Só se aplica com `soFailClosed === true` (ausente ou de
 * outro tipo é `false`: recusa como antes, fail-closed). Devolve null quando não se aplica; senão
 * `{ok, nota, motivo}`, com o primeiro motivo de recusa na ordem: base da PR, segundo humano, portão novo, `alta` do
 * `seguranca` no código, rodada de código, elo da cadeia sem parecer `ok` do `seguranca`, rodada da spec. A nota leva rótulos, nunca caminho (o repo pode ser público).
 */
export function avaliarDispensa({ sensivel, humano, g4Novo, spec, base, baseDaPr = base, motivoDaBase = false }) {
  if (sensivel?.sensivel !== true || sensivel.soFailClosed !== true) return null;
  const nega = (motivo) => ({ ok: false, nota: null, motivo });
  // A dispensa vale só para a PR cuja base é a `--base` (decisão 16): o `Segundo humano` é lido de
  // origin/<base>, e uma PR empilhada por `Motivo da base` deixaria quem chama escolher essa ref.
  if (motivoDaBase || baseDaPr !== base) return nega("PR fora da base (empilhada por Motivo da base ou base diferente da --base)");
  if (humano?.valor !== "nao") return nega("sem segundo humano não declarado");
  if (!g4Novo) return nega("regra antiga (sem gm:parecer) nunca dispensa");
  if (g4Novo.altaDeSegurancaNoCodigo) return nega(`alta do seguranca no código (${g4Novo.altaDeSegurancaNoCodigo})`);
  if (!g4Novo.rodada) return nega("sem rodada do painel de código no head");
  // O `seguranca` `ok` em cada elo é a prova mecânica de que o revisor de IA independente rodou (decisão 3):
  // vale pelos pareceres publicados, não pelos papéis que `--papeis` ou `--config` pediram.
  if (g4Novo.eloSemSeguranca) return nega(`sem parecer ok do seguranca na rodada de código ${g4Novo.eloSemSeguranca}`);
  if (!spec?.ok) return nega(spec?.motivo ?? "sem rodada do painel da spec na versão atual");
  const rastro = spec.pareceres.map((p) => `${p.papel} ${p.sha12 ?? "?"}`).join(", ");
  return {
    ok: true,
    motivo: null,
    nota: `sensivel: só por fail-closed (${sensivel.linha}); sem segundo humano (CLAUDE.md do repo em origin/${base}); ` +
      `aceito com o painel de IA independente (rodada ${g4Novo.rodada}); Jev: ${sensivel.jev ?? "desconhecido"}; ` +
      `painel da spec: rodada ${spec.rodada} (${rastro})`,
  };
}

// O id de rodada de um id de achado (`<rodada>/<papel>-<i>`).
export const rodadaDoAchado = (id) => String(id ?? "").split("/")[0];

const JA_REFUTADO = /^refutado:\s*j[áa]\s+refutado\s+em\s+`?([^\s`]+?)`?(?=[\s,;]|$)/i;

/** As rodadas citadas por `refutado: já refutado em <id>` num `Map<id, texto>` de tratamento. */
export function rodadasCitadas(linhas) {
  const citadas = new Set();
  for (const texto of linhas?.values?.() ?? []) {
    const m = String(texto).match(JA_REFUTADO);
    if (m) citadas.add(rodadaDoAchado(m[1]));
  }
  return citadas;
}

/** O achado `id` nos pareceres `ok` da rodada dele, com o papel: `{id, papel, severidade, titulo, arquivo, linha, …}` ou null. */
export function achadoDosPareceres(pareceres, id) {
  const rodada = rodadaDoAchado(id);
  for (const p of pareceres) {
    if (p?.rodada !== rodada || p.estado !== "ok" || !Array.isArray(p.achados)) continue;
    const a = p.achados.find((x) => x?.id === id);
    if (a) return { ...a, papel: p.papel };
  }
  return null;
}

/**
 * `ctx.refutadoAntes` pelos comentários da PR (#177): o achado `id` vale como refutado antes quando o último
 * `gm:g4 rodada=<rodada dele>` de autor permitido traz `<id>: refutado: …` válida (reavaliada com o `ctx`) e o
 * `gm:parecer` (de autor permitido: `pareceres` já vem filtrado) traz o achado. Comentário de terceiro nunca entra.
 */
export function refutadoAntesDeComentarios({ comentarios, autores, pareceres }) {
  return (id, ctx = {}) => {
    const linha = lerTratamento({ comentarios, rodada: rodadaDoAchado(id), autores }).linhas.get(id);
    if (typeof linha !== "string" || !/^refutado:/i.test(linha)) return null;
    // A refutação anterior é reavaliada (rodada citada fora da cadeia não passou por `validarElos`).
    return refutacaoAnteriorValida(achadoDosPareceres(pareceres, id), linha, ctx);
  };
}

/**
 * O R3 de cada elo da cadeia (#177): `linhasDe(rodada)` → `{ linhas: Map, encontrado: boolean }`. Devolve
 * `{ pendentes: [{rodada, id, motivo}], semTratamento: [rodada], citadas: Set }`; `semTratamento` lista os elos
 * com achado e sem tratamento; `citadas`, as rodadas que algum `já refutado em` aponta.
 */
export function validarElos({ elos, ctx, linhasDe }) {
  const pendentes = [];
  const semTratamento = [];
  const citadas = new Set();
  for (const e of elos) {
    const { linhas, encontrado } = linhasDe(e.rodada);
    if (!encontrado && e.achados.length > 0) semTratamento.push(e.rodada);
    for (const r of rodadasCitadas(linhas)) citadas.add(r);
    const v = validarTratamento({ achados: e.achados, linhas, ctx });
    pendentes.push(...v.pendentes.map((p) => ({ rodada: e.rodada, ...p })));
  }
  return { pendentes, semTratamento, citadas };
}

const ETAPAS_DE_CODIGO = new Set(["codigo", "codigo-delta"]);

/**
 * O id do primeiro `alta` do `seguranca` em qualquer rodada de código do card (#177): os `elos` da cadeia, os
 * `pareceres` publicados na PR e os `locais` cujo `card` é `card` (`{ numero, repo: "<owner>/<repo>" }`; null = nenhum
 * local conta). O `card` do parecer local casa nas duas formas que o painel grava, `<owner>/<repo>#<n>` e `<repo>#<n>`.
 * Devolve null quando não há.
 */
export function altaDeSegurancaDoCard({ elos = [], pareceres = [], locais = [], card = null }) {
  const doCodigo = (p) => p?.estado === "ok" && p.papel === "seguranca" && ETAPAS_DE_CODIGO.has(p.etapa) && Array.isArray(p.achados);
  const achados = [
    ...elos.flatMap((e) => e.achados ?? []).filter((x) => x.papel === "seguranca"),
    ...pareceres.filter(doCodigo).flatMap((p) => p.achados),
    ...(card === null ? [] : locais.filter((p) => doCodigo(p) && mesmoCard(p.card, card)).flatMap((p) => p.achados)),
  ];
  return achados.find((x) => x?.severidade === "alta")?.id ?? null;
}

// Os pareceres locais do `<git-common-dir>` (sem a pasta, nenhum: os da PR e a cadeia continuam contando).
function pareceresLocaisDoCodigo(git) {
  let dir;
  try {
    dir = git.dirDePareceres();
  } catch {
    return [];
  }
  return lerPareceresLocais({ dir }).filter((l) => l.parecer).map((l) => l.parecer);
}

// O portão da F2 aplicado à PR (R3, R5, R6, R11), só com o que o `gh pr view` já trouxe, o git e, para o
// QA, os `--criterios` e o log de falas da máquina. Devolve a forma que `avaliar` espera em `g4Novo`.
function avaliarPortaoNovo({ a, config, pr, comentarios, autores, sensivel, base, cwd }) {
  const doPr = lerPareceresDeComentarios({ comentarios, autores });
  const pareceres = doPr.lidos.filter((l) => l.parecer).map((l) => l.parecer);
  const falhas = doPr.lidos.filter((l) => !l.parecer).map((l) => `parecer ilegível (${l.origem}): ${l.erros.join("; ")}`);
  const papeis = a.papeis ?? papeisDaEtapa({ config, etapa: "codigo", sensivel: sensivel.sensivel === true }).papeis;
  const git = gitPadrao(cwd);
  const refBase = `origin/${base}`;
  // Com `base` e `git`, a rodada de um head R vale para H quando H só juntou a base (herança, #177), e uma rodada
  // delta vale com a cadeia até uma inteira.
  const rodada = escolherRodada({ pareceres, papeis, head: pr.headRefOid, ehAncestral: git.ehAncestral, diffVazio: git.diffVazio, base: refBase, git });
  falhas.push(...rodada.motivos.map((m) => `pareceres: ${m}`));
  // `seguranca` sem `alta` em nenhuma rodada de código do card (decisão 15 da spec do #177): a cadeia, todo
  // `gm:parecer` de código da PR e os pareceres locais do card. Uma rodada inteira nova encerra a cadeia, mas não
  // apaga o `alta` de uma anterior. Um `alta` tratado conta igual: a dispensa pede que ele não exista.
  const elos = rodada.rodada ? (rodada.cadeia?.length ? rodada.cadeia : [rodada]) : [];
  const cardDaPr = cardDaPrConferido(pr.body, pr.headRefName);
  const altaDeSegurancaNoCodigo = altaDeSegurancaDoCard({
    elos, pareceres, card: cardDaPr === null ? null : { numero: cardDaPr, repo: a.repo }, locais: pareceresLocaisDoCodigo(git),
  });
  const eloSemSeguranca = elos.map((e) => e.rodada)
    .find((r) => !pareceres.some((p) => p.rodada === r && p.papel === "seguranca" && p.estado === "ok")) ?? null;
  let portaoVerdeEm = null;
  if (rodada.rodada) {
    const ctx = {
      ehAncestralDoHead: (sha) => git.ehAncestral(sha, pr.headRefOid),
      estaNaBase: (sha) => git.ehAncestral(sha, refBase),
      parecer: (id) => pareceres.find((p) => p.id_parecer === id) ?? null,
      cardDaPr: cardDaPrConferido(pr.body, pr.headRefName),
      card: (n) => {
        const r = gh(["issue", "view", String(n), "--repo", a.repo, "--json", "state,author,body,comments"]);
        if (r.status !== 0) return null;
        return cardDaIssue(jsonDe(r.stdout, "gh issue view"), { pr: a.pr, autores });
      },
      // Só comentário de autor permitido: o de terceiro não vira refutação anterior.
      refutadoAntes: refutadoAntesDeComentarios({ comentarios, autores, pareceres }),
    };
    // O tratamento de cada elo da cadeia, cada um pelo seu `gm:g4 rodada=`.
    const v = validarElos({ elos, ctx, linhasDe: (r) => {
      const t = lerTratamento({ comentarios, rodada: r, autores });
      return { linhas: t.linhas, encontrado: t.comentarioEncontrado };
    } });
    falhas.push(...v.pendentes.map((p) => `achado sem tratamento válido: ${p.id}: ${p.motivo}`));
    for (const r of v.semTratamento) falhas.push(r === rodada.rodada ? "não há gm:g4 rodada=<rodada> de autor permitido" : `não há gm:g4 rodada=${r} (elo da cadeia) de autor permitido`);
    // O `Portão local: verde em` é o da rodada escolhida e não herda: precisa ser o head da PR (`avaliar`).
    const corpo = comentarios.filter((c) => comentarioPermitido(c, autores) && typeof c.body === "string" && c.body.includes(`gm:g4 rodada=${rodada.rodada}`)).at(-1)?.body;
    portaoVerdeEm = corpo?.match(/^\W*Portão local:\s*verde em\s*`?([0-9a-f]{7,40})`?/im)?.[1] ?? null;
  }
  const qaCfg = qaDaConfig(config);
  const criterios = a.criterios ? jsonDe(lerDoDisco(a.criterios, "--criterios"), "--criterios") : null;
  // A evidência de um head anterior vale quando o head da PR o herda (só merge limpo da base desde então).
  const qa = avaliarQa({ criterios, head: pr.headRefOid, qa: qaCfg, falas: lerFalas({ caminho: caminhoDoLogDeFalas() }), base: cwd, git, refBase });
  return { falhas, portaoVerdeEm, qa, rodada: rodada.rodada, altaDeSegurancaNoCodigo, eloSemSeguranca };
}

// A rodada do painel da spec, dos pareceres locais do `<git-common-dir>` do cwd (o passo `especificar` roda o
// painel numa worktree do mesmo repo). Com o sha256 dos 12 primeiros de cada parecer lido, para o rastro.
function lerRodadaDaSpec({ cwd, card, repo, textoDaSpec }) {
  let dir;
  try {
    dir = gitPadrao(cwd).dirDePareceres();
  } catch {
    return { ok: false, rodada: null, motivo: "sem rodada do painel da spec na versão atual", pareceres: [] };
  }
  const brutos = new Map();
  const lidos = lerPareceresLocais({
    dir,
    ler: (f) => {
      const t = readFileSync(f, "utf8");
      brutos.set(f.slice(dir.length + 1), createHash("sha256").update(t).digest("hex").slice(0, 12));
      return t;
    },
  });
  const pareceres = lidos.filter((l) => l.parecer).map((l) => ({ ...l.parecer, sha12: brutos.get(l.origem) ?? null }));
  return rodadaDaSpec({ pareceres, card, repo, shaCorpo: sha256Corpo(textoDaSpec) });
}

function lerDoDisco(caminho, rotulo) {
  try {
    return readFileSync(resolve(caminho), "utf8");
  } catch (erro) {
    throw new ErroDeUso(`não consegui ler ${rotulo} (${caminho}): ${erro.message}`);
  }
}

function consultarSensivel(spec) {
  const r = executar(process.execPath, [SENSIVEL, "--consultar", "--spec", spec]);
  if (r.status !== 0) throw new ErroDeUso(`sensivel.mjs --consultar saiu com código ${r.status}: ${r.stderr.trim()}`);
  const saida = jsonDe(r.stdout.trim().split("\n").at(-1) ?? "", "sensivel.mjs --consultar");
  if (typeof saida?.sensivel !== "boolean") throw new ErroDeUso("sensivel.mjs --consultar: saída fora da forma");
  // `soFailClosed` que não é `true` vale `false`: um `--consultar` antigo ou fora da forma nunca dispensa.
  return { ...saida, soFailClosed: saida.soFailClosed === true };
}

function ler(argv) {
  const a = lerArgumentos(argv);
  const { repo, pr: numero, spec, base, ci } = a;
  const caminhoSpec = resolve(spec);
  if (basename(caminhoSpec) !== "spec.md") throw new ErroDeUso("--spec deve apontar para um arquivo chamado spec.md");
  let textoDaSpec;
  try {
    textoDaSpec = readFileSync(caminhoSpec, "utf8");
  } catch (erro) {
    throw new ErroDeUso(`não consegui ler ${caminhoSpec}: ${erro.message}`);
  }

  const visao = gh(["pr", "view", numero, "--repo", repo, "--json", "state,baseRefName,mergeable,headRefOid,headRefName,body,comments"]);
  if (visao.status !== 0) throw new ErroDeUso(`gh pr view falhou: ${visao.stderr.trim()}`);
  const pr = jsonDe(visao.stdout, "gh pr view");
  if (typeof pr?.headRefOid !== "string" || pr.headRefOid === "") throw new ErroDeUso("gh pr view: sem headRefOid");

  // `gh pr checks` sai com 8 (pendente) ou 1 (falha) e mesmo assim imprime o JSON: o código não é erro.
  let checks = [];
  if (ci === "sim") {
    const r = gh(["pr", "checks", numero, "--repo", repo, "--json", "bucket"]);
    if (r.stdout.trim() === "") throw new ErroDeUso(`gh pr checks falhou: ${r.stderr.trim() || `código ${r.status}`}`);
    checks = jsonDe(r.stdout, "gh pr checks");
    if (!Array.isArray(checks)) throw new ErroDeUso("gh pr checks: resposta fora da forma");
  }

  const busca = git(["fetch", "origin"]);
  if (busca.status !== 0) throw new ErroDeUso(`git fetch origin falhou: ${busca.stderr.trim()}`);
  const ancestral = git(["merge-base", "--is-ancestor", `origin/${base}`, pr.headRefOid]);
  if (ancestral.status !== 0 && ancestral.status !== 1) {
    throw new ErroDeUso(`git merge-base falhou: ${ancestral.stderr.trim() || `código ${ancestral.status}`}`);
  }

  const comentarios = Array.isArray(pr.comments) ? pr.comments : [];
  const sensivel = consultarSensivel(caminhoSpec);
  // Qualquer marcador `gm:parecer`, de qualquer autor, põe a PR no portão novo: um parecer ilegível ou de
  // terceiro não rebaixa a PR para a regra antiga. Sem nenhum, a transição vale até a F4c.
  const portaoNovo = comentarios.some((c) => typeof c?.body === "string" && c.body.includes("<!-- gm:parecer"));
  let g4Novo = null;
  if (portaoNovo) {
    const config = a.config ? jsonDe(lerDoDisco(a.config, "--config"), "--config") : lerConfig({ cwd: process.cwd(), repo }).config;
    const autores = autoresPermitidos(a.autores ?? autoresDaConfig(config), repo.split("/")[0]);
    g4Novo = avaliarPortaoNovo({ a, config, pr, comentarios, autores, sensivel, base, cwd: process.cwd() });
  }
  const gitBruto = (argumentos) => git(argumentos);
  const dispensa = avaliarDispensa({
    sensivel,
    humano: segundoHumano({ base, git: gitBruto }),
    g4Novo,
    spec: g4Novo && sensivel.soFailClosed
      ? lerRodadaDaSpec({ cwd: process.cwd(), card: cardDaPrConferido(pr.body, pr.headRefName), repo, textoDaSpec })
      : null,
    base,
    baseDaPr: pr.baseRefName,
    motivoDaBase: temMotivoDaBase(textoDaSpec),
  });

  const veredito = avaliar({
    pr,
    checks,
    atualizada: ancestral.status === 0,
    g4: portaoNovo ? null : lerG4(comentarios),
    g4Novo,
    sensivel,
    dispensa,
    mexeNaLinha: mexeNaLinha({ base, head: pr.headRefOid, git: gitBruto }),
    motivoDaBase: temMotivoDaBase(textoDaSpec),
    base,
    ci,
  });
  return { pode: veredito.pode, head: pr.headRefOid, condicoes: veredito.condicoes, falhas: veredito.falhas, notas: veredito.notas, acao: veredito.acao };
}

// Exportada para quem roda a mesma CLI de dentro de outro script.
export function main() {
  let saida;
  try {
    saida = ler(process.argv.slice(2));
  } catch (erro) {
    if (!(erro instanceof ErroDeUso)) throw erro;
    process.stderr.write(`merge-dev.mjs: ${erro.message}\n`, () => process.exit(2));
    return;
  }
  process.stdout.write(JSON.stringify(saida) + "\n", () => process.exit(0));
}

function ehPontoDeEntrada() {
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (ehPontoDeEntrada()) main();
