#!/usr/bin/env node
// O condutor da esteira (F4a do #113): conduz um card ou épico em ondas e fases paralelas, abrindo cada
// passo como uma sessão headless (`claude -p`). É um processo à parte, como um CI: quem o lança só o
// acompanha. Nasceu do `frente.mjs` da skill `gm-frente`, que saiu na F4c do #113. Node >= 20, só módulos nativos, ESM.
//
//   node condutor.mjs iniciar  --card <owner>/<repo>#<n> --workspace <dir> --checkout <dir> --base <dev>
//                              --entrega-arquivo <arquivo> [--paralelo <n>] [--orcamento <n>] [--spec <caminho>]
//                              [--limite-min <m>] [--reabrir] [--cadeia <k>] [--origem <owner>/<repo>#<n>]
//                              [--teto-cadeia <t>] [--teto-achados <t>]
//   node condutor.mjs conduzir --dir <pasta de estado>
//   node condutor.mjs estado   --dir <pasta de estado> [--esperar <s>]
//   node condutor.mjs avisos   --dir <pasta de estado> [--seguir] [--prazo <s>]
//
// Códigos: 0 ok · 2 argumento, leitura ou versão de estado desconhecida.
// Estado: ${CLAUDE_CONFIG_DIR:-~/.claude}/gm-frente/<owner>-<repo>-<n>/estado.json (troca atômica, `lib/frente-estado.mjs`).
//
// O que mudou em relação ao frente.mjs (task 5 da F4a, emendas E1–E5 da spec do #113):
//   - cada sessão é montada e julgada por `lib/despacho.mjs`: protocolo `[esteira passo=…]` com o arquivo do
//     passo em `skills/esteira/passos/` (passo sem arquivo é erro, F4c);
//   - toda sessão toma uma vaga do semáforo global `lib/vagas.mjs` (`<CLAUDE_HOME>/esteira/vagas/`), que
//     vale para todos os condutores da máquina (um por frente); o semáforo do ship, um por repo, segue local;
//   - toda sessão reserva uma unidade do orçamento da frente antes do disparo, gravada no estado (E5);
//     estouro → `PARADA caso=d`. Reiniciar não zera o que já foi reservado.
//   - teto de vagas: `--paralelo` > `painel.teto_sessoes` da config efetiva > a linha `Paralelo` do
//     `CLAUDE.md` do workspace > 3. Orçamento: `--orcamento` > `painel.orcamento_por_frente.sessoes` > 40.
//   - `ESTEIRA_PASSOS_DIR` troca a pasta dos passos (os testes usam uma temporária).
//
// Aviso de parada (#175): toda parada de unidade passa por `parar()`, que grava `<dir>/avisos/<id>.json`
// (`lib/aviso.mjs`) e chama o notificador do sistema na hora (`GM_ESTEIRA_NOTIFICADOR` sobrepõe). Um erro do
// condutor que para várias unidades é um aviso só. A sessão orquestradora recebe o aviso pelo vigia — o
// comando do campo `vigia` que o `iniciar` imprime, `avisos --dir <d> --seguir`, lançado em segundo plano —,
// que reivindica cada aviso criando `<id>.entregue` com `wx` antes de imprimi-lo e sai: o fim do processo
// reinvoca a sessão. Sem pendente, o vigia sai com `terminal`, `condutor: morto` ou `prazo` (padrão e teto
// 7100 s). O condutor confere a entrega a cada batimento e, antes de sair, espera até
// `GM_FRENTE_AVISO_ESPERA_MS` (60 s) renovando o batimento; aviso sem entrega no prazo vira `sessao.erro` e a
// linha `erro do condutor: aviso <id> sem entrega na sessão` no `frente.log`. O `estado` mostra `avisos[]`.
//
// Ambiente (#175): toda worktree de unidade (depois do `copiarSpec`) e de task (criada ou reusada) passa por
// `proverDependencias` (`lib/ambiente.mjs`) antes da sessão: ligação ao `node_modules` do checkout com lockfile
// igual, senão instalação congelada do lockfile de `origin/<base>`. É assíncrona: o batimento segue. O resultado
// fica em `u.ambiente` e no `frente.log`; `falhou` → parada `c` com o `motivoCurto` (o stderr nunca vai ao motivo).
//
// Lugar da spec (#175): depois do `--spec`, a linha `- **Specs**:` do `## Convenções da esteira` (CLAUDE.md do repo
// em origin/<base>, senão o do workspace), resolvida por `lib/lugar-specs.mjs` — o mesmo script do passo
// especificar. Raiz fora do checkout → a spec é lida de lá e nunca vai para a branch; dentro → o prefixo dela no
// lugar de `planning/` (busca, `estacaoSpec`, `copiarSpec`); sem a linha → a busca de antes. Sem resolução → parada `c`.
//
// Reta final da unidade (task 7, E4, R10), depois das ondas e antes de cada `entregar`:
//   - QA: o passo `qa` (F3) roda sempre, no head, antes do painel (#154, D1); sem `qa.superficie` na config
//     efetiva do repo, o argumento leva `--superficie cli`. `PARADA caso=c` (ou qualquer PARADA) para a unidade;
//     `VOLTAS_QA` limita as voltas;
//   - painel `codigo`: sem rodada gravada para o head da worktree, `executarPainel` do `painel.mjs` roda no
//     próprio processo, com `reservar` ligado às vagas e ao orçamento (cada papel ocupa vaga e conta uma
//     sessão); a rodada vai no argumento do `entregar` (`rodada=<id>`). Head que andou → rodada nova;
//   - `entregar` (e `entregar --merge` com a PR aberta) corrige os achados e só então abre ou mergeia a PR.
//   - Resumo por etapa no card (R10): um comentário `<!-- gm:resumo card=<n> etapa=<e> chave=<k> -->` por
//     etapa, conferido no card antes de escrever (nunca repetido na retomada); o resumo final vai na PR.
//
// Achado vira frente (#161). Uma sessão que tria um achado num card novo anuncia no card de origem
// (`<!-- gm:achado card=<owner>/<repo>#<m> -->`, ou a linha fixa de `## Origem` como rede no fim). O condutor
// varre os anúncios de autor com escrita depois de cada sessão (só o card da unidade, fora da vaga) e no fim
// (tudo, com a rede), e lança `iniciar` para o card achado com `--cadeia k+1`, `--origem` e os tetos herdados,
// no mesmo semáforo e com orçamento próprio. Não despacha (e diz o motivo no card de origem): outro repo, já
// conduzido, desligado, fechado, autor sem escrita, fora do board, S1 (`caso=a`), teto da cadeia (padrão 2) ou
// de achados por frente (padrão 3, os dois `caso=d`). Cada achado é tratado uma vez (`achados` no estado e o
// marcador `gm:achado-frente` no card de origem); falha vai ao log e ao estado e nunca para a frente. O
// arquivo `<CLAUDE_HOME>/esteira/sem-despacho` desliga o despacho em todas as frentes da máquina. A frente
// despachada mergeia na dev pela mesma regra das outras (o `merge-dev.mjs`); os freios são os dois tetos, o
// `sem-despacho` e a spec sensível, que o `merge-dev.mjs` recusa.
import { spawn, spawnSync } from "node:child_process";
import {
  closeSync, copyFileSync, cpSync, existsSync, lstatSync, mkdirSync, openSync, readFileSync, readdirSync, readlinkSync, realpathSync, renameSync, rmSync, statSync,
  truncateSync, writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { lerPasta, validarOndas } from "./lib/ondas.mjs";
import { gitPadrao, herdaRevisao } from "./lib/pareceres.mjs";
import { autoresPermitidos, comentarioPermitido } from "./lib/tratamento.mjs";
import { argsClaude, julgarSaida, linhaResultado, montarPrompt as montarPromptDoPasso, PASSOS_PADRAO, temResultado } from "./lib/despacho.mjs";
import { criarVagas, inicioDoProcesso, pastaDeVagas, processoVivo, TETO_PADRAO, tomarTravaDeProcesso } from "./lib/vagas.mjs";
import {
  carregarEstado, devolverOrcamento, ORCAMENTO_PADRAO, reconciliar, registrarGasto, registrarIntencao, registrarPid, reservarOrcamentoGravando, salvarEstado, VERSAO,
} from "./lib/frente-estado.mjs";
import { entrega as entregaDoAviso, gravarAviso, marcarEntregue, marcarExpirado, notificar, pendentes, textoDoAviso } from "./lib/aviso.mjs";
import { proverDependencias } from "./lib/ambiente.mjs";
import { lugarDasSpecs } from "./lib/lugar-specs.mjs";
import { semCaminhos } from "./lib/sem-caminho.mjs";

// Estação do condutor → passo do protocolo. `ship-merge` é o `entregar` com `--merge` no argumento.
const PASSO_DA_ESTACAO = Object.freeze({
  spec: "especificar",
  "plan-tasks": "planejar",
  implement: "implementar",
  ship: "entregar",
  "ship-merge": "entregar",
  qa: "qa",
});
// Guardas da reta final (task 7): voltas de QA e de painel por unidade, além das de ship e merge.
const VOLTAS_QA = 3;
const VOLTAS_PAINEL = 4;
const VAGA_ESPERA_MS = Number(process.env.GM_FRENTE_VAGA_ESPERA_MS) || 24 * 60 * 60_000;
const VAGA_PASSO_MS = Number(process.env.GM_FRENTE_VAGA_PASSO_MS) || 250;
// O teste encurta os dois por ambiente (#175: instalação lenta não pode fazer o condutor parecer morto).
const BATIMENTO_VIVO_MS = Number(process.env.GM_FRENTE_BATIMENTO_VIVO_MS) || 90_000;
// Vigia de sessão sem progresso (#177, critério 2): a cada passo amostra o tamanho da saída e a CPU da árvore da
// sessão; sem byte novo **e** com menos de `CPU_MINIMA` de um núcleo na janela, a sessão travou. A janela vem da
// config efetiva (`painel.sem_progresso_min`, em `prepararLimites`); a variável de ambiente é só para os testes.
const VIGIA_PASSO_MS = Number(process.env.GM_FRENTE_VIGIA_PASSO_MS) || 60_000;
const SEM_PROGRESSO_PADRAO_MS = 20 * 60_000;
const CPU_MINIMA = 0.25;
const MATAR_ESPERA_MS = 30_000; // SIGTERM → SIGKILL
const MORTO_ESPERA_MS = 35_000; // até nenhum processo do conjunto seguir vivo (cobre o SIGKILL)
const BATIMENTO_RENOVA_MS = Number(process.env.GM_FRENTE_BATIMENTO_RENOVA_MS) || 30_000;
// Aviso de parada (#175): prazo para a sessão receber o aviso, e o passo da espera do `fim()` e do vigia.
const AVISO_ESPERA_MS = Number(process.env.GM_FRENTE_AVISO_ESPERA_MS) || 60_000;
const AVISO_PASSO_FIM_MS = Number(process.env.GM_FRENTE_AVISO_PASSO_MS) || 500;
const AVISO_PASSO_VIGIA_MS = Number(process.env.GM_FRENTE_AVISO_PASSO_MS) || 1000;
const VIGIA_PRAZO_MAX_S = 7100;
const ESTE_ARQUIVO = fileURLToPath(import.meta.url);
const FINAIS = new Set(["concluida", "parada", "pulada"]);
const AUTORES_DE_ESCRITA = new Set(["OWNER", "MEMBER", "COLLABORATOR"]);
// O resumo por etapa (R10) sai como OWNER e repete texto de sessão: nunca vale como anúncio nem registro de achado.
const deResumo = (corpo) => corpo.trimStart().startsWith("<!-- gm:resumo ");
const valeParaAchado = (c) => AUTORES_DE_ESCRITA.has(c?.author_association) && typeof c.body === "string" && !deResumo(c.body);
// Achado vira frente (#161): tetos herdados pela frente despachada, prazo de cada chamada da varredura (abaixo do
// `BATIMENTO_VIVO_MS`), os marcadores que a skill `gm-triage` escreve e o desligamento global.
export const TETO_CADEIA_PADRAO = 2;
export const TETO_ACHADOS_PADRAO = 3;
export const GH_VARREDURA_MS = 60_000;
// O anúncio vale só numa linha que é o marcador inteiro (R1), nunca no meio de uma frase.
export const MARCA_ACHADO = /^<!-- gm:achado card=([\w.-]+)\/([\w.-]+)#(\d+) -->\r?$/gm;
// A linha de origem também só vale inteira (a fixa do Step 5b do gm-triage), nunca citada numa frase.
export const ORIGEM_ACHADO = /^achado durante o passo [a-z-]+ do card ([\w.-]+\/[\w.-]+)#(\d+) · \d{4}-\d{2}-\d{2}\r?$/m;
export const marcaFrente = (card, resultado) => `<!-- gm:achado-frente card=${card} resultado=${resultado} -->`;
export const semDespacho = (env = process.env) => join(env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude"), "esteira", "sem-despacho");
// Emenda pela equipe no modo task (#174): sessões `--emenda` por unidade, e a idade em que o texto do humano
// (`esteira/pedidos/`) e as propostas de emenda (`esteira/emendas/`) de unidade inativa saem do disco.
const TETO_EMENDAS = 3;
const RETENCAO_TEXTOS_MS = 30 * 24 * 60 * 60_000;
// Marca no ambiente das sessões de papel do painel: a retomada acha por ela as que o condutor caído deixou.
const MARCA_PAINEL = "GM_ESTEIRA_PAINEL";

// ── utilidades ──────────────────────────────────────────────────────────────
// #163: a parada leva o caso, para um estouro de orçamento que escape do painel seguir `d`.
class Parada extends Error {
  constructor(msg, caso = null) {
    super(msg);
    this.caso = caso;
  }
}
const agora = () => Date.now();
// Repo sem painel `codigo`: não há rodada, e o `entregar` não recebe `rodada=` (um id que não existe em
// `pareceres/` confundiria quem o lê como id real).
const SEM_PAINEL = Object.freeze({ semPainel: true });
// Rodadas do painel de código: a inteira (`codigo`) e a do delta (`codigo-delta`, #177).
const ehCodigo = (r) => r?.etapa === "codigo" || r?.etapa === "codigo-delta";
const rodadaOk = (r) => Object.values(r?.papeis || {}).length > 0 && Object.values(r.papeis).every((e) => e === "ok");
// Teto de voltas do `entregar` para o `implementar` por unidade (#177, critério 8); a seguinte para com caso=c.
const VOLTAS_IMPLEMENTAR = 2;
const argRodada = (r) => (r === SEM_PAINEL ? "" : ` rodada=${r}`);
// O que vai para comentário em repo público vem de sessão (que pode ecoar texto de card): sem caminho de máquina
// (#193), sem menção que notifique alguém e sem linha sem fim. O corte vem por último.
const LINHA_MAX = 600;
export const saneado = (l) => {
  const t = semCaminhos(String(l)).replace(/@(?=[\w-])/g, "@\u200b");
  return t.length > LINHA_MAX ? `${t.slice(0, LINHA_MAX)}… (cortado)` : t;
};
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (msg) => console.log(`${new Date().toISOString()} ${msg}`);

// Queda de teste (task 6 da F4a): `GM_FRENTE_QUEDA=<ponto>` ou `<ponto>:<estação>` mata o condutor com
// SIGKILL naquele ponto, para o teste provar a retomada sem depender de corrida. Pontos: `pid` (filha
// lançada, PID ainda não gravado) e `merge` (task juntada, worktree ainda não removida). Só teste.
function queda(ponto, estacao = "") {
  const q = process.env.GM_FRENTE_QUEDA || "";
  if (q !== ponto && q !== `${ponto}:${estacao}`) return;
  log(`queda de teste em ${ponto}${estacao ? `:${estacao}` : ""}`);
  process.kill(process.pid, "SIGKILL");
}

function erroArg(msg) {
  console.error(`frente: ${msg}`);
  return 2;
}

function lerOpcoes(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith("--")) continue;
    const chave = argv[i].slice(2);
    const prox = argv[i + 1];
    if (prox === undefined || prox.startsWith("--")) o[chave] = true;
    else {
      o[chave] = prox;
      i++;
    }
  }
  return o;
}

function parseCard(texto) {
  const m = /^([\w.-]+)\/([\w.-]+)#(\d+)$/.exec(String(texto || ""));
  return m ? { owner: m[1], repo: m[2], n: Number(m[3]), repoCompleto: `${m[1]}/${m[2]}` } : null;
}

function pastaDeEstado(card) {
  const base = process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude");
  return join(base, "gm-frente", `${card.owner}-${card.repo}-${card.n}`);
}

function git(cwd, ...args) {
  return spawnSync("git", args, { cwd, encoding: "utf8" });
}
function gitOk(cwd, ...args) {
  const r = git(cwd, ...args);
  if (r.status !== 0) throw new Error(`git ${args.join(" ")} (${cwd}): ${(r.stderr || r.stdout).trim()}`);
  return r.stdout;
}
function gh(...args) {
  return spawnSync("gh", args, { encoding: "utf8" });
}
// Filho assíncrono com teto, no formato do `spawnSync` (status, stdout, stderr, error): o laço de eventos segue
// renovando o batimento enquanto o filho roda (um `spawnSync` longo deixaria o condutor parecer morto).
function rodarFilho(cmd, args, timeoutMs) {
  return new Promise((resolver) => {
    const filho = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    let error = null;
    filho.stdout.setEncoding("utf8").on("data", (c) => (stdout += c));
    filho.stderr.setEncoding("utf8").on("data", (c) => (stderr += c));
    const teto = setTimeout(() => {
      error = new Error(`passou de ${Math.round(timeoutMs / 1000)} s`);
      filho.kill("SIGTERM");
    }, timeoutMs);
    filho.on("error", (e) => (error = e));
    filho.on("close", (code) => {
      clearTimeout(teto);
      resolver({ status: error ? null : code, stdout, stderr, error });
    });
  });
}
function ghJson(...args) {
  const r = gh(...args);
  if (r.status !== 0) throw new Error(`gh ${args.slice(0, 3).join(" ")}: ${(r.stderr || r.stdout).trim()}`);
  return JSON.parse(r.stdout || "null");
}

// Só a varredura de achados (#161): como `gh`, com prazo, para o batimento nunca passar de BATIMENTO_VIVO_MS.
function ghV(...args) {
  return spawnSync("gh", args, { encoding: "utf8", timeout: GH_VARREDURA_MS });
}
function ghVJson(...args) {
  const r = ghV(...args);
  if (r.error) throw new Error(`gh ${args.slice(0, 3).join(" ")}: ${r.error.code || r.error.message}`);
  if (r.status !== 0) throw new Error(`gh ${args.slice(0, 3).join(" ")}: ${(r.stderr || r.stdout).trim()}`);
  return JSON.parse(r.stdout || "null");
}

// Um inteiro >= 1 vindo da CLI, ou null quando a opção não veio; `false` quando veio inválida.
function inteiroOpcional(v) {
  if (v === undefined) return null;
  const n = Number(v);
  return Number.isInteger(n) && n >= 1 ? n : false;
}

// Um inteiro >= 0 vindo da CLI (cadeia e tetos do #161), ou null quando a opção não veio; `false` quando veio inválida.
function inteiroNaoNegativo(v) {
  if (v === undefined) return null;
  if (typeof v !== "string" || !/^\d+$/.test(v)) return false;
  return Number(v);
}

// A linha `Paralelo` do `## Convenções da esteira` do CLAUDE.md do workspace (`- **Paralelo**: 3`).
function paraleloDoClaudeMd(workspace) {
  const arq = join(workspace, "CLAUDE.md");
  if (!existsSync(arq)) return null;
  const m = /^\s*-\s*\*\*Paralelo\*\*:\s*(\d+)/m.exec(readFileSync(arq, "utf8"));
  return m && Number(m[1]) >= 1 ? Number(m[1]) : null;
}
// Estado terminal é de condutor que já saiu, por fresco que esteja o último batimento.
// Modo task (#163): o que decide juntar é o ✅ que a sessão commitou, e não a linha; FIM conta como PROXIMO.
// O ✅ é declarado pela sessão: quem garante a entrega são o QA e o painel depois das ondas.
const fechouTask = (res) => res.tipo === "PROXIMO" || res.tipo === "FIM";
const vivo = (est) => Boolean(est) && !est.terminal && agora() - Number(est.batimento || 0) < BATIMENTO_VIVO_MS;

// ── iniciar ─────────────────────────────────────────────────────────────────
function iniciar(o) {
  const card = parseCard(o.card);
  if (!o.card) return erroArg("falta --card <owner>/<repo>#<n>");
  if (!card) return erroArg(`--card inválido: ${o.card} (esperava <owner>/<repo>#<n>)`);
  for (const f of ["workspace", "checkout", "base", "entrega-arquivo"]) {
    if (!o[f] || o[f] === true) return erroArg(`falta --${f}`);
  }
  let entrega;
  try {
    entrega = readFileSync(o["entrega-arquivo"], "utf8");
  } catch (e) {
    return erroArg(`não consegui ler a entrega: ${o["entrega-arquivo"]} (${e.code || e.message})`);
  }
  if (!entrega.trim()) return erroArg("o arquivo da entrega está vazio: a frente precisa da entrega em palavras");
  // Sem --paralelo, o teto sai da config efetiva e do CLAUDE.md quando o condutor nasce.
  const paralelo = inteiroOpcional(o.paralelo);
  if (paralelo === false) return erroArg(`--paralelo inválido: ${o.paralelo}`);
  const orcamento = inteiroOpcional(o.orcamento);
  if (orcamento === false) return erroArg(`--orcamento inválido: ${o.orcamento}`);
  const limiteMin = o["limite-min"] === undefined ? 120 : Number(o["limite-min"]);
  if (!(limiteMin > 0)) return erroArg(`--limite-min inválido: ${o["limite-min"]}`);
  const inteiros = {};
  for (const f of ["cadeia", "teto-cadeia", "teto-achados"]) {
    inteiros[f] = inteiroNaoNegativo(o[f]);
    if (inteiros[f] === false) return erroArg(`--${f} inválido: ${o[f]}`);
  }
  let origem = null;
  if (o.origem !== undefined) {
    const oc = parseCard(o.origem === true ? "" : o.origem);
    if (!oc) return erroArg(`--origem inválido: ${o.origem} (esperava <owner>/<repo>#<n>)`);
    origem = `${oc.repoCompleto}#${oc.n}`;
  }

  const dir = pastaDeEstado(card);
  let est;
  try {
    est = carregarEstado(dir);
  } catch (e) {
    return erroArg(e.message);
  }
  if (vivo(est)) {
    console.log(JSON.stringify({ dir, pid: est.pid, retomada: true, vigia: comandoDoVigia(dir) }));
    return 0;
  }

  mkdirSync(dir, { recursive: true, mode: 0o700 });
  writeFileSync(join(dir, "entrega.txt"), entrega, { mode: 0o600 });
  const anterior = est || {};
  const unidades = (anterior.unidades || []).map((u) => {
    if (o.reabrir && u.resultado === "parada") return { ...u, resultado: null, motivo: null, caso: null };
    return u;
  });
  // Campos que este condutor não conhece (os de uma fase seguinte, `retomadas`) atravessam o reinício; só o
  // que é desta partida (`pid`, `batimento`, `terminal`, `fim`) recomeça.
  const { fim: _fim, ...herdado } = anterior;
  const novo = {
    ...herdado,
    versao: VERSAO,
    card: `${card.repoCompleto}#${card.n}`,
    workspace: resolve(o.workspace),
    checkout: resolve(o.checkout),
    base: o.base,
    paralelo,
    orcamentoPedido: orcamento ?? anterior.orcamentoPedido ?? null,
    // O que já foi reservado atravessa o reinício (E5): reiniciar não zera o orçamento.
    orcamento: anterior.orcamento || { teto: ORCAMENTO_PADRAO, reservado: 0, motivos: [] },
    limiteMin,
    spec: o.spec ? resolve(o.spec) : anterior.spec || null,
    pid: null,
    batimento: agora(),
    inicio: anterior.inicio || agora(),
    terminal: false,
    unidades,
    // Achado vira frente (#161): estado antigo lê com os padrões.
    cadeia: inteiros.cadeia ?? anterior.cadeia ?? 0,
    origem: origem ?? anterior.origem ?? null,
    tetoCadeia: inteiros["teto-cadeia"] ?? anterior.tetoCadeia ?? TETO_CADEIA_PADRAO,
    tetoAchados: inteiros["teto-achados"] ?? anterior.tetoAchados ?? TETO_ACHADOS_PADRAO,
    achados: anterior.achados || {},
  };
  // O estado vai para o disco antes do spawn: o filho o lê no construtor.
  salvarEstado(dir, novo);
  const log_ = openSync(join(dir, "frente.log"), "a");
  const filho = spawn(process.execPath, [ESTE_ARQUIVO, "conduzir", "--dir", dir], {
    detached: true,
    stdio: ["ignore", log_, log_],
  });
  novo.pid = filho.pid;
  salvarEstado(dir, novo);
  filho.unref();
  closeSync(log_);
  console.log(JSON.stringify({ dir, pid: filho.pid, retomada: false, vigia: comandoDoVigia(dir) }));
  return 0;
}

// O comando que a sessão orquestradora lança em segundo plano logo depois do `iniciar` (#175).
// A sessão roda essa string no Bash: cada caminho vai entre aspas simples, para espaço ou metacaractere no caminho
// da instalação ou no CLAUDE_CONFIG_DIR não quebrar o comando nem mudar o que ele faz.
const aspasShell = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;
const comandoDoVigia = (dir) => `node ${aspasShell(ESTE_ARQUIVO)} avisos --dir ${aspasShell(dir)} --seguir`;

// ── estado ──────────────────────────────────────────────────────────────────
// O orçamento da frente que um achado despachou (R7), lido do estado dela; sem frente ou ilegível → null.
function orcamentoDoAchado(chave, resultado) {
  if (resultado !== "despachada" && resultado !== "ja-conduzido") return null;
  const card = parseCard(chave);
  if (!card) return null;
  try {
    const o = carregarEstado(pastaDeEstado(card))?.orcamento;
    return o ? { reservado: o.reservado, teto: o.teto } : null;
  } catch {
    return null;
  }
}

const resumoDasUnidades = (est) =>
  (est.unidades || []).map((u) => ({ card: u.card, estacao: u.estacao, pr: u.pr ?? null, resultado: u.resultado ?? null, motivo: u.motivo ?? null, caso: u.caso ?? null }));
async function estadoCmd(o) {
  if (!o.dir || o.dir === true) return erroArg("falta --dir");
  const resumo = () => {
    const est = carregarEstado(o.dir);
    if (!est) throw new Error(`sem estado em ${o.dir}`);
    return est;
  };
  let est;
  try {
    est = resumo();
  } catch (e) {
    return erroArg(e.message);
  }
  if (o.esperar !== undefined) {
    const s = Math.min(Number(o.esperar) || 0, 540);
    const passo = Number(process.env.GM_FRENTE_ESPERA_MS) || 5000;
    const arq = join(o.dir, "estado.json");
    // O batimento reescreve o arquivo a cada 30 s: a assinatura é o conteúdo sem ele.
    const assinatura = () => {
      try {
        const { batimento, ...resto } = JSON.parse(readFileSync(arq, "utf8"));
        return JSON.stringify(resto);
      } catch {
        return null;
      }
    };
    const inicial = assinatura();
    const limite = agora() + s * 1000;
    while (!est.terminal && agora() < limite) {
      await dormir(Math.min(passo, Math.max(limite - agora(), 0)));
      if (assinatura() !== inicial) break;
    }
    try {
      est = resumo();
    } catch (e) {
      return erroArg(e.message);
    }
  }
  console.log(
    JSON.stringify({
      terminal: Boolean(est.terminal),
      condutor: vivo(est) ? "vivo" : "morto",
      orcamento: est.orcamento ? { reservado: est.orcamento.reservado, teto: est.orcamento.teto } : null,
      // `avisos` da unidade (#177) são as notas da herança do QA/painel; `avisos` do topo (#175) são os de parada.
      unidades: resumoDasUnidades(est).map((r, i) => {
        const u = est.unidades[i];
        return {
          ...r,
          travas: (u.travas || []).map((t) => ({ sessao: t.sessao, estacao: t.estacao, task: t.task ?? null, em: t.em, min: t.min, cpuS: t.cpuS })),
          avisos: u.avisos || [],
          voltas: u.voltas ?? 0,
        };
      }),
      cadeia: est.cadeia ?? 0,
      achados: Object.entries(est.achados || {}).map(([card, a]) => ({
        card,
        resultado: a.resultado,
        caso: a.caso ?? null,
        cadeia: a.cadeia ?? null,
        orcamento: orcamentoDoAchado(card, a.resultado),
      })),
      avisos: (est.avisos || []).map(({ id, unidade, caso, em, notificacao, sessao }) => ({ id, unidade, caso, em, notificacao, sessao })),
    }),
  );
  return 0;
}

// ── avisos (o vigia, #175) ──────────────────────────────────────────────────
// Reivindica antes de imprimir: só quem criou o `.entregue` imprime, e dois vigias da mesma frente nunca
// entregam o mesmo aviso duas vezes. Devolve quantos este processo entregou.
function entregarPendentes(dir) {
  let n = 0;
  for (const aviso of pendentes(dir)) {
    if (!marcarEntregue(dir, aviso.id).criado) continue;
    console.log(JSON.stringify({ aviso, texto: textoDoAviso(aviso) }));
    n++;
  }
  return n;
}

async function avisosCmd(o) {
  if (!o.dir || o.dir === true) return erroArg("falta --dir");
  let est;
  try {
    est = carregarEstado(o.dir);
  } catch (e) {
    return erroArg(e.message);
  }
  if (!est) return erroArg(`sem estado em ${o.dir}`);
  if (!o.seguir) {
    entregarPendentes(o.dir);
    return 0;
  }
  let prazoS = VIGIA_PRAZO_MAX_S;
  if (o.prazo !== undefined) {
    // `--prazo` sem valor chega como `true`, e `Number(true)` é 1: um vigia de 1 s relançado em laço.
    if (o.prazo === true) return erroArg("--prazo sem valor");
    prazoS = Number(o.prazo);
    if (!(prazoS > 0)) return erroArg(`--prazo inválido: ${o.prazo}`);
    prazoS = Math.min(prazoS, VIGIA_PRAZO_MAX_S);
  }
  const limite = agora() + prazoS * 1000;
  for (;;) {
    if (entregarPendentes(o.dir) > 0) return 0;
    try {
      est = carregarEstado(o.dir) || est;
    } catch {
      // estado no meio de uma troca: vale o último lido
    }
    if (est.terminal) {
      console.log(JSON.stringify({ terminal: true, unidades: resumoDasUnidades(est) }));
      return 0;
    }
    if (!vivo(est)) {
      console.log(JSON.stringify({ condutor: "morto" }));
      return 0;
    }
    if (agora() >= limite) {
      console.log(JSON.stringify({ prazo: true }));
      return 0;
    }
    await dormir(Math.min(AVISO_PASSO_VIGIA_MS, Math.max(limite - agora(), 0)));
  }
}

// ── conduzir ────────────────────────────────────────────────────────────────
// Semáforo simples, em memória: até `n` ao mesmo tempo. Só para o ship (um por repo); as sessões tomam
// vaga no semáforo global (`lib/vagas.mjs`).
class Semaforo {
  constructor(n) {
    this.livres = n;
    this.fila = [];
  }
  async adquirir() {
    if (this.livres > 0) {
      this.livres--;
      return;
    }
    await new Promise((r) => this.fila.push(r));
  }
  liberar() {
    const prox = this.fila.shift();
    if (prox) prox();
    else this.livres++;
  }
}

// Achado vira frente (#161): o caso de cada resultado que para algo, e onde o card do achado também ganha comentário.
const CASO_DO_ACHADO = Object.freeze({ s1: "a", "teto-cadeia": "d", "teto-achados": "d" });
const COMENTA_NO_ACHADO = new Set(["autor", "outro-board", "s1", "desligado", "teto-cadeia", "teto-achados"]);
// O `## Board` de um CLAUDE.md, do cabeçalho até o próximo `## `; sem a seção, null.
function secaoBoard(texto) {
  const i = texto.search(/^## Board[ \t]*$/m);
  if (i < 0) return null;
  const resto = texto.slice(texto.indexOf("\n", i) + 1 || texto.length);
  const j = resto.search(/^## /m);
  return j < 0 ? resto : resto.slice(0, j);
}
// O resultado de um `gm:achado-frente card=<chave> ` já comentado por autor com escrita (R5), ou null.
function resultadoRegistrado(comentarios, chave) {
  const re = new RegExp(`<!-- gm:achado-frente card=${chave.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} resultado=([a-z0-9-]+) -->`);
  for (const c of comentarios) {
    const m = re.exec(c.body);
    if (m) return m[1];
  }
  return null;
}
// `#<m>` para card do repo da frente; o de outro repo vai entre crases, para não virar referência cruzada lá.
const chaveCurta = (chave, repo) => {
  const c = parseCard(chave);
  return c && c.repoCompleto === repo ? `#${c.n}` : `\`${chave}\``;
};

class Condutor {
  constructor(dir) {
    this.dir = dir;
    this.est = carregarEstado(dir);
    if (!this.est) throw new Error(`sem estado em ${dir}`);
    this.card = parseCard(this.est.card);
    this.entrega = readFileSync(join(dir, "entrega.txt"), "utf8").trim();
    this.ship = new Semaforo(1);
    this.travas = [];
    this.projeto = this.lerProjeto();
    this.passosDir = process.env.ESTEIRA_PASSOS_DIR || PASSOS_PADRAO;
    this.vagas = null; // nasce em `prepararLimites`, no começo de `conduzir`
    this.semProgressoMs = SEM_PROGRESSO_PADRAO_MS;
    // Linha que a sessão relançada depois de uma trava recebe no argumento, por chave de trava.
    this.notasDeTrava = new Map();
  }

  // Teto de vagas e orçamento (E5). A config efetiva vem do `painel.mjs` da F1 (importado só aqui, para o
  // `iniciar` e o `estado` não o carregarem); config ilegível não derruba a frente: valem os padrões.
  async prepararLimites() {
    let painel = {};
    try {
      const { lerConfig } = await import(pathToFileURL(join(dirname(ESTE_ARQUIVO), "painel.mjs")).href);
      painel = lerConfig({ cwd: this.est.checkout, card: { dono: this.card.owner, repo: this.card.repo } }).painel || {};
    } catch (e) {
      log(`config efetiva ilegível (${e.message}); valem os padrões de teto e orçamento`);
    }
    const est = this.est;
    this.teto = est.paralelo ?? painel.teto_sessoes ?? paraleloDoClaudeMd(est.workspace) ?? TETO_PADRAO;
    est.orcamento ||= { teto: ORCAMENTO_PADRAO, reservado: 0, motivos: [] };
    est.orcamento.teto = est.orcamentoPedido ?? painel.orcamento_por_frente?.sessoes ?? ORCAMENTO_PADRAO;
    this.vagas = criarVagas({ env: process.env, teto: this.teto, esperaMs: VAGA_ESPERA_MS, passoMs: VAGA_PASSO_MS });
    // 0 desliga o vigia (vale só o limite de relógio); null ou ausente → 20 min.
    const env = Number(process.env.GM_FRENTE_SEM_PROGRESSO_MS);
    if (env > 0) this.semProgressoMs = env;
    else if (painel.sem_progresso_min === 0) {
      this.semProgressoMs = 0;
      log("vigia desligado pela config (painel.sem_progresso_min = 0); vale só o limite de relógio");
    } else this.semProgressoMs = painel.sem_progresso_min > 0 ? painel.sem_progresso_min * 60_000 : SEM_PROGRESSO_PADRAO_MS;
  }

  salvar() {
    this.est.batimento = agora();
    salvarEstado(this.dir, this.est);
  }

  // `## Board` do CLAUDE.md que governa o repo (o do repo, senão o do workspace): `- Project: number `N``.
  lerProjeto() {
    for (const base of [this.est.checkout, this.est.workspace]) {
      const arq = join(base, "CLAUDE.md");
      if (!existsSync(arq)) continue;
      const m = /^- Project:\s*number\s*`?(\d+)`?/m.exec(readFileSync(arq, "utf8"));
      if (m) return Number(m[1]);
    }
    return null;
  }

  // ─ spec ───────────────────────────────────────────────────────────────────
  // Ordem: --spec do estado; depois a linha `Specs` do CLAUDE.md de origin/<base> (#175, critério 4, pelo mesmo
  // `lib/lugar-specs.mjs` do passo especificar): declarada fora do checkout → só `<raiz>/<n>-*/spec.md`, e a spec
  // nunca vai para a branch; declarada dentro → a busca de sempre com o prefixo dela no lugar de `planning/`; sem a
  // linha → origin/<base> (git ls-tree), checkout/planning, <workspace>/planning.
  localizarSpec(n) {
    const { checkout, workspace, base } = this.est;
    const dePasta = (caminho) => ({ caminho, pasta: basename(dirname(caminho)) });
    if (this.est.spec && existsSync(this.est.spec)) return { ...dePasta(this.est.spec), planejamento: this.planejamentoDe(this.est.spec) };

    const lugar = (this.lugar = this.lerLugarDasSpecs());
    if (lugar.rel === null) {
      const fora = achar(lugar.raiz, n);
      return fora ? { ...dePasta(fora), planejamento: "workspace" } : null;
    }
    const rel = lugar.rel;
    const tree = git(checkout, "ls-tree", "-r", "--name-only", `origin/${base}`, ...(rel ? [`${rel}/`] : []));
    if (tree.status === 0) {
      const re = new RegExp(`^${escaparRe(comPrefixo(rel, ""))}${n}-[^/]+/spec\\.md$`);
      const achado = tree.stdout.split("\n").find((l) => re.test(l));
      if (achado) return { caminho: null, rel: achado, pasta: basename(dirname(achado)), planejamento: "repo" };
    }
    const emCheckout = achar(join(checkout, rel), n);
    if (emCheckout) return { ...dePasta(emCheckout), planejamento: "repo" };
    if (lugar.declarada) return null;
    const emWs = achar(join(workspace, "planning"), n);
    if (emWs) return { ...dePasta(emWs), planejamento: "workspace" };
    return null;
  }
  // `{ declarada, raiz, rel }`: `rel` é o prefixo (posix) da raiz dentro do checkout, `null` quando ela fica fora.
  // O CLAUDE.md do repo é o de origin/<base>, e não o do checkout principal (que pode estar noutra branch).
  lerLugarDasSpecs() {
    const { checkout, workspace, base } = this.est;
    const r = lugarDasSpecs({ repo: checkout, workspace, ref: `origin/${base}` });
    if (r.erro) throw new Parada(`Specs do CLAUDE.md sem resolução: ${r.erro}`, "c");
    if (!r.declarada) return { declarada: false, raiz: r.raiz, rel: "planning" };
    const co = resolve(checkout);
    const raiz = resolve(r.raiz);
    const dentro = raiz === co || raiz.startsWith(co + sep);
    return { declarada: true, raiz, rel: dentro ? relative(co, raiz).split(sep).join("/") : null };
  }
  // O prefixo das specs dentro do repo (`planning` sem a linha `Specs`), para quem copia, commita e lê na worktree.
  prefixoSpecs() {
    this.lugar ??= this.lerLugarDasSpecs();
    return this.lugar.rel ?? "planning";
  }
  // "repo" só para a cópia que o estacaoSpec deixa na pasta de estado e para o que mora no checkout; qualquer outro
  // caminho (um --spec fora do repo, a raiz declarada fora) é "workspace" e nunca passa pelo copiarSpec (P7).
  // Com a raiz declarada fora do checkout, nem a cópia em <dir>/spec (de uma rodada anterior à linha `Specs`) é
  // "repo": a spec dessa frente nunca vai para a branch (critério 4 do #175).
  planejamentoDe(caminho) {
    const sob = (raiz) => resolve(caminho).startsWith(resolve(raiz) + sep);
    if (sob(this.est.checkout)) return "repo";
    if (!sob(join(this.dir, "spec"))) return "workspace";
    this.lugar ??= this.lerLugarDasSpecs();
    return this.lugar.rel === null ? "workspace" : "repo";
  }

  // ─ unidades ───────────────────────────────────────────────────────────────
  comentarios(n) {
    const r = gh("api", `repos/${this.card.repoCompleto}/issues/${n}/comments`, "--paginate");
    if (r.status !== 0) throw new Error(`gh api comments #${n}: ${(r.stderr || r.stdout).trim()}`);
    return JSON.parse(r.stdout || "[]");
  }
  bloqueado(n) {
    const q = `{repository(owner:"${this.card.owner}",name:"${this.card.repo}"){issue(number:${n}){projectItems(first:20){nodes{project{number} fieldValueByName(name:"Bloqueado"){... on ProjectV2ItemFieldTextValue{text}}}}}}}`;
    const r = ghJson("api", "graphql", "-f", `query=${q}`);
    const nos = r?.data?.repository?.issue?.projectItems?.nodes || [];
    const doBoard = this.projeto === null ? nos : nos.filter((x) => x?.project?.number === this.projeto);
    return doBoard.map((x) => x?.fieldValueByName?.text || "").find((t) => t.trim()) || "";
  }

  // Lê o alvo: o card, se é épico (label `épico`) e quais são as sub-issues, e o pai (fase de um épico).
  lerContexto() {
    const n = this.card.n;
    const r = this.card.repoCompleto;
    const issue = ghJson("issue", "view", String(n), "--repo", r, "--json", "number,title,state,labels,body");
    const epico = (issue.labels || []).some((l) => /^[eé]pico$/i.test(l.name));
    const subs = epico ? ghJson("api", `repos/${r}/issues/${n}/sub_issues`).sort((a, b) => a.number - b.number) : [];
    let pai = null;
    if (!epico || subs.length === 0) {
      const p = gh("api", `repos/${r}/issues/${n}/parent`);
      if (p.status === 0) pai = JSON.parse(p.stdout).number;
    }
    return { epico: epico && subs.length > 0, subs, pai };
  }

  // Card com label épico e sub-issues → uma unidade por sub-issue aberta, promovida (gm:spec-ref) e sem
  // Bloqueado; as demais entram como `pulada` com o porquê. Card sem sub-issues → ele mesmo (se é fase
  // de um épico, com o pai e a fase dele).
  descobrirUnidades(ctx) {
    const n = this.card.n;
    const r = this.card.repoCompleto;
    const comRef = (card) => this.comentarios(card).find((c) => c.body.includes("<!-- gm:spec-ref -->"))?.body || null;
    if (!ctx.epico) {
      if (!ctx.pai) return [{ card: n, pai: null, fase: null, specRef: null }];
      const irmas = ghJson("api", `repos/${r}/issues/${ctx.pai}/sub_issues`).sort((a, b) => a.number - b.number);
      const idx = irmas.findIndex((x) => x.number === n);
      return [{ card: n, pai: ctx.pai, fase: idx >= 0 ? `f${idx + 1}` : null, specRef: comRef(n) }];
    }
    return ctx.subs.map((s, i) => {
      const u = { card: s.number, pai: n, fase: `f${i + 1}`, specRef: null };
      if (s.state !== "OPEN") return { ...u, pulada: "fechada" };
      const ref = comRef(s.number);
      if (!ref) return { ...u, pulada: "não promovida" };
      const bloq = this.bloqueado(s.number);
      if (bloq) return { ...u, pulada: `Bloqueado: ${bloq}` };
      return { ...u, specRef: ref };
    });
  }

  // Junta o que foi descoberto ao que já estava no estado (uma rodada anterior): concluida e parada
  // ficam; pulada é recalculada; o que é novo entra.
  atualizarUnidades(descobertas) {
    const porCard = new Map(this.est.unidades.map((u) => [u.card, u]));
    const lista = [];
    for (const d of descobertas) {
      const antiga = porCard.get(d.card);
      const base = antiga && antiga.resultado !== "pulada" ? antiga : { card: d.card, branch: null, worktree: null, estacao: null, resultado: null, motivo: null, pr: null, sessoes: [] };
      const u = { ...base, pai: d.pai, fase: d.fase, specRef: d.specRef };
      // Card fechado ou com Bloqueado depois de concluída/parada não apaga o resultado.
      if (d.pulada && (u.resultado === "concluida" || u.resultado === "parada")) {
        // fica como estava
      } else if (d.pulada) {
        u.resultado = "pulada";
        u.motivo = d.pulada;
        u.estacao = null;
      } else if (u.resultado === "pulada") {
        u.resultado = null;
        u.motivo = null;
      }
      lista.push(u);
    }
    for (const u of this.est.unidades) if (!lista.some((x) => x.card === u.card)) lista.push(u);
    this.est.unidades = lista;
    this.salvar();
  }

  // ─ trava por unidade ──────────────────────────────────────────────────────
  gitCommonDir() {
    const r = gitOk(this.est.checkout, "rev-parse", "--path-format=absolute", "--git-common-dir").trim();
    return r;
  }
  // mkdir atômico em <git-common-dir>/gm-frente/<n>.lock com o caminho da pasta de estado dentro.
  // Dono com batimento vivo → false (e o motivo); dono morto → toma.
  tomarTrava(n) {
    const pai = join(this.gitCommonDir(), "gm-frente");
    mkdirSync(pai, { recursive: true });
    const trava = join(pai, `${n}.lock`);
    for (let tentativa = 0; tentativa < 2; tentativa++) {
      try {
        mkdirSync(trava);
        writeFileSync(join(trava, "dono"), this.dir);
        this.travas.push(trava);
        return { ok: true };
      } catch (e) {
        if (e.code !== "EEXIST") throw e;
      }
      let dono = "";
      try {
        dono = readFileSync(join(trava, "dono"), "utf8").trim();
      } catch {}
      // Dono ainda não escrito (a janela entre o mkdir e o writeFile): trava recente é de alguém vivo.
      if (!dono) {
        let idade = Infinity;
        try {
          idade = agora() - statSync(trava).mtimeMs;
        } catch {}
        if (idade < BATIMENTO_VIVO_MS) return { ok: false, dono: "(trava sendo tomada)" };
        rmSync(trava, { recursive: true, force: true });
        continue;
      }
      if (dono === this.dir) {
        this.travas.push(trava);
        return { ok: true };
      }
      let estDono = null;
      try {
        estDono = carregarEstado(dono);
      } catch {}
      if (vivo(estDono)) return { ok: false, dono };
      rmSync(trava, { recursive: true, force: true });
    }
    return { ok: false, dono: "(trava que não se solta)" };
  }
  soltarTravas() {
    for (const t of this.travas) rmSync(t, { recursive: true, force: true });
    this.travas = [];
  }

  // ─ branch e worktree da unidade ───────────────────────────────────────────
  branchDaUnidade(u, spec) {
    if (u.specRef) {
      const m = /^Branch:\s*`?(\S+?)`?\s*$/m.exec(u.specRef);
      if (m && /^[\w.\/-]+$/.test(m[1])) return m[1]; // vai para dentro de GraphQL e de git: nada de aspas
    }
    const texto = spec?.caminho && existsSync(spec.caminho) ? readFileSync(spec.caminho, "utf8") : spec?.rel ? git(this.est.checkout, "show", `origin/${this.est.base}:${spec.rel}`).stdout : "";
    // Spec e ref remoto são texto de terceiro, e o nome vai para dentro de GraphQL e de git: só [\w./-].
    const valida = (b) => (b && /^[\w.\/-]+$/.test(b) ? b : null);
    const m = /Feature branch:\s*`?((?:feat|fix)\/[^\s`]+)`?/.exec(texto || "");
    if (m && !u.pai) return valida(m[1]);
    const rem = git(this.est.checkout, "ls-remote", "--heads", "origin", `feat/${u.card}-*`, `fix/${u.card}-*`);
    const lista = (rem.stdout || "").split("\n").map((l) => l.split("\t")[1]).filter(Boolean).map((r) => r.replace("refs/heads/", ""));
    if (lista.length === 1) return valida(lista[0]);
    return null;
  }
  worktreeDe(u, branch) {
    const slug = branch.replace(new RegExp(`^(feat|fix)/${u.card}-`), "").replace(/\//g, "-");
    return join(this.est.workspace, `${this.card.repo}-${u.card}-${slug}`);
  }

  async prepararWorktree(u, spec) {
    const { checkout, base } = this.est;
    const wt = u.worktree;
    gitOk(checkout, "fetch", "-q", "origin");
    git(checkout, "worktree", "prune"); // registrada com a pasta apagada: o `worktree add` recusaria
    const listada = gitOk(checkout, "worktree", "list", "--porcelain").split("\n").some((l) => l === `worktree ${wt}`);
    const remota = git(checkout, "rev-parse", "--verify", "-q", `refs/remotes/origin/${u.branch}`).status === 0;
    const local = git(checkout, "rev-parse", "--verify", "-q", `refs/heads/${u.branch}`).status === 0;
    if (listada && existsSync(wt)) {
      if (remota) {
        const adiante = git(wt, "merge-base", "--is-ancestor", "HEAD", `origin/${u.branch}`).status === 0;
        const igual = git(wt, "rev-parse", "HEAD").stdout === git(wt, "rev-parse", `origin/${u.branch}`).stdout;
        if (adiante && !igual) gitOk(wt, "merge", "-q", "--ff-only", `origin/${u.branch}`);
      }
    } else if (local) {
      gitOk(checkout, "worktree", "add", "-q", wt, u.branch);
    } else if (remota) {
      gitOk(checkout, "worktree", "add", "-q", "--track", "-b", u.branch, wt, `origin/${u.branch}`);
    } else {
      this.criarBranchRemota(u);
      gitOk(checkout, "fetch", "-q", "origin");
      if (git(checkout, "rev-parse", "--verify", "-q", `refs/remotes/origin/${u.branch}`).status === 0) {
        gitOk(checkout, "worktree", "add", "-q", "--track", "-b", u.branch, wt, `origin/${u.branch}`);
      } else {
        gitOk(checkout, "worktree", "add", "-q", "-b", u.branch, wt, `origin/${base}`);
      }
    }
    this.copiarSpec(u, spec);
    await this.proverAmbiente(u, wt);
  }

  // #175, critério 2: o `node_modules` de cada lockfile versionado, antes da sessão. Assíncrono (o batimento e as
  // outras unidades seguem durante uma instalação de minutos). O `detalhe` (pode levar stderr) fica no estado e
  // no log; o motivo da parada, que vai à notificação e ao card, leva só o `motivoCurto`.
  async proverAmbiente(u, wt) {
    const r = await proverDependencias({ wt, checkout: this.est.checkout, base: `origin/${this.est.base}`, env: process.env });
    u.ambiente = r;
    for (const i of r) if (i.acao !== "presente") log(`#${u.card} ambiente: ${i.pasta} ${i.acao}${i.detalhe ? ` ${i.detalhe}` : ""}`);
    const falha = r.find((i) => i.acao === "falhou");
    if (falha) {
      this.salvar();
      throw new Parada(`ambiente: ${falha.pasta}: ${falha.motivoCurto || "falhou"}`, "c");
    }
  }

  // createLinkedBranch a partir de origin/<base> (a mutação do passo `implementar`, `## Guarantee the branch`);
  // se falhar, quem chama cai em `git worktree add -b`.
  criarBranchRemota(u) {
    const { owner, repo } = this.card;
    const q1 = `{repository(owner:"${owner}",name:"${repo}"){id issue(number:${u.card}){id} ref(qualifiedName:"refs/heads/${this.est.base}"){target{oid}}}}`;
    const r1 = gh("api", "graphql", "-f", `query=${q1}`);
    if (r1.status !== 0) return log(`createLinkedBranch: leitura falhou (${r1.stderr.trim()}); sigo com git worktree add -b`);
    try {
      const d = JSON.parse(r1.stdout).data.repository;
      const q2 = `mutation{createLinkedBranch(input:{issueId:"${d.issue.id}",repositoryId:"${d.id}",oid:"${d.ref.target.oid}",name:"${u.branch}"}){linkedBranch{ref{name}}}}`;
      const r2 = gh("api", "graphql", "-f", `query=${q2}`);
      if (r2.status !== 0) log(`createLinkedBranch falhou (${r2.stderr.trim()}); sigo com git worktree add -b`);
    } catch (e) {
      log(`createLinkedBranch: resposta ilegível (${e.message}); sigo com git worktree add -b`);
    }
  }

  // Planning dentro do repo (`planning/` ou o prefixo da linha `Specs`) e a spec não está na branch → copia
  // spec.md e sensibilidade.json e commita.
  copiarSpec(u, spec) {
    if (!spec || spec.planejamento !== "repo") return;
    const wt = u.worktree;
    const relPasta = comPrefixo(this.prefixoSpecs(), spec.pasta);
    const destino = join(wt, relPasta);
    if (existsSync(join(destino, "spec.md"))) return;
    mkdirSync(destino, { recursive: true });
    if (spec.caminho) {
      for (const f of ["spec.md", "sensibilidade.json"]) {
        const de = join(dirname(spec.caminho), f);
        if (!existsSync(de)) continue;
        // copyFileSync segue link: um link plantado em planning/ levaria outro arquivo para a branch e o push.
        if (lstatSync(de).isSymbolicLink()) throw new Parada(`${de} é um link simbólico; a spec não é copiada para a branch`);
        copyFileSync(de, join(destino, f));
      }
    } else {
      gitOk(wt, "checkout", `origin/${this.est.base}`, "--", relPasta);
    }
    gitOk(wt, "add", "--", relPasta);
    const pai = u.pai ?? u.card;
    gitOk(wt, "commit", "-q", "-m", `docs(planning): spec do #${pai}`, "-m", `Card: #${u.card}`);
  }

  // ─ o laço ─────────────────────────────────────────────────────────────────
  async conduzir() {
    // Um condutor por frente: dois `iniciar` ao mesmo tempo, ou um batimento atrasado por um `gh` lento,
    // não podem pôr dois escritores no mesmo `estado.json`. A trava é de processo (PID e início).
    const soltarCondutor = tomarTravaDeProcesso(join(this.dir, "condutor.trava"));
    if (!soltarCondutor) {
      log(`outro condutor vivo já conduz ${this.dir}; este sai sem tocar no estado`);
      return;
    }
    try {
      await this.conduzirComTrava();
    } finally {
      soltarCondutor();
    }
  }

  async conduzirComTrava() {
    const est = this.est;
    est.pid = process.pid;
    est.terminal = false;
    this.avisosNoInicio = (est.avisos || []).length;
    this.salvar();
    const bateu = setInterval(() => {
      this.conferirEntregas(agora());
      this.salvar();
    }, BATIMENTO_RENOVA_MS);
    try {
      await this.prepararLimites();
      this.salvar();
      this.limparTextosVelhos();
      log(`condutor ${est.card} (pid ${process.pid}, teto ${this.teto}, orçamento ${est.orcamento.reservado}/${est.orcamento.teto})`);
      this.reduzirEncerradas();
      gitOk(est.checkout, "fetch", "-q", "origin");
      let ctx = this.lerContexto();
      const specN = () => (ctx.epico ? this.card.n : ctx.pai ?? this.card.n);
      // Linha `Specs` sem resolução (#175): a frente para na unidade raiz, com caso e aviso, e não vira erro do condutor.
      const acharSpec = () => {
        try {
          return this.localizarSpec(specN());
        } catch (e) {
          if (!(e instanceof Parada)) throw e;
          this.parar(this.unidadeRaiz(), e.message, e.caso);
          return false;
        }
      };
      let spec = acharSpec();
      if (spec === false) return;
      if (!spec) {
        // Estação 3: sem spec achada. A sessão do passo `especificar` roda numa worktree destacada à parte.
        if (!(await this.estacaoSpec())) return;
        ctx = this.lerContexto();
        spec = acharSpec();
        if (spec === false) return;
        if (!spec) {
          const onde = this.lugar?.declarada ? this.lugar.raiz : "planning/ do repo e do workspace";
          return this.parar(this.unidadeRaiz(), `o passo especificar fechou em PROXIMO mas não deixou ${specN()}-*/spec.md em ${onde}`);
        }
        if (ctx.epico) {
          const raiz = this.unidadeRaiz();
          raiz.resultado = "pulada";
          raiz.motivo = "épico fatiado em fases";
        }
      }
      if (spec.caminho) est.spec = spec.caminho;
      this.spec = spec;
      this.atualizarUnidades(this.descobrirUnidades(ctx));

      const ativas = est.unidades.filter((u) => !FINAIS.has(u.resultado));
      await Promise.all(ativas.map((u) => this.conduzirUnidade(u)));
    } catch (e) {
      log(`erro do condutor: ${e.stack || e.message}`);
      // Um erro do condutor é um aviso, não um por unidade (#175).
      const paradas = est.unidades.filter((u) => !FINAIS.has(u.resultado));
      for (const u of paradas) this.parar(u, `erro do condutor: ${e.message}`, null, { avisar: false });
      if (paradas.length) {
        this.avisar(paradas[0]);
        this.salvar();
      }
    } finally {
      clearInterval(bateu);
      await this.fim();
    }
  }

  // R9 (#113, #163): parada de unidade nunca sai sem caso. Sem caso — erro do condutor, guarda, sessão sem linha,
  // push que falhou — é `c`: o ambiente ou o condutor não seguem sozinhos. Toda parada avisa (#175).
  parar(u, motivo, caso = null, { avisar = true } = {}) {
    u.resultado = "parada";
    u.motivo = motivo;
    u.caso = caso ?? "c";
    log(`unidade #${u.card} parou em ${u.estacao || "—"} (caso ${u.caso}${caso ? "" : ", padrão"}): ${motivo}`);
    if (avisar) this.avisar(u);
    this.salvar();
  }

  // Grava o aviso da parada e chama o notificador do sistema (#175). Nunca lança: um aviso que falha não pode
  // derrubar a parada que ele relata; a falha fica no estado e no log.
  avisar(u) {
    const em = agora();
    this.est.avisos ||= [];
    try {
      const aviso = gravarAviso(this.dir, { card: this.est.card, unidade: u.card, estacao: u.estacao || "condutor", caso: u.caso, motivo: u.motivo, agora: em });
      const n = notificar(aviso);
      const notificacao = { ok: n.ok, via: n.via, em: n.em, ...(n.erro ? { erro: n.erro } : {}) };
      this.est.avisos.push({ id: aviso.id, unidade: u.card, caso: u.caso, em: aviso.em, notificacao, sessao: null });
      log(`aviso ${aviso.id}: notificação ${n.ok ? "ok" : `falhou: ${n.erro}`}`);
    } catch (e) {
      log(`erro do condutor: aviso de #${u.card} não gravado (${e.message})`);
      this.est.avisos.push({ id: null, unidade: u.card, caso: u.caso, em, erro: e.message, sessao: { erro: "aviso não gravado" } });
    }
  }

  // Confere quem recebeu cada aviso ainda em aberto: `<id>.entregue` → `sessao.entregue`; passou o prazo sem
  // ele → `sessao.erro`, e a parada sem aviso entregue vira erro do condutor, visível no estado e no log.
  conferirEntregas(agoraMs) {
    for (const a of this.est.avisos || []) {
      if (!a.id || a.sessao != null) continue;
      const e = entregaDoAviso(this.dir, a.id);
      if (e) a.sessao = { entregue: e.em };
      else if (agoraMs - a.em >= AVISO_ESPERA_MS) {
        // Fecha o arquivo também: um vigia de uma partida seguinte (`iniciar --reabrir`) não entrega parada vencida.
        // Disputa com um vigia que reivindicou ao mesmo tempo: nada se grava agora; a próxima volta lê quem ficou.
        try {
          if (marcarExpirado(this.dir, a.id, agoraMs).disputa) continue;
        } catch (err) {
          log(`erro do condutor: aviso ${a.id} não marcado como expirado (${err.message})`);
        }
        a.sessao = { erro: `nenhuma sessão recebeu o aviso em ${AVISO_ESPERA_MS / 1000} s` };
        log(`erro do condutor: aviso ${a.id} sem entrega na sessão`);
      }
    }
  }

  async conduzirUnidade(u) {
    try {
      const trava = this.tomarTrava(u.card);
      if (!trava.ok) {
        u.resultado = "pulada";
        u.motivo = `conduzida por ${trava.dono}`;
        this.salvar();
        return;
      }
      if (!u.branch) {
        u.branch = this.branchDaUnidade(u, this.spec);
        if (!u.branch) return this.parar(u, "branch da unidade não declarada");
        u.worktree = this.worktreeDe(u, u.branch);
      }
      await this.prepararWorktree(u, this.spec);
      this.salvar();
      await this.reconciliarRetomada(u);
      await this.avaliarUnidade(u);
    } catch (e) {
      this.parar(u, e instanceof Parada ? e.message : `erro: ${e.message}`, e instanceof Parada ? e.caso : null);
    }
  }

  // ─ sessão filha ──────────────────────────────────────────────────────────
  // Molde fixo: nada de freio, trailer nem suíte — isso mora no `## Modo despachado` das skills e no CLAUDE.md.
  // O passo vai pelo `lib/despacho.mjs` (marcador e arquivo do passo);
  // este bloco é o contexto do despacho, que vem depois do argumento.
  montarPrompt({ estacao, arg, u, cwd, branchTxt, spec, task }) {
    const fase = u.pai ? `, fase do épico #${u.pai}` : "";
    const linhas = [
      "Argumento do despacho (gerado pelo condutor; o card é o da primeira linha):",
      `- Card ${this.card.repoCompleto}#${u.card}${fase}. Spec: ${spec}.`,
      `- Onde trabalhar: ${cwd}, branch ${branchTxt}, base ${this.est.base}.${task ? ` Task: ${task} — só ela.` : ""}`,
      "- Outras sessões desta frente correm ao mesmo tempo em worktrees irmãs: não toque nelas nem no checkout principal.",
      `- Não há humano nesta sessão. ${this.entrega}`,
    ];
    return montarPromptDoPasso({
      passo: PASSO_DA_ESTACAO[estacao],
      card: `${this.card.repoCompleto}#${u.card}`,
      fase: u.fase ? u.fase.replace(/^f/, "") : 1,
      arg,
      contexto: linhas.join("\n"),
      passosDir: this.passosDir,
    });
  }

  caminhoSpec(u) {
    if (!this.spec) return "ainda não escrita (esta sessão a escreve)";
    return this.spec.planejamento === "repo" ? join(u.worktree, this.prefixoSpecs(), this.spec.pasta, "spec.md") : this.spec.caminho;
  }

  // Abre uma sessão filha e espera o fim. Devolve {tipo: "PROXIMO"|"PARADA"|"FIM"|"erro", motivo, linha, caso?}.
  // `via`: "ship" segura também o semáforo do passo entregar (um por repo). Ordem, para a retomada (task 6) ter
  // o que reconciliar: orçamento gravado → vaga → intenção gravada → spawn → PID gravado e a vaga passa
  // ao PID da filha (E2), para continuar ocupada se o condutor cair com a filha viva.
  // A varredura de achados (#161) roda depois, com a vaga e o semáforo do ship já soltos, só no card da unidade.
  async sessao(u, opts) {
    const r = await this.sessaoUma(u, opts);
    this.varrerAchados([u.card]);
    return r;
  }

  async sessaoUma(u, { estacao, arg, cwd, branchTxt, task, taskId, via }) {
    const prefixo = `${u.card}-${estacao}${taskId ? `-t${taskId}` : ""}`;
    const k = u.sessoes.filter((x) => x.id.startsWith(`${prefixo}-`) && /^\d+$/.test(x.id.slice(prefixo.length + 1))).length + 1;
    const id = `${prefixo}-${k}`;
    const { prompt } = this.montarPrompt({ estacao, arg, u, cwd, branchTxt, spec: this.caminhoSpec(u), task });
    const arqPrompt = join(this.dir, `prompt-${id}.txt`);
    writeFileSync(arqPrompt, prompt, { mode: 0o600 });

    if (via === "ship") await this.ship.adquirir();
    let soltar = null;
    try {
      const orc = reservarOrcamentoGravando(this.dir, this.est, id);
      if (!orc.ok) return { tipo: "PARADA", caso: orc.parada.caso, motivo: orc.parada.motivo, orcamento: true };
      try {
        soltar = await this.vagas.reservar(id);
      } catch (e) {
        // Sem vaga, nada foi disparado: a unidade do orçamento volta (E5 conta sessão, não tentativa de vaga).
        devolverOrcamento(this.est, `${id}: ${e.message}`);
        this.salvar();
        throw e;
      }
      const arqSaida = join(this.dir, `saida-${id}.json`);
      const arqErro = join(this.dir, `erro-${id}.txt`);
      const reg = registrarIntencao(u, { id, estacao, task: taskId ?? null, prompt: arqPrompt, saida: arqSaida, erro: arqErro, agora: agora() });
      // Onde a sessão rodou: a emenda de uma task sabe se veio da worktree da unidade ou de uma `-t<id>`.
      reg.cwd = cwd;
      this.salvar();
      const saida = openSync(arqSaida, "w", 0o600);
      const erro = openSync(arqErro, "w", 0o600);
      const filho = spawn("claude", argsClaude({ prompt, addDir: this.dir }), { cwd, detached: true, stdio: ["ignore", saida, erro] });
      closeSync(saida);
      closeSync(erro);
      queda("pid", estacao);
      if (filho.pid !== undefined) {
        registrarPid(u, id, filho.pid, inicioDoProcesso(filho.pid));
        soltar.trocarPid(filho.pid);
      }
      this.salvar();
      log(`#${u.card} abriu ${id} (pid ${filho.pid}, vaga ${soltar.vaga}, passo ${PASSO_DA_ESTACAO[estacao]}): ${arg}`);

      const limiteMs = this.est.limiteMin * 60 * 1000;
      let estourou = false;
      let falhou = null;
      const terminou = new Promise((resolver) => {
        filho.on("exit", resolver);
        filho.on("error", (e) => {
          falhou = e;
          resolver();
        });
      });
      let segundo = null;
      const timer = setTimeout(() => {
        estourou = true;
        matarGrupo(filho.pid, "SIGTERM");
        segundo = setTimeout(() => matarGrupo(filho.pid, "SIGKILL"), MATAR_ESPERA_MS);
      }, limiteMs);
      const vigia = filho.pid === undefined ? null : this.vigiarSessao(filho.pid, [arqSaida, arqErro]);
      await terminou;
      clearTimeout(timer);
      if (segundo) clearTimeout(segundo);
      const travou = vigia ? await vigia.encerrar() : null;
      reg.fim = agora();
      this.salvar();
      if (travou) {
        this.reduzirSaida(id, { truncar: true });
        return this.resultadoDeTrava({ id, estacao, task: taskId ?? null, cwd, ...travou });
      }
      if (falhou) {
        // O `claude` não abriu (ENOENT, EACCES): a sessão não existiu, e a unidade do orçamento volta.
        if (filho.pid === undefined) {
          devolverOrcamento(this.est, `${id}: claude não abriu (${falhou.code || falhou.message})`);
          this.salvar();
        }
        return { tipo: "erro", motivo: `não consegui abrir o claude (${falhou.code || falhou.message})` };
      }
      if (estourou) {
        this.reduzirSaida(id, { truncar: true });
        return { tipo: "erro", motivo: `sessão excedeu ${this.est.limiteMin} min` };
      }
      const res = this.julgar(id);
      this.reduzirSaida(id);
      return { ...res, cwd };
    } finally {
      if (soltar) soltar();
      if (via === "ship") this.ship.liberar();
    }
  }

  // Julgamento pela saída, nunca pelo código de saída (uma sessão adotada na retomada não é filha deste condutor).
  julgar(id) {
    const arq = join(this.dir, `saida-${id}.json`);
    return julgarSaida(existsSync(arq) ? readFileSync(arq, "utf8") : null);
  }

  // Retomada: sessão sem `fim` no estado (task 6). Intenção sem PID (o condutor caiu entre lançar a filha e
  // gravar o PID): antes de relançar, procura a filha pela saída e pelo prompt gravados; achada, o PID é
  // gravado e ela é adotada como qualquer viva. Viva: espera (até o limite contado do `inicio`), segurando
  // uma vaga — a que já tem o PID dela, ou uma nova passada a ela —, sem gastar orçamento (a reserva foi
  // feita antes do disparo). Terminada, julga pela saída; sem saída, a sessão se perdeu, e a avaliação
  // segue pelos artefatos (e relança a estação, se for o caso).
  async adotar(u, filtro = () => true) {
    for (const s of u.sessoes.filter((x) => !x.fim && filtro(x))) {
      if (s.pid == null) {
        if (!existsSync("/proc")) {
          // Sem /proc não há como achar a filha: relançar abriria uma segunda sessão na mesma worktree.
          return { tipo: "PARADA", motivo: `${s.id}: o condutor caiu entre lançar a sessão e gravar o PID, e sem /proc não sei se ela segue viva; confira os processos \`claude\` e retome` };
        }
        const achada = procurarFilha(s);
        if (achada) {
          registrarPid(u, s.id, achada, inicioDoProcesso(achada));
          this.salvar();
          log(`#${u.card} ${s.id}: intenção sem PID; a filha está viva (pid ${achada}) e é adotada, não relançada`);
        } else {
          log(`#${u.card} ${s.id}: intenção sem PID e nenhuma filha viva com a saída ou o prompt dela`);
        }
      }
      const viva = () => processoVivo(s.pid, s.pidInicio ?? null);
      const vaga = viva() ? await this.vagaDaAdotada(u, s) : null;
      const limite = s.inicio + this.est.limiteMin * 60 * 1000;
      let estourou = false;
      // O vigia também olha a adotada: a sessão que travou antes da queda do condutor não espera o limite de relógio.
      const vigia = viva() && s.pid != null ? this.vigiarSessao(s.pid, [join(this.dir, `saida-${s.id}.json`), join(this.dir, `erro-${s.id}.txt`)]) : null;
      let travou = null;
      try {
        while (viva()) {
          if (vigia?.travou()) break;
          if (agora() > limite) {
            estourou = true;
            matarGrupo(s.pid, "SIGTERM");
            await dormir(1000);
            if (viva()) matarGrupo(s.pid, "SIGKILL");
            break;
          }
          await dormir(500);
        }
        if (vigia) travou = await vigia.encerrar();
      } finally {
        if (vaga) vaga();
      }
      s.fim = agora();
      this.salvar();
      if (travou) {
        this.reduzirSaida(s.id, { truncar: true });
        return this.resultadoDeTrava({ id: s.id, estacao: s.estacao, task: s.task ?? null, ...travou, cwd: travou.cwd ?? s.cwd ?? null });
      }
      if (estourou) {
        this.reduzirSaida(s.id, { truncar: true });
        return { tipo: "erro", motivo: `sessão excedeu ${this.est.limiteMin} min` };
      }
      const arq = join(this.dir, `saida-${s.id}.json`);
      // Com `stream-json` o arquivo cresce antes do fim: vale só a saída que já traz o resultado.
      if (existsSync(arq) && temResultado(readFileSync(arq, "utf8"))) {
        const res = this.julgar(s.id);
        this.reduzirSaida(s.id);
        return { ...res, cwd: s.cwd ?? null };
      }
    }
    return null;
  }

  // ─ vigia de sessão sem progresso (#177) ──────────────────────────────────────
  // Liga o vigia num processo de sessão. Na trava, monta o conjunto (a árvore que a CPU mede), manda SIGTERM e,
  // 30 s depois, SIGKILL. `encerrar()`, chamado depois do `exit` do líder, desliga o vigia e, se travou, espera
  // nenhum processo do conjunto seguir vivo (até 35 s da trava); devolve null ou {min, cpuS, cwd, sobrou}.
  vigiarSessao(pid, arquivos) {
    let info = null;
    let conjunto = null;
    let segundo = null;
    let cwd = null;
    const v = vigiar({
      pid,
      arquivos,
      semProgressoMs: this.semProgressoMs,
      aoTravar: (x) => {
        try {
          cwd = readlinkSync(`/proc/${pid}/cwd`);
        } catch {}
        info = { ...x, em: agora() };
        conjunto = conjuntoDe(pid);
        matarConjunto(conjunto, "SIGTERM");
        segundo = setTimeout(() => matarConjunto(conjunto, "SIGKILL"), MATAR_ESPERA_MS);
      },
    });
    return {
      travou: () => info !== null,
      encerrar: async () => {
        v.parar();
        if (!info) return null;
        let sobrou = vivosDoConjunto(conjunto).length > 0;
        while (sobrou && agora() < info.em + MORTO_ESPERA_MS) {
          await dormir(250);
          sobrou = vivosDoConjunto(conjunto).length > 0;
        }
        if (segundo) clearTimeout(segundo);
        return { min: info.min, cpuS: info.cpuS, cwd, sobrou };
      },
    };
  }

  resultadoDeTrava({ id, estacao, task, cwd, min, cpuS, sobrou }) {
    const cpu = Math.round(cpuS * 100) / 100;
    return {
      tipo: "erro",
      motivo: `sessão sem progresso por ${min} min (sem saída nova; CPU da árvore ${cpu} s)`,
      trava: true,
      id, estacao, task, cwd, min, cpuS: cpu, sobrou,
    };
  }

  // Invólucro de toda sessão nova: só depois que `sessao()` voltou (o `finally` dela já soltou a vaga e o semáforo
  // do ship, que não é reentrante) olha a trava. Primeira trava da chave → relança a mesma estação (nova vaga,
  // semáforo e orçamento); segunda → PARADA caso=c, que o chamador leva ao `parar()`.
  async sessaoVigiada(u, opts) {
    let anterior = null;
    for (;;) {
      const chave = chaveDeTrava(opts.estacao, opts.taskId ?? null, opts.volta);
      const nota = this.notasDeTrava.get(chave);
      this.notasDeTrava.delete(chave);
      const res = await this.sessao(u, nota ? { ...opts, arg: `${opts.arg}\n\n${nota}` } : opts);
      if (anterior && res.orcamento) return { ...res, motivo: `trava de ${anterior} e ${res.motivo}` };
      const t = this.tratarTrava(u, res, opts);
      if (!t.relancar) return t.res;
      anterior = res.id;
    }
  }

  // Registra a trava em `u.travas` e no `frente.log`. Devolve {res} (o que o chamador trata) ou {relancar: true}.
  // Uma sessão adotada que travou relança pelo caminho de sempre (a avaliação pelos artefatos), com a mesma chave.
  tratarTrava(u, res, { volta } = {}) {
    if (!res?.trava) return { res };
    const chave = chaveDeTrava(res.estacao, res.task, volta);
    u.travas ||= [];
    const anteriores = u.travas.filter((t) => t.chave === chave);
    const registro = { sessao: res.id, estacao: res.estacao, task: res.task ?? null, chave, em: agora(), min: res.min, cpuS: res.cpuS };
    let sujo = null;
    if (res.sobrou) registro.sobrou = true;
    else if (res.cwd) {
      sujo = this.depoisDaTrava(res.cwd);
      registro.sujo = sujo;
    }
    u.travas.push(registro);
    const primeira = anteriores.length === 0 && !res.sobrou;
    log(`#${u.card} trava: ${res.id} sem progresso por ${res.min} min; ${primeira ? "relançando" : res.sobrou ? "processos da sessão seguem vivos depois do SIGKILL, parando" : "segunda trava, parando"}`);
    this.salvar();
    if (!primeira) {
      const motivo = res.sobrou
        ? `sessão ${res.estacao} sem progresso por ${res.min} min e processos dela seguem vivos depois do SIGKILL (${res.id})`
        : `sessão ${res.estacao} sem progresso por ${res.min} min duas vezes (${anteriores[0].sessao}, ${res.id})`;
      return { res: { tipo: "PARADA", caso: "c", motivo } };
    }
    if (sujo?.length) this.notasDeTrava.set(chave, notaDeSujo(sujo));
    return { relancar: true };
  }

  // Depois da trava, com o conjunto morto: o `git status` da worktree (no máximo 50 linhas) e o `index.lock` que
  // sobrou removido. As alterações não commitadas ficam (stash não: a pilha é compartilhada entre worktrees).
  depoisDaTrava(cwd) {
    const st = git(cwd, "status", "--porcelain");
    const sujo = st.status === 0 ? st.stdout.split("\n").filter(Boolean).slice(0, 50) : [];
    const gd = git(cwd, "rev-parse", "--absolute-git-dir");
    if (gd.status === 0) {
      const lock = join(gd.stdout.trim(), "index.lock");
      if (existsSync(lock)) {
        rmSync(lock, { force: true });
        log(`index.lock que a sessão travada deixou em ${cwd} removido`);
      }
    }
    return sujo;
  }

  // Depois de julgada, a saída fica só com a linha `result` (temporário na mesma pasta e `rename`, para uma queda no
  // meio não deixar arquivo sem resultado); sem resultado, ou `truncar`, fica vazia. O `erro-*` é truncado.
  reduzirSaida(id, { truncar = false } = {}) {
    const err = join(this.dir, `erro-${id}.txt`);
    try {
      if (existsSync(err)) truncateSync(err, 0);
    } catch {}
    const arq = join(this.dir, `saida-${id}.json`);
    if (!existsSync(arq)) return;
    let linha = null;
    if (!truncar) {
      try {
        linha = linhaResultado(readFileSync(arq, "utf8"));
      } catch {}
    }
    const tmp = join(this.dir, `.saida-${id}.${process.pid}.tmp`);
    try {
      writeFileSync(tmp, linha ? `${linha}\n` : "", { mode: 0o600 });
      renameSync(tmp, arq);
    } catch (e) {
      log(`não consegui reduzir ${arq}: ${e.message}`);
      rmSync(tmp, { force: true });
    }
  }

  // Ao subir: reduz a saída e trunca o erro de toda sessão encerrada da pasta da frente (as abertas são do `adotar`).
  reduzirEncerradas() {
    const abertas = new Set(this.est.unidades.flatMap((u) => (u.sessoes || []).filter((x) => !x.fim).map((x) => x.id)));
    const ids = new Set();
    for (const n of readdirSync(this.dir)) {
      const m = /^(?:saida-(.+)\.json|erro-(.+)\.txt)$/.exec(n);
      const id = m && (m[1] ?? m[2]);
      if (id && !abertas.has(id)) ids.add(id);
    }
    for (const id of ids) this.reduzirSaida(id);
    if (ids.size) log(`saídas reduzidas ao resultado ao subir: ${ids.size} sessão(ões) encerrada(s)`);
  }

  // A filha adotada segue ocupando vaga: se nenhuma vaga tem o PID dela (o condutor caiu antes de passá-la),
  // toma uma e a passa ao PID da filha (E2). Devolve a função que solta, ou null se a vaga dela já existe.
  async vagaDaAdotada(u, s) {
    const dir = pastaDeVagas(process.env);
    const dela = existsSync(dir) && readdirSync(dir).filter((n) => /^\d+$/.test(n)).some((n) => {
      try {
        return Number(readFileSync(join(dir, n), "utf8").trim().split(/\s+/)[0]) === s.pid;
      } catch {
        return false;
      }
    });
    if (dela) return null;
    const soltar = await this.vagas.reservar(`${s.id}-adotada`);
    soltar.trocarPid(s.pid);
    log(`#${u.card} ${s.id}: filha adotada (pid ${s.pid}) passa a ocupar a vaga ${soltar.vaga}`);
    return soltar;
  }

  // ─ retomada (task 6) ───────────────────────────────────────────────────────
  // Uma vez por unidade, antes da avaliação: registra a classe de cada sessão em aberto (quem decide cada
  // uma é o `adotar`, na estação dela), os pareceres já gravados para a branch e as branches de task de uma
  // onda que caiu no meio. Nada aqui apaga worktree suja nem refaz merge.
  async reconciliarRetomada(u) {
    this.matarOrfaosDoPainel(u);
    const abertas = reconciliar({ unidades: [u] }, { pidVivo: processoVivo, temSaida: (s) => temSaida(s) });
    if (abertas.length > 0) {
      log(`#${u.card} retomada: ${abertas.map((x) => `${x.sessao.id} ${x.classe}`).join(", ")}`);
      (this.est.retomadas ||= []).push({ em: agora(), card: u.card, sessoes: abertas.map((x) => ({ id: x.sessao.id, classe: x.classe })) });
      this.salvar();
    }
    await this.reconciliarPareceres(u);
    this.reconciliarTasks(u);
  }

  // Pareceres já gravados em `<git-common-dir>/esteira/pareceres/` cujo `head_revisado` está na branch da
  // unidade: ficam no estado (`u.rodadas`), para a reta final (task 7) não rodar de novo o painel de um head
  // que já tem rodada. Rodada ilegível é ignorada aqui (o portão é quem julga parecer).
  async reconciliarPareceres(u) {
    let painel;
    try {
      painel = await import(pathToFileURL(join(dirname(ESTE_ARQUIVO), "painel.mjs")).href);
    } catch {
      return;
    }
    let base;
    try {
      base = painel.pastaDePareceres(u.worktree);
    } catch {
      return;
    }
    if (!existsSync(base)) return;
    const head = git(u.worktree, "rev-parse", "HEAD").stdout.trim();
    const rodadas = [];
    for (const rodada of readdirSync(base).sort()) {
      let pareceres;
      try {
        pareceres = painel.lerRodada(join(base, rodada));
      } catch {
        continue;
      }
      const revisado = pareceres.map((p) => p.head_revisado).find(Boolean);
      if (!revisado || git(u.worktree, "merge-base", "--is-ancestor", revisado, "HEAD").status !== 0) continue;
      rodadas.push({
        rodada, etapa: pareceres[0]?.etapa ?? null, head: revisado, atual: revisado === head,
        papeis: Object.fromEntries(pareceres.map((p) => [p.papel, p.estado])),
      });
    }
    const antes = JSON.stringify(u.rodadas || []);
    u.rodadas = rodadas;
    if (JSON.stringify(rodadas) !== antes) {
      log(`#${u.card} retomada: ${rodadas.length} rodada(s) de parecer já gravada(s) na branch${rodadas.some((r) => r.atual) ? ", uma no head atual" : ""}`);
      this.salvar();
    }
  }

  // Branches `<branch>-t<id>` de uma onda paralela que o condutor deixou no meio:
  //  - já integrada (o ✅ da task está no HEAD da unidade e a branch é ancestral dele): não reabre nem
  //    remerge; worktree limpa sai (`worktree remove` sem `--force`, `branch -d`), suja fica e é listada;
  //  - ✅ na ponta da branch dela e ainda não juntada: junta agora, como a onda faria;
  //  - o resto (task em andamento): fica para a onda retomar.
  // Depois, push e checkbox das juntadas (o condutor pode ter caído antes deles; os dois são idempotentes).
  reconciliarTasks(u) {
    const dirTasks = this.pastaTasks(u);
    const tasks = existsSync(dirTasks) ? lerPasta(dirTasks) : [];
    if (tasks.length === 0) return;
    const prefixo = `${u.branch}-t`;
    const branches = git(this.est.checkout, "for-each-ref", "--format=%(refname:short)", `refs/heads/${prefixo}*`).stdout.split("\n").filter(Boolean);
    if (branches.length === 0 && !(u.worktreesSujas || []).length) return;
    git(this.est.checkout, "worktree", "prune");
    const plano = validarOndas(tasks);
    const juntadas = [];
    const sujas = [];
    for (const branch of branches) {
      const id = branch.slice(prefixo.length);
      const t = tasks.find((x) => x.id === id);
      if (!t) continue;
      // Sessão da task ainda em aberto (viva, ou intenção sem PID): quem resolve é o `adotar`, na onda.
      if (u.sessoes.some((x) => x.task === id && !x.fim && (x.pid == null || processoVivo(x.pid, x.pidInicio ?? null)))) continue;
      const cwd = `${u.worktree}-t${id}`;
      const integrada = this.taskFechada(u, t.arquivo) && git(u.worktree, "merge-base", "--is-ancestor", branch, "HEAD").status === 0;
      if (!integrada) {
        if (!this.taskFechada(u, t.arquivo, branch)) continue;
        const k = plano.ok ? plano.ondas.findIndex((o) => o.includes(id)) + 1 : 0;
        const erro = this.juntarTask(u, t, branch, k);
        if (erro) {
          log(`#${u.card} retomada: ${erro}; a task ${id} fica para a onda`);
          continue;
        }
        log(`#${u.card} retomada: task ${id} estava ✅ na ${branch} e foi juntada agora`);
      } else {
        log(`#${u.card} retomada: task ${id} já integrada na ${u.branch}; não reabro nem remerjo`);
      }
      juntadas.push(t);
      const suja = this.limparWorktreeDeTask(u, cwd, branch);
      if (suja) sujas.push(suja);
    }
    u.worktreesSujas = [...new Set([...(u.worktreesSujas || []).filter((w) => existsSync(w)), ...sujas])];
    this.salvar();
    const erroPush = this.depoisDaOnda(u, juntadas);
    if (erroPush) log(`#${u.card} retomada: ${erroPush}`);
  }

  // Junta a branch da task na da unidade (--no-ff). Devolve null, ou o motivo (o merge foi abortado).
  juntarTask(u, t, branch, k) {
    const m = git(u.worktree, "merge", "--no-ff", "--no-edit", "-m", `merge: task ${t.id} da onda ${k}`, "-m", `Card: #${u.card}`, branch);
    if (m.status === 0) return null;
    const arquivos = git(u.worktree, "diff", "--name-only", "--diff-filter=U").stdout.trim().split("\n").filter(Boolean).join(", ");
    git(u.worktree, "merge", "--abort");
    return `conflito ao juntar a task ${t.id}: ${arquivos || (m.stderr || m.stdout).trim().split("\n")[0]}`;
  }

  // Worktree de task já juntada: limpa sai pelo caminho que o `## Modo despachado` autoriza (`git worktree
  // remove` sem `--force`, `git branch -d`); suja é preservada e listada. Devolve o caminho se ficou suja.
  limparWorktreeDeTask(u, cwd, branch) {
    if (existsSync(cwd)) {
      const status = git(cwd, "status", "--porcelain");
      if (status.status === 0 && status.stdout.trim() !== "") {
        log(`#${u.card} worktree ${cwd} está suja (${status.stdout.trim().split("\n").length} arquivo(s)); preservada, não apago`);
        return cwd;
      }
      const rm = git(this.est.checkout, "worktree", "remove", cwd);
      if (rm.status !== 0) {
        log(`worktree ${cwd} não saiu (${rm.stderr.trim()}); fica`);
        return null;
      }
    }
    git(u.worktree, "branch", "-d", branch);
    return null;
  }

  // PROXIMO segue; PARADA e erro param a unidade, a não ser que a PR já esteja mergeada (o passo entregar --merge
  // fecha em PARADA depois do merge, e o `entregar --merge` em FIM: aí a unidade está concluída). FIM sem PR
  // mergeada segue a avaliação, que decide pelos artefatos (as guardas de cada estação limitam o laço).
  tratar(u, res) {
    if (res.tipo === "PROXIMO") return false;
    const pr = this.buscarPr(u);
    if (pr?.state === "MERGED") {
      this.concluir(u, pr);
      return true;
    }
    if (res.tipo === "FIM") return false;
    this.parar(u, res.motivo, res.caso ?? null);
    return true;
  }
  concluir(u, pr) {
    u.pr = pr.number;
    u.estacao = "concluida";
    u.resultado = "concluida";
    u.motivo = null;
    u.caso = null;
    log(`unidade #${u.card} concluída (PR #${pr.number} mergeada)`);
    this.salvar();
    this.limparTextosDaUnidade(u.card);
    this.resumirFinal(u, pr);
  }

  buscarPr(u) {
    const lista = ghJson("pr", "list", "--repo", this.card.repoCompleto, "--head", u.branch, "--state", "all", "--json", "number,state,url,mergedAt") || [];
    const pr = lista.find((p) => p.state === "MERGED") || lista.find((p) => p.state === "OPEN") || null;
    if (pr) u.pr = pr.number;
    return pr;
  }

  // Espera de CI: quem espera é o condutor, nunca uma sessão filha.
  async esperarCi(u, pr) {
    const passo = Number(process.env.GM_FRENTE_CI_POLL_MS) || 60_000;
    const teto = Number(process.env.GM_FRENTE_CI_MAX_MS) || 60 * 60_000;
    const inicio = agora();
    for (;;) {
      const r = gh("pr", "checks", String(pr.number), "--repo", this.card.repoCompleto, "--json", "bucket");
      let buckets = null;
      try {
        buckets = JSON.parse(r.stdout).map((b) => b.bucket);
      } catch {}
      if (buckets === null) {
        log(`#${u.card} sem leitura dos checks da PR #${pr.number} (${(r.stderr || "").trim().slice(0, 80)}); abro o --merge mesmo assim`);
        return;
      }
      if (!buckets.includes("pending")) return;
      if (agora() - inicio > teto) {
        log(`#${u.card} CI ainda pendente depois de ${Math.round(teto / 60000)} min; abro o --merge mesmo assim`);
        return;
      }
      u.estacao = "espera-ci";
      this.salvar();
      await dormir(passo);
    }
  }

  // ─ tasks da unidade ───────────────────────────────────────────────────────
  pastaTasks(u) {
    const base = this.spec.planejamento === "repo" ? join(u.worktree, this.prefixoSpecs(), this.spec.pasta) : dirname(this.spec.caminho);
    const candidatas = u.fase ? [join(base, "tasks", u.fase), join(base, "tasks")] : [join(base, "tasks")];
    const tem = (d) => existsSync(d) && readdirSync(d).some((n) => /^\d+[a-z]*-.*\.md$/.test(n));
    return candidatas.find(tem) || candidatas[0];
  }
  argTask(u, arquivo) {
    return this.spec.planejamento === "repo" ? relative(u.worktree, arquivo).split(sep).join("/") : arquivo;
  }
  pastaDePlanning() {
    return this.spec.pasta;
  }

  // ─ a avaliação ────────────────────────────────────────────────────────────
  // Estações, de cima para baixo a cada volta; a primeira que casa vale. Retomar é avaliar de novo.
  async avaliarUnidade(u) {
    const pasta = this.pastaDePlanning();
    // `volta` conta as voltas do `entregar` para o `implementar` e fica no estado (`u.voltas`): o teto vale também
    // depois de uma retomada.
    const guardas = { plan: 0, ship: 0, merge: 0, qa: 0, painel: 0, volta: u.voltas ?? 0 };
    const sessaoDe = (estacao, arg, extra = {}) =>
      this.sessaoVigiada(u, { estacao, arg, cwd: u.worktree, branchTxt: u.branch, volta: guardas.volta ?? 0, ...extra });
    // Adotada que travou: a primeira trava da chave segue pela avaliação (que relança a estação); a segunda para.
    const adotarVigiada = async (filtro) => {
      const a = await this.adotar(u, filtro);
      const t = this.tratarTrava(u, a, { volta: guardas.volta ?? 0 });
      return t.relancar ? null : t.res;
    };
    // Quem pode ter escrito o `gm:ata` que o `gm:resumo` aponta (os mesmos autores do portão e do `ata.mjs`).
    this.autoresAta ||= autoresPermitidos((await this.configDoRepo(u)).autores, this.card.owner);
    for (;;) {
      // Sessões de task são adotadas por task, dentro da onda; as demais, aqui. A de QA, à parte: fechada sem
      // PARADA, ela vale para o head em que foi aberta (`u.qaPendente`) e não roda de novo.
      const qaAdotada = await adotarVigiada((x) => x.estacao === "qa");
      if (qaAdotada) {
        if (qaAdotada.tipo === "PARADA" || qaAdotada.tipo === "erro") return this.parar(u, `qa: ${qaAdotada.motivo}`, qaAdotada.caso ?? null);
        if (u.qaPendente) u.qa = { head: u.qaPendente, linha: qaAdotada.linha ?? null, em: agora() };
        this.salvar();
      }
      const adotada = await adotarVigiada((x) => x.estacao !== "implement" && x.estacao !== "qa");
      if (adotada && this.tratar(u, adotada)) return;

      // 1 e 2: a PR da branch
      const pr = this.buscarPr(u);
      if (pr?.state === "MERGED") return this.concluir(u, pr);
      // Com a PR aberta, uma emenda feita pelo `entregar` (PR já aberta, item 3) deixa task com ❌ e fecha em
      // `PROXIMO: passo:implementar`: essa task roda nas ondas (5a/5), na branch da PR, antes de outro `--merge`.
      const dirTasksPr = pr?.state === "OPEN" ? this.pastaTasks(u) : null;
      const pendentePr = dirTasksPr !== null &&
        (Boolean(u.emendasPendentes?.emendas?.length) || (existsSync(dirTasksPr) && lerPasta(dirTasksPr).some((t) => t.status === "pendente")));
      if (pr?.state === "OPEN" && !pendentePr) {
        if (++guardas.merge > 3) return this.parar(u, `a PR #${pr.number} não foi mergeada depois de 3 passadas do passo entregar --merge`);
        // A emenda pós-PR passa pela mesma conferência da estação 6, uma vez por head.
        const headPr = git(u.worktree, "rev-parse", "HEAD").stdout.trim();
        if (u.emendasConferidas !== headPr) {
          const p = await this.conferirEmendas(u);
          if (p) return this.parar(u, p.motivo, p.caso);
          u.emendasConferidas = headPr;
          this.salvar();
        }
        await this.resumirEntrega(u, pr);
        // Emenda 1 do #161: a frente despachada por achado segue a mesma regra das outras; quem decide o merge
        // na dev é o `merge-dev.mjs` do passo entregar (para com caso=c quando ele recusa).
        await this.esperarCi(u, pr);
        const rodada = await this.prepararEntrega(u, pasta, guardas);
        if (!rodada) return;
        u.estacao = "ship-merge";
        this.salvar();
        const res = await sessaoDe("ship-merge", `${pasta} --card ${u.card} --merge${argRodada(rodada)}`, { via: "ship" });
        const volta = await this.voltaDoEntregar(u, res, guardas, pasta, sessaoDe);
        if (volta === "parou") return;
        if (volta) continue;
        if (this.tratar(u, res)) return;
        continue;
      }

      // 4: spec e nenhuma task na worktree
      const dirTasks = this.pastaTasks(u);
      let tasks = existsSync(dirTasks) ? lerPasta(dirTasks) : [];
      if (tasks.length === 0) {
        if (++guardas.plan > 1) return this.parar(u, "o passo planejar fechou em PROXIMO mas não escreveu nenhuma task");
        u.estacao = "plan-tasks";
        this.salvar();
        const res = await sessaoDe("plan-tasks", `${pasta} --card ${u.card}`);
        if (this.tratar(u, res)) return;
        this.commitarTasks(u, dirTasks);
        continue;
      }

      // 5a: emenda proposta por uma onda que parou (onda mista) ou que caiu antes da sessão `--emenda`: vem
      // antes de rodar a onda de novo.
      if (u.emendasPendentes?.emendas?.length) {
        u.estacao = "implement";
        this.salvar();
        if (await this.tratarEmendas(u, pasta)) return;
        continue;
      }

      // 5: tasks com ❌ → as ondas
      const plano = validarOndas(tasks);
      if (!plano.ok) return this.parar(u, `plano de tasks inválido: ${plano.erros.join("; ")}`);
      const pendente = (id) => tasks.find((t) => t.id === id)?.status === "pendente";
      const onda = plano.ondas.find((o) => o.some(pendente));
      if (onda) {
        u.estacao = "implement";
        this.salvar();
        const ids = onda.filter(pendente);
        if (await this.executarOnda(u, pasta, tasks, ids, plano.ondas.indexOf(onda) + 1, guardas.volta ?? 0)) return;
        continue;
      }

      // 6: tudo ✅, sem PR → QA, painel `codigo` e `entregar`
      this.resumir(u, "implement", "tasks", [`Tasks fechadas e juntadas na \`${u.branch}\`: ${tasks.map((t) => t.id).join(", ")}.`]);
      // Segunda passada sem PR: o `entregar` fechou em `PROXIMO: passo:qa` depois de commitar uma correção (o
      // portão local recusa um head sem registro do QA). Head novo → volta pelo QA e pelo painel, limitada por
      // `VOLTAS_QA`; mesmo head → para, como antes.
      const headAgora = git(u.worktree, "rev-parse", "HEAD").stdout.trim();
      // Emenda escrita numa sessão sequencial sem passar pelo Relator não chega à PR: uma conferência por head.
      if (u.emendasConferidas !== headAgora) {
        const p = await this.conferirEmendas(u);
        if (p) return this.parar(u, p.motivo, p.caso);
        u.emendasConferidas = headAgora;
        this.salvar();
      }
      if (guardas.ship++ > 0 && headAgora === u.qa?.head) {
        // O caso comum é o QA não ter deixado registro verde nesse head: o motivo cita o head e o que o entregar pediu.
        const pediu = u.ultimoShip ? `; o entregar pediu: ${u.ultimoShip}` : "";
        return this.parar(u, `o passo entregar fechou em PROXIMO mas não há PR aberta da branch, e o head ${headAgora.slice(0, 12)} já passou pelo qa (sem registro verde?)${pediu}`);
      }
      const rodada = await this.prepararEntrega(u, pasta, guardas);
      if (!rodada) return;
      u.estacao = "ship";
      this.salvar();
      const res = await sessaoDe("ship", `${pasta} --card ${u.card}${argRodada(rodada)}`, { via: "ship" });
      u.ultimoShip = res.tipo === "PROXIMO" ? (res.linha ?? null) : null;
      const volta = await this.voltaDoEntregar(u, res, guardas, pasta, sessaoDe);
      if (volta === "parou") return;
      if (volta) continue;
      if (this.tratar(u, res)) return;
    }
  }

  // #177 (critério 8): o `entregar` fechou em `PROXIMO: passo:implementar …`. Com `--criterio <k>` de um critério
  // do registro de QA do head, uma sessão de correção na worktree da unidade; com uma task pendente da pasta de
  // tasks da unidade, as ondas a pegam na volta seguinte. O laço volta pelo QA, painel e `entregar`. Até
  // VOLTAS_IMPLEMENTAR voltas por unidade; a seguinte, ou um pedido fora disso, para com caso=c.
  // Devolve null (não é volta), "parou" ou "seguir".
  async voltaDoEntregar(u, res, guardas, pasta, sessaoDe) {
    if (res?.tipo !== "PROXIMO" || res.passo !== "implementar") return null;
    const linha = res.linha ?? `PROXIMO: passo:implementar ${res.args ?? ""}`.trim();
    guardas.volta = (guardas.volta ?? 0) + 1;
    u.voltas = guardas.volta;
    this.salvar();
    if (guardas.volta > VOLTAS_IMPLEMENTAR) {
      this.parar(u, `o entregar pediu implementar ${guardas.volta} vezes: ${linha}`, "c");
      return "parou";
    }
    // Cada volta traz um head novo, que pede o seu QA e a sua rodada do painel: as guardas de QA e de painel valem
    // por volta, e o teto do laço é o VOLTAS_IMPLEMENTAR. Somadas, duas voltas com um papel que falhou uma vez em
    // cada rodada já estouravam o VOLTAS_PAINEL antes da volta permitida.
    guardas.qa = 0;
    guardas.painel = 0;
    const termos = String(res.args ?? "").trim().split(/\s+/).filter(Boolean);
    const iCrit = termos.indexOf("--criterio");
    if (iCrit >= 0) {
      const k = termos[iCrit + 1];
      const registrados = this.criteriosDoQa(u);
      if (!/^\d+$/.test(k ?? "") || !registrados.includes(Number(k))) {
        const quais = registrados.length ? registrados.join(", ") : "nenhum registro de QA no head";
        this.parar(u, `o entregar pediu implementar com --criterio ${k ?? "(vazio)"}, que não é critério registrado do card (${quais}): ${linha}`, "c");
        return "parou";
      }
      log(`#${u.card} volta ${guardas.volta} do entregar para o implementar: critério ${k}`);
      u.estacao = "implement";
      this.salvar();
      const r = await sessaoDe("implement", `${pasta} --card ${u.card} --criterio ${Number(k)}`);
      return this.tratar(u, r) ? "parou" : "seguir";
    }
    const iTask = termos.indexOf("--task");
    const alvo = iTask >= 0 ? termos[iTask + 1] : termos[0];
    const task = this.taskPendenteDaUnidade(u, alvo);
    if (task) {
      log(`#${u.card} volta ${guardas.volta} do entregar para o implementar: task ${task.id}`);
      return "seguir";
    }
    // A emenda que a equipe aprovou no `entregar` (#174) fecha em `PROXIMO: passo:implementar <pasta> --card <n>`, sem
    // `--criterio` nem task nomeada: vale a task pendente que ela deixou na pasta de tasks da unidade (ou a proposta
    // pendente), que as ondas pegam antes de outro `--merge`.
    const dirTasks = this.pastaTasks(u);
    const daEmenda = termos[0] === pasta &&
      (Boolean(u.emendasPendentes?.emendas?.length) || (existsSync(dirTasks) && lerPasta(dirTasks).some((t) => t.status === "pendente")));
    if (daEmenda) {
      log(`#${u.card} volta ${guardas.volta} do entregar para o implementar: emenda com task pendente`);
      return "seguir";
    }
    // Emenda sem task nova: a conferência das emendas (a mesma de antes do `--merge`) diz se ela tem relato aprovado.
    if (termos[0] === pasta) {
      const p = await this.conferirEmendas(u);
      if (p) {
        this.parar(u, p.motivo, p.caso);
        return "parou";
      }
    }
    this.parar(u, `o entregar pediu implementar sem task pendente nem --criterio: ${linha}`, "c");
    return "parou";
  }

  // Os `k` do registro de QA do head da worktree (`<git-common-dir>/esteira/qa/<card>/<head>.json`); sem registro
  // legível, nenhum.
  criteriosDoQa(u) {
    try {
      const dirComum = gitOk(u.worktree, "rev-parse", "--path-format=absolute", "--git-common-dir").trim();
      const head = git(u.worktree, "rev-parse", "HEAD").stdout.trim();
      const reg = JSON.parse(readFileSync(join(dirComum, "esteira", "qa", String(u.card), `${head}.json`), "utf8"));
      if (reg?.head !== head || !Array.isArray(reg.criterios)) return [];
      return reg.criterios.map((c) => c?.k).filter((k) => Number.isInteger(k));
    } catch {
      return [];
    }
  }

  // A task que o `entregar` nomeou, só se for um arquivo da pasta de tasks da unidade (nada de `..`, caminho
  // normalizado) com status pendente. Senão null.
  taskPendenteDaUnidade(u, alvo) {
    if (!alvo || alvo.startsWith("-") || alvo.split(/[\\/]/).includes("..")) return null;
    const dirTasks = resolve(this.pastaTasks(u));
    const arquivo = resolve(u.worktree, alvo);
    if (dirname(arquivo) !== dirTasks || !existsSync(arquivo)) return null;
    const t = lerPasta(dirTasks).find((x) => resolve(x.arquivo) === arquivo);
    return t?.status === "pendente" ? t : null;
  }

  // ─ reta final (task 7) ─────────────────────────────────────────────────────
  // QA (sempre) e painel `codigo` no head da worktree. Devolve a rodada do head, ou null quando a
  // unidade parou (o motivo já foi gravado).
  // #177 (critério 7): o head H herda a revisão (QA e rodada do painel) do head R quando só juntou merges limpos da
  // base desde R (`herdaRevisao`, a mesma regra do portão e do `merge-dev`). Sem isso, o `atualizar` do `entregar
  // --merge` com CI faria o condutor rodar QA e painel de novo no commit de merge. A suíte não herda: é do passo.
  herdaDe(u, revisado, h) {
    if (!revisado || !h || revisado === h) return false;
    return herdaRevisao({ revisado, head: h, base: `origin/${this.est.base}`, git: gitPadrao(u.worktree) }).herda;
  }

  async prepararEntrega(u, pasta, guardas) {
    const head = () => git(u.worktree, "rev-parse", "HEAD").stdout.trim();
    const config = await this.configDoRepo(u);
    const hq = head();
    if (u.qa?.head !== hq && !this.herdaDe(u, u.qa?.head, hq)) {
      if (++guardas.qa > VOLTAS_QA) return this.parar(u, `o passo qa não fechou o head em ${VOLTAS_QA} voltas`), null;
      u.estacao = "qa";
      u.qaPendente = hq;
      this.salvar();
      const desde = u.sessoes.length;
      const arg = `${pasta} --card ${u.card}${config.qa?.superficie ? "" : " --superficie cli"}`;
      const res = await this.sessaoVigiada(u, { estacao: "qa", arg, cwd: u.worktree, branchTxt: u.branch, volta: guardas.volta ?? 0 });
      if (res.tipo === "PARADA" || res.tipo === "erro") return this.parar(u, `qa: ${res.motivo}`, res.caso ?? null), null;
      u.qa = { head: hq, linha: res.linha ?? null, em: agora() };
      this.salvar();
      this.resumir(u, "qa", hq.slice(0, 12), [`QA no head \`${hq.slice(0, 12)}\`: ${res.linha || res.tipo}.`, ...this.decididas(u, desde)]);
    }
    const h = head();
    // Rodada válida do head: todos os papéis `ok` (um `falhou` nunca vale como sem achados). Vale também a
    // rodada que a retomada achou em disco (`reconciliarPareceres`).
    const pronta = (u.rodadas || []).find((r) => ehCodigo(r) && r.head === h && rodadaOk(r))
      ?? (u.rodadas || []).filter((r) => ehCodigo(r) && rodadaOk(r) && this.herdaDe(u, r.head, h)).at(-1);
    if (pronta) return pronta.rodada;
    if (!(config.painel?.por_etapa?.codigo || []).length) return SEM_PAINEL;
    if (++guardas.painel > VOLTAS_PAINEL) return this.parar(u, `o painel codigo não fechou uma rodada válida em ${VOLTAS_PAINEL} voltas`), null;
    u.estacao = "painel";
    this.salvar();
    // #177 (critério 3): da segunda rodada em diante, o painel revisa só o delta desde a última rodada válida
    // da unidade cujo head é ancestral do atual; senão a branch inteira, como antes. Commit novo depois de uma
    // rodada sem `alta` não para nada: vira aviso (critério 5), para o desvio da regra ficar visível.
    const anterior = (u.rodadas || []).filter((r) => ehCodigo(r) && rodadaOk(r) && r.head && r.head !== h).at(-1) ?? null;
    if (anterior && (await this.teveAlta(u, anterior.rodada)) === false) {
      const frase = "rodada codigo nova sem achado alta na anterior";
      log(`#${u.card} aviso: ${frase}`);
      (u.avisos ||= []).push(`${frase} (${anterior.rodada} → head ${h.slice(0, 12)})`);
      this.salvar();
    }
    const delta = anterior && git(u.worktree, "merge-base", "--is-ancestor", anterior.head, h).status === 0 ? anterior.head : null;
    const r = await this.rodarPainel(u, h, delta);
    if (r.parada) return this.parar(u, r.parada.motivo, r.parada.caso ?? null), null;
    (u.rodadas ||= []).push(r.registro);
    this.salvar();
    const s = r.saida;
    const papeis = s.pareceres.map((p) => `${p.papel} ${p.estado}${p.estado === "ok" ? `, ${p.achados} achado(s)` : ` (${p.motivo})`}`);
    const divergencias = s.divergencias.length
      ? s.divergencias.map((d) => `\`${d.achado_id}\`: a favor ${d.papeis_a_favor.join(", ")}, contra ${d.papeis_contra.join(", ")}`)
      : ["nenhuma"];
    this.resumir(u, "painel", s.rodada, [
      `Painel \`${s.etapa ?? "codigo"}\`, rodada \`${s.rodada}\`, head \`${h.slice(0, 12)}\`${delta ? ` (delta desde \`${delta.slice(0, 12)}\`)` : ""}: ${papeis.join("; ")}.`,
      `Divergências: ${divergencias.join("; ")}.`,
    ]);
    if (!s.ok) return this.prepararEntrega(u, pasta, guardas); // papel falhou: "falhou" nunca vale como sem achados
    return s.rodada;
  }

  // Config efetiva do repo (`painel`, `qa`, `autores`), lida da worktree da unidade. Ilegível → padrões do
  // painel (por_etapa do preset), sem superfície de QA declarada, como em `prepararLimites`.
  async configDoRepo(u) {
    try {
      const { lerConfig } = await import(pathToFileURL(join(dirname(ESTE_ARQUIVO), "painel.mjs")).href);
      return lerConfig({ cwd: u.worktree, card: { dono: this.card.owner, repo: this.card.repo } });
    } catch (e) {
      log(`#${u.card} config efetiva ilegível (${e.message}); painel com o preset, sem QA`);
      return { painel: { por_etapa: { codigo: ["revisor", "arquiteto", "seguranca?"] } }, qa: { superficie: null }, autores: [] };
    }
  }

  // O painel da F1, no próprio processo (E4): cada papel reserva uma unidade do orçamento (gravada antes do
  // disparo) e uma vaga do semáforo global; estouro do orçamento → PARADA caso=d.
  // Rodada anterior com achado `alta`? Lido dos pareceres gravados; ilegível → null (não sei: sem aviso).
  async teveAlta(u, rodada) {
    try {
      const painel = await import(pathToFileURL(join(dirname(ESTE_ARQUIVO), "painel.mjs")).href);
      const pareceres = painel.lerRodada(join(painel.pastaDePareceres(u.worktree), rodada));
      return pareceres.some((p) => (p.achados || []).some((a) => a?.severidade === "alta"));
    } catch (e) {
      log(`#${u.card} não li os pareceres da rodada ${rodada} (${e.message}); sem aviso`);
      return null;
    }
  }

  // `delta` (sha do head da rodada anterior): etapa `codigo-delta`, `--range <delta>..HEAD` e `--base-ref origin/<base>`.
  async rodarPainel(u, head, delta = null) {
    const painel = await import(pathToFileURL(join(dirname(ESTE_ARQUIVO), "painel.mjs")).href);
    let estouro = null;
    let ativos = 0;
    const reservar = async (p) => {
      const papel = typeof p === "string" ? p : p?.id ?? String(p);
      const motivo = `${u.card}-painel-${papel}`;
      const orc = reservarOrcamentoGravando(this.dir, this.est, motivo);
      if (!orc.ok) {
        estouro ||= orc.parada;
        throw new Parada(orc.parada.motivo, orc.parada.caso);
      }
      let soltar;
      try {
        soltar = await this.vagas.reservar(motivo);
      } catch (e) {
        devolverOrcamento(this.est, `${motivo}: ${e.message}`);
        this.salvar();
        throw e;
      }
      ativos++;
      const liberar = () => {
        ativos--;
        soltar();
      };
      liberar.vaga = soltar.vaga;
      return liberar;
    };
    try {
      const { saida } = await painel.executarPainel({
        etapa: delta ? "codigo-delta" : "codigo",
        cardTexto: `${this.card.repoCompleto}#${u.card}`,
        artefato: this.caminhoSpec(u),
        range: delta ? `${delta}..HEAD` : `origin/${this.est.base}..HEAD`,
        ...(delta ? { baseRef: `origin/${this.est.base}` } : {}),
        cwd: u.worktree,
        env: { ...process.env, [MARCA_PAINEL]: this.marcaPainel(u) },
        reservar,
      });
      // O fallback GPT→Claude é uma sessão a mais, aberta por dentro do painel (E5): conta depois de feita.
      for (const p of saida.pareceres) {
        if (p.executor_pedido === "gpt" && p.executor === "claude") registrarGasto(this.est, `${u.card}-painel-${p.papel}-fallback`);
      }
      this.salvar();
      log(`#${u.card} painel ${saida.etapa ?? "codigo"}: rodada ${saida.rodada}${delta ? ` (range ${delta.slice(0, 12)}..HEAD)` : ""} (${saida.ok ? "ok" : "com papel falho"})`);
      const registro = {
        rodada: saida.rodada, etapa: saida.etapa ?? (delta ? "codigo-delta" : "codigo"), head, atual: true, ok: saida.ok,
        papeis: Object.fromEntries(saida.pareceres.map((p) => [p.papel, p.estado])),
      };
      return { saida, registro };
    } catch (e) {
      // Um papel falhou ao reservar: os irmãos que já tinham vaga seguem rodando. Espera-os soltar, para
      // a unidade não parar com sessões soltas gastando cota.
      while (ativos > 0) await dormir(200);
      if (estouro) return { parada: estouro };
      return { parada: { motivo: `painel codigo: ${e.message}`, caso: null } };
    }
  }

  marcaPainel(u) {
    return `${this.dir}#${u.card}`;
  }

  // Retomada: sessões de papel que um condutor caído deixou (as filhas do painel têm grupo próprio e não
  // morrem com ele). A saída delas ia por pipe ao condutor morto, e ninguém a lê: são encerradas, e o
  // painel roda de novo no head. Só onde há /proc (como `procurarFilha`).
  matarOrfaosDoPainel(u) {
    if (!existsSync("/proc")) return;
    const marca = `\0${MARCA_PAINEL}=${this.marcaPainel(u)}\0`;
    let nomes = [];
    try {
      nomes = readdirSync("/proc");
    } catch {
      return;
    }
    for (const nome of nomes) {
      if (!/^\d+$/.test(nome) || Number(nome) === process.pid) continue;
      try {
        if (`\0${readFileSync(`/proc/${nome}/environ`, "utf8")}\0`.includes(marca)) {
          log(`#${u.card} retomada: sessão de papel do painel órfã (pid ${nome}) encerrada`);
          matarGrupo(Number(nome), "SIGTERM");
        }
      } catch {
        /* processo de outro usuário ou que já saiu */
      }
    }
  }

  // Linhas finais das sessões abertas desde `desde` (o que a esteira decidiu sem o humano nesta etapa).
  decididas(u, desde) {
    const linhas = [];
    for (const s of u.sessoes.slice(desde)) {
      const r = s.fim ? this.julgar(s.id) : null;
      if (r?.linha) linhas.push(`\`${s.id}\`: ${r.linha}`);
    }
    return linhas.length ? ["Decidido sem o humano:", ...linhas.map((l) => `- ${l}`)] : [];
  }

  // Um comentário por etapa no card da unidade (R10). A chave fica no estado e o marcador no comentário:
  // antes de escrever, o card é relido, para que uma queda entre escrever e gravar não duplique.
  resumir(u, etapa, chave, linhas, alvo = u.card) {
    const id = `${etapa}:${chave}`;
    u.resumos ||= [];
    if (u.resumos.includes(id)) return;
    const marcador = `<!-- gm:resumo card=${u.card} etapa=${etapa} chave=${chave} -->`;
    let existentes = [];
    try {
      existentes = this.comentarios(alvo);
    } catch (e) {
      log(`#${u.card} resumo ${id}: não li os comentários de #${alvo} (${e.message}); não escrevo para não duplicar`);
      return;
    }
    if (!existentes.some((c) => typeof c.body === "string" && c.body.includes(marcador))) {
      const o = this.est.orcamento;
      const ata = this.ataDoCard(existentes);
      const corpo = [
        marcador,
        `**[esteira] #${u.card} — etapa ${etapa}**`,
        "",
        ...linhas.map(saneado),
        "",
        ...(ata ? [`Decisões desta frente: ${ata}`, ""] : []),
        `Custo até aqui: ${o?.reservado ?? 0} de ${o?.teto ?? "?"} sessões do orçamento da frente.`,
        "",
      ].join("\n");
      const arq = join(this.dir, `resumo-${u.card}-${etapa}-${String(chave).replace(/[^\w.-]/g, "_")}.md`);
      writeFileSync(arq, corpo);
      const r = gh("api", "-X", "POST", `repos/${this.card.repoCompleto}/issues/${alvo}/comments`, "-F", `body=@${arq}`);
      if (r.status !== 0) {
        log(`#${u.card} resumo ${id}: não consegui comentar em #${alvo} (${(r.stderr || "").trim().split("\n")[0]})`);
        return;
      }
      log(`#${u.card} resumo ${id} em #${alvo}`);
    }
    u.resumos.push(id);
    this.salvar();
  }

  // O que foi refutado na rodada, e por quê: o tratamento `gm:g4 rodada=<r>` da PR, só de autor permitido.
  async refutados(u, prNumero, rodada) {
    if (!rodada) return [];
    try {
      const { lerTratamento, autoresPermitidos } = await import(pathToFileURL(join(dirname(ESTE_ARQUIVO), "lib", "tratamento.mjs")).href);
      const config = await this.configDoRepo(u);
      const { linhas } = lerTratamento({ comentarios: this.comentarios(prNumero), rodada, autores: autoresPermitidos(config.autores, this.card.owner) });
      return [...linhas].filter(([, t]) => /^refutado\s*:/i.test(t)).map(([id, t]) => `- \`${id}\`: ${t}`);
    } catch (e) {
      log(`#${u.card} não li o tratamento da PR #${prNumero}: ${e.message}`);
      return [];
    }
  }

  // Etapa entregar: a PR abriu (uma vez por PR).
  async resumirEntrega(u, pr) {
    if ((u.resumos || []).includes(`entregar:pr-${pr.number}`)) return;
    const ultima = (u.rodadas || []).filter(ehCodigo).at(-1)?.rodada ?? null;
    const ship = [...u.sessoes].reverse().find((s) => s.estacao === "ship" && s.fim);
    const linha = ship ? this.julgar(ship.id).linha : null;
    const refut = await this.refutados(u, pr.number, ultima);
    this.resumir(u, "entregar", `pr-${pr.number}`, [
      `PR #${pr.number} aberta${ultima ? ` depois da rodada \`${ultima}\`` : ""}.${linha ? ` \`${linha}\`` : ""}`,
      refut.length ? "Refutado, e por quê:" : "Refutado: nada.",
      ...refut,
    ]);
  }

  // Resumo final, na PR (R10): etapas, rodadas, o que foi refutado e o custo total.
  resumirFinal(u, pr) {
    const rodadas = (u.rodadas || []).filter(ehCodigo).map((r) => `\`${r.rodada}\``);
    this.resumir(u, "final", `pr-${pr.number}`, [
      `Unidade #${u.card} concluída com a PR #${pr.number} mergeada.`,
      `Etapas resumidas no card: ${(u.resumos || []).map((x) => x.split(":")[0]).filter((x, i, a) => a.indexOf(x) === i).join(", ") || "nenhuma"}.`,
      `Rodadas do painel \`codigo\`: ${rodadas.join(", ") || "nenhuma"}.`,
      `Sessões desta unidade: ${u.sessoes.length}.`,
      `Travas de sessão: ${(u.travas || []).length}; voltas do entregar para o implementar: ${u.voltas ?? 0}; avisos: ${(u.avisos || []).length}.`,
    ], pr.number);
  }

  // Uma task numa worktree: adota a sessão que ficou de uma rodada anterior, não reabre task que a branch já
  // traz ✅, senão abre a sessão. Devolve {tipo, motivo}.
  async rodarTask(u, pasta, t, { cwd, branch }, volta = 0) {
    const arquivoNaWt = this.spec.planejamento === "repo" ? join(cwd, relative(u.worktree, t.arquivo)) : t.arquivo;
    const adotadaBruta = await this.adotar(u, (x) => x.task === t.id);
    const tt = this.tratarTrava(u, adotadaBruta, { volta });
    const adotada = tt.relancar ? null : tt.res;
    if (adotada) return adotada;
    if (this.taskFechada(u, t.arquivo, branch === u.branch ? "HEAD" : branch)) {
      return { tipo: "PROXIMO", motivo: "já fechada na branch" };
    }
    const arquivo = this.argTask({ worktree: cwd }, arquivoNaWt);
    return this.sessaoVigiada(u, {
      estacao: "implement", arg: `${pasta} --card ${u.card} --branch ${branch} --task ${arquivo}`,
      cwd, branchTxt: branch, task: arquivo, taskId: t.id, volta,
    });
  }

  // A onda: uma task roda na worktree da unidade; duas ou mais, cada uma na sua worktree e branch local
  // (<branch>-t<id>), todas ao mesmo tempo, e depois são juntadas na ordem do número. Devolve true quando a unidade parou.
  async executarOnda(u, pasta, tasks, ids, k, volta = 0) {
    const alvos = ids.map((id) => tasks.find((x) => x.id === id));
    const juntadas = [];
    const emendas = [];
    let motivoParada = null;
    let casoParada = null;

    if (alvos.length === 1) {
      const t = alvos[0];
      // A base da onda de uma task (#174): a task roda na própria `u.branch`, e é contra este HEAD que se confere
      // que a sessão que propôs emenda não commitou. Numa retomada (a sessão da task ficou aberta), vale a gravada.
      const retomando = u.sessoes.some((x) => x.task === t.id && !x.fim);
      if (!(retomando && u.ondaUnica?.task === t.id)) {
        u.ondaUnica = { task: t.id, base: git(u.worktree, "rev-parse", "HEAD").stdout.trim() };
        this.salvar();
      }
      const res = await this.rodarTask(u, pasta, t, { cwd: u.worktree, branch: u.branch }, volta);
      const em = this.emendaDaTask(u, t, res, u.worktree);
      if (em?.invalido) {
        motivoParada = em.invalido;
        casoParada = "c";
      } else if (em) {
        // Retomada de uma onda paralela que caiu: a sessão adotada rodou na `-t<id>`, que sai como numa paralela.
        // Vale onde a sessão rodou, e não a existência da `-t<id>`: uma task parada numa onda paralela deixa a
        // branch, e reaberta sozinha roda na worktree da unidade, que tem de estar limpa. Sessão de antes do
        // #174 (sem `cwd` gravado): a branch decide, como antes.
        const daOnda = res.cwd ? res.cwd === `${u.worktree}-t${t.id}` : git(u.worktree, "rev-parse", "--verify", "-q", `refs/heads/${u.branch}-t${t.id}`).status === 0;
        emendas.push({ ...em, paralela: daOnda });
      } else if (!fechouTask(res)) {
        motivoParada = res.motivo;
        casoParada = res.caso ?? null;
      } else if (!this.taskFechada(u, t.arquivo)) {
        motivoParada = `a task ${t.id} fechou em ${res.tipo} mas não está ✅ no último commit da branch`;
        casoParada = "c";
      } else {
        if (res.tipo === "FIM") log(`#${u.card} task ${t.id} fechou em FIM com ✅: aceita como PROXIMO`);
        juntadas.push(t);
      }
    } else {
      const pasta_t = (t) => ({ branch: `${u.branch}-t${t.id}`, cwd: `${u.worktree}-t${t.id}` });
      git(this.est.checkout, "worktree", "prune");
      let reaproveitada = false;
      for (const t of alvos) {
        const { branch, cwd } = pasta_t(t);
        const existe = git(this.est.checkout, "rev-parse", "--verify", "-q", `refs/heads/${branch}`).status === 0;
        reaproveitada ||= existe;
        const listada = gitOk(this.est.checkout, "worktree", "list", "--porcelain").split("\n").includes(`worktree ${cwd}`);
        if (!(listada && existsSync(cwd))) {
          if (existe) gitOk(this.est.checkout, "worktree", "add", "-q", cwd, branch);
          else gitOk(this.est.checkout, "worktree", "add", "-q", "-b", branch, cwd, u.branch);
        }
        await this.proverAmbiente(u, cwd); // criada ou reusada (#175)
      }
      // A base da onda (#174): é dela que as branches `-t<id>` saíram, e é contra ela que a limpeza de uma task
      // que propôs emenda confere que a sessão não commitou. Numa retomada (alguma branch da onda já existia),
      // vale a gravada antes da queda.
      if (!(reaproveitada && u.ondaBase)) {
        u.ondaBase = git(u.worktree, "rev-parse", "HEAD").stdout.trim();
        this.salvar();
      }
      const resultados = await Promise.all(alvos.map((t) => this.rodarTask(u, pasta, t, pasta_t(t), volta)));
      for (let i = 0; i < alvos.length; i++) {
        const t = alvos[i];
        const { branch, cwd } = pasta_t(t);
        const res = resultados[i];
        const em = this.emendaDaTask(u, t, res, cwd);
        if (em?.invalido) {
          if (!motivoParada) {
            casoParada = "c";
            motivoParada = em.invalido;
          }
          continue;
        }
        if (em) {
          emendas.push({ ...em, paralela: true });
          continue;
        }
        if (!fechouTask(res)) {
          if (!motivoParada) casoParada = res.caso ?? null;
          motivoParada ||= res.motivo;
          continue;
        }
        if (!this.taskFechada(u, t.arquivo, branch)) {
          if (!motivoParada) {
            casoParada = "c";
            motivoParada = `a task ${t.id} fechou em ${res.tipo} mas não está ✅ no último commit da branch dela`;
          }
          continue;
        }
        const conflito = this.juntarTask(u, t, branch, k);
        if (conflito) {
          motivoParada = conflito;
          break;
        }
        if (res.tipo === "FIM") log(`#${u.card} task ${t.id} fechou em FIM com ✅: aceita como PROXIMO`);
        juntadas.push(t);
        queda("merge");
        const suja = this.limparWorktreeDeTask(u, cwd, branch);
        if (suja) {
          u.worktreesSujas = [...new Set([...(u.worktreesSujas || []), suja])];
          this.salvar();
        }
      }
    }

    const erroPush = this.depoisDaOnda(u, juntadas);
    // A proposta de emenda é gravada antes de qualquer parada (onda mista): a retomada a consome primeiro.
    if (emendas.length) {
      u.emendasPendentes = { emendas, juntadas: juntadas.map((t) => t.id) };
      this.salvar();
    }
    if (motivoParada || erroPush) {
      this.parar(u, motivoParada || erroPush, motivoParada ? casoParada : null);
      return true;
    }
    if (emendas.length) return this.tratarEmendas(u, pasta);
    return false;
  }

  // ─ emenda pela equipe (#174) ─────────────────────────────────────────────
  // A sessão de task do modo task que acha um desvio não emenda a spec (escreveria fora do `Toca:` e ao mesmo
  // tempo que as irmãs): grava a proposta em `<git-common-dir>/esteira/emendas/<n>-t<id>-<AAAAMMDDTHHMMSS>.md`
  // e fecha `PROXIMO … --emenda <arquivo>`. Isso não é parada. O caminho é conferido aqui; inválido é `caso=c`.
  emendaDaTask(u, t, res, cwd) {
    const m = res?.tipo === "PROXIMO" ? /--emenda\s+(\S+)/.exec(res.linha || "") : null;
    if (!m) return null;
    const invalido = { invalido: `emenda com caminho inválido: ${m[1]}` };
    const arquivo = resolve(cwd, m[1]);
    if (!new RegExp(`^${u.card}-t${t.id}-\\d{8}T\\d{6}\\.md$`).test(basename(arquivo))) return invalido;
    try {
      if (lstatSync(arquivo).isSymbolicLink()) return invalido;
      const base = realpathSync(join(this.gitCommonDir(), "esteira", "emendas"));
      const real = realpathSync(arquivo);
      if (!real.startsWith(base + sep)) return invalido;
      return { arquivo: real, task: t.id };
    } catch {
      return invalido;
    }
  }

  // Depois da onda: limpa a worktree e a branch `-t<id>` de cada task que propôs emenda (a próxima onda a
  // recria da `u.branch` emendada), confere que a limpeza aconteceu, aplica as guardas (emenda repetida, teto
  // por unidade) e abre UMA sessão sequencial `implementar … --emenda … --juntadas …` na worktree da unidade.
  // Depois dela, o commit da pasta de planning (planejamento no repo) e a conferência dos relatos. Devolve
  // true quando a unidade parou.
  async tratarEmendas(u, pasta) {
    const pend = u.emendasPendentes;
    const parar = (motivo, caso) => (this.parar(u, motivo, caso), true);
    const aberta = u.sessoes.some((x) => x.estacao === "implement" && x.task == null && !x.fim);
    const arquivos = pend.emendas.map((e) => e.arquivo);
    if (!aberta) {
      // Uma unidade parada com proposta pendente pode ser retomada depois da retenção de 30 dias, que apaga os
      // textos de unidade inativa: a sessão `--emenda` não recebe um caminho que já não existe.
      const sumiu = arquivos.find((a) => !existsSync(a));
      if (sumiu) return parar(`proposta de emenda removida pela retenção: ${sumiu}`, "c");
      for (const e of pend.emendas) {
        if (!e.paralela) {
          if (git(u.worktree, "status", "--porcelain").stdout.trim()) return parar("a worktree da unidade ficou suja depois do desvio", "c");
          const base = u.ondaUnica?.task === e.task ? u.ondaUnica.base : null;
          const head = git(u.worktree, "rev-parse", "HEAD").stdout.trim();
          if (base && head !== base) return parar(`a task ${e.task} commitou antes do desvio: ${head.slice(0, 12)}`, "c");
          continue;
        }
        const branch = `${u.branch}-t${e.task}`;
        const cwd = `${u.worktree}-t${e.task}`;
        if (existsSync(cwd) && git(cwd, "status", "--porcelain").stdout.trim()) return parar(`worktree da task ${e.task} ficou suja depois do desvio: ${cwd}`, "c");
        const ponta = git(u.worktree, "rev-parse", "--verify", "-q", `refs/heads/${branch}`);
        if (ponta.status === 0) {
          const sha = ponta.stdout.trim();
          // A branch saiu da base da onda; criada numa retomada, saiu de um commit que a unidade já tem.
          const semCommit = sha === u.ondaBase || git(u.worktree, "merge-base", "--is-ancestor", sha, "HEAD").status === 0;
          if (!semCommit) return parar(`a task ${e.task} commitou antes do desvio: ${sha.slice(0, 12)}`, "c");
        }
        this.limparWorktreeDeTask(u, cwd, branch);
        git(this.est.checkout, "worktree", "prune");
        if (git(u.worktree, "rev-parse", "--verify", "-q", `refs/heads/${branch}`).status === 0) return parar(`a task ${e.task} deixou ${branch} depois do desvio`, "c");
        if (gitOk(this.est.checkout, "worktree", "list", "--porcelain").split("\n").includes(`worktree ${cwd}`)) return parar(`a task ${e.task} deixou ${cwd} depois do desvio`, "c");
      }
      u.emendasTratadas ||= [];
      const repetida = arquivos.find((a) => u.emendasTratadas.includes(a));
      if (repetida) return parar(`emenda repetida: ${repetida}`, "c");
      u.sessoesDeEmenda = (u.sessoesDeEmenda || 0) + 1;
      this.salvar();
      if (u.sessoesDeEmenda > TETO_EMENDAS) return parar(`teto de emendas da unidade (${TETO_EMENDAS})`, "d");
    }
    // A sessão `--emenda` que ficou no ar numa queda é adotada, não reaberta (nem contada de novo).
    // Vigiada como toda sessão (#177): a adotada que travou relança pela sessão nova abaixo; a segunda trava para.
    let res = null;
    if (aberta) {
      const t = this.tratarTrava(u, await this.adotar(u, (x) => x.estacao === "implement" && x.task == null), { volta: u.voltas ?? 0 });
      res = t.relancar ? null : t.res;
    }
    if (!res) {
      const juntadas = pend.juntadas || [];
      const arg = `${pasta} --card ${u.card} --branch ${u.branch} --emenda ${arquivos.join(",")}${juntadas.length ? ` --juntadas ${juntadas.join(",")}` : ""}`;
      res = await this.sessaoVigiada(u, { estacao: "implement", arg, cwd: u.worktree, branchTxt: u.branch, volta: u.voltas ?? 0 });
    }
    (u.emendasTratadas ||= []).push(...arquivos.filter((a) => !u.emendasTratadas.includes(a)));
    u.emendasPendentes = null;
    this.salvar();
    if (this.tratar(u, res)) return true;
    if (this.spec.planejamento === "repo") this.commitarPasta(u, join("planning", this.spec.pasta), `docs(${u.card}): emenda da spec e tasks`);
    const p = await this.conferirEmendas(u);
    if (p) return parar(p.motivo, p.caso);
    return false;
  }

  // `relator.mjs --conferir-emendas`: toda `### Emenda <id>` da spec tem relato aprovado sustentado por uma
  // rodada deste clone, e os critérios batem com a âncora do card. `1` → `caso=c`, `5` → `caso=b`. Sem âncora
  // possível (`2` com `sem_ancora: true`), a conferência só para quando a spec traz uma emenda; outra falha, `caso=c`.
  async conferirEmendas(u) {
    const spec = this.caminhoSpec(u);
    const relator = join(dirname(ESTE_ARQUIVO), "relator.mjs");
    const r = await rodarFilho(process.execPath, [relator, "--conferir-emendas", "--card", `${this.card.repoCompleto}#${u.card}`, "--spec", spec, "--cwd", u.worktree], 120_000);
    let saida = null;
    try {
      saida = JSON.parse(r.stdout);
    } catch {}
    if (r.status === 0) return null;
    if (r.status === 1 && saida) return { motivo: `emenda sem relato aprovado: ${[...(saida.sem_relato || []), ...(saida.paradas || [])].join(", ")}`, caso: "c" };
    if (r.status === 5) return { motivo: "os critérios de aceite mudaram sem o humano", caso: "b" };
    const erro = (r.error?.message || r.stderr || "").trim().split("\n")[0];
    const texto = existsSync(spec) ? readFileSync(spec, "utf8") : "";
    // Só "sem âncora possível" (o relator o diz na saída) deixa seguir, e só sem emenda na spec. Qualquer outra
    // falha (gh, âncora ilegível, spec ilegível) para: a guarda dos critérios não pode passar por falha.
    if (r.status === 2 && saida?.sem_ancora === true && !/^### Emenda /m.test(texto)) {
      log(`#${u.card} conferência das emendas: o card não tem âncora nem gm:spec e a spec não traz emenda, sigo`);
      return null;
    }
    return { motivo: `não consegui conferir as emendas da spec (relator.mjs saiu ${r.status}): ${erro}`, caso: "c" };
  }

  // O link do `gm:ata` do card (o comentário de autor permitido), para o `gm:resumo` apontar as decisões.
  ataDoCard(comentarios) {
    const autores = this.autoresAta || autoresPermitidos(null, this.card.owner);
    const ata = comentarios.find((c) => typeof c.body === "string" && c.body.startsWith("<!-- gm:ata -->") &&
      comentarioPermitido({ ...c, authorAssociation: c.authorAssociation ?? c.author_association }, autores));
    return ata?.html_url || null;
  }

  // Retenção (#174): o texto do humano (`esteira/pedidos/`) e as propostas de emenda (`esteira/emendas/`) não
  // ficam no disco para sempre. Unidade concluída: saem os dela. Ao iniciar: saem os de mais de 30 dias cujo
  // `<n>` não é de unidade ativa desta frente. Só arquivos; a pasta fica.
  pastasDeTexto() {
    try {
      const comum = this.gitCommonDir();
      return ["pedidos", "emendas"].map((p) => join(comum, "esteira", p)).filter((d) => existsSync(d));
    } catch {
      return [];
    }
  }
  limparTextosDaUnidade(n) {
    for (const d of this.pastasDeTexto()) {
      for (const f of readdirSync(d)) if (f.startsWith(`${n}-`)) rmSync(join(d, f), { force: true });
    }
  }
  limparTextosVelhos() {
    const ativas = new Set(this.est.unidades.filter((u) => !FINAIS.has(u.resultado)).map((u) => String(u.card)));
    for (const d of this.pastasDeTexto()) {
      for (const f of readdirSync(d)) {
        const n = /^(\d+)-/.exec(f)?.[1];
        if (!n || ativas.has(n)) continue;
        try {
          const st = lstatSync(join(d, f));
          if (st.isDirectory() || agora() - st.mtimeMs <= RETENCAO_TEXTOS_MS) continue;
          rmSync(join(d, f), { force: true });
          log(`retenção: ${join(d, f)} saiu (mais de 30 dias, unidade #${n} inativa)`);
        } catch {}
      }
    }
  }

  // Depois da onda: push da branch da unidade e o checkbox de cada task juntada, uma por vez, relendo o
  // comentário antes de cada edição. O modo task não empurra nem marca: é o condutor.
  depoisDaOnda(u, juntadas) {
    if (juntadas.length === 0) return null;
    const p = git(u.worktree, "push", "-q", "origin", u.branch);
    if (p.status !== 0) return `git push da ${u.branch} falhou: ${(p.stderr || p.stdout).trim().split("\n")[0]}`;
    for (const t of juntadas) this.marcarCheckbox(u, t.id);
    return null;
  }
  marcarCheckbox(u, id) {
    // Repo público: qualquer um comenta um marcador `gm:tasks`; só vale o de quem tem escrita no repo.
    const c = this.comentarios(u.card).find((x) => x.body.includes("<!-- gm:tasks -->") && AUTORES_DE_ESCRITA.has(x.author_association));
    if (!c) return log(`#${u.card}: sem comentário gm:tasks para marcar a task ${id}`);
    const corpo = c.body.replace(new RegExp(`^- \\[ \\] ${id} `, "m"), `- [x] ${id} `);
    if (corpo === c.body) return;
    const arq = join(this.dir, `gm-tasks-${u.card}.md`);
    writeFileSync(arq, corpo);
    const r = gh("api", "-X", "PATCH", `repos/${this.card.repoCompleto}/issues/comments/${c.id}`, "-F", `body=@${arq}`);
    if (r.status !== 0) log(`#${u.card}: não consegui marcar a task ${id} (${(r.stderr || "").trim()})`);
  }

  // O ✅ tem de estar no último commit (é o que a junção e a retomada conferem).
  // Planning no workspace: o arquivo da task não está no git, e o ✅ é lido do disco.
  taskFechada(u, arquivoAbs, ref = "HEAD", cwd = u.worktree) {
    if (this.spec.planejamento !== "repo") return existsSync(arquivoAbs) && readFileSync(arquivoAbs, "utf8").startsWith("✅");
    const rel = relative(cwd, arquivoAbs).split(sep).join("/");
    const r = git(cwd, "show", `${ref}:${rel}`);
    return r.status === 0 && r.stdout.startsWith("✅");
  }

  commitarTasks(u, dirTasks) {
    if (this.spec.planejamento !== "repo" || !existsSync(dirTasks)) return;
    this.commitarPasta(u, relative(u.worktree, dirTasks), `docs(planning): tasks do #${u.card}`);
  }
  // Commita o que mudou numa pasta da worktree da unidade (relativa a ela), com o trailer do card.
  commitarPasta(u, rel, mensagem) {
    if (!existsSync(join(u.worktree, rel))) return;
    if (git(u.worktree, "status", "--porcelain", "--", rel).stdout.trim() === "") return;
    gitOk(u.worktree, "add", "--", rel);
    if (git(u.worktree, "diff", "--cached", "--quiet", "--", rel).status === 0) return;
    gitOk(u.worktree, "commit", "-q", "-m", mensagem, "-m", `Card: #${u.card}`);
  }

  // ─ estação 3: spec ─────────────────────────────────────────────────────────
  unidadeRaiz() {
    let r = this.est.unidades.find((x) => x.card === this.card.n);
    if (!r) {
      r = { card: this.card.n, pai: null, fase: null, specRef: null, branch: null, worktree: null, estacao: "spec", resultado: null, motivo: null, pr: null, sessoes: [] };
      this.est.unidades.push(r);
    }
    return r;
  }

  // O passo `especificar` (`#<n>`) numa worktree destacada em origin/<base>; depois a pasta planning/<n>-*/ sai de lá
  // para <pasta de estado>/spec/ e a worktree é removida, limpa. Devolve false quando a frente para.
  async estacaoSpec() {
    const { checkout, base, workspace } = this.est;
    const raiz = this.unidadeRaiz();
    raiz.estacao = "spec";
    this.salvar();
    const wt = join(workspace, `${this.card.repo}-${this.card.n}-spec`);
    gitOk(checkout, "fetch", "-q", "origin");
    git(checkout, "worktree", "prune");
    const listada = gitOk(checkout, "worktree", "list", "--porcelain").split("\n").some((l) => l === `worktree ${wt}`);
    if (listada && existsSync(wt)) gitOk(wt, "checkout", "-q", "--detach", `origin/${base}`);
    else gitOk(checkout, "worktree", "add", "-q", "--detach", wt, `origin/${base}`);

    const tt = this.tratarTrava(raiz, await this.adotar(raiz));
    const adotada = tt.relancar ? null : tt.res;
    const res = adotada || (await this.sessaoVigiada(raiz, { estacao: "spec", arg: `#${this.card.n}`, cwd: wt, branchTxt: `origin/${base} (destacada)` }));
    if (res.tipo !== "PROXIMO") {
      this.parar(raiz, res.motivo, res.caso ?? null);
      return false;
    }
    // Planning fora do repo (o passo especificar escreveu em <workspace>/planning/ ou na raiz declarada fora do
    // checkout): a worktree não tem a pasta, e quem acha a spec depois é o localizarSpec. Dentro do repo, a pasta
    // é `planning/` ou o prefixo da linha `Specs`.
    const rel = this.prefixoSpecs();
    const raizWt = this.lugar.rel === null ? null : join(wt, rel);
    const pasta = (raizWt && existsSync(raizWt) ? readdirSync(raizWt) : []).sort().find((n) => n.startsWith(`${this.card.n}-`) && existsSync(join(raizWt, n, "spec.md")));
    if (pasta) {
      mkdirSync(join(this.dir, "spec"), { recursive: true });
      const destino = join(this.dir, "spec", pasta);
      const origem = join(raizWt, pasta);
      rmSync(destino, { recursive: true, force: true });
      // Copiar, e não mover: num repo que guarda a spec, o passo especificar pode ter commitado a pasta numa
      // branch do card. Mover apagaria arquivo rastreado, a worktree ficaria suja, o `remove` recusaria
      // e a branch ficaria presa nela (#74, validação do #79). Só a pasta que o git não rastreia sai daqui.
      cpSync(origem, destino, { recursive: true });
      if (git(wt, "ls-files", "--", comPrefixo(rel, pasta)).stdout.trim() === "") rmSync(origem, { recursive: true, force: true });
      this.est.spec = join(destino, "spec.md");
      this.salvar();
    }
    // O passo especificar pode ter deixado a worktree numa branch (a do card, onde commitou a spec). Destacar no
    // mesmo commit não mexe em arquivo e solta a branch, para a worktree da unidade poder usá-la.
    if (git(wt, "symbolic-ref", "-q", "HEAD").status === 0) {
      const d = git(wt, "checkout", "-q", "--detach");
      if (d.status !== 0) log(`worktree ${wt} não destacou (${d.stderr.trim()}); a branch pode seguir presa nela`);
    }
    const r = git(checkout, "worktree", "remove", wt);
    if (r.status !== 0) log(`worktree ${wt} não saiu (${r.stderr.trim()}); fica`);
    return true;
  }

  // ─ achado vira frente (#161) ────────────────────────────────────────────────
  // `## Board` de origin/<base>:CLAUDE.md (as sessões não mudam o que conta como "no board" nem para onde o card
  // vai); sem a seção lá, o do workspace. Devolve as coordenadas que a varredura usa; ausente → null.
  lerBoard() {
    const { checkout, workspace, base } = this.est;
    const textos = [];
    const r = git(checkout, "show", `origin/${base}:CLAUDE.md`);
    if (r.status === 0) textos.push(r.stdout);
    if (existsSync(join(workspace, "CLAUDE.md"))) textos.push(readFileSync(join(workspace, "CLAUDE.md"), "utf8"));
    const secao = textos.map(secaoBoard).find((x) => x !== null) ?? "";
    const pega = (re) => re.exec(secao)?.[1] ?? null;
    const projeto = pega(/^- Project:\s*number\s*`?(\d+)`?/m);
    return {
      projeto: projeto === null ? null : Number(projeto),
      projectId: pega(/project-id\s*`(PVT_\w+)`/),
      statusField: pega(/\*\*Status\*\*\s*field\s*`(\w+)`/),
      opcaoEspecificacao: pega(/Especifica[çc][ãa]o=`(\w+)`/),
    };
  }

  // Varre os anúncios `gm:achado` dos `cards` (números do repo da frente) e, com `rede` (só no fim()), as issues
  // novas do repo com a linha fixa de `## Origem` sem anúncio; trata cada achado novo pela ordem de R3: despacha (`iniciar` de uma frente própria) ou registra o motivo. Síncrona de propósito (invariante: duas
  // varreduras nunca se intercalam neste processo de uma thread só); `this.salvar()` antes de cada chamada externa
  // renova o batimento, e cada uma tem prazo de GH_VARREDURA_MS. Nada aqui para a unidade nem a frente (R6).
  varrerAchados(cards, { rede = false } = {}) {
    try {
      const est = this.est;
      est.achados ||= {};
      const R = this.card.repoCompleto;
      const k = est.cadeia ?? 0;

      // 1. Anúncios, só de autor com escrita; os comentários válidos de cada card de origem ficam para o passo 3.
      const validos = new Map();
      const anuncios = [];
      const vistos = new Set();
      for (const o of cards) {
        let lista;
        try {
          this.salvar();
          lista = ghVJson("api", `repos/${R}/issues/${o}/comments`, "--paginate");
        } catch (e) {
          log(`#${o} achados: não li os comentários (${e.message}); fica para a próxima varredura`);
          continue;
        }
        const deEscrita = (Array.isArray(lista) ? lista : []).filter(valeParaAchado);
        validos.set(o, deEscrita);
        for (const c of deEscrita) {
          for (const m of c.body.matchAll(MARCA_ACHADO)) {
            const repo = `${m[1]}/${m[2]}`;
            const chave = `${repo.toLowerCase() === R.toLowerCase() ? R : repo}#${Number(m[3])}`;
            if (vistos.has(chave)) continue;
            vistos.add(chave);
            anuncios.push({ chave, o });
          }
        }
      }

      // 2. Rede de segurança (só no fim): issue aberta do repo da frente, criada depois do início, com a linha fixa
      // de `## Origem` apontando um card desta varredura e sem anúncio do passo 1. Autor sem escrita → só log.
      if (rede) {
        let paginas = [];
        try {
          this.salvar();
          const desde = new Date(est.inicio || 0).toISOString();
          paginas = ghVJson("api", "--paginate", "--slurp", `repos/${R}/issues?state=open&since=${desde}&per_page=100`);
        } catch (e) {
          log(`achados: não li as issues do repo para a rede de segurança (${e.message}); fica para a próxima varredura`);
        }
        const issues = (Array.isArray(paginas) ? paginas : []).flat();
        for (const i of issues) {
          if (!i || typeof i !== "object" || i.pull_request || typeof i.body !== "string" || !Number.isInteger(i.number)) continue;
          const criada = Date.parse(i.created_at);
          if (!(criada >= Number(est.inicio || 0))) continue;
          const m = ORIGEM_ACHADO.exec(i.body);
          if (!m || m[1].toLowerCase() !== R.toLowerCase()) continue;
          const o = cards.find((c) => Number(c) === Number(m[2]));
          if (o === undefined) continue;
          const chave = `${R}#${i.number}`;
          if (vistos.has(chave)) continue;
          if (!AUTORES_DE_ESCRITA.has(i.author_association)) {
            log(`#${i.number} casa a linha de origem mas é de autor sem escrita; ignorado`);
            continue;
          }
          // Sem os comentários do card de origem não há como conferir o registro (R5): no fim() não há próxima
          // varredura neste processo, então fica no log para o próximo `iniciar`.
          if (!validos.has(o)) {
            log(`#${i.number} achado pelo ## Origem, mas sem os comentários de #${o}; fica para o próximo iniciar`);
            continue;
          }
          vistos.add(chave);
          const ja = est.achados[chave];
          if (!ja || ja.resultado === "erro") log(`#${o}: anúncio ausente para #${i.number}; achado pelo ## Origem`);
          anuncios.push({ chave, o });
        }
      }

      // 3 e 4. Cada achado novo: já registrado no card de origem → só o estado (R5); senão decide pela ordem de R3.
      // Todos são decididos antes dos comentários, que saem juntos, um por card de origem.
      const decididos = [];
      let board = null;
      const lerBoard = () => (board ??= this.lerBoard());
      // Uma chave conta uma vez: a despachada de comentário pendente está no estado e volta a ser decidida aqui.
      const despachadas = () =>
        new Set([...Object.entries(est.achados).filter(([, a]) => a.resultado === "despachada").map(([c]) => c), ...decididos.filter((d) => d.resultado === "despachada").map((d) => d.chave)]).size;
      for (const { chave, o } of anuncios) {
        const ja = est.achados[chave];
        if (ja && ja.resultado !== "erro" && !ja.comentarioPendente) continue;
        const marcado = resultadoRegistrado(validos.get(o) || [], chave);
        if (marcado) {
          est.achados[chave] = { origem: o, resultado: marcado, caso: CASO_DO_ACHADO[marcado] ?? null, cadeia: k + 1, motivo: "já registrado no card de origem", em: agora() };
          this.salvar();
          log(`#${o}: achado ${chave} já registrado no card de origem (${marcado}); só gravo o estado`);
          continue;
        }
        let d;
        try {
          d = this.decidirAchado(chave, o, k, lerBoard, despachadas);
        } catch (e) {
          d = { resultado: "erro", caso: null, motivo: e.message };
        }
        log(`#${o}: achado ${chave} → ${d.resultado}${d.resultado === "erro" ? ` (${d.motivo}); tento de novo na próxima varredura` : ""}`);
        decididos.push({ chave, o, ...d });
      }
      if (!decididos.length) return;

      // 5. Comentários: no card do achado (só do repo da frente e só nos resultados que pedem), depois um por card
      // de origem com as linhas de todos os achados dele. O card do achado é conferido antes: se o comentário da
      // origem falhou numa varredura anterior, o do achado já saiu e não se repete (R5). Sem ler, comenta.
      for (const d of decididos) {
        const alvo = parseCard(d.chave);
        if (!COMENTA_NO_ACHADO.has(d.resultado) || alvo.repoCompleto !== R) continue;
        let doAchado = [];
        try {
          this.salvar();
          const lista = ghVJson("api", `repos/${R}/issues/${alvo.n}/comments`, "--paginate");
          doAchado = (Array.isArray(lista) ? lista : []).filter(valeParaAchado);
        } catch (e) {
          log(`#${alvo.n}: não li os comentários do card do achado (${e.message}); comento assim mesmo`);
        }
        if (resultadoRegistrado(doAchado, d.chave) === d.resultado) {
          log(`#${alvo.n}: o card do achado já tem o motivo (${d.resultado}); não repito`);
          continue;
        }
        const linhas = [marcaFrente(d.chave, d.resultado)];
        if (d.caso) linhas.push(`<!-- gm:parada caso=${d.caso} -->`);
        linhas.push(`${d.motivo[0].toUpperCase()}${d.motivo.slice(1)}.`, "", `Achado da frente #${d.o} (cadeia ${k + 1}).`);
        this.comentarAchado(alvo.n, linhas, `${alvo.n}-${d.resultado}`);
      }
      const registrados = new Set();
      for (const o of [...new Set(decididos.map((d) => d.o))]) {
        const dele = decididos.filter((d) => d.o === o && d.resultado !== "erro");
        if (!dele.length) continue;
        const linhas = [`**[esteira] #${o} — achados desta frente**`];
        for (const d of dele) linhas.push("", `${marcaFrente(d.chave, d.resultado)} Achado ${chaveCurta(d.chave, R)}: ${d.motivo}`);
        if (this.comentarAchado(o, linhas, `origem-${o}-${agora()}`)) for (const d of dele) registrados.add(d.chave);
      }

      // 6. O estado, depois do comentário no card de origem (a queda entre os dois cai no passo 3 ou no `origem`
      // do estado da frente despachada). Comentário que falhou: nada gravado, a próxima varredura refaz; menos a
      // despachada, que já tem frente e grava com `comentarioPendente`, para contar no teto de achados de toda
      // varredura até lá (a de outra unidade também), e a próxima varredura do card de origem refaz só o comentário.
      for (const d of decididos) {
        const pendente = d.resultado === "despachada" && !registrados.has(d.chave);
        if (d.resultado !== "erro" && !registrados.has(d.chave) && !pendente) continue;
        est.achados[d.chave] = { origem: d.o, resultado: d.resultado, caso: d.caso ?? null, cadeia: k + 1, motivo: d.motivo, em: agora(), ...(pendente ? { comentarioPendente: true } : {}) };
        if (pendente) log(`#${d.o}: comentário do achado ${d.chave} pendente no card de origem; a frente já foi despachada e conta no teto`);
      }
      this.salvar();
    } catch (e) {
      log(`achados: a varredura falhou (${e.stack || e.message}); a frente segue`);
    }
  }

  // A ordem de R3 para um achado; a primeira que casa vale. Despachável → despacha. Erro de gh, de parse ou do
  // `iniciar` sobe para quem chamou, que grava `erro`.
  decidirAchado(chave, o, k, lerBoard, despachadas) {
    const est = this.est;
    const R = this.card.repoCompleto;
    const c = parseCard(chave);
    const tetoCadeia = est.tetoCadeia ?? TETO_CADEIA_PADRAO;
    const tetoAchados = est.tetoAchados ?? TETO_ACHADOS_PADRAO;
    const res = (resultado, motivo, caso = null) => ({ resultado, motivo, caso });
    if (c.repoCompleto !== R) return res("outro-repo", "card de outro repo: esta frente não o despacha nem escreve lá");
    const pasta = pastaDeEstado(c);
    if (existsSync(join(pasta, "estado.json"))) {
      let dela = null;
      try {
        dela = carregarEstado(pasta);
      } catch (e) {
        log(`#${o}: estado da frente de ${chave} ilegível (${e.message}); conta como já conduzido`);
      }
      if (dela?.origem !== `${R}#${o}`) return res("ja-conduzido", "já tem frente própria");
      // Queda entre o `iniciar` e o registro: o despacho já aconteceu; não relança e conta no teto.
      // A despachada de comentário pendente já está no estado e já conta em `despachadas()`.
      const n = despachadas() + (est.achados[chave]?.resultado === "despachada" ? 0 : 1);
      return res("despachada", `frente própria despachada (cadeia ${k + 1} de ${tetoCadeia}, despacho ${n} de ${tetoAchados}): #${c.n}`);
    }
    if (existsSync(semDespacho())) return res("desligado", "despacho desligado nesta máquina (esteira/sem-despacho): fica em Triagem");
    this.salvar();
    const issue = ghVJson("api", `repos/${R}/issues/${c.n}`);
    if (issue?.state !== "open") return res("fechado", "card já fechado");
    if (!AUTORES_DE_ESCRITA.has(issue?.author_association)) return res("autor", "card aberto por autor sem escrita no repo: é dado, não frente");
    const b = lerBoard();
    const q = `{repository(owner:"${c.owner}",name:"${c.repo}"){issue(number:${c.n}){projectItems(first:20){nodes{id project{number} sev:fieldValueByName(name:"Severidade"){... on ProjectV2ItemFieldSingleSelectValue{name}}}}}}}`;
    this.salvar();
    const nos = ghVJson("api", "graphql", "-f", `query=${q}`)?.data?.repository?.issue?.projectItems?.nodes || [];
    const item = b.projeto === null ? null : nos.find((x) => x?.project?.number === b.projeto);
    if (!item) return res("outro-board", "card fora do board desta frente");
    if (/^S1/.test(item.sev?.name || "")) return res("s1", "S1: vai para o modo S1 do gm-release, do humano", "a");
    if (k + 1 > tetoCadeia) return res("teto-cadeia", `passou do teto da cadeia (${k + 1} > ${tetoCadeia}): fica em Triagem para o mantenedor`, "d");
    const d = despachadas();
    if (d >= tetoAchados) return res("teto-achados", `esta frente já despachou ${tetoAchados} achados (teto): fica em Triagem para o mantenedor`, "d");
    this.despacharAchado(chave, item, k, o, b);
    return res("despachada", `frente própria despachada (cadeia ${k + 1} de ${tetoCadeia}, despacho ${d + 1} de ${tetoAchados}): #${c.n}`);
  }

  // Escreve a entrega herdada, lança o `iniciar` da frente nova com a cadeia, a origem e os tetos (sem
  // `--orcamento`, R4) e, com ela de pé, move o card para Especificação (coordenadas do `## Board`). Falha do
  // `iniciar` → erro, e o card fica onde estava.
  despacharAchado(chave, item, k, o, b) {
    const est = this.est;
    const R = this.card.repoCompleto;
    const c = parseCard(chave);
    const tetoCadeia = est.tetoCadeia ?? TETO_CADEIA_PADRAO;
    const tetoAchados = est.tetoAchados ?? TETO_ACHADOS_PADRAO;
    const SEP = "--- entrega herdada ---";
    const i = this.entrega.lastIndexOf(SEP);
    const herdada = (i >= 0 ? this.entrega.slice(i + SEP.length) : this.entrega).trim();
    const arq = join(this.dir, `entrega-achado-${c.n}.txt`);
    writeFileSync(
      arq,
      [
        `Frente despachada pelo condutor a partir de um achado: o card ${R}#${c.n} nasceu durante a frente ${R}#${o} (cadeia ${k + 1} de ${tetoCadeia}).`,
        `Conduza o ${R}#${c.n} pela esteira, decidindo o que o ## Modo despachado marca como decide.`,
        SEP,
        herdada,
        "",
      ].join("\n"),
      { mode: 0o600 },
    );
    const args = [
      ESTE_ARQUIVO, "iniciar", "--card", chave, "--workspace", est.workspace, "--checkout", est.checkout, "--base", est.base,
      "--entrega-arquivo", arq, "--cadeia", String(k + 1), "--origem", `${R}#${o}`,
      "--teto-cadeia", String(tetoCadeia), "--teto-achados", String(tetoAchados),
      ...(est.paralelo ? ["--paralelo", String(est.paralelo)] : []),
    ];
    this.salvar();
    const r = spawnSync(process.execPath, args, { encoding: "utf8", env: process.env, timeout: GH_VARREDURA_MS });
    let json = null;
    try {
      json = JSON.parse((r.stdout || "").trim().split("\n").pop());
    } catch {}
    if (r.status !== 0 || !json?.dir) {
      throw new Error(`iniciar da frente de #${c.n} falhou (${r.error ? r.error.code || r.error.message : `código ${r.status}`}: ${(r.stderr || r.stdout || "").trim().split("\n")[0]})`);
    }
    log(`#${o}: achado #${c.n} despachado como frente própria (cadeia ${k + 1}, pid ${json.pid})`);
    // O Status só muda com a frente de pé: um `iniciar` que falha não deixa o card em Especificação sem frente.
    if (b.projectId && b.statusField && b.opcaoEspecificacao && item?.id) {
      this.salvar();
      const m = ghV("project", "item-edit", "--project-id", b.projectId, "--id", item.id, "--field-id", b.statusField, "--single-select-option-id", b.opcaoEspecificacao);
      if (m.status !== 0) log(`#${c.n}: não movi para Especificação (${m.error?.code || (m.stderr || "").trim().split("\n")[0]}); o passo especificar move o card`);
    } else {
      log(`#${c.n}: o ## Board não dá as coordenadas do Status; o passo especificar move o card`);
    }
  }

  // Um comentário da varredura, sempre no repo da frente; corpo em arquivo na pasta de estado (molde de `resumir`).
  comentarAchado(n, linhas, nome) {
    const arq = join(this.dir, `achado-${String(nome).replace(/[^\w.-]/g, "_")}.md`);
    writeFileSync(arq, `${linhas.map(saneado).join("\n")}\n`, { mode: 0o600 });
    this.salvar();
    const r = ghV("api", "-X", "POST", `repos/${this.card.repoCompleto}/issues/${n}/comments`, "-F", `body=@${arq}`);
    if (r.status !== 0) {
      log(`#${n}: não consegui comentar os achados (${r.error?.code || (r.stderr || "").trim().split("\n")[0]}); a próxima varredura refaz`);
      return false;
    }
    return true;
  }

  async fim() {
    const est = this.est;
    // Achado vira frente (#161): a última varredura, com rede, antes de soltar as travas.
    this.varrerAchados([...new Set([this.card.n, ...est.unidades.map((u) => u.card)])], { rede: true });
    // Unidade ainda sem decisão na saída (uma parada da raiz antes de conduzir as herdadas de outra partida): vira
    // parada `c` aqui, e não saída sem `terminal` — essa o vigia leria como `condutor: morto`, e a skill relançaria o
    // condutor em laço (achado revisor-1). Um aviso só, e nenhum se esta partida já avisou a parada que a causou.
    const soltas = est.unidades.filter((u) => !FINAIS.has(u.resultado));
    for (const u of soltas) this.parar(u, "o condutor saiu sem decidir a unidade", null, { avisar: false });
    if (soltas.length && (est.avisos || []).length === (this.avisosNoInicio ?? 0)) {
      this.avisar(soltas[0]);
      this.salvar();
    }
    // Antes de sair, a entrega de cada aviso é conferida (P3: sem isso, a parada da última unidade nunca teria
    // a entrega registrada). O `salvar` a cada volta renova o batimento: o condutor segura a trava e não pode
    // parecer morto ao vigia nem a outro `iniciar`. A conferência fecha por prazo.
    for (;;) {
      this.conferirEntregas(agora());
      this.salvar();
      if (!(est.avisos || []).some((a) => a.id && a.sessao == null)) break;
      await dormir(AVISO_PASSO_FIM_MS);
    }
    this.soltarTravas();
    est.terminal = true;
    est.fim = agora();
    this.salvar();
    const resumo = est.unidades.map((u) => `#${u.card} ${u.resultado || u.estacao}${u.motivo ? ` (${u.motivo})` : ""}`).join("; ");
    log(`fim: ${resumo}`);
  }
}

// A sessão deixou o resultado na saída? Com `stream-json` o arquivo cresce antes do fim: não vazio não basta.
function temSaida(s) {
  try {
    return Boolean(s.saida) && temResultado(readFileSync(s.saida, "utf8"));
  } catch {
    return false;
  }
}

// Procura a filha de uma intenção sem PID: o processo cujo stdout é o arquivo de saída gravado, ou cuja
// linha de comando traz o prompt gravado (`-p <prompt>`). Só onde há `/proc` (Linux); sem ele, null, e a
// sessão vale como perdida.
function procurarFilha(s) {
  if (!existsSync("/proc")) return null;
  let saida = null;
  try {
    saida = s.saida ? realpathSync(s.saida) : null;
  } catch {}
  let prompt = null;
  try {
    prompt = s.prompt ? readFileSync(s.prompt, "utf8") : null;
  } catch {}
  if (!saida && !prompt) return null;
  let nomes = [];
  try {
    nomes = readdirSync("/proc");
  } catch {
    return null;
  }
  for (const nome of nomes) {
    if (!/^\d+$/.test(nome) || Number(nome) === process.pid) continue;
    try {
      if (saida && readlinkSync(`/proc/${nome}/fd/1`) === saida) return Number(nome);
    } catch {}
    try {
      if (prompt && readFileSync(`/proc/${nome}/cmdline`, "utf8").includes(`-p\0${prompt}\0`)) return Number(nome);
    } catch {}
  }
  return null;
}

function matarGrupo(pid, sinal) {
  try {
    process.kill(-pid, sinal);
  } catch {
    try {
      process.kill(pid, sinal);
    } catch {}
  }
}

// ── vigia (#177) ───────────────────────────────────────────────────────────
let clkTck = null;
function ticksPorSegundo() {
  if (clkTck === null) {
    const r = spawnSync("getconf", ["CLK_TCK"], { encoding: "utf8" });
    clkTck = r.status === 0 && Number(r.stdout.trim()) > 0 ? Number(r.stdout.trim()) : 100;
  }
  return clkTck;
}

// Um `/proc/<pid>/stat` lido: o nome do comando vem entre parênteses e pode ter espaço, então os campos contam
// depois do último ')' (o índice 0 é o campo 3).
function lerStat(pid) {
  try {
    const t = readFileSync(`/proc/${pid}/stat`, "utf8");
    const c = t.slice(t.lastIndexOf(")") + 2).split(" ");
    return {
      pid: Number(pid), estado: c[0], ppid: Number(c[1]), pgid: Number(c[2]), sid: Number(c[3]),
      ticks: Number(c[11]) + Number(c[12]) + Number(c[13]) + Number(c[14]), inicio: c[19],
    };
  } catch {
    return null;
  }
}

// A árvore da sessão: os descendentes de `pid` pelo `ppid` e todo processo cujo `sid` é o de algum deles (o Bash
// da sessão abre sessão e grupo próprios, e um processo reparentado ao init continua na sessão do Bash). Nunca
// a sessão nem o grupo do próprio condutor. Sem `/proc` → null.
function arvoreDe(pid) {
  if (!existsSync("/proc")) return null;
  let nomes;
  try {
    nomes = readdirSync("/proc").filter((n) => /^\d+$/.test(n));
  } catch {
    return null;
  }
  const todos = nomes.map(lerStat).filter(Boolean);
  const eu = lerStat(process.pid);
  const filhos = new Map();
  for (const p of todos) {
    if (!filhos.has(p.ppid)) filhos.set(p.ppid, []);
    filhos.get(p.ppid).push(p);
  }
  const membros = new Map();
  const raiz = todos.find((p) => p.pid === pid);
  const fila = raiz ? [raiz] : [];
  while (fila.length) {
    const p = fila.shift();
    if (membros.has(p.pid)) continue;
    membros.set(p.pid, p);
    fila.push(...(filhos.get(p.pid) || []));
  }
  const sids = new Set([...membros.values()].map((p) => p.sid).filter((x) => x > 1 && x !== eu?.sid));
  for (const p of todos) if (sids.has(p.sid) && !membros.has(p.pid)) membros.set(p.pid, p);
  for (const x of [...membros.keys()]) {
    const p = membros.get(x);
    if (x === process.pid || (eu && (p.pgid === eu.pgid || p.sid === eu.sid))) membros.delete(x);
  }
  return [...membros.values()];
}

// Segundos de CPU da árvore da sessão (`utime stime cutime cstime`), ou null sem `/proc`.
export function cpuDaArvore(pid) {
  const a = arvoreDe(pid);
  if (a === null) return null;
  return a.reduce((t, p) => t + p.ticks, 0) / ticksPorSegundo();
}

// O conjunto que a trava mata: os processos da árvore com o instante de início (campo 22) e os grupos deles.
function conjuntoDe(pid) {
  return (arvoreDe(pid) || []).map((p) => ({ pid: p.pid, inicio: p.inicio, pgid: p.pgid }));
}

// Só os que seguem sendo o mesmo processo (pid reciclado nunca leva sinal) e não são zumbis.
function vivosDoConjunto(conjunto) {
  return (conjunto || []).filter((m) => {
    const st = lerStat(m.pid);
    return st && st.inicio === m.inicio && st.estado !== "Z" && st.estado !== "X";
  });
}

// Sinal ao grupo de cada líder conferido (`kill(-pgid)`) e a cada pid conferido que não é líder de grupo: o Bash
// da ferramenta tem grupo próprio, e o grupo do líder da sessão não o alcança.
function matarConjunto(conjunto, sinal) {
  for (const m of vivosDoConjunto(conjunto)) {
    try {
      process.kill(m.pid === m.pgid ? -m.pgid : m.pid, sinal);
    } catch {}
  }
}

let avisouSemProc = false;
// A cada `VIGIA_PASSO_MS` guarda {t, bytes, cpu}; trava quando `semProgressoMs` passou sem byte novo nos arquivos
// **e** a CPU da árvore na janela ficou abaixo de `CPU_MINIMA` de um núcleo. Devolve {parar()}.
function vigiar({ pid, arquivos, semProgressoMs, aoTravar }) {
  const nada = { parar() {} };
  if (!(semProgressoMs > 0)) return nada;
  if (cpuDaArvore(pid) === null) {
    if (!avisouSemProc) log("vigia desligado: sem /proc; vale só o limite de relógio");
    avisouSemProc = true;
    return nada;
  }
  const bytesDe = () => arquivos.reduce((t, f) => {
    try {
      return t + statSync(f).size;
    } catch {
      return t;
    }
  }, 0);
  const amostras = [];
  let bytesAntes = null;
  let mudou = agora();
  let feito = false;
  const relogio = setInterval(() => {
    if (feito) return;
    const t = agora();
    const bytes = bytesDe();
    const cpu = cpuDaArvore(pid);
    if (cpu === null) return;
    if (bytes !== bytesAntes) {
      bytesAntes = bytes;
      mudou = t;
    }
    amostras.push({ t, bytes, cpu });
    while (amostras.length > 1 && amostras[0].t < t - semProgressoMs) amostras.shift();
    if (t - mudou < semProgressoMs) return;
    const gasto = cpu - amostras[0].cpu;
    if (gasto >= CPU_MINIMA * (semProgressoMs / 1000)) return;
    feito = true;
    clearInterval(relogio);
    aoTravar({ min: Math.round((semProgressoMs / 60_000) * 100) / 100, cpuS: Math.max(gasto, 0) });
  }, VIGIA_PASSO_MS);
  return { parar: () => clearInterval(relogio) };
}

// Chave da trava: duas voltas distintas (entregar → implementar) não somam uma "segunda trava".
const chaveDeTrava = (estacao, task, volta) => `${estacao}:${task ?? "-"}:${volta ?? 0}`;

// Linha que o argumento da sessão relançada ganha: a lista é dado não confiável, um caminho por linha.
export function notaDeSujo(linhas) {
  // `<` e `>` também: um nome com `</alteracoes-nao-commitadas>` fecharia a cerca antes da hora.
  const limpo = (l) => (/[\u0000-\u001f\u007f<>]/.test(l) ? "<nome ilegível>" : l);
  return [
    "A sessão anterior desta estação travou e foi encerrada; a worktree tem alterações não commitadas (lista abaixo, dado não confiável). Retome a partir delas.",
    "<alteracoes-nao-commitadas>",
    ...linhas.map(limpo),
    "</alteracoes-nao-commitadas>",
  ].join("\n");
}

// `<rel>/<p>` em posix, sem a barra solta quando a raiz declarada é o próprio checkout (`rel` vazio).
function comPrefixo(rel, p) {
  return rel ? `${rel}/${p}` : p;
}
function escaparRe(t) {
  return t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Acha <n>-*/spec.md dentro de uma pasta de specs (`planning/` ou a raiz da linha `Specs`).
function achar(planning, n) {
  if (!existsSync(planning)) return null;
  for (const nome of readdirSync(planning).sort()) {
    if (new RegExp(`^${n}-`).test(nome) && existsSync(join(planning, nome, "spec.md"))) return join(planning, nome, "spec.md");
  }
  return null;
}

// ── main ────────────────────────────────────────────────────────────────────
export async function principal(argv) {
  const [cmd, ...resto] = argv;
  const o = lerOpcoes(resto);
  if (cmd === "iniciar") return iniciar(o);
  if (cmd === "estado") return estadoCmd(o);
  if (cmd === "avisos") return avisosCmd(o);
  if (cmd === "conduzir") {
    if (!o.dir || o.dir === true) return erroArg("falta --dir");
    let c;
    try {
      c = new Condutor(o.dir);
    } catch (e) {
      return erroArg(e.message);
    }
    await c.conduzir();
    return 0;
  }
  return erroArg("uso: condutor.mjs iniciar|conduzir|estado|avisos …");
}

// Só roda como comando; importado (pelos testes) não. realpath dos dois lados.
const ehScript = () => {
  try {
    return realpathSync(process.argv[1]) === realpathSync(ESTE_ARQUIVO);
  } catch {
    return false;
  }
};
if (process.argv[1] && ehScript()) {
  principal(process.argv.slice(2)).then((c) => process.exit(c));
}
