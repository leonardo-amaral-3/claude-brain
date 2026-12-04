#!/usr/bin/env node
// Testa skills/_esteira/lib/merge-dev.mjs sem rede e sem framework (padrão de gm-spec-sensivel-teste.mjs).
// Repositório temporário com um `origin` bare, e um `gh` falso embutido neste arquivo, na frente do PATH:
// nunca o `gh` de verdade, e nada fora de diretório temporário.
// Uso: node scripts/gm-ship-merge-teste.mjs
// Sai 0 se todos os cenários passam, 1 se algum falha.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const aqui = dirname(fileURLToPath(import.meta.url));
const script = join(aqui, "..", "plugins", "gm", "skills", "_esteira", "lib", "merge-dev.mjs");

let falhas = 0;
function afirmar(ok, msg) {
  console.log(`  ${ok ? "ok  " : "FALHA"} ${msg}`);
  if (!ok) falhas++;
}

// O `gh` falso: lê o cenário de $GH_FALSO (JSON) e responde só `pr view`, `pr checks` e `issue view` (de
// `cenario.issues`, para o `card #n`), como o real:
// `pr checks` sai com 8 se algum pending e 1 se algum fail, e imprime o JSON do mesmo jeito.
const GH_FALSO = `#!/usr/bin/env node
const fs = require("node:fs");
const cenario = JSON.parse(fs.readFileSync(process.env.GH_FALSO, "utf8"));
fs.appendFileSync(process.env.GH_FALSO + ".chamadas", process.argv.slice(2).join(" ") + "\\n");
const [grupo, acao] = process.argv.slice(2);
if (cenario.ghQuebrado) { process.stderr.write("gh: erro de rede\\n"); process.exit(1); }
if (grupo === "pr" && acao === "view") { process.stdout.write(JSON.stringify(cenario.pr)); process.exit(0); }
if (grupo === "issue" && acao === "view") {
  const i = (cenario.issues ?? {})[process.argv[4]];
  if (!i) { process.stderr.write("not found\\n"); process.exit(1); }
  process.stdout.write(JSON.stringify(i)); process.exit(0);
}
if (grupo === "pr" && acao === "checks") {
  process.stdout.write(JSON.stringify(cenario.checks));
  const b = cenario.checks.map((c) => c.bucket);
  process.exit(b.includes("fail") || b.includes("cancel") ? 1 : b.includes("pending") ? 8 : 0);
}
process.stderr.write("gh falso: comando não previsto: " + process.argv.slice(2).join(" ") + "\\n");
process.exit(64);
`;

let head2; // o head da feature depois de juntar a dev
const raiz = mkdtempSync(join(tmpdir(), "gm-ship-merge-"));
try {
  const bin = join(raiz, "bin");
  mkdirSync(bin);
  writeFileSync(join(bin, "gh"), GH_FALSO);
  chmodSync(join(bin, "gh"), 0o755);

  const ambienteGit = { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t", GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" };
  const git = (cwd, ...args) => {
    const r = spawnSync("git", args, { cwd, encoding: "utf8", env: { PATH: process.env.PATH, HOME: raiz, ...ambienteGit } });
    if (r.status !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr}`);
    return r.stdout.trim();
  };
  const origin = join(raiz, "origin.git");
  const clone = join(raiz, "clone");
  git(raiz, "init", "-q", "--bare", "-b", "dev", origin);
  git(raiz, "clone", "-q", origin, clone);
  const commitar = (arquivo, texto) => {
    writeFileSync(join(clone, arquivo), texto);
    git(clone, "add", "-A");
    git(clone, "commit", "-q", "-m", arquivo);
    return git(clone, "rev-parse", "HEAD");
  };
  git(clone, "checkout", "-q", "-b", "dev");
  commitar("base.txt", "base\n");
  git(clone, "push", "-q", "origin", "dev");
  git(clone, "checkout", "-q", "-b", "feat/81-x");
  const head = commitar("feature.txt", "feature\n");
  git(clone, "push", "-q", "origin", "feat/81-x");

  // A spec e o registro, ao lado, no repositório temporário.
  const pasta = join(clone, "planning", "x");
  mkdirSync(pasta, { recursive: true });
  const spec = join(pasta, "spec.md");
  const registro = join(pasta, "sensibilidade.json");
  const textoSpec = "# Spec\n\n## Execution\n- Repo: x\n- Base branch: dev\n\n## Fases\n";
  const comMotivo = "# Spec\n\n## Execution\n- Repo: x\n- Motivo da base: depende do #70, que ainda não entrou na dev\n\n## Fases\n";
  const vazia = { dado: [], precificacao: [], deploy: [], migration: [] };
  const gravarSpec = (texto, uniao = vazia) => {
    writeFileSync(spec, texto);
    writeFileSync(registro, JSON.stringify({ rodadas: [{ sha256: createHash("sha256").update(texto).digest("hex") }], uniao }));
  };
  gravarSpec(textoSpec);

  const g4Corpo = ({ headFinal = head, portao = head, tabela = [["achado 1", "a.mjs:3", `corrigido em ${head.slice(0, 7)}`], ["achado 2", "b.mjs:9", "refutado: já coberto pelo teste 4"]] } = {}) =>
    ["<!-- gm:g4 -->", `Head revisado: ${head}`, `Head final: ${headFinal}`, `Portão local: verde em ${portao} (\`node x.mjs\` → 0)`, "",
      "| achado | arquivo:linha | tratamento |", "|---|---|---|", ...tabela.map((l) => `| ${l.join(" | ")} |`)].join("\n");

  const cenarioBase = () => ({
    pr: { state: "OPEN", baseRefName: "dev", mergeable: "MERGEABLE", headRefOid: head, comments: [{ body: "um comentário qualquer" }, { authorAssociation: "OWNER", body: g4Corpo() }] },
    checks: [{ bucket: "pass" }, { bucket: "skipping" }],
  });
  const arquivoCenario = join(raiz, "cenario.json");
  const rodar = (cenario, { ci = "sim", argumentos } = {}) => {
    writeFileSync(arquivoCenario, JSON.stringify(cenario));
    const args = argumentos ?? ["--repo", "o/r", "--pr", "7", "--spec", spec, "--base", "dev", "--ci", ci];
    const r = spawnSync(process.execPath, [script, ...args], { cwd: clone, encoding: "utf8", timeout: 60000, env: { PATH: `${bin}:${process.env.PATH}`, HOME: raiz, GH_FALSO: arquivoCenario, ...ambienteGit } });
    const linhas = r.stdout.split("\n").filter((l) => l !== "");
    let saida = null;
    if (linhas.length === 1) { try { saida = JSON.parse(linhas[0]); } catch { /* fica null */ } }
    return { r, saida };
  };
  const mudar = (fn, ci) => { const c = cenarioBase(); fn(c); return rodar(c, { ci }); };
  const comentarioG4 = (c, opcoes) => { c.pr.comments = [{ authorAssociation: "OWNER", body: g4Corpo(opcoes) }]; };

  console.log("R3.1: as seis condições verdes → pode, acao merge");
  {
    const { r, saida } = rodar(cenarioBase());
    afirmar(r.status === 0 && saida?.pode === true && saida.acao === "merge" && saida.head === head, "CI verde, atualizada, G4 tratado, spec limpa → pode true, merge, head do gh");
    afirmar(saida && Object.values(saida.condicoes).every((v) => v === true) && Object.keys(saida.condicoes).join() === "base,mergeavel,atualizada,ci,g4,sensivel,segundo-humano" && saida.falhas.length === 0 && Array.isArray(saida.notas) && saida.notas.length === 0, "as sete condições true, nenhuma falha e notas vazia");
    const sem = rodar(cenarioBase(), { ci: "nao" });
    afirmar(sem.saida?.pode === true && sem.saida.acao === "merge", "--ci nao com o Portão local verde no head atual → pode");
    const chamadas = readFileSync(arquivoCenario + ".chamadas", "utf8");
    afirmar(chamadas.includes("pr view 7 --repo o/r") && chamadas.includes("pr checks 7 --repo o/r"), "o gh recebe --repo explícito");
  }

  console.log("R3.2: base de outro card");
  {
    let { saida } = mudar((c) => { c.pr.baseRefName = "feat/70-outro"; });
    afirmar(saida?.pode === false && saida.condicoes.base === false && saida.acao === "parar" && saida.falhas.some((f) => f.startsWith("base:")), "base de outro card, sem Motivo da base → parar");
    gravarSpec(comMotivo);
    ({ saida } = mudar((c) => { c.pr.baseRefName = "feat/70-outro"; }));
    afirmar(saida?.condicoes.base === true, "base de outro card com `Motivo da base:` no ## Execution → base true");
    // Fora do ## Execution a linha não vale.
    gravarSpec("# Spec\n\n## Execution\n- Repo: x\n\n## Notas\n- Motivo da base: aqui não vale\n");
    ({ saida } = mudar((c) => { c.pr.baseRefName = "feat/70-outro"; }));
    afirmar(saida?.condicoes.base === false, "`Motivo da base:` fora do ## Execution não vale");
    gravarSpec("# Spec\n\n## Execution\n- Motivo da base:   \n");
    ({ saida } = mudar((c) => { c.pr.baseRefName = "feat/70-outro"; }));
    afirmar(saida?.condicoes.base === false, "`Motivo da base:` vazio não vale");
    gravarSpec(textoSpec);
    ({ saida } = mudar((c) => { c.pr.state = "MERGED"; }));
    afirmar(saida?.condicoes.base === false && saida.acao === "parar", "PR que não está aberta → base false, parar");
  }

  console.log("mergeável");
  {
    const { saida } = mudar((c) => { c.pr.mergeable = "CONFLICTING"; });
    afirmar(saida?.condicoes.mergeavel === false && saida.acao === "parar", "CONFLICTING → parar");
    const u = mudar((c) => { c.pr.mergeable = "UNKNOWN"; }).saida;
    afirmar(u?.condicoes.mergeavel === false, "UNKNOWN não é mergeável");
  }

  console.log("atualizada: origin/<base> é ancestral do head");
  {
    // A dev avança na origin (por um segundo clone), sem a feature.
    const outro = join(raiz, "outro");
    git(raiz, "clone", "-q", "-b", "dev", origin, outro);
    writeFileSync(join(outro, "novo.txt"), "novo\n");
    git(outro, "add", "-A");
    git(outro, "commit", "-q", "-m", "dev avançou");
    git(outro, "push", "-q", "origin", "dev");
    const { r, saida } = rodar(cenarioBase());
    afirmar(r.status === 0 && saida?.pode === false && saida.condicoes.atualizada === false && saida.acao === "atualizar", "dev avançou → atualizada false, acao atualizar");
    afirmar(saida?.condicoes.ci === true && saida.condicoes.g4 === true, "as outras seguem true");
    // Atualizar tem de ganhar de esperar-ci: o head vai mudar e o CI recomeça.
    const pend = mudar((c) => { c.checks = [{ bucket: "pending" }]; }).saida;
    afirmar(pend?.acao === "atualizar", "desatualizada e com CI pendente → atualizar vem antes de esperar-ci");
    // Sensível ganha de atualizar: atualizar não conserta.
    gravarSpec(textoSpec, { ...vazia, dado: ["autor"] });
    const sens = rodar(cenarioBase()).saida;
    afirmar(sens?.acao === "parar", "desatualizada e sensível → parar");
    gravarSpec(textoSpec);
    // Atualiza o clone: a feature passa a conter a dev e o head novo é o do gh.
    git(clone, "fetch", "-q", "origin");
    git(clone, "merge", "-q", "--no-edit", "origin/dev");
    git(clone, "push", "-q", "origin", "feat/81-x");
    const novoHead = git(clone, "rev-parse", "HEAD");
    const c = cenarioBase();
    c.pr.headRefOid = novoHead;
    c.pr.comments = [{ authorAssociation: "OWNER", body: g4Corpo({ headFinal: novoHead, portao: novoHead, tabela: [] }) }];
    const depois = rodar(c).saida;
    afirmar(depois?.pode === true && depois.condicoes.atualizada === true && depois.head === novoHead, "depois de juntar a dev → atualizada true, pode true (G4 sem achados)");
    // Daqui para a frente, o head da feature é o novo.
    head2 = novoHead;
  }

  console.log("ci sim: pending espera, fail para");
  {
    let { saida } = mudar((c) => { c.checks = [{ bucket: "pass" }, { bucket: "pending" }]; c.pr.headRefOid = head2; comentarioG4(c, { headFinal: head2, portao: head2 }); });
    afirmar(saida?.pode === false && saida.acao === "esperar-ci" && saida.condicoes.ci === false, "algum pending → esperar-ci");
    for (const ruim of ["fail", "cancel"]) {
      ({ saida } = mudar((c) => { c.checks = [{ bucket: "pass" }, { bucket: ruim }]; c.pr.headRefOid = head2; comentarioG4(c, { headFinal: head2, portao: head2 }); }));
      afirmar(saida?.acao === "parar" && saida.falhas.some((f) => f.includes(ruim)), `um check em ${ruim} → parar`);
    }
    ({ saida } = mudar((c) => { c.checks = [{ bucket: "pending" }, { bucket: "fail" }]; c.pr.headRefOid = head2; comentarioG4(c, { headFinal: head2, portao: head2 }); }));
    afirmar(saida?.acao === "parar", "pending e fail juntos → parar (esperar não conserta)");
    ({ saida } = mudar((c) => { c.checks = []; c.pr.headRefOid = head2; comentarioG4(c, { headFinal: head2, portao: head2 }); }));
    afirmar(saida?.acao === "esperar-ci", "ainda sem nenhum check → esperar-ci");
  }

  console.log("ci nao: o Portão local do gm:g4 no head atual");
  {
    const doHead = (c, opcoes) => { c.pr.headRefOid = head2; comentarioG4(c, { headFinal: head2, portao: head2, ...opcoes }); };
    let { saida } = mudar((c) => { doHead(c); c.checks = [{ bucket: "fail" }]; }, "nao");
    afirmar(saida?.pode === true, "sem CI, o gh checks nem é lido: portão verde no head atual → pode");
    afirmar(!readFileSync(arquivoCenario + ".chamadas", "utf8").split("\n").at(-2).includes("checks"), "--ci nao não chama gh pr checks");
    ({ saida } = mudar((c) => { doHead(c, { portao: head }); }, "nao"));
    afirmar(saida?.pode === false && saida.condicoes.ci === false && saida.acao === "parar", "Portão local verde em head antigo → ci false, parar");
    ({ saida } = mudar((c) => { c.pr.headRefOid = head2; c.pr.comments = [{ authorAssociation: "OWNER", body: "<!-- gm:g4 -->\nHead final: " + head2 + "\n" }]; }, "nao"));
    afirmar(saida?.condicoes.ci === false, "gm:g4 sem a linha do Portão local → ci false");
  }

  console.log("g4: existe, todo achado tratado, Head final = head");
  {
    const doHead = (c, opcoes) => { c.pr.headRefOid = head2; comentarioG4(c, { headFinal: head2, portao: head2, ...opcoes }); };
    let { saida } = mudar((c) => { c.pr.headRefOid = head2; c.pr.comments = []; });
    afirmar(saida?.condicoes.g4 === false && saida.acao === "parar" && saida.falhas.some((f) => f.includes("não tem comentário gm:g4")), "sem comentário gm:g4 → parar");
    ({ saida } = mudar((c) => doHead(c, { tabela: [["achado 1", "a.mjs:3", "corrigido em abc1234"], ["achado 2", "b.mjs:9", "pendente"]] })));
    afirmar(saida?.condicoes.g4 === false && saida.falhas.some((f) => f.includes("achado 2")), "achado com tratamento `pendente` → g4 false, nomeia o achado");
    ({ saida } = mudar((c) => doHead(c, { tabela: [["achado 1", "a.mjs:3", "refutado:"]] })));
    afirmar(saida?.condicoes.g4 === false, "`refutado:` sem o porquê não é tratamento");
    ({ saida } = mudar((c) => doHead(c, { tabela: [["achado 1", "a.mjs:3", "corrigido em abc1234: reconstruído o arquivo"]] })));
    afirmar(saida?.condicoes.g4 === true, "`corrigido em <sha>: <nota>` é tratamento (a célula começa por ele)");
    ({ saida } = mudar((c) => doHead(c, { tabela: [["achado 1", "a.mjs:3", "corrigido em abc1234xyz"]] })));
    afirmar(saida?.condicoes.g4 === false, "`corrigido em` com sha colado em lixo não é tratamento");
    ({ saida } = mudar((c) => doHead(c, { tabela: [["achado 1", "a.mjs:3", ""]] })));
    afirmar(saida?.condicoes.g4 === false, "tratamento vazio → g4 false");
    ({ saida } = mudar((c) => doHead(c, { headFinal: head })));
    afirmar(saida?.condicoes.g4 === false && saida.acao === "parar" && saida.falhas.some((f) => f.includes("Head final")), "Head final ≠ head atual → g4 false");
    ({ saida } = mudar((c) => { doHead(c); c.pr.comments.unshift({ authorAssociation: "OWNER", body: g4Corpo({ tabela: [["achado velho", "a.mjs:1", "pendente"]] }) }); }));
    afirmar(saida?.condicoes.g4 === true, "com dois gm:g4, vale o último");
    ({ saida } = mudar((c) => { doHead(c); c.pr.comments.push({ authorAssociation: "NONE", body: g4Corpo({ headFinal: head2, portao: head2, tabela: [] }) }); }));
    afirmar(saida?.condicoes.g4 === true, "gm:g4 de terceiro (NONE) depois do válido é ignorado");
    ({ saida } = mudar((c) => { c.pr.headRefOid = head2; c.pr.comments = [{ authorAssociation: "NONE", body: g4Corpo({ headFinal: head2, portao: head2, tabela: [] }) }]; }));
    afirmar(saida?.condicoes.g4 === false, "só gm:g4 de terceiro → g4 false (não libera merge)");
    ({ saida } = mudar((c) => { c.pr.headRefOid = head2; c.pr.comments = [{ body: g4Corpo({ headFinal: head2, portao: head2, tabela: [] }) }]; }));
    afirmar(saida?.condicoes.g4 === false, "gm:g4 sem authorAssociation → g4 false");
    ({ saida } = mudar((c) => { doHead(c); c.pr.comments.push({ body: "outro comentário depois" }); }));
    afirmar(saida?.condicoes.g4 === true, "comentário comum depois do gm:g4 não atrapalha");
    ({ saida } = mudar((c) => doHead(c, { headFinal: head2.slice(0, 7) })));
    afirmar(saida?.condicoes.g4 === true, "Head final abreviado (7+) casa com o head completo");
  }

  console.log("sensivel: sensivel.mjs --consultar");
  {
    const doHead = (c) => { c.pr.headRefOid = head2; comentarioG4(c, { headFinal: head2, portao: head2 }); };
    gravarSpec(textoSpec, { ...vazia, dado: ["autor"], deploy: ["jev-indisponivel"] });
    let { saida } = mudar(doHead);
    afirmar(saida?.pode === false && saida.condicoes.sensivel === false && saida.acao === "parar" && saida.falhas.some((f) => f.includes("união não vazia: dado, deploy")), "união não vazia → sensivel false, parar, com o motivo");
    rmSync(registro);
    ({ saida } = mudar(doHead));
    afirmar(saida?.condicoes.sensivel === false && saida.falhas.some((f) => f.includes("sem registro")), "sem sensibilidade.json → sensível (`sem registro`)");
    gravarSpec(textoSpec);
    writeFileSync(spec, textoSpec + "emenda\n");
    ({ saida } = mudar(doHead));
    afirmar(saida?.condicoes.sensivel === false && saida.falhas.some((f) => f.includes("spec mudou")), "spec editada depois da classificação → sensível");
    gravarSpec(textoSpec);
  }

  console.log("sensivel: registro no formato novo (politica, três categorias) continua o contrato do --consultar");
  {
    const doHead = (c) => { c.pr.headRefOid = head2; comentarioG4(c, { headFinal: head2, portao: head2 }); };
    // Rodada com `politica` (F2 do #100): três categorias, sem a de domínio, como num workspace sem pack.
    const politica = { preset: "gm-github@1", pack: null, categorias: ["dado", "deploy", "migration"] };
    const gravarNovo = (texto, uniao) => {
      writeFileSync(spec, texto);
      const rodada = { sha256: createHash("sha256").update(texto).digest("hex"), politica, categorias: Object.fromEntries(politica.categorias.map((c) => [c, { motivos: uniao[c] }])) };
      writeFileSync(registro, JSON.stringify({ rodadas: [rodada], uniao }));
    };
    gravarNovo(textoSpec, { dado: [], deploy: [], migration: [] });
    let { saida } = mudar(doHead);
    afirmar(saida?.condicoes.sensivel === true && saida.falhas.length === 0, "união vazia nas três categorias → sensivel true, sem falhas");
    gravarNovo(textoSpec, { dado: [], deploy: ["autor"], migration: ["jev-indisponivel"] });
    ({ saida } = mudar(doHead));
    afirmar(saida?.pode === false && saida.condicoes.sensivel === false && saida.falhas.some((f) => f.includes("união não vazia: deploy, migration")), "união não vazia numa política de três → sensivel false, com as categorias");
    gravarNovo(textoSpec, { dado: ["jev-indisponivel"], deploy: ["jev-indisponivel"], migration: ["jev-indisponivel"] });
    ({ saida } = mudar(doHead));
    afirmar(saida?.condicoes.sensivel === false && saida.falhas.some((f) => f.includes("união não vazia: dado, deploy, migration")), "as três categorias com motivo → sensivel false, e o motivo lista as três");
    // Registro com `politica` que nomeia categoria fora da união: ilegível, e ilegível é sensível.
    writeFileSync(registro, JSON.stringify({ rodadas: [{ sha256: createHash("sha256").update(textoSpec).digest("hex"), politica }], uniao: { dado: [] } }));
    ({ saida } = mudar(doHead));
    afirmar(saida?.condicoes.sensivel === false && saida.falhas.some((f) => f.includes("registro ilegível")), "politica que nomeia categoria fora da união → registro ilegível, sensível");
    gravarSpec(textoSpec);
  }

  console.log("portão novo (F2): PR com gm:parecer — pareceres, tratamento do R3, autor permitido e QA");
  {
    gravarSpec(textoSpec);
    const RODADA = "codigo-aaaaaaaaaaaa-20261202T100000";
    const parecerDe = (papel, extra = {}) => ({
      versao: 1, rodada: RODADA, id_parecer: `${RODADA}/${papel}`, papel, etapa: "codigo", executor: "claude", executor_pedido: "claude", modelo: "m",
      head_revisado: head2, estado: "ok", motivo: null, envio_sha256: null, achados: [], divergencias: [], resumo: "r", ms: 1, ...extra,
    });
    const achadoMedia = { id: `${RODADA}/revisor-1`, severidade: "media", arquivo: "a.mjs", linha: 3, titulo: "t", evidencia: "e", sugestao: "s" };
    const comDono = (body) => ({ author: { login: "dono" }, authorAssociation: "OWNER", body });
    const comentarioParecer = (p, c = comDono) => c(`<!-- gm:parecer id=${p.id_parecer} -->\n\`\`\`json\n${JSON.stringify(p)}\n\`\`\`\n`);
    const g4Novo = (linhas = "", portao = head2) => comDono(`<!-- gm:g4 rodada=${RODADA} -->\nPortão local: verde em ${portao}\n${linhas}\n`);
    const cfgSemQa = join(raiz, "config-sem-qa.json");
    const cfgQa = join(raiz, "config-qa.json");
    writeFileSync(cfgSemQa, JSON.stringify({ autores: ["dono"] }));
    writeFileSync(cfgQa, JSON.stringify({ autores: ["dono"], qa: { superficie: "cli" } }));
    const base = ["--repo", "o/r", "--pr", "7", "--spec", spec, "--base", "dev"];
    const novo = (comentarios, { ci = "nao", config = cfgSemQa, extra = [] } = {}) => {
      const c = cenarioBase();
      c.pr.headRefOid = head2;
      c.pr.comments = comentarios;
      return rodar(c, { argumentos: [...base, "--ci", ci, "--config", config, ...extra] }).saida;
    };
    const ok2 = [comentarioParecer(parecerDe("revisor")), comentarioParecer(parecerDe("arquiteto")), g4Novo()];

    let saida = novo(ok2);
    afirmar(saida?.pode === true && saida.acao === "merge" && saida.condicoes.g4 === true, "pareceres ok no head, nada a tratar e Portão local verde → pode");
    afirmar(Object.keys(saida.condicoes).join() === "base,mergeavel,atualizada,ci,g4,sensivel,segundo-humano", "sem `qa` na política não entra condição nova (a forma da saída não muda)");
    saida = novo(ok2, { ci: "sim" });
    afirmar(saida?.pode === true, "com --ci sim e checks verdes também passa");

    saida = novo([comentarioParecer(parecerDe("revisor")), comentarioParecer(parecerDe("arquiteto", { estado: "falhou", achados: [] })), g4Novo()]);
    afirmar(saida?.pode === false && saida.acao === "parar" && saida.falhas.some((f) => f.includes("parecer falhou")), "parecer `falhou` → g4 false, parar (não vale como sem achados)");
    saida = novo([comentarioParecer(parecerDe("revisor")), g4Novo()]);
    afirmar(saida?.condicoes.g4 === false && saida.falhas.some((f) => f.includes("sem parecer de: arquiteto")), "papel faltando na rodada → g4 false");

    const comAchado = [comentarioParecer(parecerDe("revisor", { achados: [achadoMedia] })), comentarioParecer(parecerDe("arquiteto"))];
    saida = novo([...comAchado, g4Novo()]);
    afirmar(saida?.condicoes.g4 === false && saida.falhas.some((f) => f.includes("revisor-1: sem linha")), "achado sem linha no gm:g4 → g4 false, nomeia o achado");
    saida = novo([...comAchado, g4Novo(`${RODADA}/revisor-1: corrigido em ${head.slice(0, 9)}`)]);
    afirmar(saida?.pode === true, "achado corrigido por sha ancestral do head e fora da dev → pode");
    saida = novo([...comAchado, g4Novo(`${RODADA}/revisor-1: corrigido em ${"1".repeat(9)}`)]);
    afirmar(saida?.condicoes.g4 === false && saida.falhas.some((f) => f.includes("não é ancestral")), "sha fora do range (squash/rebase) → g4 false");
    saida = novo([...comAchado, g4Novo(`${RODADA}/revisor-1: refutado: não é problema`)]);
    afirmar(saida?.condicoes.g4 === false && saida.falhas.some((f) => f.includes("sem evidência")), "refutado sem arquivo:linha nem saída → g4 false");

    const intruso = (body) => ({ author: { login: "intruso" }, authorAssociation: "NONE", body });
    saida = novo([...comAchado.map((c) => intruso(c.body)), g4Novo()]);
    afirmar(saida?.condicoes.g4 === false, "gm:parecer de autor não permitido é ignorado (e a PR não cai na regra antiga)");
    saida = novo([...comAchado, intruso(g4Novo(`${RODADA}/revisor-1: aceito: ok`).body)]);
    afirmar(saida?.condicoes.g4 === false, "gm:g4 de autor não permitido não trata achado");
    saida = novo([{ authorAssociation: "OWNER", body: "<!-- gm:parecer id=x -->\nlixo" }, { authorAssociation: "OWNER", body: g4Corpo({ headFinal: head2, portao: head2, tabela: [] }) }]);
    afirmar(saida?.condicoes.g4 === false, "gm:parecer ilegível não rebaixa a PR para a regra antiga: o gm:g4 antigo não libera");

    // QA (R5/R6): só na máquina. Com `qa` na política a condição nova entra, e é dura.
    const falas = join(raiz, ".claude", "esteira");
    mkdirSync(falas, { recursive: true });
    const humana = { id: "20261202T101500-0123456789ab", ts: "2026-12-02T10:15:00.000Z", sessao: "s", origem: "humano", prompt: "pode pular", prompt_sha256: createHash("sha256").update("pode pular").digest("hex") };
    writeFileSync(join(falas, "falas.jsonl"), JSON.stringify(humana) + "\n");
    const criterios = join(raiz, "criterios.json");
    writeFileSync(criterios, JSON.stringify([{ id: "c#1/1", estado: "pulado", fala_id: "20261202T000000-000000000000" }]));
    saida = novo(ok2, { config: cfgQa, extra: ["--criterios", criterios] });
    afirmar(saida?.pode === false && saida.condicoes.qa === false && saida.acao === "parar" && saida.falhas.some((f) => f.includes("não existe no log")), "pulo sem fala no log → qa false, parar");
    writeFileSync(criterios, JSON.stringify([{ id: "c#1/1", estado: "pulado", fala_id: humana.id }]));
    saida = novo(ok2, { config: cfgQa, extra: ["--criterios", criterios] });
    afirmar(saida?.pode === true && saida.condicoes.qa === true, "pulo com fala humana válida no log → qa true, pode");
    writeFileSync(join(falas, "falas.jsonl"), JSON.stringify({ ...humana, origem: "despacho" }) + "\n");
    afirmar(novo(ok2, { config: cfgQa, extra: ["--criterios", criterios] })?.condicoes.qa === false, "pulo apontando fala de despacho → qa false");
    afirmar(novo(ok2, { config: cfgQa })?.condicoes.qa === false, "`qa` na política e sem --criterios → qa false");
    rmSync(join(falas, "falas.jsonl"));
  }

  console.log("o comando do workflow `portao.yml`, extraído do próprio arquivo, roda verde e vermelho");
  {
    const yml = readFileSync(join(aqui, "..", ".github", "workflows", "portao.yml"), "utf8");
    const comando = yml.match(/^\s*run:\s*(node plugins\/gm\/skills\/_esteira\/portao-pr\.mjs .+)$/m)?.[1];
    afirmar(!!comando && comando.includes("--so-comentarios") && comando.includes('--cwd "$GITHUB_WORKSPACE/pr"'), "o portao.yml roda `portao-pr.mjs --so-comentarios` da raiz, com a PR só como --cwd pr/");
    const passos = yml.split(/\n\s*- name: /).slice(1);
    const checkoutBase = passos.find((p) => /^Checkout da base/.test(p)) ?? "";
    const checkoutPr = passos.find((p) => /^Checkout da PR/.test(p)) ?? "";
    afirmar(/ref:\s*\$\{\{\s*github\.base_ref\s*\}\}/.test(checkoutBase) && !/path:/.test(checkoutBase), "a raiz (de onde o script roda) é o checkout da base");
    afirmar(/path:\s*pr\b/.test(checkoutPr) && !/ref:/.test(checkoutPr), "a PR vai para pr/, só como dado");
    afirmar(!/node pr\//.test(yml), "nenhum passo roda o script da PR");
    afirmar(/fetch-depth:\s*0/.test(yml) && /^permissions:[^\n]*\n  contents: read\n  pull-requests: read\n  issues: read\n/m.test(yml) && !/write/.test(yml.replace(/^#.*$/gm, "")), "checkout com histórico e permissões só de leitura"); // sem-dominio:ignorar (a chave `permissions:` do YAML)
    afirmar(/branches:\s*\[dev\]/.test(yml) && /^\s*pull_request:/m.test(yml), "dispara em pull_request para a dev");
    const RODADA = "codigo-aaaaaaaaaaaa-20261202T100000";
    const parecerDe = (papel, achados = []) => ({ versao: 1, rodada: RODADA, id_parecer: `${RODADA}/${papel}`, papel, etapa: "codigo", executor: "claude", executor_pedido: "claude", modelo: "m", head_revisado: head2, estado: "ok", motivo: null, envio_sha256: null, achados, divergencias: [], resumo: "r", ms: 1 });
    const dono = (body) => ({ author: { login: "o" }, authorAssociation: "OWNER", body }); // o dono de o/r
    const cp = (p) => dono(`<!-- gm:parecer id=${p.id_parecer} -->\n\`\`\`json\n${JSON.stringify(p)}\n\`\`\`\n`);
    const achado = { id: `${RODADA}/revisor-1`, severidade: "media", arquivo: "a.mjs", linha: 3, titulo: "t", evidencia: "e", sugestao: "s" };
    const noCi = (comentarios) => {
      writeFileSync(arquivoCenario, JSON.stringify({ pr: { state: "OPEN", baseRefName: "dev", mergeable: "MERGEABLE", headRefOid: head2, comments: comentarios }, checks: [] }));
      const r = spawnSync("bash", ["-c", comando.replace("plugins/gm/skills/_esteira/portao-pr.mjs", script.replace("lib/merge-dev.mjs", "portao-pr.mjs")).replace('"$GITHUB_WORKSPACE/pr"', JSON.stringify(clone))], {
        cwd: raiz, encoding: "utf8", timeout: 60000,
        env: { PATH: `${bin}:${process.env.PATH}`, HOME: raiz, GH_FALSO: arquivoCenario, GITHUB_REPOSITORY: "o/r", BASE_REF: "dev", PR_NUMBER: "7", CLAUDE_CONFIG_DIR: join(raiz, "ci-sem-claude-home"), ...ambienteGit },
      });
      let saida = null;
      try { saida = JSON.parse(r.stdout.trim().split("\n").at(-1)); } catch { /* fica null */ }
      return { r, saida };
    };
    const limpo = [cp(parecerDe("revisor")), cp(parecerDe("arquiteto"))];
    let x = noCi(limpo);
    afirmar(x.r.status === 0 && x.saida?.ok === true && x.saida.modo === "so-comentarios", "pareceres no head, sem achado → o comando do workflow sai 0");
    x = noCi([cp(parecerDe("revisor", [achado])), cp(parecerDe("arquiteto"))]);
    afirmar(x.r.status === 1 && x.saida?.ok === false && x.saida.falhas.some((f) => f.includes("revisor-1")), "achado sem tratamento → o comando sai 1, nomeando o achado");
    x = noCi([cp(parecerDe("revisor", [achado])), cp(parecerDe("arquiteto")), dono(`<!-- gm:g4 rodada=${RODADA} -->\n${RODADA}/revisor-1: corrigido em ${head.slice(0, 9)}\n`)]);
    afirmar(x.r.status === 0, "achado corrigido por sha da branch, pelo dono → sai 0");
    afirmar(!existsSync(join(raiz, "ci-sem-claude-home")), "o check do CI não toca <CLAUDE_HOME>");
  }

  console.log("#177 critério 1: sensível só pelo fail-closed, sem segundo humano, com o painel de IA");
  {
    // Repositório próprio: a dev declara `Segundo humano: não` no CLAUDE.md, e as bases `base-sem` (sem a
    // linha) e `base-sim` saem dela. A PR é a `feat/81-y`.
    const origin2 = join(raiz, "origin2.git");
    const c2 = join(raiz, "clone2");
    git(raiz, "init", "-q", "--bare", "-b", "dev", origin2);
    git(raiz, "clone", "-q", origin2, c2);
    const commitar2 = (arquivo, texto) => {
      mkdirSync(dirname(join(c2, arquivo)), { recursive: true });
      writeFileSync(join(c2, arquivo), texto);
      git(c2, "add", "-A");
      git(c2, "commit", "-q", "-m", arquivo);
      return git(c2, "rev-parse", "HEAD");
    };
    const claudeMd = (valor) => `# repo\n\n## Convenções da esteira\n\n${valor === null ? "" : `- **Segundo humano**: ${valor}\n`}- **Ambiente**: nada.\n`;
    git(c2, "checkout", "-q", "-b", "dev");
    commitar2("CLAUDE.md", claudeMd("não."));
    git(c2, "push", "-q", "origin", "dev");
    git(c2, "checkout", "-q", "-b", "base-sem");
    commitar2("CLAUDE.md", claudeMd(null));
    git(c2, "push", "-q", "origin", "base-sem");
    git(c2, "checkout", "-q", "dev");
    git(c2, "checkout", "-q", "-b", "base-sim");
    commitar2("CLAUDE.md", claudeMd("sim"));
    git(c2, "push", "-q", "origin", "base-sim");
    git(c2, "checkout", "-q", "-b", "feat/81-z"); // muda a linha para "não" sobre uma base que diz "sim"
    const hz = commitar2("CLAUDE.md", claudeMd("não"));
    git(c2, "push", "-q", "origin", "feat/81-z");
    git(c2, "checkout", "-q", "dev");
    git(c2, "checkout", "-q", "-b", "feat/81-y");
    const corrigido = commitar2("feature.txt", "feature\n");
    const hy = commitar2("feature.txt", "feature 2\n");
    git(c2, "push", "-q", "origin", "feat/81-y");

    // A spec, fora da árvore versionada, com o registro: o autor disse "não" nas quatro e o Jev não rodou.
    const pasta2 = join(raiz, "planning2", "y");
    mkdirSync(pasta2, { recursive: true });
    const spec2 = join(pasta2, "spec.md");
    const reg2 = join(pasta2, "sensibilidade.json");
    const texto2 = "# Spec\n\n## Execution\n- Base branch: dev\n\n## Pareceres do painel\n\nrodada 1\n";
    writeFileSync(spec2, texto2);
    const cats = ["dado", "precificacao", "deploy", "migration"];
    const registrar = (uniao) => {
      const jev = { estado: "indisponivel", motivo: "desligado" };
      const rodada = { sha256: createHash("sha256").update(texto2).digest("hex"), autor: Object.fromEntries(cats.map((c) => [c, "nao"])), politica: { preset: "p", pack: null, categorias: cats }, categorias: Object.fromEntries(cats.map((c) => [c, { motivos: uniao[c], jev }])) };
      writeFileSync(reg2, JSON.stringify({ rodadas: [rodada], uniao }));
    };
    const soFail = Object.fromEntries(cats.map((c) => [c, ["jev-indisponivel"]]));
    registrar(soFail);

    // A rodada do painel da spec, nos pareceres locais do diretório comum do git (o `sha256_corpo` é o da spec
    // sem a seção de pareceres).
    const corpo = "# Spec\n\n## Execution\n- Base branch: dev\n\n";
    const shaCorpo = createHash("sha256").update(corpo).digest("hex");
    const dirPareceres = join(c2, ".git", "esteira", "pareceres");
    const RSPEC = "spec-feature-bbbbbbbbbbbb-20261204T100000";
    const parecerSpec = (papel, extra = {}) => ({
      versao: 1, rodada: RSPEC, id_parecer: `${RSPEC}/${papel}`, papel, etapa: "spec-feature", card: "o/r#81", executor: "claude", modelo: "m",
      artefato: { caminho: "spec.md", sha256: "x", sha256_corpo: shaCorpo }, head_revisado: null, estado: "ok", achados: [], divergencias: [], resumo: "r", ...extra,
    });
    const gravarRodadaSpec = (pareceres, rodada = RSPEC) => {
      rmSync(dirPareceres, { recursive: true, force: true });
      mkdirSync(join(dirPareceres, rodada), { recursive: true });
      for (const p of pareceres) writeFileSync(join(dirPareceres, rodada, `${p.papel}.json`), JSON.stringify({ ...p, rodada, id_parecer: `${rodada}/${p.papel}`, achados: p.achados.map((a) => ({ ...a, id: `${rodada}/${p.papel}-1` })) }));
    };
    const altaSpec = { id: `${RSPEC}/seguranca-1`, severidade: "alta", arquivo: "spec.md", linha: 1, titulo: "t", evidencia: "e", sugestao: "s" };
    gravarRodadaSpec([parecerSpec("seguranca"), parecerSpec("produto")]);

    // A rodada de código na PR, com os três papéis (o `seguranca` entra porque a spec é sensível).
    const RC = "codigo-cccccccccccc-20261204T110000";
    const parecerCod = (papel, achados = []) => ({ versao: 1, rodada: RC, id_parecer: `${RC}/${papel}`, papel, etapa: "codigo", executor: "claude", executor_pedido: "claude", modelo: "m", head_revisado: hy, estado: "ok", motivo: null, envio_sha256: null, achados, divergencias: [], resumo: "r", ms: 1 });
    const dono = (body) => ({ author: { login: "dono" }, authorAssociation: "OWNER", body });
    const cp = (p) => dono(`<!-- gm:parecer id=${p.id_parecer} -->\n\`\`\`json\n${JSON.stringify(p)}\n\`\`\`\n`);
    const g4 = (linhas = "", head = hy) => dono(`<!-- gm:g4 rodada=${RC} -->\nPortão local: verde em ${head}\n${linhas}\n`);
    const limpos = [cp(parecerCod("revisor")), cp(parecerCod("arquiteto")), cp(parecerCod("seguranca")), g4()];
    const cfg = join(raiz, "config-177.json");
    writeFileSync(cfg, JSON.stringify({ autores: ["dono"] }));
    const pr177 = ({ comentarios = limpos, head = hy, branch = "feat/81-y", base = "dev", basePr = base, spec = spec2, issues = {}, extra = [] } = {}) => {
      writeFileSync(arquivoCenario, JSON.stringify({ pr: { state: "OPEN", baseRefName: basePr, mergeable: "MERGEABLE", headRefOid: head, headRefName: branch, body: "Card: #81\nx", comments: comentarios }, checks: [], issues }));
      const r = spawnSync(process.execPath, [script, "--repo", "o/r", "--pr", "7", "--spec", spec, "--base", base, "--ci", "nao", "--config", cfg, ...extra], { cwd: c2, encoding: "utf8", timeout: 60000, env: { PATH: `${bin}:${process.env.PATH}`, HOME: raiz, GH_FALSO: arquivoCenario, ...ambienteGit } });
      try { return JSON.parse(r.stdout.trim()); } catch { return { erro: r.stderr }; }
    };

    let saida = pr177();
    afirmar(saida?.pode === true && saida.acao === "merge" && saida.condicoes.sensivel === true && saida.condicoes["segundo-humano"] === true, "fail-closed + \"não\" na base + portão novo limpo + spec revisada → pode, sensivel true");
    const nota = saida?.notas?.[0] ?? "";
    afirmar(saida?.notas?.length === 1 && nota.startsWith("sensivel: só por fail-closed (Spec sensível: ") && nota.includes("sem segundo humano (CLAUDE.md do repo em origin/dev)")
      && nota.includes(`aceito com o painel de IA independente (rodada ${RC})`) && nota.includes("Jev: desligado") && nota.includes(`painel da spec: rodada ${RSPEC} (`), "a nota traz a linha do --consultar, o rótulo da fonte, a rodada, o motivo do Jev e a rodada da spec");
    afirmar(/seguranca [0-9a-f]{12}/.test(nota) && !nota.includes(raiz), "a nota leva os 12 primeiros do sha256 de cada parecer da spec, e nenhum caminho");

    registrar({ ...soFail, dado: ["autor", "jev-indisponivel"] });
    saida = pr177();
    afirmar(saida?.pode === false && saida.condicoes.sensivel === false && saida.acao === "parar" && saida.notas.length === 0, "`autor` numa categoria → recusa como hoje");
    registrar({ ...soFail, deploy: ["jev-sim"] });
    saida = pr177();
    afirmar(saida?.pode === false && saida.condicoes.sensivel === false && saida.acao === "parar", "`jev-sim` numa categoria → recusa");
    registrar({ ...soFail, deploy: ["confianca-baixa"] });
    afirmar(pr177()?.pode === true, "`confianca-baixa` conta como fail-closed");
    registrar(soFail);

    // A dispensa vale só para a PR cuja base é a --base: empilhada por `Motivo da base`, o --base escolheria de
    // onde o `Segundo humano` é lido.
    const specMotivo = join(raiz, "spec-motivo", "spec.md");
    mkdirSync(dirname(specMotivo), { recursive: true });
    const textoMotivo = texto2.replace(/^## Execution\n/m, "## Execution\n- Motivo da base: depende de outra PR\n");
    writeFileSync(specMotivo, textoMotivo);
    const regMotivo = JSON.parse(readFileSync(reg2, "utf8"));
    regMotivo.rodadas[0].sha256 = createHash("sha256").update(textoMotivo).digest("hex");
    writeFileSync(join(dirname(specMotivo), "sensibilidade.json"), JSON.stringify(regMotivo));
    afirmar(/Motivo da base/.test(readFileSync(specMotivo, "utf8")), "(a spec do caso traz `Motivo da base` no ## Execution)");
    saida = pr177({ basePr: "outra", spec: specMotivo });
    afirmar(saida?.condicoes.base === true && saida.condicoes.sensivel === false && saida.acao === "parar" && saida.falhas.some((f) => f.includes("dispensa negada: PR fora da base")), "PR empilhada por Motivo da base, --base com o \"não\" → a dispensa é negada");

    saida = pr177({ base: "base-sem" });
    afirmar(saida?.condicoes.sensivel === false && saida.acao === "parar" && saida.falhas.some((f) => f.includes("dispensa negada: sem segundo humano não declarado")), "CLAUDE.md da base sem a linha → recusa, com o motivo");
    saida = pr177({ comentarios: [dono(g4Corpo({ headFinal: hy, portao: hy, tabela: [] }))] });
    afirmar(saida?.condicoes.sensivel === false && saida.acao === "parar" && saida.falhas.some((f) => f.includes("regra antiga")), "regra antiga (sem gm:parecer) → recusa");

    saida = pr177({ head: hz, branch: "feat/81-z", base: "base-sim", comentarios: [cp({ ...parecerCod("revisor"), head_revisado: hz }), cp({ ...parecerCod("arquiteto"), head_revisado: hz }), cp({ ...parecerCod("seguranca"), head_revisado: hz }), g4("", hz)] });
    afirmar(saida?.pode === false && saida.condicoes["segundo-humano"] === false && saida.condicoes.sensivel === false && saida.acao === "parar", "PR que muda a linha para \"não\" com a base dizendo \"sim\" → recusa (segundo-humano e sensivel)");
    registrar(Object.fromEntries(cats.map((c) => [c, []])));
    saida = pr177({ head: hz, branch: "feat/81-z", base: "base-sim", comentarios: [cp({ ...parecerCod("revisor"), head_revisado: hz }), cp({ ...parecerCod("arquiteto"), head_revisado: hz }), g4("", hz)] });
    afirmar(saida?.pode === false && saida.condicoes.sensivel === true && saida.condicoes["segundo-humano"] === false && saida.acao === "parar" && saida.falhas.some((f) => f.startsWith("segundo-humano:")), "PR não sensível que muda a linha → recusa (segundo-humano), parar");
    registrar(soFail);

    gravarRodadaSpec([parecerSpec("seguranca", { achados: [altaSpec] }), parecerSpec("produto")]);
    saida = pr177();
    afirmar(saida?.pode === false && saida.condicoes.sensivel === false && saida.falhas.some((f) => f.includes("alta do seguranca na spec")), "`alta` do seguranca na rodada da spec → recusa");
    gravarRodadaSpec([parecerSpec("seguranca", { estado: "falhou" }), parecerSpec("produto")]);
    afirmar(pr177()?.condicoes.sensivel === false, "seguranca que falhou na rodada da spec → recusa");
    gravarRodadaSpec([parecerSpec("seguranca", { artefato: { caminho: "spec.md", sha256: "x", sha256_corpo: "0".repeat(64) } })]);
    saida = pr177();
    afirmar(saida?.condicoes.sensivel === false && saida.falhas.some((f) => f.includes("sem rodada do painel da spec na versão atual")), "rodada da spec de outra versão → recusa");
    gravarRodadaSpec([parecerSpec("seguranca", { card: "o/r#82" })]);
    afirmar(pr177()?.condicoes.sensivel === false, "rodada da spec de outro card → recusa");
    gravarRodadaSpec([parecerSpec("seguranca", { achados: [altaSpec] })], "spec-feature-bbbbbbbbbbbb-20261204T090000");
    mkdirSync(join(dirPareceres, RSPEC), { recursive: true });
    writeFileSync(join(dirPareceres, RSPEC, "seguranca.json"), JSON.stringify(parecerSpec("seguranca")));
    afirmar(pr177()?.pode === true, "duas rodadas da versão atual → vale a mais recente");
    gravarRodadaSpec([parecerSpec("seguranca"), parecerSpec("produto")]);

    const altaCod = { id: `${RC}/seguranca-1`, severidade: "alta", arquivo: "feature.txt", linha: 1, titulo: "t", evidencia: "e", sugestao: "s" };
    saida = pr177({ comentarios: [cp(parecerCod("revisor")), cp(parecerCod("arquiteto")), cp(parecerCod("seguranca", [altaCod])), g4(`${RC}/seguranca-1: corrigido em ${corrigido.slice(0, 9)}`)] });
    afirmar(saida?.condicoes.g4 === true && saida.condicoes.sensivel === false && saida.falhas.some((f) => f.includes(`alta do seguranca no código (${RC}/seguranca-1)`)), "`alta` do seguranca no código, mesmo tratado → recusa");
    saida = pr177({ comentarios: [cp(parecerCod("revisor")), cp(parecerCod("arquiteto")), g4()] });
    afirmar(saida?.condicoes.g4 === false && saida.pode === false, "sem o parecer do seguranca no código → g4 falha (o papel é exigido com spec sensível)");
    saida = pr177({ comentarios: [cp(parecerCod("revisor")), cp(parecerCod("arquiteto")), g4()], extra: ["--papeis", "revisor,arquiteto"] });
    afirmar(saida?.condicoes.g4 === true && saida.condicoes.sensivel === false && saida.acao === "parar" && saida.falhas.some((f) => f.includes(`dispensa negada: sem parecer ok do seguranca na rodada de código ${RC}`)), "`--papeis` sem o seguranca e rodada sem ele → g4 passa, mas a dispensa é negada");

    // #177 critérios 3, 5 e 7: cadeia de rodadas publicada, `alta` do seguranca num elo anterior, card de
    // follow-up que cita a PR, e herança de head depois de um merge da dev.
    const R1 = "codigo-dddddddddddd-20261204T120000";
    const R2 = "codigo-eeeeeeeeeeee-20261204T130000";
    const papeis3 = ["revisor", "arquiteto", "seguranca"];
    const pc = (rodada, papel, h, { achados = [], delta = null, divergencias = [] } = {}) => ({ versao: 1, rodada, id_parecer: `${rodada}/${papel}`, papel, etapa: delta ? "codigo-delta" : "codigo", executor: "claude", executor_pedido: "claude", modelo: "m", head_revisado: h, estado: "ok", motivo: null, envio_sha256: null, achados, divergencias, resumo: "r", ms: 1, ...(delta ? { range: { base: delta, head: h, base_sha: delta } } : {}) });
    const g4r = (rodada, linhas = "", h = hy) => dono(`<!-- gm:g4 rodada=${rodada} -->\nPortão local: verde em ${h}\n${linhas}\n`);
    const rodada1 = (porPapel = {}) => papeis3.map((p) => cp(pc(R1, p, corrigido, porPapel[p] ?? {})));
    const rodada2 = (porPapel = {}) => papeis3.map((p) => cp(pc(R2, p, hy, { delta: corrigido, ...(porPapel[p] ?? {}) })));

    saida = pr177({ comentarios: [...rodada1(), ...rodada2(), g4r(R2)] });
    afirmar(saida?.pode === true && saida.condicoes.g4 === true && saida.notas[0]?.includes(`(rodada ${R2})`), "cadeia de duas rodadas (inteira em r1, delta em r2) publicada → aceita, com a dispensa na rodada delta");
    saida = pr177({ comentarios: [...rodada2(), g4r(R2)] });
    afirmar(saida?.pode === false && saida.condicoes.g4 === false && saida.falhas.some((f) => f.includes(`rodada delta ${R2} sem cadeia até uma rodada inteira`)), "rodada delta sem a inteira publicada → recusa");
    const media1 = { id: `${R1}/revisor-1`, severidade: "media", arquivo: "feature.txt", linha: 1, titulo: "t", evidencia: "e", sugestao: "s" };
    saida = pr177({ comentarios: [...rodada1({ revisor: { achados: [media1] } }), ...rodada2(), g4r(R2)] });
    afirmar(saida?.condicoes.g4 === false && saida.falhas.some((f) => f.includes(`não há gm:g4 rodada=${R1} (elo da cadeia)`)) && saida.falhas.some((f) => f.includes(`${R1}/revisor-1: sem linha`)), "achado de um elo anterior sem o gm:g4 dele → recusa, nomeando o elo");

    // `alta` do seguranca refutado (com concorda) na rodada 1, rodada 2 delta limpa: o g4 passa, a dispensa não.
    const alta1 = { id: `${R1}/seguranca-1`, severidade: "alta", arquivo: "feature.txt", linha: 1, titulo: "t", evidencia: "e", sugestao: "s" };
    const comAlta = [
      ...rodada1({ seguranca: { achados: [alta1] }, arquiteto: { divergencias: [{ achado_id: alta1.id, papeis_contra: ["arquiteto"] }] } }),
      g4r(R1, `${R1}/seguranca-1: refutado: feature.txt:1 não é exposto concorda: ${R1}/arquiteto`, corrigido),
      ...rodada2(), g4r(R2),
    ];
    saida = pr177({ comentarios: comAlta });
    afirmar(saida?.condicoes.g4 === true && saida.condicoes.sensivel === false && saida.acao === "parar" && saida.falhas.some((f) => f.includes(`alta do seguranca no código (${R1}/seguranca-1)`)), "`alta` do seguranca refutado na rodada 1 e rodada 2 delta limpa → recusa (a cadeia inteira conta)");

    // Rodada inteira nova depois da que teve o `alta`: a cadeia termina nela, mas o `alta` anterior ainda conta,
    // publicado na PR ou só nos pareceres locais do card (achado seguranca-1 da rodada de código do #177).
    const R3 = "codigo-ffffffffffff-20261204T140000";
    const rodada3 = () => papeis3.map((p) => cp(pc(R3, p, hy)));
    saida = pr177({ comentarios: [...comAlta.slice(0, 4), ...rodada3(), g4r(R3)] });
    afirmar(saida?.condicoes.g4 === true && saida.condicoes.sensivel === false && saida.falhas.some((f) => f.includes(`alta do seguranca no código (${R1}/seguranca-1)`)), "`alta` do seguranca numa rodada inteira anterior, fora da cadeia, publicada → recusa");
    mkdirSync(join(dirPareceres, R1), { recursive: true });
    writeFileSync(join(dirPareceres, R1, "seguranca.json"), JSON.stringify({ ...pc(R1, "seguranca", corrigido, { achados: [alta1] }), card: "o/r#81" }));
    saida = pr177({ comentarios: [...rodada3(), g4r(R3)] });
    afirmar(saida?.condicoes.sensivel === false && saida.falhas.some((f) => f.includes(`alta do seguranca no código (${R1}/seguranca-1)`)), "`alta` do seguranca só num parecer local do card → recusa");
    writeFileSync(join(dirPareceres, R1, "seguranca.json"), JSON.stringify({ ...pc(R1, "seguranca", corrigido, { achados: [alta1] }), card: "r#81" }));
    saida = pr177({ comentarios: [...rodada3(), g4r(R3)] });
    afirmar(saida?.condicoes.sensivel === false && saida.falhas.some((f) => f.includes(`alta do seguranca no código (${R1}/seguranca-1)`)), "`alta` do seguranca num parecer local gravado como `<repo>#<n>` → recusa");
    writeFileSync(join(dirPareceres, R1, "seguranca.json"), JSON.stringify({ ...pc(R1, "seguranca", corrigido, { achados: [alta1] }), card: "outro/r#81" }));
    afirmar(pr177({ comentarios: [...rodada3(), g4r(R3)] })?.pode === true, "`alta` local de outro dono não conta");
    writeFileSync(join(dirPareceres, R1, "seguranca.json"), JSON.stringify({ ...pc(R1, "seguranca", corrigido, { achados: [alta1] }), card: "o/r#82" }));
    afirmar(pr177({ comentarios: [...rodada3(), g4r(R3)] })?.pode === true, "`alta` local de outro card não conta");
    rmSync(join(dirPareceres, R1), { recursive: true, force: true });

    // `já refutado em` pelos comentários: só de autor permitido.
    const media2 = { id: `${R2}/revisor-1`, severidade: "media", arquivo: "feature.txt", linha: 4, titulo: "T", evidencia: "e", sugestao: "s" };
    const jaRef = (g4De1) => [...rodada1({ revisor: { achados: [media1] } }), g4De1, ...rodada2({ revisor: { achados: [media2] } }), g4r(R2, `${R2}/revisor-1: refutado: já refutado em ${R1}/revisor-1`)];
    saida = pr177({ comentarios: jaRef(g4r(R1, `${R1}/revisor-1: refutado: feature.txt:1 cobre`, corrigido)) });
    afirmar(saida?.pode === true, "`já refutado em` de uma rodada anterior publicada, de autor permitido → aceita");
    const intruso = (body) => ({ author: { login: "intruso" }, authorAssociation: "NONE", body });
    saida = pr177({ comentarios: jaRef(g4r(R1, `${R1}/revisor-1: refutado: não acho que seja`, corrigido)) });
    afirmar(saida?.pode === false && saida.falhas.some((f) => f.includes(`${R2}/revisor-1`) && f.includes("não há refutação válida")), "`já refutado em` de uma refutação anterior sem evidência → recusa (a anterior é reavaliada)");
    saida = pr177({ comentarios: jaRef(intruso(g4r(R1, `${R1}/revisor-1: refutado: feature.txt:1 cobre`, corrigido).body)) });
    afirmar(saida?.pode === false && saida.falhas.some((f) => f.includes(`${R2}/revisor-1`) && f.includes("não há refutação válida")), "a refutação anterior num gm:g4 de terceiro não vale → recusa");

    // `card #<f>` de follow-up que cita a PR (critério 5).
    const comCard = [...rodada1(), ...rodada2({ revisor: { achados: [media2] } }), g4r(R2, `${R2}/revisor-1: card #90`)];
    saida = pr177({ comentarios: comCard, issues: { 90: { state: "OPEN", author: { login: "dono" }, body: "Follow-up da entrega do #81\n\nPR: #7\n", comments: [] } } });
    afirmar(saida?.pode === true, "`card #<f>` aberto, de autor permitido, que cita a PR → aceito");
    saida = pr177({ comentarios: comCard, issues: { 90: { state: "OPEN", author: { login: "dono" }, body: "Follow-up da entrega do #81\n", comments: [] } } });
    afirmar(saida?.pode === false && saida.falhas.some((f) => f.includes("não cita a PR")), "`card #<f>` que não cita a PR → recusa");

    // Merge da dev: a dev avança sem tocar o card, e a branch junta a dev.
    git(c2, "checkout", "-q", "dev");
    commitar2("dev3.txt", "dev3\n");
    git(c2, "push", "-q", "origin", "dev");
    git(c2, "checkout", "-q", "-b", "feat/81-m", hy);
    git(c2, "checkout", "-q", "feat/81-y");
    git(c2, "fetch", "-q", "origin");
    git(c2, "merge", "-q", "--no-edit", "origin/dev");
    const hm = git(c2, "rev-parse", "HEAD");
    const herdado = [cp(parecerCod("revisor")), cp(parecerCod("arquiteto")), cp(parecerCod("seguranca"))];
    saida = pr177({ head: hm, comentarios: [...herdado, g4("", hm)] });
    afirmar(saida?.pode === true && saida.condicoes.g4 === true && saida.condicoes.atualizada === true, "merge da dev sem tocar arquivo do card → pode, com a rodada de antes do merge (sem rodada nova)");
    saida = pr177({ head: hm, comentarios: [...herdado, g4("", hy)] });
    afirmar(saida?.pode === false && saida.condicoes.ci === false && saida.condicoes.g4 === true, "o Portão local verde no head revisado não vale para o head do merge (a suíte roda de novo)");
    // Merge "mau": junta a dev e, no mesmo commit, muda o arquivo do card.
    git(c2, "checkout", "-q", "feat/81-m");
    git(c2, "merge", "-q", "--no-commit", "--no-ff", "origin/dev");
    writeFileSync(join(c2, "feature.txt"), "mudado no merge\n");
    git(c2, "add", "-A");
    git(c2, "commit", "-q", "--no-edit");
    const hmau = git(c2, "rev-parse", "HEAD");
    saida = pr177({ head: hmau, branch: "feat/81-m", comentarios: [...herdado, g4("", hmau)] });
    afirmar(saida?.pode === false && saida.condicoes.g4 === false && saida.falhas.some((f) => f.startsWith("g4: pareceres: nenhuma rodada")), "merge que muda arquivo do card → recusa (a revisão não herda)");
  }

  console.log("só leitura");
  {
    const status = () => git(clone, "status", "--porcelain");
    const refs = () => git(clone, "for-each-ref", "--format=%(refname) %(objectname)");
    gravarSpec(textoSpec);
    git(clone, "add", "-A");
    git(clone, "commit", "-q", "-m", "spec limpa");
    const antes = { status: status(), refs: refs(), registro: readFileSync(registro, "utf8") };
    const c = cenarioBase();
    c.pr.headRefOid = head2;
    comentarioG4(c, { headFinal: head2, portao: head2 });
    rodar(c);
    afirmar(status() === antes.status && refs().split("\n").filter((l) => !l.includes("refs/remotes/")).join() === antes.refs.split("\n").filter((l) => !l.includes("refs/remotes/")).join(), "a árvore e as refs locais ficam como estavam");
    afirmar(readFileSync(registro, "utf8") === antes.registro, "o registro da spec não é reescrito");
    const verbos = readFileSync(arquivoCenario + ".chamadas", "utf8").split("\n").filter(Boolean).map((l) => l.split(" ").slice(0, 2).join(" "));
    afirmar(verbos.every((v) => v === "pr view" || v === "pr checks" || v === "issue view"), "o gh só recebe leituras: pr view, pr checks e issue view (o `card #n`)");
  }

  console.log("código 2: argumento e leitura");
  {
    const ok = ["--repo", "o/r", "--pr", "7", "--spec", spec, "--base", "dev", "--ci", "sim"];
    const sem = (nome) => { const i = ok.indexOf(nome); return [...ok.slice(0, i), ...ok.slice(i + 2)]; };
    for (const [rotulo, argumentos] of [
      ["sem --repo", sem("--repo")],
      ["sem --ci", sem("--ci")],
      ["--ci talvez", [...sem("--ci"), "--ci", "talvez"]],
      ["--pr abc", [...sem("--pr"), "--pr", "abc"]],
      ["--repo sem barra", [...sem("--repo"), "--repo", "repo"]],
      ["argumento a mais", [...ok, "--merge"]],
      ["--base repetido", [...ok, "--base", "main"]],
      ["spec que não existe", [...sem("--spec"), "--spec", join(pasta, "nao", "spec.md")]],
      ["spec com outro nome", [...sem("--spec"), "--spec", registro]],
    ]) {
      const { r } = rodar(cenarioBase(), { argumentos });
      afirmar(r.status === 2 && r.stdout === "" && r.stderr.startsWith("merge-dev.mjs: "), `${rotulo} → código 2, stdout vazio`);
    }
    const quebrado = { ...cenarioBase(), ghQuebrado: true };
    const { r } = rodar(quebrado);
    afirmar(r.status === 2 && r.stderr.includes("gh pr view falhou"), "gh que falha → código 2 com a causa");
  }
} finally {
  rmSync(raiz, { recursive: true, force: true });
}

// A suíte da F2 inteira por um comando só (E1): cada teste novo roda em processo próprio, e qualquer um que
// saia diferente de 0 derruba este.
console.log("testes do portão da F2 (agregados)");
for (const nome of ["portao-tratamento", "portao-pareceres", "portao-qa", "portao-pr", "portao-hook"]) {
  const r = spawnSync(process.execPath, [join(aqui, `${nome}-teste.mjs`)], { encoding: "utf8", timeout: 300000 });
  afirmar(r.status === 0, `${nome}-teste.mjs sai 0`);
  if (r.status !== 0) console.log(`${r.stdout.split("\n").filter((l) => l.includes("FALHA")).join("\n")}\n${r.stderr}`);
}

console.log(falhas === 0 ? "\ntudo certo" : `\n${falhas} falha(s)`);
process.exit(falhas === 0 ? 0 : 1);
