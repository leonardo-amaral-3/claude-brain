#!/usr/bin/env node
// Testa o bloco `## Política do workspace` das cinco que o levam (três skills `gm-*` e dois passos da
// `esteira`, que herdaram o bloco do gm-hotfix, do gm-spec e do gm-implement na F4b do #113) e a saída de `politica --cwd` que elas
// leem (F2 do #100), sem rede, sem `gh` e sem `claude`. Molde: scripts/gm-spec-sensivel-teste.mjs.
// Uso: node scripts/politica-teste.mjs [--pack <pasta do pack privado> --referencia <pasta congelada>]
// Sai 0 se tudo passa, 1 se algum caso falha (vermelho: a PR não abre), 2 se o ambiente não deixa medir.
// Modo privado (só na máquina do mantenedor): confere que nenhum arquivo de `<referencia>/blocos/dados/`
// aparece mais no texto das cinco (R2.1) e que a saída de `politica` com o pack privado contém cada
// um deles, ao pé da letra (R2.2). Sem as duas flags, só o modo público, que depende só do repo.
// Todo caso que chama o CLI exporta `BRAIN_WORKSPACES` para um arquivo temporário: nunca lê a config viva.
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const aqui = dirname(fileURLToPath(import.meta.url));
const raiz = join(aqui, "..");
const resolvedor = join(raiz, "plugins", "gm", "lib", "config-efetiva.cjs");

let falhas = 0;
function afirmar(ok, msg) {
  console.log(`  ${ok ? "ok  " : "FALHA"} ${msg}`);
  if (!ok) falhas++;
}

const SEIS = ["gm-triage", "gm-card", "gm-release", "esteira/passos/especificar.md", "esteira/passos/implementar.md"];
const CABECALHO = "## Política do workspace";
// Os nove marcadores do bloco, na forma que as skills escrevem.
const MARCADORES = ["⟨fluxo crítico⟩", "⟨S1⟩", "⟨critério expedite⟩", "⟨S2⟩", "⟨S3⟩", "⟨janelas⟩", "⟨prazos externos⟩", "⟨evidências⟩", "⟨categorias sensíveis⟩"];

// Um nome terminado em `.md` é um passo da `esteira`; o resto é a pasta de uma skill.
// Os nomes de skill daqui são os da instalação legada (`gm-triage`); no repo a pasta não tem o prefixo `gm-`.
const pastaNoRepo = (nome) => nome.replace(/^gm-/, "");
const skill = (nome) => readFileSync(nome.endsWith(".md") ? join(raiz, "plugins", "gm", "skills", nome) : join(raiz, "plugins", "gm", "skills", pastaNoRepo(nome), "SKILL.md"), "utf8");
const tmp = mkdtempSync(join(tmpdir(), "politica-teste-"));
process.on("exit", () => rmSync(tmp, { recursive: true, force: true }));

// `politica --cwd` com um brain-workspaces.json temporário que aponta `pack` (ou nenhum), e o CLAUDE_CONFIG_DIR
// também temporário, para o ambiente do filho nunca herdar a config viva.
function politica(pack, cwd = "/ws/x") {
  const arquivo = join(tmp, `ws-${Math.random().toString(36).slice(2)}.json`);
  writeFileSync(arquivo, JSON.stringify({ workspaces: [{ nome: "ws", prefixo: "/ws", ...(pack ? { pack } : {}) }] }));
  const env = { PATH: process.env.PATH, HOME: tmp, CLAUDE_CONFIG_DIR: tmp, BRAIN_WORKSPACES: arquivo };
  return spawnSync(process.execPath, [resolvedor, "politica", "--cwd", cwd], { env, encoding: "utf8", timeout: 30000 });
}

if (!existsSync(resolvedor)) {
  console.error(`não encontrei ${resolvedor}`);
  process.exit(2);
}

console.log("o bloco existe, carimbado, nas cinco");
{
  const fonte = readFileSync(join(raiz, "plugins", "gm", "skills", "_comum", "opcionais.md"), "utf8");
  const bloco = fonte.split("\n## ").find((s) => s.startsWith("Política do workspace\n"));
  afirmar(bloco !== undefined, "plugins/gm/skills/_comum/opcionais.md tem a seção Política do workspace");
  const corpo = bloco === undefined ? "" : bloco.split("\n").slice(1).join("\n").replace(/\n+$/, "");
  for (const nome of SEIS) {
    const texto = skill(nome);
    const vezes = texto.split("\n").filter((l) => l === CABECALHO).length;
    afirmar(vezes === 1, `${nome}: o cabeçalho aparece uma vez`);
    afirmar(corpo !== "" && texto.includes(corpo), `${nome}: o corpo é o da fonte, byte a byte`);
  }
  afirmar(MARCADORES.every((m) => corpo.includes(m)), "o bloco define os nove marcadores");
  afirmar(corpo.includes("config-efetiva.cjs\" politica --cwd") && corpo.includes("PARADA: política do workspace ilegível"), "o bloco manda rodar `politica --cwd` e parar se falhar");
}

console.log("cada marcador usado é um dos nove, e cada skill usa ao menos um");
{
  for (const nome of SEIS) {
    const texto = skill(nome);
    // O bloco carimbado cita os nove; o que conta aqui é o resto da skill.
    const i = texto.indexOf(`\n${CABECALHO}\n`);
    const fim = texto.indexOf("\n## ", i + 1);
    const fora = texto.slice(0, i) + (fim === -1 ? "" : texto.slice(fim));
    const usados = [...fora.matchAll(/⟨[^⟩\n]*⟩/g)].map((m) => m[0]);
    const estranhos = usados.filter((m) => !MARCADORES.includes(m));
    afirmar(usados.length > 0, `${nome}: usa ao menos um marcador (${new Set(usados).size} distintos)`);
    afirmar(estranhos.length === 0, `${nome}: nenhum marcador fora dos nove${estranhos.length ? ` (${estranhos.join(", ")})` : ""}`);
  }
}

console.log("as trocas pontuais (R2.1)");
{
  const triage = skill("gm-triage");
  afirmar(!/\*\*Módulo\*\* — [A-Z]/.test(triage), "gm-triage: sem a lista literal de módulos");
  afirmar(triage.includes("as opções do campo `Módulo` na seção `## Board`"), "gm-triage: manda ler o campo Módulo do `## Board`");
  for (const nome of ["gm-card", "gm-release", "gm-triage"]) {
    const texto = skill(nome);
    afirmar(texto.includes("nao assuma o de outro workspace") && !/nao assuma o da \w/.test(texto), `${nome}: "não assuma o de outro workspace"`);
  }
  const release = skill("gm-release");
  afirmar(release.includes("⟨critério expedite⟩") && release.includes("**S1 criterion**"), "gm-release (modo S1): o critério do trilho é o marcador, sob **S1 criterion**");
  afirmar(release.includes("block the affected tenant or record"), "gm-release (modo S1): contenção sem termo de domínio");
  const spec = skill("esteira/passos/especificar.md");
  afirmar(spec.includes('sensivel.mjs" --categorias --spec <path>'), "passo especificar: pede as categorias ao --categorias");
  afirmar(skill("esteira/passos/implementar.md").includes("**S1 live in production** (⟨S1⟩)"), "passo implementar: o S1 vivo é o marcador");
}

console.log("politica --cwd com o pack de exemplo é o texto esperado literal");
{
  const esperado = `Política: preset gm-github@1 · pack exemplo-comercio@1.0.0
### Fluxo crítico
a venda
### Severidade
- **S1** — venda parada ou dado corrompido em produção. Sem workaround, ou o workaround é reparar dado à mão.
  Critério do trilho expedite (precisa de ao menos um, em produção):
  - venda parada — o cliente não consegue fechar nem pagar um pedido; ou
  - dado corrompido — o sistema gravou algo errado que exige reparo, e cada minuto aberto amplia o estrago.
- **S2** — resultado errado ou fluxo travado, **com** workaround praticável.
- **S3** — incômodo, cosmético, ou dor sem prazo.
### Janelas de negócio
Na semana da Black Friday, o que atrapalha o checkout sobe uma faixa e cai de volta depois dela.
### Prazos externos
Black Friday, contrato
### Evidências
nº do pedido, data e hora, loja, print, trecho do log
### Categorias sensíveis
- \`dado\` — dado: A mudança descrita nesta spec altera dados já gravados, o formato em que são gravados, ou como dados existentes são lidos, tratados ou apagados?
- \`precificacao\` — precificação: A mudança descrita nesta spec altera como um preço, desconto ou frete é calculado?
- \`deploy\` — deploy: A mudança descrita nesta spec altera como o sistema é implantado: infraestrutura, configuração de ambiente, pipeline de deploy ou o processo de instalação?
- \`migration\` — migration: A mudança descrita nesta spec inclui uma migration: mudança de schema, de formato em disco, ou script que converte dados existentes?
`;
  const r = politica(join(raiz, "packs", "exemplo-comercio"));
  afirmar(r.status === 0 && r.stdout === esperado, `saída igual ao texto esperado (saiu ${r.status})`);
  // Cada seção que um marcador lê está na saída.
  afirmar(["### Fluxo crítico", "### Severidade", "### Janelas de negócio", "### Prazos externos", "### Evidências", "### Categorias sensíveis", "Critério do trilho expedite"].every((t) => r.stdout.includes(t)), "a saída traz cada seção que os marcadores leem");

  const sem = politica(null);
  afirmar(sem.status === 0 && sem.stdout.startsWith("Política: preset gm-github@1 · sem pack\n") && sem.stdout.includes("Nenhuma janela declarada"), "sem pack: preset sem pack e sem janelas");

  const ruim = politica(join(tmp, "nao-existe"));
  afirmar(ruim.status === 1 && ruim.stdout === "" && ruim.stderr !== "", "pack ilegível: código 1, stdout vazio e a causa no stderr (a skill para)");
}

// Modo privado ------------------------------------------------------------------------------------
const flag = (nome) => {
  const i = process.argv.indexOf(nome);
  return i === -1 ? undefined : process.argv[i + 1];
};
const pack = flag("--pack");
const referencia = flag("--referencia");
if ((pack === undefined) !== (referencia === undefined)) {
  console.error("--pack e --referencia andam juntos");
  process.exit(2);
}
if (pack !== undefined) {
  console.log(`modo privado: blocos/dados da referência (${referencia})`);
  const pasta = join(referencia, "blocos", "dados");
  let arquivos = [];
  try {
    arquivos = readdirSync(pasta).sort();
  } catch (erro) {
    console.error(`não consegui ler ${pasta}: ${erro.message}`);
    process.exit(2);
  }
  if (arquivos.length === 0) {
    console.error(`${pasta} está vazia`);
    process.exit(2);
  }
  const textos = Object.fromEntries(arquivos.map((a) => [a, readFileSync(join(pasta, a), "utf8").replace(/\n+$/, "")]));
  const todas = SEIS.map(skill).join("\n");
  const saida = politica(pack);
  afirmar(saida.status === 0, `politica --cwd com o pack privado sai 0 (saiu ${saida.status})`);
  for (const [arquivo, texto] of Object.entries(textos)) {
    afirmar(texto !== "" && !todas.includes(texto), `${arquivo}: não aparece mais no texto das cinco (R2.1)`);
    afirmar(saida.stdout.includes(texto), `${arquivo}: está na saída de politica --cwd com o pack privado (R2.2)`);
  }
}

console.log(falhas === 0 ? "\ntudo certo" : `\n${falhas} falha(s)`);
process.exit(falhas === 0 ? 0 : 1);
