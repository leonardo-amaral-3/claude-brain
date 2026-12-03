#!/usr/bin/env node
// Testa scripts/skills-comum.mjs numa cópia temporária de plugins/ — o repo nunca é escrito.
// Uso: node scripts/skills-comum-teste.mjs [caminho-do-script]   (padrão: o skills-comum.mjs ao lado)
// Sai 0 se todos os cenários passam, 1 se algum falha.
import { cpSync, mkdtempSync, readFileSync, writeFileSync, rmSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const aqui = dirname(fileURLToPath(import.meta.url));
const root = join(aqui, "..");
const script = resolve(process.argv[2] ?? join(aqui, "skills-comum.mjs"));
const CABECALHOS = ["## Como perguntar e como aprovar", "## Convenções de saída"];

let falhas = 0;
function afirmar(ok, msg) {
  console.log(`  ${ok ? "ok  " : "FALHA"} ${msg}`);
  if (!ok) falhas++;
}

// Monta <tmp>/plugins e <tmp>/scripts/skills-comum.mjs; o script acha a raiz pelo pai da pasta dele.
function copiaTemporaria() {
  const dir = mkdtempSync(join(tmpdir(), "skills-comum-"));
  cpSync(join(root, "plugins"), join(dir, "plugins"), { recursive: true });
  cpSync(script, join(dir, "scripts", "skills-comum.mjs"));
  return dir;
}

function rodar(dir, ...args) {
  const r = spawnSync(process.execPath, [join(dir, "scripts", "skills-comum.mjs"), ...args], { encoding: "utf8" });
  return { codigo: r.status, saida: r.stdout + r.stderr };
}

// Um alvo é uma skill do plugin gm (pelo nome) ou um caminho dentro de skills/ terminado em .md (os passos).
const arquivoDe = (dir, alvo) => join(dir, "plugins", "gm", "skills", alvo.endsWith(".md") ? alvo : join(alvo, "SKILL.md"));
const ler = (dir, alvo) => readFileSync(arquivoDe(dir, alvo), "utf8");
const escrever = (dir, alvo, texto) => writeFileSync(arquivoDe(dir, alvo), texto);
const ocorrencias = (texto, linha) => texto.split("\n").filter((l) => l === linha).length;
// Todo alvo do carimbo: as gm-*, a esteira e os passos dela.
const nomesSkills = (dir) => [
  ...["card", "release", "triage"],
  "esteira",
  ...readdirSync(join(dir, "plugins", "gm", "skills", "esteira", "passos")).filter((n) => n.endsWith(".md")).map((n) => `esteira/passos/${n}`),
];

// Região de um cabeçalho: do cabeçalho até o próximo "## " (as skills de teste não têm "## " em cerca
// dentro dos blocos — ver spec Área 3).
function regiao(linhas, cabecalho) {
  const h = linhas.indexOf(cabecalho);
  let fim = linhas.findIndex((l, i) => i > h && l.startsWith("## "));
  if (fim === -1) fim = linhas.length;
  return { h, fim };
}

// Cenário 1 — a fonte ganha uma seção nova e só o release tem o cabeçalho dela.
{
  console.log("cenário 1: fonte com uma seção a mais, só release com ela");
  const dir = copiaTemporaria();
  try {
    const fonte = join(dir, "plugins", "gm", "skills", "_comum", "convencoes.md");
    writeFileSync(fonte, readFileSync(fonte, "utf8").replace(/\n*$/, "\n\n## Seção nova\n\nTexto da seção nova.\n"));
    escrever(dir, "release", ler(dir, "release").replace(/\n*$/, "\n\n## Seção nova\n\nrascunho\n"));
    const antes = Object.fromEntries(nomesSkills(dir).map((n) => [n, ler(dir, n)]));

    const r = rodar(dir);
    afirmar(r.codigo === 1, `carimbo sai 1 com skill incompleta (saiu ${r.codigo})`);
    afirmar(/card: blocos incompletos \(falta Seção nova\)/.test(r.saida), "nomeia card como incompleta");
    afirmar(nomesSkills(dir).filter((n) => n !== "release").every((n) => ler(dir, n) === antes[n]),
      "nenhuma skill incompleta foi escrita (card: " +
        `${antes["card"].split("\n").length} → ${ler(dir, "card").split("\n").length} linhas)`);
    const release = ler(dir, "release");
    afirmar(release.includes("## Seção nova\n\nTexto da seção nova.\n") && ocorrencias(release, "## Seção nova") === 1,
      "release, que tem todas, recebe a nova uma vez");
    const c = rodar(dir, "--check");
    afirmar(c.codigo === 1, `--check sai 1 com skill incompleta (saiu ${c.codigo})`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// Cenário 2 — triage com os dois blocos em ordem inversa e os dois divergentes.
{
  console.log("cenário 2: triage com os blocos em ordem inversa, os dois divergentes");
  const dir = copiaTemporaria();
  try {
    const original = ler(dir, "triage");
    const linhas = original.split("\n");
    const a = regiao(linhas, CABECALHOS[0]);
    const b = regiao(linhas, CABECALHOS[1]);
    const [p, q] = a.h < b.h ? [a, b] : [b, a];
    const blocoP = linhas.slice(p.h, p.fim).map((l, i) => (i === 2 ? l + " DIVERGE" : l));
    const blocoQ = linhas.slice(q.h, q.fim).map((l, i) => (i === 2 ? l + " DIVERGE" : l));
    if (q.fim === linhas.length && blocoQ.at(-1) !== "") blocoQ.push("");
    if (p.fim === linhas.length && blocoP.at(-1) !== "") blocoP.push("");
    const invertido = [...linhas.slice(0, p.h), ...blocoQ, ...linhas.slice(p.fim, q.h), ...blocoP, ...linhas.slice(q.fim)];
    escrever(dir, "triage", invertido.join("\n"));
    const linhasAntes = invertido.length;

    const r = rodar(dir);
    afirmar(r.codigo === 0, `carimbo sai 0 (saiu ${r.codigo})`);
    const depois = ler(dir, "triage");
    afirmar(CABECALHOS.every((c) => ocorrencias(depois, c) === 1), "cada cabeçalho aparece uma vez");
    afirmar(!depois.includes("DIVERGE"), "as duas divergências foram carimbadas por cima");
    const linhasDepois = depois.split("\n").length;
    afirmar(Math.abs(linhasDepois - linhasAntes) <= 1, `sem duplicação (${linhasAntes} → ${linhasDepois} linhas)`);
    const c = rodar(dir, "--check");
    afirmar(c.codigo === 0, `--check sai 0 depois do carimbo (saiu ${c.codigo})`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// Cenário 3 — bloco opcional: só as skills que já têm o cabeçalho o recebem, e sem "todos ou nenhum".
{
  console.log("cenário 3: bloco opcional carimbado só onde há o cabeçalho");
  const dir = copiaTemporaria();
  try {
    const cab = "## Ambiente na entrada";
    const fonte = join(dir, "plugins", "gm", "skills", "_comum", "opcionais.md");
    writeFileSync(fonte, readFileSync(fonte, "utf8").replace(/\n*$/, "\n\nLinha nova do bloco opcional.\n"));
    const antes = Object.fromEntries(nomesSkills(dir).map((n) => [n, ler(dir, n)]));
    const comCab = nomesSkills(dir).filter((n) => antes[n].split("\n").includes(cab));
    afirmar(comCab.length >= 2 && comCab.includes("esteira/passos/entregar.md") && comCab.includes("esteira/passos/implementar.md"),
      `o cabeçalho está em ${comCab.join(", ")}`);

    const c = rodar(dir, "--check");
    afirmar(c.codigo === 1 && /esteira\/passos\/entregar · Ambiente na entrada · divergente/.test(c.saida), `--check acusa o opcional divergente (saiu ${c.codigo})`);
    const r = rodar(dir);
    afirmar(r.codigo === 0, `carimbo sai 0 (saiu ${r.codigo})`);
    for (const n of nomesSkills(dir)) {
      const texto = ler(dir, n);
      if (comCab.includes(n)) {
        afirmar(texto.includes("Linha nova do bloco opcional.") && ocorrencias(texto, cab) === 1, `${n} recebeu o opcional uma vez`);
      } else {
        afirmar(texto === antes[n] && !texto.includes("Linha nova do bloco opcional."), `${n} sem o cabeçalho ficou intacta`);
      }
    }
    afirmar(rodar(dir, "--check").codigo === 0, "--check sai 0 depois do carimbo");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// Cenário 4 — o mesmo cabeçalho nas duas fontes é erro de leitura (código 2), e nada é escrito.
{
  console.log("cenário 4: cabeçalho nas duas fontes → 2");
  const dir = copiaTemporaria();
  try {
    const fonte = join(dir, "plugins", "gm", "skills", "_comum", "convencoes.md");
    writeFileSync(fonte, readFileSync(fonte, "utf8").replace(/\n*$/, "\n\n## Ambiente na entrada\n\nduplicado\n"));
    const antes = Object.fromEntries(nomesSkills(dir).map((n) => [n, ler(dir, n)]));
    for (const args of [[], ["--check"]]) {
      const r = rodar(dir, ...args);
      afirmar(r.codigo === 2 && /uma fonte só/.test(r.saida), `${args[0] ?? "carimbo"} sai 2 nomeando o cabeçalho (saiu ${r.codigo})`);
    }
    afirmar(nomesSkills(dir).every((n) => ler(dir, n) === antes[n]), "nenhuma skill foi escrita");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// Cenário 5 — trecho de 9 palavras de uma fonte repetido à mão fora dos blocos → --check sai 1.
{
  console.log("cenário 5: trecho duplicado fora do bloco → 1");
  const dir = copiaTemporaria();
  try {
    afirmar(rodar(dir, "--check").codigo === 0, "ponto de partida: --check sai 0");
    const fontes = [
      ["convencoes.md", "No batching, no `multiSelect`. Each answer arrives with the previous ones already settled"],
      ["opcionais.md", "Before the first test, build or commit — a broken environment found halfway costs the minutes"],
    ];
    for (const [arquivo, frase] of fontes) {
      const original = ler(dir, "card");
      escrever(dir, "card", original.replace(/\n*$/, `\n\n## Notas\n\nlinha anterior\n${frase}\n`));
      const c = rodar(dir, "--check");
      const linha = ler(dir, "card").split("\n").findIndex((l) => l === frase) + 1;
      afirmar(c.codigo === 1, `trecho de ${arquivo} repetido → --check sai 1 (saiu ${c.codigo})`);
      afirmar(c.saida.includes(`plugins/gm/skills/card/SKILL.md:${linha} `) && c.saida.includes(arquivo),
        `acusa skill:linha (${linha}) e a fonte ${arquivo}`);
      escrever(dir, "card", original);
    }
    // 8 palavras seguidas não acusam; a formatação (crases, negrito, caixa) não esconde a repetição.
    const original = ler(dir, "card");
    escrever(dir, "card", original.replace(/\n*$/, "\n\n## Notas\n\nNo batching, no multiSelect. Each answer arrives with\n"));
    afirmar(rodar(dir, "--check").codigo === 0, "8 palavras seguidas não acusam");
    escrever(dir, "card", original.replace(/\n*$/, "\n\n## Notas\n\n**NO BATCHING**, `no multiSelect`. _Each_ answer arrives with the previous ones already\n"));
    afirmar(rodar(dir, "--check").codigo === 1, "caixa, crases e negrito não escondem o trecho");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// Cenário 6 — um passo da esteira com os cabeçalhos é carimbado; um sem nenhum (o qa.md) fica intocado.
{
  console.log("cenário 6: passo com cabeçalhos é carimbado, passo sem cabeçalho fica intocado");
  const dir = copiaTemporaria();
  try {
    const fonte = readFileSync(join(dir, "plugins", "gm", "skills", "_comum", "convencoes.md"), "utf8");
    const novo = "esteira/passos/novo.md";
    const proprio = "# Passo novo\n\nTexto próprio do passo.\n\n## Fechamento do passo\n\nPROXIMO: passo:<id>\n\n";
    escrever(dir, novo, `${proprio}## Como perguntar e como aprovar\n\nvelho\n\n## Convenções de saída\n\n## Modo despachado\n`);
    const qaAntes = ler(dir, "esteira/passos/qa.md");
    afirmar(!CABECALHOS.some((c) => qaAntes.split("\n").includes(c)), "ponto de partida: qa.md sem cabeçalho comum");

    const r = rodar(dir);
    afirmar(r.codigo === 0, `carimbo sai 0 (saiu ${r.codigo})`);
    afirmar(/esteira\/passos\/novo · Como perguntar e como aprovar · carimbado/.test(r.saida), "o passo novo aparece como carimbado");
    afirmar(/esteira\/passos\/qa: sem bloco/.test(r.saida), "o qa.md aparece como sem bloco");
    const depois = ler(dir, novo);
    afirmar(depois.startsWith(proprio), "o texto próprio do passo (antes dos blocos) ficou intacto");
    afirmar(!depois.includes("\nvelho\n"), "o corpo velho foi carimbado por cima");
    const primeiraLinhaDaFonte = fonte.split("\n").find((l, i, ls) => i > 0 && ls[i - 1] === "" && ls.slice(0, i).includes(CABECALHOS[0]) && l.trim());
    afirmar(depois.includes(primeiraLinhaDaFonte), "o corpo da fonte entrou no passo");
    afirmar(ler(dir, "esteira/passos/qa.md") === qaAntes, "qa.md intocado");
    const c = rodar(dir, "--check");
    afirmar(c.codigo === 0 && /esteira\/passos\/novo · Modo despachado · igual/.test(c.saida), `--check sai 0 e lista o passo como igual (saiu ${c.codigo})`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

console.log(falhas === 0 ? "todos os cenários passam" : `${falhas} afirmação(ões) falharam`);
process.exit(falhas === 0 ? 0 : 1);
