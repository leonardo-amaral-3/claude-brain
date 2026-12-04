#!/usr/bin/env node
// Testa skills/_esteira/lib/sensivel.mjs sem rede e sem framework (padrão de skills-comum-teste.mjs).
// Uso: node scripts/gm-spec-sensivel-teste.mjs [--referencia <pasta congelada>]
// Sai 0 se todos os cenários passam, 1 se algum falha. `--referencia` é o modo privado (só na máquina do
// mantenedor): confere que `--consultar` reproduz cada linha de `<pasta>/consultar.jsonl` (R2.4); sem a
// flag, esse caso não roda.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const aqui = dirname(fileURLToPath(import.meta.url));
const caminhoModulo = join(aqui, "..", "plugins", "gm", "skills", "_esteira", "lib", "sensivel.mjs");
const modulo = await import(pathToFileURL(caminhoModulo).href);
const { carregarJev, politicaDaSpec, lerArgumentos, EXTENSO, motivoDoJev } = modulo;

// As categorias de hoje, com o preset e o pack de exemplo juntos: `dado`, a do pack (fictícia), `deploy`
// e `migration`. O módulo não tem mais lista fixa; os casos abaixo passam a lista explícita, e estes
// quatro invólucros só poupam repeti-la em cada chamada.
const CATEGORIAS = ["dado", "precificacao", "deploy", "migration"];
const PERGUNTAS = {
  dado: "A mudança descrita nesta spec altera dados já gravados, o formato em que são gravados, ou como dados existentes são lidos, tratados ou apagados?",
  precificacao: "A mudança descrita nesta spec altera como um preço, desconto ou frete é calculado?",
  deploy: "A mudança descrita nesta spec altera como o sistema é implantado: infraestrutura, configuração de ambiente, pipeline de deploy ou o processo de instalação?",
  migration: "A mudança descrita nesta spec inclui uma migration: mudança de schema, de formato em disco, ou script que converte dados existentes?",
};
const POLITICA_4 = CATEGORIAS.map((id) => ({ id, rotulo: id, pergunta: PERGUNTAS[id] }));
const classificar = (o) => modulo.classificar({ categorias: POLITICA_4, ...o });
const decidir = (o) => modulo.decidir({ categorias: CATEGORIAS, ...o });
const unir = (anterior, atual, categorias = CATEGORIAS) => modulo.unir(anterior, atual, categorias);
const montarLinha = (motivos, categorias = CATEGORIAS) => modulo.montarLinha(motivos, categorias);

// Uma "instalação" de brinquedo: o `sensivel.mjs` em `<casa>/skills/_esteira/lib/` e o resolvedor em
// `<casa>/hooks/`, como em `~/.claude/`. O pack é fictício (`precificacao`) e o `BRAIN_WORKSPACES` é
// sempre um arquivo temporário, para nenhum caso ler a config viva da máquina.
function instalar(casa, { comPack = true, comResolvedor = true } = {}) {
  mkdirSync(join(casa, "skills", "_esteira", "lib"), { recursive: true });
  mkdirSync(join(casa, "hooks"), { recursive: true });
  const script = join(casa, "skills", "_esteira", "lib", "sensivel.mjs");
  copyFileSync(caminhoModulo, script);
  copyFileSync(join(dirname(caminhoModulo), "caminhos.mjs"), join(dirname(script), "caminhos.mjs")); // o helper que acha o resolvedor
  if (comResolvedor) copyFileSync(join(aqui, "..", "plugins", "brain", "hooks", "config-efetiva.cjs"), join(casa, "hooks", "config-efetiva.cjs"));
  const pack = { schemaVersion: 1, id: "loja-teste", version: "1.0.0", politica: {
    categoriasSensiveis: [{ id: "precificacao", rotulo: "precificação", pergunta: PERGUNTAS.precificacao }],
    ordemCategorias: ["dado", "precificacao", "deploy", "migration"] } };
  mkdirSync(join(casa, "pack"), { recursive: true });
  writeFileSync(join(casa, "pack", "pack.json"), JSON.stringify(pack));
  const workspaces = join(casa, "brain-workspaces.json");
  writeFileSync(workspaces, JSON.stringify({ workspaces: [{ nome: "loja", prefixo: join(casa, "ws"), ...(comPack ? { pack: join(casa, "pack") } : {}) }] }));
  return { script, ambiente: { PATH: process.env.PATH, HOME: casa, CLAUDE_CONFIG_DIR: casa, BRAIN_WORKSPACES: workspaces } };
}

let falhas = 0;
function afirmar(ok, msg) {
  console.log(`  ${ok ? "ok  " : "FALHA"} ${msg}`);
  if (!ok) falhas++;
}
const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// Monta um objeto com o mesmo valor nas quatro categorias, e permite trocar algumas.
const nas4 = (valor, trocas = {}) => Object.fromEntries(CATEGORIAS.map((c) => [c, c in trocas ? trocas[c] : valor]));
const nao = (confianca) => ({ estado: "ok", resposta: "nao", confianca });
const sim = (confianca) => ({ estado: "ok", resposta: "sim", confianca });
const indisponivel = { estado: "indisponivel", motivo: "teste" };

console.log("decidir: a regra de CA1, fechada por inversão");
{
  let r = decidir({ autor: nas4("nao"), jev: nas4(nao(0.95)) });
  afirmar(r.sensivel === false && igual(r.motivos, []), "autor nao ×4 e Jev nao 0,95 ×4 → não sensível, sem motivos");

  r = decidir({ autor: nas4("nao", { dado: "sim" }), jev: nas4(nao(0.99)) });
  afirmar(igual(r.motivos, ["autor"]) && r.sensivel, "autor dado=sim, Jev nao 0,99 → só autor (o Jev não dispensa)");
  afirmar(igual(r.categorias.dado.motivos, ["autor"]) && igual(r.categorias.deploy.motivos, []), "o motivo fica só na categoria afetada");

  r = decidir({ autor: nas4("nao"), jev: nas4(nao(0.95), { deploy: sim(0.6) }) });
  afirmar(igual(r.motivos, ["jev-sim"]) && igual(r.categorias.deploy.motivos, ["jev-sim"]), "Jev deploy sim 0,60 → jev-sim em deploy");

  r = decidir({ autor: nas4("nao"), jev: nas4(nao(0.95), { deploy: sim(0.01) }) });
  afirmar(igual(r.motivos, ["jev-sim"]), "Jev sim vale em qualquer confiança");

  r = decidir({ autor: nas4("nao"), jev: nas4(nao(0.95), { migration: nao(0.89) }) });
  afirmar(igual(r.motivos, ["confianca-baixa"]), "Jev migration nao 0,89 → confiança baixa");
  r = decidir({ autor: nas4("nao"), jev: nas4(nao(0.95), { migration: nao(0.9) }) });
  afirmar(r.sensivel === false, "Jev migration nao 0,90 exato → não sensível (a borda é limpa)");

  r = decidir({ autor: nas4("nao"), jev: nas4(nao(0.95), { precificacao: indisponivel }) });
  afirmar(igual(r.motivos, ["jev-indisponivel"]), "Jev precificacao indisponível → jev-indisponivel");

  r = decidir({ autor: nas4("sim"), jev: nas4(indisponivel) });
  afirmar(igual(r.motivos, ["autor", "jev-indisponivel"]), "autor sim + Jev indisponível → autor, jev-indisponivel, nessa ordem");
}

console.log("decidir: valor inesperado nunca deixa passar (fail-closed)");
{
  const jevLimpo = nas4(nao(0.95));
  for (const [rotulo, valor] of [["undefined", undefined], ['"Sim"', "Sim"], ['"não"', "não"], ["null", null]]) {
    const r = decidir({ autor: nas4(valor), jev: jevLimpo });
    afirmar(r.sensivel && CATEGORIAS.every((c) => igual(r.categorias[c].motivos, ["autor"])), `autor ${rotulo} → motivo autor nas quatro`);
  }

  let r = decidir({ autor: { dado: "nao", precificacao: "nao", migration: "nao" }, jev: jevLimpo });
  afirmar(igual(r.categorias.deploy.motivos, ["autor"]) && igual(r.categorias.dado.motivos, []), "autor sem a chave deploy → autor só em deploy");

  const { dado, ...semDado } = jevLimpo;
  r = decidir({ autor: nas4("nao"), jev: semDado });
  afirmar(igual(r.categorias.dado.motivos, ["jev-indisponivel"]) && igual(r.categorias.deploy.motivos, []), "jev sem a chave dado → jev-indisponivel só em dado");

  r = decidir({ autor: nas4("nao"), jev: nas4(nao(0.95), { dado: nao(NaN) }) });
  afirmar(igual(r.categorias.dado.motivos, ["jev-indisponivel"]), "confianca NaN → jev-indisponivel (resposta inválida)");

  r = decidir({ autor: nas4("nao"), jev: nas4(nao(0.95), { dado: nao(1.5) }) });
  afirmar(igual(r.categorias.dado.motivos, ["jev-indisponivel"]), "confianca fora de [0,1] → jev-indisponivel");

  r = decidir({ autor: nas4("nao"), jev: undefined });
  afirmar(CATEGORIAS.every((c) => igual(r.categorias[c].motivos, ["jev-indisponivel"])), "jev inteiro undefined → jev-indisponivel nas quatro");

  r = decidir({ autor: nas4("nao"), jev: nas4({ resposta: "talvez" }) });
  afirmar(CATEGORIAS.every((c) => igual(r.categorias[c].motivos, ["jev-indisponivel"])), "resposta fora do contrato → jev-indisponivel");
}

console.log("montarLinha: texto exato");
{
  const m = (motivos, categorias) => Object.fromEntries(CATEGORIAS.map((c) => [c, categorias.includes(c) ? motivos : []]));
  const autorDado = { ...m(["jev-indisponivel"], CATEGORIAS), dado: ["autor", "jev-indisponivel"] };
  afirmar(montarLinha(autorDado) === "Spec sensível: sim — autor (dado); Jev indisponível (as quatro)", "autor (dado); Jev indisponível (as quatro)");
  afirmar(montarLinha(m([], [])) === "Spec sensível: não", "sem motivos → Spec sensível: não");
  afirmar(
    montarLinha(m(["confianca-baixa"], ["precificacao", "migration"])) === "Spec sensível: sim — confiança baixa (precificacao, migration)",
    "duas categorias → confiança baixa (precificacao, migration)",
  );
  afirmar(
    montarLinha({ dado: ["jev-indisponivel", "autor"], precificacao: [], deploy: [], migration: [] }) === "Spec sensível: sim — autor (dado); Jev indisponível (dado)",
    "os motivos saem na ordem de MOTIVOS, não na ordem de entrada",
  );
}

console.log("unir: o veredito só cresce");
{
  const vazio = nas4([]);
  let r = unir({ ...vazio, dado: ["autor"] }, vazio);
  afirmar(igual(r.uniao.dado, ["autor"]) && igual(r.novos, []), "autor em dado antes, atual limpo → dado continua com autor, sem novos");

  r = unir(vazio, { ...vazio, deploy: ["jev-sim"] });
  afirmar(igual(r.uniao.deploy, ["jev-sim"]) && igual(r.novos, ["jev-sim:deploy"]), "jev-sim novo em deploy → entra em novos");

  r = unir(vazio, { ...vazio, deploy: ["jev-indisponivel"], dado: ["confianca-baixa"] });
  afirmar(igual(r.novos, []) && igual(r.uniao.deploy, ["jev-indisponivel"]), "jev-indisponivel e confiança baixa novos não entram em novos");

  r = unir({ ...vazio, deploy: ["jev-sim"] }, { ...vazio, deploy: ["jev-sim", "autor"] });
  afirmar(igual(r.uniao.deploy, ["autor", "jev-sim"]) && igual(r.novos, ["autor:deploy"]), "só o par que não estava antes é novo; a união sai em ordem de MOTIVOS");

  r = unir(undefined, { ...vazio, migration: ["autor"] });
  afirmar(igual(r.uniao.migration, ["autor"]) && igual(r.novos, ["autor:migration"]), "sem rodada anterior → anterior vazio");

  r = unir({ dado: { motivos: ["autor"] } }, vazio);
  afirmar(igual(r.uniao.dado, ["autor"]), "aceita também a forma { categoria: { motivos } } do decidir");
}

console.log("classificar: sempre com Jev falso, sem rede (CA1, CA4, CA5, CA10)");
{
  // Texto inócuo e com bytes que um truncamento ou uma reencodificação estragariam.
  const texto = "# Spec de teste\n\nUma mudança qualquer, sem dado de ninguém. ção — 日本 😀\n".repeat(50);
  const quatro = (r, motivo) => CATEGORIAS.every((c) => r.jev[c].estado === "indisponivel" && r.jev[c].motivo === motivo);
  const jevFalso = (extra = {}) => ({ origem: "/falso/jev.mjs", perguntar: async () => nao(0.95), ...extra });
  const com = (jev) => async () => jev;

  // Captura stdout e stderr enquanto `fn` roda; devolve o que cada um recebeu.
  async function capturando(fn) {
    const escritaOut = process.stdout.write;
    const escritaErr = process.stderr.write;
    const saida = { stdout: "", stderr: "" };
    process.stdout.write = (pedaco) => ((saida.stdout += String(pedaco)), true);
    process.stderr.write = (pedaco) => ((saida.stderr += String(pedaco)), true);
    try {
      saida.resultado = await fn();
    } finally {
      process.stdout.write = escritaOut;
      process.stderr.write = escritaErr;
    }
    return saida;
  }

  // O Jev falso grava cada chamada: as quatro PERGUNTAS, e o texto byte a byte.
  {
    const chamadas = [];
    const jev = jevFalso({ perguntar: async (pergunta, trecho) => (chamadas.push({ pergunta, trecho }), nao(0.95)) });
    const r = await classificar({ texto, carregar: com(jev), optIn: true });
    afirmar(chamadas.length === 4, "o Jev recebe exatamente quatro perguntas");
    afirmar(igual(chamadas.map((x) => x.pergunta).sort(), Object.values(PERGUNTAS).sort()), "as perguntas são as quatro de PERGUNTAS");
    afirmar(chamadas.every((x) => x.trecho === texto), "o trecho de cada chamada é igual, byte a byte, ao texto");
    afirmar(CATEGORIAS.every((c) => igual(r.jev[c], nao(0.95))) && r.cliente === "/falso/jev.mjs", "as respostas válidas passam normalizadas e o cliente é a origem");
    afirmar(igual(r.jev.dado, nao(0.95)) && PERGUNTAS.dado === chamadas.find((x) => x.pergunta === PERGUNTAS.dado)?.pergunta, "cada resposta fica na categoria da sua pergunta");
  }

  // Cada pergunta volta na categoria certa mesmo com respostas diferentes.
  {
    const porPergunta = new Map([[PERGUNTAS.dado, sim(0.7)], [PERGUNTAS.precificacao, nao(0.95)], [PERGUNTAS.deploy, nao(0.5)], [PERGUNTAS.migration, sim(0.99)]]);
    const r = await classificar({ texto, carregar: com(jevFalso({ perguntar: async (p) => porPergunta.get(p) })), optIn: true });
    afirmar(CATEGORIAS.every((c) => igual(r.jev[c], porPergunta.get(PERGUNTAS[c]))), "resposta de cada pergunta cai na sua categoria");
  }

  // CA10: sem opt-in, carregar nunca é chamado.
  {
    let chamado = 0;
    const r = await classificar({ texto, carregar: async () => (chamado++, jevFalso()), optIn: false });
    afirmar(chamado === 0, "optIn false → carregar não é chamado");
    afirmar(quatro(r, "envio de spec ao Jev não autorizado nesta máquina") && r.cliente === null, "optIn false → quatro indisponíveis com o motivo do opt-in");
    // Só o literal true liga (achado 8 do G4): sem optIn, ou com um valor que só parece verdadeiro, o
    // cliente também não é carregado.
    for (const [rotulo, extra] of [["sem optIn", {}], ['optIn "true"', { optIn: "true" }], ["optIn 1", { optIn: 1 }]]) {
      let carregou = 0;
      const r2 = await classificar({ texto, carregar: async () => (carregou++, jevFalso()), ...extra });
      afirmar(carregou === 0 && quatro(r2, "envio de spec ao Jev não autorizado nesta máquina"), `${rotulo} → carregar não é chamado, motivo do opt-in`);
    }
  }

  // CA4: sem cliente.
  {
    const r = await classificar({ texto, carregar: async () => null, optIn: true });
    afirmar(quatro(r, "cliente do Jev não encontrado") && r.cliente === null, "carregar devolve null → cliente do Jev não encontrado");
  }

  // CA5: carregar que nunca resolve; o teste termina porque o temporizador é limpo.
  {
    const inicio = Date.now();
    const r = await classificar({ texto, carregar: () => new Promise(() => {}), optIn: true, orcamentoMs: 50 });
    afirmar(quatro(r, "tempo esgotado ao carregar o cliente"), "carregar que nunca resolve → tempo esgotado ao carregar o cliente");
    afirmar(Date.now() - inicio < 2000, "o orçamento de 50 ms corta a espera");
  }

  // carregar que rejeita (é o que carregarJev faz quando o jev.js existe e não carrega): fail-closed.
  {
    const r = await classificar({ texto, carregar: async () => { throw new TypeError("sk-segredo"); }, optIn: true });
    afirmar(quatro(r, "falhou ao carregar o cliente (TypeError)") && !JSON.stringify(r).includes("sk-segredo"), "carregar que rejeita → falhou ao carregar, só o name do erro");
  }

  // perguntar que lança síncrono e que rejeita com segredo na message: só o name, nunca a message.
  {
    const sincrono = jevFalso({ perguntar: () => { throw new Error("sk-segredo"); } });
    let r = await classificar({ texto, carregar: com(sincrono), optIn: true });
    afirmar(quatro(r, "erro do cliente (Error)"), "perguntar que lança síncrono → erro do cliente (Error)");
    afirmar(!JSON.stringify(r).includes("sk-segredo"), "throw síncrono: a message não vaza");

    const rejeita = jevFalso({ perguntar: async () => { throw new RangeError("sk-segredo"); } });
    r = await classificar({ texto, carregar: com(rejeita), optIn: true });
    afirmar(quatro(r, "erro do cliente (RangeError)") && !JSON.stringify(r).includes("sk-segredo"), "perguntar que rejeita com message sensível → só o name, sem vazar");

    const rejeitaGenerico = jevFalso({ perguntar: async () => { throw new Error("sk-segredo"); } });
    r = await classificar({ texto, carregar: com(rejeitaGenerico), optIn: true });
    afirmar(quatro(r, "erro do cliente (Error)") && !JSON.stringify(r).includes("sk-segredo"), "rejeição com Error e sk-segredo na message → erro do cliente (Error), sem vazar");

    const rejeitaString = jevFalso({ perguntar: async () => { throw "sk-segredo"; } });
    r = await classificar({ texto, carregar: com(rejeitaString), optIn: true });
    afirmar(quatro(r, "erro do cliente (desconhecido)") && !JSON.stringify(r).includes("sk-segredo"), "rejeição que não é Error → nome desconhecido, sem vazar");
  }

  // perguntar que nunca resolve.
  {
    const r = await classificar({ texto, carregar: com(jevFalso({ perguntar: () => new Promise(() => {}) })), optIn: true, orcamentoMs: 50 });
    afirmar(quatro(r, "tempo esgotado") && r.cliente === "/falso/jev.mjs", "perguntar que nunca resolve → tempo esgotado");
  }

  // Resposta fora do contrato.
  {
    const respostas = new Map([[PERGUNTAS.dado, { resposta: "talvez" }], [PERGUNTAS.precificacao, { estado: "ok", resposta: "nao", confianca: 1.5 }], [PERGUNTAS.deploy, undefined], [PERGUNTAS.migration, { estado: "ok", resposta: "sim", confianca: NaN }]]);
    const r = await classificar({ texto, carregar: com(jevFalso({ perguntar: async (p) => respostas.get(p) })), optIn: true });
    afirmar(quatro(r, "resposta inválida"), "talvez, confiança 1,5, undefined e NaN → resposta inválida");
  }

  // O Jev que se diz indisponível passa o próprio motivo.
  {
    const r = await classificar({ texto, carregar: com(jevFalso({ perguntar: async () => ({ estado: "indisponivel", motivo: "sem chave" }) })), optIn: true });
    afirmar(quatro(r, "sem chave"), "resposta indisponivel do cliente mantém o motivo dele");
  }

  // Limite do cliente: não pergunta e não trunca.
  {
    let perguntou = 0;
    let recebido;
    const jev = jevFalso({ cabe: (t) => ((recebido = t), false), perguntar: async () => (perguntou++, nao(0.95)) });
    const r = await classificar({ texto, carregar: com(jev), optIn: true });
    afirmar(quatro(r, "spec maior que o limite do cliente") && perguntou === 0, "cabe false → spec maior que o limite do cliente, perguntar não chamado");
    afirmar(recebido === texto, "cabe recebe o texto inteiro");
    afirmar(r.cliente === "/falso/jev.mjs", "o cliente sai mesmo quando a spec não cabe");

    const cabendo = jevFalso({ cabe: () => true });
    const r2 = await classificar({ texto, carregar: com(cabendo), optIn: true });
    afirmar(CATEGORIAS.every((c) => r2.jev[c].estado === "ok"), "cabe true → pergunta normalmente");
  }

  // Saída limpa: o que o cliente imprime vai ao stderr, e os métodos voltam ao normal depois.
  {
    const escritaOriginal = process.stdout.write;
    const logOriginal = console.log;
    const jev = jevFalso({
      perguntar: async () => {
        console.log("log-do-cliente");
        console.info("info-do-cliente");
        console.debug("debug-do-cliente");
        process.stdout.write("escrita-do-cliente\n");
        return nao(0.95);
      },
    });
    const capturado = await capturando(() => classificar({ texto, carregar: com(jev), optIn: true }));
    afirmar(capturado.stdout === "", "nada do que o cliente imprime chega ao stdout");
    afirmar(["log-do-cliente", "info-do-cliente", "debug-do-cliente", "escrita-do-cliente"].every((t) => capturado.stderr.includes(t)), "tudo isso vai ao stderr");
    afirmar(CATEGORIAS.every((c) => capturado.resultado.jev[c].estado === "ok"), "a classificação segue normal");
    afirmar(process.stdout.write === escritaOriginal && console.log === logOriginal, "stdout.write e console.log voltam ao que eram");

    // Também restaura quando o cliente falha.
    const falha = jevFalso({ perguntar: async () => { throw new Error("x"); } });
    await capturando(() => classificar({ texto, carregar: com(falha), optIn: true }));
    afirmar(process.stdout.write === escritaOriginal && console.log === logOriginal, "restaura também quando o cliente falha");
  }
}

console.log("CLI: o script como processo, em diretório temporário e ambiente isolado");
{
  const AUTOR_NAO = "dado=nao,precificacao=nao,deploy=nao,migration=nao";
  const LINHA_FIXA = "Spec sensível: sim — Jev indisponível (as quatro)";
  const raiz = mkdtempSync(join(tmpdir(), "gm-spec-sensivel-"));
  try {
    // Sem cliente do Jev por perto, e o ambiente sem HOME real; a política vem do pack de brinquedo.
    const casa = join(raiz, "casa");
    const pasta = join(casa, "ws", "p");
    mkdirSync(pasta, { recursive: true });
    const { script, ambiente } = instalar(casa);
    const specFixture = "# Spec de exemplo\n\nAjusta o texto de uma mensagem de ajuda da interface.\n";
    const caminhoSpec = join(pasta, "spec.md");
    const registroDe = (dir = pasta) => join(dir, "sensibilidade.json");
    const rodar = (argumentos, executavel = script) =>
      spawnSync(process.execPath, [executavel, ...argumentos], { env: ambiente, encoding: "utf8", timeout: 30000 });
    const umaLinhaJson = (r) => {
      const linhas = r.stdout.split("\n").filter((l) => l !== "");
      if (linhas.length !== 1) return null;
      try { return JSON.parse(linhas[0]); } catch { return null; }
    };
    writeFileSync(caminhoSpec, specFixture);

    // Sem opt-in: nada vai ao Jev, as quatro ficam indisponíveis e a spec é sensível.
    {
      const r = rodar(["--spec", caminhoSpec, "--autor", AUTOR_NAO]);
      const saida = umaLinhaJson(r);
      afirmar(r.status === 0 && saida !== null, "sem opt-in: código 0 e uma linha JSON");
      afirmar(saida?.sensivel === true && saida.linha === LINHA_FIXA, "sem opt-in: sensível, com a linha fixa");
      afirmar(saida?.optIn === false && saida.cliente === null, "sem opt-in: optIn false, cliente null");
      afirmar(saida?.sha256 === createHash("sha256").update(specFixture).digest("hex") && saida.bytes === Buffer.byteLength(specFixture), "sha256 e bytes são os do arquivo");
      afirmar(CATEGORIAS.every((c) => saida?.categorias[c].jev.motivo === "envio de spec ao Jev não autorizado nesta máquina"), "o motivo do Jev é o do opt-in, nas quatro");
      afirmar(igual(saida?.motivos, ["jev-indisponivel"]) && igual(saida?.novos, []) && saida?.limiar === 0.9, "motivos, novos e limiar");
      const registro = JSON.parse(readFileSync(registroDe(), "utf8"));
      afirmar(registro.rodadas.length === 1 && registro.rodadas[0].sha256 === saida?.sha256, "sensibilidade.json nasce com uma rodada");
      afirmar(CATEGORIAS.every((c) => igual(registro.uniao[c], ["jev-indisponivel"])), "a união do registro tem jev-indisponivel nas quatro");
      afirmar(!readFileSync(registroDe(), "utf8").includes("Ajusta o texto"), "nenhum texto da spec vai para o registro");
    }

    // Opt-in ligado, mas sem cliente instalado: ainda sensível, agora por outro motivo.
    {
      writeFileSync(join(casa, "gm-spec-jev.json"), JSON.stringify({ enviarSpecAoJev: true }));
      const pastaB = join(casa, "ws", "b");
      mkdirSync(pastaB);
      writeFileSync(join(pastaB, "spec.md"), specFixture);
      const r = rodar(["--spec", join(pastaB, "spec.md"), "--autor", AUTOR_NAO]);
      const saida = umaLinhaJson(r);
      afirmar(r.status === 0 && saida?.optIn === true && saida.sensivel === true, "com opt-in: optIn true, ainda sensível");
      afirmar(CATEGORIAS.every((c) => saida?.categorias[c].jev.motivo === "cliente do Jev não encontrado"), "com opt-in e sem cliente: cliente do Jev não encontrado");
      rmSync(join(casa, "gm-spec-jev.json"));
    }

    // Duas rodadas: o veredito só cresce, mesmo com outro --autor.
    {
      const pastaC = join(casa, "ws", "c");
      mkdirSync(pastaC);
      const specC = join(pastaC, "spec.md");
      writeFileSync(specC, specFixture);
      const primeira = umaLinhaJson(rodar(["--spec", specC, "--autor", "dado=sim,precificacao=nao,deploy=nao,migration=nao"]));
      afirmar(primeira?.novos.includes("autor:dado"), "1ª rodada: autor dado=sim entra em novos");
      const segunda = umaLinhaJson(rodar(["--spec", specC, "--autor", AUTOR_NAO]));
      afirmar(segunda?.linha.includes("autor (dado)"), "2ª rodada com nao ×4: a linha ainda tem autor (dado)");
      afirmar(igual(segunda?.categorias.dado.motivos, ["autor", "jev-indisponivel"]), "categorias[c].motivos é o da união");
      afirmar(igual(segunda?.novos, []), "2ª rodada: autor dado já estava, novos vazio");
      afirmar(JSON.parse(readFileSync(registroDe(pastaC), "utf8")).rodadas.length === 2, "o registro tem duas rodadas");
    }

    // Registro corrompido: código 2, stdout vazio, e o arquivo não é tocado.
    {
      const pastaD = join(casa, "ws", "d");
      mkdirSync(pastaD);
      const specD = join(pastaD, "spec.md");
      writeFileSync(specD, specFixture);
      for (const [rotulo, conteudo] of [["texto que não é JSON", "{quebrado"], ["JSON sem rodadas e uniao", "{}"], ["rodadas que não é array", '{"rodadas":{},"uniao":{}}'],
        // Achado 5 do G4: a forma de cada entrada da união também é conferida, nas quatro.
        ["uniao.dado string", JSON.stringify({ rodadas: [], uniao: { dado: "autor", precificacao: [], deploy: [], migration: [] } })],
        ["motivo desconhecido na união", JSON.stringify({ rodadas: [], uniao: { dado: ["autor", "outro"], precificacao: [], deploy: [], migration: [] } })],
        // Sem lista fixa: a união pode ter só algumas chaves, mas toda categoria que uma rodada nomeia tem de estar nela.
        ["rodada nova que nomeia categoria fora da união", JSON.stringify({ rodadas: [{ politica: { preset: null, pack: null, categorias: ["dado", "deploy"] } }], uniao: { dado: [] } })],
        ["rodada antiga que nomeia categoria fora da união", JSON.stringify({ rodadas: [{ categorias: { dado: { motivos: [] }, deploy: { motivos: [] } } }], uniao: { dado: [] } })],
        ["politica.categorias que não é array", JSON.stringify({ rodadas: [{ politica: { categorias: "dado" } }], uniao: { dado: [] } })],
        ["uniao.migration objeto", JSON.stringify({ rodadas: [], uniao: { dado: [], precificacao: [], deploy: [], migration: { motivos: ["autor"] } } })]]) {
        writeFileSync(registroDe(pastaD), conteudo);
        const r = rodar(["--spec", specD, "--autor", AUTOR_NAO]);
        afirmar(r.status === 2 && r.stdout === "" && r.stderr.includes("sensibilidade.json ilegível"), `registro com ${rotulo} → código 2, stdout vazio`);
        afirmar(readFileSync(registroDe(pastaD), "utf8") === conteudo, "o registro corrompido fica como estava");
      }
    }

    // Achado 9 do G4: o registro é lido antes do classificar. Com opt-in ligado e um cliente espião
    // instalado, um registro corrompido sai com código 2 sem carregar o cliente.
    {
      const pastaE = join(casa, "ws", "espiao");
      mkdirSync(pastaE);
      const specE = join(pastaE, "spec.md");
      writeFileSync(specE, specFixture);
      const marca = join(raiz, "espiao-carregado");
      writeFileSync(join(casa, "hooks", "jev.js"), `require("node:fs").writeFileSync(${JSON.stringify(marca)}, "carregado");
module.exports = { MAX_ESTADO: 200000, decidir: async () => ({ sensivel: { estado: "ok", tipo: "noul", sim: false, probabilidade: 0.01 } }) };
`);
      writeFileSync(join(casa, "gm-spec-jev.json"), JSON.stringify({ enviarSpecAoJev: true }));
      try {
        writeFileSync(registroDe(pastaE), "{quebrado");
        const r = rodar(["--spec", specE, "--autor", AUTOR_NAO]);
        afirmar(r.status === 2 && r.stdout === "" && r.stderr.includes("sensibilidade.json ilegível"), "registro corrompido + opt-in + cliente espião → código 2");
        afirmar(!existsSync(marca), "registro corrompido: o cliente espião não é carregado");
        // Controle: o mesmo espião, com o registro ausente, é carregado (o teste acima mede algo).
        rmSync(registroDe(pastaE));
        const controle = rodar(["--spec", specE, "--autor", AUTOR_NAO]);
        afirmar(controle.status === 0 && existsSync(marca), "controle: sem registro, o espião é carregado e a rodada sai com código 0");
        // Achado 6 do G4: o registro guarda o placeholder, nunca o caminho absoluto; o stdout guarda o absoluto.
        const saidaControle = umaLinhaJson(controle);
        const textoDoRegistro = readFileSync(registroDe(pastaE), "utf8");
        afirmar(saidaControle?.cliente === join(casa, "hooks", "jev.js"), "stdout: cliente é o caminho absoluto do jev.js carregado");
        afirmar(JSON.parse(textoDoRegistro).rodadas[0].cliente === "<CLAUDE_HOME>/hooks/jev.js", "registro: cliente é <CLAUDE_HOME>/hooks/jev.js");
        afirmar(!textoDoRegistro.includes(casa), "registro: nenhum caminho absoluto da máquina");
      } finally {
        rmSync(join(casa, "hooks", "jev.js"), { force: true });
        rmSync(join(casa, "gm-spec-jev.json"), { force: true });
        rmSync(marca, { force: true });
      }
    }

    // Erros de uso: código 2 e nada no stdout.
    {
      const vazio = join(casa, "ws", "vazio");
      mkdirSync(vazio);
      writeFileSync(join(vazio, "spec.md"), "  \n\t\n");
      const outroNome = join(casa, "ws", "d", "outro.md");
      writeFileSync(outroNome, specFixture);
      const casos = [
        ["--autor incompleto", ["--spec", caminhoSpec, "--autor", "dado=nao,precificacao=nao,deploy=nao"]],
        ["valor talvez", ["--spec", caminhoSpec, "--autor", "dado=talvez,precificacao=nao,deploy=nao,migration=nao"]],
        ["categoria repetida", ["--spec", caminhoSpec, "--autor", "dado=nao,dado=nao,precificacao=nao,deploy=nao,migration=nao"]],
        ["categoria desconhecida", ["--spec", caminhoSpec, "--autor", "dado=nao,precificacao=nao,deploy=nao,migration=nao,seguranca=nao"]],
        ["--autor repetido", ["--spec", caminhoSpec, "--autor", AUTOR_NAO, "--autor", AUTOR_NAO]],
        ["--spec repetido", ["--spec", caminhoSpec, "--spec", caminhoSpec, "--autor", AUTOR_NAO]],
        ["argumento posicional", [caminhoSpec, "--spec", caminhoSpec, "--autor", AUTOR_NAO]],
        ["--spec sem valor", ["--autor", AUTOR_NAO, "--spec"]],
        ["sem --autor", ["--spec", caminhoSpec]],
        ["sem --spec", ["--autor", AUTOR_NAO]],
        ["--spec que não se chama spec.md", ["--spec", outroNome, "--autor", AUTOR_NAO]],
      ];
      // A Fase 4 (passo 3, emenda de 2026-11-11) dá uma nova rodada só ao código 2 cuja mensagem é de
      // argumento, e reconhece essa mensagem por nomear --spec ou --autor. Os dois lados são provados.
      const deArgumento = /--spec|--autor/;
      for (const [rotulo, argumentos] of casos) {
        const r = rodar(argumentos);
        afirmar(r.status === 2 && r.stdout === "" && r.stderr !== "", `uso: ${rotulo} → código 2, stdout vazio, mensagem no stderr`);
        afirmar(deArgumento.test(r.stderr), `uso: ${rotulo} → a mensagem nomeia --spec ou --autor (é de argumento)`);
      }
      const doAmbiente = [
        ["--spec inexistente", ["--spec", join(casa, "ws", "nao-existe", "spec.md"), "--autor", AUTOR_NAO]],
        ["--spec vazio", ["--spec", join(vazio, "spec.md"), "--autor", AUTOR_NAO]],
      ];
      for (const [rotulo, argumentos] of doAmbiente) {
        const r = rodar(argumentos);
        afirmar(r.status === 2 && r.stdout === "" && r.stderr !== "", `ambiente: ${rotulo} → código 2, stdout vazio, mensagem no stderr`);
        afirmar(!deArgumento.test(r.stderr), `ambiente: ${rotulo} → a mensagem não nomeia --spec nem --autor (não dá nova rodada)`);
      }
      {
        // Registro ilegível e registro impossível de gravar: também não são de argumento.
        const pastaF = join(casa, "ws", "f");
        mkdirSync(pastaF);
        writeFileSync(join(pastaF, "spec.md"), specFixture);
        writeFileSync(registroDe(pastaF), "{quebrado");
        const ilegivel = rodar(["--spec", join(pastaF, "spec.md"), "--autor", AUTOR_NAO]);
        afirmar(ilegivel.status === 2 && !deArgumento.test(ilegivel.stderr), "ambiente: registro ilegível → código 2, mensagem que não é de argumento");
        const pastaG = join(casa, "ws", "g");
        mkdirSync(pastaG);
        writeFileSync(join(pastaG, "spec.md"), specFixture);
        chmodSync(pastaG, 0o555);
        try {
          const semGravar = rodar(["--spec", join(pastaG, "spec.md"), "--autor", AUTOR_NAO]);
          afirmar(semGravar.status === 2 && semGravar.stdout === "" && semGravar.stderr.includes("não consegui gravar") && !deArgumento.test(semGravar.stderr), "ambiente: pasta só leitura → código 2, não consegui gravar, mensagem que não é de argumento");
        } finally {
          chmodSync(pastaG, 0o755);
        }
      }
      afirmar(!existsSync(registroDe(vazio)), "spec vazio não cria registro");
    }

    // Link simbólico para o sensivel.mjs: continua sendo o ponto de entrada.
    {
      const pastaE = join(casa, "ws", "e");
      mkdirSync(pastaE);
      writeFileSync(join(pastaE, "spec.md"), specFixture);
      const atalho = join(casa, "atalho.mjs");
      symlinkSync(script, atalho);
      const r = rodar(["--spec", join(pastaE, "spec.md"), "--autor", AUTOR_NAO], atalho);
      afirmar(r.status === 0 && umaLinhaJson(r) !== null, "por link simbólico: roda o main (código 0, uma linha JSON)");
    }
  } finally {
    rmSync(raiz, { recursive: true, force: true });
  }
}

console.log("carregarJev: a fronteira com o contrato do #42, com um jev.js falso e sem rede");
{
  const raiz = mkdtempSync(join(tmpdir(), "gm-spec-fronteira-"));
  try {
    // Instala um `hooks/jev.js` falso numa CLAUDE_HOME temporária; `corpo` é o que ele exporta.
    let contador = 0;
    const instalar = (corpo) => {
      const casa = join(raiz, `casa-${++contador}`);
      mkdirSync(join(casa, "hooks"), { recursive: true });
      writeFileSync(join(casa, "hooks", "jev.js"), corpo);
      return casa;
    };
    const respostaFalsa = (resposta) => `
      // Uma lista de chamadas por instalação (a pasta do módulo): vários falsos convivem no mesmo processo.
      const chamadas = ((globalThis.__chamadasJev ??= {})[__dirname] = []);
      module.exports = {
        MAX_ESTADO: 50,
        decidir: async (estado, perguntas, opcoes) => { chamadas.push({ estado, perguntas, opcoes }); return { sensivel: ${JSON.stringify(resposta)} }; },
      };`;

    // R1: sem cliente na instalação → null ("não encontrado"). Presente mas quebrado ou fora da forma →
    // rejeita com o name do erro ("falhou ao carregar"): a mensagem não pode dizer que o arquivo não
    // existe quando ele está lá (achado 7 do G4).
    const nomeDaRejeicao = async (promessa) => promessa.then(() => "resolveu", (erro) => erro?.name);
    afirmar((await carregarJev({ claudeHome: join(raiz, "vazia") })) === null, "R1: sem hooks/jev.js → null");
    afirmar((await nomeDaRejeicao(carregarJev({ claudeHome: instalar("throw new RangeError('quebrado');") }))) === "RangeError", "R1: módulo que lança ao carregar → rejeita com o name dele");
    afirmar((await nomeDaRejeicao(carregarJev({ claudeHome: instalar("module.exports = { MAX_ESTADO: 10 };") }))) === "ClienteForaDoContrato", "R1: sem decidir → rejeita ClienteForaDoContrato");
    afirmar((await nomeDaRejeicao(carregarJev({ claudeHome: instalar("module.exports = { decidir: async () => ({}) };") }))) === "ClienteForaDoContrato", "R1: sem MAX_ESTADO → rejeita ClienteForaDoContrato");

    // Ponta a ponta com classificar: ausente e quebrado saem com motivos distintos, os dois sensíveis.
    const ausente = await classificar({ texto: "t", carregar: () => carregarJev({ claudeHome: join(raiz, "vazia") }), optIn: true });
    afirmar(CATEGORIAS.every((c) => ausente.jev[c].motivo === "cliente do Jev não encontrado"), "classificar: jev.js ausente → cliente do Jev não encontrado");
    // O cenário do achado 7: um package.json com "type":"module" acima da CLAUDE_HOME faz o jev.js ser
    // lido como ESM, e `module.exports` não existe. O createRequire não evita isso (o import() também
    // falhava); o que muda é a mensagem, que agora diz que o arquivo está lá e não carregou.
    const escopoEsm = join(raiz, "escopo-esm");
    mkdirSync(join(escopoEsm, "casa", "hooks"), { recursive: true });
    writeFileSync(join(escopoEsm, "package.json"), '{"type":"module"}\n');
    writeFileSync(join(escopoEsm, "casa", "hooks", "jev.js"), "module.exports = { MAX_ESTADO: 10, decidir: async () => ({}) };\n");
    const esm = await classificar({ texto: "t", carregar: () => carregarJev({ claudeHome: join(escopoEsm, "casa") }), optIn: true });
    afirmar(CATEGORIAS.every((c) => /^falhou ao carregar o cliente \(\w+\)$/.test(esm.jev[c].motivo)), `classificar: jev.js lido como ESM → falhou ao carregar (${esm.jev.dado.motivo})`);

    // R1 + origem: o caminho vem da CLAUDE_HOME dada, e o `cliente` da saída é ele.
    const casaOk = instalar(respostaFalsa({ estado: "ok", tipo: "noul", sim: false, probabilidade: 0.05 }));
    const jev = await carregarJev({ claudeHome: casaOk });
    afirmar(jev?.origem === join(casaOk, "hooks", "jev.js"), "R1: origem é o hooks/jev.js da instalação");

    // R2: a pergunta vai por `decidir`, com o texto inteiro como estado e o uso `spec`; P(sim) vira sim/nao.
    const resposta = await jev.perguntar("A spec toca dado?", "texto da spec");
    afirmar(resposta.estado === "ok" && resposta.resposta === "nao" && Math.abs(resposta.confianca - 0.95) < 1e-9, "R2: P(sim) = 0,05 → nao com confiança 0,95");
    const chamadasDoOk = globalThis.__chamadasJev[join(casaOk, "hooks")];
    const chamada = chamadasDoOk[0];
    afirmar(chamada.estado === "texto da spec" && chamada.opcoes.uso === "spec", "o texto vai inteiro como estado, com o uso spec");
    afirmar(igual(chamada.perguntas, { sensivel: { tipo: "noul", instrucao: "A spec toca dado?" } }), "a pergunta é uma noul com a instrução dada");
    afirmar(chamada.opcoes.timeoutMs === 20000, "orçamento: timeoutMs = ORCAMENTO_MS");

    const comP = async (probabilidade) => (await carregarJev({ claudeHome: instalar(respostaFalsa({ estado: "ok", tipo: "noul", sim: probabilidade >= 0.5, probabilidade })) })).perguntar("p", "t");
    const casos = [[0.5, "sim", 0.5], [0.7, "sim", 0.7], [0.3, "nao", 0.7], [0, "nao", 1], [1, "sim", 1]];
    for (const [p, esperada, confianca] of casos) {
      const r = await comP(p);
      afirmar(r.resposta === esperada && Math.abs(r.confianca - confianca) < 1e-9, `R2: P(sim) = ${p} → ${esperada}, confiança ${confianca}`);
    }

    // Indisponível mantém o motivo do cliente (e o detalhe, que o contrato garante sem segredo).
    const semChave = await (await carregarJev({ claudeHome: instalar(respostaFalsa({ estado: "indisponivel", motivo: "sem_chave" })) })).perguntar("p", "t");
    afirmar(igual(semChave, { estado: "indisponivel", motivo: "sem_chave" }), "indisponível do cliente → o motivo dele");
    const http = await (await carregarJev({ claudeHome: instalar(respostaFalsa({ estado: "indisponivel", motivo: "http", detalhe: "429" })) })).perguntar("p", "t");
    afirmar(igual(http, { estado: "indisponivel", motivo: "http (429)" }), "indisponível com detalhe → motivo (detalhe)");

    // Resposta fora do contrato nunca vira "nao" por acidente.
    for (const [rotulo, ruim] of [["probabilidade NaN", { estado: "ok", tipo: "noul", probabilidade: NaN }], ["probabilidade 1,5", { estado: "ok", tipo: "noul", probabilidade: 1.5 }], ["tipo escolha", { estado: "ok", tipo: "escolha", probabilidade: 0.1 }], ["ausente", undefined]]) {
      const r = await (await carregarJev({ claudeHome: instalar(respostaFalsa(ruim)) })).perguntar("p", "t");
      afirmar(r.estado === "indisponivel" && r.motivo === "resposta inválida", `resposta fora do contrato (${rotulo}) → resposta inválida`);
    }

    // R4: cabe mede o JSON.stringify do texto contra MAX_ESTADO (50 no falso); as aspas contam.
    afirmar(jev.cabe("x".repeat(48)) === true && jev.cabe("x".repeat(49)) === false, "R4: cabe conta o texto com as aspas do JSON");
    afirmar(jev.cabe("\n".repeat(24)) === true && jev.cabe("\n".repeat(25)) === false, "R4: cabe conta o escape de cada quebra de linha");

    // Ponta a ponta com classificar: spec grande não pergunta; spec pequena passa pelas quatro.
    const grande = await classificar({ texto: "x".repeat(60), carregar: () => carregarJev({ claudeHome: casaOk }), optIn: true });
    afirmar(CATEGORIAS.every((c) => grande.jev[c].motivo === "spec maior que o limite do cliente") && grande.cliente === join(casaOk, "hooks", "jev.js"), "classificar: spec acima do MAX_ESTADO → maior que o limite, sem perguntar");
    chamadasDoOk.length = 0;
    const pequena = await classificar({ texto: "spec curta", carregar: () => carregarJev({ claudeHome: casaOk }), optIn: true });
    afirmar(CATEGORIAS.every((c) => igual(pequena.jev[c], nao(0.95))) && chamadasDoOk.length === 4, "classificar: spec que cabe → quatro perguntas, quatro nao 0,95");
  } finally {
    delete globalThis.__chamadasJev;
    rmSync(raiz, { recursive: true, force: true });
  }
}

console.log("CLI --consultar: só lê o registro, sem Jev e sem escrever (R3.1, F3 do #78)");
{
  const raiz = mkdtempSync(join(tmpdir(), "gm-spec-consultar-"));
  try {
    const casa = join(raiz, "casa");
    const pasta = join(casa, "p");
    mkdirSync(join(casa, "hooks"), { recursive: true });
    mkdirSync(pasta, { recursive: true });
    const script = join(casa, "sensivel.mjs");
    copyFileSync(caminhoModulo, script);
    copyFileSync(join(dirname(caminhoModulo), "caminhos.mjs"), join(casa, "caminhos.mjs"));
    // Um cliente do Jev que deixa rastro se for sequer carregado, com o opt-in ligado: se o modo
    // consultar o tocasse, o marcador apareceria.
    const marcador = join(casa, "jev-foi-carregado");
    writeFileSync(join(casa, "hooks", "jev.js"), `require("node:fs").writeFileSync(${JSON.stringify(marcador)}, "x");\nmodule.exports = { MAX_ESTADO: 1e9, decidir: async () => ({}) };\n`);
    writeFileSync(join(casa, "gm-spec-jev.json"), JSON.stringify({ enviarSpecAoJev: true }));
    const ambiente = { PATH: process.env.PATH, HOME: casa, CLAUDE_CONFIG_DIR: casa };
    const texto = "# Spec de exemplo\n\nAjusta o texto de uma mensagem de ajuda.\n";
    const caminhoSpec = join(pasta, "spec.md");
    const registroPath = join(pasta, "sensibilidade.json");
    writeFileSync(caminhoSpec, texto);
    const sha = createHash("sha256").update(texto).digest("hex");
    const rodar = (argumentos) => spawnSync(process.execPath, [script, ...argumentos], { env: ambiente, encoding: "utf8", timeout: 30000 });
    const linhaJson = (r) => {
      const linhas = r.stdout.split("\n").filter((l) => l !== "");
      if (linhas.length !== 1) return null;
      try { return JSON.parse(linhas[0]); } catch { return null; }
    };
    const registroCom = (rodadas, uniao) => JSON.stringify({ rodadas, uniao }, null, 2) + "\n";
    const vazia = Object.fromEntries(CATEGORIAS.map((c) => [c, []]));
    const consultar = () => rodar(["--consultar", "--spec", caminhoSpec]);

    // Sem registro → true.
    let r = consultar();
    let s = linhaJson(r);
    afirmar(r.status === 0 && s?.sensivel === true && s.motivo === "sem registro" && s.linha === "Spec sensível: sim — sem registro", "sem registro → sensível, motivo `sem registro`, código 0, uma linha");
    afirmar(!existsSync(registroPath), "sem registro: a consulta não cria o registro");

    // Registro limpo, sha igual → false.
    const limpo = registroCom([{ sha256: "0".repeat(64) }, { sha256: sha }], vazia);
    writeFileSync(registroPath, limpo);
    r = consultar();
    s = linhaJson(r);
    afirmar(r.status === 0 && s?.sensivel === false && s.linha === "Spec sensível: não", "registro limpo e sha da última rodada igual → sensivel false");
    afirmar(readFileSync(registroPath, "utf8") === limpo, "a consulta não reescreve o registro");

    // A ordem dos argumentos não importa.
    r = rodar(["--spec", caminhoSpec, "--consultar"]);
    afirmar(r.status === 0 && linhaJson(r)?.sensivel === false, "--spec antes de --consultar dá o mesmo veredito");

    // Só a última rodada vale: sha igual numa rodada antiga não basta.
    writeFileSync(registroPath, registroCom([{ sha256: sha }, { sha256: "0".repeat(64) }], vazia));
    s = linhaJson(consultar());
    afirmar(s?.sensivel === true && s.motivo === "spec mudou depois da classificação", "sha igual só numa rodada antiga → true, `spec mudou depois da classificação`");

    // Spec editada depois da classificação.
    writeFileSync(registroPath, limpo);
    writeFileSync(caminhoSpec, texto + "uma linha a mais\n");
    s = linhaJson(consultar());
    afirmar(s?.sensivel === true && s.motivo === "spec mudou depois da classificação", "spec editada depois da última rodada → true");
    writeFileSync(caminhoSpec, texto);

    // Registro ilegível: JSON quebrado, forma errada, motivo desconhecido na união.
    for (const [rotulo, conteudo] of [["JSON quebrado", "{ nao e json"], ["sem rodadas", JSON.stringify({ uniao: vazia })], ["motivo desconhecido na união", registroCom([{ sha256: sha }], { ...vazia, dado: ["talvez"] })], ["união sem chave", JSON.stringify({ rodadas: [{ sha256: sha }], uniao: {} })]]) {
      writeFileSync(registroPath, conteudo);
      r = consultar();
      s = linhaJson(r);
      afirmar(r.status === 0 && s?.sensivel === true && s.motivo === "registro ilegível", `registro ilegível (${rotulo}) → true, código 0`);
    }

    // Registro presente mas sem nenhuma rodada: tratado como sem registro.
    writeFileSync(registroPath, registroCom([], vazia));
    s = linhaJson(consultar());
    afirmar(s?.sensivel === true && s.motivo === "sem registro", "registro sem rodadas → `sem registro`");

    // União não vazia, mesmo com sha igual.
    writeFileSync(registroPath, registroCom([{ sha256: sha }], { ...vazia, dado: ["autor"], migration: ["jev-indisponivel"] }));
    s = linhaJson(consultar());
    afirmar(s?.sensivel === true && s.motivo === "união não vazia: dado, migration", "união não vazia → true, motivo lista as categorias");
    afirmar(s?.linha === "Spec sensível: sim — autor (dado); Jev indisponível (migration)", "a linha de união é a de montarLinha");
    afirmar(s?.soFailClosed === false && !("jev" in s), "`autor` na união → soFailClosed false (#177)");

    // soFailClosed (#177): true só na união não vazia com todo motivo em jev-indisponivel/confianca-baixa.
    const jevFora = { estado: "indisponivel", motivo: "desligado" };
    const rodadaJev = { sha256: sha, categorias: { dado: { motivos: ["jev-indisponivel"], jev: jevFora }, migration: { motivos: ["confianca-baixa"], jev: { estado: "ok", resposta: "nao", confianca: 0.7 } } } };
    writeFileSync(registroPath, registroCom([rodadaJev], { ...vazia, dado: ["jev-indisponivel"], migration: ["confianca-baixa", "jev-indisponivel"] }));
    s = linhaJson(consultar());
    afirmar(s?.sensivel === true && s.soFailClosed === true && s.jev === "desligado, confiança baixa", "só jev-indisponivel e confianca-baixa → soFailClosed true, com o motivo do Jev da última rodada");
    writeFileSync(registroPath, registroCom([{ sha256: sha }], { ...vazia, dado: ["jev-indisponivel"] }));
    s = linhaJson(consultar());
    afirmar(s?.soFailClosed === true && s.jev === "desconhecido", "rodada sem o Jev gravado (registro antigo) → jev desconhecido");
    writeFileSync(registroPath, registroCom([{ sha256: sha }], { ...vazia, dado: ["jev-indisponivel"], deploy: ["jev-sim"] }));
    afirmar(linhaJson(consultar())?.soFailClosed === false, "`jev-sim` numa categoria → soFailClosed false");
    writeFileSync(registroPath, registroCom([{ sha256: "0".repeat(64) }], { ...vazia, dado: ["jev-indisponivel"] }));
    afirmar(linhaJson(consultar())?.soFailClosed === false, "spec mudou depois da classificação → soFailClosed false");
    writeFileSync(registroPath, "{ nao e json");
    afirmar(linhaJson(consultar())?.soFailClosed === false, "registro ilegível → soFailClosed false");
    writeFileSync(registroPath, limpo);
    afirmar(linhaJson(consultar())?.soFailClosed === false, "não sensível → soFailClosed false");
    rmSync(registroPath);
    afirmar(linhaJson(consultar())?.soFailClosed === false, "sem registro → soFailClosed false");
    writeFileSync(registroPath, limpo);

    // Nunca chamou o Jev nem escreveu: sem marcador, e a pasta só tem os dois arquivos.
    afirmar(!existsSync(marcador), "o cliente do Jev nunca foi carregado, com o opt-in ligado");
    const fonteDaPasta = readdirSync(pasta).sort();
    afirmar(igual(fonteDaPasta, ["sensibilidade.json", "spec.md"]), "a pasta da spec não ganhou arquivo (nem temporário)");

    // Argumento: código 2, nada no stdout.
    for (const [rotulo, argumentos] of [
      ["sem --spec", ["--consultar"]],
      ["--spec sem valor", ["--consultar", "--spec"]],
      ["--autor junto", ["--consultar", "--spec", caminhoSpec, "--autor", "dado=nao"]],
      ["spec que não existe", ["--consultar", "--spec", join(pasta, "nao-existe", "spec.md")]],
      ["arquivo com outro nome", ["--consultar", "--spec", join(pasta, "sensibilidade.json")]],
      ["--consultar repetido", ["--consultar", "--consultar", "--spec", caminhoSpec]],
    ]) {
      r = rodar(argumentos);
      afirmar(r.status === 2 && r.stdout === "" && r.stderr.startsWith("sensivel.mjs: "), `argumento inválido (${rotulo}) → código 2, stdout vazio`);
    }
  } finally {
    rmSync(raiz, { recursive: true, force: true });
  }
}

console.log("política: categorias efetivas, registro versionado e linha de registro (R2.3, R2.5, R2.6)");
{
  // Funções puras com listas de tamanhos diferentes.
  const todas = (n) => Array.from({ length: n }, (_, i) => `c${i + 1}`);
  const tudo = (n) => Object.fromEntries(todas(n).map((c) => [c, ["jev-indisponivel"]]));
  afirmar(montarLinha(tudo(2), todas(2)) === "Spec sensível: sim — Jev indisponível (as duas)", "montarLinha: as duas");
  afirmar(montarLinha(tudo(3), todas(3)) === "Spec sensível: sim — Jev indisponível (as três)", "montarLinha: as três");
  afirmar(montarLinha(tudo(4), todas(4)) === "Spec sensível: sim — Jev indisponível (as quatro)", "montarLinha: as quatro");
  afirmar(montarLinha(tudo(10), todas(10)) === "Spec sensível: sim — Jev indisponível (as dez)", "montarLinha: as dez");
  afirmar(montarLinha(tudo(11), todas(11)) === "Spec sensível: sim — Jev indisponível (todas as 11)", "montarLinha: todas as 11");
  afirmar(igual(Object.keys(EXTENSO).map(Number), [2, 3, 4, 5, 6, 7, 8, 9, 10]), "EXTENSO vai de 2 a 10");
  afirmar(
    montarLinha({ c1: ["autor"], c2: ["autor"], c3: [] }, todas(3)) === "Spec sensível: sim — autor (c1, c2)",
    "montarLinha: parte das categorias lista os ids, não `as <n>`",
  );

  // Categoria que só o registro antigo conhece nunca sai da união, e as efetivas novas entram no fim.
  const r = unir({ dado: ["autor"], precificacao: ["jev-sim"], deploy: [], migration: [] }, { dado: [], deploy: [], migration: [] }, ["dado", "precificacao", "deploy", "migration"]);
  afirmar(igual(r.uniao.precificacao, ["jev-sim"]) && igual(Object.keys(r.uniao), ["dado", "precificacao", "deploy", "migration"]), "unir: categoria fora da rodada (agora vazia) continua na união");
  afirmar(igual(r.novos, []), "unir: categoria fora da rodada não gera novos");

  // lerArgumentos pelas categorias efetivas: a lista vem por parâmetro e aparece no uso.
  const tres = ["dado", "deploy", "migration"];
  afirmar(igual(lerArgumentos(["--spec", "x/spec.md", "--autor", "dado=nao,deploy=sim,migration=nao"], tres).autor, { dado: "nao", deploy: "sim", migration: "nao" }), "lerArgumentos: três categorias");
  for (const [rotulo, argumentos] of [["categoria de outro workspace", ["--spec", "x/spec.md", "--autor", "dado=nao,precificacao=nao,deploy=nao,migration=nao"]], ["sem uma categoria", ["--spec", "x/spec.md", "--autor", "dado=nao,deploy=nao"]]]) {
    let erro = null;
    try { lerArgumentos(argumentos, tres); } catch (e) { erro = e; }
    afirmar(erro !== null && /--autor/.test(erro.message), `lerArgumentos: ${rotulo} → erro de uso que nomeia --autor`);
  }
  let uso = "";
  try { lerArgumentos(["posicional"], tres); } catch (e) { uso = e.message; }
  afirmar(uso.includes("dado=<sim|nao>,deploy=<sim|nao>,migration=<sim|nao>"), "lerArgumentos: a mensagem de uso lista as categorias efetivas");

  // Como processo, com `instalar` (pack de brinquedo, BRAIN_WORKSPACES temporário).
  const raiz = mkdtempSync(join(tmpdir(), "gm-spec-politica-"));
  try {
    const linhaJson = (r) => {
      const linhas = r.stdout.split("\n").filter((l) => l !== "");
      if (linhas.length !== 1) return null;
      try { return JSON.parse(linhas[0]); } catch { return null; }
    };
    const casa = join(raiz, "casa");
    const { script, ambiente } = instalar(casa);
    const rodar = (argumentos, env = ambiente, exec = script) => spawnSync(process.execPath, [exec, ...argumentos], { env, encoding: "utf8", timeout: 30000 });
    const nova = (dir) => {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, "spec.md"), "# Spec de exemplo\n\nAjusta o texto de uma mensagem de ajuda.\n");
      return join(dir, "spec.md");
    };
    const dentro = join(casa, "ws"); // o workspace com o pack
    const fora = join(casa, "fora"); // fora de qualquer workspace: sem pack

    // --categorias com e sem pack.
    let r1 = rodar(["--categorias", "--spec", nova(join(dentro, "a"))]);
    let s1 = linhaJson(r1);
    afirmar(r1.status === 0 && igual(s1?.categorias, ["dado", "precificacao", "deploy", "migration"]), "--categorias com pack: dado, precificacao, deploy, migration");
    afirmar(s1?.rotulos?.precificacao === "precificação" && s1.rotulos.dado === "dado", "--categorias: os rótulos vêm da política");
    afirmar(igual(s1?.politica, { preset: "gm-github@1", pack: "loja-teste@1.0.0" }), "--categorias: a versão da política (preset e pack)");
    r1 = rodar(["--spec", nova(join(fora, "a")), "--categorias"]);
    s1 = linhaJson(r1);
    afirmar(r1.status === 0 && igual(s1?.categorias, ["dado", "deploy", "migration"]) && s1.politica.pack === null, "--categorias sem pack (e com os argumentos em outra ordem): dado, deploy, migration");
    afirmar(readdirSync(join(dentro, "a")).join() === "spec.md", "--categorias não escreve nada");
    for (const [rotulo, argumentos] of [["sem --spec", ["--categorias"]], ["--spec sem valor", ["--categorias", "--spec"]], ["--autor junto", ["--categorias", "--spec", join(dentro, "a", "spec.md"), "--autor", "dado=nao"]], ["arquivo com outro nome", ["--categorias", "--spec", join(casa, "brain-workspaces.json")]]]) {
      const r = rodar(argumentos);
      afirmar(r.status === 2 && r.stdout === "" && r.stderr.startsWith("sensivel.mjs: "), `--categorias: ${rotulo} → código 2, stdout vazio`);
    }

    // Módulo do resolvedor ausente → código 2, e a rodada nem começa (registro intacto, sem registro novo).
    {
      const sem = join(raiz, "sem-resolvedor");
      const inst = instalar(sem, { comResolvedor: false });
      const specSem = nova(join(sem, "ws", "a"));
      for (const argumentos of [["--categorias", "--spec", specSem], ["--spec", specSem, "--autor", "dado=nao,precificacao=nao,deploy=nao,migration=nao"]]) {
        const r = rodar(argumentos, inst.ambiente, inst.script);
        afirmar(r.status === 2 && r.stdout === "" && r.stderr.includes("política do workspace ilegível") && !/--spec|--autor/.test(r.stderr), `sem o resolvedor (${argumentos[0]}) → código 2, "política do workspace ilegível"`);
      }
      afirmar(!existsSync(join(sem, "ws", "a", "sensibilidade.json")), "sem o resolvedor: nenhum registro é criado");
      const consulta = rodar(["--consultar", "--spec", specSem], inst.ambiente, inst.script);
      afirmar(consulta.status === 0 && linhaJson(consulta)?.motivo === "sem registro", "--consultar roda sem o resolvedor (não o carrega)");
    }

    // Pack inválido → ErroConfig → código 2.
    {
      const ruim = join(raiz, "pack-ruim");
      const inst = instalar(ruim);
      writeFileSync(join(ruim, "pack", "pack.json"), JSON.stringify({ schemaVersion: 1, id: "x", version: "1.0.0", chaveDeFora: true }));
      const r = rodar(["--categorias", "--spec", nova(join(ruim, "ws", "a"))], inst.ambiente, inst.script);
      afirmar(r.status === 2 && r.stdout === "" && r.stderr.includes("política do workspace ilegível"), "pack inválido → código 2, política do workspace ilegível");
    }

    // Rodada nova grava `politica` (com pack e sem pack) e a ordem das categorias de saída.
    const AUTOR_4 = "dado=nao,precificacao=nao,deploy=nao,migration=nao";
    const AUTOR_3 = "dado=nao,deploy=nao,migration=nao";
    {
      const spec = nova(join(dentro, "b"));
      const saida = linhaJson(rodar(["--spec", spec, "--autor", AUTOR_4]));
      const registro = JSON.parse(readFileSync(join(dentro, "b", "sensibilidade.json"), "utf8"));
      afirmar(igual(registro.rodadas[0].politica, { preset: "gm-github@1", pack: "loja-teste@1.0.0", categorias: ["dado", "precificacao", "deploy", "migration"] }), "rodada nova grava politica {preset, pack, categorias} (com pack)");
      afirmar(igual(Object.keys(registro.uniao), ["dado", "precificacao", "deploy", "migration"]) && igual(Object.keys(registro.rodadas[0].categorias), ["dado", "precificacao", "deploy", "migration"]), "a união e a rodada saem na ordem efetiva");
      afirmar(saida?.linha === "Spec sensível: sim — Jev indisponível (as quatro)", "sem Jev, com pack: Jev indisponível (as quatro)");
      afirmar(CATEGORIAS.every((c) => igual(saida?.categorias[c].motivos, ["jev-indisponivel"])), "sem Jev: cada categoria efetiva leva jev-indisponivel");
    }
    {
      const spec = nova(join(fora, "b"));
      const saida = linhaJson(rodar(["--spec", spec, "--autor", AUTOR_3]));
      const registro = JSON.parse(readFileSync(join(fora, "b", "sensibilidade.json"), "utf8"));
      afirmar(igual(registro.rodadas[0].politica, { preset: "gm-github@1", pack: null, categorias: ["dado", "deploy", "migration"] }), "rodada nova grava politica com pack null (sem pack)");
      afirmar(saida?.linha === "Spec sensível: sim — Jev indisponível (as três)", "sem Jev, sem pack: Jev indisponível (as três)");
      const r = rodar(["--spec", spec, "--autor", AUTOR_4]);
      afirmar(r.status === 2 && /--autor/.test(r.stderr), "sem pack, --autor com a categoria do pack → erro de uso");
    }

    // Registro legado de quatro chaves, numa política de três: nada sai, o veredito só cresce.
    {
      const spec = nova(join(fora, "c"));
      const sha = createHash("sha256").update(readFileSync(spec)).digest("hex");
      const legado = {
        rodadas: [{ data: "2026-01-01T00:00:00.000Z", sha256: sha, autor: {}, cliente: null, categorias: Object.fromEntries(CATEGORIAS.map((c) => [c, { motivos: c === "precificacao" ? ["autor"] : [], jev: { estado: "indisponivel", motivo: "x" } }])) }],
        uniao: { dado: [], precificacao: ["autor"], deploy: [], migration: [] },
      };
      writeFileSync(join(fora, "c", "sensibilidade.json"), JSON.stringify(legado, null, 2) + "\n");
      const saida = linhaJson(rodar(["--spec", spec, "--autor", AUTOR_3]));
      const registro = JSON.parse(readFileSync(join(fora, "c", "sensibilidade.json"), "utf8"));
      afirmar(igual(Object.keys(registro.uniao), ["dado", "precificacao", "deploy", "migration"]), "legado de 4 chaves numa política de 3: a união mantém as quatro, na ordem do arquivo");
      afirmar(igual(registro.uniao.precificacao, ["autor"]), "a categoria que a política atual não tem não perde o motivo");
      afirmar(saida?.sensivel === true && igual(saida.categorias.precificacao, { autor: null, jev: null, motivos: ["autor"] }), "a saída traz a categoria do registro, sem autor nem Jev desta rodada");
      afirmar(saida?.linha === "Spec sensível: sim — autor (precificacao); Jev indisponível (dado, deploy, migration)", "a linha é montada sobre as categorias de saída");
      afirmar(igual(registro.rodadas.at(-1).politica.categorias, ["dado", "deploy", "migration"]) && registro.rodadas.length === 2, "a rodada nova grava a política de 3; a antiga fica como estava");
      // O --consultar enxerga o registro de 4 categorias sem política.
      const c = linhaJson(rodar(["--consultar", "--spec", spec]));
      afirmar(c?.sensivel === true && c.motivo === "união não vazia: dado, precificacao, deploy, migration" && c.linha === "Spec sensível: sim — autor (precificacao); Jev indisponível (dado, deploy, migration)", "--consultar sobre o registro de 4 categorias: lista as quatro, na ordem do arquivo");
    }

    // Registro com só algumas categorias: as efetivas que faltam entram depois, na ordem efetiva.
    {
      const spec = nova(join(dentro, "d"));
      writeFileSync(join(dentro, "d", "sensibilidade.json"), JSON.stringify({ rodadas: [], uniao: { dado: [], deploy: [] } }));
      linhaJson(rodar(["--spec", spec, "--autor", AUTOR_4]));
      const registro = JSON.parse(readFileSync(join(dentro, "d", "sensibilidade.json"), "utf8"));
      afirmar(igual(Object.keys(registro.uniao), ["dado", "deploy", "precificacao", "migration"]), "categorias de saída: as do registro na ordem do arquivo, depois as efetivas que faltam, na ordem efetiva");
    }

    // Duas rodadas com políticas diferentes: a união é por categoria e nada sai.
    {
      const spec = nova(join(dentro, "e"));
      linhaJson(rodar(["--spec", spec, "--autor", "dado=sim,precificacao=nao,deploy=nao,migration=nao"]));
      const semPack = instalar(join(raiz, "casa2"), { comPack: false });
      // A mesma pasta, vista de um workspace sem pack: o registro de 4 categorias convive com a política de 3.
      writeFileSync(semPack.ambiente.BRAIN_WORKSPACES, JSON.stringify({ workspaces: [{ nome: "outro", prefixo: dentro }] }));
      const saida = linhaJson(rodar(["--spec", spec, "--autor", AUTOR_3], semPack.ambiente, semPack.script));
      afirmar(saida?.linha.includes("autor (dado)") && igual(Object.keys(saida.categorias), ["dado", "precificacao", "deploy", "migration"]), "rodada com outra política: a categoria que ficou sem rodada permanece, e o autor de antes também");
      const registro = JSON.parse(readFileSync(join(dentro, "e", "sensibilidade.json"), "utf8"));
      afirmar(registro.rodadas.length === 2 && igual(registro.rodadas.map((r) => r.politica.pack), ["loja-teste@1.0.0", null]), "o registro guarda a política de cada rodada");
    }
  } finally {
    rmSync(raiz, { recursive: true, force: true });
  }
}

// Modo privado (R2.4): a referência congelada na máquina do mantenedor. Sem a flag, não roda.
{
  const i = process.argv.indexOf("--referencia");
  if (i !== -1) {
    const pasta = process.argv[i + 1];
    console.log(`referência: --consultar reproduz consultar.jsonl (${pasta})`);
    let linhas = [];
    try {
      linhas = readFileSync(join(pasta, "consultar.jsonl"), "utf8").split("\n").filter((l) => l.trim() !== "").map((l) => JSON.parse(l));
    } catch (erro) {
      console.error(`não consegui ler ${join(pasta, "consultar.jsonl")}: ${erro.message}`);
      process.exit(2);
    }
    if (linhas.length === 0) {
      console.error("consultar.jsonl está vazio");
      process.exit(2);
    }
    const raizRepo = join(aqui, "..");
    // Com e sem pack: o veredito é o mesmo em qualquer workspace.
    const raiz = mkdtempSync(join(tmpdir(), "gm-spec-referencia-"));
    try {
      const { ambiente } = instalar(raiz);
      for (const { caminho, saida } of linhas) {
        for (const [rotulo, env] of [["ambiente de brinquedo", ambiente], ["ambiente da máquina", { ...process.env, BRAIN_WORKSPACES: ambiente.BRAIN_WORKSPACES }]]) {
          const r = spawnSync(process.execPath, [caminhoModulo, "--consultar", "--spec", join(raizRepo, caminho)], { env, encoding: "utf8", timeout: 30000 });
          let obtido = null;
          try { obtido = JSON.parse(r.stdout); } catch { /* falha abaixo */ }
          // Só os três campos do contrato: os aditivos (`soFailClosed`, `jev`, do #177) não mudam a referência.
          const tres = (o) => (o ? { sensivel: o.sensivel, motivo: o.motivo, linha: o.linha } : o);
          afirmar(r.status === 0 && igual(tres(obtido), tres(saida)), `${caminho}: mesmo sensivel, motivo e linha (${rotulo})`);
        }
      }
    } finally {
      rmSync(raiz, { recursive: true, force: true });
    }
  }
}

console.log("estático: um cliente só, sem rede nem processo (CA6)");
{
  const fonte = readFileSync(caminhoModulo, "utf8");
  const proibido = /fetch\s*\(|XMLHttpRequest|WebSocket|undici|["'](node:)?(http|https|http2|net|tls|dgram|child_process)["']/;
  afirmar(!proibido.test(fonte), "o fonte não casa rede nem child_process");

  // Carregar código (`import(` dinâmico, `require(`, `createRequire(`) só dentro de carregarJev: a
  // posição de cada um tem de cair no corpo dela.
  const inicio = fonte.indexOf("export async function carregarJev");
  const fim = fonte.indexOf("\n}\n", inicio);
  // E o resolvedor da política, carregado só em politicaDaSpec (o --consultar não o carrega).
  const inicioPolitica = fonte.indexOf("export function politicaDaSpec");
  const fimPolitica = fonte.indexOf("\n}\n", inicioPolitica);
  // Os comentários de linha viram espaços (mesmo tamanho, as posições não mudam): citar o contrato num
  // comentário não é carregar código.
  const semComentarios = fonte.replace(/^(\s*)\/\/.*$/gm, (linha) => " ".repeat(linha.length));
  const posicoes = [...semComentarios.matchAll(/\bimport\s*\(|\brequire\s*\(|\bcreateRequire\s*\(/g)].map((x) => x.index);
  afirmar(inicio !== -1 && fim !== -1, "carregarJev existe no fonte");
  afirmar(
    posicoes.length > 0 && posicoes.every((p) => (p > inicio && p < fim) || (p > inicioPolitica && p < fimPolitica)),
    `todo carregamento de código está em carregarJev ou politicaDaSpec (${posicoes.length} encontrado(s))`,
  );
  afirmar(inicioPolitica !== -1 && fimPolitica !== -1 && posicoes.some((p) => p > inicioPolitica && p < fimPolitica), "politicaDaSpec carrega o resolvedor");
  afirmar(fonte.includes("createRequire(import.meta.url)(caminho)"), "o cliente é carregado com createRequire(import.meta.url)(caminho), como no contrato do #42");
}

console.log("strings: deploy nas listas de categorias da Fase 4 e dos docs (CA7)");
{
  const raizRepo = join(aqui, "..");
  const ler = (relativo) => readFileSync(join(raizRepo, relativo), "utf8");
  const fase4 = ler("plugins/gm/skills/esteira/passos/especificar.md"); // o passo `especificar` herdou a Fase 4 do antigo gm-spec (F4b do #113)
  const doc = ler("docs/esteira-gm.md");
  // O template quebra a linha no meio da lista: normaliza os espaços antes de procurar.
  const template = ler("templates/CLAUDE.example.md").replace(/\s+/g, " ");
  // A Fase 4 não traz lista: usa o marcador da política e pede as categorias ao `--categorias`.
  afirmar(fase4.includes("touches any of the ⟨categorias sensíveis⟩"), "a Fase 4 usa o marcador ⟨categorias sensíveis⟩");
  afirmar(fase4.includes('sensivel.mjs" --categorias --spec <path>') && !fase4.includes("--autor dado="), "a Fase 4 pede as categorias ao --categorias e não monta o --autor com lista fixa");
  // Os docs também não trazem lista de domínio: a frase nova fala da política do workspace e do preset.
  const docLinha = doc.replace(/\s+/g, " ");
  afirmar(docLinha.includes("Spec sensível é a que toca uma das categorias sensíveis da política do workspace — no preset `gm-github`, **dado, deploy ou migration**; um pack pode acrescentar as do seu domínio"), "docs/esteira-gm.md: spec sensível é uma das categorias sensíveis da política");
  afirmar(doc.includes("\n### A política do workspace\n") && doc.includes("[`pack.md`](pack.md)"), "docs/esteira-gm.md: o parágrafo `### A política do workspace` aponta para docs/pack.md");
  afirmar(template.includes("(uma das categorias sensíveis da política)"), "o template: spec sensível (uma das categorias sensíveis da política)");
  // Achado 10 do G4: a linha da Verificação pós-deploy do template da spec cita as quatro, como a Fase 4.
  const linhaVerificacao = fase4.split("\n").find((l) => l.startsWith("[query/checagem que prova que funcionou"));
  afirmar(linhaVerificacao?.includes("toca uma das ⟨categorias sensíveis⟩ (Fase 4)") && !/dados ou regra de \w+/.test(linhaVerificacao), "o template da spec: Verificação pós-deploy obrigatória nas categorias sensíveis da política");
  for (const [nome, texto] of [["a Fase 4", fase4], ["docs/esteira-gm.md", doc], ["o template", template]]) {
    for (const velha of [/data, \w+ rules or migrations/, /\(data, \w+, migration\)/, /\(dado, \w+, migration\)/]) {
      afirmar(!velha.test(texto), `${nome} não tem mais a lista de três: ${velha}`);
    }
  }
}

console.log("motivoDoJev: só rótulo da lista fechada (#177)");
{
  const ind = (motivo) => ({ jev: { estado: "indisponivel", motivo } });
  afirmar(motivoDoJev({ categorias: { a: ind("http (429)"), b: ind("desligado") } }) === "http, desligado", "o detalhe depois de \" (\" cai e os rótulos conhecidos passam");
  afirmar(motivoDoJev({ categorias: { a: ind("/home/x/segredo.txt vazou"), b: ind("erro do cliente (TypeError)") } }) === "outro, erro do cliente", "texto fora da lista vira \"outro\"");
  afirmar(motivoDoJev({ categorias: { a: { jev: { estado: "ok", resposta: "nao", confianca: 0.6 } } } }) === "confiança baixa", "\"não\" sem certeza → confiança baixa");
  afirmar(motivoDoJev({}) === "desconhecido", "sem categorias → desconhecido");
}

console.log(falhas === 0 ? "\ntudo certo" : `\n${falhas} falha(s)`);
process.exit(falhas === 0 ? 0 : 1);
