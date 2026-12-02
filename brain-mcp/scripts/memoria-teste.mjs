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
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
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
  // ---- alvoDoEscopo (R3.1-R3.3): pura ------------------------------------------------------------
  {
    const { alvoDoEscopo } = await import(pathToFileURL(join(dist, "memoria.js")).href);
    const repos = ["minha-org/loja-api", "minha-org/loja-web"];
    const tem = (set) => (r, n) => set.includes(`${r}#${n}`);
    const base = (o) => ({ repos, permitidos: repos, legado: true, temCard: tem([]), ...o });
    const r = (escopo, o) => { const x = alvoDoEscopo(escopo, base(o)); return [x.alvo, x.motivo]; };
    const optin = (lista) => ({ legado: false, permitidos: lista });
    // legado: qualificado nao publica
    igual(r("minha-org/loja-api#214", {}), [null, "alvo qualificado só publica com escrita.comentarioNoCard"], "legado: owner/repo#n nao publica");
    igual(r("loja-api#214", {}), [null, "alvo qualificado só publica com escrita.comentarioNoCard"], "legado: repo#n nao publica");
    // opt-in
    igual(r("minha-org/loja-api#214", optin(["minha-org/loja-api"])), ["minha-org/loja-api", ""], "opt-in: owner/repo#n permitido");
    igual(r("minha-org/loja-web#214", optin(["minha-org/loja-api"])), [null, "repo fora do opt-in escrita.comentarioNoCard"], "opt-in: repo fora da lista");
    igual(r("loja-api#214", optin(["minha-org/loja-api"])), ["minha-org/loja-api", ""], "opt-in: repo#n, unico com o nome");
    igual(r("loja-x#214", optin(["minha-org/loja-api"])), [null, "nenhum repo permitido com esse nome"], "opt-in: repo#n sem candidato");
    igual(r("loja-api#214", optin(["a/loja-api", "b/loja-api"])), [null, "nome curto ambíguo — use owner/repo#n (candidatos: a/loja-api, b/loja-api)"], "opt-in: nome curto ambiguo");
    igual(r("minha-org/loja-api#214", optin([])), [null, "repo fora do opt-in escrita.comentarioNoCard"], "escrita.comentarioNoCard: [] nunca publica");
    // numero puro
    igual(r("214", { temCard: tem(["minha-org/loja-api#214"]) }), ["minha-org/loja-api", ""], "legado: numero puro, um repo tem o card");
    igual(r("#214", { temCard: tem(["minha-org/loja-api#214"]) }), ["minha-org/loja-api", ""], "legado: #n");
    igual(r("214", { temCard: tem(["minha-org/loja-api#214", "minha-org/loja-web#214"]) }), [null, "escopo ambíguo — use owner/repo#n (candidatos: minha-org/loja-api, minha-org/loja-web)"], "legado: dois repos com o mesmo numero");
    igual(r("214", {}), [null, "card não encontrado nos repos permitidos"], "legado: nenhum repo tem o card");
    igual(r("214", { ...optin(repos), temCard: tem(["minha-org/loja-api#214"]) }), [null, "número puro não publica: use owner/repo#n"], "opt-in: numero puro nunca publica");
    // nao e card
    igual(r("precificacao", {}), [null, ""], "feature: sem motivo");
    igual(r("estornoParcial.ts", optin(repos)), [null, ""], "arquivo: sem motivo");
    igual(r(undefined, {}), [null, ""], "sem escopo: sem motivo");
  }

  // ---- registrarDecisao: publicacao e o gh falso (R3.1-R3.4) -----------------------------------
  // Processo a parte, com o hook de embeddings falso e um `gh` falso a frente do PATH: toda chamada
  // vai para gh.log, `issue view` responde pelo espelho em BRAIN_DATA, `issue comment` sai 0 (ou
  // GH_FALHA=1 sai 1). Nada alcanca o GitHub.
  {
    const bin = join(tmp, "bin");
    mkdirSync(bin);
    const ghLog = join(tmp, "gh.log");
    writeFileSync(join(bin, "gh"), `#!/bin/sh\necho "$@" >> "${ghLog}"\n[ "$1 $2" = "issue view" ] && exit 1\n[ "$1 $2" = "issue comment" ] && [ -n "$GH_FALHA" ] && exit 1\nexit 0\n`, { mode: 0o755 });
    const dados = join(tmp, "dados-lembrar");
    const decisoes = join(tmp, "decisoes");
    mkdirSync(join(dados, "github", "docs", "loja-api", "cards"), { recursive: true });
    writeFileSync(join(dados, "github", "docs", "loja-api", "cards", "214.md"), "# card\n");
    const repos = ["minha-org/loja-api", "minha-org/loja-web"];
    const rodar = (escopo, escrita, extraEnv = {}) => {
      writeFileSync(ghLog, "");
      const cfg = configTmp("lembrar.json", {
        roots: [{ path: decisoes, source: "decisao", repo: null }],
        github: { repos, syncIntervalMin: 60, commentsSinceDays: 30, maxItems: 10 },
        ...(escrita === undefined ? {} : { escrita }),
      });
      const codigo = `
        const { openDb } = await import(${JSON.stringify(pathToFileURL(join(dist, "db.js")).href)});
        const { Grafo } = await import(${JSON.stringify(pathToFileURL(join(dist, "grafo.js")).href)});
        const { registrarDecisao } = await import(${JSON.stringify(pathToFileURL(join(dist, "memoria.js")).href)});
        const db = openDb(process.env.BRAIN_DB);
        const g = new Grafo(db, { dir: "/nao-existe", repos: [] });
        const r = await registrarDecisao(db, g, { fato: "Teste de publicacao do lembrar.", tipo: "decisao", escopo: ${JSON.stringify(escopo)} });
        process.stdout.write(JSON.stringify(r.publicacao));
        process.exit(0); // o timer de 30 s do embedding (Promise.race) manteria o processo vivo`;
      const p = spawnSync(process.execPath, ["--import", join(aqui, "embeddings-falso-hook.mjs"), "--input-type=module", "-e", codigo], {
        env: { PATH: `${bin}:${process.env.PATH}`, HOME: tmp, BRAIN_CONFIG: cfg, BRAIN_DB: join(tmp, `lembrar-${Math.random()}.db`), BRAIN_DATA: dados, ...extraEnv },
        encoding: "utf8",
      });
      const chamadas = readFileSync(ghLog, "utf8").split("\n").filter(Boolean);
      return { status: p.status, pub: p.status === 0 ? JSON.parse(p.stdout) : p.stderr, comentarios: chamadas.filter((l) => l.startsWith("issue comment")) };
    };
    const optin = { escrita: { comentarioNoCard: ["minha-org/loja-api"] } };
    let x = rodar("214", undefined);
    igual([x.pub.onde, x.comentarios.length], ["minha-org/loja-api#214", 1], "legado, numero puro: um comentario em loja-api");
    afirmar(x.comentarios[0]?.includes("--repo minha-org/loja-api"), "legado: o comentario vai para o repo certo");
    x = rodar("minha-org/loja-api#214", undefined);
    igual([x.pub.onde, x.pub.motivo, x.comentarios.length], [null, "alvo qualificado só publica com escrita.comentarioNoCard", 0], "legado, qualificado: nenhum comentario");
    x = rodar("minha-org/loja-api#214", optin.escrita);
    igual([x.pub.onde, x.comentarios.length], ["minha-org/loja-api#214", 1], "opt-in, qualificado: um comentario no repo da lista");
    x = rodar("minha-org/loja-web#214", optin.escrita);
    igual([x.pub.onde, x.comentarios.length], [null, 0], "opt-in, repo fora da lista: nenhum comentario");
    x = rodar("214", optin.escrita);
    igual([x.pub.onde, x.pub.motivo, x.comentarios.length], [null, "número puro não publica: use owner/repo#n", 0], "opt-in, numero puro: nenhum comentario");
    x = rodar("minha-org/loja-api#214", {});
    igual([x.pub.onde, x.comentarios.length], [null, 0], "escrita: {} (sem a lista) = []: nunca publica");
    x = rodar("minha-org/loja-api#214", { comentarioNoCard: [] });
    igual([x.pub.onde, x.comentarios.length], [null, 0], "escrita.comentarioNoCard: [] nunca publica");
    x = rodar("precificacao", undefined);
    igual([x.pub.onde, x.pub.motivo, x.comentarios.length], [null, "", 0], "feature: nada publicado, sem motivo");
    x = rodar("minha-org/loja-api#214", optin.escrita, { GH_FALHA: "1" });
    igual([x.pub.onde, x.pub.motivo], [null, "falha ao comentar no GitHub"], "gh falha: a decisao fica, publicacao nao diz que publicou");
  }
  // ---- read_doc canonico (R3.7) -----------------------------------------------------------------
  // Servidor de verdade por stdio, em somente-consulta, contra raizes temporarias: uma com um
  // documento e um link simbolico para fora, e uma raiz que nao existe (nunca casa, nao derruba).
  {
    const raiz = join(tmp, "raiz-rd");
    const fora = join(tmp, "fora-rd");
    mkdirSync(raiz, { recursive: true });
    mkdirSync(fora, { recursive: true });
    writeFileSync(join(raiz, "dentro.md"), "# Dentro\n\nconteudo de dentro\n");
    writeFileSync(join(fora, "segredo.md"), "# Fora\n\nconteudo de fora\n");
    symlinkSync(join(fora, "segredo.md"), join(raiz, "atalho.md"));
    symlinkSync(fora, join(raiz, "pasta-fora"));
    // Raiz que e ela mesma link simbolico para uma pasta real (caso legitimo que o realpath nao pode quebrar).
    const raizReal = join(tmp, "raiz-real-rd");
    mkdirSync(raizReal, { recursive: true });
    writeFileSync(join(raizReal, "via-link.md"), "# Via link\n\nconteudo via link\n");
    symlinkSync(raizReal, join(tmp, "raiz-link-rd"));
    const cfg = configTmp("read-doc.json", {
      codeExtensions: [".ts"],
      excludeDirs: ["node_modules"],
      excludeFiles: [],
      maxCodeFileBytes: 200000,
      github: { repos: [], syncIntervalMin: 60, commentsSinceDays: 30, maxItems: 10 },
      git: { repos: [], desde: "2000-01-01", maximo: 10 },
      roots: [
        { path: raiz, source: "notas", repo: null, recursive: true },
        { path: join(tmp, "raiz-que-nao-existe"), source: "notas", repo: null, recursive: true },
        { path: join(tmp, "raiz-link-rd"), source: "notas", repo: null, recursive: true },
      ],
    });
    const filho = spawn(process.execPath, [join(dist, "index.js")], {
      env: { PATH: process.env.PATH, HOME: tmp, BRAIN_CONFIG: cfg, BRAIN_DB: join(tmp, "rd.db"), BRAIN_SOMENTE_CONSULTA: "1" },
      stdio: ["pipe", "pipe", "ignore"],
    });
    let buf = "";
    const espera = new Map();
    filho.stdout.on("data", (d) => {
      buf += d;
      let i;
      while ((i = buf.indexOf("\n")) !== -1) {
        const linha = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        try {
          const m = JSON.parse(linha);
          if (m.id !== undefined) espera.get(m.id)?.(m);
        } catch { /* linha que nao e JSON */ }
      }
    });
    let n = 0;
    const pedir = (method, params) =>
      new Promise((ok, falha) => {
        const id = ++n;
        const t = setTimeout(() => falha(new Error(`${method}: sem resposta em 20 s`)), 20000);
        espera.set(id, (m) => { clearTimeout(t); ok(m); });
        filho.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
      });
    try {
      await pedir("initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "memoria-teste", version: "0" } });
      filho.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) + "\n");
      const ler = async (path) => (await pedir("tools/call", { name: "read_doc", arguments: { path } })).result.content[0].text;
      const recusa = "Caminho fora das raízes";
      afirmar((await ler(join(raiz, "dentro.md"))).includes("conteudo de dentro"), "read_doc: documento dentro da raiz le");
      afirmar((await ler(join(raiz, "atalho.md"))).startsWith(recusa), "read_doc: link simbolico para arquivo de fora e recusado");
      afirmar((await ler(join(raiz, "pasta-fora", "segredo.md"))).startsWith(recusa), "read_doc: link simbolico para pasta de fora e recusado");
      afirmar((await ler(join(fora, "segredo.md"))).startsWith(recusa), "read_doc: caminho de fora segue recusado");
      const inexistente = await ler(join(raiz, "nao-existe.md"));
      afirmar(inexistente.startsWith("Não consegui ler"), `read_doc: alvo inexistente na raiz mantem a resposta de hoje (${inexistente.slice(0, 40)})`);
      const raizLink = join(tmp, "raiz-link-rd");
      afirmar((await ler(join(raizLink, "via-link.md"))).includes("conteudo via link"), "read_doc: raiz que e link simbolico continua lendo");
      const inexLink = await ler(join(raizLink, "nao-existe.md"));
      afirmar(inexLink.startsWith("Não consegui ler"), `read_doc: inexistente sob raiz que e link mantem a resposta de hoje (${inexLink.slice(0, 40)})`);
      afirmar((await ler(join(raiz, "pasta-fora", "nao-existe.md"))).startsWith(recusa), "read_doc: inexistente sob pasta que aponta para fora e recusado (sem oraculo de existencia)");
    } finally {
      filho.kill();
    }
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

if (falhas.length) {
  console.error(`memoria-teste: ${falhas.length} de ${verificacoes} verificacoes falharam:\n- ${falhas.join("\n- ")}`);
  process.exit(1);
}
console.log(`memoria-teste: ${verificacoes} verificacoes ok`);
