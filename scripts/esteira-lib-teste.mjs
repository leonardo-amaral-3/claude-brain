#!/usr/bin/env node
// Testa, nos dois layouts (instalado `<casa>/skills` + `<casa>/hooks`, e o do plugin `gm`), que o `sensivel.mjs`
// de `_esteira/lib/` acha o `config-efetiva.cjs`. Os shims de `merge-dev.mjs`, `sensivel.mjs` e `ondas.mjs` saíram (F4b e F4c do #113).
// Sem rede, sem cota e sem framework. Uso: node scripts/esteira-lib-teste.mjs
// Sai 0 se todos os cenários passam, 1 se algum falha.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { montarCasa } from "./instalacao-falsa.mjs";

const aqui = dirname(fileURLToPath(import.meta.url));
const raiz = join(aqui, "..");
const novo = (nome, base = raiz) => join(base, "skills", "_esteira", "lib", nome);
const doPlugin = (nome) => join(raiz, "plugins", "gm", "skills", "_esteira", "lib", nome);

let falhas = 0;
function afirmar(ok, msg) {
  console.log(`  ${ok ? "ok  " : "FALHA"} ${msg}`);
  if (!ok) falhas++;
}

const rodar = (script, argumentos, env = process.env) =>
  spawnSync(process.execPath, [script, ...argumentos], { cwd: raiz, env, encoding: "utf8", timeout: 60000 });

console.log("layout instalado: <casa>/skills/_esteira/lib → <casa>/hooks/config-efetiva.cjs");
const tmp = mkdtempSync(join(tmpdir(), "esteira-lib-"));
try {
  const casa = join(tmp, "casa");
  montarCasa(raiz, casa);
  const ws = join(tmp, "fora");
  mkdirSync(ws, { recursive: true });
  const spec = join(ws, "spec.md");
  writeFileSync(spec, "# Spec de exemplo\n\nAjusta o texto de uma mensagem de ajuda.\n");
  const workspaces = join(tmp, "brain-workspaces.json");
  writeFileSync(workspaces, JSON.stringify({ workspaces: [] }));
  const env = { PATH: process.env.PATH, HOME: casa, CLAUDE_CONFIG_DIR: casa, BRAIN_WORKSPACES: workspaces };
  const n = rodar(novo("sensivel.mjs", casa), ["--categorias", "--spec", spec], env);
  let saida = null;
  try { saida = JSON.parse(n.stdout); } catch {}
  afirmar(n.status === 0 && Array.isArray(saida?.categorias) && saida.categorias.length > 0, `caminho novo instalado: --categorias código 0 com categorias (${n.stderr.trim() || "sem stderr"})`);
  // Sem o resolvedor na instalação, para com código 2: prova que é o de `<casa>/hooks` que ele carrega.
  rmSync(join(casa, "hooks", "config-efetiva.cjs"));
  const n2 = rodar(novo("sensivel.mjs", casa), ["--categorias", "--spec", spec], env);
  afirmar(n2.status === 2 && n2.stderr.includes("não consegui carregar o resolvedor"), "sem <casa>/hooks/config-efetiva.cjs: sai com código 2");
  // Layout do plugin: <plugin>/skills/_esteira/lib → <plugin>/lib/config-efetiva.cjs (sem `hooks/` ao lado).
  console.log("layout do plugin: plugins/gm/skills/_esteira/lib → plugins/gm/lib/config-efetiva.cjs");
  const p = rodar(doPlugin("sensivel.mjs"), ["--categorias", "--spec", spec], env);
  let saidaP = null;
  try { saidaP = JSON.parse(p.stdout); } catch {}
  afirmar(p.status === 0 && Array.isArray(saidaP?.categorias) && saidaP.categorias.length > 0, `layout do plugin: --categorias código 0 (${p.stderr.trim() || "sem stderr"})`);
  // Plugin copiado para fora do repo, sem `hooks/` em lugar nenhum: o resolvedor é o de `<plugin>/lib`.
  const copia = join(tmp, "plugin-gm");
  cpSync(join(raiz, "plugins", "gm"), copia, { recursive: true });
  const p2 = rodar(join(copia, "skills", "_esteira", "lib", "sensivel.mjs"), ["--categorias", "--spec", spec], env);
  afirmar(p2.status === 0, `plugin copiado (só plugin/lib): código 0 (${p2.stderr.trim() || "sem stderr"})`);
  rmSync(join(copia, "lib", "config-efetiva.cjs"));
  const p3 = rodar(join(copia, "skills", "_esteira", "lib", "sensivel.mjs"), ["--categorias", "--spec", spec], env);
  afirmar(p3.status === 2 && p3.stderr.includes("não consegui carregar o resolvedor"), "plugin sem lib/config-efetiva.cjs: sai com código 2");
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

// #177, critério 1: os pedaços puros da dispensa (a fonte do `Segundo humano`, o diff que mexe nela e o corpo da spec).
console.log("segundo-humano.mjs: a linha vem só do CLAUDE.md do repo em origin/<base>");
{
  const { mexeNaLinha, rodadaDaSpec, segundoHumano, semPareceres, sha256Corpo } = await import(pathToFileURL(doPlugin("segundo-humano.mjs")).href);
  const dir = mkdtempSync(join(tmpdir(), "segundo-humano-"));
  try {
    const amb = { PATH: process.env.PATH, HOME: dir, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t", GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" };
    const origem = join(dir, "origem.git");
    const repo = join(dir, "repo");
    const g = (cwd, ...args) => spawnSync("git", args, { cwd, encoding: "utf8", env: amb });
    const git = (args) => g(repo, ...args);
    const commitar = (texto) => {
      writeFileSync(join(repo, "CLAUDE.md"), texto);
      g(repo, "add", "-A");
      g(repo, "commit", "-q", "-m", "c");
      return g(repo, "rev-parse", "HEAD").stdout.trim();
    };
    const md = (linha) => `# r\n\n## Convenções da esteira\n\n${linha}\n- **Ambiente**: nada.\n`;
    g(dir, "init", "-q", "--bare", "-b", "dev", origem);
    g(dir, "clone", "-q", origem, repo);
    g(repo, "checkout", "-q", "-b", "dev");
    commitar(md("- **Segundo humano**: não (ver `## Revisão`)."));
    g(repo, "push", "-q", "origin", "dev");
    for (const [linha, esperado] of [["- **Segundo humano**: Não.", "nao"], ["- **Segundo humano**: nao", "nao"], ["- **Segundo humano**: sim", "sim"], ["- **Segundo humano**: talvez", "sim"]]) {
      g(repo, "checkout", "-q", "-B", "b", "dev");
      commitar(md(linha));
      g(repo, "push", "-q", "-f", "origin", "b");
      afirmar(segundoHumano({ base: "b", git }).valor === esperado, `"${linha}" → ${esperado}`);
    }
    g(repo, "checkout", "-q", "-B", "b", "dev");
    commitar("# r\n\nsem a linha\n");
    g(repo, "push", "-q", "-f", "origin", "b");
    const sem = segundoHumano({ base: "b", git });
    afirmar(sem.valor === "sim" && sem.fonte === null, "CLAUDE.md sem a linha → sim, sem fonte");
    afirmar(segundoHumano({ base: "nao-existe", git }).valor === "sim", "base que não existe → sim (fail-closed)");
    afirmar(segundoHumano({ base: "dev", git: () => { throw new Error("x"); } }).valor === "sim", "git que lança → sim");
    // A árvore da PR (o checkout, com a linha mudada e nem commitada) não conta: só origin/<base>.
    g(repo, "checkout", "-q", "-B", "feat/1-x", "dev");
    writeFileSync(join(repo, "CLAUDE.md"), md("- **Segundo humano**: sim"));
    const doRepo = segundoHumano({ base: "dev", git });
    afirmar(doRepo.valor === "nao" && doRepo.fonte === "repo", "a árvore de trabalho é ignorada: vale origin/dev");
    g(repo, "checkout", "-q", "--", "CLAUDE.md");

    // mexeNaLinha: o diff origin/<base>...<head> em qualquer CLAUDE.md.
    writeFileSync(join(repo, "outro.txt"), "x\n");
    g(repo, "add", "-A");
    g(repo, "commit", "-q", "-m", "outro");
    let head = g(repo, "rev-parse", "HEAD").stdout.trim();
    afirmar(mexeNaLinha({ base: "dev", head, git }) === false, "PR que não toca a linha → false");
    head = commitar(md("- **Segundo humano**: não (ver `## Revisão`).").replace("nada.", "outra coisa."));
    afirmar(mexeNaLinha({ base: "dev", head, git }) === false, "PR que muda outra linha do CLAUDE.md → false");
    head = commitar(md("- **Segundo humano**: sim"));
    afirmar(mexeNaLinha({ base: "dev", head, git }) === true, "PR que muda a linha do CLAUDE.md da raiz → true");
    g(repo, "checkout", "-q", "-B", "feat/2-y", "dev");
    mkdirSync(join(repo, "sub"), { recursive: true });
    writeFileSync(join(repo, "sub", "CLAUDE.md"), "- **Segundo humano**: não\n");
    g(repo, "add", "-A");
    g(repo, "commit", "-q", "-m", "sub");
    head = g(repo, "rev-parse", "HEAD").stdout.trim();
    afirmar(mexeNaLinha({ base: "dev", head, git }) === true, "PR que acrescenta a linha num CLAUDE.md de subpasta → true");
    afirmar(mexeNaLinha({ base: "dev", head: "0".repeat(40), git }) === true, "head que não existe → true (fail-closed)");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }

  console.log("segundo-humano.mjs: sha256Corpo e rodadaDaSpec");
  const sha = (t) => createHash("sha256").update(t).digest("hex");
  afirmar(sha256Corpo("# a\n") === sha("# a\n") && sha256Corpo(Buffer.from("# a\n")) === sha("# a\n"), "sem a seção, sha256Corpo é o sha256 (texto ou Buffer)");
  afirmar(semPareceres("# a\n\n## Pareceres do painel\nx\n## B\ny\n") === "# a\n\n## B\ny\n" && semPareceres("# a\n## Pareceres do painel\nx\n") === "# a\n", "a seção sai do heading até o próximo `## ` ou o fim");
  afirmar(semPareceres("# a\n### Pareceres do painel\nx\n") === "# a\n### Pareceres do painel\nx\n", "só o heading de nível 2 conta");
  const pa = (rodada, papel, extra = {}) => ({ rodada, papel, etapa: "spec-feature", card: "o/r#5", estado: "ok", achados: [], artefato: { sha256_corpo: "c" }, ...extra });
  const R1 = "spec-feature-x-20261204T100000";
  const R2 = "spec-correcao-x-20261204T110000";
  let r = rodadaDaSpec({ pareceres: [pa(R1, "seguranca"), pa(R2, "seguranca", { etapa: "spec-correcao" })], card: 5, repo: "o/r", shaCorpo: "c" });
  afirmar(r.ok && r.rodada === R2, "duas rodadas da versão: a mais recente pelo instante, spec-correcao inclusive");
  r = rodadaDaSpec({ pareceres: [pa(R1, "seguranca", { card: "r#5" })], card: 5, repo: "o/r", shaCorpo: "c" });
  afirmar(r.ok, "card sem dono casa pelo repo e número");
  for (const [rotulo, p, card] of [["outro card", pa(R1, "seguranca"), 6], ["outro dono", pa(R1, "seguranca", { card: "x/r#5" }), 5], ["outra versão", pa(R1, "seguranca", { artefato: { sha256_corpo: "d" } }), 5], ["etapa de código", pa(R1, "seguranca", { etapa: "codigo" }), 5], ["card da PR desconhecido", pa(R1, "seguranca"), null]]) {
    afirmar(rodadaDaSpec({ pareceres: [p], card, repo: "o/r", shaCorpo: "c" }).ok === false, `${rotulo} → sem rodada`);
  }
  r = rodadaDaSpec({ pareceres: [pa(R1, "seguranca", { achados: [{ id: `${R1}/seguranca-1`, severidade: "alta" }] })], card: 5, repo: "o/r", shaCorpo: "c" });
  afirmar(!r.ok && r.motivo === `alta do seguranca na spec (${R1}/seguranca-1)`, "alta do seguranca → recusa, com o id");
  r = rodadaDaSpec({ pareceres: [pa(R1, "produto")], card: 5, repo: "o/r", shaCorpo: "c" });
  afirmar(!r.ok, "rodada sem o seguranca → recusa");
  r = rodadaDaSpec({ pareceres: [pa(R1, "seguranca"), pa(R1, "produto", { achados: [{ id: "p", severidade: "alta" }] })], card: 5, repo: "o/r", shaCorpo: "c" });
  afirmar(r.ok, "alta de outro papel não decide a dispensa (o tratamento da spec é do passo especificar)");
}

console.log(falhas === 0 ? "\ntudo certo" : `\n${falhas} falha(s)`);
process.exit(falhas === 0 ? 0 : 1);
