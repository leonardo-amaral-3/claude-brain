#!/usr/bin/env node
// Testa hooks/portao-pr.js e skills/_esteira/lib/proibidos.mjs (F2 do #113) sem rede e sem framework.
// O portão é um `portao-pr.mjs` FALSO, apontado por BRAIN_PORTAO_PR, que grava os argumentos recebidos e
// sai com o código de FALSO_CODIGO. Repositório git temporário só para o hook achar o `origin`.
// Uso: node scripts/portao-hook-teste.mjs
// Sai 0 se todos os cenários passam, 1 se algum falha.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const aqui = dirname(fileURLToPath(import.meta.url));
const hook = join(aqui, "..", "plugins", "gm", "hooks", "portao-pr.js");
const { PROIBIDOS, comoDisallowedTools } = await import(join(aqui, "..", "plugins", "gm", "skills", "_esteira", "lib", "proibidos.mjs"));

let falhas = 0;
function afirmar(ok, msg) {
  console.log(`  ${ok ? "ok  " : "FALHA"} ${msg}`);
  if (!ok) falhas++;
}

const FALSO = `const fs = require("node:fs");
fs.appendFileSync(process.env.FALSO_LOG, JSON.stringify(process.argv.slice(2)) + "\\n");
if (process.env.FALSO_CODIGO === "quebra") { process.stderr.write("explodiu"); process.exit(70); }
if (process.env.FALSO_CODIGO === "lixo") { process.stdout.write("não é json"); process.exit(1); }
process.stdout.write(JSON.stringify({ ok: process.env.FALSO_CODIGO === "0", falhas: ["achado X sem tratamento", "qa: pulo sem fala"] }) + "\\n");
process.exit(Number(process.env.FALSO_CODIGO ?? 0));
`;

const raiz = mkdtempSync(join(tmpdir(), "portao-hook-"));
try {
  const repo = join(raiz, "repo");
  mkdirSync(repo);
  const git = (...a) => { const r = spawnSync("git", a, { cwd: repo, encoding: "utf8", env: { PATH: process.env.PATH, HOME: raiz, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" } }); if (r.status !== 0) throw new Error(r.stderr); return r.stdout.trim(); };
  git("init", "-q", "-b", "feat/117-x");
  git("remote", "add", "origin", "https://github.com/o/r.git");
  const falso = join(raiz, "portao-falso.js");
  writeFileSync(falso, FALSO);
  const log = join(raiz, "chamadas.log");
  const chamadas = () => (existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
  const limpar = () => rmSync(log, { force: true });

  const dispara = (comando, { codigo = "0", cwd = repo, ferramenta = "Bash" } = {}) => {
    limpar();
    const r = spawnSync(process.execPath, [hook], {
      input: JSON.stringify({ tool_name: ferramenta, tool_input: { command: comando }, cwd }), encoding: "utf8",
      env: { PATH: process.env.PATH, HOME: raiz, BRAIN_PORTAO_PR: falso, FALSO_LOG: log, FALSO_CODIGO: codigo },
    });
    let saida = null;
    try { saida = JSON.parse(r.stdout); } catch { /* sem decisão */ }
    return { r, saida, chamadas: chamadas() };
  };
  const nega = (comando, opcoes) => { const x = dispara(comando, { codigo: "1", ...opcoes }); return x.saida?.hookSpecificOutput?.permissionDecision === "deny" ? x : null; };

  console.log("comandos que chegam ao portão");
  for (const [rotulo, comando, modo] of [
    ["gh pr create simples", "gh pr create --base dev --title x", "--local"],
    ["gh pr merge simples", "gh pr merge 12 --merge", "--so-comentarios"],
    ["composto com cd", "cd ../repo && gh pr create --fill", "--local"],
    ["composto com ponto e vírgula", "git status; gh pr merge 3", "--so-comentarios"],
    ["em pipe", "echo ok | gh pr create --fill", "--local"],
    ["em subshell", "(gh pr create --fill)", "--local"],
    ["em $()", "x=$(gh pr merge 9)", "--so-comentarios"],
    ["com quebra de linha", "git push\ngh pr create --fill", "--local"],
    ["com aspas no argumento", `gh pr create --title "a && b" --body 'c; d'`, "--local"],
    ["com bash -c", `bash -c "gh pr create --fill"`, "--local"],
    ["com flag global do gh", "gh -R o/r pr merge 5", "--so-comentarios"],
    ["com caminho absoluto e sudo", "sudo /usr/bin/gh pr create", "--local"],
    ["com variável de ambiente antes", "GH_TOKEN=x gh pr create", "--local"],
    ["depois de then", "if true; then gh pr merge 3; fi", "--so-comentarios"],
    ["depois de do", "for i in 1; do gh pr create --fill; done", "--local"],
    ["depois de !", "! gh pr create --fill", "--local"],
    ["sudo com flag de valor", "sudo -u alguem gh pr merge 3", "--so-comentarios"],
    ["env com -i", "env -i PATH=/usr/bin gh pr create", "--local"],
    ["-R entre pr e a ação", "gh pr -R o/r merge 3", "--so-comentarios"],
    ["sudo -E (flag sem valor)", "sudo -E gh pr create --fill", "--local"],
    ["sudo -n (flag sem valor no sudo)", "sudo -n gh pr merge 3", "--so-comentarios"],
    ["time -p (flag sem valor)", "time -p gh pr merge 3", "--so-comentarios"],
    ["nice -n (flag com valor)", "nice -n 5 gh pr merge 3", "--so-comentarios"],
    ["exec -a (flag com valor)", "exec -a nome gh pr merge 3", "--so-comentarios"],
    ["time -o (flag com valor)", "time -o arq gh pr merge 3", "--so-comentarios"],
    ["timeout com duração", "timeout 60 gh pr create --fill", "--local"],
    ["stdbuf -o", "stdbuf -o L gh pr merge 3", "--so-comentarios"],
  ]) {
    const x = dispara(comando);
    afirmar(x.chamadas.length === 1 && x.chamadas[0][0] === modo, `${rotulo} → portão ${modo}`);
  }

  console.log("argumentos repassados");
  {
    let x = dispara("gh pr create --base dev");
    afirmar(JSON.stringify(x.chamadas[0]) === JSON.stringify(["--local", "--repo", "o/r", "--base", "dev"]), "create: --local com o repo do origin e a base");
    const cardDe = (y) => { const k = y.chamadas[0]?.indexOf("--card") ?? -1; return k === -1 ? null : y.chamadas[0][k + 1]; };
    const valorDe = (y, flag) => { const k = y.chamadas[0]?.indexOf(flag) ?? -1; return k === -1 ? null : y.chamadas[0][k + 1]; };
    // #162: o tratamento e os critérios vêm de <git-common-dir>/esteira/card/<n>/, nunca de <git-common-dir>/esteira/.
    const esteira = join(realpathSync(repo), ".git", "esteira");
    mkdirSync(esteira, { recursive: true });
    writeFileSync(join(esteira, "tratamento.md"), "compartilhado");
    writeFileSync(join(esteira, "criterios.json"), "{}");
    // O repo ainda não tem commit (HEAD sem nascer): a branch do card vai no --head.
    x = dispara("gh pr create --head feat/117-x --base feat/70-outro");
    afirmar(cardDe(x) === "117" && !x.chamadas[0].includes("--tratamento") && !x.chamadas[0].includes("--criterios") && x.chamadas[0].includes("feat/70-outro"), "create: com card 117 e sem a pasta dele, o tratamento.md e o criterios.json compartilhados do git-common-dir não são repassados; a base do comando é");
    const pasta117 = join(esteira, "card", "117");
    mkdirSync(pasta117, { recursive: true });
    x = dispara("gh pr create --head feat/117-x --fill");
    afirmar(cardDe(x) === "117" && !x.chamadas[0].includes("--tratamento") && !x.chamadas[0].includes("--criterios"), "create: pasta do card vazia (frente nova) com o compartilhado presente → sem --tratamento nem --criterios");
    writeFileSync(join(pasta117, "tratamento.md"), "do 117");
    writeFileSync(join(pasta117, "criterios.json"), "{}");
    x = dispara("gh pr create --head feat/117-x --fill");
    afirmar(valorDe(x, "--tratamento") === join(pasta117, "tratamento.md") && valorDe(x, "--criterios") === join(pasta117, "criterios.json"), "create: repassa --tratamento e --criterios da pasta do card (esteira/card/117/)");
    x = dispara("gh pr create --head topico --fill");
    afirmar(cardDe(x) === null && !x.chamadas[0].includes("--tratamento") && !x.chamadas[0].includes("--criterios"), "create: sem card reconhecível, não repassa nenhum dos dois (mesmo com a pasta do 117 presente)");
    mkdirSync(join(esteira, "card", "42"), { recursive: true });
    writeFileSync(join(esteira, "card", "42", "tratamento.md"), "do 42");
    x = dispara(`gh pr create --head feat/117-x --body "Card: #42"`);
    afirmar(cardDe(x) === "42" && valorDe(x, "--tratamento") === join(esteira, "card", "42", "tratamento.md") && !x.chamadas[0].includes("--criterios"), "create: o card do corpo vale sobre a branch → repassa o tratamento.md do 42, não o do 117");
    rmSync(esteira, { recursive: true, force: true });
    afirmar(cardDe(dispara(`gh pr create --body "**Card:** #42\n\nresto"`)) === "42", "create: --card vem da linha Card: #n do --body");
    writeFileSync(join(raiz, "corpo.md"), "Card: #43\n\nx\n");
    afirmar(cardDe(dispara(`gh pr create --body-file ${join(raiz, "corpo.md")}`)) === "43", "create: --card vem do --body-file");
    afirmar(cardDe(dispara("gh pr create --head feat/9-outra --fill")) === "9", "create: sem Card no corpo, --card vem da branch feat/<n>-");
    afirmar(cardDe(dispara("gh pr create --head topico --fill")) === null, "create: sem card reconhecível, não inventa --card");
    afirmar(cardDe(dispara(`gh pr create --body "Card: #0"`)) === null, "create: Card: #0 não vira --card (o portão sairia 2, que não bloqueia)");
    x = dispara("gh pr merge 12");
    afirmar(JSON.stringify(x.chamadas[0]) === JSON.stringify(["--so-comentarios", "--autores-da-config", "--repo", "o/r", "--base", "dev", "--pr", "12"]), "merge: --so-comentarios com o número da PR e os autores da config da máquina");
    x = dispara("gh -R outro/repo pr merge 4");
    afirmar(x.chamadas[0].includes("outro/repo"), "o --repo do comando vale sobre o origin");
  }

  console.log("comandos que passam sem custo");
  for (const comando of ["gh pr view 3", "gh pr list", "gh pr checks 3", `echo "gh pr create"`, `echo 'gh pr merge 3'`, "git commit -m 'gh pr create'", "gh issue create --title x", "ls", "gh pr comment 3 --body-file x"]) {
    const x = dispara(comando);
    afirmar(x.chamadas.length === 0 && x.r.stdout === "", `não chama o portão: ${comando.replace(/\n/g, "\\n")}`);
  }
  afirmar(dispara("gh pr create", { ferramenta: "Edit" }).chamadas.length === 0, "outra ferramenta que não Bash passa");

  console.log("decisão");
  {
    const x = nega("gh pr create --fill");
    afirmar(!!x && /antes da PR/.test(x.saida.hookSpecificOutput.permissionDecisionReason) && /achado X sem tratamento/.test(x.saida.hookSpecificOutput.permissionDecisionReason), "recusa do portão vira permissionDecision deny, com o motivo");
    afirmar(x.saida.hookSpecificOutput.hookEventName === "PreToolUse" && x.r.status === 0, "no formato do PreToolUse, e o hook sai 0");
    afirmar(!!nega("cd . && gh pr merge 3"), "recusa também em comando composto");
    const verde = dispara("gh pr create", { codigo: "0" });
    afirmar(verde.r.stdout === "" && verde.r.status === 0, "portão verde → sem decisão (passa)");
    for (const quebra of ["quebra"]) {
      const y = dispara("gh pr create", { codigo: quebra });
      if (quebra === "quebra") afirmar(y.r.status === 0 && y.r.stdout === "", "erro do portão (código 70) não bloqueia");
    }
    const lixo = dispara("gh pr create", { codigo: "lixo" });
    afirmar(lixo.saida?.hookSpecificOutput?.permissionDecision === "deny" && /recusou/.test(lixo.saida.hookSpecificOutput.permissionDecisionReason), "recusa (código 1) com saída ilegível ainda nega, com motivo genérico");
    const dois = dispara("gh pr create; echo oi", { codigo: "2" });
    afirmar(dois.r.status === 0 && dois.r.stdout === "", "código 2 (uso) do portão não bloqueia");
    const semRepo = dispara("gh pr create", { cwd: raiz });
    afirmar(semRepo.chamadas.length === 0 && semRepo.r.stdout === "", "fora de um repo com origin do GitHub, não há o que avaliar: não bloqueia");
    for (const lixoDeEntrada of ["", "{quebrado", "[]", JSON.stringify({ tool_name: "Bash" })]) {
      const r = spawnSync(process.execPath, [hook], { input: lixoDeEntrada, encoding: "utf8", env: { PATH: process.env.PATH, BRAIN_PORTAO_PR: falso, FALSO_LOG: log } });
      afirmar(r.status === 0 && r.stdout === "", `entrada inválida do hook (${JSON.stringify(lixoDeEntrada).slice(0, 18)}) sai 0 em silêncio`);
    }
  }

  console.log("com o portão de verdade: validação local só com card e sinal de esteira (#154)");
  {
    const real = join(aqui, "..", "plugins", "gm", "skills", "_esteira", "portao-pr.mjs");
    const r2 = join(raiz, "repo2");
    mkdirSync(r2);
    const amb = { PATH: process.env.PATH, HOME: raiz, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null", GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" };
    const g2 = (...a) => { const r = spawnSync("git", a, { cwd: r2, encoding: "utf8", env: amb }); if (r.status !== 0) throw new Error(r.stderr); return r.stdout.trim(); };
    g2("init", "-q", "-b", "feat/154-x");
    g2("remote", "add", "origin", "https://github.com/o/r.git");
    writeFileSync(join(r2, "a.txt"), "a\n");
    g2("add", "-A");
    g2("commit", "-q", "-m", "a");
    // HOME e CLAUDE_CONFIG_DIR temporários: o portão lê as falas de lá. Nenhum `gh` é chamado sem pareceres.
    const viaReal = (comando) => {
      const r = spawnSync(process.execPath, [hook], {
        input: JSON.stringify({ tool_name: "Bash", tool_input: { command: comando }, cwd: r2 }), encoding: "utf8",
        env: { ...amb, CLAUDE_CONFIG_DIR: join(raiz, "claude-home"), BRAIN_PORTAO_PR: real },
      });
      let saida = null;
      try { saida = JSON.parse(r.stdout); } catch { /* sem decisão */ }
      return { r, negou: saida?.hookSpecificOutput?.permissionDecision === "deny", motivo: saida?.hookSpecificOutput?.permissionDecisionReason ?? "" };
    };
    const semCard = viaReal("gh pr create --head topico --fill");
    afirmar(semCard.r.status === 0 && !semCard.negou, "create sem card (branch sem número, corpo sem Card:) → não nega");
    const primeira = viaReal("gh pr create --fill");
    afirmar(!primeira.negou, "create numa branch feat/<n>- de repo sem esteira → não nega");
    afirmar(existsSync(join(r2, ".git", "esteira", "vereditos")) && !viaReal("gh pr create --fill").negou, "duas execuções seguidas do portão num repo sem esteira (a pasta vereditos/ é dele) → não nega");
    for (const pasta of ["pareceres", "qa"]) {
      mkdirSync(join(r2, ".git", "esteira", pasta), { recursive: true });
      const x = viaReal("gh pr create --fill");
      afirmar(x.negou && /qa: nenhuma validação local registrada/.test(x.motivo), `create numa branch feat/<n>- de repo com <git-common-dir>/esteira/${pasta}/ e sem registro → nega, com o motivo qa:`);
      afirmar(!viaReal("gh pr create --head topico --fill").negou, `no mesmo repo (${pasta}/), create sem card → não nega`);
      rmSync(join(r2, ".git", "esteira", pasta), { recursive: true, force: true });
    }
    // #162 (P6): a pasta card/ não liga o sinal de esteira do portão.
    mkdirSync(join(r2, ".git", "esteira", "card", "154"), { recursive: true });
    writeFileSync(join(r2, ".git", "esteira", "card", "154", "tratamento.md"), "x\n");
    afirmar(!viaReal("gh pr create --fill").negou, "create com só <git-common-dir>/esteira/card/<n>/tratamento.md (sem pareceres/ nem qa/) → não nega: card/ não liga o sinal de esteira");
    rmSync(join(r2, ".git", "esteira", "card"), { recursive: true, force: true });
  }

  console.log("duas frentes do mesmo repo (#162)");
  {
    git("-c", "user.email=t@t", "-c", "user.name=t", "commit", "-q", "--allow-empty", "-m", "base");
    const frentes = [["70", "feat/70-a"], ["71", "feat/71-b"]];
    const comum = join(realpathSync(repo), ".git");
    for (const [n, branch] of frentes) {
      git("worktree", "add", "-q", "-b", branch, join(raiz, `wt-${n}`));
      mkdirSync(join(comum, "esteira", "card", n), { recursive: true });
      writeFileSync(join(comum, "esteira", "card", n, "tratamento.md"), `tratamento da frente ${n}\n`);
    }
    for (const [n, branch] of frentes) {
      const x = dispara("gh pr create --fill", { cwd: join(raiz, `wt-${n}`) });
      const a = x.chamadas[0] ?? [];
      const k = a.indexOf("--card");
      const t = a.indexOf("--tratamento");
      const arquivo = t === -1 ? null : a[t + 1];
      afirmar(k !== -1 && a[k + 1] === n, `worktree ${branch} → --card ${n}`);
      afirmar(arquivo === join(comum, "esteira", "card", n, "tratamento.md") && readFileSync(arquivo, "utf8") === `tratamento da frente ${n}\n`, `worktree ${branch} → --tratamento da própria pasta (card/${n}/), com o conteúdo da sua frente`);
    }
  }

  console.log("lista de proibidos dos despachos");
  {
    afirmar(PROIBIDOS.length === 7, "são as sete entradas da spec");
    for (const p of ["git push * dev", "git push --force*", "git branch -D*", "gh api -X DELETE*", "gh repo *", "gh release *", "gh api */merge*"]) afirmar(PROIBIDOS.includes(p), `inclui «${p}»`);
    afirmar(comoDisallowedTools().every((t) => /^Bash\(.+\)$/.test(t)) && comoDisallowedTools().length === 7, "no formato do --disallowedTools: Bash(<padrão>)");
    afirmar(Object.isFrozen(PROIBIDOS), "a lista é congelada (quem importa não a altera)");
  }
} finally {
  rmSync(raiz, { recursive: true, force: true });
}

console.log(falhas === 0 ? "\ntudo certo" : `\n${falhas} falha(s)`);
process.exit(falhas === 0 ? 0 : 1);
