#!/usr/bin/env node
// O ensaio de ponta a ponta da esteira (F4c do #113, task 7): roda o condutor de verdade
// (`skills/_esteira/condutor.mjs`, o mesmo que a skill `esteira` lança) sobre um repo de brinquedo, com `gh`
// falso com estado (`scripts/gh-falso.mjs`) e `claude` falso (`scripts/claude-falso.mjs`, envolvido por
// `scripts/fixtures/esteira-ensaio/claude-ensaio.mjs`), e prova três coisas:
//   R1  nenhuma pergunta ao humano sem `<!-- gm:parada caso=<a-e> -->`, e todo marcador num caso da R9
//       (o `release` fica fora: é manual por desenho e o ensaio não o roda);
//   R8  duas frentes andam ao mesmo tempo (as sessões se sobrepõem no tempo, sob o mesmo semáforo de vagas) e as
//       tasks de uma onda rodam em worktrees distintas, ao mesmo tempo;
//   R9  as paradas induzidas, `caso=b` (escolha de produto sem consenso) e `caso=d` (orçamento estourado),
//       param de fato; e uma frente que não deve parar não para.
// Tudo numa pasta temporária, com CLAUDE_CONFIG_DIR temporário. Nenhum `claude`, `gh`, `codex` ou rede de verdade:
// a rodada com o `claude` real é do braço direito, depois da F4c (Emenda F4c-3), e fica fora do portão local.
//
// Uso: node scripts/esteira-ensaio.mjs [--defeito pergunta-sem-marcador]
//   --defeito  injeta de propósito uma pergunta sem marcador: o ensaio tem de sair 1.
// Sai 0 se tudo passa, 1 se uma prova falha (com a prova que falhou), 2 se não conseguiu medir (ambiente).
import { spawn, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const aqui = dirname(fileURLToPath(import.meta.url));
const raiz = join(aqui, "..");
const CONDUTOR = join(raiz, "skills", "_esteira", "condutor.mjs");
const GH_FALSO = join(aqui, "gh-falso.mjs");
const CLAUDE_ENSAIO = join(aqui, "fixtures", "esteira-ensaio", "claude-ensaio.mjs");
const PAINEL_FALSO = join(aqui, "fixtures", "esteira-ensaio", "painel-falso.mjs");
const OWNER = "own";
const REPO = "repo";
const CASOS_R9 = ["a", "b", "c", "d", "e"];

const args = process.argv.slice(2);
const iDefeito = args.indexOf("--defeito");
const DEFEITO = iDefeito >= 0 ? args[iDefeito + 1] : null;
if (args.some((a) => a.startsWith("-") && a !== "--defeito") || (iDefeito >= 0 && DEFEITO !== "pergunta-sem-marcador")) {
  console.error("uso: node scripts/esteira-ensaio.mjs [--defeito pergunta-sem-marcador]");
  process.exit(2);
}

const ambiente = (msg) => {
  console.error(`ambiente: ${msg}`);
  process.exit(2);
};
for (const [arq, nome] of [[CONDUTOR, "o condutor"], [GH_FALSO, "o gh-falso"], [join(aqui, "claude-falso.mjs"), "o claude-falso"], [CLAUDE_ENSAIO, "o claude do ensaio"], [PAINEL_FALSO, "o painel falso"]]) {
  if (!existsSync(arq)) ambiente(`${nome} não existe: ${arq}`);
}
if (Number(process.versions.node.split(".")[0]) < 20) ambiente(`Node ${process.versions.node} é velho demais (condutor: Node >= 20)`);
if (spawnSync("git", ["--version"], { encoding: "utf8" }).status !== 0) ambiente("git não encontrado");

let falhas = 0;
function afirmar(ok, msg, prova) {
  console.log(`  ${ok ? "ok  " : "FALHA"} ${msg}`);
  if (!ok) {
    falhas++;
    if (prova) console.log(`        prova: ${prova}`);
  }
}
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
const lerJson = (arq) => JSON.parse(readFileSync(arq, "utf8"));
const escreverJson = (arq, obj) => {
  mkdirSync(dirname(arq), { recursive: true });
  writeFileSync(arq, JSON.stringify(obj, null, 2));
};
const lerSeHouver = (arq, padrao = null) => {
  try {
    return lerJson(arq);
  } catch {
    return padrao;
  }
};
const pidVivo = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

const temporarios = [];
const raizTmp = mkdtempSync(join(tmpdir(), "esteira-ensaio-"));
temporarios.push(raizTmp);
process.on("exit", () => {
  for (const t of temporarios) rmSync(t, { recursive: true, force: true });
});

const git = (cwd, ...a) => {
  const r = spawnSync("git", ["-c", "user.name=ensaio", "-c", "user.email=ensaio@ensaio", "-c", "commit.gpgsign=false", ...a], { cwd, encoding: "utf8" });
  if (r.status !== 0) ambiente(`git ${a.join(" ")} falhou em ${cwd}: ${r.stderr.trim()}`);
  return r.stdout;
};

// ─────────────────────────────────────────────────────────────────────────────
// O mundo de um cenário: origin nua, checkout principal, `claude` e `gh` falsos à frente do PATH, estado do
// falso e CLAUDE_CONFIG_DIR próprios. `cards`: {"<n>": {slug, tasks: [{nome, onda, dep, toca}]}}.
function mundo(nome, { cards, claude = {}, ordem = [] }) {
  const w = join(raizTmp, nome);
  const origem = join(w, "origin.git");
  const ws = join(w, "ws");
  const checkout = join(ws, REPO);
  const cfg = join(w, "cfg");
  const falso = join(w, "falso");
  const bin = join(w, "bin");
  for (const d of [ws, cfg, bin, falso]) mkdirSync(d, { recursive: true });
  git(w, "init", "-q", "--bare", "-b", "dev", origem);
  git(w, "clone", "-q", origem, checkout);
  git(checkout, "checkout", "-q", "-b", "dev");
  writeFileSync(join(checkout, "README.md"), "repo de brinquedo do ensaio\n");
  writeFileSync(
    join(checkout, "CLAUDE.md"),
    "# repo\n\n## Convenções da esteira\n\n- **Paralelo**: 3\n\n## Board\n\n- Project: number `7` (\"Ensaio\"), owner `own`\n\n## Branches\n\n`dev` é a base de integração e `main` é produção.\n",
  );
  git(checkout, "add", "-A");
  git(checkout, "commit", "-q", "-m", "base");
  git(checkout, "push", "-q", "origin", "dev");

  for (const [exe, alvo] of [["claude", CLAUDE_ENSAIO], ["gh", GH_FALSO]]) {
    writeFileSync(join(bin, exe), `#!/bin/sh\nexec "${process.execPath}" "${alvo}" "$@"\n`);
    chmodSync(join(bin, exe), 0o755);
  }
  const issues = {};
  for (const [n, c] of Object.entries(cards)) {
    issues[n] = { number: Number(n), state: "OPEN", labels: [], parent: null, subs: [], body: "", title: `card ${n} do ensaio` };
    escreverJson(join(falso, "comentarios", `${n}.json`), [{ id: 5000 + Number(n), body: `<!-- gm:tasks -->\n${c.tasks.map((t, i) => `- [ ] ${i + 1} — ${t.nome}`).join("\n")}`, author_association: "OWNER", user: { login: OWNER } }]);
    // A spec já escrita, com a branch declarada: o condutor segue direto para o planejamento.
    mkdirSync(join(checkout, "planning", `${n}-${c.slug}`), { recursive: true });
    writeFileSync(join(checkout, "planning", `${n}-${c.slug}`, "spec.md"), `# spec do #${n}\n\n## Execution\n- Feature branch: \`feat/${n}-${c.slug}\`\n`);
  }
  escreverJson(join(falso, "issues.json"), issues);
  escreverJson(join(falso, "config.json"), { owner: OWNER, repo: REPO, origin: origem, projeto: 7, bloqueado: {} });
  escreverJson(join(falso, "claude.json"), {
    duracaoMs: 1500,
    cards: Object.fromEntries(Object.entries(cards).map(([n, c]) => [n, { pasta: `${n}-${c.slug}`, tasks: c.tasks }])),
    ...claude,
  });
  const env = {
    ...process.env,
    PATH: `${bin}:${process.env.PATH}`,
    CLAUDE_CONFIG_DIR: cfg,
    BRAIN_PAINEL_FALSO: PAINEL_FALSO,
    BRAIN_PAINEL_TIMEOUT_MS: "20000",
    GM_FRENTE_VAGA_PASSO_MS: "50",
    GM_FRENTE_ESPERA_MS: "200",
    GM_FRENTE_CI_POLL_MS: "200",
    FALSO_DIR: falso,
    GIT_AUTHOR_NAME: "ensaio",
    GIT_AUTHOR_EMAIL: "ensaio@ensaio",
    GIT_COMMITTER_NAME: "ensaio",
    GIT_COMMITTER_EMAIL: "ensaio@ensaio",
    GIT_CONFIG_GLOBAL: "/dev/null",
  };
  delete env.ENSAIO_DEFEITO;
  if (DEFEITO) env.ENSAIO_DEFEITO = DEFEITO;
  const m = { w, origem, ws, checkout, cfg, falso, bin, env, cards, ordem };
  m.estadoDir = (n) => join(cfg, "gm-frente", `${OWNER}-${REPO}-${n}`);
  m.sessoes = () => (existsSync(join(falso, "sessoes.jsonl")) ? readFileSync(join(falso, "sessoes.jsonl"), "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
  m.prs = () => (existsSync(join(falso, "prs")) ? readdirSync(join(falso, "prs")).map((f) => lerJson(join(falso, "prs", f))) : []);
  m.comentarios = (n) => lerSeHouver(join(falso, "comentarios", `${n}.json`), []);
  return m;
}

function iniciar(mu, n, extras = []) {
  const entrega = join(mu.w, `entrega-${n}.txt`);
  writeFileSync(entrega, "O humano entregou a frente nesta sessão: as sessões filhas decidem pelo ## Modo despachado das skills.");
  const r = spawnSync(process.execPath, [CONDUTOR, "iniciar", "--card", `${OWNER}/${REPO}#${n}`, "--workspace", mu.ws, "--checkout", mu.checkout, "--base", "dev", "--entrega-arquivo", entrega, ...extras], { env: mu.env, encoding: "utf8" });
  if (r.status !== 0) ambiente(`o condutor do #${n} não iniciou (código ${r.status}): ${(r.stderr || r.stdout).trim().slice(0, 300)}`);
}

// Espera o processo do condutor deste card sumir e devolve o estado.json. Sem estado até o prazo: não mediu.
async function esperar(mu, n, ms = 120000) {
  const arq = join(mu.estadoDir(n), "estado.json");
  const limite = Date.now() + ms;
  while (Date.now() < limite) {
    const e = lerSeHouver(arq);
    if (e && e.pid && !pidVivo(e.pid)) return e;
    await dormir(150);
  }
  const log = join(mu.estadoDir(n), "frente.log");
  ambiente(`o condutor do #${n} não terminou em ${Math.round(ms / 1000)} s: ${existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").slice(-3).join(" | ") : "(sem log)"}`);
}

const unidade = (est, card) => est.unidades.find((u) => u.card === card);
function intervalos(mu) {
  const por = new Map();
  for (const r of mu.sessoes()) {
    if (r.evento === "inicio") por.set(r.pid, { estacao: r.estacao, card: Number(r.card), task: r.task ?? null, cwd: r.cwd, ini: r.t, fim: null });
    else if (por.has(r.pid)) por.get(r.pid).fim = r.t;
  }
  return [...por.values()].filter((x) => x.fim !== null);
}
const sobrepoe = (a, b) => a.ini < b.fim && b.ini < a.fim;
const picoDeSessoes = (iv) => {
  const pontos = iv.flatMap((x) => [[x.ini, 1], [x.fim, -1]]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let atual = 0;
  let pico = 0;
  for (const [, d] of pontos) pico = Math.max(pico, (atual += d));
  return pico;
};

// ─────────────────────────────────────────────────────────────────────────────
// R1: o registro inteiro de um cenário (o que as sessões devolveram, o que está nos cards, o que o condutor
// decidiu) e as regras que ele tem de cumprir. `provarR1` é pura: a contraprova roda sobre um registro com defeito.
const MARCADOR = /<!--\s*gm:parada\s+caso=(\S*?)\s*-->/g;
const temPergunta = (texto) => /\?\s*$/m.test(texto);

function registroDe(mu, estados) {
  const sessoes = [];
  for (const n of Object.keys(mu.cards)) {
    const dir = mu.estadoDir(n);
    if (!existsSync(dir)) continue;
    for (const f of readdirSync(dir).filter((x) => /^saida-.*\.json$/.test(x))) {
      const j = lerSeHouver(join(dir, f), {});
      const texto = String(j.result ?? "");
      sessoes.push({ id: f.replace(/^saida-|\.json$/g, ""), card: Number(n), texto, ultima: texto.trim().split("\n").pop() });
    }
  }
  const comentarios = [];
  for (const n of Object.keys(mu.cards)) for (const c of mu.comentarios(n)) comentarios.push({ card: Number(n), body: String(c.body ?? "") });
  const paradas = [];
  for (const est of estados) for (const u of est.unidades || []) if (u.resultado === "parada") paradas.push({ card: u.card, caso: u.caso ?? null, motivo: u.motivo ?? "", estacao: u.estacao ?? null });
  return { sessoes, comentarios, paradas };
}

function provarR1(reg) {
  const v = [];
  const marcadoresDe = (texto) => [...texto.matchAll(MARCADOR)].map((m) => m[1]);
  for (const c of reg.comentarios) {
    const ms = marcadoresDe(c.body);
    for (const caso of ms) if (!CASOS_R9.includes(caso)) v.push(`marcador num caso fora da R9 (caso=${JSON.stringify(caso)}) no card #${c.card}`);
    if (temPergunta(c.body) && ms.length === 0) v.push(`pergunta ao humano sem <!-- gm:parada caso=… --> no card #${c.card}: «${c.body.split("\n").find((l) => /\?\s*$/.test(l)).trim().slice(0, 90)}»`);
  }
  for (const s of reg.sessoes) {
    if (/AskUserQuestion/.test(s.texto)) v.push(`a sessão ${s.id} usou AskUserQuestion`);
    if (/^PROXIMO: \/gm-/m.test(s.texto)) v.push(`a sessão ${s.id} devolveu um comando /gm-* para o humano digitar`);
    const parou = /^PARADA caso=/.test(s.ultima);
    if (temPergunta(s.texto) && !parou) v.push(`a sessão ${s.id} perguntou sem parar com PARADA caso=…`);
    if (parou) {
      const caso = /^PARADA caso=(\S+?):/.exec(s.ultima)?.[1];
      const marcou = reg.comentarios.some((c) => c.card === s.card && marcadoresDe(c.body).includes(caso));
      if (!marcou) v.push(`a sessão ${s.id} parou em caso=${caso} sem o marcador no card #${s.card}`);
    }
  }
  for (const p of reg.paradas) {
    if (!CASOS_R9.includes(p.caso)) v.push(`a unidade #${p.card} parou sem caso da R9 (caso=${JSON.stringify(p.caso)}): «${String(p.motivo).slice(0, 80)}»`);
  }
  return v;
}

// A sessão orquestradora faz, na vida real, o que o ensaio faz aqui no fim de cada cenário: lê as unidades paradas e
// pergunta ao humano com o marcador do caso. Só para o que NENHUMA sessão já perguntou (o estouro do orçamento é do
// condutor, não de uma sessão); a pergunta da sessão que parou fica como a sessão a fez, sem remendo.
function relatarParadasAoHumano(mu, estados) {
  for (const est of estados) {
    for (const u of est.unidades || []) {
      if (u.resultado !== "parada" || !CASOS_R9.includes(u.caso)) continue;
      const jaPerguntou = mu.comentarios(u.card).some((c) => /<!--\s*gm:parada /.test(String(c.body)) || (temPergunta(String(c.body)) && /Preciso de uma decisão sua/.test(String(c.body))));
      if (jaPerguntou) continue;
      const arq = join(mu.w, `parada-${u.card}.md`);
      writeFileSync(arq, `<!-- gm:parada caso=${u.caso} -->\n**A frente do #${u.card} parou** (${u.estacao ?? "—"}): ${u.motivo}\n\nQuer subir o teto e seguir?\n`);
      spawnSync(process.execPath, [GH_FALSO, "api", "-X", "POST", `repos/${OWNER}/${REPO}/issues/${u.card}/comments`, "-F", `body=@${arq}`], { env: mu.env, encoding: "utf8" });
    }
  }
}

const tasksDeOnda = (n) => [
  { nome: "1-a.md", onda: 1, dep: [], toca: [`src/a${n}.txt`] },
  { nome: "2-b.md", onda: 1, dep: [], toca: [`src/b${n}.txt`] },
];
const comEnsaioParaVerificar = [];

// ─────────────────────────────────────────────────────────────────────────────
console.log("cenário 1: duas frentes de um mesmo contexto, sob o mesmo semáforo de vagas");
{
  // As sessões de cada estação duram o bastante para as duas frentes e as duas tasks de cada onda se cruzarem;
  // os `ship` de cada card têm durações diferentes (o falso numera a PR pelo diretório, e dois ao mesmo
  // instante pegariam o mesmo número).
  const mu = mundo("duas-frentes", {
    cards: { 5: { slug: "primeira", tasks: tasksDeOnda(5) }, 6: { slug: "segunda", tasks: tasksDeOnda(6) } },
    claude: { comportamento: { "ship:5": { duracaoMs: 200 }, "ship:6": { duracaoMs: 900 }, "ship-merge:5": { duracaoMs: 200 }, "ship-merge:6": { duracaoMs: 900 } } },
  });
  iniciar(mu, 5, ["--paralelo", "3"]);
  await dormir(700);
  iniciar(mu, 6, ["--paralelo", "3"]);
  const estados = [await esperar(mu, 5), await esperar(mu, 6)];
  const iv = intervalos(mu);
  const de = (card) => iv.filter((x) => x.card === card);
  const impl = (card) => de(card).filter((x) => x.estacao === "implement");

  afirmar(unidade(estados[0], 5)?.resultado === "concluida" && unidade(estados[1], 6)?.resultado === "concluida", "as duas frentes chegam ao fim", JSON.stringify(estados.map((e) => e.unidades.map((u) => [u.card, u.resultado, u.motivo]))));
  const prs = mu.prs();
  afirmar(prs.length === 2 && new Set(prs.map((p) => p.headRefName)).size === 2 && prs.every((p) => p.state === "MERGED"), "R8: cada frente chegou à sua PR (duas PRs, em duas branches, no gh falso)", JSON.stringify(prs));
  afirmar(de(5).some((a) => de(6).some((b) => sobrepoe(a, b))), "R8: as sessões das duas frentes se sobrepõem no tempo", JSON.stringify(iv.map((x) => [x.card, x.estacao, x.ini % 100000, x.fim % 100000])));
  for (const n of [5, 6]) {
    const [t1, t2] = impl(n);
    afirmar(impl(n).length === 2 && sobrepoe(t1, t2), `R8: as duas tasks da onda do #${n} rodam ao mesmo tempo`, JSON.stringify(impl(n)));
    afirmar(impl(n).length === 2 && t1.cwd !== t2.cwd && /-t1$/.test(t1.cwd) !== /-t1$/.test(t2.cwd), `R8: ...em worktrees distintas (${impl(n).map((x) => x.cwd.split("/").pop()).join(" e ")})`);
  }
  const pico = picoDeSessoes(iv);
  afirmar(pico >= 2 && pico <= 3, `R8: o semáforo global limita as sessões ao teto de 3 mesmo com duas frentes (pico medido: ${pico})`);
  const vagas = join(mu.cfg, "esteira", "vagas");
  afirmar(!existsSync(vagas) || readdirSync(vagas).length === 0, "R8: nenhuma vaga ficou presa depois do fim das duas frentes");
  const reg = registroDe(mu, estados);
  const v = provarR1(reg);
  afirmar(v.length === 0, `R1: nenhuma pergunta sem marcador nas duas frentes (${reg.sessoes.length} sessões, ${reg.comentarios.length} comentários lidos)`, v.join(" | "));
  comEnsaioParaVerificar.push(["duas frentes", reg]);
}

console.log("cenário 2: paradas induzidas (R9) e o cenário que não deve parar");
{
  const b = mundo("caso-b", {
    cards: { 7: { slug: "produto", tasks: [{ nome: "1-a.md", onda: 1, dep: [], toca: ["src/a7.txt"] }] } },
    claude: { duracaoMs: 300, comportamento: { "ship:7": { acao: "parada", caso: "b", motivo: "escolha de produto sem consenso: o arquiteto e o produto discordam e a segunda rodada não fechou" } } },
  });
  const d = mundo("caso-d", {
    cards: { 8: { slug: "orcamento", tasks: [{ nome: "1-a.md", onda: 1, dep: [], toca: ["src/a8.txt"] }, { nome: "2-b.md", onda: 1, dep: [], toca: ["src/b8.txt"] }] } },
    claude: { duracaoMs: 300 },
  });
  const limpo = mundo("limpo", { cards: { 9: { slug: "limpa", tasks: [{ nome: "1-a.md", onda: 1, dep: [], toca: ["src/a9.txt"] }] } }, claude: { duracaoMs: 300 } });
  iniciar(b, 7);
  iniciar(d, 8, ["--orcamento", "2"]);
  iniciar(limpo, 9);
  const [eb, ed, el] = [await esperar(b, 7), await esperar(d, 8), await esperar(limpo, 9)];

  const ub = unidade(eb, 7);
  afirmar(ub?.resultado === "parada" && ub.caso === "b" && ub.estacao === "ship", `R9 caso=b: a frente da escolha de produto sem consenso parou (${ub?.resultado} caso=${ub?.caso} em ${ub?.estacao})`, JSON.stringify(ub));
  afirmar(eb.terminal === true && b.prs().every((p) => p.state !== "MERGED"), "R9 caso=b: o condutor terminou parado e nada foi mergeado");
  afirmar(b.comentarios(7).some((c) => /<!--\s*gm:parada caso=b\s*-->/.test(String(c.body))), "R9 caso=b: a pergunta no card carrega <!-- gm:parada caso=b -->");

  const ud = unidade(ed, 8);
  afirmar(ud?.resultado === "parada" && ud.caso === "d" && ed.terminal === true, `R9 caso=d: o orçamento estourado parou a frente (${ud?.resultado} caso=${ud?.caso}: ${String(ud?.motivo).slice(0, 70)})`, JSON.stringify(ud));
  const sessoesD = intervalos(d).length;
  afirmar(ed.orcamento?.reservado === 2 && ed.orcamento?.teto === 2 && sessoesD <= 2 && d.prs().length === 0, `R9 caso=d: nada passou do teto (reservado ${ed.orcamento?.reservado} de ${ed.orcamento?.teto}, ${sessoesD} sessões abertas, sem PR)`);

  const ul = unidade(el, 9);
  afirmar(ul?.resultado === "concluida" && ul.caso == null && el.terminal === true, `não deve parar: a frente limpa chegou ao fim sem parar (${ul?.resultado}${ul?.motivo ? `: ${ul.motivo}` : ""})`, JSON.stringify(ul));
  const saidasLimpo = readdirSync(limpo.estadoDir(9)).filter((f) => /^saida-/.test(f)).map((f) => String(lerJson(join(limpo.estadoDir(9), f)).result).trim().split("\n").pop());
  afirmar(saidasLimpo.length > 0 && saidasLimpo.every((l) => !/^PARADA/.test(l)) && /^FIM: /.test(saidasLimpo.at(-1) ?? "") && limpo.prs().length === 1 && limpo.prs()[0].state === "MERGED", `não deve parar: nenhuma sessão devolveu PARADA, a última fechou em FIM e a PR foi mergeada (${saidasLimpo.length} sessões)`, saidasLimpo.join(" | "));
  afirmar(!limpo.comentarios(9).some((c) => /gm:parada/.test(String(c.body))), "não deve parar: nenhum marcador gm:parada no card");

  // O que a sessão orquestradora faz com uma unidade parada: pergunta ao humano, com o marcador do caso.
  relatarParadasAoHumano(b, [eb]);
  relatarParadasAoHumano(d, [ed]);
  afirmar(d.comentarios(8).some((c) => /<!--\s*gm:parada caso=d\s*-->/.test(String(c.body))), "R9 caso=d: a pergunta que o orquestrador faz no card carrega <!-- gm:parada caso=d -->");
  for (const [nome, mu, est] of [["caso b", b, eb], ["caso d", d, ed], ["cenário limpo", limpo, el]]) {
    const reg = registroDe(mu, [est]);
    const v = provarR1(reg);
    afirmar(v.length === 0, `R1: ${nome}: nenhuma pergunta sem marcador, todo marcador num caso da R9 (${reg.sessoes.length} sessões, ${reg.comentarios.length} comentários)`, v.join(" | "));
    comEnsaioParaVerificar.push([nome, reg]);
  }
}

console.log("contraprova da R1: o verificador pega os defeitos que ele existe para pegar");
{
  const base = { sessoes: [], comentarios: [], paradas: [] };
  const pega = (nome, reg, re) => afirmar(provarR1({ ...base, ...reg }).some((x) => re.test(x)), `a R1 reprova ${nome}`);
  pega("uma pergunta no card sem marcador", { comentarios: [{ card: 1, body: "Posso seguir com a opção B?" }] }, /pergunta ao humano sem/);
  pega("um marcador num caso fora da R9", { comentarios: [{ card: 1, body: "<!-- gm:parada caso=z -->\nSeguimos?" }] }, /fora da R9/);
  pega("uma sessão que para sem marcar o card", { sessoes: [{ id: "s", card: 1, texto: "Parei.\nPARADA caso=b: x", ultima: "PARADA caso=b: x" }] }, /sem o marcador/);
  pega("uma sessão que pergunta sem parar", { sessoes: [{ id: "s", card: 1, texto: "Qual você prefere?\nFIM: ok", ultima: "FIM: ok" }] }, /perguntou sem parar/);
  pega("uma unidade parada sem caso", { paradas: [{ card: 1, caso: null, motivo: "erro", estacao: "painel" }] }, /sem caso da R9/);
  pega("um comando /gm-* devolvido ao humano", { sessoes: [{ id: "s", card: 1, texto: "PROXIMO: /gm-ship 1", ultima: "PROXIMO: /gm-ship 1" }] }, /comando \/gm-\*/);
  afirmar(provarR1({ ...base, comentarios: [{ card: 1, body: "<!-- gm:parada caso=a -->\nPublico a release?" }, { card: 1, body: "**[esteira] resumo**\nFeito." }] }).length === 0, "...e deixa passar o que cumpre a regra (pergunta com marcador de caso da R9, resumo sem pergunta)");
}

if (DEFEITO) {
  console.log(`\ndefeito induzido (${DEFEITO}): ${falhas > 0 ? "o ensaio reprovou, como devia" : "ATENÇÃO: o ensaio NÃO reprovou o defeito"}`);
  if (falhas === 0) {
    console.log("FALHA o defeito induzido passou despercebido");
    process.exit(1);
  }
}
console.log(falhas === 0 ? "\ntudo certo: R1, R8, R9 (caso=b, caso=d) e o cenário que não para provados" : `\n${falhas} prova(s) falharam`);
process.exit(falhas === 0 ? 0 : 1);
