#!/usr/bin/env node
// Prova o núcleo do critério (R4): `brain-mcp/dist/criterio.js` contra um SQLite temporário, com o
// `gh` falso injetado. Sem rede, sem cota. Uso: node scripts/qa-teste/criterio.mjs
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath, pathToFileURL } from "node:url";

const raiz = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const C = await import(pathToFileURL(join(raiz, "packages", "brain-mcp", "dist", "criterio.js")).href);

let falhas = 0;
const afirmar = (ok, msg) => {
  console.log(`  ${ok ? "ok  " : "FALHA"} ${msg}`);
  if (!ok) falhas++;
};

const tmp = mkdtempSync(join(tmpdir(), "criterio-"));
const db = new DatabaseSync(join(tmp, "t.db"));
const H = (c) => c.repeat(64);
const ev = (head = "aaaaaaa") => ({ arquivos: ["a.png"], sha256: [H("a")], head, executor: "claude" });
const alvo = { repo: "dono/app", card: 7 };

console.log("registrar");
let r = C.registrar(db, alvo, [{ texto: "Entrar mostra o painel" }, { texto: "Sair volta ao login" }]);
afirmar(r.ok && r.valor.length === 2 && r.valor.every((c) => c.estado === "aberto"), "dois critérios nascem abertos");
afirmar(r.valor[0].k === 1 && r.valor[1].k === 2 && r.valor[0].repo === "app", "k de 1 em diante, repo sem owner");
afirmar(!C.registrar(db, alvo, [{ texto: "  " }]).ok, "texto vazio é recusado");
afirmar(C.listar(db, alvo).length === 2, "registrar de novo sem k e sem mudança não some com nada");

console.log("transições inválidas");
const recusado = (p, parte) => {
  const x = C.transicionar(db, alvo, p);
  return !x.ok && x.motivo.includes(parte);
};
afirmar(recusado({ k: 1, estado: "verificado" }, "evidência"), "verificado sem evidência");
afirmar(recusado({ k: 1, estado: "verificado", evidencia: { ...ev(), arquivos: [] } }, "arquivos"), "verificado sem arquivos");
afirmar(recusado({ k: 1, estado: "verificado", evidencia: { ...ev(), sha256: [] } }, "sha256"), "verificado sem sha256 por arquivo");
afirmar(recusado({ k: 1, estado: "verificado", evidencia: { ...ev(), sha256: ["xyz"] } }, "inválido"), "sha256 mal formado");
afirmar(recusado({ k: 1, estado: "verificado", evidencia: { ...ev(), head: "" } }, "head"), "verificado sem head");
afirmar(recusado({ k: 1, estado: "pulado" }, "fala_id"), "pulado sem fala_id");
afirmar(recusado({ k: 9, estado: "reprovado" }, "não existe"), "critério inexistente");
afirmar(recusado({ k: 1, estado: "aberto" }, "já está aberto"), "aberto para aberto");
afirmar(recusado({ k: 1, estado: "nada" }, "desconhecido"), "estado desconhecido");
afirmar(C.listar(db, alvo)[0].estado === "aberto", "as recusas não mexeram no estado");

console.log("transições válidas");
r = C.transicionar(db, alvo, { k: 1, estado: "verificado", evidencia: ev() });
afirmar(r.ok && r.valor.estado === "verificado" && r.valor.evidencia.head === "aaaaaaa", "verificado com evidência completa");
afirmar(recusado({ k: 1, estado: "reprovado" }, "reabra"), "estado não-aberto só sai reabrindo");
r = C.transicionar(db, alvo, { k: 2, estado: "pulado", fala_id: "fala-1" });
afirmar(r.ok && r.valor.estado === "pulado" && r.valor.fala_id === "fala-1", "pulado com fala_id");
r = C.registrar(db, alvo, [{ texto: "Terceiro critério" }]);
r = C.transicionar(db, alvo, { k: 3, estado: "reprovado", motivo: "botão não aparece", evidencia: ev() });
afirmar(r.ok && r.valor.estado === "reprovado", "reprovado com motivo e evidência");
r = C.transicionar(db, alvo, { k: 3, estado: "aberto" });
afirmar(!r.ok && r.motivo.includes("motivo"), "reabrir exige motivo");

console.log("push devolve verificado a aberto");
r = C.novoHead(db, alvo, "bbbbbbb");
afirmar(r.ok && r.valor.length === 1 && r.valor[0] === 1, "só o verificado (k=1) é reaberto");
let lista = C.listar(db, alvo);
afirmar(lista[0].estado === "aberto" && lista[0].evidencia === null, "k=1 voltou a aberto, sem evidência");
afirmar(lista[1].estado === "pulado" && lista[2].estado === "reprovado", "pulado e reprovado ficam como estão");
afirmar(recusado({ k: 1, estado: "verificado", evidencia: ev("aaaaaaa") }, "outro head"), "evidência do head antigo é recusada");
r = C.transicionar(db, alvo, { k: 1, estado: "verificado", evidencia: ev("bbbbbbb") });
afirmar(r.ok, "evidência do head novo é aceita");
r = C.novoHead(db, alvo, "bbbbbbb");
afirmar(r.ok && r.valor.length === 0, "o mesmo head de novo não reabre nada");
{
  // Primeiro novo_head de um card que já tinha verificado: evidência do mesmo head não é velha.
  const db2 = new DatabaseSync(":memory:");
  const alvo2 = { repo: alvo.repo, card: alvo.card };
  C.registrar(db2, alvo2, [{ texto: "um" }]);
  C.transicionar(db2, alvo2, { k: 1, estado: "verificado", evidencia: ev("ccccccc") });
  r = C.novoHead(db2, alvo2, "ccccccc");
  afirmar(r.ok && r.valor.length === 0 && C.listar(db2, alvo2)[0].estado === "verificado", "primeiro novo_head com o head da evidência não reabre");
  r = C.novoHead(db2, alvo2, "ddddddd");
  afirmar(r.ok && r.valor.length === 1, "head diferente reabre");
}

console.log("texto alterado invalida a evidência");
r = C.registrar(db, alvo, [{ k: 1, texto: "Entrar mostra o painel e o nome" }]);
lista = C.listar(db, alvo);
afirmar(r.ok && lista[0].estado === "aberto" && lista[0].evidencia === null, "k=1 voltou a aberto sem evidência");
afirmar(lista[0].texto === "Entrar mostra o painel e o nome" && lista[0].texto_sha256 === C.sha256(lista[0].texto), "texto e hash novos");
afirmar(lista[0].historico.some((e) => e.tipo === "texto-alterado"), "o evento texto-alterado está no histórico");
afirmar(lista[1].estado === "pulado", "os outros critérios não mudam");

console.log("histórico só cresce");
const n0 = db.prepare("SELECT COUNT(*) n FROM criterio_eventos").get().n;
let barrou = 0;
for (const sql of ["UPDATE criterio_eventos SET estado = 'aberto'", "DELETE FROM criterio_eventos"]) {
  try {
    db.exec(sql);
  } catch {
    barrou++;
  }
}
afirmar(barrou === 2, "UPDATE e DELETE na tabela abortam");
afirmar(db.prepare("SELECT COUNT(*) n FROM criterio_eventos").get().n === n0, "nenhuma linha some");
const h1 = C.listar(db, alvo)[0].historico;
afirmar(h1.length >= 4 && h1.every((e, i) => i === 0 || e.id > h1[i - 1].id), "o histórico do k=1 só acrescenta, em ordem");

console.log("para o grafo");
const g = C.lerParaGrafo(db);
afirmar(g.length === 3 && C.chaveCriterio(g[0]) === "criterio:app#7/1" && C.chaveCard(g[0]) === "card:app#7", "chaves criterio:<repo>#<card>/<k> e card:<repo>#<card>");
afirmar(C.lerParaGrafo(new DatabaseSync(":memory:")).length === 0, "banco sem a tabela devolve lista vazia");

console.log("comentário público só com o opt-in");
const chamadas = [];
const comentar = (a, n, corpo) => chamadas.push({ a, n, corpo });
const entrada = (extra) => ({ repos: ["dono/app"], permitidos: [], legado: false, temCard: () => true, ...extra });
let p = C.publicarComentario(C.listar(db, alvo), "dono/app#7", entrada({ legado: true, permitidos: ["dono/app"] }), comentar);
afirmar(p.onde === null && chamadas.length === 0, "config legada (sem escrita) não publica");
p = C.publicarComentario(C.listar(db, alvo), "dono/app#7", entrada(), comentar);
afirmar(p.onde === null && p.motivo.includes("opt-in") && chamadas.length === 0, "escrita sem o repo na lista não publica, e diz por quê");
p = C.publicarComentario(C.listar(db, alvo), "dono/outro#7", entrada({ permitidos: ["dono/app"] }), comentar);
afirmar(p.onde === null && chamadas.length === 0, "repo fora do opt-in não publica");
p = C.publicarComentario(C.listar(db, alvo), "feature-x", entrada({ permitidos: ["dono/app"] }), comentar);
afirmar(p.onde === null && chamadas.length === 0, "escopo que não é card não publica");
p = C.publicarComentario(C.listar(db, alvo), "dono/app#7", entrada({ permitidos: ["dono/app"] }), comentar);
afirmar(p.onde === "dono/app#7" && chamadas.length === 1 && chamadas[0].n === "7", "com o opt-in publica no card");
afirmar(chamadas[0].corpo.startsWith("<!-- gm:criterios -->") && chamadas[0].corpo.includes("(pulado)"), "o corpo leva o marcador e o estado");
afirmar(!chamadas[0].corpo.includes("a.png"), "o corpo não leva o caminho da evidência");
p = C.publicarComentario(C.listar(db, alvo), "dono/app#7", entrada({ permitidos: ["dono/app"] }), () => {
  throw new Error("rede caiu");
});
afirmar(p.onde === null && p.motivo.includes("rede caiu"), "falha do gh vira motivo, não exceção");

db.close();
rmSync(tmp, { recursive: true, force: true });
console.log(falhas === 0 ? "\nOK" : `\n${falhas} falha(s)`);
process.exit(falhas === 0 ? 0 : 1);
