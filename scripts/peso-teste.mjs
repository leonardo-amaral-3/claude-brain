#!/usr/bin/env node
// Testa peso/regua.mjs (card #96) sem rede e sem framework (padrão de gm-release-trem-teste.mjs).
// Só os cenários puros: escala e dimensões, previsto pela spec, patch, card da PR, crédito, semana e os
// erros do arquivo de regras. Tudo inventado (`loja`, `motor-a`, `pessoa-alfa`). Nada fora de tmpdir().
// Uso: node scripts/peso-teste.mjs
// Sai 0 se todos os cenários passam, 1 se algum falha.
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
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
  semanaDe,
} from "../peso/regua.mjs";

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

  console.log("semanaDe");
  afirmar(semanaDe("2026-11-30T10:00:00Z") === "2026-11-30", "segunda → ela mesma");
  afirmar(semanaDe("2026-11-29T23:59:59Z") === "2026-11-23", "domingo → segunda anterior");
  afirmar(semanaDe("2026-12-02") === "2026-11-30", "quarta → segunda, aceita só a data");
  afirmar(semanaDe("2026-12-01T00:00:00Z") === "2026-11-30", "terça 00:00Z");

  console.log("regras — erros");
  const mexe = (fn) => JSON.stringify(fn(JSON.parse(exemploTexto)));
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
} finally {
  rmSync(raiz, { recursive: true, force: true });
}

console.log(falhas === 0 ? "\ntudo certo" : `\n${falhas} falha(s)`);
process.exit(falhas === 0 ? 0 : 1);
