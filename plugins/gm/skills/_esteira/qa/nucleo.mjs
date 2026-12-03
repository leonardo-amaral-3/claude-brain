// Núcleo do QA como usuário (R5 da spec do #113): o que todo adaptador de superfície compartilha.
//
// Interface do adaptador (a task dos adaptadores web-url e electron a implementa sem mudá-la):
//
//   adaptador = {
//     nome: "cli" | "web-url" | "electron",
//     preparar?(ctx)  -> Promise<{ ok: true } | { ok: false, motivo: string }>   // falta de Playwright,
//                        // de display ou de host permitido: vira PARADA caso=c, nunca pulo
//     executar(criterio, ctx) -> Promise<Tentativa>   // UMA execução; sem retry dentro dela
//     encerrar?()     -> Promise<void>
//   }
//   Tentativa = {
//     passou: boolean,
//     asercao: string,                    // o nome da asserção que decidiu
//     passos: string[],                   // o que foi executado, em ordem
//     detalhe: string,                    // por que passou ou falhou, em uma frase
//     console: { tipo: string, texto: string }[],   // bruto; o núcleo filtra pela allowlist
//     print: { nome: string, conteudo: Buffer | string } | null,   // estado final (png, ou saída do comando)
//   }
//   ctx = { repoDir, head, executor, hostsEnsaio: string[] }
//
// `criterio` = { k, texto, passos?: ..., ...o que o adaptador entende } — o núcleo não o interpreta.
//
// Regras que moram aqui, e não em cada adaptador:
//   - a asserção roda UMA vez por execução e nunca é repetida até passar (sem retry);
//   - passou na primeira → `verificado`, sem segunda execução;
//   - falhou na primeira → segunda execução SÓ para classificar: falhou de novo → `reprovado`;
//     passou na segunda → as duas divergem → `inconclusivo`. Nunca `verificado` por segunda chance;
//   - adaptador que lança, ou que não devolve print → `inconclusivo` (medição que não aconteceu);
//   - evidência: no máximo 5 MB por critério, sha256 de cada arquivo, head e executor.

import { spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { linkSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const TETO_BYTES = 5 * 1024 * 1024;
export const ALLOWLIST_PADRAO = join(dirname(fileURLToPath(import.meta.url)), "console-allowlist.json");

export const sha256 = (dados) => createHash("sha256").update(dados).digest("hex");

// ---------------------------------------------------------------------------- host de ensaio

/**
 * Dado de teste vem de host local ou de ensaio, nunca de produção. Local = loopback; ensaio = o que
 * a política do repo lista em `hosts_ensaio`. Qualquer outro host é recusado com o motivo.
 */
export function hostPermitido(url, hostsEnsaio = []) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return { ok: false, motivo: `url inválida: ${url}` };
  }
  const h = u.hostname.replace(/^\[|\]$/g, "");
  const local = h === "localhost" || h === "::1" || /^127(\.\d{1,3}){3}$/.test(h) || h.endsWith(".localhost");
  if (local || hostsEnsaio.includes(h)) return { ok: true };
  return { ok: false, motivo: `host ${h} não é local nem de ensaio (hosts_ensaio): o QA nunca toca produção` };
}

// ---------------------------------------------------------------------------- console

export function carregarAllowlist(arquivo = ALLOWLIST_PADRAO) {
  const obj = JSON.parse(readFileSync(arquivo, "utf8"));
  if (!Array.isArray(obj.padroes)) throw new Error(`allowlist sem "padroes": ${arquivo}`);
  return obj.padroes.map((p) => ({ tipo: p.tipo ?? null, re: new RegExp(p.regex, "i") }));
}

/** Separa o que a allowlist cobre do que sobra. O que sobra é o log da evidência. */
export function filtrarConsole(entradas, allowlist) {
  const sobra = [];
  const ignoradas = [];
  for (const e of entradas) {
    const coberta = allowlist.some((p) => (p.tipo === null || p.tipo === e.tipo) && p.re.test(e.texto));
    (coberta ? ignoradas : sobra).push(e);
  }
  return { sobra, ignoradas };
}

// ---------------------------------------------------------------------------- validação local

/**
 * O comando de preparo que o workspace declara: dentro de `## Convenções da esteira`, a linha
 * `- **Validação local**: \`<comando>\`` → o primeiro trecho entre crases. Sem a seção, ou sem o
 * item nela, → `null`. Um item igual fora da seção não conta.
 */
export function itemValidacaoLocal(texto) {
  if (typeof texto !== "string") return null;
  const linhas = texto.split(/\r?\n/);
  const ini = linhas.findIndex((l) => /^##\s+Convenções da esteira\s*$/.test(l));
  if (ini < 0) return null;
  for (let i = ini + 1; i < linhas.length; i++) {
    if (/^#{1,2}\s/.test(linhas[i])) break; // a próxima seção de mesmo nível (ou acima) fecha esta
    const m = /^\s*[-*]\s+\*\*Validação local\*\*\s*:\s*`([^`]+)`/.exec(linhas[i]);
    if (m) return m[1].trim() || null;
  }
  return null;
}

/** O que da pasta do Claude entra na impressão da instalação viva (`plugins/` fica de fora: o Claude Code a reescreve). */
export const ENTRADAS_DA_INSTALACAO = ["skills", "hooks", "settings.json", "settings.local.json", "brain-workspaces.json"];

/**
 * Impressão da instalação viva, para conferir antes e depois do QA que nada a mudou. O mundo vem
 * injetado: `claudeDir` é a pasta real do Claude (quem chama resolve `CLAUDE_CONFIG_DIR` ou
 * `~/.claude`) e `claudeJson` o `~/.claude.json` real.
 *
 * Devolve `{ arquivos: [{ caminho, sha256, mtime }], mcpServers: { caminho, sha256, mtime } }`:
 * `arquivos` traz cada arquivo regular das `ENTRADAS_DA_INSTALACAO` (links seguidos), com o caminho
 * relativo a `claudeDir` em `/`, em ordem; `mcpServers` é o sha256 de `JSON.stringify` dessa chave do
 * `.claude.json` (o resto do arquivo fica de fora). Ausente ou ilegível conta como vazio. `mtime` é
 * ISO ou `null`. Compare duas com `diferencasDaImpressao`.
 */
export function impressaoDaInstalacao({ claudeDir, claudeJson, entradas = ENTRADAS_DA_INSTALACAO }) {
  const arquivos = [];
  const mtimeDe = (st) => (st ? new Date(st.mtimeMs).toISOString() : null);
  const statOuNulo = (f) => {
    try {
      return statSync(f);
    } catch {
      return null;
    }
  };
  const vistos = new Set(); // pastas já percorridas (por realpath): um link circular não gira para sempre
  const percorrer = (abs, rel) => {
    const st = statOuNulo(abs);
    if (!st) return;
    if (st.isFile()) {
      let dados;
      try {
        dados = readFileSync(abs);
      } catch {
        dados = Buffer.alloc(0); // ilegível conta como vazio
      }
      arquivos.push({ caminho: rel, sha256: sha256(dados), mtime: mtimeDe(st) });
      return;
    }
    if (!st.isDirectory()) return;
    let real;
    try {
      real = realpathSync(abs);
    } catch {
      return;
    }
    if (vistos.has(real)) return;
    vistos.add(real);
    let nomes;
    try {
      nomes = readdirSync(abs);
    } catch {
      return;
    }
    for (const n of nomes) percorrer(join(abs, n), `${rel}/${n}`);
  };
  if (claudeDir) for (const e of entradas) percorrer(join(claudeDir, e), e);
  arquivos.sort((a, b) => (a.caminho < b.caminho ? -1 : a.caminho > b.caminho ? 1 : 0));

  let servidores;
  const stJson = claudeJson ? statOuNulo(claudeJson) : null;
  try {
    servidores = JSON.parse(readFileSync(claudeJson, "utf8"))?.mcpServers;
  } catch {
    servidores = undefined;
  }
  const mcpServers = {
    caminho: claudeJson ? `${claudeJson}#mcpServers` : "#mcpServers",
    sha256: sha256(servidores === undefined ? "" : JSON.stringify(servidores) ?? ""),
    mtime: mtimeDe(stJson),
  };
  return { arquivos, mcpServers };
}

/**
 * O que mudou entre duas impressões: arquivo novo, sumido ou com outro sha256, e a chave
 * `mcpServers`. Devolve `{ mudou, total, caminhos: [{ caminho, mtime }] }`, com no máximo `limite`
 * caminhos (o `mtime` é o mais novo que se tem do arquivo; sumido, o de antes).
 */
export function diferencasDaImpressao(antes, depois, limite = 5) {
  const mapa = (imp) => new Map((imp?.arquivos ?? []).map((a) => [a.caminho, a]));
  const a = mapa(antes);
  const d = mapa(depois);
  const mudados = [];
  for (const c of [...new Set([...a.keys(), ...d.keys()])].sort()) {
    const x = a.get(c);
    const y = d.get(c);
    if (!x || !y || x.sha256 !== y.sha256) mudados.push({ caminho: c, mtime: (y ?? x).mtime });
  }
  if (antes?.mcpServers?.sha256 !== depois?.mcpServers?.sha256) {
    const m = depois?.mcpServers ?? antes?.mcpServers;
    mudados.push({ caminho: m?.caminho ?? "#mcpServers", mtime: m?.mtime ?? null });
  }
  return { mudou: mudados.length > 0, total: mudados.length, caminhos: mudados.slice(0, limite) };
}

// ---------------------------------------------------------------------------- execução

const ESTADO_DA_FALHA = { reprovado: "reprovado", inconclusivo: "inconclusivo" };

async function tentar(adaptador, criterio, ctx) {
  try {
    const t = await adaptador.executar(criterio, ctx);
    if (!t || typeof t.passou !== "boolean") return { erro: "adaptador devolveu uma tentativa sem `passou`" };
    return { t };
  } catch (err) {
    return { erro: `adaptador lançou: ${err?.message ?? err}` };
  }
}

/**
 * Roda um critério pelo adaptador, uma vez, e uma segunda só se a primeira falhou.
 * Devolve `{ estado, motivo, tentativas, final }`; `final` é a tentativa que vira evidência.
 */
export async function executarCriterio(adaptador, criterio, ctx) {
  const tentativas = [];
  const a = await tentar(adaptador, criterio, ctx);
  if (a.erro) return { estado: ESTADO_DA_FALHA.inconclusivo, motivo: a.erro, tentativas, final: null };
  tentativas.push(a.t);
  if (a.t.passou) {
    if (!a.t.print) return { estado: "inconclusivo", motivo: "passou sem print do estado final: sem evidência", tentativas, final: a.t };
    return { estado: "verificado", motivo: a.t.detalhe, tentativas, final: a.t };
  }
  // Segunda execução: só classifica. Passar agora não vira `verificado`.
  const b = await tentar(adaptador, criterio, ctx);
  if (b.erro) return { estado: "inconclusivo", motivo: `a primeira falhou e a segunda não rodou (${b.erro})`, tentativas, final: a.t };
  tentativas.push(b.t);
  if (b.t.passou) {
    return {
      estado: "inconclusivo",
      motivo: `as duas execuções divergem (primeira: ${a.t.detalhe}; segunda passou): instável, não verificado`,
      tentativas,
      final: a.t,
    };
  }
  return { estado: "reprovado", motivo: a.t.detalhe, tentativas, final: a.t };
}

// ---------------------------------------------------------------------------- evidência

/**
 * Grava a evidência de UM critério e devolve `{ arquivos, sha256, head, executor }` no formato do
 * contrato `### Critério`, com `arquivos` relativos a `base`.
 *
 * `modo: "local"` → `<workspace>/claude/qa/<repo>/<card>/<k>/` (fora do repo: padrão de repo público);
 * `modo: "repo"`  → `<repoDir>/planning/<pastaPlanning>/qa/<k>/` (só repo privado).
 * Teto de 5 MB por critério: acima disso nada fica gravado e o chamador recebe o erro.
 */
export function gravarEvidencia({ modo, workspace, repoDir, repoNome, card, pastaPlanning, k, tentativa, tentativas, estado, motivo, head, executor, allowlist }) {
  // Cada pedaço do caminho vem de fora (o criterios.json, as flags): nada de `..`, barra ou número
  // torto, porque logo abaixo há um `rmSync` recursivo da pasta.
  if (!Number.isInteger(k) || k <= 0) throw new Error(`k inválido: ${JSON.stringify(k)} (inteiro positivo)`);
  if (!Number.isInteger(card) || card <= 0) throw new Error(`card inválido: ${JSON.stringify(card)} (inteiro positivo)`);
  const nomeSeguro = (v, rotulo) => {
    if (typeof v !== "string" || !/^[\w.-]+$/.test(v) || /^\.+$/.test(v)) throw new Error(`${rotulo} inválido: ${JSON.stringify(v)} (só letras, dígitos, ponto, hífen e sublinhado)`);
  };
  let base, dir;
  if (modo === "local") {
    if (!workspace) throw new Error("evidencia=local pede --workspace");
    nomeSeguro(repoNome, "repoNome");
    base = workspace;
    dir = join(workspace, "claude", "qa", repoNome, String(card), String(k));
  } else if (modo === "repo") {
    if (!pastaPlanning) throw new Error("evidencia=repo pede a pasta de planning do card");
    nomeSeguro(pastaPlanning, "pastaPlanning");
    base = repoDir;
    dir = join(repoDir, "planning", pastaPlanning, "qa", String(k));
  } else {
    throw new Error(`evidencia inválida: ${modo} (local ou repo)`);
  }
  const rel = relative(resolve(base), resolve(dir));
  if (!rel || rel.startsWith("..") || isAbsolute(rel)) throw new Error(`pasta da evidência fora de ${base}: ${dir}`);

  const { sobra, ignoradas } = filtrarConsole(tentativa.console ?? [], allowlist);
  const arquivos = [];
  if (tentativa.print) arquivos.push({ nome: tentativa.print.nome, conteudo: tentativa.print.conteudo });
  arquivos.push({ nome: "console.log", conteudo: sobra.map((e) => `[${e.tipo}] ${e.texto}`).join("\n") + (sobra.length ? "\n" : "") });
  arquivos.push({
    nome: "resultado.json",
    conteudo:
      JSON.stringify(
        {
          versao: 1,
          k,
          estado,
          motivo,
          asercao: tentativa.asercao,
          passos: tentativa.passos,
          detalhe: tentativa.detalhe,
          execucoes: tentativas.map((t) => ({ passou: t.passou, detalhe: t.detalhe })),
          console_filtrado: ignoradas.length,
          console_restante: sobra.length,
          head,
          executor,
        },
        null,
        2
      ) + "\n",
  });

  const buffers = arquivos.map((a) => ({ nome: a.nome, dados: Buffer.isBuffer(a.conteudo) ? a.conteudo : Buffer.from(a.conteudo, "utf8") }));
  const total = buffers.reduce((s, b) => s + b.dados.length, 0);
  if (total > TETO_BYTES) throw new Error(`evidência de ${total} bytes passa do teto de ${TETO_BYTES} (5 MB) por critério`);

  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  for (const b of buffers) writeFileSync(join(dir, b.nome), b.dados);
  return {
    arquivos: buffers.map((b) => relative(base, join(dir, b.nome)).split("\\").join("/")),
    sha256: buffers.map((b) => sha256(b.dados)),
    head,
    executor,
    bytes: total,
  };
}

// ---------------------------------------------------------------------------- trava por repo

/** `<git-common-dir>` do repo: é compartilhado entre o checkout e as worktrees dele. */
export function dirComumGit(repoDir) {
  const r = spawnSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd: repoDir, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`não é um repo git: ${repoDir}`);
  return r.stdout.trim();
}

function vivo(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code === "EPERM";
  }
}

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Uma fila por repo: o smoke e o Playwright do repo usam `workers: 1`, então dois QAs do mesmo repo
 * não rodam juntos. A trava é `<git-common-dir>/esteira/qa.lock` e nunca existe vazia: o conteúdo
 * (`<pid> <ficha>`) é escrito num arquivo à parte e ligado ao nome da trava com `link` (atômico, falha
 * se ela já existe). Uma trava de pid morto é tomada por `rename` (só um processo consegue), e quem
 * a renomeou confere que levou a trava morta, e não uma recém-criada; se levou a errada, devolve. No
 * fim, só solta a trava que ainda é sua. Espera até `esperaMs` e então desiste.
 */
export async function comTrava(repoDir, fn, { esperaMs = 10 * 60 * 1000, passoMs = 50 } = {}) {
  const dir = join(dirComumGit(repoDir), "esteira");
  mkdirSync(dir, { recursive: true });
  const arq = join(dir, "qa.lock");
  const ficha = `${process.pid} ${randomBytes(8).toString("hex")}`;
  const ler = (f) => {
    try {
      return readFileSync(f, "utf8");
    } catch {
      return null;
    }
  };
  const pidDe = (conteudo) => Number(String(conteudo).trim().split(/\s+/)[0]);
  const limite = Date.now() + esperaMs;
  for (;;) {
    const meu = `${arq}.${randomBytes(6).toString("hex")}.novo`;
    writeFileSync(meu, ficha);
    let peguei = false;
    try {
      linkSync(meu, arq);
      peguei = true;
    } catch (err) {
      if (err.code !== "EEXIST") throw err;
    } finally {
      rmSync(meu, { force: true });
    }
    if (peguei) break;

    const visto = ler(arq);
    if (visto === null) continue; // sumiu entre o link e a leitura
    const pid = pidDe(visto);
    if (!Number.isInteger(pid) || pid <= 0 || !vivo(pid)) {
      const velha = `${arq}.${randomBytes(6).toString("hex")}.velha`;
      try {
        renameSync(arq, velha);
      } catch (err) {
        if (err.code === "ENOENT") continue; // outro já a tomou
        throw err;
      }
      if (ler(velha) !== visto) {
        // Entre a leitura e o rename a trava morta saiu e outra, viva, entrou: devolve-a.
        try {
          linkSync(velha, arq);
        } catch {
          /* já há outra no lugar: a devolvida não faz falta */
        }
      }
      rmSync(velha, { force: true });
      continue;
    }
    if (Date.now() > limite) throw new Error(`fila do QA ocupada pelo pid ${pid} há mais de ${esperaMs} ms`);
    await dormir(passoMs);
  }
  try {
    return await fn();
  } finally {
    if (ler(arq) === ficha) rmSync(arq, { force: true });
  }
}
