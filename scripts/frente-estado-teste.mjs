#!/usr/bin/env node
// Testa skills/_esteira/lib/frente-estado.mjs (#113 F4a). Sem rede nem cota. Uso: node scripts/frente-estado-teste.mjs
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const raiz = join(dirname(fileURLToPath(import.meta.url)), "..");
const E = await import(pathToFileURL(join(raiz, "plugins", "gm", "skills", "_esteira", "lib", "frente-estado.mjs")).href);
let falhas = 0;
const afirmar = (ok, msg) => {
  console.log(`  ${ok ? "ok  " : "FALHA"} ${msg}`);
  if (!ok) falhas++;
};
const dir = mkdtempSync(join(tmpdir(), "frente-estado-"));
const lerDisco = () => JSON.parse(readFileSync(join(dir, "estado.json"), "utf8"));

console.log("orçamento");
let est = { versao: 2, unidades: [], orcamento: { teto: 40, reservado: 0, motivos: [] } };
E.salvarEstado(dir, est);
let r;
for (let i = 1; i <= 40; i++) {
  r = E.reservarOrcamentoGravando(dir, est, `tentativa ${i}`);
  if (!r.ok) break;
}
afirmar(r.ok && r.reservado === 40, "40 reservas cabem no teto 40");
afirmar(lerDisco().orcamento.reservado === 40, "a reserva está no disco");
r = E.reservarOrcamentoGravando(dir, est, "tentativa 41");
afirmar(!r.ok && r.parada.caso === "d" && /40 de 40/.test(r.parada.motivo), "a 41ª estoura com caso=d e motivo");
afirmar(lerDisco().orcamento.reservado === 40, "estouro não consome nada");
const reiniciado = E.carregarEstado(dir);
afirmar(reiniciado.orcamento.reservado === 40 && !E.reservarOrcamento(reiniciado, "x").ok, "reiniciar (reler do disco) não zera a contagem");

console.log("reserva antes do disparo");
const est2 = { versao: 2, unidades: [], orcamento: { teto: 3, reservado: 0, motivos: [] } };
E.salvarEstado(dir, est2);
let visto = null;
const disparo = () => { visto = lerDisco().orcamento.reservado; };
E.reservarOrcamentoGravando(dir, est2, "papel"); disparo();
afirmar(visto === 1, "no momento do disparo o disco já guarda a reserva");

console.log("intenção e PID");
const u = { card: 1, sessoes: [] };
E.registrarIntencao(u, { id: "1-dev-1", estacao: "implementar", prompt: "p" });
afirmar(u.sessoes[0].pid === null && u.sessoes[0].intencao > 0, "intenção sem PID antes do lançamento");
E.registrarPid(u, "1-dev-1", 4242);
afirmar(u.sessoes[0].pid === 4242, "PID gravado depois");
let lancou = false;
try { E.registrarPid(u, "nao-existe", 1); } catch { lancou = true; }
afirmar(lancou, "PID de sessão desconhecida é erro");

console.log("reconciliação");
const vivos = new Set([20]);
const saidas = new Set(["c"]);
const op = { pidVivo: (p) => vivos.has(p), temSaida: (s) => saidas.has(s.id) };
const sess = [
  { id: "a", pid: null, fim: null },
  { id: "b", pid: 20, fim: null },
  { id: "c", pid: 30, fim: null },
  { id: "d", pid: 40, fim: null },
  { id: "e", pid: 50, fim: 1 },
];
const cls = Object.fromEntries(sess.map((s) => [s.id, E.classificarSessao(s, op)]));
afirmar(cls.a === "intencao-sem-pid", "intenção sem PID");
afirmar(cls.b === "viva", "PID vivo");
afirmar(cls.c === "morta-com-saida", "PID morto com saída");
afirmar(cls.d === "perdida", "PID morto sem saída");
afirmar(cls.e === "encerrada", "sessão com fim");
const rec = E.reconciliar({ unidades: [{ card: 1, sessoes: sess }] }, op);
afirmar(rec.length === 4 && rec.every((x) => x.unidade.card === 1 && x.sessao && x.classe !== "encerrada"), "reconciliar lista só as abertas, com unidade e classe");

console.log("versões");
const v1 = { versao: 1, card: "o/r#1", paralelo: 3, extra: "fica", unidades: [{ card: 1, sessoes: [{ id: "x" }, { id: "y" }] }] };
writeFileSync(join(dir, "estado.json"), JSON.stringify(v1));
const m = E.carregarEstado(dir, { orcamento: 40 });
afirmar(m.versao === 2 && m.extra === "fica" && m.paralelo === 3 && m.unidades[0].sessoes.length === 2, "v1 lido sem perder nada");
afirmar(m.orcamento.teto === 40 && m.orcamento.reservado === 2, "v1 ganha orçamento com as sessões já abertas contadas");
writeFileSync(join(dir, "estado.json"), JSON.stringify({ versao: 9 }));
let erro = "";
try { E.carregarEstado(dir); } catch (e) { erro = e.message; }
afirmar(/versão de estado desconhecida: 9/.test(erro), "versão desconhecida continua erro");
afirmar(E.carregarEstado(join(dir, "nada")) === null, "sem estado devolve null");
afirmar(!existsSync(join(dir, "estado.json.tmp-" + process.pid)), "sem temporário sobrando");

console.log("estorno, gasto, início do PID e modo");
{
  const e = { orcamento: { teto: 2, reservado: 2, motivos: ["a", "b"] } };
  E.devolverOrcamento(e, "b sem vaga");
  afirmar(e.orcamento.reservado === 1 && e.orcamento.motivos.at(-1) === "estorno: b sem vaga", "estorno devolve 1 unidade e diz por quê");
  E.devolverOrcamento({ orcamento: { teto: 1, reservado: 0, motivos: [] } }, "x");
  E.registrarGasto(e, "fallback");
  E.registrarGasto(e, "fallback 2");
  afirmar(e.orcamento.reservado === 3, "gasto já feito conta mesmo acima do teto");
  const u = { sessoes: [] };
  E.registrarIntencao(u, { id: "s1", estacao: "ship" });
  E.registrarPid(u, "s1", 4242, "999");
  afirmar(u.sessoes[0].pidInicio === "999", "o início do processo vai junto do PID");
  const vistos = [];
  E.classificarSessao(u.sessoes[0], { pidVivo: (p, i) => (vistos.push([p, i]), true) });
  afirmar(vistos[0][0] === 4242 && vistos[0][1] === "999", "classificar passa o início ao pidVivo (PID reaproveitado não passa por vivo)");
  E.salvarEstado(dir, { versao: 2 });
  afirmar((statSync(join(dir, "estado.json")).mode & 0o777) === 0o600, "estado.json só para o dono (0600)");
}

rmSync(dir, { recursive: true, force: true });
console.log(falhas ? `\n${falhas} falha(s)` : "\ntudo ok");
process.exit(falhas ? 1 : 0);
