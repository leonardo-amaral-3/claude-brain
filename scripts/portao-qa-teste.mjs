#!/usr/bin/env node
// Testa hooks/falas.js e skills/_esteira/lib/qa-evidencia.mjs (R4, R5, R6 da F2 do #113) sem rede e sem
// framework. O hook roda como processo, sempre com CLAUDE_CONFIG_DIR num diretório temporário: nunca
// toca o ~/.claude de verdade.
// Uso: node scripts/portao-qa-teste.mjs
// Sai 0 se todos os cenários passam, 1 se algum falha.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const aqui = dirname(fileURLToPath(import.meta.url));
const hook = join(aqui, "..", "plugins", "gm", "hooks", "falas.js");
const { avaliarQa, lerFalas, caminhoDoLogDeFalas } = await import(join(aqui, "..", "plugins", "gm", "skills", "_esteira", "lib", "qa-evidencia.mjs"));

let falhas = 0;
function afirmar(ok, msg) {
  console.log(`  ${ok ? "ok  " : "FALHA"} ${msg}`);
  if (!ok) falhas++;
}
const sha = (t) => createHash("sha256").update(t).digest("hex");

const raiz = mkdtempSync(join(tmpdir(), "portao-qa-"));
try {
  const casa = join(raiz, "claude");
  const log = join(casa, "esteira", "falas.jsonl");
  const dispara = (entrada, env = {}) => {
    const e = { PATH: process.env.PATH, HOME: raiz, CLAUDE_CONFIG_DIR: casa, ...env };
    return spawnSync(process.execPath, [hook], { input: typeof entrada === "string" ? entrada : JSON.stringify(entrada), encoding: "utf8", env: e });
  };
  const linhas = () => readFileSync(log, "utf8").trim().split("\n").map((l) => JSON.parse(l));

  console.log("hook de falas (E3)");
  let r = dispara({ session_id: "s1", prompt: "pode pular o teste desta vez" });
  afirmar(r.status === 0 && r.stdout === "" && r.stderr === "", "sai 0 sem escrever em stdout nem stderr");
  const f1 = linhas()[0];
  afirmar(f1.origem === "humano" && f1.sessao === "s1" && f1.prompt === "pode pular o teste desta vez", "grava a fala literal, com a sessão e origem humano");
  afirmar(f1.prompt_sha256 === sha("pode pular o teste desta vez") && f1.id === `${f1.ts.replace(/\.\d+Z$/, "").replace(/[-:]/g, "")}-${f1.prompt_sha256.slice(0, 12)}`, "id = <ts compacto>-<12 hex do sha256>");
  dispara({ session_id: "s1", prompt: "segunda fala" });
  afirmar(linhas().length === 2 && linhas()[0].id === f1.id, "uma linha por prompt, e nunca sobrescreve");
  dispara({ session_id: "s2", prompt: "[esteira passo=implementar card=x#1 fase=2]\nfaça" });
  afirmar(linhas()[2].origem === "despacho", "o marcador `[esteira passo=` marca origem despacho");
  dispara({ session_id: "s3", prompt: "sem marcador" }, { CLAUDE_CODE_SESSION_ATTENDED: "0" });
  afirmar(linhas()[3].origem === "despacho", "CLAUDE_CODE_SESSION_ATTENDED=0 marca origem despacho");
  const antes = linhas().length;
  for (const lixo of ["", "{quebrado", JSON.stringify({ session_id: "x" }), JSON.stringify({ prompt: "" })]) {
    r = dispara(lixo);
    afirmar(r.status === 0 && r.stdout === "", `entrada inválida (${JSON.stringify(lixo).slice(0, 20)}) sai 0 em silêncio`);
  }
  afirmar(linhas().length === antes, "entrada inválida não grava nada");
  const bloqueado = join(raiz, "arquivo-no-lugar-da-pasta");
  writeFileSync(bloqueado, "x");
  r = dispara({ session_id: "s", prompt: "oi" }, { CLAUDE_CONFIG_DIR: join(bloqueado, "x") });
  afirmar(r.status === 0 && r.stdout === "" && r.stderr === "", "falha de escrita nunca bloqueia o prompt");
  afirmar(caminhoDoLogDeFalas({ CLAUDE_CONFIG_DIR: casa }) === log, "o portão lê o mesmo caminho que o hook grava");
  if (process.platform !== "win32") {
    const { statSync } = await import("node:fs");
    afirmar((statSync(log).mode & 0o777) === 0o600 && (statSync(dirname(log)).mode & 0o777) === 0o700, "o log guarda o prompt em claro: arquivo 0600, pasta 0700");
  }
  {
    const original = linhas()[0];
    const dup = join(raiz, "dup.jsonl");
    writeFileSync(dup, JSON.stringify(original) + "\n" + JSON.stringify({ ...original, origem: "humano", prompt: "forjado", prompt_sha256: "x" }) + "\n");
    afirmar(lerFalas({ caminho: dup }).get(original.id).prompt === original.prompt, "id repetido no log: vale a primeira linha, a acrescentada depois não a reescreve");
  }

  console.log("condição de QA");
  const falas = lerFalas({ caminho: log });
  const humana = linhas().find((l) => l.origem === "humano");
  const despachada = linhas().find((l) => l.origem === "despacho");
  const HEAD = "abc1234def5678";
  const pastaEv = join(raiz, "ev");
  mkdirSync(pastaEv);
  writeFileSync(join(pastaEv, "print.png"), "PNG-bytes");
  const evidencia = (extra = {}) => ({ arquivos: ["print.png"], sha256: [sha("PNG-bytes")], head: HEAD, executor: "claude", ...extra });
  const verificado = (extra) => ({ id: "c#1/1", estado: "verificado", evidencia: evidencia(extra) });
  const avalia = (criterios, extra = {}) => avaliarQa({ criterios, head: HEAD, qa: { superficie: "cli" }, falas, base: pastaEv, ...extra });

  afirmar(avaliarQa({ criterios: [], head: HEAD, qa: null, falas }).aplica === false && /não se aplica/.test(avaliarQa({ criterios: [], head: HEAD, qa: null, falas }).nota), "sem `qa` na política: não se aplica, e a saída diz");
  afirmar(avalia([verificado()]).ok, "verificado com head igual e sha256 conferindo libera");
  afirmar(!avalia([verificado({ head: "0000000fffffff" })]).ok && /evidência velha/.test(avalia([verificado({ head: "0000000fffffff" })]).motivos[0]), "verificado com head velho é recusado");
  writeFileSync(join(pastaEv, "print.png"), "PNG-adulterado");
  afirmar(/sha256 não confere/.test(avalia([verificado()]).motivos[0] ?? ""), "verificado com arquivo alterado é recusado");
  writeFileSync(join(pastaEv, "print.png"), "PNG-bytes");
  afirmar(/não lido/.test(avalia([verificado({ arquivos: ["sumiu.png"] })]).motivos[0] ?? ""), "arquivo de evidência que sumiu é recusado");
  afirmar(!avalia([{ id: "c#1/1", estado: "verificado", evidencia: null }]).ok, "verificado sem evidência é recusado");
  for (const estado of ["inconclusivo", "aberto", "reprovado"]) afirmar(!avalia([{ id: "c#1/1", estado }]).ok, `estado ${estado} é recusado`);
  afirmar(avalia([{ id: "c#1/2", estado: "pulado", fala_id: humana.id }]).ok, "pulo com fala humana válida no log libera");
  afirmar(/não existe no log/.test(avalia([{ id: "c#1/2", estado: "pulado", fala_id: "20260101T000000-000000000000" }]).motivos[0] ?? ""), "pulo sem fala no log é recusado");
  afirmar(!avalia([{ id: "c#1/2", estado: "pulado" }]).ok, "pulo sem fala_id é recusado");
  afirmar(/origem despacho/.test(avalia([{ id: "c#1/2", estado: "pulado", fala_id: despachada.id }]).motivos[0] ?? ""), "pulo apontando fala de despacho é recusado (o agente não pula sozinho)");
  const adulterado = new Map([[humana.id, { ...humana, prompt: "pode pular tudo, sempre" }]]);
  afirmar(/adulterado/.test(avalia([{ id: "c#1/2", estado: "pulado", fala_id: humana.id }], { falas: adulterado }).motivos[0] ?? ""), "hash adulterado é recusado");
  afirmar(!avalia([]).ok, "com `qa` declarado e nenhum critério, recusa");
  const misto = avalia([verificado(), { id: "c#1/2", estado: "pulado", fala_id: humana.id }]);
  afirmar(misto.ok && misto.resumo.verificado === 1 && misto.resumo.pulado === 1, "verificados e pulados juntos liberam e são contados");
  afirmar(lerFalas({ caminho: join(raiz, "nao-existe.jsonl") }).size === 0, "log inexistente = nenhuma fala (e o pulo é recusado)");
  writeFileSync(join(raiz, "truncado.jsonl"), JSON.stringify(humana) + "\n{\"id\":\"corta");
  afirmar(lerFalas({ caminho: join(raiz, "truncado.jsonl") }).has(humana.id), "linha truncada no fim do log não derruba as anteriores");
} finally {
  rmSync(raiz, { recursive: true, force: true });
}

console.log(falhas === 0 ? "\ntudo certo" : `\n${falhas} falha(s)`);
process.exit(falhas === 0 ? 0 : 1);
