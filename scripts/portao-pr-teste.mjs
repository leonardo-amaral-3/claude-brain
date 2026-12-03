#!/usr/bin/env node
// Testa skills/_esteira/portao-pr.mjs (F2 do #113) sem rede e sem framework: repositório temporário com
// `origin` bare e um `gh` falso COM ESTADO (os comentários da PR) na frente do PATH. Nunca o `gh` de
// verdade, e nada fora de diretório temporário; o CLAUDE_CONFIG_DIR é sempre temporário.
// Uso: node scripts/portao-pr-teste.mjs
// Sai 0 se todos os cenários passam, 1 se algum falha.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const aqui = dirname(fileURLToPath(import.meta.url));
const script = join(aqui, "..", "plugins", "gm", "skills", "_esteira", "portao-pr.mjs");

let falhas = 0;
function afirmar(ok, msg) {
  console.log(`  ${ok ? "ok  " : "FALHA"} ${msg}`);
  if (!ok) falhas++;
}
const sha = (t) => createHash("sha256").update(t).digest("hex");

// O `gh` falso: o estado inteiro mora em $GH_FALSO (JSON). `pr comment` acrescenta um comentário do dono.
const GH_FALSO = `#!/usr/bin/env node
const fs = require("node:fs");
const f = process.env.GH_FALSO;
const e = JSON.parse(fs.readFileSync(f, "utf8"));
const args = process.argv.slice(2);
fs.appendFileSync(f + ".chamadas", args.join(" ") + "\\n");
const [grupo, acao, id] = args;
if (grupo === "pr" && acao === "view") { process.stdout.write(JSON.stringify(e.pr)); process.exit(0); }
if (grupo === "issue" && acao === "view") {
  const i = e.issues[id];
  if (!i) { process.stderr.write("not found\\n"); process.exit(1); }
  process.stdout.write(JSON.stringify(i)); process.exit(0);
}
if (grupo === "pr" && acao === "comment") {
  const corpo = fs.readFileSync(args[args.indexOf("--body-file") + 1], "utf8");
  e.pr.comments.push({ author: { login: "dono" }, authorAssociation: "OWNER", body: corpo });
  fs.writeFileSync(f, JSON.stringify(e)); process.exit(0);
}
process.stderr.write("gh falso: comando não previsto: " + args.join(" ") + "\\n"); process.exit(64);
`;

const raiz = mkdtempSync(join(tmpdir(), "portao-pr-"));
try {
  const bin = join(raiz, "bin");
  mkdirSync(bin);
  writeFileSync(join(bin, "gh"), GH_FALSO);
  chmodSync(join(bin, "gh"), 0o755);
  const casa = join(raiz, "claude-home"); // CLAUDE_CONFIG_DIR: o portão local lê as falas daqui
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
  git(clone, "checkout", "-q", "-b", "feat/117-x");
  const correcao = commitar("correcao.txt", "corrige\n");
  const head = commitar("feature.txt", "feature\n");

  const comum = join(clone, ".git", "esteira");
  const RODADA = "codigo-aaaaaaaaaaaa-20261202T100000";
  const parecer = (papel, headRevisado, achados = []) => ({
    versao: 1, rodada: RODADA, id_parecer: `${RODADA}/${papel}`, papel, etapa: "codigo", executor: "claude", executor_pedido: "claude",
    modelo: "m", head_revisado: headRevisado, estado: "ok", motivo: null, envio_sha256: null, divergencias: [], resumo: "r", ms: 1,
    achados: achados.map((a, i) => ({ id: `${RODADA}/${papel}-${i + 1}`, severidade: a, arquivo: "feature.txt", linha: 1, titulo: "t", evidencia: "e", sugestao: "s" })),
  });
  const gravarPareceres = (headRevisado, achadosRevisor = ["media"]) => {
    rmSync(join(comum, "pareceres"), { recursive: true, force: true });
    for (const p of [parecer("revisor", headRevisado, achadosRevisor), parecer("arquiteto", headRevisado)]) {
      mkdirSync(join(comum, "pareceres", RODADA), { recursive: true });
      writeFileSync(join(comum, "pareceres", RODADA, `${p.papel}.json`), JSON.stringify(p));
    }
  };
  const tratamentoArq = join(raiz, "tratamento.md");
  const corpoG4 = (linhas) => `<!-- gm:g4 rodada=${RODADA} -->\n${linhas}\n`;
  const A1 = `${RODADA}/revisor-1`;

  const estado = join(raiz, "estado.json");
  const novoEstado = (extra = {}) => writeFileSync(estado, JSON.stringify({ pr: { state: "OPEN", headRefOid: head, comments: [], ...extra.pr }, issues: extra.issues ?? {} }));
  const lerEstado = () => JSON.parse(readFileSync(estado, "utf8"));
  const rodar = (args, env = {}) => {
    const r = spawnSync(process.execPath, [script, ...args], { cwd: clone, encoding: "utf8", timeout: 60000, env: { PATH: `${bin}:${process.env.PATH}`, HOME: raiz, GH_FALSO: estado, CLAUDE_CONFIG_DIR: casa, ...ambienteGit, ...env } });
    let saida = null;
    try { saida = JSON.parse(r.stdout.trim().split("\n").at(-1)); } catch { /* fica null */ }
    return { r, saida };
  };
  const cfgPath = join(raiz, "config.json");
  writeFileSync(cfgPath, JSON.stringify({ autores: ["dono"] }));
  const base = ["--repo", "o/r", "--base", "dev", "--config", cfgPath];
  const local = (extra = []) => rodar(["--local", ...base, ...extra]);

  console.log("--local");
  {
    novoEstado();
    gravarPareceres(head);
    writeFileSync(tratamentoArq, `${A1}: corrigido em ${correcao.slice(0, 9)}\n`);
    const ok = local(["--tratamento", tratamentoArq]);
    afirmar(ok.r.status === 0 && ok.saida?.ok === true && ok.saida.rodada === RODADA && ok.saida.condicoes.pareceres && ok.saida.condicoes.tratamento, "pareceres no head e achado corrigido por sha da branch → verde (código 0)");
    afirmar(existsSync(join(comum, "vereditos", `${head}.json`)), "grava o veredito, preso ao sha, em <git-common-dir>/esteira/, fora da árvore");
    afirmar(git(clone, "status", "--porcelain") === "", "a árvore de trabalho não mudou (o veredito e os pareceres ficam no git-common-dir)");
    const sem = local();
    afirmar(sem.r.status === 1 && sem.saida.falhas.some((f) => f.includes("falta --tratamento")), "achado sem tratamento → recusa (código 1) com o motivo");
    writeFileSync(tratamentoArq, `${A1}: corrigido em ${"1".repeat(9)}\n`);
    afirmar(local(["--tratamento", tratamentoArq]).r.status === 1, "sha que não é da branch → recusa");
    writeFileSync(tratamentoArq, `${A1}: aceito: isso não vale para media\n`);
    afirmar(local(["--tratamento", tratamentoArq]).r.status === 1, "aceito em achado que não é baixa → recusa");
    gravarPareceres(git(clone, "rev-parse", "HEAD~1"));
    writeFileSync(tratamentoArq, `${A1}: corrigido em ${correcao.slice(0, 9)}\n`);
    const velho = local(["--tratamento", tratamentoArq]);
    afirmar(velho.r.status === 1 && velho.saida.falhas.some((f) => f.startsWith("pareceres:")), "parecer de um head anterior, com diff desde então → recusa");
    // Rodadas locais de outra coisa (provadas) são ignoradas; as que não se provam bloqueiam (falha fechada).
    const recusaPorPareceres = (x) => x.r.status === 1 && x.saida.condicoes?.transicao !== true && x.saida.falhas.some((f) => f.startsWith("pareceres:"));
    git(clone, "checkout", "-q", "-b", "feat/70-outro", "origin/dev");
    const doOutro = commitar("outro.txt", "outro\n");
    git(clone, "checkout", "-q", "feat/117-x");
    gravarPareceres(doOutro);
    afirmar(local().saida?.condicoes?.transicao === true, "rodada de outro card em voo (head numa branch de outro card) não tira este da transição");
    gravarPareceres(git(clone, "rev-parse", "origin/dev"));
    afirmar(local().saida?.condicoes?.transicao === true, "rodada de card já mesclado (head na base) não tira este da transição");
    const orfao = git(clone, "commit-tree", "-p", head, "-m", "amend", `${head}^{tree}`);
    gravarPareceres(orfao);
    afirmar(recusaPorPareceres(local()), "rodada deste card que ficou velha (amend/rebase: head órfão) bloqueia a transição → recusa");
    gravarPareceres("0".repeat(14));
    afirmar(recusaPorPareceres(local()), "rodada com head que não existe (não se prova de quem é) bloqueia → recusa");
    rmSync(join(comum, "pareceres"), { recursive: true, force: true });
    mkdirSync(join(comum, "pareceres", RODADA), { recursive: true });
    writeFileSync(join(comum, "pareceres", RODADA, "revisor.json"), JSON.stringify({ ...parecer("revisor", null), estado: "falhou", motivo: "caiu" }));
    afirmar(recusaPorPareceres(local()), "rodada só com parecer `falhou` bloqueia (falhou nunca vale como sem achados) → recusa");
    writeFileSync(join(comum, "pareceres", RODADA, "revisor.json"), "{ quebrado");
    afirmar(recusaPorPareceres(local()), "parecer local ilegível bloqueia → recusa");
    const SPEC = "spec-feature-bbbbbbbbbbbb-20261202T100000";
    rmSync(join(comum, "pareceres"), { recursive: true, force: true });
    mkdirSync(join(comum, "pareceres", SPEC), { recursive: true });
    writeFileSync(join(comum, "pareceres", SPEC, "produto.json"), JSON.stringify({ ...parecer("produto", null), rodada: SPEC, id_parecer: `${SPEC}/produto`, etapa: "spec-feature", achados: [] }));
    afirmar(local().saida?.condicoes?.transicao === true, "rodada de outra etapa (spec) é ignorada");
    gravarPareceres(orfao);
    for (const papel of ["revisor", "arquiteto"]) {
      const f = join(comum, "pareceres", RODADA, `${papel}.json`);
      writeFileSync(f, JSON.stringify({ ...JSON.parse(readFileSync(f, "utf8")), card: "o/r#70" }));
    }
    afirmar(local(["--card", "117"]).saida?.condicoes?.transicao === true, "rodada cujos pareceres trazem `card` diferente do --card é ignorada");
    // card #n: sem o card da PR conhecido, recusa; com ele, recusa o próprio e aceita outro.
    gravarPareceres(head);
    novoEstado({ issues: { 10: { state: "OPEN", author: { login: "dono" }, body: "", comments: [] } } });
    writeFileSync(tratamentoArq, `${A1}: card #10\n`);
    const semCard = local(["--tratamento", tratamentoArq]);
    afirmar(semCard.r.status === 1 && semCard.saida.falhas.some((f) => f.includes("não é conhecido")), "card #n sem o card da PR conhecido (sem --card) → recusa");
    const proprio = local(["--tratamento", tratamentoArq, "--card", "10"]);
    afirmar(proprio.r.status === 1 && proprio.saida.falhas.some((f) => f.includes("própria PR")), "card #n igual ao --card → recusa");
    afirmar(local(["--tratamento", tratamentoArq, "--card", "117"]).r.status === 0, "card #n aberto, outro que não o da PR → vale");
    novoEstado();
    rmSync(join(comum, "pareceres"), { recursive: true, force: true });
    const nada = local();
    afirmar(nada.r.status === 0 && nada.saida.condicoes.transicao === true, "sem nenhum parecer local: transição, vale a regra antiga");
    // QA da E2
    gravarPareceres(head, []);
    const cfgQa = join(raiz, "config-qa.json");
    writeFileSync(cfgQa, JSON.stringify({ autores: ["dono"], qa: { superficie: "cli" } }));
    const semCriterios = rodar(["--local", "--repo", "o/r", "--base", "dev", "--config", cfgQa]);
    afirmar(semCriterios.r.status === 1 && semCriterios.saida.falhas.some((f) => f.startsWith("qa:")), "política com qa e sem --criterios → recusa");
    const ev = join(raiz, "print.txt");
    writeFileSync(ev, "tela");
    const crit = join(raiz, "criterios.json");
    writeFileSync(crit, JSON.stringify([{ id: "c#1/1", estado: "verificado", evidencia: { arquivos: [ev], sha256: [sha("tela")], head, executor: "claude" } }]));
    const comQa = rodar(["--local", "--repo", "o/r", "--base", "dev", "--config", cfgQa, "--criterios", crit]);
    afirmar(comQa.r.status === 0 && comQa.saida.condicoes.qa === true, "critério verificado no head, com o arquivo conferindo → qa verde");
    writeFileSync(crit, JSON.stringify([{ id: "c#1/1", estado: "pulado", fala_id: "20260101T000000-000000000000" }]));
    afirmar(rodar(["--local", "--repo", "o/r", "--base", "dev", "--config", cfgQa, "--criterios", crit]).r.status === 1, "pulo sem fala no log → recusa");
  }

  console.log("--publicar");
  {
    gravarPareceres(head);
    writeFileSync(tratamentoArq, `${A1}: corrigido em ${correcao.slice(0, 9)}\n`);
    local(["--tratamento", tratamentoArq]);
    novoEstado();
    const p1 = rodar(["--publicar", ...base, "--pr", "7"]);
    afirmar(p1.r.status === 0 && p1.saida.publicados.length === 2 && lerEstado().pr.comments.length === 2, "publica um gm:parecer por papel");
    afirmar(lerEstado().pr.comments.every((c) => /^<!-- gm:parecer id=codigo-/.test(c.body)), "cada comentário leva o marcador gm:parecer id=<id_parecer>");
    const p2 = rodar(["--publicar", ...base, "--pr", "7"]);
    afirmar(p2.r.status === 0 && p2.saida.publicados.length === 0 && lerEstado().pr.comments.length === 2, "publicação idempotente: não duplica");
    novoEstado({ pr: { headRefOid: "f".repeat(40) } });
    const outro = rodar(["--publicar", ...base, "--pr", "7"]);
    afirmar(outro.r.status === 1 && outro.saida.falhas.some((f) => f.startsWith("veredito local")) && lerEstado().pr.comments.length === 0, "veredito local de outro sha não vale, e nada é publicado");
    // O veredito prende o conteúdo: um parecer trocado depois do --local não é publicado com o veredito velho.
    novoEstado();
    const arqRevisor = join(comum, "pareceres", RODADA, "revisor.json");
    writeFileSync(arqRevisor, JSON.stringify({ ...JSON.parse(readFileSync(arqRevisor, "utf8")), achados: [] }));
    const trocado = rodar(["--publicar", ...base, "--pr", "7"]);
    afirmar(trocado.r.status === 1 && trocado.saida.falhas.some((f) => f.includes("mudaram depois do --local")) && lerEstado().pr.comments.length === 0, "parecer trocado depois do --local → recusa, nada publicado");
    // Transição: o --publicar só aceita "nada a publicar" com o veredito de transição do --local no head.
    rmSync(join(comum, "pareceres"), { recursive: true, force: true });
    rmSync(join(comum, "vereditos"), { recursive: true, force: true });
    const semVeredito = rodar(["--publicar", ...base, "--pr", "7"]);
    afirmar(semVeredito.r.status === 1 && semVeredito.saida.falhas.some((f) => f.startsWith("veredito local")), "transição sem veredito do --local → recusa");
    afirmar(local().saida?.condicoes?.transicao === true, "--local sem pareceres → transição, com veredito gravado");
    const transicao = rodar(["--publicar", ...base, "--pr", "7"]);
    afirmar(transicao.r.status === 0 && transicao.saida.publicados.length === 0 && lerEstado().pr.comments.length === 0, "transição com veredito → sai 0 sem publicar nada");
    gravarPareceres(head);
    local(["--tratamento", tratamentoArq]);
    const chamadas = readFileSync(estado + ".chamadas", "utf8").split("\n");
    afirmar(chamadas.filter((c) => c.startsWith("pr comment")).length === 2, "a única escrita do script é `gh pr comment`");
  }

  console.log("--so-comentarios (o check do CI)");
  {
    // Os pareceres e o veredito moram na máquina; o CI só tem os comentários.
    novoEstado();
    rodar(["--publicar", ...base, "--pr", "7"]);
    rmSync(join(comum, "pareceres"), { recursive: true, force: true });
    rmSync(join(comum, "vereditos"), { recursive: true, force: true });
    const g4 = { author: { login: "dono" }, authorAssociation: "OWNER", body: corpoG4(`${A1}: corrigido em ${correcao.slice(0, 9)}`) };
    const comG4 = () => { const e = lerEstado(); e.pr.comments = e.pr.comments.filter((c) => !c.body.includes("gm:g4")); return e; };
    const poe = (e, c) => { e.pr.comments.push(c); writeFileSync(estado, JSON.stringify(e)); };
    const ci = (extra = []) => rodar(["--so-comentarios", "--repo", "o/r", "--base", "dev", "--autores", "dono", "--pr", "7", ...extra], { CLAUDE_CONFIG_DIR: join(raiz, "nao-existe") });
    afirmar(ci().r.status === 1 && ci().saida.falhas.some((f) => f.includes("tratamento")), "gm:parecer sem o tratamento (gm:g4 rodada=) → recusa");
    poe(comG4(), g4);
    const verde = ci();
    afirmar(verde.r.status === 0 && verde.saida.ok && verde.saida.rodada === RODADA, "pareceres nos comentários + tratamento válido → verde, sem ler a pasta local");
    afirmar(!existsSync(join(raiz, "nao-existe")), "não lê nem cria <CLAUDE_HOME>");
    afirmar(verde.saida.notas.some((n) => /QA e falas/.test(n)) && verde.saida.condicoes.qa === undefined, "não confere QA nem falas, e a saída diz isso");
    const e = comG4(); poe(e, { ...g4, author: { login: "intruso" }, authorAssociation: "NONE" });
    afirmar(ci().r.status === 1, "gm:g4 de autor não permitido é ignorado → recusa");
    const e2 = comG4(); e2.pr.comments = e2.pr.comments.map((c) => (c.body.includes("gm:parecer") ? { ...c, author: { login: "intruso" }, authorAssociation: "NONE" } : c)); poe(e2, g4);
    afirmar(ci().r.status === 1, "gm:parecer de autor não permitido é ignorado → sem parecer válido");
    // Transição: nenhuma gm:parecer → regra antiga
    const legado = (corpo, assoc = "OWNER", login = "dono") => { novoEstado({ pr: { comments: corpo ? [{ author: { login }, authorAssociation: assoc, body: corpo }] : [] } }); return ci(); };
    const g4Antigo = (h, tabela) => ["<!-- gm:g4 -->", `Head final: ${h}`, `Portão local: verde em ${h}`, "", "| achado | arquivo:linha | tratamento |", "|---|---|---|", ...tabela].join("\n");
    afirmar(legado(g4Antigo(head, [`| a1 | x.mjs:1 | corrigido em ${correcao.slice(0, 9)} |`])).r.status === 0, "transição: PR sem gm:parecer e com gm:g4 antigo válido → verde");
    afirmar(legado(null).r.status === 1, "transição: PR sem gm:parecer e sem gm:g4 → recusa");
    afirmar(legado(g4Antigo(head, ["| a1 | x.mjs:1 | talvez |"])).r.status === 1, "transição: achado sem tratamento no gm:g4 antigo → recusa");
    afirmar(legado(g4Antigo("0".repeat(40), [])).r.status === 1, "transição: Head final que não é o head → recusa");
    afirmar(legado(g4Antigo(head, []), "NONE", "intruso").r.status === 1, "transição: gm:g4 de autor não permitido → recusa");
  }

  console.log("uso");
  {
    afirmar(rodar([]).r.status === 2, "sem modo → código 2");
    afirmar(rodar(["--local", "--publicar", "--repo", "o/r"]).r.status === 2, "dois modos → código 2");
    afirmar(rodar(["--publicar", "--repo", "o/r"]).r.status === 2, "--publicar sem --pr → código 2");
    afirmar(rodar(["--so-comentarios", "--repo", "o/r", "--pr", "x"]).r.status === 2, "--pr que não é número → código 2");
    afirmar(rodar(["--local", "--repo", "o/r", "--head", "../x"]).r.status === 2, "--head que não é sha → código 2 (vira nome de arquivo do veredito)");
    afirmar(rodar(["--local", "--repo", "o/r", "--card", "x"]).r.status === 2, "--card que não é número → código 2");
  }
} finally {
  rmSync(raiz, { recursive: true, force: true });
}

console.log(falhas === 0 ? "\ntudo certo" : `\n${falhas} falha(s)`);
process.exit(falhas === 0 ? 0 : 1);
