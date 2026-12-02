// Teste da fase "destino dos dados" (F3 do epico do Brain for Work): diretorio de dados
// configuravel, grafo qualificado, alvo do `lembrar` e superficie das tools. As tasks 2-4 estendem
// este arquivo; cada bloco `{ ... }` e uma area.
//
//   node scripts/memoria-teste.mjs     sai 0 se tudo passou, 1 se alguma verificacao falhou,
//                                      2 se o ambiente nao deixou rodar (dist/ ausente)
//
// Sem rede, sem `gh` nem `claude` de verdade, sem tocar o indice vivo nem a instalacao: banco,
// config e pastas sao temporarios e o `env` de cada processo e explicito. Fixtures usam a loja
// ficticia (`loja-api`).
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const aqui = dirname(fileURLToPath(import.meta.url));
const raiz = join(aqui, "..");
const dist = join(raiz, "dist");
if (!existsSync(join(dist, "config.js")) || !existsSync(join(dist, "cli.js"))) {
  console.error("dist/ ausente: rode `npm run build` em brain-mcp/ antes deste teste.");
  process.exit(2);
}

const falhas = [];
let verificacoes = 0;
const afirmar = (cond, msg) => {
  verificacoes++;
  if (!cond) falhas.push(msg);
};
const igual = (real, esperado, msg) =>
  afirmar(JSON.stringify(real) === JSON.stringify(esperado), `${msg}: esperado ${JSON.stringify(esperado)}, veio ${JSON.stringify(real)}`);

const tmp = mkdtempSync(join(tmpdir(), "memoria-teste-"));
const configTmp = (nome, extra = {}) => {
  const p = join(tmp, nome);
  writeFileSync(p, JSON.stringify({ produto: "Loja", roots: [], ...extra }));
  return p;
};

try {
  // ---- dataDir (R3.6): BRAIN_DATA > dados > <pacote>/data --------------------------------------
  // Cada caso roda num processo novo: `config.ts` le BRAIN_CONFIG/BRAIN_DATA do ambiente no boot.
  {
    const dataDir = (env, cfg) => {
      const r = spawnSync(
        process.execPath,
        ["--input-type=module", "-e",
          `const m = await import(${JSON.stringify(pathToFileURL(join(dist, "config.js")).href)});
           process.stdout.write(m.dataDir(${cfg ? "m.loadConfig()" : ""}));`],
        { env: { PATH: process.env.PATH, HOME: tmp, ...env }, encoding: "utf8" },
      );
      return r.status === 0 ? r.stdout : `ERRO: ${r.stderr}`;
    };
    const padrao = join(raiz, "data");
    const dadosCfg = join(tmp, "dados-da-config");
    const cSem = configTmp("sem-dados.json");
    const cCom = configTmp("com-dados.json", { dados: dadosCfg });
    igual(dataDir({ BRAIN_CONFIG: cSem }, false), padrao, "dataDir sem cfg: <pacote>/data");
    igual(dataDir({ BRAIN_CONFIG: cSem }, true), padrao, "dataDir sem `dados`: <pacote>/data");
    igual(dataDir({ BRAIN_CONFIG: cCom }, true), dadosCfg, "dataDir com `dados`");
    igual(dataDir({ BRAIN_CONFIG: cCom, BRAIN_DATA: join(tmp, "env") }, true), join(tmp, "env"), "BRAIN_DATA vence `dados`");
    igual(dataDir({ BRAIN_CONFIG: cSem, BRAIN_DATA: join(tmp, "env") }, false), join(tmp, "env"), "BRAIN_DATA sem cfg");
  }

  // ---- cli.ts grava os espelhos em dataDir ------------------------------------------------------
  {
    const repo = join(tmp, "loja-api");
    mkdirSync(repo);
    const git = (...a) => execFileSync("git", ["-C", repo, ...a], { encoding: "utf8", env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" } });
    git("init", "-q");
    writeFileSync(join(repo, "estornoParcial.ts"), "export const x = 1;\n");
    git("add", ".");
    git("commit", "-q", "-m", "feat: estorno parcial (#214)");
    const cfg = configTmp("cli.json", { git: { repos: [{ path: repo, repo: "loja-api" }], desde: "2000-01-01", maximo: 10 } });
    const dados = join(tmp, "dados-cli");
    const r = spawnSync(process.execPath, [join(dist, "cli.js"), "--git", "--grafo"], {
      env: { PATH: process.env.PATH, HOME: tmp, BRAIN_CONFIG: cfg, BRAIN_DB: join(tmp, "cli.db"), BRAIN_DATA: dados, BRAIN_CLI_ESPERA_MS: "0" },
      encoding: "utf8",
    });
    afirmar(r.status === 0, `cli --git --grafo saiu ${r.status}: ${r.stderr}${r.stdout}`);
    const mensais = existsSync(join(dados, "git")) ? readdirSync(join(dados, "git"), { recursive: true }) : [];
    afirmar(mensais.length > 0, "cli: espelho do git gravado em BRAIN_DATA/git");
    afirmar(!existsSync(join(raiz, "data", "git", "loja-api")), "cli: nada gravado em <pacote>/data/git/loja-api");
  }

  // ---- grafo.resolver qualificado (R3.5) --------------------------------------------------------
  // Dois repos com o mesmo numero: `repo#n` e `owner/repo#n` ficam no repo; o numero puro continua
  // casando nos dois (sem regressao); forma qualificada sem entidade devolve vazio, sem cair no puro.
  {
    const { openDb } = await import(pathToFileURL(join(dist, "db.js")).href);
    const { Grafo } = await import(pathToFileURL(join(dist, "grafo.js")).href);
    const db = openDb(join(tmp, "grafo.db"));
    const ins = db.prepare("INSERT INTO entidades (tipo, chave, titulo, repo) VALUES (?, ?, ?, ?)");
    for (const [tipo, chave, repo] of [["card", "card:a#7", "a"], ["pr", "pr:a#7", "a"], ["card", "card:b#7", "b"]]) ins.run(tipo, chave, `t ${chave}`, repo);
    const g = new Grafo(db, { dir: join(tmp, "sem-git"), repos: [] });
    const chaves = (q) => g.resolver(q).map((e) => e.chave).sort();
    igual(chaves("a#7"), ["card:a#7", "pr:a#7"], "resolver repo#n: so o repo a");
    igual(chaves("dono/b#7"), ["card:b#7"], "resolver owner/repo#n: owner descartado, so o repo b");
    igual(chaves("c#7"), [], "resolver repo#n sem entidade: vazio, nao cai no numero puro");
    igual(chaves("#7"), ["card:a#7", "card:b#7", "pr:a#7"], "resolver #7: <3 digitos cai no LIKE de sempre (sem regressao)");
    ins.run("card", "card:a#214", "estorno", "a");
    ins.run("card", "card:b#214", "estorno", "b");
    igual(chaves("214"), ["card:a#214", "card:b#214"], "resolver numero puro: os dois repos, sem regressao");
    igual(chaves("#214"), ["card:a#214", "card:b#214"], "resolver #n: os dois repos, sem regressao");
    db.close();
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

if (falhas.length) {
  console.error(`memoria-teste: ${falhas.length} de ${verificacoes} verificacoes falharam:\n- ${falhas.join("\n- ")}`);
  process.exit(1);
}
console.log(`memoria-teste: ${verificacoes} verificacoes ok`);
