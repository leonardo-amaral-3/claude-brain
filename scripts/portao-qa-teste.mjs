#!/usr/bin/env node
// Testa hooks/falas.js e skills/_esteira/lib/qa-evidencia.mjs (R4, R5, R6 da F2 do #113, e o registro do
// head do #154) sem rede e sem framework. O hook roda como processo, sempre com CLAUDE_CONFIG_DIR num diretório temporário: nunca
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
const { avaliarQa, lerFalas, caminhoDoLogDeFalas, caminhoDoRegistro, fundirRegistro, lerRegistro, criteriosDoPortao } = await import(join(aqui, "..", "plugins", "gm", "skills", "_esteira", "lib", "qa-evidencia.mjs"));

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

  console.log("QA herdado (#177): a evidência de R vale para H que só juntou a base");
  {
    // Git injetado: H tem um único commit depois de R, um merge cujo segundo pai está na base e que não mexe no card.
    const R = "1111111aaaaaaa";
    const H = "2222222bbbbbbb";
    const M = H;
    const gitFalso = ({ mudaCard = false } = {}) => ({
      ehAncestral: (de, ate) => (de === R && ate === H) || (de === "3333333ccccccc" && ate === "origin/dev"),
      primeirosPais: (de, ate) => (de === R && ate === H ? [M] : null),
      pais: (sha) => (sha === M ? [R, "3333333ccccccc"] : null),
      mergeBase: () => "0000000ddddddd",
      nomesNoDiff: (de, ate) => (de === "0000000ddddddd" && ate === R ? ["card.txt"] : de === R && ate === M ? (mudaCard ? ["card.txt"] : []) : de === "3333333ccccccc" && ate === M ? ["card.txt"] : null),
    });
    const criterio = { id: "c#1/1", estado: "verificado", evidencia: evidencia({ head: R }) };
    const herdado = avaliarQa({ criterios: [criterio], head: H, qa: { superficie: "cli" }, falas, base: pastaEv, git: gitFalso(), refBase: "origin/dev" });
    afirmar(herdado.ok && herdado.resumo.verificado === 1, "evidência de R, head H que só juntou a base, com git e refBase → vale");
    const mexeu = avaliarQa({ criterios: [criterio], head: H, qa: { superficie: "cli" }, falas, base: pastaEv, git: gitFalso({ mudaCard: true }), refBase: "origin/dev" });
    afirmar(!mexeu.ok && /não herda: .*muda arquivo do card/.test(mexeu.motivos[0]), "merge que muda arquivo do card → evidência velha, com o motivo da não herança");
    const semGit = avaliarQa({ criterios: [criterio], head: H, qa: { superficie: "cli" }, falas, base: pastaEv });
    afirmar(!semGit.ok && /evidência velha/.test(semGit.motivos[0]), "sem git e refBase: como antes do #177, só o mesmo head");
  }

  console.log("exigir (#154)");
  {
    const semQa = avaliarQa({ criterios: [], head: HEAD, qa: null, falas, exigir: true });
    afirmar(semQa.aplica && !semQa.ok && /não há validação local registrada para este head \(rode o passo qa\)/.test(semQa.motivos[0]) && /valeu o cli/.test(semQa.nota), "`qa` nulo com exigir: avalia, recusa lista vazia e a nota diz que valeu o cli");
    afirmar(!avaliarQa({ criterios: undefined, head: HEAD, qa: null, falas, exigir: true }).ok, "`qa` nulo com exigir: sem lista nenhuma também recusa");
    const okSemQa = avaliarQa({ criterios: [verificado()], head: HEAD, qa: null, falas, base: pastaEv, exigir: true });
    afirmar(okSemQa.ok && okSemQa.resumo.verificado === 1, "`qa` nulo com exigir: verificado conferido libera");
    afirmar(!avaliarQa({ criterios: [{ id: "c#1/1", estado: "aberto" }], head: HEAD, qa: null, falas, exigir: true }).ok, "`qa` nulo com exigir: aberto recusa");
    const doRegistro = avaliarQa({ criterios: [{ k: 2, texto: "o portão recusa sem registro", estado: "reprovado" }], head: HEAD, qa: null, falas, exigir: true });
    afirmar(!doRegistro.ok && doRegistro.motivos.some((m) => m.startsWith("k 2 (o portão recusa sem registro): estado reprovado")), `entrada do registro: a falha cita o k (${doRegistro.motivos})`);
    const comQa = avalia([], { exigir: true });
    afirmar(!comQa.ok && /rode o passo qa/.test(comQa.motivos[0]) && comQa.nota === null, "`qa` declarado com exigir e lista vazia: a mensagem do registro, sem nota");
    const hoje = avaliarQa({ criterios: [], head: HEAD, qa: null, falas });
    afirmar(JSON.stringify(hoje) === JSON.stringify({ aplica: false, ok: true, motivos: [], resumo: { verificado: 0, pulado: 0 }, nota: "o repo não declara `qa` na política: a condição de QA não se aplica" }), "sem exigir, `qa` nulo: idêntico a hoje");
    const vazioHoje = avalia([]);
    afirmar(JSON.stringify(vazioHoje) === JSON.stringify({ aplica: true, ok: false, motivos: ["a política declara `qa`, mas não há critério (passe --criterios com o que a tool `criterio listar` devolve)"], resumo: { verificado: 0, pulado: 0 }, nota: null }), "sem exigir, `qa` declarado e lista vazia: idêntico a hoje");
    afirmar(avalia([verificado()]).nota === null, "sem exigir, `qa` declarado: nota continua null");
  }

  console.log("registro do head (#154)");
  {
    const H = "a".repeat(40);
    afirmar(caminhoDoRegistro({ dirComum: "/r/.git", card: 154, head: H }) === join("/r/.git", "esteira", "qa", "154", `${H}.json`), "caminho = <dirComum>/esteira/qa/<card>/<head>.json");
    const arquivo = [{ k: 2, texto: "dois" }, { k: 1, texto: "um" }, { k: 3, texto: "três" }];
    const ev = (k) => ({ arquivos: [`claude/qa/r/154/${k}/x.txt`], sha256: ["0".repeat(64)], head: H, executor: "claude" });
    const agora = new Date("2026-12-03T12:00:00Z");
    const r1 = fundirRegistro({ anterior: null, card: 154, head: H, base: "/ws", criteriosDoArquivo: arquivo, criteriosSha256: "s1", resultados: [{ k: 1, estado: "verificado", motivo: null, evidencia: ev(1) }, { k: 2, estado: "reprovado", motivo: "falhou", evidencia: ev(2) }], agora });
    afirmar(r1.versao === 1 && r1.card === 154 && r1.head === H && r1.base === "/ws" && r1.criterios_sha256 === "s1" && r1.atualizado === "2026-12-03T12:00:00.000Z", "registro traz versao, card, head, base, criterios_sha256 e atualizado ISO");
    afirmar(r1.criterios.map((c) => c.k).join() === "1,2,3", "critérios ordenados por k, todos os do arquivo");
    afirmar(r1.criterios[0].estado === "verificado" && r1.criterios[0].texto === "um" && r1.criterios[0].evidencia.head === H, "resultado desta execução entra com o texto do arquivo");
    afirmar(r1.criterios[2].estado === "aberto" && r1.criterios[2].evidencia === null, "k que nunca rodou fica aberto, sem evidência");
    const r2 = fundirRegistro({ anterior: r1, card: 154, head: H, base: "/ws", criteriosDoArquivo: arquivo, criteriosSha256: "s1", resultados: [{ k: 2, estado: "verificado", motivo: null, evidencia: ev(2) }], agora });
    afirmar(r2.criterios[0].estado === "verificado" && r2.criterios[0].evidencia.arquivos[0] === ev(1).arquivos[0], "cumulativo: segunda execução (--k 2) mantém o k 1");
    afirmar(r2.criterios[1].estado === "verificado", "o mesmo k desta execução substitui o anterior");
    const mudado = [{ k: 1, texto: "um, reescrito" }, { k: 2, texto: "dois" }];
    const r3 = fundirRegistro({ anterior: r2, card: 154, head: H, base: "/ws", criteriosDoArquivo: mudado, criteriosSha256: "s2", resultados: [], agora });
    afirmar(r3.criterios[0].estado === "aberto" && r3.criterios[0].evidencia === null && r3.criterios[0].texto === "um, reescrito", "texto mudado reabre o critério");
    afirmar(r3.criterios[1].estado === "verificado", "texto idêntico mantém a entrada anterior");
    afirmar(r3.criterios.length === 2 && !r3.criterios.some((c) => c.k === 3), "k que saiu do arquivo sai do registro");
    afirmar(r3.criterios_sha256 === "s2", "criterios_sha256 é o do arquivo desta execução");
    const r4 = fundirRegistro({ anterior: null, card: 154, head: H, base: "/ws", criteriosDoArquivo: [{ k: 1, texto: "um" }], criteriosSha256: "s", resultados: [{ k: 9, estado: "verificado", motivo: null, evidencia: ev(9) }], agora });
    afirmar(r4.criterios.length === 1 && r4.criterios[0].estado === "aberto", "resultado de k fora do arquivo não entra");

    const dirReg = join(raiz, "comum");
    const cam = caminhoDoRegistro({ dirComum: dirReg, card: 154, head: H });
    afirmar(lerRegistro({ caminho: cam, card: 154, head: H }) === null, "registro ausente → null");
    mkdirSync(dirname(cam), { recursive: true });
    writeFileSync(cam, JSON.stringify(r2));
    afirmar(lerRegistro({ caminho: cam, card: 154, head: H })?.criterios.length === 3, "registro do mesmo card e head é lido");
    afirmar(lerRegistro({ caminho: cam, card: "154", head: H }) !== null, "card como texto também casa");
    const lanca = (f) => {
      try {
        f();
        return "";
      } catch (err) {
        return err.message;
      }
    };
    afirmar(/outro head/.test(lanca(() => lerRegistro({ caminho: cam, card: 154, head: "b".repeat(40) }))), "registro de outro head é recusado");
    afirmar(/outro card/.test(lanca(() => lerRegistro({ caminho: cam, card: 155, head: H }))), "registro de outro card é recusado");
    writeFileSync(cam, "{quebrado");
    afirmar(/ilegível/.test(lanca(() => lerRegistro({ caminho: cam, card: 154, head: H }))), "JSON ilegível é recusado com o motivo");
    writeFileSync(cam, JSON.stringify({ card: 154, head: H }));
    afirmar(/sem a lista/.test(lanca(() => lerRegistro({ caminho: cam, card: 154, head: H }))), "registro sem a lista de critérios é recusado");

    console.log("critérios do portão (#154)");
    const reg = { criterios: [{ k: 1, texto: "um", estado: "aberto", motivo: null, evidencia: null }, { k: 2, texto: "dois", estado: "verificado", motivo: null, evidencia: ev(2) }] };
    const semExtras = criteriosDoPortao({ registro: reg, extras: null, card: 154 });
    afirmar(semExtras.criterios.length === 2 && semExtras.notas.length === 0 && semExtras.criterios[1].estado === "verificado", "sem --criterios: os do registro, sem nota");
    const forjado = criteriosDoPortao({ registro: reg, extras: [{ card: 154, k: 1, estado: "verificado", evidencia: ev(1) }], card: 154 });
    afirmar(forjado.criterios[0].estado === "aberto" && /ignorado/.test(forjado.notas[0]), "verificado vindo do --criterios é ignorado, com nota");
    const pulo = criteriosDoPortao({ registro: reg, extras: [{ card: "dono/repo#154", k: 1, estado: "pulado", fala_id: humana.id }], card: 154 });
    afirmar(pulo.criterios[0].estado === "pulado" && pulo.criterios[0].fala_id === humana.id && pulo.criterios[0].texto === "um" && pulo.notas.length === 0, "pulado do mesmo card (owner/repo#n) entra por cima do registro");
    afirmar(criteriosDoPortao({ registro: reg, extras: { criterios: [{ card: 154, k: 1, estado: "pulado", fala_id: humana.id }] }, card: 154 }).criterios[0].estado === "pulado", "aceita o --criterios no formato { criterios: [...] }, com card número");
    const outro = criteriosDoPortao({ registro: reg, extras: [{ card: "dono/repo#7", k: 1, estado: "pulado", fala_id: humana.id }], card: 154 });
    afirmar(outro.criterios[0].estado === "aberto" && /outro card/.test(outro.notas[0]), "pulado de outro card é ignorado, com nota");
    afirmar(criteriosDoPortao({ registro: reg, extras: [{ k: 1, estado: "pulado", fala_id: humana.id }], card: 154 }).criterios[0].estado === "aberto", "pulado sem card é ignorado");
    const kFora = criteriosDoPortao({ registro: reg, extras: [{ card: 154, k: 9, estado: "pulado", fala_id: humana.id }], card: 154 });
    afirmar(kFora.criterios.length === 2 && /não está no registro/.test(kFora.notas[0]), "pulado de k fora do registro é ignorado, com nota");
    afirmar(reg.criterios[0].estado === "aberto", "o registro de entrada não é alterado");
    const avaliado = avaliarQa({ criterios: pulo.criterios, head: H, qa: null, falas, exigir: true, base: "/ws", lerArquivo: () => Buffer.from("x") });
    afirmar(!avaliado.ok && avaliado.resumo.pulado === 1, "o pulado somado passa pelo avaliarQa (a fala humana libera, o verificado de sha errado recusa)");
  }
} finally {
  rmSync(raiz, { recursive: true, force: true });
}

console.log(falhas === 0 ? "\ntudo certo" : `\n${falhas} falha(s)`);
process.exit(falhas === 0 ? 0 : 1);
