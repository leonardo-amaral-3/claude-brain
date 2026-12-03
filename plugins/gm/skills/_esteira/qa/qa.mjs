#!/usr/bin/env node
// Entrada de linha de comando do QA como usuário (R5). Roda os critérios de um card pelo adaptador
// da superfície e escreve UM resultado por critério, já no formato de `evidencia` do contrato
// `### Critério` — pronto para a tool `criterio` do MCP transicionar. Não toca no banco do brain.
//
// Uso:
//   node qa.mjs --repo <dir> --card <n> --criterios <arquivo.json> --config <qa.json> \
//        [--superficie cli|web-url|electron] [--workspace <dir>] [--repo-nome <nome>] \
//        [--planning <pasta>] [--executor claude] [--head <sha>] [--saida <arquivo>] [--k 1,3] \
//        [--base dev] [--manter-casa]
//
//   --criterios  { "criterios": [ { "k": 1, "texto": "...", "cli": {...} | "web": {...} | "electron": {...} } ] }
//   --config     o bloco `qa` da config efetiva do repo (`{ superficie, evidencia, console_allowlist,
//                hosts_ensaio? }`), ou um objeto com ele em `qa`. `--superficie` sobrepõe.
//
// Casa temporária imposta: cada execução cria `qa-casa-*` no tmpdir, com `bin/` bloqueando
// `claude`, `codex` e `gh` (saem 127), e os comandos recebem um ambiente MÍNIMO (`ctx.env`): o PATH
// com o `bin/` na frente, uma lista fixa de locale, rede e certificados, o `env` do critério e, por
// cima, sem como sobrescrever, HOME, CLAUDE_CONFIG_DIR e QA_CASA apontados para a casa. A casa NÃO é
// um sandbox: isola o ambiente, não impede escrita por caminho absoluto. Por isso a instalação viva
// (skills/, hooks/, settings*.json e brain-workspaces.json do diretório real do Claude, mais o
// `mcpServers` do ~/.claude.json) é conferida por hash antes do preparo e depois do último critério.
// A casa é apagada no fim, salvo com --manter-casa (para depurar).
//
// Preparo: o item `Validação local` do `## Convenções da esteira` do CLAUDE.md da base
// (`git show origin/<--base>:CLAUDE.md`), senão do `<--workspace>/CLAUDE.md`; nunca o da branch sob
// teste, e não há opção de comando livre. Sem o item, os critérios rodam contra a worktree.
//
// Registro do head: `<git-common-dir>/esteira/qa/<card>/<head>.json`, fundido com o anterior
// (lib/qa-evidencia.mjs, `fundirRegistro`), com todos os critérios do arquivo.
//
// Saída (stdout, e em --saida): { versao: 1, repo, card, head, superficie, executor, preparo, registro,
//   resultados: [ { k, estado, motivo, evidencia: { arquivos, sha256, head, executor } | null } ] }
//   `preparo`: null | { origem: "base" | "workspace", comando, divergente_na_branch? }
//
// Códigos: 0 = rodou (reprovado e inconclusivo são resultado, não erro; quem transiciona é o
// chamador) · 2 = argumento ou arquivo ilegível, ou registro não gravado · 3 = PARADA caso=c: não há
// como testar (adaptador ausente, Playwright ou display faltando, host de produção), o preparo falhou
// ou a instalação viva mudou. O agente nunca transforma isso em pulo.
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  ALLOWLIST_PADRAO,
  carregarAllowlist,
  comTrava,
  diferencasDaImpressao,
  dirComumGit,
  executarCriterio,
  gravarEvidencia,
  impressaoDaInstalacao,
  itemValidacaoLocal,
  sha256,
} from "./nucleo.mjs";
import { caminhoDoRegistro, fundirRegistro, lerRegistro } from "../lib/qa-evidencia.mjs";

const aqui = dirname(fileURLToPath(import.meta.url));
const SUPERFICIES = ["cli", "web-url", "electron"];
const FLAGS = new Set(["manter-casa"]); // opções sem valor
// Do ambiente do processo, só isto passa para os comandos (nada de token): locale, terminal, tmp,
// rede e certificados.
const AMBIENTE_PERMITIDO = ["LANG", "LC_ALL", "TERM", "TMPDIR", "HTTP_PROXY", "HTTPS_PROXY", "NO_PROXY", "http_proxy", "https_proxy", "no_proxy", "NODE_EXTRA_CA_CERTS", "SSL_CERT_FILE"];
const BLOQUEADOS = ["claude", "codex", "gh"];
const PREPARO_TIMEOUT_MS = 10 * 60 * 1000;

function opcoes(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) throw new Error(`argumento solto: ${a}`);
    if (FLAGS.has(a.slice(2))) {
      o[a.slice(2)] = true;
      continue;
    }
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
// `null` quando a worktree é exatamente o head; senão, o que a tira dele (até 5 caminhos). `ignorar` é a
// evidência `repo`: `{ prefixo: "planning/<pasta>/qa/", ks }`. Dentro do prefixo, o não rastreado é do QA, e
// a pasta `<k>/` de um k que roda nesta execução também (o gravarEvidencia a apaga e regrava, mesmo commitada).
// O resto — um rastreado de outro k, ou fora do prefixo — é conteúdo da PR.
const foraDoHeadDe = (dir, head, ignorar = null) => {
  const h = spawnSync("git", ["rev-parse", "HEAD"], { cwd: dir, encoding: "utf8" });
  if (h.status !== 0) return "git rev-parse HEAD falhou";
  if (h.stdout.trim() !== head) return `o HEAD é ${h.stdout.trim().slice(0, 12)}`;
  // `-z`: caminho com espaço ou acento sai cru (sem aspas). `--no-renames`: origem e destino de uma renomeação
  // vêm sempre como entradas separadas (a origem apagada também conta), seja qual for a config do repo.
  const st = spawnSync("git", ["status", "--porcelain=v1", "-z", "--no-renames", "--untracked-files=all"], { cwd: dir, encoding: "utf8" });
  if (st.status !== 0) return "git status falhou";
  const entradas = st.stdout.split("\0");
  const caminhos = [];
  for (let i = 0; i < entradas.length; i++) {
    const e = entradas[i];
    if (!e) continue;
    const xy = e.slice(0, 2);
    const caminho = e.slice(3);
    if (ignorar && caminho.startsWith(ignorar.prefixo)) {
      // Não rastreado no prefixo: não muda o conteúdo do head (se for commitado, o head muda e o registro deixa
      // de valer), e é o que a primeira rodada do QA deixa ali.
      if (xy === "??") continue;
      if (ignorar.ks.has(caminho.slice(ignorar.prefixo.length).split("/")[0])) continue;
    }
    caminhos.push(caminho);
  }
  if (caminhos.length === 0) return null;
  return `alterações não commitadas (${caminhos.slice(0, 5).join(", ")}${caminhos.length > 5 ? ` e mais ${caminhos.length - 5}` : ""})`;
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
// O head vira nome de arquivo do registro: só hexadecimal.
if (!/^[0-9a-f]{3,64}$/i.test(head)) uso(`--head inválido: ${head} (sha hexadecimal)`);
// Um sha abreviado vira o completo: o portão procura o registro pelo `git rev-parse HEAD` inteiro.
{
  const r = spawnSync("git", ["rev-parse", "--verify", "--quiet", `${head}^{commit}`], { cwd: repoDir, encoding: "utf8" });
  if (r.status !== 0) uso(`--head não é um commit do repo: ${head}`);
  head = r.stdout.trim();
}
const base = o.base ?? "dev";
if (!/^[\w./-]+$/.test(base) || base.startsWith("-") || base.includes("..")) uso(`--base inválido: ${base}`);
let criteriosSha256;
try {
  criteriosSha256 = sha256(readFileSync(o.criterios));
} catch (err) {
  uso(`--criterios ilegível (${o.criterios}): ${err.message}`);
}
const so = o.k ? new Set(o.k.split(",").map(Number)) : null;

let allowlist;
try {
  const arq = cfg.console_allowlist ? (isAbsolute(cfg.console_allowlist) ? cfg.console_allowlist : resolve(repoDir, cfg.console_allowlist)) : ALLOWLIST_PADRAO;
  allowlist = carregarAllowlist(arq);
} catch (err) {
  uso(`allowlist ilegível: ${err.message}`);
}

// ---------------------------------------------------------------- casa temporária imposta
const casa = mkdtempSync(join(tmpdir(), "qa-casa-"));
const manterCasa = o["manter-casa"] === true;
// `exit` cobre todas as saídas (uso, parada, fim normal): a casa nunca fica para trás. Um sinal sem
// handler mata o Node sem `exit`, então SIGINT e SIGTERM (a sessão abortada pelo condutor) viram saída.
process.on("exit", () => {
  if (!manterCasa) rmSync(casa, { recursive: true, force: true });
});
for (const [sinal, codigo] of [["SIGINT", 130], ["SIGTERM", 143]]) process.on(sinal, () => process.exit(codigo));
mkdirSync(join(casa, "bin"));
mkdirSync(join(casa, ".claude"));
for (const nome of BLOQUEADOS) {
  const arq = join(casa, "bin", nome);
  writeFileSync(arq, `#!/bin/sh\necho "bloqueado no QA local: ${nome}" >&2; exit 127\n`);
  chmodSync(arq, 0o755);
}
const FORCADAS = { HOME: casa, CLAUDE_CONFIG_DIR: join(casa, ".claude"), QA_CASA: casa };
const ambiente = { PATH: `${join(casa, "bin")}:${process.env.PATH ?? ""}` };
for (const k of AMBIENTE_PERMITIDO) if (process.env[k] !== undefined) ambiente[k] = process.env[k];
Object.assign(ambiente, FORCADAS);

// A instalação viva: o diretório real do Claude deste processo, e o ~/.claude.json real.
const claudeDirReal = process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude");
const claudeJsonReal = join(homedir(), ".claude.json");
const impressaoViva = () => impressaoDaInstalacao({ claudeDir: claudeDirReal, claudeJson: claudeJsonReal });
// `null` se a instalação viva é a mesma de `antes`; senão, a frase com até 5 caminhos e o mtime.
const mudancaNaViva = (antes) => {
  const dif = diferencasDaImpressao(antes, impressaoViva());
  if (!dif.mudou) return null;
  const mudados = dif.caminhos.map((c) => `${c.caminho} (mtime ${c.mtime ?? "?"})`).join(", ");
  const resto = dif.total > dif.caminhos.length ? ` e mais ${dif.total - dif.caminhos.length}` : "";
  return `a instalação viva mudou durante o QA: ${mudados}${resto}`;
};

// ---------------------------------------------------------------- preparo, lido da base
const lerItemDaBase = () => {
  const r = spawnSync("git", ["show", `origin/${base}:CLAUDE.md`], { cwd: repoDir, encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });
  return r.status === 0 ? itemValidacaoLocal(r.stdout) : null;
};
const lerItemDoArquivo = (arq) => {
  try {
    return itemValidacaoLocal(readFileSync(arq, "utf8"));
  } catch {
    return null;
  }
};
let preparo = null;
{
  const daBase = lerItemDaBase();
  const doWorkspace = daBase ? null : o.workspace ? lerItemDoArquivo(join(resolve(o.workspace), "CLAUDE.md")) : null;
  const comando = daBase ?? doWorkspace;
  if (comando) {
    preparo = { origem: daBase ? "base" : "workspace", comando };
    const daBranch = lerItemDoArquivo(join(repoDir, "CLAUDE.md"));
    if (daBranch && daBranch !== comando) preparo.divergente_na_branch = true;
  }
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
const ctx = { repoDir, head, executor, hostsEnsaio: cfg.hosts_ensaio ?? [], env: ambiente };
// A impressão da instalação viva vem ANTES do `preparar` do adaptador: o web-url e o electron importam o
// Playwright do node_modules do repo sob teste dentro deste processo, e uma escrita nesse momento conta.
const antesDoAdaptador = impressaoViva();
const prep = adaptador.preparar ? await adaptador.preparar(ctx) : { ok: true };
{
  const viva = mudancaNaViva(antesDoAdaptador);
  if (!prep.ok || viva) {
    await adaptador.encerrar?.();
    if (!prep.ok) parada(viva ? `${prep.motivo}. E ${viva}` : prep.motivo);
    parada(`${viva} (no preparar do adaptador ${superficie}, ou por fora dele). Se foi um sync.sh push ou outra sessão, rode o qa de novo`);
  }
}

const resultados = [];
let falhou = null;
let motivoDaParada = null;
let registro = null;
let vivaMudouNaEspera = null;
const workspaceAbs = o.workspace && resolve(o.workspace);
// Antes dos critérios, nenhuma pasta qa/<k>/ rastreada e alterada é tolerada (só o não rastreado): sujeira de
// uma rodada anterior se commita ou se descarta, e a conferência de depois compara com o head, não com ela.
const pastaDaEvidenciaNoRepo = evidenciaModo === "repo" ? { prefixo: `planning/${o.planning}/qa/`, ks: new Set() } : null;
const gravacaoTentada = new Set();
try {
  await comTrava(repoDir, async () => {
    // A base da conferência é tirada de novo ao pegar a trava: a espera (outro QA do mesmo repo, até 10 min)
    // não conta, e o que mudar dali em diante veio do preparo ou dos critérios desta rodada (ou de fora, D9).
    const antes = impressaoViva();
    // O que mudou entre o fim do `preparar` do adaptador e a trava não para (D9: pode ser outra sessão), mas não
    // some: vai na saída, com os caminhos, para o relatório do passo dizer.
    const naEspera = diferencasDaImpressao(antesDoAdaptador, antes);
    if (naEspera.mudou) vivaMudouNaEspera = { total: naEspera.total, caminhos: naEspera.caminhos.map((c) => `${c.caminho} (mtime ${c.mtime ?? "?"})`) };
    // O registro é do head: a worktree precisa SER o head, antes e depois dos critérios. Alteração
    // não commitada (ou outro commit no HEAD) faria verde um conteúdo que a PR não leva.
    const foraDoHead = foraDoHeadDe(repoDir, head, pastaDaEvidenciaNoRepo);
    if (foraDoHead) {
      motivoDaParada = `a worktree não está no head ${head.slice(0, 12)}: ${foraDoHead}. Commite ou descarte e rode o qa de novo`;
      return;
    }
    if (preparo) {
      const r = spawnSync("sh", ["-c", preparo.comando], { cwd: repoDir, env: ambiente, encoding: "utf8", timeout: PREPARO_TIMEOUT_MS, maxBuffer: 16 * 1024 * 1024 });
      if (r.error || r.status !== 0) {
        const cauda = String(r.stderr ?? "").split("\n").filter(Boolean).slice(-20).join("\n");
        const codigo = r.status ?? r.signal ?? r.error?.code ?? "?";
        motivoDaParada = `o preparo da validação local falhou (código ${codigo}): ${cauda || r.error?.message || "(sem stderr)"}`;
        // Um preparo que escreveu na instalação viva e depois falhou não pode esconder a escrita.
        const viva = mudancaNaViva(antes);
        if (viva) motivoDaParada += `. E ${viva}`;
        return;
      }
      // O preparo roda na worktree: o que ele deixa fora do .gitignore é dele, não de um critério.
      const sujouNoPreparo = foraDoHeadDe(repoDir, head, pastaDaEvidenciaNoRepo);
      if (sujouNoPreparo) {
        motivoDaParada = `o preparo da validação local alterou a worktree: ${sujouNoPreparo}. O comando de Validação local só pode escrever em caminhos ignorados pelo git`;
        return;
      }
    }
    for (const criterio of lista.criterios) {
      if (so && !so.has(criterio.k)) continue;
      const r = await executarCriterio(adaptador, criterio, ctx);
      let evidencia = null;
      let estado = r.estado;
      let motivo = r.motivo;
      if (r.final) {
        gravacaoTentada.add(String(criterio.k));
        try {
          const ev = gravarEvidencia({
            modo: evidenciaModo,
            workspace: workspaceAbs,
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

    // A instalação viva não pode ter mudado: se mudou, para (D9), sem registro.
    const viva = mudancaNaViva(antes);
    if (viva) {
      motivoDaParada = `${viva}. Se foi um sync.sh push ou outra sessão, rode o qa de novo`;
      return;
    }

    // Depois dos critérios, é do QA a pasta de um k em que o gravarEvidencia rodou (ele a apaga e regrava; se
    // falhou no meio, o k já sai `inconclusivo` com o motivo). Um k cujo adaptador deu erro não tocou na pasta,
    // e uma mudança nela veio de outro lugar.
    const evidenciaGravada = pastaDaEvidenciaNoRepo && { ...pastaDaEvidenciaNoRepo, ks: gravacaoTentada };
    const sujouNoCaminho = foraDoHeadDe(repoDir, head, evidenciaGravada);
    if (sujouNoCaminho) {
      motivoDaParada = `um critério alterou a worktree durante o QA: ${sujouNoCaminho}. O registro do head não é gravado`;
      return;
    }

    // Registro do head, ainda na trava: dois QAs do mesmo repo não fundem ao mesmo tempo.
    let caminho;
    try {
      caminho = caminhoDoRegistro({ dirComum: dirComumGit(repoDir), card, head });
    } catch (err) {
      throw new Error(`registro de QA não gravado: ${err.message}`);
    }
    let anterior = null;
    try {
      anterior = lerRegistro({ caminho, card, head });
    } catch (err) {
      // Um registro anterior ilegível não trava o QA: começa do zero (os k que não rodaram ficam abertos).
      console.error(`qa.mjs: registro anterior descartado: ${err.message}`);
    }
    const novo = fundirRegistro({
      anterior,
      card,
      head,
      base: evidenciaModo === "local" ? workspaceAbs : repoDir,
      criteriosDoArquivo: lista.criterios,
      criteriosSha256,
      resultados,
    });
    // Informativo, sem efeito no veredito: o portão mostra como nota, e o aviso não depende de a sessão repassar.
    // Fica para o head: uma rodada seguinte (--k de outro critério) sem mudança não apaga o aviso de uma anterior,
    // cujos critérios continuam no registro.
    const avisoNoHead = vivaMudouNaEspera ?? anterior?.viva_mudou_na_espera ?? null;
    if (avisoNoHead) novo.viva_mudou_na_espera = avisoNoHead;
    try {
      mkdirSync(dirname(caminho), { recursive: true });
      // Escrita atômica: um processo morto no meio não deixa um registro truncado.
      const temporario = `${caminho}.${process.pid}.tmp`;
      writeFileSync(temporario, JSON.stringify(novo, null, 2) + "\n");
      renameSync(temporario, caminho);
    } catch (err) {
      throw new Error(`registro de QA não gravado (${caminho}): ${err.message}`);
    }
    registro = caminho;
  });
} catch (err) {
  falhou = err;
} finally {
  await adaptador.encerrar?.();
}
// Só depois do `encerrar`: `uso` sai do processo, e o navegador não pode ficar aberto para trás.
if (falhou) uso(falhou.message);
if (motivoDaParada) parada(motivoDaParada);

const saida = { versao: 1, repo: repoNome, card, head, superficie, executor, preparo, registro, resultados };
if (vivaMudouNaEspera) saida.viva_mudou_na_espera = vivaMudouNaEspera;
if (manterCasa) saida.casa = casa;
if (o.saida) writeFileSync(o.saida, JSON.stringify(saida, null, 2) + "\n");
console.log(JSON.stringify(saida));
