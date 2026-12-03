#!/usr/bin/env node
// Testa o manifesto.json, o install.sh e o sync.sh (F4c do #113, task 4), num CLAUDE_CONFIG_DIR e num HOME
// temporários, com uma instalação antiga falsa. Sem rede, sem `claude`, `gh` nem `npm` de verdade:
//   - o repo é COPIADO para uma pasta temporária (o sync e o install derivam a raiz do próprio caminho, e a pasta
//     acima do repo real se chama `pessoal`, o que ligaria a montagem do CLAUDE.md do workspace);
//   - o `claude` do PATH é um falso que só registra os argumentos; o install roda com --skip-build;
//   - o `~/.claude` de verdade é só lido: a listagem dele (nomes e horários) antes e depois tem de ser igual.
// Os .ps1 não rodam aqui (sem `pwsh`): pulam com aviso, e uma conferência de texto garante que acompanham os .sh.
// Uso: node scripts/sync-teste.mjs    Sai 0 se tudo passa, 1 se algum caso falha.
import { spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const aqui = dirname(fileURLToPath(import.meta.url));
const raiz = join(aqui, "..");
const tmp = mkdtempSync(join(tmpdir(), "sync-teste-"));
process.on("exit", () => rmSync(tmp, { recursive: true, force: true }));

let falhas = 0;
function afirmar(ok, msg) {
  console.log(`  ${ok ? "ok  " : "FALHA"} ${msg}`);
  if (!ok) falhas++;
}
const lerJson = (p) => JSON.parse(readFileSync(p, "utf8"));
const lista = (d) => (existsSync(d) ? readdirSync(d).sort() : []);

// ── o que o teste NÃO pode tocar: a instalação de verdade
const realHome = process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude");
const retrato = () => {
  const r = spawnSync("find", [join(realHome, "skills"), join(realHome, "hooks"), join(realHome, "settings.json"), "-maxdepth", "2", "-printf", "%p %T@ %s\n"], { encoding: "utf8" });
  return r.stdout;
};
const retratoAntes = retrato();

// ── o mundo: <tmp>/ws-teste/repo (cópia), <tmp>/home, <tmp>/cfg, <tmp>/bin (claude falso)
const ws = join(tmp, "ws-teste");
const repo = join(ws, "repo");
const home = join(tmp, "home");
const cfg = join(tmp, "cfg");
const bin = join(tmp, "bin");
for (const d of [repo, home, cfg, bin, join(repo, "packages", "brain-mcp")]) mkdirSync(d, { recursive: true });
for (const f of ["manifesto.json", "sync.sh", "install.sh"]) cpSync(join(raiz, f), join(repo, f));
for (const d of ["plugins", "templates"]) cpSync(join(raiz, d), join(repo, d), { recursive: true });
for (const f of ["brain.config.example.json", "package.json"]) cpSync(join(raiz, "packages", "brain-mcp", f), join(repo, "packages", "brain-mcp", f));
const logClaude = join(tmp, "claude-falso.log");
writeFileSync(join(bin, "claude"), `#!/bin/sh\necho "$@" >> "${logClaude}"\nexit 0\n`);
chmodSync(join(bin, "claude"), 0o755);

const manifesto = lerJson(join(repo, "manifesto.json"));
const env = { PATH: `${bin}:${process.env.PATH}`, HOME: home, CLAUDE_CONFIG_DIR: cfg, BRAIN_DIR: join(repo, "packages", "brain-mcp"), LC_ALL: "C" };
const rodar = (script, args) => {
  const r = spawnSync("bash", [join(repo, script), ...args], { cwd: repo, encoding: "utf8", env, input: "", timeout: 120000 });
  return { status: r.status, saida: r.stdout + r.stderr, stdout: r.stdout };
};

console.log("manifesto.json");
{
  // Skills e hooks saem de plugins/<plugin>/...; `origens` do manifesto faz o de-para com o nome instalado.
  const pastasDeSkills = lista(join(raiz, "plugins")).flatMap((p) => existsSync(join(raiz, "plugins", p, "skills")) ? lista(join(raiz, "plugins", p, "skills")).map((n) => `plugins/${p}/skills/${n}`) : []).filter((rel) => readdirSync(join(raiz, rel)).length > 0);
  const origensSkills = Object.values(manifesto.origens.skills);
  afirmar(pastasDeSkills.every((rel) => origensSkills.includes(rel)), `toda pasta de skills de plugin está em origens.skills (${pastasDeSkills.length})`);
  afirmar(manifesto.skills.every((n) => typeof manifesto.origens.skills[n] === "string" && existsSync(join(raiz, manifesto.origens.skills[n]))), "toda skill do manifesto tem origem que existe no repo");
  afirmar(JSON.stringify(Object.keys(manifesto.origens.skills).sort()) === JSON.stringify([...manifesto.skills].sort()), "origens.skills e skills têm os mesmos nomes");
  afirmar(["esteira", "gm-triage", "gm-card", "gm-release"].every((n) => manifesto.skills.includes(n)), "a instalação legada segue com os nomes esteira, gm-triage, gm-card e gm-release");
  const antigasSkills = manifesto.antigas.skills;
  afirmar(antigasSkills.every((n) => !manifesto.skills.includes(n)), "nenhuma skill de `antigas` está também em `skills`");
  afirmar(["gm-frente", "gm-hotfix", "gm-spec", "gm-implement", "gm-ship"].every((n) => antigasSkills.includes(n)), "`antigas` traz o gm-frente, o gm-hotfix e as skills que a F4b removeu");
  afirmar(manifesto.hooks.every((h) => existsSync(join(raiz, manifesto.origens.hooks[h], h))), "todo hook do manifesto existe na pasta de origens.hooks");
  const hooksDosPlugins = lista(join(raiz, "plugins")).flatMap((p) => existsSync(join(raiz, "plugins", p, "hooks")) ? lista(join(raiz, "plugins", p, "hooks")).filter((h) => /\.(js|cjs)$/.test(h)) : []);
  afirmar(hooksDosPlugins.every((h) => manifesto.hooks.includes(h)), "todo hook de plugins/*/hooks está no manifesto (a lista fixa do sync)");
  afirmar(["falas.js", "portao-pr.js"].every((h) => manifesto.hooks.includes(h) && manifesto.origens.hooks[h] === "plugins/gm/hooks"), "falas.js e portao-pr.js entram na lista de hooks versionados, saindo de plugins/gm/hooks");
  afirmar(manifesto.registro.every((r) => manifesto.hooks.includes(r.arquivo)), "todo hook do `registro` está em `hooks`: o install nunca liga no settings.json um arquivo que não copia");
  // templates/settings.hooks.json diz o mesmo que o `registro` do manifesto.
  const tpl = lerJson(join(raiz, "templates", "settings.hooks.json")).hooks;
  const doTemplate = [];
  for (const [evento, grupos] of Object.entries(tpl)) for (const g of grupos) for (const h of g.hooks) doTemplate.push([evento, g.matcher ?? "", /hooks\/(\S+)$/.exec(h.command)[1], h.if ?? "", h.timeout].join("|"));
  const doManifesto = manifesto.registro.map((r) => [r.evento, r.matcher ?? "", r.arquivo, r.if ?? "", r.timeout].join("|"));
  afirmar(JSON.stringify([...doTemplate].sort()) === JSON.stringify([...doManifesto].sort()), "templates/settings.hooks.json e o `registro` do manifesto ligam os mesmos hooks");
  afirmar(manifesto.registro.some((r) => r.arquivo === "falas.js" && r.evento === "UserPromptSubmit") && manifesto.registro.filter((r) => r.arquivo === "portao-pr.js" && r.evento === "PreToolUse" && r.matcher === "Bash").length === 2, "falas.js em UserPromptSubmit e portao-pr.js em PreToolUse (Bash), com as duas entradas");
}

// ── a instalação antiga falsa
const antigas = manifesto.antigas.skills;
for (const n of antigas) {
  mkdirSync(join(cfg, "skills", n), { recursive: true });
  writeFileSync(join(cfg, "skills", n, "SKILL.md"), `# ${n} (velha)\n`);
}
mkdirSync(join(cfg, "skills", "skill-de-terceiro"), { recursive: true });
writeFileSync(join(cfg, "skills", "skill-de-terceiro", "SKILL.md"), "# de terceiro\n");
mkdirSync(join(cfg, "hooks"), { recursive: true });
writeFileSync(join(cfg, "hooks", "brain-contexto.js"), "// versao velha\n");
writeFileSync(join(cfg, "hooks", "brain-contexto.js.bak"), "// copia de seguranca\n");
writeFileSync(join(cfg, "hooks", "hook-de-terceiro.js"), "// de terceiro\n");
const settingsInicial = {
  model: "x",
  hooks: {
    UserPromptSubmit: [
      { hooks: [{ type: "command", command: "node /outra/maquina/hooks/brain-contexto.js", timeout: 10 }] },
      { hooks: [{ type: "command", command: "node /terceiro/ola.js", timeout: 3 }] },
    ],
    PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: "node /terceiro/bash.js", timeout: 3 }] }],
  },
};
writeFileSync(join(cfg, "settings.json"), JSON.stringify(settingsInicial, null, 2));

console.log("sync status: lista o que saiu do manifesto e continua instalado");
{
  const r = rodar("sync.sh", ["status"]);
  afirmar(r.status === 0, `sai 0 (${r.status})`);
  afirmar(/Saiu do manifesto e continua instalado \(\d+\)/.test(r.saida), "tem a seção do que saiu do manifesto");
  afirmar(antigas.every((n) => r.saida.includes(join(cfg, "skills", n))), `lista as ${antigas.length} skills de \`antigas\` que estão instaladas`);
  afirmar(/O push so remove isso com --remover-antigas/.test(r.saida), "diz que o push só remove com a flag");
  const secao = /Saiu do manifesto[^\n]*\n((?:  - [^\n]*\n)+)/.exec(r.saida)?.[1] ?? "";
  afirmar(secao.split("\n").filter(Boolean).length === antigas.length, "a seção tem exatamente as antigas, uma por linha");
  afirmar(!secao.includes("skill-de-terceiro") && !secao.includes("hook-de-terceiro"), "a skill e o hook de terceiro não entram nessa lista");
  afirmar(/Skills em ~\/\.claude\/skills fora do repo:\n\s+- skill-de-terceiro/.test(r.saida), "a skill de terceiro aparece, como sempre, na lista de fora do repo");
  afirmar(antigas.every((n) => existsSync(join(cfg, "skills", n))), "o status não remove nada");
  afirmar(rodar("sync.sh", ["status", "--remover-antigas"]).status === 2, "--remover-antigas fora do push → 2");
  afirmar(rodar("sync.sh", ["pull", "--remover-antigas"]).status === 2, "--remover-antigas no pull → 2");
}

console.log("sync push sem a flag: copia, avisa e não remove");
{
  const r = rodar("sync.sh", ["push"]);
  afirmar(r.status === 0, `sai 0 (${r.status})`);
  afirmar(/Saiu do manifesto e continua instalado/.test(r.saida) && /Nada foi removido\. Rode `\.\/sync\.sh push --remover-antigas`/.test(r.saida), "lista as antigas e diz que nada foi removido");
  afirmar(antigas.every((n) => existsSync(join(cfg, "skills", n))), "todas as antigas continuam instaladas");
  afirmar(manifesto.skills.every((n) => existsSync(join(cfg, "skills", n, n === "_comum" || n === "_esteira" || n === "_papeis" ? "" : "SKILL.md"))), "as skills do manifesto foram instaladas");
  afirmar(manifesto.hooks.every((h) => existsSync(join(cfg, "hooks", h))), "os hooks do manifesto foram instalados (inclui falas.js e portao-pr.js)");
  afirmar(readFileSync(join(cfg, "hooks", "brain-contexto.js"), "utf8") === readFileSync(join(raiz, "plugins", "brain", "hooks", "brain-contexto.js"), "utf8"), "o hook velho foi trocado pelo do repo");
  afirmar(existsSync(join(cfg, "skills", "skill-de-terceiro", "SKILL.md")) && existsSync(join(cfg, "hooks", "hook-de-terceiro.js")) && existsSync(join(cfg, "hooks", "brain-contexto.js.bak")), "skill, hook de terceiro e .bak intactos");
  afirmar(!existsSync(join(ws, "CLAUDE.md")), "fora de uma pasta de workspace: o CLAUDE.md do workspace não é montado");
}

console.log("sync push --remover-antigas: remove só o que está em `antigas`");
{
  const r = rodar("sync.sh", ["push", "--remover-antigas"]);
  afirmar(r.status === 0, `sai 0 (${r.status})`);
  afirmar(/Nada a copiar: ja esta tudo igual\./.test(r.saida), "o push já não tinha o que copiar: a remoção vale também nesse caminho");
  afirmar(antigas.every((n) => !existsSync(join(cfg, "skills", n))), "as skills de `antigas` saíram");
  afirmar(antigas.every((n) => r.saida.includes(`removido: ${join(cfg, "skills", n)}`)), "cada remoção foi listada");
  afirmar(existsSync(join(cfg, "skills", "skill-de-terceiro", "SKILL.md")), "a skill de terceiro ficou");
  afirmar(existsSync(join(cfg, "hooks", "hook-de-terceiro.js")) && existsSync(join(cfg, "hooks", "brain-contexto.js.bak")), "o hook de terceiro e o .bak ficaram");
  afirmar(manifesto.skills.every((n) => existsSync(join(cfg, "skills", n))), "as skills do manifesto continuam instaladas");
  const de = rodar("sync.sh", ["push", "--remover-antigas"]);
  afirmar(de.status === 0 && !/removido:/.test(de.saida) && !/Saiu do manifesto/.test(de.saida), "rodar de novo não tem mais o que listar nem remover");
  afirmar(/Tudo igual/.test(rodar("sync.sh", ["status"]).stdout), "depois disso o status diz que está tudo igual");
}

console.log("sync push --remover-antigas junto com uma cópia (o caminho do fim do push)");
{
  mkdirSync(join(cfg, "skills", "gm-ship"), { recursive: true });
  writeFileSync(join(cfg, "skills", "gm-ship", "SKILL.md"), "# velha de novo\n");
  writeFileSync(join(cfg, "hooks", "falas.js"), "// editado a mao\n");
  const r = rodar("sync.sh", ["push", "--remover-antigas"]);
  afirmar(r.status === 0 && /arquivo\(s\) copiados/.test(r.saida) && !existsSync(join(cfg, "skills", "gm-ship")), "copia o que difere e remove a antiga no mesmo push");
  afirmar(readFileSync(join(cfg, "hooks", "falas.js"), "utf8") === readFileSync(join(raiz, "plugins", "gm", "hooks", "falas.js"), "utf8"), "o hook editado a mão foi reposto");
}

console.log("manifesto com nome perigoso em `antigas` nunca vira caminho fora da instalação");
{
  const m = lerJson(join(repo, "manifesto.json"));
  const fora = join(tmp, "nao-apague");
  mkdirSync(fora, { recursive: true });
  writeFileSync(join(fora, "arq.txt"), "x");
  writeFileSync(join(repo, "manifesto.json"), JSON.stringify({ ...m, antigas: { skills: ["../../nao-apague", "..", "a/b"], hooks: [] } }));
  const r = rodar("sync.sh", ["push", "--remover-antigas"]);
  afirmar(r.status === 0 && existsSync(join(fora, "arq.txt")) && existsSync(join(cfg, "skills")), "nada fora de skills/ é removido");
  afirmar((r.saida.match(/nome invalido em antigas\.skills/g) || []).length === 3, "os três nomes inválidos foram recusados com aviso");
  writeFileSync(join(repo, "manifesto.json"), JSON.stringify(m));
  writeFileSync(join(repo, "manifesto.json"), "{ não é json");
  const quebrado = rodar("sync.sh", ["status"]);
  afirmar(quebrado.status === 2, "manifesto ilegível → 2, sem copiar nada");
  writeFileSync(join(repo, "manifesto.json"), JSON.stringify(m));
  // skills e hooks viram caminho de cópia: nome com / ou .. ou espaço recusa a rodada inteira, antes de copiar.
  for (const [lista, nome] of [["skills", "../../nao-apague"], ["hooks", "../fora.js"], ["skills", "com espaco"]]) {
    writeFileSync(join(repo, "manifesto.json"), JSON.stringify({ ...m, [lista]: [...m[lista], nome] }));
    const rs = rodar("sync.sh", ["push"]);
    afirmar(rs.status === 2 && /nome invalido em (skills|hooks) do manifesto\.json/.test(rs.saida), `sync: ${lista} com ${JSON.stringify(nome)} → 2, com a razão`);
    const ri = rodar("install.sh", ["--skip-build"]);
    afirmar(ri.status !== 0 && /nome invalido em (skills|hooks) do manifesto\.json/.test(ri.saida), `install: ${lista} com ${JSON.stringify(nome)} → recusa, com a razão`);
  }
  afirmar(existsSync(join(fora, "arq.txt")) && lista(fora).length === 1, "nada foi copiado para fora da instalação");
  writeFileSync(join(repo, "manifesto.json"), JSON.stringify(m));
}

console.log("install.sh: registra os hooks novos uma vez só, mesmo rodando duas vezes");
{
  const r1 = rodar("install.sh", ["--skip-build"]);
  afirmar(r1.status === 0, `1ª rodada sai 0 (${r1.status}${r1.status ? ": " + r1.saida.slice(-300) : ""})`);
  const s1 = lerJson(join(cfg, "settings.json"));
  const handlers = (evento) => (s1.hooks[evento] || []).flatMap((g) => (g.hooks || []).map((h) => ({ ...h, matcher: g.matcher })));
  const conta = (evento, arq) => handlers(evento).filter((h) => h.command.includes(arq)).length;
  afirmar(conta("UserPromptSubmit", "falas.js") === 1, "falas.js ligado em UserPromptSubmit, uma vez");
  const portao = handlers("PreToolUse").filter((h) => h.command.includes("portao-pr.js"));
  afirmar(portao.length === 2 && portao.map((h) => h.if).sort().join("|") === "Bash(gh pr create *)|Bash(gh pr merge *)" && portao.every((h) => h.matcher === "Bash"), "portao-pr.js em PreToolUse, matcher Bash, com as entradas create e merge");
  afirmar((s1.hooks.PreToolUse || []).filter((g) => g.matcher === "Bash").length === 1, "as entradas dividem o grupo Bash do hook de terceiro que já estava lá");
  afirmar(handlers("PreToolUse").some((h) => h.command === "node /terceiro/bash.js") && handlers("UserPromptSubmit").some((h) => h.command === "node /terceiro/ola.js"), "os hooks de terceiro ficaram");
  afirmar(conta("UserPromptSubmit", "brain-contexto.js") === 1, "o brain-contexto.js que já estava ligado (de outra máquina) não foi duplicado");
  afirmar(conta("SessionStart", "brain-briefing.js") === 1 && conta("SessionEnd", "obsidian-diario.js") === 1, "os hooks de sempre foram ligados");
  afirmar(s1.model === "x", "o resto do settings.json foi preservado");
  afirmar(existsSync(join(cfg, "settings.json.bak")), "houve backup do settings.json");
  const r2 = rodar("install.sh", ["--skip-build"]);
  afirmar(r2.status === 0 && JSON.stringify(lerJson(join(cfg, "settings.json"))) === JSON.stringify(s1), "2ª rodada: settings.json idêntico, nada duplicado");
  afirmar(/falas\.js ja estava ligado/.test(r2.saida) && /portao-pr\.js \[Bash\(gh pr merge \*\)\] ja estava ligado/.test(r2.saida), "a 2ª rodada diz que já estava ligado");
  afirmar(existsSync(join(cfg, "brain-workspaces.json")) && existsSync(join(repo, "packages", "brain-mcp", "brain.config.json")), "criou a configuração pessoal na pasta temporária");
  afirmar(existsSync(logClaude) && /mcp add --scope user brain/.test(readFileSync(logClaude, "utf8")), "o registro do MCP foi no `claude` falso");
  afirmar(manifesto.skills.every((n) => existsSync(join(cfg, "skills", n))) && manifesto.hooks.every((h) => existsSync(join(cfg, "hooks", h))), "instalou só o que o manifesto lista, completo");
  // Uma antiga que voltou: o install avisa, não remove.
  mkdirSync(join(cfg, "skills", "gm-spec"), { recursive: true });
  const r3 = rodar("install.sh", ["--skip-build"]);
  afirmar(/saiu do manifesto e continua em .*skills\/gm-spec/.test(r3.saida) && /sync\.sh push --remover-antigas/.test(r3.saida) && existsSync(join(cfg, "skills", "gm-spec")), "o install avisa da antiga que continua instalada e não a remove");
  const dry = rodar("install.sh", ["--dry-run", "--skip-build"]);
  afirmar(dry.status === 0 && /portao-pr\.js/.test(dry.saida), "--dry-run descreve o registro novo");
}

console.log("sync: os `privados` do manifesto (golden set, casos do smoke) nunca voltam ao repo público");
{
  afirmar(["golden.json", "smoke-casos.json"].every((n) => (manifesto.privados || []).includes(n)), "o manifesto lista golden.json e smoke-casos.json em `privados`");
  const vivo = join(tmp, "brain-vivo");
  mkdirSync(join(vivo, "scripts"), { recursive: true });
  writeFileSync(join(vivo, "scripts", "golden.json"), "[\"dado do consumidor\"]\n");
  writeFileSync(join(vivo, "scripts", "smoke-casos.json"), "{}\n");
  writeFileSync(join(vivo, "scripts", "so-na-maquina.mjs"), "// script novo\n");
  const envVivo = { ...env, BRAIN_DIR: vivo };
  const rodarVivo = (args) => {
    const r = spawnSync("bash", [join(repo, "sync.sh"), ...args], { cwd: repo, encoding: "utf8", env: envVivo, input: "", timeout: 120000 });
    return { status: r.status, saida: r.stdout + r.stderr };
  };
  const st = rodarVivo(["status"]);
  afirmar(st.status === 0 && /so-na-maquina\.mjs/.test(st.saida), "o status ainda vê o script novo da instalação (o par scripts/ funciona)");
  afirmar(!/golden\.json|smoke-casos\.json/.test(st.saida), "o status não lista golden.json nem smoke-casos.json");
  const pl = rodarVivo(["pull"]);
  const scriptsRepo = join(repo, "packages", "brain-mcp", "scripts");
  afirmar(pl.status === 0 && existsSync(join(scriptsRepo, "so-na-maquina.mjs")), `o pull traz o script novo (${pl.status})`);
  afirmar(!existsSync(join(scriptsRepo, "golden.json")) && !existsSync(join(scriptsRepo, "smoke-casos.json")), "o pull NÃO traz golden.json nem smoke-casos.json para o repo");
  const ps = rodarVivo(["push"]);
  afirmar(ps.status === 0 && existsSync(join(vivo, "scripts", "golden.json")), "o push não apaga o golden.json da instalação");
  rmSync(join(scriptsRepo, "so-na-maquina.mjs"), { force: true });
  const gi = readFileSync(join(raiz, ".gitignore"), "utf8");
  afirmar(/packages\/brain-mcp\/scripts\/golden\.json/.test(gi) && /packages\/brain-mcp\/scripts\/smoke-casos\.json/.test(gi), "o .gitignore também barra os dois, como segunda trava");
}

console.log("os .ps1 acompanham os .sh");
{
  const tem = spawnSync("sh", ["-c", "command -v pwsh"], { encoding: "utf8" }).stdout.trim();
  if (!tem) console.log("  aviso: sem `pwsh` nesta máquina: os .ps1 não rodam aqui (Emenda F4c-6); só a conferência de texto abaixo.");
  const sync = readFileSync(join(raiz, "sync.ps1"), "utf8");
  const inst = readFileSync(join(raiz, "install.ps1"), "utf8");
  afirmar(/manifesto\.json/.test(sync) && /\[switch\]\$RemoverAntigas/.test(sync) && /antigas\.skills/.test(sync) && /antigas\.hooks/.test(sync), "sync.ps1 lê o manifesto, tem -RemoverAntigas e as duas listas de antigas");
  afirmar(!/\$hooksVersionados = @\('brain-config/.test(sync), "sync.ps1 não guarda mais a lista fixa de hooks no código");
  afirmar(/Remove-Item -LiteralPath \$a -Recurse -Force/.test(sync) && /NomeSeguro/.test(sync) && /if \(-not \$RemoverAntigas\)/.test(sync), "sync.ps1 só remove com a opção e confere o nome");
  const trata = (/function TrataAntigas \{[\s\S]*?\n\}/.exec(sync) || [""])[0];
  afirmar(/if \(\$DryRun\)[^\n]*return \}/.test(trata) && trata.indexOf("$DryRun") < trata.indexOf("Remove-Item"), "sync.ps1: TrataAntigas não remove nada com -DryRun (inclusive no caminho \"nada a copiar\")");
  afirmar(/\$manifesto\.privados/.test(sync) && /\$privados -notcontains/.test(sync), "sync.ps1 pula os `privados` do manifesto, como o sync.sh");
  afirmar(/ReparsePoint/.test(trata),"sync.ps1: junction ou symlink em `antigas` sai como link, sem seguir o alvo");
  afirmar([sync, inst].every((t) => /nome invalido em \$lista do manifesto\.json/.test(t)), "sync.ps1 e install.ps1 recusam nome inválido em skills e hooks, como os .sh");
  afirmar(/manifesto\.registro/.test(inst) && /manifesto\.skills/.test(inst) && /manifesto\.hooks/.test(inst) && /\$d\.matcher|'matcher'/.test(inst), "install.ps1 lê skills, hooks e registro (com matcher e if) do manifesto");
  afirmar(!/Get-ChildItem \(Join-Path \$repo 'skills'\) -Directory\) \{\n  CopiarPasta/.test(inst), "install.ps1 não copia mais a pasta skills/ inteira");
  const bash = (f) => spawnSync("bash", ["-n", join(raiz, f)], { encoding: "utf8" }).status;
  afirmar(bash("sync.sh") === 0 && bash("install.sh") === 0, "bash -n sync.sh install.sh sai 0");
}

console.log("a instalação de verdade não foi tocada");
afirmar(retrato() === retratoAntes, `~/.claude/{skills,hooks,settings.json}: mesma listagem, nomes e horários, de antes e depois (${retratoAntes.split("\n").filter(Boolean).length} entradas lidas)`);
afirmar(!existsSync(join(ws, "CLAUDE.md")) && !existsSync(join(home, ".claude")), "nem o CLAUDE.md do workspace nem um ~/.claude dentro do HOME temporário foram criados");

console.log(falhas === 0 ? "\ntudo certo" : `\n${falhas} falha(s)`);
process.exit(falhas === 0 ? 0 : 1);
