#!/usr/bin/env node
// Teste de skills/_esteira/lib/despacho.mjs e do formato novo do scripts/claude-falso.mjs (F4a, task 2 do #113).
// Sem rede, sem `claude` nem `gh` de verdade.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { montarCasa } from "./instalacao-falsa.mjs";
import { argsClaude, julgarLinha, julgarSaida, montarPrompt, temResultado } from "../plugins/gm/skills/_esteira/lib/despacho.mjs";
import { PROIBIDOS } from "../plugins/gm/skills/_esteira/lib/proibidos.mjs";

const aqui = dirname(fileURLToPath(import.meta.url));
const tmp = mkdtempSync(join(tmpdir(), "despacho-"));
let n = 0;
const t = (nome, fn) => {
  fn();
  n++;
  console.log(`ok - ${nome}`);
};

// ---- prompt
const passos = join(tmp, "passos");
mkdirSync(passos);
writeFileSync(join(passos, "qa.md"), "# Passo qa\nRoteiro.\n");
t("prompt novo: cabeçalho, corpo do passo e argumento", () => {
  const r = montarPrompt({ passo: "qa", card: "o/r#7", fase: 2, arg: "p --card 7", contexto: "Contexto X.", passosDir: passos });
  assert.equal(r.passo, "qa");
  const linhas = r.prompt.split("\n");
  assert.equal(linhas[0], "[esteira passo=qa card=o/r#7 fase=2]");
  assert.ok(r.prompt.includes("# Passo qa\nRoteiro."));
  assert.ok(r.prompt.includes("\nArgumento: p --card 7\n"));
  assert.ok(r.prompt.trimEnd().endsWith("Contexto X."));
});
t("passo sem arquivo é erro claro, sem cair no /gm-<skill>", () => {
  for (const p of ["especificar", "planejar", "implementar", "entregar"]) {
    assert.throws(() => montarPrompt({ passo: p, card: "o/r#7", arg: "7-x --card 7", passosDir: passos }), /passo sem arquivo/);
  }
});
t("passo inválido ou desconhecido é erro", () => {
  assert.throws(() => montarPrompt({ passo: "../x", card: "o/r#1", passosDir: passos }));
  assert.throws(() => montarPrompt({ passo: "inexistente", card: "o/r#1", passosDir: passos }));
});

// ---- argumentos
t("--disallowedTools leva a lista de proibidos.mjs", () => {
  const a = argsClaude({ prompt: "P", addDir: "/d" });
  assert.equal(a[0], "-p");
  assert.equal(a[1], "P");
  const i = a.indexOf("--disallowedTools");
  assert.ok(i > 0);
  assert.deepEqual(a.slice(i + 1, i + 1 + PROIBIDOS.length), PROIBIDOS.map((p) => `Bash(${p})`));
  // stream-json escreve enquanto a sessão trabalha (o vigia mede); o `claude -p` o recusa sem --verbose.
  assert.equal(a[a.indexOf("--output-format") + 1], "stream-json");
  assert.ok(a.includes("--verbose") && a.includes("--include-partial-messages"));
  assert.ok(!a.includes("json"));
  assert.equal(a[a.indexOf("--add-dir") + 1], "/d");
});

// ---- linha final
t("linhas válidas", () => {
  assert.deepEqual(julgarLinha("PROXIMO: passo:implementar 7-x --card 7"), { tipo: "PROXIMO", motivo: "passo:implementar 7-x --card 7", linha: "PROXIMO: passo:implementar 7-x --card 7", passo: "implementar", args: "7-x --card 7" });
  assert.equal(julgarLinha("PROXIMO: passo:qa").args, "");
  for (const c of "abcde") {
    const r = julgarLinha(`PARADA caso=${c}: algo parou`);
    assert.equal(r.tipo, "PARADA");
    assert.equal(r.caso, c);
    assert.equal(r.motivo, "algo parou");
  }
  assert.equal(julgarLinha("FIM: PR #1 na dev").tipo, "FIM");
});
t("linhas inválidas viram erro", () => {
  for (const l of ["PARADA caso=f: x", "PARADA caso=: x", "PARADA caso=ab: x", "PROXIMO: faça algo", "PROXIMO: /gm-ship 7-x --card 7", "PARADA: sem caso", "PROXIMO: passo:", "FIM:", "Terminei.", "", "parada: x"]) {
    assert.equal(julgarLinha(l).tipo, "erro", l);
  }
});
t("saída JSON: última linha, JSON ilegível, is_error, ausente", () => {
  const j = (result, extra = {}) => JSON.stringify({ type: "result", is_error: false, result, ...extra });
  assert.equal(julgarSaida(j("Feito.\n\nFIM: ok\n")).tipo, "FIM");
  assert.equal(julgarSaida(j("x\nPARADA caso=c: QA reprovou")).caso, "c");
  assert.equal(julgarSaida(j("FIM: ok\ndepois")).tipo, "erro");
  assert.match(julgarSaida("{não").motivo, /JSON ilegível/);
  assert.match(julgarSaida(j("FIM: ok", { is_error: true, subtype: "error_max_turns" })).motivo, /is_error verdadeiro: error_max_turns/);
  assert.match(julgarSaida(null).motivo, /ausente/);
});
t("saída stream-json: vale o último evento result; sem result é erro; temResultado", () => {
  const ev = (o) => JSON.stringify(o);
  const res = (result, extra = {}) => ev({ type: "result", is_error: false, result, ...extra });
  const init = ev({ type: "system", subtype: "init" });
  const parcial = ev({ type: "stream_event", event: { delta: { text: "FIM: falso" } } });
  const s1 = [init, parcial, res("x\nFIM: ok")].join("\n") + "\n";
  assert.equal(julgarSaida(s1).tipo, "FIM");
  // dois result: vale o último
  const s2 = [init, res("FIM: primeiro"), res("x\nPARADA caso=b: segundo")].join("\n");
  assert.equal(julgarSaida(s2).caso, "b");
  // sessão morta no meio: linha cortada, sem result
  const s3 = [init, parcial, '{"type":"assist'].join("\n");
  assert.match(julgarSaida(s3).motivo, /sem evento result no stream/);
  assert.match(julgarSaida([init, res("FIM: ok", { is_error: true, subtype: "error_during_execution" })].join("\n")).motivo, /is_error verdadeiro: error_during_execution/);
  assert.equal(temResultado(s1), true);
  assert.equal(temResultado(s3), false);
  assert.equal(temResultado(init + "\n"), false);
  assert.equal(temResultado(res("FIM: ok")), true); // forma json
  assert.equal(temResultado(""), false);
  assert.equal(temResultado(null), false);
});

// ---- falso no formato novo
const falsoDir = join(tmp, "falso");
mkdirSync(falsoDir);
writeFileSync(join(falsoDir, "claude.json"), JSON.stringify({ planning: join(tmp, "planning"), cards: { 7: { pasta: "7-x", tasks: [{ nome: "1-a.md", onda: 1, dep: [], toca: ["a.txt"] }] } }, comportamento: { "qa:7": { acao: "parada", caso: "c", motivo: "QA reprovou" } } }));
const repo = join(tmp, "repo");
mkdirSync(repo);
spawnSync("git", ["init", "-q", "-b", "dev", repo]);
const falso = (prompt) => {
  const r = spawnSync("node", [join(aqui, "claude-falso.mjs"), "-p", prompt, "--output-format", "json"], { cwd: repo, encoding: "utf8", env: { ...process.env, FALSO_DIR: falsoDir } });
  assert.equal(r.status, 0, r.stderr);
  return julgarSaida(r.stdout);
};
t("falso novo: especificar → PROXIMO passo:planejar; planejar → implementar", () => {
  const a = falso("[esteira passo=especificar card=o/r#7 fase=1]\n\n# corpo\n\nArgumento: #7 --x\n");
  assert.equal(a.tipo, "PROXIMO");
  assert.equal(a.passo, "planejar");
  const b = falso("[esteira passo=planejar card=o/r#7 fase=1]\n\nArgumento: 7-x --card 7\n");
  assert.equal(b.passo, "implementar");
});
t("falso novo: parada com caso, qa e entregar --merge", () => {
  const p = falso("[esteira passo=qa card=o/r#7 fase=1]\n\nArgumento: 7-x --card 7\n");
  assert.equal(p.tipo, "PARADA");
  assert.equal(p.caso, "c");
  const q = falso("[esteira passo=qa card=o/r#8 fase=1]\n\nArgumento: 8-x --card 8\n");
  assert.equal(q.tipo, "FIM");
  spawnSync("git", ["-C", repo, "-c", "user.name=f", "-c", "user.email=f@f", "commit", "-q", "--allow-empty", "-m", "i"]);
  const s = falso("[esteira passo=entregar card=o/r#7 fase=1]\n\nArgumento: 7-x --card 7\n");
  assert.equal(s.passo, "entregar");
  assert.match(s.args, /--merge/);
  const f = falso("[esteira passo=entregar card=o/r#7 fase=1]\n\nArgumento: 7-x --card 7 --merge\n");
  assert.equal(f.tipo, "FIM");
});
t("falso: prompt na forma antiga (/gm-<skill>) é recusado", () => {
  const r = spawnSync("node", [join(aqui, "claude-falso.mjs"), "-p", "/gm-plan-tasks 7-x --card 7\n", "--output-format", "json"], { cwd: repo, encoding: "utf8", env: { ...process.env, FALSO_DIR: falsoDir } });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /sem o marcador/);
});

// ---- os passos nos dois layouts: o condutor lança por caminho (`passosDir`), relativo à própria lib
n++;
console.log("ok - layout do plugin: PASSOS_PADRAO é plugins/gm/skills/esteira/passos");
{
  const { PASSOS_PADRAO } = await import("../plugins/gm/skills/_esteira/lib/despacho.mjs");
  assert.equal(PASSOS_PADRAO, join(aqui, "..", "plugins", "gm", "skills", "esteira", "passos"));
  assert.ok(existsSync(join(PASSOS_PADRAO, "entregar.md")));
  assert.match(montarPrompt({ passo: "entregar", card: "o/r#7" }).prompt, /^\[esteira passo=entregar card=o\/r#7/);
}
{
  // Layout instalado (`<casa>/skills/_esteira/lib` e `<casa>/skills/esteira/passos`): o mesmo despacho.mjs, copiado.
  const casa = montarCasa(join(aqui, ".."), join(tmp, "casa"));
  const dele = await import(join(casa, "skills", "_esteira", "lib", "despacho.mjs"));
  assert.equal(dele.PASSOS_PADRAO, join(casa, "skills", "esteira", "passos"));
  assert.ok(existsSync(join(dele.PASSOS_PADRAO, "especificar.md")));
  assert.match(dele.montarPrompt({ passo: "especificar", card: "o/r#7" }).prompt, /^\[esteira passo=especificar card=o\/r#7/);
  n++;
  console.log("ok - layout instalado: PASSOS_PADRAO é <casa>/skills/esteira/passos");
}

rmSync(tmp, { recursive: true, force: true });
console.log(`\n${n} grupos ok`);
