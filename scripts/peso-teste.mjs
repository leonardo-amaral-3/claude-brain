#!/usr/bin/env node
// Testa peso/regua.mjs (card #96) sem rede e sem framework (padrão de gm-release-trem-teste.mjs).
// Os cenários puros (escala e dimensões, previsto pela spec, patch, card da PR, crédito, semana, erros do
// arquivo de regras) e os de peso/github.mjs contra o `gh` falso (scripts/peso-gh-falso.mjs): busca, janelas,
// paginação e repetição; e os de ponta a ponta do `peso.mjs calcular` (por spawnSync, com o mesmo `gh` falso).
// Tudo inventado (`loja`, `motor-a`, `pessoa-alfa`). Nada fora de tmpdir().
// Uso: node scripts/peso-teste.mjs
// Sai 0 se todos os cenários passam, 1 se algum falha.
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  ErroDeUso,
  arquivosDaSpec,
  cardDaPr,
  carregarRegras,
  dimensoes,
  dividirCredito,
  escala,
  linhasAntigas,
  pesoDe,
  primeiraVersao,
  refDaSpec,
  semanaDe,
} from "../peso/regua.mjs";
import * as gh from "../peso/github.mjs";

const aqui = dirname(fileURLToPath(import.meta.url));
const exemploTexto = readFileSync(join(aqui, "..", "peso", "regras-exemplo.json"), "utf8");

let falhas = 0;
function afirmar(ok, msg) {
  console.log(`  ${ok ? "ok  " : "FALHA"} ${msg}`);
  if (!ok) falhas++;
}
const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// Roda `fn` e confere que levantou ErroDeUso (código 2) com `trecho` e sem nenhum de `ausentes`.
function erroDeUso(fn, trecho, ausentes, msg) {
  try {
    fn();
  } catch (e) {
    const ok = e instanceof ErroDeUso && e.codigo === 2 && e.message.includes(trecho) && ausentes.every((a) => !e.message.includes(a));
    afirmar(ok, `${msg} (${e.message})`);
    return;
  }
  afirmar(false, `${msg} (não levantou)`);
}

const raiz = mkdtempSync(join(tmpdir(), "peso-teste-"));

// Shim `gh` à frente do PATH: roda o gh falso, que lê o mundo de PESO_FALSO_DIR.
const pastaGh = join(raiz, "bin");
const pastaMundo = join(raiz, "mundo");
mkdirSync(pastaGh);
mkdirSync(pastaMundo);
writeFileSync(join(pastaGh, "gh"), `#!/bin/sh\nexec node "${join(aqui, "peso-gh-falso.mjs")}" "$@"\n`);
chmodSync(join(pastaGh, "gh"), 0o755);
process.env.PATH = `${pastaGh}:${process.env.PATH}`;
process.env.PESO_FALSO_DIR = pastaMundo;
process.env.PESO_ESPERA_MS = "0";
process.env.PESO_PAUSA_ESCRITA_MS = "0";

const arqMundo = join(pastaMundo, "mundo.json");
const arqLog = join(pastaMundo, "gh-chamadas.log");
// Zera log e contagem de falhas e grava o mundo (dono e Project padrão, mesclados com `extra`).
function mundo(extra = {}) {
  rmSync(arqLog, { force: true });
  for (const f of readdirSync(pastaMundo)) if (/^(falha|lat)-/.test(f)) rmSync(join(pastaMundo, f), { force: true });
  const base = {
    dono: { login: "org-z", tipo: "Organization" },
    projeto: { number: 7, id: "P_1", campos: [], itens: [] },
    prs: [], comentarios: {}, compare: {}, blame: {}, referencias: {}, contagemForcada: {}, falhas: [],
  };
  writeFileSync(arqMundo, JSON.stringify({ ...base, ...extra }));
}
const log = () => {
  try {
    return readFileSync(arqLog, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
  } catch {
    return [];
  }
};
const chamadas = (op) => log().filter((c) => c.operacao === op);
const umaPr = (numero, mergedAt, extra = {}) => ({
  repo: "loja", owner: "org-z", number: numero, author: "pessoa-alfa", body: "", mergedAt,
  baseRefName: "dev", headRefName: `feat/${numero}-x`, baseRefOid: "aaa", headRefOid: "bbb",
  files: [{ path: "web/a.js", changeType: "MODIFIED" }], ...extra,
});
async function erroGh(fn, trecho, ausentes, msg) {
  try {
    await fn();
  } catch (e) {
    afirmar(e instanceof ErroDeUso && e.codigo === 2 && e.message.includes(trecho) && ausentes.every((a) => !e.message.includes(a)), `${msg} (${e.message.split("\n")[0]})`);
    return e;
  }
  afirmar(false, `${msg} (não levantou)`);
}
const busca = (desde, ate) => gh.buscarPrs({ dono: "org-z", tipo: "Organization", desde, ate });

try {
  const regras = carregarRegras(exemploTexto);
  const f = (repo, caminho, tipo = "MODIFIED") => ({ repo, caminho, tipo });
  const dim = (arquivos) => dimensoes(arquivos, regras);

  console.log("R2 — escala e dimensões");
  afirmar(igual([0, 1, 2, 3, 4, 5, 6, 7, 8].map(escala), [1, 1, 2, 3, 3, 5, 5, 8, 8]), "escala(0..8) = 1,1,2,3,3,5,5,8,8");
  afirmar(
    igual(dim([f("loja", "web/a.js"), f("loja", "api/b.js"), f("loja", "db/c.sql")]), { superficie: 2, regra: 0, dados: 0, risco: 0 }),
    "três camadas → superfície 2",
  );
  afirmar(dim([f("loja", "web/a.js"), f("outra", "web/b.js")]).superficie === 2, "dois repos → superfície 2");
  afirmar(dim([f("loja", "web/a.js"), f("loja", "api/b.js")]).superficie === 1, "duas camadas → superfície 1");
  afirmar(dim([f("loja", "web/a.js"), f("loja", "web/b.js")]).superficie === 0, "uma camada → superfície 0");
  afirmar(dim([f("motor-a", "src/x.js")]).regra === 1, "regra de negócio modificada → 1");
  afirmar(dim([f("motor-a", "src/x.js", "ADDED")]).regra === 2, "regra de negócio nova → 2");
  afirmar(dim([f("loja", "src/regras/a.js", "ADDED")]).regra === 2, "regra por caminho → 2");
  afirmar(dim([f("loja", "web/regras/a.js")]).regra === 0, "exceto do casador tira da regra");
  afirmar(dim([f("loja", "db/migrations/001.sql")]).dados === 2, "migração → dados 2");
  afirmar(dim([f("loja", "api/consulta.js")]).dados === 1, "leitura de dado → dados 1");
  afirmar(igual(dim([f("loja", "api/pagamento.js")]), { superficie: 0, regra: 0, dados: 0, risco: 1 }), "risco sem dados → 1");
  afirmar(dim([f("loja", "db/migrations/001.sql"), f("loja", "api/pagamento.js")]).risco === 2, "risco com migração → 2");
  afirmar(dim([f("loja", "tests/a.js"), f("loja", "README.md"), f("loja", "package-lock.json")]).risco === 0, "ignorados não contam");
  afirmar(igual(pesoDe([f("loja", "tests/a.js"), f("loja", "x.test.js")], regras), { dimensoes: { superficie: 0, regra: 0, dados: 0, risco: 0 }, soma: 0, peso: 1 }), "tudo ignorado → soma 0, peso 1");
  afirmar(igual(pesoDe([], regras), { dimensoes: { superficie: 0, regra: 0, dados: 0, risco: 0 }, soma: 0, peso: 1 }), "lista vazia → peso 1");
  afirmar(pesoDe([f("motor-a", "src/novo.js", "ADDED")], regras).soma === 3 && pesoDe([f("motor-a", "src/novo.js", "ADDED")], regras).peso === 3, "motor-a novo: regra 2 + risco 1 → soma 3, peso 3");
  afirmar(dim([f("motor-a", "utils/h.js")]).regra === 0, "exceto utils tira motor-a da regra");

  console.log("R4 — arquivosDaSpec");
  const specTabela = [
    "# Spec",
    "## Execution",
    "- Repo: `org/loja` (working dir `claude-brain/`)",
    "- Base branch: `dev`",
    "## File Change Summary",
    "",
    "| `README.md` | Mudança |",
    "|---|---|",
    "| `web/a.js`, `web/b.js` | **novo** — telas |",
    "| `api/c.js:10-20` | ajuste |",
    "| `api/c.js` | **novo** |",
    "| sem crase | texto |",
    "",
    "## Outra seção",
    "| `fora/d.js` | novo |",
  ].join("\n");
  afirmar(
    igual(arquivosDaSpec(specTabela, "card-repo"), [f("loja", "web/a.js", "ADDED"), f("loja", "web/b.js", "ADDED"), f("loja", "api/c.js", "ADDED")]),
    "tabela: célula com 2 caminhos, novo, sufixo de linha, duplicado com ADDED vencendo, cabeçalho e outra seção fora",
  );
  const specLista = [
    "## File Change Summary",
    "- `peso/x.mjs` — novo",
    "- `docs/y.md` e `docs/z.md` - removido",
    "- `a.js`, `b.js`",
    "- `src/m.js` – muda",
  ].join("\n");
  afirmar(
    igual(arquivosDaSpec(specLista, "loja"), [f("loja", "peso/x.mjs", "ADDED"), f("loja", "docs/y.md", "DELETED"), f("loja", "docs/z.md", "DELETED"), f("loja", "a.js"), f("loja", "src/m.js")]),
    "lista: corte em ' — ', ' - ' e ' – '; sem corte só o primeiro trecho; repo do card sem Execution",
  );
  const specDoisRepos = ["## Execution", "- Repo: `org/motor-a` e `org/motor-b`", "## File Change Summary", "| `motor-b/src/x.js` | novo |", "| `src/y.js` | m |"].join("\n");
  afirmar(igual(arquivosDaSpec(specDoisRepos, "x"), [f("motor-b", "src/x.js", "ADDED"), f("motor-a", "src/y.js")]), "2 repos: primeiro segmento escolhe o repo, senão o primeiro");
  const specSoWorkingDir = ["## Execution", "- Repo: `claude-brain/`", "## File Change Summary", "| `a/b.js` | m |"].join("\n");
  afirmar(igual(arquivosDaSpec(specSoWorkingDir, "do-card"), [f("do-card", "a/b.js")]), "`claude-brain/` na linha Repo não vira repo");
  afirmar(igual(arquivosDaSpec("## File Change Summary\n\nnada\n", "x"), []) && igual(arquivosDaSpec("sem seção", "x"), []), "sem caminho → []");

  console.log("R4 — primeiraVersao");
  afirmar(primeiraVersao({ body: "atual", createdAt: "2026-01-01T00:00:00Z", lastEditedAt: null }) === "atual", "nunca editado → o body");
  const editado = { body: "atual", createdAt: "2026-01-01T00:00:00Z", lastEditedAt: "2026-01-05T00:00:00Z" };
  const edicoes = [
    { editedAt: "2026-01-05T00:00:00Z", deletedAt: null, diff: "meio" },
    { editedAt: "2026-01-01T00:00:00Z", deletedAt: null, diff: "primeira" },
  ];
  afirmar(primeiraVersao({ ...editado, edicoes }) === "primeira", "editado → o diff do nó com editedAt = createdAt");
  afirmar(primeiraVersao({ ...editado, edicoes: null }) === null && primeiraVersao(editado) === null, "editado sem histórico → null");
  afirmar(primeiraVersao({ ...editado, edicoes: [{ ...edicoes[1], deletedAt: "2026-01-06T00:00:00Z" }] }) === null, "nó apagado → null");
  afirmar(primeiraVersao({ ...editado, edicoes: [{ ...edicoes[1], diff: "" }] }) === null, "diff vazio → null");

  console.log("R5 — dividirCredito");
  const prAlfa = { arquivos: [f("loja", "web/a.js"), f("loja", "api/b.js"), f("loja", "db/c.sql"), f("loja", "api/consulta.js")], autor: "pessoa-alfa" }; // superfície 2 + dados 1 = 3
  const prBeta = { arquivos: [f("loja", "api/consulta.js")], autor: "pessoa-beta" }; // soma 1
  const partes = dividirCredito(3, [prAlfa, prBeta], regras);
  afirmar(igual(partes.map((p) => p.k), [4, 2]) && igual(partes.map((p) => p.parte), [2, 1]), "soma 3 e 1, oficial 3 → partes 2 e 1");
  afirmar(partes[0].pr === prAlfa && partes[1].pr === prBeta, "cada parte aponta a sua PR");
  afirmar(igual(dividirCredito(5, [{ arquivos: [f("loja", "tests/a.js")] }], regras).map((p) => p.parte), [5]), "PR só de ignorados tem k=1 e leva tudo sozinha");
  afirmar(igual(dividirCredito(5, [], regras), []), "sem PR → sem partes");

  console.log("R6 — linhasAntigas");
  const patch = ["@@ -3,4 +3,4 @@ ctx", " a", "-b", "+B", " c", " d", "@@ -10,3 +10,3 @@", " e", "-f", "-g", "\\ No newline at end of file", "+G"].join("\n");
  afirmar(igual(linhasAntigas(patch), [4, 11, 12]), "2 hunks: `-` registra e avança, `+` não avança, `\\` é pulado");
  afirmar(igual(linhasAntigas("@@ -1 +1,2 @@\n x\n+y\n+z"), []), "só adições → nenhuma linha antiga");
  afirmar(igual(linhasAntigas("@@ -7 +0,0 @@\n-- tracejado"), [7]), "linha apagada que começa com `-` conta");

  console.log("card da PR");
  const pr = (body, headRefName = "x", extra = {}) => ({ number: 5, body, headRefName, repo: "loja", owner: "org-z", ...extra });
  const chave = (p) => cardDaPr(p, "dono-padrao").chave;
  afirmar(chave(pr("**Card:** #7")) === "org-z/loja#7", "`**Card:** #7` liga ao repo e dono da PR");
  afirmar(chave(pr("Card: #7")) === "org-z/loja#7", "`Card: #7`");
  afirmar(chave(pr("Card: motor-a#7")) === "org-z/motor-a#7", "`Card: motor-a#7` troca o repo");
  afirmar(chave(pr("Card: Org-Y/Motor-A#7")) === "org-y/motor-a#7", "`Card: org/repo#7`, chave em minúsculas");
  afirmar(chave(pr("Card: https://github.com/org-y/loja/issues/7")) === "org-y/loja#7", "forma URL");
  afirmar(cardDaPr(pr("discard #7"), "d").avulso === true && cardDaPr(pr("scorecard #7"), "d").avulso === true, "`discard #7` e `scorecard #7` não ligam");
  afirmar(chave(pr("sem nada", "feat/7-x")) === "org-z/loja#7", "branch `feat/7-x` liga ao mesmo card");
  afirmar(chave(pr("Card: #9", "feat/7-x")) === "org-z/loja#9", "o corpo vence a branch");
  const avulsa = cardDaPr(pr("sem nada", "ajuste"), "d");
  afirmar(avulsa.avulso && avulsa.chave === "org-z/loja!pr5", "sem corpo nem branch numerada → avulso `dono/repo!prN`");
  afirmar(cardDaPr({ number: 1, body: "Card: #3", repository: { name: "Loja", owner: { login: "Org-Z" } } }, "d").chave === "org-z/loja#3", "aceita `repository{name owner{login}}` do GraphQL");

  const mexe = (fn) => JSON.stringify(fn(JSON.parse(exemploTexto)));

  console.log("card entre repos — cardDaPr");
  const mapa = new Map([["satelite-a", "loja"]]);
  const sat = (body, headRefName = "x") => ({ number: 5, body, headRefName, repo: "satelite-a", owner: "org-z" });
  const ent = (p, m = mapa) => cardDaPr(p, "d", m);
  afirmar(ent(sat("Card: #7")).chave === "org-z/loja#7" && ent(sat("Card: #7")).traduzido === true, "`Card: #7` de satelite-a → org-z/loja#7, traduzido");
  afirmar(ent(sat("**Card:** #7")).chave === "org-z/loja#7", "`**Card:** #7` também");
  afirmar(ent(sat("sem card", "fix/7-x")).chave === "org-z/loja#7" && ent(sat("sem card", "fix/7-x")).traduzido, "branch `fix/7-x` → org-z/loja#7");
  afirmar(["Card: satelite-a#7", "Card: org-z/satelite-a#7", "Card: https://github.com/org-z/satelite-a/issues/7"].every((b) => ent(sat(b)).chave === "org-z/satelite-a#7" && ent(sat(b)).traduzido === false), "repo explícito (curto, dono/repo, link) nunca é reescrito");
  afirmar(cardDaPr({ ...sat("Card: #7"), repo: "motor-a" }, "d", mapa).chave === "org-z/motor-a#7" && !cardDaPr({ ...sat("Card: #7"), repo: "motor-a" }, "d", mapa).traduzido, "repo sem entrada continua com o repo da PR");
  afirmar(ent(sat("sem nada", "ajuste")).chave === "org-z/satelite-a!pr5" && ent(sat("sem nada", "ajuste")).traduzido === false, "avulsa continua com o repo da PR");
  afirmar(cardDaPr(sat("Card: #7"), "d").chave === "org-z/satelite-a#7", "sem o terceiro argumento → comportamento de hoje");
  afirmar(ent(sat("Card: #7"), new Map([["satelite-a", "satelite-a"]])).traduzido === false, "mapa identidade liga igual e não traduz");
  afirmar(cardDaPr({ number: 1, body: "Card: #3", repository: { name: "Satelite-A", owner: { login: "Org-Z" } } }, "d", mapa).chave === "org-z/loja#3", "repo da PR em maiúsculas casa com a chave do mapa");

  console.log("regras — repoDosCards");
  const com = (v) => carregarRegras(mexe((r) => ({ ...r, repoDosCards: v })));
  afirmar(carregarRegras(mexe((r) => ({ ...r, repoDosCards: undefined }))).repoDosCards.size === 0, "ausente → Map vazio");
  const mapaCarregado = com({ "Satelite-A": "Loja" }).repoDosCards;
  afirmar(mapaCarregado instanceof Map && mapaCarregado.get("satelite-a") === "Loja", "chave em minúsculas, valor como veio");
  afirmar(carregarRegras(exemploTexto).repoDosCards.get("satelite-a") === "loja", "o exemplo declara a chave");
  const msg = "regras: repoDosCards:";
  erroDeUso(() => com(["segredo-x"]), msg, ["segredo-x"], "lista");
  erroDeUso(() => com(null), msg, [], "null");
  erroDeUso(() => com({ "segredo-x": 3 }), msg, ["segredo-x"], "valor número");
  erroDeUso(() => com({ "segredo x": "loja" }), msg, ["segredo"], "nome com espaço na chave");
  erroDeUso(() => com({ a: "segredo x" }), msg, ["segredo"], "nome com espaço no valor");
  erroDeUso(() => com({ "Satelite-A": "loja", "satelite-a": "loja" }), msg, ["satelite"], "chaves que só diferem em caixa");
  afirmar(cardDaPr(sat("Card: #7"), "d", com({ loja: "loja" }).repoDosCards).traduzido === false, "mapa identidade carregado não traduz");

  console.log("refDaSpec");
  const dono = { owner: "org-z", repo: "loja", numero: 79 };
  const refLink = refDaSpec("<!-- gm:spec-ref -->\n**Spec:** https://github.com/org-z/loja/issues/30#issuecomment-1 (#78)", dono);
  afirmar(refLink?.chave === "org-z/loja#30" && refLink.numero === 30, "link com #issuecomment → o card do link (vence o #n)");
  afirmar(refDaSpec("Spec: #30", dono)?.chave === "org-z/loja#30", "`#30` → mesmo dono e repo");
  const outro = refDaSpec("Spec: outro#30", dono);
  afirmar(outro?.chave === "org-z/outro#30" && outro.repo === "outro", "`outro#30` → repo `outro`");
  afirmar(refDaSpec("Spec: Org-Y/Outro#30", dono)?.chave === "org-y/outro#30", "`dono/repo#30`");
  afirmar(refDaSpec("https://github.com/org-z/loja/issues/79#issuecomment-2", dono) === null, "link para o próprio card → null");
  afirmar(refDaSpec("Spec: #79", dono) === null, "`#79` do próprio card → null");
  afirmar(refDaSpec("sem referência", dono) === null && refDaSpec("", dono) === null, "sem referência → null");

  console.log("semanaDe");
  afirmar(semanaDe("2026-11-30T10:00:00Z") === "2026-11-30", "segunda → ela mesma");
  afirmar(semanaDe("2026-11-29T23:59:59Z") === "2026-11-23", "domingo → segunda anterior");
  afirmar(semanaDe("2026-12-02") === "2026-11-30", "quarta → segunda, aceita só a data");
  afirmar(semanaDe("2026-12-01T00:00:00Z") === "2026-11-30", "terça 00:00Z");

  console.log("regras — erros");
  erroDeUso(() => carregarRegras('{"motor-segredo"'), "JSON inválido", ["motor-segredo"], "JSON quebrado não ecoa o trecho");
  erroDeUso(() => carregarRegras(mexe((r) => ({ ...r, camadas: [{ nome: "x", caminho: "[motor-segredo" }] }))), "camadas[0].caminho", ["motor-segredo"], "regex inválida cita o caminho da chave, não o valor");
  erroDeUso(() => carregarRegras(mexe((r) => ({ ...r, ignorar: ["ok", "(segredo"] }))), "ignorar[1]", ["segredo"], "regex inválida em lista cita o índice");
  erroDeUso(() => carregarRegras(mexe((r) => ({ ...r, camadas: [{ nome: "x" }] }))), "camadas[0]", [], "camada sem casador");
  erroDeUso(() => carregarRegras(mexe((r) => ({ ...r, risco: [{ exceto: "a" }] }))), "risco[0]", [], "casador sem repos nem caminho");
  erroDeUso(() => carregarRegras(mexe((r) => ({ ...r, motor_segredo: 1 }))), "chave desconhecida: motor_segredo", [], "chave desconhecida no topo");
  erroDeUso(() => carregarRegras(mexe((r) => ({ ...r, versao: 2 }))), "versao", [], "versão diferente de 1");
  erroDeUso(() => carregarRegras(mexe((r) => ({ ...r, ignorar: undefined }))), "ignorar", [], "ignorar é obrigatória");
  erroDeUso(() => carregarRegras("[]"), "raiz", [], "raiz que não é objeto");
  afirmar(carregarRegras(mexe((r) => ({ ...r, prs: undefined }))).prs.ignorarBots === true, "prs ausente → ignorarBots padrão true");

  console.log("busca — github.mjs contra o gh falso");
  mundo({ prs: [umaPr(1, "2026-11-02T00:00:00Z"), umaPr(2, "2026-11-04T23:59:59Z", { author: null }), umaPr(3, "2026-11-04T12:00:00Z", { owner: "outra-org" })] });
  let r = await busca("2026-11-02", "2026-11-04");
  afirmar(r.prs.length === 2, "PR em `desde`T00:00:00Z e em `ate`T23:59:59Z contam; PR de outro dono não");
  afirmar(r.prs.find((p) => p.number === 2).autor === "ghost" && r.prs.find((p) => p.number === 1).autor === "pessoa-alfa", "autor nulo → ghost");
  afirmar(igual(r.prs[0].arquivos, [{ repo: "loja", caminho: "web/a.js", tipo: "MODIFIED" }]), "arquivos normalizados com o repo da PR");
  afirmar(chamadas("PesoBusca").length === 1 && chamadas("PesoBusca")[0].variaveis.q === "org:org-z is:pr is:merged merged:2026-11-02T00:00:00Z..2026-11-04T23:59:59Z", "uma janela, qualificador `org:` e horas UTC");
  afirmar((await gh.dono("org-z")) === "Organization", "PesoDono devolve o tipo");

  mundo({ dono: { login: "pessoa-gama", tipo: "User" }, prs: [umaPr(1, "2026-11-02T10:00:00Z", { owner: "pessoa-gama" })] });
  r = await gh.buscarPrs({ dono: "pessoa-gama", tipo: "User", desde: "2026-11-02", ate: "2026-11-02" });
  afirmar(r.prs.length === 1 && chamadas("PesoBusca")[0].variaveis.q.startsWith("user:pessoa-gama "), "dono usuário → qualificador `user:`");

  mundo({ prs: [umaPr(1, "2026-11-02T10:00:00Z"), umaPr(2, "2026-11-20T10:00:00Z"), umaPr(3, "2026-10-30T10:00:00Z")], buscaSolta: true });
  r = await busca("2026-11-01", "2026-11-10");
  afirmar(igual(r.prs.map((p) => p.number), [1]), "busca solta: `mergedAt` fora de [desde, ate] é descartada pela defesa e a repetida entra uma vez");
  afirmar(r.janelas === 2 && chamadas("PesoBusca").length === 2, "10 dias → janelas de 7 + 3");

  mundo({ prs: Array.from({ length: 60 }, (_, i) => umaPr(i + 1, "2026-11-03T10:00:00Z")) });
  r = await busca("2026-11-03", "2026-11-03");
  afirmar(r.prs.length === 60 && chamadas("PesoBusca").length === 2 && chamadas("PesoBusca")[1].variaveis.cursor === "50", "mais de 50 PRs → segunda página pelo cursor");

  mundo({ prs: [umaPr(1, "2026-11-03T10:00:00Z", { files: Array.from({ length: 130 }, (_, i) => ({ path: `web/f${i}.js`, changeType: "ADDED" })) })] });
  r = await busca("2026-11-03", "2026-11-03");
  afirmar(r.prs[0].arquivos.length === 130 && chamadas("PesoArquivos").length === 1 && chamadas("PesoArquivos")[0].variaveis.cursor === "100", "files.hasNextPage → PesoArquivos e os 130 arquivos contam");

  const prsDaSemana = [umaPr(1, "2026-11-02T10:00:00Z"), umaPr(2, "2026-11-04T10:00:00Z"), umaPr(3, "2026-11-08T10:00:00Z")];
  mundo({ prs: prsDaSemana });
  const semForcar = await busca("2026-11-02", "2026-11-08");
  mundo({ prs: prsDaSemana, contagemForcada: { "2026-11-04": 1500 } });
  r = await busca("2026-11-02", "2026-11-08");
  const qs = chamadas("PesoBusca").map((c) => c.variaveis.q);
  afirmar(qs.length > 1 && new Set(qs).size === qs.length && qs.slice(1).every((q) => q.length === qs[0].length), "1500 num dia de uma janela de 7 → janela partida, em intervalos menores");
  afirmar(igual(r.prs.map((p) => p.number), semForcar.prs.map((p) => p.number)) && r.prs.length === 3, "o resultado da janela partida é igual ao sem forçar");
  mundo({ prs: prsDaSemana, contagemForcada: { "2026-11-04!": 1500 } });
  await erroGh(() => busca("2026-11-04", "2026-11-04"), "mais de 1000 PRs num dia", [], "1500 numa janela de 1 dia → código 2");

  console.log("gh — repetição, mensagem de falha e erros de leitura");
  mundo({ falhas: [{ operacao: "PesoDono", vezes: 1, stderr: "gh: API rate limit exceeded" }] });
  afirmar((await gh.dono("org-z")) === "Organization" && chamadas("PesoDono").length === 2, "`rate limit` 1 vez → passa na segunda tentativa");
  mundo({ falhas: [{ operacao: "PesoDono", vezes: 99, stderr: "HTTP 503 motor-segredo" }] });
  let e = await erroGh(() => gh.dono("org-z"), "peso: gh falhou (código 1) em PesoDono", ["motor-segredo"], "falha transitória persistente → código 2 sem o stderr");
  afirmar(chamadas("PesoDono").length === 4, "1 chamada + 3 repetições");
  gh.definirDetalhe(true);
  e = await erroGh(() => gh.dono("org-z"), "motor-segredo", [], "com detalhe o stderr do gh entra na mensagem");
  gh.definirDetalhe(false);
  mundo({ falhas: [{ operacao: "PesoDono", vezes: 1, stderr: "motor-segredo: boom" }] });
  await erroGh(() => gh.dono("org-z"), "em PesoDono", ["motor-segredo"], "falha não transitória → código 2 na hora, sem stderr");
  afirmar(chamadas("PesoDono").length === 1, "falha não transitória não repete");
  mundo();
  await erroGh(() => gh.dono("nao-existe"), "dono não encontrado", [], "dono inexistente → código 2");
  await erroGh(() => gh.projeto("org-z", "Organization", 99), "Project não encontrado", [], "Project inexistente → código 2");

  console.log("Project, itens, comentários, compare e blame — github.mjs");
  mundo({
    projeto: {
      number: 7, id: "P_1",
      campos: [{ id: "F_tipo", name: "Tipo", dataType: "SINGLE_SELECT" }, { id: "F_peso", name: "Peso", dataType: "NUMBER" }],
      itens: [
        { id: "I_1", card: "org-z/loja#4242", tipo: "Bug", valores: { Peso: 3 } },
        { id: "I_2", card: "org-z/loja#5", tipo: null, valores: {} },
        { id: "I_3", card: null },
      ],
    },
  });
  const proj = await gh.projeto("org-z", "Organization", 7);
  afirmar(proj.id === "P_1" && proj.campos.length === 2, "PesoProjeto devolve id e campos");
  const { lista } = await gh.itens(proj.id, "Tipo");
  afirmar(lista.length === 2 && lista[0].card === "org-z/loja#4242" && lista[0].tipo === "Bug" && lista[0].peso === 3 && lista[0].previsto === null, "PesoItens: card em minúsculas, tipo, valores vazios como null, item sem Issue ignorado");
  const campo = await gh.criarCampo(proj.id, "Peso entregue");
  await gh.gravar(proj.id, "I_2", campo.id, 2.5);
  const depois = JSON.parse(readFileSync(arqMundo, "utf8"));
  afirmar(campo.dataType === "NUMBER" && depois.projeto.itens[1].valores["Peso entregue"] === 2.5, "criarCampo e gravar (número fracionário por -F) alteram o mundo");

  const ed = [{ editedAt: "2026-11-05T00:00:00Z", deletedAt: null, diff: "atual" }, { editedAt: "2026-11-01T00:00:00Z", deletedAt: null, diff: "primeira" }];
  mundo({
    comentarios: {
      "org-z/loja#4242": [
        { id: "C_1", body: "<!-- gm:spec -->\natual", createdAt: "2026-11-01T00:00:00Z", lastEditedAt: "2026-11-05T00:00:00Z", edicoes: ed },
        { id: "C_2", body: "oi", createdAt: "2026-11-02T00:00:00Z", lastEditedAt: null, edicoes: null },
      ],
    },
  });
  const cs = await gh.comentarios("org-z", "loja", 4242);
  afirmar(cs.length === 2 && cs[0].lastEditedAt === "2026-11-05T00:00:00Z" && cs[1].lastEditedAt === null && (await gh.comentarios("org-z", "loja", 1)).length === 0, "PesoComentarios");
  const ed1 = await gh.edicoes("C_1");
  afirmar(ed1.length === 2 && ed1[1].diff === "primeira" && (await gh.edicoes("C_2")) === null, "PesoEdicoes devolve a lista, ou null quando o histórico não vem");

  const antiga = umaPr(8, "2026-10-01T00:00:00Z", { body: "Card: #4242" });
  mundo({ prs: [antiga], referencias: { "org-z/loja#4242": [8, umaPr(9, null)] } });
  const refs = await gh.referencias("org-z", "loja", 4242);
  afirmar(refs.length === 1 && refs[0].number === 8 && refs[0].arquivos.length === 1, "PesoReferencias: só PR mergeada, com os arquivos");

  const arquivosCmp = Array.from({ length: 150 }, (_, i) => ({ filename: `web/f${i}.js`, status: "modified", patch: "@@ -1 +1 @@\n-a\n+b" }));
  mundo({
    compare: { "org-z/loja:aaa...bbb": { merge_base_commit: { sha: "mmm" }, files: arquivosCmp } },
    blame: { "org-z/loja@mmm:web/a.js": [{ startingLine: 1, endingLine: 9, commit: { associatedPullRequests: { nodes: [{ number: 3, body: "Card: #1", mergedAt: "2026-11-01T00:00:00Z", baseRefName: "dev", headRefName: "x", author: null, repository: { name: "loja", owner: { login: "org-z" } } }] } } }] },
  });
  const cmp = await gh.compare("org-z", "loja", "aaa", "bbb");
  afirmar(cmp.base === "mmm" && cmp.arquivos.length === 150 && chamadas("Compare").length === 2, "compare: merge_base e as duas páginas de arquivos");
  await erroGh(() => gh.compare("org-z", "loja", "x", "y"), "em Compare", [], "compare sem resposta → código 2 (o chamador decide blameIndisponivel)");
  const bl = await gh.blame("org-z", "loja", "mmm", "web/a.js");
  afirmar(bl.length === 1 && bl[0].inicio === 1 && bl[0].fim === 9 && bl[0].prs[0].autor === "ghost" && bl[0].prs[0].repo === "loja", "PesoBlame: faixas e PRs associadas, autor nulo → ghost");
  await erroGh(() => gh.blame("org-z", "loja", "mmm", "web/outro.js"), "em PesoBlame", [], "blame que falha → código 2");

  // ---- ponta a ponta: peso.mjs calcular --------------------------------------------------------------
  const arqRegras = join(raiz, "regras.json");
  writeFileSync(arqRegras, exemploTexto);
  const pesoMjs = join(aqui, "..", "peso", "peso.mjs");
  const BASE = ["--regras", arqRegras, "--org", "org-z", "--project", "7", "--desde", "2026-11-02", "--ate", "2026-11-08"];
  const rodar = (args, env = {}) => spawnSync(process.execPath, [pesoMjs, ...args], { encoding: "utf8", env: { ...process.env, ...env } });
  const calcular = (extra = [], regrasArq = arqRegras, env = {}) => {
    const r = rodar(["calcular", ...BASE.map((v, i) => (BASE[i - 1] === "--regras" ? regrasArq : v)), ...extra], env);
    let contagens = null;
    let detalhe = null;
    try {
      const j = JSON.parse(r.stdout);
      contagens = j.contagens;
      detalhe = j.detalhe;
    } catch {}
    return { r, c: contagens, detalhe, saida: r.stdout + r.stderr };
  };
  const lerMundo = () => JSON.parse(readFileSync(arqMundo, "utf8"));
  const valores = (id) => lerMundo().projeto.itens.find((i) => i.id === id).valores;

  const CAMPOS = [
    { id: "F_tipo", name: "Tipo", dataType: "SINGLE_SELECT" },
    { id: "F_peso", name: "Peso", dataType: "NUMBER" },
    { id: "F_prev", name: "Peso previsto", dataType: "NUMBER" },
    { id: "F_ent", name: "Peso entregue", dataType: "NUMBER" },
  ];
  const projetoCom = (itens, campos = CAMPOS) => ({ number: 7, id: "P_1", campos, itens });
  const item = (n, valores = {}, extra = {}) => ({ id: `I_${n}`, card: `org-z/loja#${n}`, tipo: null, valores, ...extra });
  const arq = (path, changeType = "MODIFIED") => ({ path, changeType });
  const ARQ_3 = [arq("web/a.js"), arq("api/b.js"), arq("db/c.sql"), arq("api/consulta.js")]; // soma 3 → peso 3
  const ARQ_5 = [arq("web/a.js"), arq("api/b.js"), arq("db/migrations/x.sql"), arq("api/pagamento.js")]; // soma 6 → peso 5
  const ARQ_1 = [arq("web/a.js")]; // peso 1
  const deArq = (lista) => pesoDe(lista.map((a) => ({ repo: "loja", caminho: a.path, tipo: a.changeType })), regras);
  const prDoCard = (n, files, extra = {}) => umaPr(100 + n, "2026-11-03T10:00:00Z", { body: `Card: #${n}`, files, ...extra });
  const spec = (caminhos) => `<!-- gm:spec -->\n## File Change Summary\n| Arquivo | Mudança |\n|---|---|\n${caminhos.map((c) => `| \`${c}\` | m |`).join("\n")}\n`;
  let contaComentario = 0;
  const comentario = (texto, extra = {}) => ({ id: `C_${++contaComentario}`, body: texto, createdAt: "2026-10-20T00:00:00Z", lastEditedAt: null, edicoes: null, ...extra });
  const SPEC_5 = spec(["web/a.js", "api/b.js", "db/migrations/x.sql", "api/pagamento.js"]); // previsto 5
  const SPEC_2 = spec(["web/a.js", "api/consulta.js"]); // previsto 2

  console.log("R1/R3 — gravação ponta a ponta, o menor entre previsto e entregue");
  mundo({
    projeto: projetoCom([item(4242), item(4243), item(4244), item(4245)]),
    prs: [prDoCard(4242, ARQ_3), prDoCard(4243, ARQ_5), prDoCard(4244, ARQ_3), prDoCard(4245, ARQ_3)],
    comentarios: {
      "org-z/loja#4242": [comentario(SPEC_5)],
      "org-z/loja#4243": [comentario(SPEC_2)],
      "org-z/loja#4245": [comentario("<!-- gm:spec -->\n## File Change Summary\n\nnada ainda\n")],
    },
  });
  let x = calcular(["--gravar"]);
  afirmar(x.r.status === 0 && x.c?.gravar === true && x.c.prs === 4 && x.c.cards === 4 && x.c.noProject === 4, `calcular --gravar sai 0 com as contagens (${x.r.status})`);
  afirmar(valores("I_4242").Peso === 3 && valores("I_4242")["Peso previsto"] === 5 && valores("I_4242")["Peso entregue"] === deArq(ARQ_3).peso, "previsto 5 e entregue 3 → Peso 3");
  afirmar(valores("I_4243").Peso === 2 && valores("I_4243")["Peso previsto"] === 2 && valores("I_4243")["Peso entregue"] === deArq(ARQ_5).peso, "previsto 2 e entregue 5 → Peso 2");
  afirmar(valores("I_4244").Peso === 3 && valores("I_4244")["Peso previsto"] === undefined, "sem gm:spec → Peso = entregue e Peso previsto vazio");
  afirmar(valores("I_4245").Peso === 3 && valores("I_4245")["Peso previsto"] === undefined && x.c.specSemArquivos === 1 && x.c.semSpec === 1, "gm:spec sem caminho → specSemArquivos e Peso = entregue");
  afirmar(x.c.gravados === 10, `gravou só o que mudou: 4 Peso + 4 entregue + 2 previsto (${x.c.gravados})`);

  console.log("R9 — idempotência");
  const antes = readFileSync(arqMundo, "utf8");
  rmSync(arqLog, { force: true });
  x = calcular(["--gravar"]);
  afirmar(x.r.status === 0 && x.c.gravados === 0 && chamadas("PesoGravar").length === 0 && readFileSync(arqMundo, "utf8") === antes, "segunda rodada: gravados 0, nenhuma PesoGravar, mundo idêntico");
  x = calcular();
  afirmar(x.r.status === 0 && x.c.gravar === false && x.c.gravados === 0, "sem --gravar não escreve");

  console.log("R4 — previsto pela versão do G2");
  const ed2 = [
    { editedAt: "2026-10-25T00:00:00Z", deletedAt: null, diff: SPEC_5 },
    { editedAt: "2026-10-20T00:00:00Z", deletedAt: null, diff: spec(["web/a.js"]) },
  ];
  mundo({
    projeto: projetoCom([item(1), item(2, { "Peso previsto": 3 }), item(3), item(4, { "Peso previsto": 3 })]),
    prs: [prDoCard(1, ARQ_5), prDoCard(2, ARQ_5), prDoCard(3, ARQ_5), prDoCard(4, ARQ_5)],
    comentarios: {
      "org-z/loja#1": [comentario(SPEC_5, { lastEditedAt: "2026-10-25T00:00:00Z", edicoes: ed2 })],
      "org-z/loja#2": [comentario(SPEC_5, { lastEditedAt: "2026-10-25T00:00:00Z", edicoes: null })],
      "org-z/loja#3": [comentario(SPEC_5, { lastEditedAt: "2026-10-25T00:00:00Z", edicoes: null })],
      "org-z/loja#4": [comentario(SPEC_2)],
    },
  });
  x = calcular(["--gravar"]);
  afirmar(valores("I_1").Peso === 1 && valores("I_1")["Peso previsto"] === 1, "primeira versão lista 1 arquivo, a atual 6 → previsto da primeira");
  afirmar(valores("I_2").Peso === 3 && valores("I_2")["Peso previsto"] === 3, "sem histórico, com Peso previsto 3 gravado → oficial usa 3");
  afirmar(valores("I_3").Peso === deArq(ARQ_5).peso && valores("I_3")["Peso previsto"] === undefined && x.c.semHistorico === 2, "sem histórico e sem valor → semHistorico, Peso = entregue");
  afirmar(valores("I_4").Peso === 2 && valores("I_4")["Peso previsto"] === 3 && x.c.previstoDivergente === 1, "Peso previsto preenchido e diferente → não escrito, previstoDivergente 1, oficial pelo calculado");

  console.log("R3/R4 (gravado) — gm:spec apagado");
  mundo({
    projeto: projetoCom([item(1, { "Peso previsto": 2 }), item(2, { "Peso previsto": 2.5 })]),
    prs: [prDoCard(1, ARQ_5), prDoCard(2, ARQ_5)],
  });
  x = calcular(["--gravar"]);
  afirmar(valores("I_1").Peso === 2 && valores("I_1")["Peso previsto"] === 2, "gm:spec apagado com Peso previsto 2 → oficial usa 2");
  afirmar(valores("I_2").Peso === deArq(ARQ_5).peso && valores("I_2")["Peso previsto"] === 2.5 && x.c.previstoInvalido === 1, "Peso previsto 2.5 → previstoInvalido 1, tratado como vazio, não sobrescrito");

  console.log("R11 — --so-entregue");
  mundo({ projeto: projetoCom([item(1, {}, { tipo: "Bug" })]), prs: [prDoCard(1, ARQ_5)], comentarios: { "org-z/loja#1": [comentario(SPEC_2)] } });
  x = calcular(["--so-entregue", "--detalhe"]);
  afirmar(x.r.status === 0 && x.detalhe[0].peso === deArq(ARQ_5).peso && x.detalhe[0].previsto === null && x.c.bugs === 0 && x.c.semSpec === 0, "Peso = entregue com previsto menor; bug não conta");
  afirmar(chamadas("Compare").length === 0 && chamadas("PesoBlame").length === 0, "--so-entregue: nenhum compare nem blame (sem desconto de bug)");
  x = calcular(["--so-entregue", "--gravar"]);
  afirmar(x.r.status === 2 && chamadas("PesoGravar").length === 0, "--so-entregue com --gravar → código 2");
  x = calcular(["--detalhe"]);
  afirmar(x.c.bugs === 1 && x.c.prsComBugRecente === 0 && x.c.blameIndisponivel === 1 && x.detalhe[0].peso === 2, "card bug sem compare no mundo: blameIndisponivel 1 e parte normal");

  console.log("R10 — campos");
  const semEntregue = CAMPOS.filter((c) => c.name !== "Peso entregue");
  mundo({ projeto: projetoCom([item(1)], semEntregue), prs: [prDoCard(1, ARQ_3)] });
  x = calcular(["--gravar"]);
  afirmar(x.r.status === 2 && x.saida.includes("faltam campos: Peso entregue") && chamadas("PesoGravar").length === 0 && chamadas("PesoCriarCampo").length === 0, "--gravar sem o campo → código 2 e nenhuma mutation");
  x = calcular();
  afirmar(x.r.status === 0 && x.c.gravados === 0, "sem --gravar o campo que falta é tratado como vazio");
  x = calcular(["--gravar", "--criar-campos"]);
  afirmar(x.r.status === 0 && chamadas("PesoCriarCampo").length === 1 && x.c.camposCriados === 1 && valores("I_1")["Peso entregue"] === 3, "--gravar --criar-campos cria o campo uma vez e grava");
  mundo({ projeto: projetoCom([item(1)], CAMPOS.map((c) => (c.name === "Peso" ? { ...c, dataType: "TEXT" } : c))), prs: [prDoCard(1, ARQ_3)] });
  afirmar(calcular().r.status === 2, "campo existente com tipo TEXT → código 2");

  console.log("filtros e ligação ao card");
  mundo({
    projeto: projetoCom([item(7)]),
    prs: [
      prDoCard(7, ARQ_3, { number: 1, body: "**Card:** loja#7", headRefName: "feat/x" }),
      umaPr(2, "2026-11-03T10:00:00Z", { body: "", headRefName: "feat/7-x", files: ARQ_1 }),
      umaPr(3, "2026-11-03T10:00:00Z", { headRefName: "release/x", body: "Card: #7" }),
      umaPr(4, "2026-11-03T10:00:00Z", { author: "robo[bot]", authorTipo: "Bot", body: "Card: #7" }),
      umaPr(5, "2026-11-03T10:00:00Z", { baseRefName: "outra", body: "Card: #7" }),
      umaPr(6, "2026-11-03T10:00:00Z", { body: "", headRefName: "ajuste", files: ARQ_1 }),
    ],
  });
  x = calcular(["--gravar"]);
  afirmar(x.c.prs === 3 && x.c.prsDescartadas === 3 && x.c.cards === 1 && x.c.cardsAvulsos === 1, "head release, bot e base fora não contam; as outras 3 viram 1 card + 1 avulsa");
  afirmar(lerMundo().projeto.itens.length === 1 && x.c.gravados === 2 && valores("I_7")["Peso entregue"] === deArq([...ARQ_3, ...ARQ_1]).peso, "`**Card:** loja#7` e a branch `feat/7-x` ligam ao mesmo card; a avulsa não é gravada");

  x = rodar(["relatorio", ...BASE, "--formato", "json"]);
  afirmar(x.status === 0 && JSON.parse(x.stdout).pessoas[0].prs === 3, "relatorio conta as 3 PRs de pessoa-alfa, inclusive a avulsa");

  console.log("R1 (desde móvel) e card fora do Project");
  const anterior = umaPr(50, "2026-10-20T10:00:00Z", { body: "Card: #8", files: [arq("db/migrations/x.sql"), arq("api/pagamento.js")] });
  const noIntervalo = umaPr(51, "2026-11-03T10:00:00Z", { body: "Card: #8", files: [arq("web/a.js"), arq("api/b.js")] });
  const forado = umaPr(52, "2026-11-03T10:00:00Z", { body: "Card: loja#9", files: ARQ_1 });
  mundo({ projeto: projetoCom([item(8)]), prs: [anterior, noIntervalo, forado], referencias: { "org-z/loja#8": [50, 51] } });
  x = calcular(["--gravar"]);
  const uniao = deArq([...anterior.files, ...noIntervalo.files]).peso;
  afirmar(valores("I_8")["Peso entregue"] === uniao && x.c.prsAnteriores === 1 && x.c.prs === 2, "entregue sobre a união da PR anterior a desde e da do intervalo; prsAnteriores 1");
  const abrangente = JSON.parse(readFileSync(arqMundo, "utf8"));
  mundo({ ...abrangente, projeto: projetoCom([item(8)]) });
  const larga = rodar(["calcular", ...BASE.map((v) => (v === "2026-11-02" ? "2026-10-15" : v)), "--gravar"]);
  afirmar(JSON.parse(larga.stdout).contagens.prsAnteriores === 0 && valores("I_8")["Peso entregue"] === uniao, "um --desde que cobre as duas dá o mesmo entregue");
  afirmar(x.c.foraDoProject === 1 && x.c.cards === 2 && lerMundo().projeto.itens.length === 1, "card fora do Project: foraDoProject 1 e nada é gravado para ele");

  console.log("R5 — divisão do crédito no relatorio");
  const relatorio = (extra = [], desde = "2026-11-02", ate = "2026-11-08") =>
    rodar(["relatorio", "--regras", arqRegras, "--org", "org-z", "--project", "7", "--desde", desde, "--ate", ate, ...extra]);
  const ARQ_DADOS = [arq("api/consulta.js")]; // soma 1
  mundo({
    projeto: projetoCom([item(4242)]),
    prs: [
      prDoCard(4242, ARQ_3),
      prDoCard(4242, ARQ_DADOS, { number: 9, author: "pessoa-beta", mergedAt: "2026-11-04T10:00:00Z" }),
    ],
  });
  let rel = relatorio(["--formato", "json"]);
  let j = JSON.parse(rel.stdout);
  const pessoa = (login) => j.pessoas.find((p) => p.login === login);
  afirmar(rel.status === 0 && pessoa("pessoa-alfa").peso === 2 && pessoa("pessoa-beta").peso === 1, `soma 3 e soma 1, oficial 3 → partes 2 e 1 (${rel.stdout.trim()})`);
  afirmar(igual(j.semanas, ["2026-11-02"]) && pessoa("pessoa-alfa").semanas["2026-11-02"].peso === 2 && pessoa("pessoa-alfa").prs === 1, "json: semana, PRs e peso por semana");
  afirmar(chamadas("PesoGravar").length === 0, "relatorio não grava no Project");

  console.log("R6 — desconto de bug em código recente");
  const origem = (n, mergedAt, autor, extra = {}) => ({
    number: n, body: "Card: #20", mergedAt, baseRefName: "dev", headRefName: "feat/20-x",
    author: autor === null ? null : { login: autor, __typename: "User" },
    repository: { name: "loja", owner: { login: "org-z" } }, ...extra,
  });
  const faixa = (ini, fim, ...prs) => ({ startingLine: ini, endingLine: fim, commit: { associatedPullRequests: { nodes: prs } } });
  const PATCH_1 = "@@ -10,3 +10,3 @@\n x\n-a\n+b\n y"; // linha antiga 11
  const PATCH_2 = "@@ -10,1 +10,1 @@\n-a\n+b\n@@ -30,1 +30,1 @@\n-c\n+d"; // linhas antigas 10 e 30
  const CONSERTO = { number: 300, baseRefOid: "cb1", headRefOid: "ch1" };
  const cmpDe = (...files) => ({ "org-z/loja:cb1...ch1": { merge_base_commit: { sha: "mm1" }, files } });
  const mod = (filename, patch, extra = {}) => ({ filename, status: "modified", patch, ...extra });
  const bugMundo = ({ patch = PATCH_1, faixas, autor = "pessoa-alfa", compare, itemExtra = { tipo: "Bug" }, prs = [] }) =>
    mundo({
      projeto: projetoCom([item(50, {}, itemExtra)]),
      prs: [prDoCard(50, ARQ_3, { ...CONSERTO, author: autor }), ...prs],
      compare: compare ?? cmpDe(mod("web/a.js", patch)),
      blame: faixas ? { "org-z/loja@mm1:web/a.js": faixas } : {},
    });
  const pesos = () => {
    const j = JSON.parse(relatorio(["--formato", "json"]).stdout);
    return Object.fromEntries(j.pessoas.map((p) => [p.login, { peso: p.peso, prs: p.prs }]));
  };

  // 14 dias entre os merges: o conserto rende 0 a quem o faz se for o autor da linha, e desconta o autor.
  bugMundo({ faixas: [faixa(1, 20, origem(200, "2026-10-20T10:00:00Z", "pessoa-beta"))] });
  x = calcular(["--detalhe"]);
  let pp = pesos();
  afirmar(x.c.bugs === 1 && x.c.prsComBugRecente === 1 && x.c.blameIndisponivel === 0, "bug sobre linha de 14 dias: prsComBugRecente 1");
  afirmar(pp["pessoa-alfa"].peso === 3 && pp["pessoa-beta"].peso === -3 && pp["pessoa-beta"].prs === 0, "quem conserta fica com a parte normal; o autor da linha recebe -3 e 0 PRs");
  afirmar(x.detalhe[0].peso === 3, "Peso do card não muda com o desconto");
  x = calcular(["--gravar"]);
  afirmar(valores("I_50").Peso === 3 && valores("I_50")["Peso entregue"] === 3, "Peso e Peso entregue gravados sem desconto");
  const compareRef = chamadas("PesoBlame").length;
  x = calcular(["--so-entregue", "--detalhe"]);
  afirmar(chamadas("PesoBlame").length === compareRef && x.c.prsComBugRecente === 0 && x.c.bugs === 0, "--so-entregue não consulta o blame nem desconta");

  // O próprio autor do conserto é o autor da linha: a parte dele vira 0 e o desconto dele também vale (-3).
  bugMundo({ autor: "pessoa-beta", faixas: [faixa(1, 20, origem(200, "2026-10-20T10:00:00Z", "pessoa-beta"))] });
  pp = pesos();
  afirmar(pp["pessoa-beta"].peso === -3 && pp["pessoa-beta"].prs === 1 && Object.keys(pp).length === 1, "autor do conserto é autor da linha → parte 0 e desconto -3, 1 PR");

  // Bug em código com mais de 30 dias: parte normal e ninguém descontado.
  bugMundo({ faixas: [faixa(1, 20, origem(200, "2026-09-01T10:00:00Z", "pessoa-beta"))] });
  x = calcular();
  pp = pesos();
  afirmar(x.c.prsComBugRecente === 0 && pp["pessoa-alfa"].peso === 3 && pp["pessoa-beta"] === undefined, "bug em código antigo rende peso normal e não desconta");

  // Divisão proporcional às linhas de cada autor de origem.
  bugMundo({
    patch: PATCH_2,
    faixas: [faixa(1, 20, origem(200, "2026-10-20T10:00:00Z", "pessoa-beta")), faixa(21, 40, origem(201, "2026-10-25T10:00:00Z", "pessoa-gama"))],
  });
  pp = pesos();
  afirmar(pp["pessoa-alfa"].peso === 3 && pp["pessoa-beta"].peso === -1.5 && pp["pessoa-gama"].peso === -1.5, "uma linha de cada → -1,5 para cada autor");
  bugMundo({
    patch: "@@ -10,3 +10,3 @@\n-a\n-b\n-c\n+d\n+e\n+f",
    faixas: [faixa(1, 10, origem(200, "2026-10-20T10:00:00Z", "pessoa-beta")), faixa(11, 40, origem(201, "2026-10-25T10:00:00Z", "pessoa-gama"))],
  });
  pp = pesos();
  afirmar(pp["pessoa-beta"].peso === -1 && pp["pessoa-gama"].peso === -2, "1 linha contra 2 → -1 e -2");

  console.log("R6 (bordas) — janela, origem e falhas");
  const em = (mergedAt, extra = {}) => bugMundo({ faixas: [faixa(1, 20, origem(200, mergedAt, "pessoa-beta", extra))] });
  em("2026-10-04T10:00:00Z"); // exatamente 30 dias antes do merge do conserto
  afirmar(calcular().c.prsComBugRecente === 0, "exatamente 30 dias → não é recente");
  em("2026-10-04T10:00:01Z");
  afirmar(calcular().c.prsComBugRecente === 1, "30 dias menos 1 s → recente");
  em("2026-11-04T10:00:00Z");
  afirmar(calcular().c.prsComBugRecente === 0, "origem mergeada depois do conserto → não é recente");
  em("2026-10-20T10:00:00Z", { body: "Card: #50" });
  afirmar(calcular().c.prsComBugRecente === 0, "linha entregue pelo próprio card não é origem");
  em("2026-10-20T10:00:00Z", { baseRefName: "outra" });
  afirmar(calcular().c.prsComBugRecente === 0, "PR de origem que não passa nos filtros de prs não conta");
  em(null);
  afirmar(calcular().c.prsComBugRecente === 0, "PR associada sem mergedAt não conta");
  bugMundo({ faixas: [faixa(1, 20, origem(200, "2026-10-25T10:00:00Z", "pessoa-gama"), origem(199, "2026-10-20T10:00:00Z", "pessoa-beta"))] });
  pp = pesos();
  afirmar(pp["pessoa-beta"].peso === -3 && pp["pessoa-gama"] === undefined, "entre várias PRs associadas vale a de mergedAt mais antigo");
  bugMundo({ faixas: [faixa(1, 20, origem(200, "2026-10-20T10:00:00Z", null))] });
  afirmar(pesos().ghost?.peso === -3, "autor de origem nulo → ghost");
  bugMundo({ faixas: [faixa(50, 90, origem(200, "2026-10-20T10:00:00Z", "pessoa-beta"))] });
  afirmar(calcular().c.prsComBugRecente === 0, "linha apagada fora de qualquer faixa recente → sem desconto");

  bugMundo({ compare: cmpDe(mod("docs/x.js", PATCH_1), mod("web/a.js", PATCH_1, { status: "added" }), { filename: "web/a.js", status: "modified" }), faixas: [] });
  x = calcular();
  afirmar(x.c.prsComBugRecente === 0 && x.c.blameIndisponivel === 0 && chamadas("PesoBlame").length === 0, "arquivo ignorado, adicionado ou sem patch não vai ao blame");
  bugMundo({ compare: cmpDe(mod("web/novo.js", PATCH_1, { previous_filename: "web/a.js", status: "renamed" })), faixas: [faixa(1, 20, origem(200, "2026-10-20T10:00:00Z", "pessoa-beta"))] });
  afirmar(calcular().c.prsComBugRecente === 1 && chamadas("PesoBlame")[0].variaveis.caminho === "web/a.js", "arquivo renomeado vai ao blame pelo caminho antigo");

  bugMundo({ compare: {}, faixas: [] });
  x = calcular();
  pp = pesos();
  afirmar(x.r.status === 0 && x.c.blameIndisponivel === 1 && pp["pessoa-alfa"].peso === 3, "compare que falha → parte normal e blameIndisponivel 1 (não é código 2)");
  bugMundo({ faixas: null });
  x = calcular();
  afirmar(x.r.status === 0 && x.c.blameIndisponivel === 1 && x.c.prsComBugRecente === 0, "blame que falha → blameIndisponivel 1 e parte normal");

  bugMundo({ faixas: [faixa(1, 20, origem(200, "2026-10-20T10:00:00Z", "pessoa-beta"))], itemExtra: { tipo: "Melhoria" } });
  x = calcular();
  afirmar(x.c.bugs === 0 && chamadas("Compare").length === 0 && pesos()["pessoa-beta"] === undefined, "card que não é bug não consulta compare nem desconta");
  bugMundo({ faixas: [faixa(1, 20, origem(200, "2026-10-20T10:00:00Z", "pessoa-beta"))] });
  calcular();
  afirmar(!/pessoa-|loja|\b50\b/.test(calcular().saida), "o desconto não põe login, repo nem número nos logs");
  calcular(["--gravar"]);
  x = calcular(["--gravar"]);
  afirmar(x.r.status === 0 && x.c.gravados === 0 && x.c.prsComBugRecente === 1, "bug recente com --gravar é idempotente");

  console.log("R7 — relatorio em md, semanas e média");
  mundo({
    projeto: projetoCom([item(4242), item(4243)]),
    prs: [
      prDoCard(4242, ARQ_3),
      prDoCard(4242, ARQ_DADOS, { number: 9, author: "pessoa-beta", mergedAt: "2026-11-04T10:00:00Z" }),
      prDoCard(4243, ARQ_1, { mergedAt: "2026-11-10T10:00:00Z" }),
      umaPr(500, "2026-11-11T10:00:00Z", { author: "pessoa-gama", body: "", headRefName: "ajuste", files: ARQ_1 }),
    ],
  });
  rel = relatorio([], "2026-11-02", "2026-11-15");
  const md = rel.stdout;
  afirmar(rel.status === 0 && md.startsWith("# Peso por pessoa — 2026-11-02 a 2026-11-15\n"), "md: título com o intervalo");
  afirmar(md.includes("| pessoa-alfa | 2 | 3.0 | 1.0 | 1.5 |"), "md: alfa com 2 PRs, peso 3, média por semana de 2 semanas");
  afirmar(md.indexOf("| pessoa-alfa |") < md.indexOf("| pessoa-beta |") && md.indexOf("| pessoa-beta |") < md.indexOf("| pessoa-gama |"), "md: ordem por peso decrescente, empate por login");
  afirmar(md.includes("| 2026-11-02 | 1 | 2.0 |") && md.includes("| 2026-11-09 | 1 | 1.0 |"), "md: tabela por semana, segunda a domingo");
  const semMd = relatorio(["--formato", "json"], "2026-11-02", "2026-11-15");
  afirmar(JSON.parse(semMd.stdout).pessoas[0].pesoPorSemana === 1.5, "json: pesoPorSemana = total ÷ semanas");

  const git = (...args) => spawnSync("git", args, { encoding: "utf8" });
  const pastaGit = mkdtempSync(join(raiz, "git-"));
  git("-C", pastaGit, "init", "-q");
  rel = relatorio(["--saida", join(pastaGit, "peso.md")]);
  afirmar(rel.status === 2 && rel.stderr.includes("repositório git") && !existsSync(join(pastaGit, "peso.md")), "--saida dentro de um repositório git → código 2 e arquivo não criado");
  const pastaLivre = mkdtempSync(join(raiz, "livre-"));
  rel = relatorio(["--saida", join(pastaLivre, "peso.md")]);
  afirmar(rel.status === 0 && rel.stdout === "" && readFileSync(join(pastaLivre, "peso.md"), "utf8").startsWith("# Peso por pessoa"), "--saida fora de git → arquivo gravado e stdout vazio");
  rel = relatorio(["--saida", join(pastaLivre, "nao-existe", "peso.md")]);
  afirmar(rel.status === 2, "--saida em pasta inexistente → código 2");
  rel = relatorio(["--saida", join(pastaGit, ".git", "peso.md")]);
  afirmar(rel.status === 2 && !existsSync(join(pastaGit, ".git", "peso.md")), "--saida dentro de .git/ → código 2 e arquivo não criado");
  rel = relatorio(["--saida", pastaLivre]);
  afirmar(rel.status === 2 && rel.stderr.includes("não foi possível gravar --saida") && !rel.stderr.includes("EISDIR"), "--saida que é pasta → código 2 sem a mensagem do sistema");

  console.log("R8 — logs sem nomes");
  mundo({
    projeto: projetoCom([item(4242)]),
    prs: [prDoCard(4242, ARQ_3, { title: "Título Zeta" }), prDoCard(4242, ARQ_3, { number: 9, author: "pessoa-beta" })],
    comentarios: { "org-z/loja#4242": [comentario(SPEC_2)] },
  });
  x = calcular(["--gravar"]);
  afirmar(x.r.status === 0 && !/pessoa-|loja|4242|Zeta/.test(x.saida), "stdout+stderr de calcular sem login, repo, número nem título");
  x = calcular(["--detalhe"]);
  afirmar(x.saida.includes("4242") && x.saida.includes("pessoa-beta"), "com --detalhe o card e o autor aparecem");
  rel = relatorio(["--formato", "json"]);
  afirmar(rel.status === 0 && !/pessoa-|loja|4242|Zeta/.test(rel.stderr), "stderr do relatorio sem login, repo, número nem título");
  const ruim = join(raiz, "ruim.json");
  writeFileSync(ruim, JSON.stringify({ ...JSON.parse(exemploTexto), camadas: [{ nome: "x", caminho: "[motor-segredo" }] }));
  x = calcular([], ruim);
  afirmar(x.r.status === 2 && x.saida.includes("camadas[0].caminho") && !x.saida.includes("motor-segredo"), "regex inválida → código 2 com o caminho da chave e sem o texto");

  console.log("gh e regras — falhas");
  mundo({ projeto: projetoCom([item(1)]), prs: [prDoCard(1, ARQ_3)], falhas: [{ operacao: "PesoBusca", vezes: 99, stderr: "motor-segredo: boom" }] });
  x = calcular();
  afirmar(x.r.status === 2 && x.saida.includes("gh falhou") && !x.saida.includes("motor-segredo"), "falha do gh → código 2 sem o stderr");
  x = calcular(["--detalhe"]);
  afirmar(x.r.status === 2 && x.saida.includes("motor-segredo"), "com --detalhe o stderr do gh aparece");
  mundo();
  afirmar(rodar(["calcular", ...BASE.map((v) => (v === "org-z" ? "inexistente" : v))]).status === 2, "dono inexistente → código 2");
  afirmar(rodar(["calcular", ...BASE.map((v) => (v === "7" ? "99" : v))]).status === 2, "Project inexistente → código 2");
  mundo({ projeto: projetoCom([], CAMPOS.map((c) => (c.name === "Tipo" ? { ...c, dataType: "TEXT" } : c))) });
  afirmar(calcular().r.status === 2, "bug.campo com tipo TEXT → código 2");
  mundo({ projeto: projetoCom([], CAMPOS.filter((c) => c.name !== "Tipo")) });
  afirmar(calcular().r.status === 2, "bug.campo ausente do Project → código 2");
  x = rodar(["calcular", "--regras", join(raiz, "nao-existe.json"), ...BASE.slice(2)]);
  afirmar(x.status === 2 && !x.stderr.includes("nao-existe"), "arquivo de regras ilegível → código 2");

  console.log("gh — transitórios novos");
  const grande = "Something went wrong while executing your query. This may be the result of a timeout";
  mundo({ falhas: [{ operacao: "PesoDono", vezes: 1, stderr: grande }] });
  afirmar((await gh.dono("org-z")) === "Organization" && chamadas("PesoDono").length === 2, "`Something went wrong` 1 vez → passa na segunda tentativa");
  mundo({ falhas: [{ operacao: "PesoDono", vezes: 1, stderr: "timeout" }] });
  afirmar((await gh.dono("org-z")) === "Organization" && chamadas("PesoDono").length === 2, "`timeout` 1 vez → passa na segunda tentativa");
  mundo({ falhas: [{ operacao: "PesoDono", vezes: 1, stderr: "motor-segredo: boom" }] });
  await erroGh(() => gh.dono("org-z"), "em PesoDono", ["motor-segredo"], "falha não transitória continua sem repetir");
  afirmar(chamadas("PesoDono").length === 1, "falha não transitória: uma só chamada");
  process.env.PESO_GH_TIMEOUT_MS = "300";
  try {
    mundo({ latenciaPrimeira: { PesoDono: 1000 } });
    const antesDoTimeout = gh.chamadasFeitas();
    afirmar((await gh.dono("org-z")) === "Organization", "timeout local: a segunda chamada passa");
    await gh.drenar();
    // O processo morto pelo timeout não chega a escrever no log: quem prova as duas chamadas é o contador.
    afirmar(gh.chamadasFeitas() - antesDoTimeout === 2 && chamadas("PesoDono").length === 1, "timeout local: a primeira chamada é morta e repetida (2 processos, 1 linha de log)");
  } finally {
    delete process.env.PESO_GH_TIMEOUT_MS;
  }
  const semEntregueMundo = (extra = {}) =>
    mundo({ projeto: projetoCom([item(1)], semEntregue), prs: [prDoCard(1, ARQ_3)], ...extra });
  semEntregueMundo({ falhas: [{ operacao: "PesoCriarCampo", vezes: 1, stderr: "timeout" }] });
  x = calcular(["--gravar", "--criar-campos"]);
  afirmar(x.r.status === 2 && chamadas("PesoCriarCampo").length === 1 && !lerMundo().projeto.campos.some((c) => c.name === "Peso entregue"), "mutation com `timeout` → código 2, uma só PesoCriarCampo, nenhum campo criado");
  semEntregueMundo({ falhas: [{ operacao: "PesoCriarCampo", vezes: 1, stderr: "secondary rate limit" }] });
  x = calcular(["--gravar", "--criar-campos"]);
  afirmar(x.r.status === 0 && chamadas("PesoCriarCampo").length === 2 && lerMundo().projeto.campos.filter((c) => c.name === "Peso entregue").length === 1, "mutation com `secondary rate limit` → repete e cria um campo só");

  console.log("escritas em série com pausa");
  mundo({ projeto: projetoCom([item(1), item(2)]), prs: [prDoCard(1, ARQ_3), prDoCard(2, ARQ_3)] });
  x = calcular(["--gravar"], arqRegras, { PESO_PAUSA_ESCRITA_MS: "40" });
  const escritas = [...chamadas("PesoGravar"), ...chamadas("PesoCriarCampo")].sort((a, b) => a.inicio - b.inicio);
  afirmar(x.r.status === 0 && escritas.length === 4, `4 escritas (${escritas.length})`);
  afirmar(escritas.slice(1).every((e, i) => e.inicio >= escritas[i].fim), "nenhuma escrita se sobrepõe a outra");
  afirmar(escritas.slice(1).every((e, i) => e.inicio - escritas[i].fim >= 40), "o intervalo entre o fim de uma e o início da seguinte é ≥ 40 ms");

  console.log("erro parcial — itens e cards");
  const fixo = (nome, json) => {
    const pasta = join(raiz, nome);
    mkdirSync(pasta);
    writeFileSync(join(pasta, "gh"), `#!/bin/sh\ncat <<'FIM'\n${JSON.stringify(json)}\nFIM\nexit 1\n`);
    chmodSync(join(pasta, "gh"), 0o755);
    return pasta;
  };
  const comPath = async (pasta, fn) => {
    const antigo = process.env.PATH;
    process.env.PATH = `${pasta}:${antigo}`;
    try {
      return await fn();
    } finally {
      process.env.PATH = antigo;
    }
  };
  const noItem = (id, n) => ({ id, content: n ? { number: n, repository: { name: "loja", owner: { login: "org-z" } } } : null, tipo: null, peso: null, previsto: null, entregue: null });
  const erroItem = (i, campo, msg = "x") => ({ type: "FORBIDDEN", path: ["node", "items", "nodes", i, campo], message: msg });
  const pagina1 = { pageInfo: { hasNextPage: false, endCursor: null } };
  const doisErros = fixo("gh-itens-dois-erros", {
    data: { node: { items: { ...pagina1, nodes: [noItem("I_a", null), noItem("I_b", 5), null] } } },
    errors: [erroItem(0, "content"), erroItem(0, "peso")],
  });
  const lido2 = await comPath(doisErros, () => gh.itens("P_1", "Tipo"));
  afirmar(lido2.lista.length === 1 && lido2.lista[0].id === "I_b" && lido2.ilegiveis === 1, "item com dois erros no mesmo nó conta 1; nó null é pulado sem TypeError");
  const semPath = fixo("gh-itens-sem-path", {
    data: { node: { items: { ...pagina1, nodes: [] } } },
    errors: [{ type: "FORBIDDEN", message: "Could not resolve repo segredo-repo" }],
  });
  await comPath(semPath, () => erroGh(() => gh.itens("P_1", "Tipo"), "peso: gh falhou (código 1) em PesoItens", ["segredo-repo"], "erro parcial sem path → código 2, sem o texto do erro"));
  const outroPath = fixo("gh-itens-outro-path", {
    data: { node: { items: { ...pagina1, nodes: [] } } },
    errors: [{ type: "FORBIDDEN", path: ["node", "id"], message: "x" }],
  });
  await comPath(outroPath, () => erroGh(() => gh.itens("P_1", "Tipo"), "em PesoItens", [], "erro parcial fora dos itens → código 2"));

  mundo({
    projeto: projetoCom([item(40), item(41), item(42), item(99, {}, { ilegivel: true })]),
    prs: [prDoCard(40, ARQ_3), prDoCard(41, ARQ_3), prDoCard(42, ARQ_3)],
    comentarios: { "org-z/loja#40": [comentario(SPEC_2)], "org-z/loja#41": [comentario(SPEC_2)], "org-z/loja#42": [comentario(SPEC_5)] },
    ilegiveis: ["org-z/loja#41"],
  });
  x = calcular(["--gravar", "--detalhe"]);
  const itensGravados = new Set(chamadas("PesoGravar").map((g) => g.variaveis.item));
  afirmar(x.r.status === 0 && x.c.itensIlegiveis === 2, `item do Project ilegível e card ilegível: código 0, itensIlegiveis 2 (${x.c?.itensIlegiveis})`);
  afirmar(itensGravados.has("I_40") && itensGravados.has("I_42") && !itensGravados.has("I_41") && !itensGravados.has("I_99"), "os outros são gravados; o card ilegível não recebe nenhuma PesoGravar");
  afirmar(x.c.cards === 3 && x.c.noProject === 3 && x.c.foraDoProject === 0, "o card ilegível continua contado em noProject");
  const d41 = x.detalhe.find((d) => d.card === "org-z/loja#41");
  afirmar(d41.previsto === null && d41.peso === 3 && d41.entregue === 3, "card ilegível: Peso = entregue do intervalo, sem previsto (o gm:spec diria 2)");
  const rj = JSON.parse(relatorio(["--formato", "json"]).stdout);
  afirmar(rj.pessoas[0].login === "pessoa-alfa" && rj.pessoas[0].peso === 8 && rj.pessoas[0].prs === 3, "relatorio inclui o card ilegível com o entregue");

  const edEd = [{ editedAt: "2026-10-25T00:00:00Z", deletedAt: null, diff: SPEC_5 }, { editedAt: "2026-10-20T00:00:00Z", deletedAt: null, diff: SPEC_2 }];
  mundo({
    projeto: projetoCom([item(43), item(44)]),
    prs: [prDoCard(43, ARQ_3), prDoCard(44, ARQ_3)],
    comentarios: {
      "org-z/loja#43": [comentario(SPEC_5, { id: "C_ED43", lastEditedAt: "2026-10-25T00:00:00Z", edicoes: edEd })],
      "org-z/loja#44": [comentario(SPEC_5, { id: "C_ED44", lastEditedAt: "2026-10-25T00:00:00Z", edicoes: edEd })],
    },
    ilegiveis: ["C_ED43"],
  });
  x = calcular(["--gravar"]);
  const gravados2 = new Set(chamadas("PesoGravar").map((g) => g.variaveis.item));
  afirmar(x.r.status === 0 && x.c.itensIlegiveis === 1 && !gravados2.has("I_43") && gravados2.has("I_44") && valores("I_44")["Peso previsto"] === 2, "comentário escolhido ilegível em PesoEdicoesLote → card sem escrita, o outro gravado");

  const REF = (alvo) => `<!-- gm:spec-ref -->\n**Spec:** https://github.com/org-z/loja/issues/${alvo}#issuecomment-9\n\n#${alvo}`;
  const edPai = [{ editedAt: "2026-10-25T00:00:00Z", deletedAt: null, diff: SPEC_5 }, { editedAt: "2026-10-20T00:00:00Z", deletedAt: null, diff: SPEC_2 }];
  const specDoPai = () => comentario(SPEC_5, { lastEditedAt: "2026-10-25T00:00:00Z", edicoes: edPai });

  // O pai de uma fase que o token não lê (erro que não é NOT_FOUND): a fase fica sem escrita.
  mundo({
    projeto: projetoCom([item(45), item(46)]),
    prs: [prDoCard(45, ARQ_3), prDoCard(46, ARQ_3)],
    comentarios: { "org-z/loja#45": [comentario(REF(47))], "org-z/loja#46": [comentario(REF(48))], "org-z/loja#48": [specDoPai()] },
    ilegiveis: [{ alvo: "org-z/loja#47", tipo: "FORBIDDEN" }],
  });
  x = calcular(["--gravar", "--detalhe"]);
  const gravadosPai = new Set(chamadas("PesoGravar").map((g) => g.variaveis.item));
  afirmar(x.r.status === 0 && x.c.itensIlegiveis === 1 && !gravadosPai.has("I_45") && gravadosPai.has("I_46"), `o pai de uma fase ilegível (FORBIDDEN) → a fase sem escrita, itensIlegiveis 1 (${x.c?.itensIlegiveis})`);
  afirmar(x.detalhe.find((d) => d.card === "org-z/loja#45").previsto === null && x.c.noProject === 2, "a fase ilegível vira card fora do Project, ainda contado em noProject");

  console.log("card entre repos — ponta a ponta");
  const prSatelite = umaPr(207, "2026-11-03T10:00:00Z", { repo: "satelite-a", body: "Card: #7", files: [arq("api/b.js")], headRefName: "feat/7-y" });
  const mundoEntreRepos = () => mundo({
    projeto: projetoCom([item(7)]),
    prs: [umaPr(107, "2026-11-03T09:00:00Z", { body: "Card: #7", files: ARQ_1 }), prSatelite],
  });
  const uniaoRepos = pesoDe([{ repo: "loja", caminho: "web/a.js", tipo: "MODIFIED" }, { repo: "satelite-a", caminho: "api/b.js", tipo: "MODIFIED" }], regras);
  const soLoja = deArq(ARQ_1);
  afirmar(uniaoRepos.dimensoes.superficie === 2 && uniaoRepos.peso > soLoja.peso, "a união dos dois repos pesa mais que só a PR de loja (superfície 2)");
  mundoEntreRepos();
  x = calcular(["--gravar"]);
  afirmar(x.r.status === 0 && valores("I_7")["Peso entregue"] === uniaoRepos.peso, `com repoDosCards: I_7 recebe o entregue da união dos dois repos (${valores("I_7")["Peso entregue"]})`);
  afirmar(x.c.prsEntreRepos === 1 && x.c.foraDoProject === 0 && x.c.cards === 1 && x.c.noProject === 1, "prsEntreRepos 1, nenhum card fora do Project");
  const antesRepos = readFileSync(arqMundo, "utf8");
  rmSync(arqLog, { force: true });
  x = calcular(["--gravar"]);
  afirmar(x.r.status === 0 && x.c.gravados === 0 && chamadas("PesoGravar").length === 0 && readFileSync(arqMundo, "utf8") === antesRepos && x.c.prsEntreRepos === 1, "idempotência com repoDosCards: segunda rodada sem escrita");
  const regrasSemChave = join(raiz, "regras-sem-chave.json");
  writeFileSync(regrasSemChave, mexe((r) => ({ ...r, repoDosCards: undefined })));
  mundoEntreRepos();
  x = calcular(["--gravar"], regrasSemChave);
  afirmar(x.c.prsEntreRepos === 0 && x.c.cards === 2 && x.c.foraDoProject === 1 && valores("I_7")["Peso entregue"] === soLoja.peso, "sem a chave: satelite-a#7 é card fora do Project e I_7 fica só com a PR de loja");
  mundo({
    projeto: projetoCom([item(7)]),
    prs: [umaPr(107, "2026-11-03T09:00:00Z", { body: "Card: #7", files: ARQ_1 }), { ...prSatelite, body: "Card: loja#7" }, umaPr(208, "2026-11-03T11:00:00Z", { repo: "satelite-a", body: "Card: satelite-a#9", files: ARQ_1 })],
  });
  x = calcular(["--gravar"]);
  afirmar(x.c.prsEntreRepos === 0 && x.c.cards === 2 && x.c.foraDoProject === 1 && valores("I_7")["Peso entregue"] === uniaoRepos.peso, "repo explícito nunca é reescrito: `Card: satelite-a#9` fica em satelite-a, `Card: loja#7` liga a loja#7");

  console.log("fase de épico — gm:spec-ref");
  mundo({
    projeto: projetoCom([item(31), item(33), item(34)]),
    prs: [prDoCard(31, ARQ_3), prDoCard(33, ARQ_3), prDoCard(34, ARQ_3)],
    comentarios: {
      "org-z/loja#31": [comentario(REF(30))],
      "org-z/loja#33": [comentario(REF(30)), comentario(SPEC_5, { createdAt: "2026-10-21T00:00:00Z" })],
      "org-z/loja#34": [comentario(REF(36))],
      "org-z/loja#30": [specDoPai()],
    },
  });
  x = calcular(["--gravar"]);
  afirmar(x.r.status === 0 && valores("I_31")["Peso previsto"] === 2 && valores("I_31").Peso === 2 && x.c.specDoPai === 1, `fase sem gm:spec próprio usa a primeira versão do pai: previsto 2, Peso 2, specDoPai 1 (${x.c.specDoPai})`);
  afirmar(valores("I_33")["Peso previsto"] === 5 && valores("I_33").Peso === deArq(ARQ_3).peso, "o gm:spec próprio vence o gm:spec-ref");
  afirmar(valores("I_34")["Peso previsto"] === undefined && valores("I_34").Peso === deArq(ARQ_3).peso && x.c.semSpec === 1, "gm:spec-ref para card sem gm:spec → semSpec 1, Peso = entregue");
  afirmar(chamadas("PesoComentariosLote").length === 2, "o pai fora do Project é lido num segundo lote");

  mundo({
    projeto: projetoCom([item(30), item(31)]),
    prs: [prDoCard(30, ARQ_1), prDoCard(31, ARQ_3)],
    comentarios: { "org-z/loja#30": [specDoPai()], "org-z/loja#31": [comentario(REF(30))] },
  });
  x = calcular(["--gravar"]);
  afirmar(valores("I_31")["Peso previsto"] === 2 && x.c.specDoPai === 1 && chamadas("PesoComentariosLote").length === 1, "o pai que também é item é lido uma vez só: uma PesoComentariosLote");

  mundo({
    projeto: projetoCom([item(35)]),
    prs: [prDoCard(35, ARQ_3)],
    comentarios: { "org-z/loja#35": [comentario(REF(32))] },
    ilegiveis: [{ alvo: "org-z/loja#32", tipo: "NOT_FOUND" }],
  });
  x = calcular(["--gravar"]);
  afirmar(x.r.status === 0 && x.c.itensIlegiveis === 0 && x.c.semSpec === 1 && valores("I_35").Peso === deArq(ARQ_3).peso, "pai NOT_FOUND → semSpec, a fase é gravada com Peso = entregue, itensIlegiveis 0");

  console.log("erro parcial — o que para");
  mundo({ projeto: projetoCom([item(1)]), prs: [prDoCard(1, ARQ_3)], comentarios: { "org-z/loja#1": [comentario(SPEC_2)] }, parcialSemPath: "PesoComentariosLote" });
  x = calcular(["--gravar"]);
  afirmar(x.r.status === 2 && x.saida.includes("em PesoComentariosLote") && chamadas("PesoGravar").length === 0, "erro parcial sem path no lote → código 2 e nenhuma PesoGravar");
  mundo({ projeto: projetoCom([item(1)]), prs: [prDoCard(1, ARQ_3)], parcialSemPath: "PesoBusca" });
  afirmar(calcular().r.status === 2, "erro parcial na busca → código 2");
  mundo({ projeto: projetoCom([item(1)]), prs: [prDoCard(1, ARQ_3)], ilegiveis: [{ alvo: "org-z/loja#1", operacao: "PesoReferenciasLote" }] });
  x = calcular(["--gravar"]);
  afirmar(x.r.status === 0 && x.c.itensIlegiveis === 1 && chamadas("PesoGravar").length === 0, "só as referências ilegíveis também deixam o card sem escrita");

  console.log("lotes — continuação da paginação");
  const antigas = Array.from({ length: 51 }, (_, k) => umaPr(1000 + k, "2026-10-01T10:00:00Z", { body: "Card: #60", files: ARQ_1 }));
  const muitos = [...Array.from({ length: 100 }, () => comentario("oi")), comentario(SPEC_2)];
  const mundoLote = (extra = {}) =>
    mundo({
      projeto: projetoCom([item(60), item(61), item(62), item(63)]),
      prs: [...antigas, prDoCard(60, ARQ_3), prDoCard(61, ARQ_3), prDoCard(62, ARQ_3), prDoCard(63, ARQ_3)],
      referencias: { "org-z/loja#60": antigas.map((p) => p.number) },
      comentarios: { "org-z/loja#61": muitos, "org-z/loja#62": [comentario(SPEC_5)] },
      ...extra,
    });
  mundoLote();
  x = calcular(["--gravar"]);
  afirmar(x.r.status === 0 && chamadas("PesoReferencias").length === 1 && chamadas("PesoReferencias")[0].variaveis.cursor === "50", "51 referências → uma PesoReferencias com cursor 50");
  afirmar(chamadas("PesoComentarios").length === 1 && chamadas("PesoComentarios")[0].variaveis.cursor === "100", "101 comentários → uma PesoComentarios com cursor 100");
  afirmar(chamadas("PesoComentariosLote").length === 1 && chamadas("PesoReferenciasLote").length === 1, "os 4 cards cabem num lote de cada");
  afirmar(x.c.prsAnteriores === 51, `as 51 PRs anteriores foram consideradas (${x.c.prsAnteriores})`);
  afirmar(valores("I_61")["Peso previsto"] === 2 && valores("I_61").Peso === 2, "o gm:spec era o 101º comentário e foi lido");
  mundoLote({ ilegiveis: [{ alvo: "org-z/loja#61", operacao: "PesoComentarios" }] });
  x = calcular(["--gravar"]);
  const gravados3 = new Set(chamadas("PesoGravar").map((g) => g.variaveis.item));
  afirmar(x.r.status === 0 && x.c.itensIlegiveis === 1 && !gravados3.has("I_61") && gravados3.has("I_60") && gravados3.has("I_62") && gravados3.has("I_63"), "ilegível na continuação → só esse card sem escrita");

  // Mundo gerado: 2 PRs por card, cards `loja#1001…`, números de PR únicos; rodízio de spec e de arquivos.
  const PRIMEIRO_DIA = Date.parse("2026-09-07T06:00:00Z");
  const ARQUIVOS_DO_RODIZIO = [ARQ_1, ARQ_3, ARQ_5];
  const SPECS_DO_RODIZIO = [SPEC_2, SPEC_5];
  const gerar = (nCards) => {
    const projetoItens = [], prsGeradas = [], comentariosG = {}, compareG = {}, blameG = {};
    for (let k = 0; k < nCards; k++) {
      const n = 1001 + k;
      const bug = k % 10 === 0;
      const editado = k % 4 === 1;
      const primeira = SPECS_DO_RODIZIO[k % 2];
      projetoItens.push(item(n, {}, bug ? { tipo: "Bug" } : {}));
      const corpo = editado ? SPECS_DO_RODIZIO[(k + 1) % 2] : primeira;
      const edicoesG = editado
        ? [{ editedAt: "2026-10-25T00:00:00Z", deletedAt: null, diff: corpo }, { editedAt: "2026-10-20T00:00:00Z", deletedAt: null, diff: primeira }]
        : null;
      comentariosG[`org-z/loja#${n}`] = [comentario(corpo, editado ? { lastEditedAt: "2026-10-25T00:00:00Z", edicoes: edicoesG } : {})];
      for (const j of [0, 1]) {
        const numero = 2 * k + j + 1;
        const dia = Math.floor(((numero - 1) * 56) / 800);
        const mergedAt = new Date(PRIMEIRO_DIA + dia * 86400000 + (numero % 7) * 3600000).toISOString();
        prsGeradas.push(umaPr(numero, mergedAt, { body: `Card: #${n}`, files: ARQUIVOS_DO_RODIZIO[k % 3], baseRefOid: `b${numero}`, headRefOid: `h${numero}`, author: j === 0 ? "pessoa-alfa" : "pessoa-beta" }));
        if (bug) {
          compareG[`org-z/loja:b${numero}...h${numero}`] = { merge_base_commit: { sha: `m${numero}` }, files: [mod("web/a.js", PATCH_1)] };
          blameG[`org-z/loja@m${numero}:web/a.js`] = [faixa(1, 20, origem(5000 + numero, "2026-09-05T00:00:00Z", "pessoa-gama"))];
        }
      }
    }
    return { projeto: projetoCom(projetoItens), prs: prsGeradas, comentarios: comentariosG, compare: compareG, blame: blameG };
  };
  const ATE_GERADO = "2026-11-01";
  const DESDE_GERADO = "2026-09-07";
  const calcularGerado = (extra = []) => {
    const args = BASE.map((v) => (v === "2026-11-02" ? DESDE_GERADO : v === "2026-11-08" ? ATE_GERADO : v));
    const r = rodar(["calcular", ...args, ...extra]);
    const j = JSON.parse(r.stdout || "{}");
    return { r, c: j.contagens, detalhe: j.detalhe };
  };

  console.log("paralelo não muda o resultado");
  const pequeno = gerar(120);
  mundo(pequeno);
  const seis = calcularGerado(["--detalhe", "--paralelo", "6"]);
  mundo(pequeno);
  const um = calcularGerado(["--detalhe", "--paralelo", "1"]);
  const semChamadas = (c) => ({ ...c, chamadasGh: 0 });
  afirmar(seis.r.status === 0 && um.r.status === 0 && seis.detalhe.length === 120, `120 cards nas duas rodadas (${seis.r.status}/${um.r.status})`);
  afirmar(igual(seis.detalhe, um.detalhe) && igual(semChamadas(seis.c), semChamadas(um.c)), "detalhe e contagens idênticos com --paralelo 6 e --paralelo 1");
  const esperado = seis.detalhe.every((d) => {
    const k = Number(d.card.split("#")[1]) - 1001;
    const prev = pesoDe(arquivosDaSpec(SPECS_DO_RODIZIO[k % 2], "loja"), regras).peso;
    const entregue = deArq(ARQUIVOS_DO_RODIZIO[k % 3]).peso;
    return d.previsto === prev && d.entregue === entregue && d.peso === Math.min(prev, entregue);
  });
  afirmar(esperado, "cada card tem o previsto, o entregue e o Peso dele (nenhum alias trocado)");
  afirmar(seis.c.bugs === 12 && seis.c.prsComBugRecente > 0 && seis.c.blameIndisponivel === 0, `12 bugs com desconto e sem blame indisponível (${seis.c.bugs}/${seis.c.prsComBugRecente}/${seis.c.blameIndisponivel})`);
  const comPesos = (modo) => {
    mundo(pequeno);
    const r = rodar(["relatorio", ...BASE.map((v) => (v === "2026-11-02" ? DESDE_GERADO : v === "2026-11-08" ? ATE_GERADO : v)), "--formato", "json", "--paralelo", modo]);
    return r.stdout;
  };
  afirmar(comPesos("6") === comPesos("1"), "o relatório por pessoa, com os descontos, é idêntico nos dois paralelos");

  console.log("desconto de bug — nada antes de --desde");
  const anteriorBug = umaPr(201, "2026-10-20T10:00:00Z", { body: "Card: #70", files: ARQ_3, baseRefOid: "ab1", headRefOid: "ah1" });
  const noIntervaloBug = prDoCard(70, ARQ_3, { baseRefOid: "cb1", headRefOid: "ch1", number: 202 });
  mundo({
    projeto: projetoCom([item(70, {}, { tipo: "Bug" })]),
    prs: [anteriorBug, noIntervaloBug],
    referencias: { "org-z/loja#70": [201] },
    compare: {
      "org-z/loja:ab1...ah1": { merge_base_commit: { sha: "mm0" }, files: [mod("web/a.js", PATCH_1)] },
      "org-z/loja:cb1...ch1": { merge_base_commit: { sha: "mm1" }, files: [mod("web/a.js", PATCH_1)] },
    },
    blame: {
      "org-z/loja@mm0:web/a.js": [faixa(1, 20, origem(200, "2026-10-10T10:00:00Z", "pessoa-beta"))],
      "org-z/loja@mm1:web/a.js": [faixa(1, 20, origem(200, "2026-10-20T10:00:00Z", "pessoa-beta"))],
    },
  });
  x = calcular(["--detalhe"]);
  afirmar(x.r.status === 0 && x.c.prsAnteriores === 1 && x.detalhe[0].prs.length === 2 && x.c.bugs === 1, "a PR anterior entra no entregue e no crédito");
  afirmar(chamadas("Compare").length === 1 && chamadas("Compare")[0].caminho.includes("cb1...ch1") && !chamadas("Compare").some((c) => c.caminho.includes("ab1")), "compare só da PR do intervalo");
  afirmar(chamadas("PesoBlame").length === 1 && chamadas("PesoBlame")[0].variaveis.oid === "mm1", "blame só com o merge-base da PR do intervalo");
  afirmar(x.c.prsComBugRecente === 1 && x.c.blameIndisponivel === 0, "o desconto da PR do intervalo vale (prsComBugRecente 1)");

  console.log("desempenho — 800 PRs com latência");
  const grande800 = gerar(400);
  const latencia = { padrao: 50, PesoBusca: 350, PesoReferenciasLote: 350, PesoComentariosLote: 170, PesoEdicoesLote: 170, PesoBlame: 115, Compare: 80 };
  mundo({ ...grande800, latencia });
  const t0 = Date.now();
  const gr = calcularGerado();
  const parede = Date.now() - t0;
  afirmar(gr.r.status === 0 && gr.c.prs === 800 && gr.c.noProject === 400 && gr.c.bugs === 40, `800 PRs, 400 cards no Project, 40 bugs (${gr.r.status}/${gr.c?.prs}/${gr.c?.noProject}/${gr.c?.bugs})`);
  afirmar(parede <= 30000, `tempo de parede ≤ 30 s (${(parede / 1000).toFixed(1)} s)`);
  const eventos = log().flatMap((l) => [[l.inicio, 1], [l.fim, -1]]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let vivosAgora = 0;
  let maximo = 0;
  for (const [, delta] of eventos) {
    vivosAgora += delta;
    maximo = Math.max(maximo, vivosAgora);
  }
  afirmar(maximo >= 2 && maximo <= 6, `máximo de chamadas simultâneas entre 2 e 6 (${maximo})`);
  afirmar(chamadas("PesoComentariosLote").length === 16 && chamadas("PesoReferenciasLote").length === 40 && chamadas("PesoComentarios").length === 0 && chamadas("PesoReferencias").length === 0, `16 lotes de comentários e 40 de referências, sem consulta por issue (${chamadas("PesoComentariosLote").length}/${chamadas("PesoReferenciasLote").length})`);
  afirmar(chamadas("PesoEdicoesLote").length === 10, `10 lotes de edições (${chamadas("PesoEdicoesLote").length})`);
  afirmar(chamadas("Compare").length === 80 && chamadas("PesoBlame").length === 80 && gr.c.blameIndisponivel === 0, "80 compare e 80 blame, nenhum indisponível");
  afirmar(gr.c.chamadasGh === log().length, `chamadasGh = linhas do log (${gr.c.chamadasGh}/${log().length})`);
  mundo({ ...gerar(10), latencia });
  const serial = calcularGerado(["--paralelo", "1"]);
  const eventosSerial = log().flatMap((l) => [[l.inicio, 1], [l.fim, -1]]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let vivosSerial = 0;
  let maximoSerial = 0;
  for (const [, delta] of eventosSerial) {
    vivosSerial += delta;
    maximoSerial = Math.max(maximoSerial, vivosSerial);
  }
  afirmar(serial.r.status === 0 && serial.c.noProject === 10 && maximoSerial === 1, `--paralelo 1: no máximo 1 chamada simultânea (${maximoSerial})`);

  mundo({ projeto: projetoCom([]), errosComSaidaZero: "PesoDono" });
  x = calcular();
  afirmar(x.r.status === 2 && x.saida.includes("em PesoDono") && !x.saida.includes("loja"), "errors com saída 0 sem `parcial` → código 2");

  console.log("argumentos");
  const cod = (args) => rodar(args).status;
  afirmar(cod(["calcular", ...BASE.map((v) => (v === "2026-11-02" ? "2026-02-30" : v))]) === 2, "data impossível → 2");
  afirmar(cod(["calcular", ...BASE.map((v) => (v === "2026-11-08" ? "2026-11-01" : v))]) === 2, "--ate anterior a --desde → 2");
  afirmar(cod(["calcular", ...BASE, "--criar-campos"]) === 2, "--criar-campos sem --gravar → 2");
  afirmar(cod(["calcular", ...BASE, "--saida", "x.md"]) === 2, "--saida em calcular → 2");
  afirmar(cod(["relatorio", ...BASE, "--detalhe"]) === 2, "--detalhe em relatorio → 2");
  afirmar(cod(["calcular", ...BASE, "--gravar", "--gravar"]) === 2, "opção repetida → 2");
  afirmar(cod(["calcular", ...BASE.slice(0, 7), "--ate"]) === 2, "opção sem valor → 2");
  afirmar(cod(["calcular", ...BASE, "--nada"]) === 2, "opção desconhecida → 2");
  afirmar(cod(["calcular", ...BASE.map((v) => (v === "7" ? "0" : v))]) === 2, "--project 0 → 2");
  afirmar(cod(["calcular", "--regras", arqRegras]) === 2 && cod(["nada"]) === 2 && cod([]) === 2, "faltando opção ou subcomando desconhecido → 2");
  afirmar(cod(["relatorio", ...BASE, "--formato", "xml"]) === 2, "--formato inválido → 2");
  afirmar(["0", "17", "x", "-1", "1.5"].every((v) => cod(["calcular", ...BASE, "--paralelo", v]) === 2), "--paralelo 0, 17, x, -1 e 1.5 → 2");
  afirmar(cod(["calcular", ...BASE, "--paralelo"]) === 2 && cod(["calcular", ...BASE, "--paralelo", "2", "--paralelo", "3"]) === 2, "--paralelo sem valor ou repetido → 2");
  mundo({ projeto: projetoCom([]) });
  afirmar(cod(["calcular", ...BASE, "--paralelo", "3"]) === 0 && cod(["relatorio", ...BASE, "--paralelo", "16"]) === 0, "--paralelo 3 e 16 aceitos nos dois subcomandos");
  afirmar(cod(["constructor", ...BASE]) === 2 && cod(["toString", ...BASE]) === 2, "subcomando com nome do protótipo de Object → 2");

  // Por último: `abortar()` vale para o resto do processo.
  console.log("abortar — nenhum gh nasce depois do erro fatal");
  mundo({ latencia: { PesoDono: 300 } });
  gh.definirParalelo(1);
  const antesDoAborto = gh.chamadasFeitas();
  const emVoo = gh.dono("org-z").then(() => "ok", (e) => e.message);
  const naFila = gh.dono("org-z").then(() => "ok", (e) => e.message);
  await new Promise((resolve) => setTimeout(resolve, 50));
  gh.abortar();
  await gh.drenar();
  afirmar((await emVoo) === "ok" && (await naFila) === "peso: abortado" && gh.chamadasFeitas() - antesDoAborto === 1, "a chamada em voo termina, a da fila do semáforo não inicia gh (1 processo)");
} finally {
  rmSync(raiz, { recursive: true, force: true });
}

console.log(falhas === 0 ? "\ntudo certo" : `\n${falhas} falha(s)`);
process.exit(falhas === 0 ? 0 : 1);
