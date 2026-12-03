// Mede a busca contra o workspace FICTÍCIO `examples/loja-exemplo`, sem dado de ninguém.
//
//   npm run eval:exemplo                                  # indexa o exemplo e mede o golden público
//   npm run eval:exemplo -- --base-artefato <pasta>       # compara com um artefato (ver artefato.mjs)
//   npm run eval:exemplo -- --base origin/dev             # idem, com o base compilado de um ref
//
// Os argumentos vão, como estão, para o `eval.mjs`. O que este script acrescenta:
//   1. um índice NOVO, numa pasta temporária (`dist/cli.js --full --embed --grafo`), que some no fim,
//      também em erro — nada é lido da instalação nem escrito nela;
//   2. a prova da demo: depois do eval, a pergunta do caso `"demo": true` do golden tem de trazer, no
//      rank 1, o arquivo que o caso espera. É o que o README mostra a quem chega.
//
// Código: o do eval quando ele não é 0 (1 regrediu, 2 não consegui medir); senão 1 se a demo não está
// no rank 1; senão 0.
// BRAIN_GOLDEN_EXEMPLO troca o golden (só os testes usam: provar o código 1 sem mexer no arquivo).
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { aquecer, argumentosDaBusca, caminhosDaResposta } from "./eval.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const exemplo = resolve(root, "..", "..", "examples", "loja-exemplo");

/** Pergunta uma vez ao servidor, contra o banco dado, e devolve os caminhos do top-5. */
async function perguntarAoServidor(env, caso) {
  const child = spawn(process.execPath, [join(root, "dist", "index.js")], { cwd: root, stdio: ["pipe", "pipe", "pipe"], env });
  const pendentes = new Map();
  let buf = "";
  let err = "";
  child.stderr.on("data", (d) => (err = (err + d.toString()).slice(-2000)));
  child.stdout.on("data", (d) => {
    buf += d.toString();
    let i;
    while ((i = buf.indexOf("\n")) !== -1) {
      const linha = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      try {
        const msg = JSON.parse(linha);
        pendentes.get(msg.id)?.(msg);
      } catch {
        /* linha que não é JSON-RPC */
      }
    }
  });
  let id = 0;
  const pedir = (method, params) =>
    new Promise((res, rej) => {
      const n = ++id;
      const t = setTimeout(() => rej(new Error(`timeout em ${method}\n${err}`)), 30000);
      pendentes.set(n, (m) => (clearTimeout(t), res(m)));
      child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: n, method, params }) + "\n");
    });
  try {
    await pedir("initialize", { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "eval-exemplo", version: "0" } });
    child.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized", params: {} }) + "\n");
    // Sem a semântica pronta a primeira consulta sai só com léxico e pode devolver outro 1º lugar.
    const aq = await aquecer(pedir);
    if (!aq.ok) throw new Error(aq.motivo);
    const msg = await pedir("tools/call", { name: "search_context", arguments: argumentosDaBusca(caso) });
    return caminhosDaResposta(msg?.result?.content?.[0]?.text);
  } finally {
    child.kill();
    await new Promise((r) => (child.exitCode !== null ? r() : child.once("exit", r)));
  }
}

function rodar(args, env) {
  return spawnSync(process.execPath, args, { cwd: root, env, stdio: "inherit", windowsHide: true }).status;
}

async function main(tmp) {
  const caminhoGolden = process.env.BRAIN_GOLDEN_EXEMPLO || join(root, "scripts", "golden-exemplo.json");
  let golden;
  try {
    golden = JSON.parse(readFileSync(caminhoGolden, "utf8"));
  } catch (err) {
    console.error(`EVAL EXEMPLO: golden ilegível em ${caminhoGolden}: ${err.message}`);
    return 2;
  }
  const demo = golden.find((c) => c.demo === true);
  if (!demo) {
    console.error(`EVAL EXEMPLO: nenhum caso com "demo": true em ${caminhoGolden}`);
    return 2;
  }
  for (const arq of ["cli.js", "index.js"]) {
    if (!existsSync(join(root, "dist", arq))) {
      console.error(`EVAL EXEMPLO: dist/${arq} não existe — rode \`npm run build\``);
      return 2;
    }
  }

  const env = {
    ...process.env,
    EXEMPLO: exemplo,
    BRAIN_CONFIG: join(exemplo, "brain.config.json"),
    BRAIN_DB: join(tmp, "brain.db"),
    BRAIN_GOLDEN: caminhoGolden,
  };

  console.log(`indexando ${exemplo} em ${env.BRAIN_DB}`);
  const indexar = rodar([join(root, "dist", "cli.js"), "--full", "--embed", "--grafo"], env);
  if (indexar !== 0) {
    console.error(`EVAL EXEMPLO: a indexação do exemplo saiu com ${indexar}`);
    return 2;
  }

  const codigoEval = rodar([join(root, "scripts", "eval.mjs"), ...process.argv.slice(2)], env);
  if (codigoEval !== 0) return codigoEval ?? 2;

  const caminhos = await perguntarAoServidor({ ...env, BRAIN_SOMENTE_CONSULTA: "1" }, demo);
  const alvos = [].concat(demo.esperado).map((a) => a.split("\\").join("/").toLowerCase());
  const primeiro = (caminhos[0] ?? "").split("\\").join("/").toLowerCase();
  const noRank1 = alvos.some((a) => primeiro.endsWith(a) || primeiro.endsWith(`${a}.md`));
  console.log(`\ndemo: "${demo.q}"\n  rank 1: ${caminhos[0] ?? "(vazio)"}`);
  if (!noRank1) {
    console.error(`EVAL EXEMPLO: a pergunta-demo não trouxe ${alvos.join(" ou ")} no rank 1 (código 1)`);
    return 1;
  }
  console.log("\nEVAL EXEMPLO OK (código 0) — eval sem queda e pergunta-demo no rank 1.");
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const tmp = mkdtempSync(join(tmpdir(), "brain-eval-exemplo-"));
  let codigo = 2;
  // spawnSync não deixa o finally rodar se o processo morrer pelo sinal: limpa e sai.
  for (const sig of ["SIGINT", "SIGTERM"]) {
    process.on(sig, () => {
      rmSync(tmp, { recursive: true, force: true });
      process.exit(130);
    });
  }
  try {
    codigo = await main(tmp);
  } catch (err) {
    console.error(`EVAL EXEMPLO: erro inesperado: ${err?.stack ?? err}`);
    codigo = 2;
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
  process.exit(codigo);
}
