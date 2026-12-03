// Testes de concorrência do índice, no estilo de smoke.mjs: sem framework, porque o repo não tem
// um e esta feature não vai introduzir um.
//
// A diferença para o smoke: este roda ISOLADO. smoke.mjs e eval.mjs exercitam o índice real da
// instalação (137 MB, 5.757 docs) — legítimo, porque só leem. Aqui se escreve, se toma liderança
// e se mata processo, então rodar contra o índice vivo seria destrutivo. Daí a fixture
// descartável: BRAIN_CONFIG + BRAIN_DB + BRAIN_LEASE_TTL_MS próprios, num diretório temporário
// que morre no fim.
//
// Duas metades: casos de UNIDADE, que importam dist/ neste mesmo processo, e casos de SERVIDOR,
// que sobem `dist/index.js` de verdade e falam JSON-RPC por stdio. Os de servidor recebem o stub
// determinístico de embeddings (ver embeddings-falso.mjs e a emenda 2026-09-09 da spec).

import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync, existsSync, utimesSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawn, spawnSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { semJev } from "./sem-jev.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
// Antes de qualquer escrita em process.env: os servidores filhos herdam o ambiente já sem o Jev.
const limpeza = semJev(root);
if (limpeza.erro) {
  console.error("FALHOU: " + limpeza.erro);
  process.exit(1);
}
const modulo = (nome) => pathToFileURL(join(root, "dist", nome)).href;
// file:// URL, e não o caminho cru: em Windows o `--import` recusa caminho absoluto
// ("absolute paths must be valid file:// URLs") e o servidor morre antes de logar qualquer coisa.
const hookStub = pathToFileURL(join(root, "scripts", "embeddings-falso-hook.mjs")).href;

// O `envSemJev` do cliente do Jev (#42), resolvido na ordem do contrato: layout do repo, depois o
// da instalação. O contrato exige que todo filho capaz de carregar o cliente nasça sem
// `TYPESAFE_API_KEY` e sem nenhuma `BRAIN_JEV*` (G4 da PR #61, achado 5). Sem o cliente, nada há
// para carregar, e tirar as mesmas chaves à mão dá o mesmo ambiente.
const envSemJev = (() => {
  const claudeHome = process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude");
  const caminho = [join(root, "..", "..", "plugins", "brain", "hooks", "jev.js"), join(root, "..", "hooks", "jev.js"), join(claudeHome, "hooks", "jev.js")].find((c) => existsSync(c));
  if (caminho) return createRequire(import.meta.url)(caminho).envSemJev;
  return (env) => Object.fromEntries(Object.entries(env).filter(([k]) => k !== "TYPESAFE_API_KEY" && !k.startsWith("BRAIN_JEV")));
})();

// TTL curto: o padrão de 60 s tornaria o caso do lease vencido inviável de rodar. Precisa ser
// definido ANTES do import de dist/lease.js — TTL_MS é lido do ambiente no topo do módulo, uma
// vez só. Os servidores filhos recebem o seu próprio (maior) pelo env do spawn.
const TTL_TESTE_MS = 500;
process.env.BRAIN_LEASE_TTL_MS = String(TTL_TESTE_MS);

// Os servidores precisam de um TTL folgado o bastante para o boot inteiro (scan + grafo) caber
// dentro dele, e curto o bastante para o caso de morte abrupta não custar um minuto.
const TTL_SERVIDOR_MS = 3000;
const TIQUE_SERVIDOR_MS = 1000;

// ---------------------------------------------------------------- fixture descartável
const fixture = mkdtempSync(join(tmpdir(), "brain-concorrencia-"));
const dbPath = join(fixture, "brain.db");
const configPath = join(fixture, "brain.config.json");

const configBase = {
  produto: "fixture de teste",
  codeExtensions: [".ts"],
  excludeDirs: ["node_modules", ".git"],
  excludeFiles: [],
  maxCodeFileBytes: 200000,
  github: { repos: [], syncIntervalMin: 60, commentsSinceDays: 30, maxItems: 100 },
  git: { repos: [], desde: "30 days ago", maximo: 200 },
};
const comoRoot = (p) => p.split("\\").join("/");

mkdirSync(join(fixture, "docs"), { recursive: true });
writeFileSync(
  configPath,
  JSON.stringify(
    { ...configBase, roots: [{ path: comoRoot(join(fixture, "docs")), source: "docs", repo: null }] },
    null,
    2
  )
);
process.env.BRAIN_DB = dbPath;
process.env.BRAIN_CONFIG = configPath;

const { openDb, versaoIndice, bumpVersaoIndice } = await import(modulo("db.js"));
const { Lease, TTL_MS, TIQUE_MS } = await import(modulo("lease.js"));
const { VectorIndex, preencherEmbeddings } = await import(modulo("vectors.js"));
const { DIMS, paraBlob } = await import(modulo("embeddings.js"));
// O MESMO embedder que o hook injeta nos servidores: é o que permite ao teste embutir de um lado
// e o servidor filho consultar do outro, com vetores que casam.
const { embedPassagens: embutirFalso } = await import(
  pathToFileURL(join(root, "scripts", "embeddings-falso.mjs")).href
);

// ---------------------------------------------------------------- runner
const casos = [];
const caso = (nome, fn) => casos.push({ nome, fn });
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
// Vetor one-hot: da para conferir identidade sem modelo nenhum.
const vetorFake = (n) => Float32Array.from({ length: DIMS }, (_, i) => (i === n % DIMS ? 1 : 0));
function ok(cond, msg) {
  if (!cond) throw new Error(msg);
}

/** Espera ativa com prazo: o único jeito honesto de testar timer sem cravar sleep chutado. */
async function ate(cond, ms, oQue) {
  const prazo = Date.now() + ms;
  for (;;) {
    if (await cond()) return;
    if (Date.now() > prazo) {
      throw new Error(`timeout (${ms} ms) esperando ${typeof oQue === "function" ? oQue() : oQue}`);
    }
    await dormir(50);
  }
}

// ---------------------------------------------------------------- arnês de servidor
const servidores = [];

/** Uma fixture por caso: banco, config e pasta de documentos próprios, sem interferência. */
function criarFixture(nome, docs = {}, opts = {}) {
  const dir = join(fixture, nome);
  const docsDir = join(dir, "docs");
  mkdirSync(docsDir, { recursive: true });
  for (const [arquivo, conteudo] of Object.entries(docs)) {
    writeFileSync(join(docsDir, arquivo), conteudo);
  }
  // `lembrar` exige um root com source "decisao" e ESTOURA sem ele (memoria.ts:39-44). Só as
  // fixtures que exercitam a tool pagam o diretório extra; as demais seguem exatamente como antes.
  const decisoesDir = join(dir, "decisoes");
  const roots = [{ path: comoRoot(docsDir), source: "docs", repo: null }];
  if (opts.comDecisoes) {
    mkdirSync(decisoesDir, { recursive: true });
    roots.push({ path: comoRoot(decisoesDir), source: "decisao", repo: null });
  }
  const cfg = join(dir, "brain.config.json");
  writeFileSync(cfg, JSON.stringify({ ...configBase, roots }, null, 2));
  return {
    dir,
    docsDir,
    decisoesDir,
    db: join(dir, "brain.db"),
    config: cfg,
    registro: join(dir, "quem-embutiu.log"),
  };
}

/**
 * Sobe `dist/index.js` como o cliente MCP sobe: processo próprio, JSON-RPC por stdio. O stderr é
 * capturado (e não herdado) porque é nele que o servidor diz se nasceu líder ou seguidor — os
 * logs SÃO a asserção de metade destes casos.
 */
function subirServidor(fx, rotulo, envExtra = {}) {
  const child = spawn(process.execPath, ["--import", hookStub, join(root, "dist", "index.js")], {
    cwd: root,
    stdio: ["pipe", "pipe", "pipe"],
    env: {
      ...envSemJev(process.env),
      BRAIN_DB: fx.db,
      BRAIN_CONFIG: fx.config,
      BRAIN_LEASE_TTL_MS: String(TTL_SERVIDOR_MS),
      BRAIN_STUB_REGISTRO: fx.registro,
      ...envExtra,
    },
  });

  const s = { rotulo, child, pid: child.pid, err: "", vivo: true, saida: null };
  child.stderr.on("data", (d) => (s.err += d.toString()));
  child.on("exit", (code, sinal) => {
    s.vivo = false;
    s.saida = { code, sinal };
  });

  let buf = "";
  let proxId = 1;
  const pendentes = new Map();
  child.stdout.on("data", (d) => {
    buf += d.toString();
    let i;
    while ((i = buf.indexOf("\n")) !== -1) {
      const linha = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!linha) continue;
      try {
        const msg = JSON.parse(linha);
        if (msg.id !== undefined && pendentes.has(msg.id)) {
          pendentes.get(msg.id)(msg);
          pendentes.delete(msg.id);
        }
      } catch {
        /* ignora linhas não-JSON */
      }
    }
  });

  s.pedir = (method, params) =>
    new Promise((res, rej) => {
      const id = proxId++;
      pendentes.set(id, res);
      setTimeout(() => rej(new Error(`timeout em ${method} (${rotulo})`)), 20000);
      child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
    });

  s.handshake = async () => {
    await s.pedir("initialize", {
      protocolVersion: "2025-03-26",
      capabilities: {},
      clientInfo: { name: "concorrencia", version: "0" },
    });
    child.stdin.write(
      JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized", params: {} }) + "\n"
    );
  };

  s.chamar = async (name, args) => {
    const r = await s.pedir("tools/call", { name, arguments: args });
    return r.result?.content?.[0]?.text ?? "";
  };

  /**
   * Como `chamar`, mas devolve o que `chamar` esconde: erro de protocolo e `isError`. Quem afirma
   * "a chamada CONCLUIU sem erro" precisa distinguir resposta vazia de falha — e para `chamar` as
   * duas são a mesma string vazia, que é justamente como um teste de CA1 passaria em silêncio.
   */
  s.chamarCru = async (name, args) => {
    const r = await s.pedir("tools/call", { name, arguments: args });
    const texto = (r.result?.content ?? []).map((c) => c.text ?? "").join("\n");
    const erroProtocolo = r.error ? JSON.stringify(r.error).slice(0, 300) : null;
    const isError = r.result?.isError === true;
    return {
      texto,
      erroProtocolo,
      isError,
      falhou: Boolean(erroProtocolo) || isError,
      // O que o CA1 proíbe pelo nome, venha na resposta ou no erro de protocolo.
      comLock: /SQLITE_BUSY|database is locked|database table is locked/i.test(
        texto + (erroProtocolo ?? "")
      ),
      resumo: () => `[${name}] ${erroProtocolo ?? texto.slice(0, 200)}`,
    };
  };

  /** Morte abrupta: em Windows isto é TerminateProcess e NENHUM handler do filho roda. */
  s.matar = () => {
    try {
      child.kill("SIGKILL");
    } catch {
      /* já morreu */
    }
  };

  /** Despedida real de uma sessão MCP: o cliente fecha o stdin e o transporte stdio termina. */
  s.fecharStdin = () => child.stdin.end();

  s.bootou = () => /boot \((líder|seguidor|somente-consulta)\)/.test(s.err);

  /** Um servidor que não bootou tem sempre um porquê no stderr; sem isto o teste só diz "timeout". */
  s.diagnostico = () => {
    const cabeca = `${rotulo} (pid ${s.pid}, ${s.vivo ? "vivo" : `morto ${JSON.stringify(s.saida)}`})`;
    // Morto = há uma exceção no stderr e ela é a resposta: mostra tudo. Vivo = só o rastro final.
    const corpo = s.vivo
      ? s.err.trim().split("\n").slice(-4).join(" | ")
      : s.err.trim().split("\n").join(" | ");
    return `${cabeca}: ${corpo || "<stderr vazio>"}`;
  };
  s.eLider = () => s.err.includes("boot (líder)");

  servidores.push(s);
  return s;
}

const lerLider = (caminho) => {
  const db = openDb(caminho);
  try {
    return db.prepare("SELECT * FROM lider WHERE id = 1").get() ?? null;
  } finally {
    db.close();
  }
};

const lerVersao = (caminho) => {
  const db = openDb(caminho);
  try {
    return Number(versaoIndice(db) || 0);
  } finally {
    db.close();
  }
};

const contar = (caminho, sql, ...args) => {
  const db = openDb(caminho);
  try {
    return Number(db.prepare(sql).get(...args).c);
  } finally {
    db.close();
  }
};

// ---------------------------------------------------------------- casos de unidade
caso("arnes-com-ttl-do-ambiente", async () => {
  ok(TTL_MS === TTL_TESTE_MS, `lease.ts leu TTL ${TTL_MS}, esperava ${TTL_TESTE_MS}`);
});

caso("lease-expirado-e-tomado", async () => {
  const db = openDb(dbPath);
  try {
    const l1 = new Lease(db);
    const l2 = new Lease(db);

    ok(l1.tentarAdquirir() === true, "l1 devia ganhar um lease livre");
    ok(l1.souLider === true, "l1 devia se saber líder");
    ok(l2.tentarAdquirir() === false, "l2 não pode ganhar enquanto o lease do l1 está vivo");
    ok(l2.souLider === false, "l2 devia se saber seguidor");

    const d = l2.dono();
    ok(d !== null, "dono() devia enxergar o líder");
    ok(d.expiraEm > Date.now(), "dono() devia mostrar lease no futuro");
    ok(d.pid === process.pid, `dono().pid ${d.pid} != ${process.pid}`);

    // O ponto do caso: só o tempo destrava a tomada de posse. É isto que dá o CA3 sem watchdog.
    await dormir(TTL_TESTE_MS + 250);
    ok(l2.tentarAdquirir() === true, "l2 devia tomar o lease depois de vencido");
    ok(l1.renovar() === false, "l1 renovou um lease que já não era dele");
    ok(l1.souLider === false, "l1 devia ter se rebaixado a seguidor ao perder");

    // A escapatória explícita: --force / forcar: true toma de um lease VIVO.
    ok(l1.tentarAdquirir() === false, "l1 não pode tomar lease vivo sem forçar");
    ok(l1.tentarAdquirir(true) === true, "forcar: true devia tomar a liderança na hora");
    ok(l2.renovar() === false, "l2 perdeu para o forçado e devia descobrir na renovação");

    // liberar() é condicionado à instância: quem não é dono não apaga o lease alheio.
    l2.liberar();
    ok(l1.dono() !== null, "liberar() de quem não é dono apagou o lease do outro");
    l1.liberar();
    ok(l1.dono() === null, "liberar() do dono devia esvaziar a tabela");
    l1.liberar(); // idempotente: é isto que o torna seguro num handler de exit
  } finally {
    db.close();
  }
});

caso("ttl-zero-desliga-o-lease", async () => {
  // O desligamento a quente do `## Rollback`: BRAIN_LEASE_TTL_MS=0 faz todo lease nascer vencido,
  // então todo processo se elege líder e o comportamento anterior à feature volta sem deploy.
  // Roda em processo filho porque TTL_MS é lido uma vez, no import.
  const filho = [
    `const { openDb } = await import(${JSON.stringify(modulo("db.js"))});`,
    `const { Lease, TTL_MS, TIQUE_MS } = await import(${JSON.stringify(modulo("lease.js"))});`,
    `const db = openDb(process.env.BRAIN_DB);`,
    `const a = new Lease(db); const b = new Lease(db);`,
    `const ra = a.tentarAdquirir();`,
    `await new Promise((r) => setTimeout(r, 5));`, // sem isto, mesmo milissegundo => empate
    `const rb = b.tentarAdquirir();`,
    `a.liberar(); b.liberar(); db.close();`,
    `console.log(JSON.stringify({ TTL_MS, TIQUE_MS, ra, rb }));`,
  ].join("\n");
  const r = spawnSync(process.execPath, ["--input-type=module", "-e", filho], {
    env: { ...process.env, BRAIN_LEASE_TTL_MS: "0", BRAIN_DB: join(fixture, "ttl0.db") },
    encoding: "utf8",
  });
  ok(r.status === 0, `processo filho falhou: ${r.stderr || r.stdout}`);
  const out = JSON.parse(r.stdout.trim().split("\n").pop());
  // A armadilha que este caso existe para pegar: `Number(x) || 60_000` devolveria 60000 aqui.
  ok(out.TTL_MS === 0, `BRAIN_LEASE_TTL_MS=0 produziu TTL ${out.TTL_MS}, esperava 0`);
  ok(out.TIQUE_MS === 1000, `TIQUE_MS ${out.TIQUE_MS}, esperava o piso de 1000`);
  ok(out.ra === true && out.rb === true, "com TTL 0 os dois processos deviam se eleger líder");
});

caso("banco-antigo-abre-sem-passo-manual", async () => {
  // Migration aditiva: um banco escrito pelo código ANTIGO (sem lider/meta) tem de abrir com o
  // código novo e ganhar as tabelas vazias, sem backfill e sem intervenção.
  const antigo = join(fixture, "antigo.db");
  const cru = new DatabaseSync(antigo);
  cru.exec(
    "CREATE TABLE files (path TEXT PRIMARY KEY, mtime INTEGER NOT NULL, size INTEGER NOT NULL," +
      " source TEXT NOT NULL, indexed_at INTEGER NOT NULL);" +
      " INSERT INTO files VALUES ('/velho.md', 1, 1, 'docs', 1);"
  );
  cru.close();

  const db = openDb(antigo);
  try {
    const tabelas = db
      .prepare("SELECT name FROM sqlite_master WHERE type='table'")
      .all()
      .map((r) => r.name);
    ok(tabelas.includes("lider"), "openDb não criou a tabela lider num banco antigo");
    ok(tabelas.includes("meta"), "openDb não criou a tabela meta num banco antigo");
    const n = db.prepare("SELECT COUNT(*) c FROM files").get().c;
    ok(Number(n) === 1, "o dado que já estava no banco antigo não sobreviveu");
    ok(new Lease(db).tentarAdquirir() === true, "não deu para adquirir lease no banco migrado");
  } finally {
    db.close();
  }
});

caso("versao-indice-conta", async () => {
  const db = openDb(join(fixture, "versao.db"));
  try {
    ok(versaoIndice(db) === "", `versão inicial devia ser vazia, veio '${versaoIndice(db)}'`);
    bumpVersaoIndice(db);
    ok(versaoIndice(db) === "1", `após o 1º bump esperava '1', veio '${versaoIndice(db)}'`);
    bumpVersaoIndice(db);
    bumpVersaoIndice(db);
    ok(versaoIndice(db) === "3", `após 3 bumps esperava '3', veio '${versaoIndice(db)}'`);
  } finally {
    db.close();
  }
});

caso("para-ao-perder-o-lease", async () => {
  // CA2, metade de unidade: ao perder o lease, o backfill para no lote corrente e diz que parou.
  const db = openDb(join(fixture, "backfill.db"));
  try {
    db.exec(
      "INSERT INTO docs (id, path, title, source, doc_type)" +
        " VALUES (1, '/backfill.md', 'backfill', 'docs', 'doc')"
    );
    const ins = db.prepare(
      "INSERT INTO chunks (doc_id, breadcrumb, ord, text, token_est) VALUES (1, 'b', ?, ?, 3)"
    );
    for (let i = 0; i < 70; i++) ins.run(i, `trecho ${i}`);

    // Costura da emenda 2026-09-09 (opts.embutir): vetor determinístico, sem carregar o modelo.
    let lotes = 0;
    const embutir = async (textos) => {
      lotes++;
      return textos.map(() => vetorFake(1));
    };

    let recheques = 0;
    const r = await preencherEmbeddings(db, { embutir, aindaSouLider: () => ++recheques === 1 });

    ok(r.interrompido === true, "perder o lease devia devolver interrompido: true");
    ok(r.feitos === 32, `esperava exatamente um lote (32) embutido, veio ${r.feitos}`);
    // O que prova que o recheque vem ANTES do lote e não depois: o 2º lote nunca chegou a ser
    // gerado. Se a ordem estivesse invertida, lotes seria 2 — CPU gasta por quem já não é líder.
    ok(lotes === 1, `embedder chamado ${lotes}x; a 2ª chamada é trabalho de quem já perdeu o lease`);
    ok(recheques === 2, `esperava 2 recheques (um por volta do while), veio ${recheques}`);
    // Saída limpa: o lote só termina no COMMIT, então não existe chunk pela metade no banco.
    const comVetor = Number(
      db.prepare("SELECT COUNT(*) c FROM chunks WHERE embedding IS NOT NULL").get().c
    );
    ok(comVetor === 32, `esperava 32 chunks embutidos no banco, tem ${comVetor}`);
    ok(r.restantes === 38, `restantes ${r.restantes}, esperava 38`);

    // Retomável, e o padrão sem aindaSouLider é o comportamento de hoje: o sucessor continua
    // de onde este parou, sem reembutir o que já tinha vetor.
    const r2 = await preencherEmbeddings(db, { embutir });
    ok(r2.interrompido === false, "sem aindaSouLider nada pode interromper o backfill");
    ok(r2.feitos === 38, `o sucessor devia embutir os 38 restantes, embutiu ${r2.feitos}`);
    ok(r2.restantes === 0, `sobraram ${r2.restantes} chunks sem vetor`);
  } finally {
    db.close();
  }
});

caso("cache-vetorial-expira-por-versao", async () => {
  // CA4, metade de unidade (a de ponta a ponta, com dois servidores, é o caso homônimo abaixo).
  // Um seguidor nunca varre e nunca chama marcarSujo(): sem a versão, o cache serviria para
  // sempre o índice vetorial que ele carregou no boot.
  const caminho = join(fixture, "versao-cache.db");
  const seguidor = openDb(caminho);
  const lider = openDb(caminho);
  try {
    lider.exec(
      "INSERT INTO docs (id, path, title, source, doc_type) VALUES (1, '/v.md', 'v', 'docs', 'doc')"
    );
    const insChunk = lider.prepare(
      "INSERT INTO chunks (doc_id, breadcrumb, ord, text, token_est, embedding)" +
        " VALUES (1, 'b', ?, ?, 3, ?)"
    );
    insChunk.run(0, "chunk do boot", paraBlob(vetorFake(0)));
    bumpVersaoIndice(lider);

    const q = vetorFake(0);
    const vec = new VectorIndex(seguidor, () => versaoIndice(seguidor));
    const controle = new VectorIndex(seguidor); // padrão () => "": o comportamento de hoje
    ok(vec.buscar(q, {}, 10).length === 1, "carga inicial devia enxergar 1 chunk");
    ok(controle.buscar(q, {}, 10).length === 1, "carga inicial do controle devia enxergar 1 chunk");

    // O líder indexa conteúdo novo, por outra conexão. Ninguém chama marcarSujo() no seguidor.
    insChunk.run(1, "chunk que o lider indexou depois", paraBlob(vetorFake(1)));
    bumpVersaoIndice(lider);

    ok(vec.buscar(q, {}, 10).length === 2, "a busca semântica do seguidor envelheceu (CA4)");
    ok(vec.tamanho === 2, `esperava 2 vetores em memória, tem ${vec.tamanho}`);

    // Controle: sem versaoAtual o cache fica congelado — é exatamente o defeito que a correção
    // do card criaria se esta task não existisse, e a prova de que o padrão não muda nada.
    ok(controle.buscar(q, {}, 10).length === 1, "sem versaoAtual o cache não podia recarregar");
    // E marcarSujo() segue sendo caminho válido de invalidação: a versão é 2º gatilho, não troca.
    controle.marcarSujo();
    ok(controle.buscar(q, {}, 10).length === 2, "marcarSujo() deixou de invalidar o cache");

    // Não recarrega à toa: a checagem é um SELECT por consulta, não uma recarga por consulta.
    insChunk.run(2, "chunk sem bump da versao", paraBlob(vetorFake(2)));
    ok(vec.buscar(q, {}, 10).length === 2, "recarregou sem a versão ter mudado");
  } finally {
    seguidor.close();
    lider.close();
  }
});

// ---------------------------------------------------------------- casos de servidor
caso("abrir-em-paralelo-nao-quebra", async () => {
  // Regressão do achado desta task, e ele é do tipo que só aparece sob concorrência real:
  // `PRAGMA journal_mode = WAL` pega uma trava exclusiva breve, e se `busy_timeout` ainda não foi
  // definido, quem perde a corrida leva `database is locked` NA HORA — sem espera e sem retry, o
  // processo morre no boot. Medido antes da correção: 12 mortes em 192 aberturas simultâneas.
  // É exatamente o que o CA1 proíbe, então a ordem dos dois PRAGMAs em openDb() é load-bearing.
  const RODADAS = 5;
  const POR_RODADA = 10;
  const fonte = [
    `const { openDb } = await import(${JSON.stringify(modulo("db.js"))});`,
    `openDb(process.env.D).close();`,
  ].join("\n");

  const quebrados = [];
  let aberturas = 0;
  for (let r = 0; r < RODADAS; r++) {
    // Banco novo a cada rodada: a corrida é na PRIMEIRA definição do journal mode.
    const alvo = join(fixture, "abrir-paralelo", `r${r}`, "brain.db");
    const filhos = await Promise.all(
      Array.from(
        { length: POR_RODADA },
        () =>
          new Promise((res) => {
            const c = spawn(process.execPath, ["--input-type=module", "-e", fonte], {
              env: { ...process.env, D: alvo },
              stdio: ["ignore", "ignore", "pipe"],
            });
            let e = "";
            c.stderr.on("data", (d) => (e += d.toString()));
            c.on("exit", (code) => res({ code, e }));
          })
      )
    );
    aberturas += filhos.length;
    quebrados.push(...filhos.filter((f) => f.code !== 0));
  }

  ok(
    quebrados.length === 0,
    `${quebrados.length}/${aberturas} processos morreram ao abrir o banco em paralelo: ` +
      `${(quebrados[0]?.e ?? "").split("\n").slice(0, 3).join(" | ").slice(0, 240)}`
  );
});

caso("um-so-lider", async () => {
  // CA1: é o caso que reproduz o defeito do card. 4 servidores contra a mesma fixture, subidos
  // ao mesmo tempo de propósito — a disputa tem de ser real, não encenada em série.
  const fx = criarFixture("um-so-lider", {
    "alfa.md": "# Alfa\n\nprimeiro documento da fixture, sobre alfa.\n",
    "beta.md": "# Beta\n\nsegundo documento da fixture, sobre beta.\n",
  });
  const ss = [0, 1, 2, 3].map((i) => subirServidor(fx, `s${i}`));

  await ate(
    () => ss.every((s) => s.bootou()),
    30000,
    () => `o boot dos 4 servidores -> ${ss.map((s) => s.diagnostico()).join(" ;; ")}`
  );
  // Deixa o trabalho de fundo acontecer (setTimeout de 500 ms + grafo + backfill): é AQUI que um
  // seguidor indisciplinado se denunciaria. Sem esta espera o caso passaria por chegar cedo.
  await ate(() => ss.some((s) => s.err.includes("grafo:")), 30000, "o líder reconstruir o grafo");
  await dormir(1500);

  const n = contar(fx.db, "SELECT COUNT(*) c FROM lider");
  ok(n === 1, `esperava exatamente 1 linha em lider, tem ${n}`);
  const dono = lerLider(fx.db);
  ok(Number(dono.expira_em) > Date.now(), "o lease do dono já estava vencido");

  const lideres = ss.filter((s) => s.eLider());
  const seguidores = ss.filter((s) => s.err.includes("boot (seguidor)"));
  ok(lideres.length === 1, `esperava 1 líder, ${lideres.length} se declararam líder`);
  ok(seguidores.length === 3, `esperava 3 seguidores, veio ${seguidores.length}`);
  ok(
    Number(dono.pid) === lideres[0].pid,
    `a tabela aponta o pid ${dono.pid}, mas quem logou "boot (líder)" foi ${lideres[0].pid}`
  );

  // As quatro operações pesadas do TD-2, pela evidência que cada uma deixa no stderr.
  for (const s of seguidores) {
    ok(!s.err.includes("grafo:"), `${s.rotulo} é seguidor e reconstruiu o grafo`);
    ok(!s.err.includes("embeddings:"), `${s.rotulo} é seguidor e gerou embeddings`);
    ok(!s.err.includes("vigia:"), `${s.rotulo} é seguidor e ligou o vigia`);
    ok(!s.err.includes("sync GitHub"), `${s.rotulo} é seguidor e disparou o sync do GitHub`);
  }
});

caso("embute-uma-vez", async () => {
  // CA2 de ponta a ponta: com 3 servidores vivos e chunks sem vetor, só um processo embute.
  // Documentos suficientes para o backfill levar vários lotes de 32: com um punhado deles o líder
  // terminaria antes de qualquer outro processo sequer olhar a cobertura, e o caso passaria por
  // velocidade em vez de por disciplina.
  const docs = {};
  for (let i = 0; i < 120; i++) {
    docs[`d${i}.md`] = `# Documento ${i}\n\nParagrafo do documento numero ${i} para gerar chunk.\n`;
  }
  const fx = criarFixture("embute-uma-vez", docs);
  const ss = [0, 1, 2].map((i) => subirServidor(fx, `s${i}`));
  await ate(
    () => ss.every((s) => s.bootou()),
    30000,
    () => `o boot dos 3 servidores -> ${ss.map((s) => s.diagnostico()).join(" ;; ")}`
  );

  await ate(
    () => contar(fx.db, "SELECT COUNT(*) c FROM chunks WHERE embedding IS NULL") === 0,
    30000,
    "o backfill zerar os chunks sem vetor"
  );

  const total = contar(fx.db, "SELECT COUNT(*) c FROM chunks");
  ok(total >= 120, `esperava ao menos 120 chunks indexados, veio ${total}`);

  // Dá tempo de um segundo processo se atropelar no backfill, se fosse fazê-lo.
  await dormir(1500);

  // A asserção que vale: QUEM chamou o embedder, medido dentro do stub. Pelo log não daria — um
  // processo que chega depois de o backfill terminar fica calado exatamente como um que respeitou
  // o lease, e os dois casos são indistinguíveis justo onde importa distinguir.
  const pids = [...new Set(readFileSync(fx.registro, "utf8").split("\n").filter(Boolean))];
  ok(
    pids.length === 1,
    `esperava 1 processo chamando embedPassagens, chamaram ${pids.length}: ${pids}`
  );
  const lideres = ss.filter((s) => s.eLider());
  ok(lideres.length === 1, `esperava 1 líder, veio ${lideres.length}`);
  ok(
    Number(pids[0]) === lideres[0].pid,
    `quem embutiu foi o pid ${pids[0]}, mas o líder é o ${lideres[0].pid}`
  );
  ok(
    contar(fx.db, "SELECT COUNT(*) c FROM chunks WHERE embedding IS NULL") === 0,
    "sobrou chunk sem vetor depois do backfill"
  );
});

caso("seguidor-nao-envelhece", async () => {
  // CA4 de ponta a ponta, em duas metades que provam coisas diferentes:
  //  - LÉXICA, inteiramente real: o líder indexa um arquivo novo de verdade e o seguidor o acha.
  //  - SEMÂNTICA, com sonda: um chunk que existe no índice vetorial e NÃO existe no FTS. Só o
  //    caminho semântico pode alcançá-lo, então achá-lo prova que o VectorIndex do seguidor
  //    recarregou. Sem esta separação o caso passaria de graça — com um stub de embeddings que é
  //    bag-of-words, qualquer coisa que o vetor acha o FTS também acharia.
  const fx = criarFixture("seguidor-nao-envelhece", {
    "alfa.md": "# Alfa\n\nDocumento de origem sobre alfa, presente desde o boot.\n",
  });
  const lider = subirServidor(fx, "lider");
  await ate(() => lider.eLider(), 30000, "o líder bootar");
  await ate(() => lider.err.includes("[brain] embeddings:"), 30000, "o backfill inicial do líder");

  const seg = subirServidor(fx, "seguidor");
  await ate(() => seg.err.includes("boot (seguidor)"), 30000, "o seguidor bootar");
  await seg.handshake();
  // O caminho semântico só liga depois que o modelo aquece (setTimeout de 500 ms no boot), e
  // `Buscador` degrada para só-léxico em silêncio até lá. Sem esperar por isto, as buscas abaixo
  // sairiam sem semântica e o caso viraria teatro.
  await ate(
    () => seg.err.includes("modelo de embeddings pronto"),
    30000,
    "o modelo de embeddings do seguidor ficar pronto"
  );

  // Aquece o cache do seguidor E confirma que o caminho semântico está vivo nele. Sem esta
  // checagem, tudo o que vem depois passaria mesmo com a busca semântica desligada.
  await ate(
    async () => (await seg.chamar("search_context", { query: "alfa origem", limit: 5 })).includes("alfa"),
    30000,
    "o seguidor responder a primeira busca"
  );
  const aquecimento = await seg.chamar("search_context", { query: "alfa origem", limit: 5 });
  ok(
    !aquecimento.includes("busca semântica indisponível"),
    "o seguidor caiu para só-léxico; o resto do caso perderia o sentido"
  );

  const versaoAntes = lerVersao(fx.db);

  // --- metade léxica: arquivo novo de verdade, indexado pelo líder ---
  const termo = "zeta" + Math.random().toString(36).slice(2, 8);
  writeFileSync(
    join(fx.docsDir, "novo.md"),
    `# Novo\n\nDocumento novo contendo o termo ${termo}, exclusivo desta rodada.\n`
  );
  await ate(
    () => contar(fx.db, "SELECT COUNT(*) c FROM docs WHERE path LIKE '%novo.md'") === 1,
    30000,
    "o vigia do líder indexar o arquivo novo"
  );
  // Espera, não asserção seca: a linha do banco aparece dentro do scan e o log sai depois dele,
  // por um pipe assíncrono. Conferir na hora seria uma corrida contra o próprio teste.
  await ate(
    () => lider.err.includes("índice atualizado"),
    30000,
    "o líder registrar a varredura do arquivo novo"
  );

  const lexica = await seg.chamar("search_context", { query: termo, limit: 5 });
  ok(lexica.includes(termo), `o seguidor não achou ${termo} por via léxica: ${lexica.slice(0, 200)}`);

  const versaoDepois = lerVersao(fx.db);
  ok(
    versaoDepois > versaoAntes,
    `meta.versao_indice não incrementou (${versaoAntes} -> ${versaoDepois})`
  );

  // --- metade semântica: sonda que existe só no índice vetorial ---
  const termoVec = "qsonda" + Math.random().toString(36).slice(2, 8);
  const textoSonda = `Sonda vetorial ${termoVec} alcancavel apenas por cosseno.`;
  const db = openDb(fx.db);
  let chunkSonda;
  try {
    const rDoc = db
      .prepare("INSERT INTO docs (path, title, source, doc_type) VALUES (?, ?, 'docs', 'doc')")
      .run("/sonda-vetorial.md", "sonda vetorial");
    const [vetor] = await embutirFalso([textoSonda]);
    const rChunk = db
      .prepare(
        "INSERT INTO chunks (doc_id, breadcrumb, ord, text, token_est, embedding)" +
          " VALUES (?, 'sonda', 0, ?, 8, ?)"
      )
      .run(Number(rDoc.lastInsertRowid), textoSonda, paraBlob(vetor));
    chunkSonda = Number(rChunk.lastInsertRowid);

    // O controle que dá sentido ao caso: a sonda não entrou no FTS, então o léxico não a alcança.
    const noFts = Number(
      db.prepare("SELECT COUNT(*) c FROM chunks_fts WHERE rowid = ?").get(chunkSonda).c
    );
    ok(noFts === 0, "a sonda vazou para o FTS; o caso deixaria de isolar o caminho semântico");
    bumpVersaoIndice(db);
  } finally {
    db.close();
  }

  let semantica = "";
  await ate(
    async () => {
      semantica = await seg.chamar("search_context", { query: textoSonda, limit: 5 });
      return semantica.includes("sonda-vetorial");
    },
    30000,
    "o seguidor alcançar a sonda por via semântica (o VectorIndex dele precisa recarregar)"
  );
  ok(
    !semantica.includes("busca semântica indisponível"),
    "a consulta que achou a sonda saiu sem o caminho semântico — impossível, algo está errado"
  );
});

caso("rebaixar-e-repromover", async () => {
  // O ciclo que apodrece em silêncio: perder a liderança e recuperá-la no mesmo processo. Se
  // `aoPerder` não zerasse `pesadoAtivo`, a repromoção cairia na guarda de idempotência e o
  // processo voltaria a ser líder SEM vigia e SEM backfill — líder de nome, índice parado.
  const fx = criarFixture("rebaixar-e-repromover", {
    "alfa.md": "# Alfa\n\nDocumento de origem para a fixture do rebaixamento.\n",
  });
  const a = subirServidor(fx, "a");
  await ate(() => a.eLider(), 30000, "o servidor A assumir a liderança");
  await ate(() => a.err.includes("vigia:"), 30000, "o servidor A ligar o vigia");

  // O teste rouba o lease como um `--force` faria, e o SEGURA renovando: sem segurar, o TTL de
  // 500 ms deste processo venceria antes de o A notar, e não haveria rebaixamento nenhum.
  const db = openDb(fx.db);
  const ladrao = new Lease(db);
  ok(ladrao.tentarAdquirir(true) === true, "não deu para tomar a liderança à força");
  const renovando = setInterval(() => {
    try {
      ladrao.renovar();
    } catch {
      /* banco ocupado neste tique não muda nada */
    }
  }, 150);
  try {
    await ate(() => a.err.includes("perdi a liderança"), 30000, "o servidor A se rebaixar");
  } finally {
    clearInterval(renovando);
  }
  ladrao.liberar();
  db.close();

  await ate(() => a.err.includes("assumi o índice"), 30000, "o servidor A ser repromovido");

  // Repromover tem de RELIGAR o vigia, não apenas mudar uma flag. Um arquivo novo é a prova.
  writeFileSync(
    join(fx.docsDir, "apos-repromocao.md"),
    "# Apos\n\nArquivo criado depois de o servidor A ser repromovido.\n"
  );
  await ate(
    () => contar(fx.db, "SELECT COUNT(*) c FROM docs WHERE path LIKE '%apos-repromocao.md'") === 1,
    30000,
    "o servidor A voltar a indexar depois de repromovido"
  );
  const vezes = a.err.split("vigia:").length - 1;
  ok(vezes === 2, `esperava o vigia ligado 2x (boot + repromoção), veio ${vezes}`);
});

caso("posse-apos-morte-abrupta", async () => {
  // CA3, a GARANTIA. Morte sem chance de handler é o caso que a máquina-alvo (Windows) impõe:
  // child.kill() vira TerminateProcess e nada do processo morto roda. Quem responde é o TTL.
  const fx = criarFixture("posse-apos-morte-abrupta", {
    "alfa.md": "# Alfa\n\nDocumento de origem para a fixture da morte abrupta.\n",
  });
  const a = subirServidor(fx, "a");
  await ate(() => a.eLider(), 30000, "o servidor A assumir a liderança");
  const b = subirServidor(fx, "b");
  await ate(() => b.err.includes("boot (seguidor)"), 30000, "o servidor B bootar como seguidor");

  const antes = lerLider(fx.db);
  ok(Number(antes.pid) === a.pid, "a tabela não apontava o A como líder antes da morte");

  a.matar();
  await ate(() => !a.vivo, 10000, "o processo A morrer");

  // Só o vencimento do TTL destrava a posse: nada avisou o B, e é esse o ponto.
  await ate(
    () => b.err.includes("assumi o índice"),
    TTL_SERVIDOR_MS + TIQUE_SERVIDOR_MS + 15000,
    "o servidor B assumir o índice sozinho"
  );
  const depois = lerLider(fx.db);
  ok(
    depois.instancia !== antes.instancia,
    "a instância dona do lease não mudou depois da morte do líder"
  );
  ok(Number(depois.pid) === b.pid, `esperava o pid ${b.pid} como novo dono, veio ${depois.pid}`);

  // A parte que apodrece em silêncio: promover não basta, o novo líder tem de VOLTAR A INDEXAR.
  ok(b.err.includes("vigia:"), "o novo líder não ligou o vigia ao ser promovido");
  writeFileSync(
    join(fx.docsDir, "depois-da-morte.md"),
    "# Depois\n\nArquivo criado depois de o lider original morrer.\n"
  );
  await ate(
    () => contar(fx.db, "SELECT COUNT(*) c FROM docs WHERE path LIKE '%depois-da-morte.md'") === 1,
    30000,
    "o novo líder indexar um arquivo criado após a promoção"
  );
});

caso("posse-apos-saida-graciosa", async () => {
  // CA3, o caminho comum: o cliente MCP fecha o stdin e o transporte stdio termina. Aqui a posse
  // não pode custar o TTL inteiro — o lease sai da tabela na hora e o sucessor assume no tique.
  const fx = criarFixture("posse-apos-saida-graciosa", {
    "alfa.md": "# Alfa\n\nDocumento de origem para a fixture da saida graciosa.\n",
  });
  const a = subirServidor(fx, "a");
  await ate(() => a.eLider(), 30000, "o servidor A assumir a liderança");
  const b = subirServidor(fx, "b");
  await ate(() => b.err.includes("boot (seguidor)"), 30000, "o servidor B bootar como seguidor");
  ok(Number(lerLider(fx.db).pid) === a.pid, "a tabela não apontava o A como líder antes da saída");

  const t0 = Date.now();
  a.fecharStdin();

  // "Na hora" tem de ser bem antes do TTL, senão o handler não estaria fazendo nada.
  await ate(() => lerLider(fx.db) === null, TTL_SERVIDOR_MS - 500, "a tabela lider ficar vazia");
  const msParaLiberar = Date.now() - t0;
  ok(
    msParaLiberar < TTL_SERVIDOR_MS,
    `liberar levou ${msParaLiberar} ms; com o TTL de ${TTL_SERVIDOR_MS} ms isso é esperar o vencimento`
  );

  await ate(
    () => b.err.includes("assumi o índice"),
    TIQUE_SERVIDOR_MS + 15000,
    "o servidor B assumir no tique seguinte"
  );
  const msParaAssumir = Date.now() - t0;
  ok(Number(lerLider(fx.db).pid) === b.pid, "o B logou a posse mas a tabela não o aponta");
  ok(
    msParaAssumir < TTL_SERVIDOR_MS + TIQUE_SERVIDOR_MS,
    `a posse levou ${msParaAssumir} ms — o caminho gracioso não pode custar o TTL inteiro`
  );
});

caso("seguidor-escreve-durante-reindex", async () => {
  // CA1, 2º cenário — o defeito do card na forma mais literal que ele tem. Durante a redação da
  // spec, um `lembrar` devolveu `database is locked` E MESMO ASSIM gravou a linha: falha PARCIAL,
  // que é pior que falhar limpo. Por isso não basta a tool responder sem erro — o caso confere
  // também que a decisão ficou INTEIRA (linha na tabela + arquivo no cofre).
  //
  // Documentos o bastante para o fullReindex do líder segurar a trava por um tempo real: com um
  // punhado deles a transação fecharia antes de o seguidor ser chamado, e o caso passaria por
  // velocidade em vez de por concorrência.
  const docs = {};
  for (let i = 0; i < 400; i++) {
    docs[`d${i}.md`] = `# Documento ${i}\n\nParagrafo do documento numero ${i}, sobre marmota e alfazema.\n`;
  }
  const fx = criarFixture("seguidor-escreve", docs, { comDecisoes: true });
  const lider = subirServidor(fx, "lider");
  await ate(() => lider.eLider(), 30000, () => `o líder bootar -> ${lider.diagnostico()}`);
  // O seguidor só sobe depois de o líder terminar o boot INTEIRO, e a ordem tem duas razões — a
  // segunda custou um vermelho intermitente. (1) O backfill de boot também escreve, e a disputa
  // que este caso mede é com o fullReindex, não com o resto do boot. (2) Com 400 documentos o boot
  // do líder pode levar mais que o TTL de 3 s da fixture, e o tique que renova o lease só começa
  // DEPOIS dele: um seguidor subindo nessa janela acharia o lease vencido e nasceria líder — e o
  // caso ficaria sem seguidor, esperando por um log que nunca viria.
  await ate(
    () => lider.err.includes("[brain] embeddings:"),
    60000,
    () => `o backfill inicial do líder -> ${lider.diagnostico()}`
  );
  const seg = subirServidor(fx, "seguidor");
  await ate(
    () => seg.err.includes("boot (seguidor)"),
    30000,
    () => `o seguidor bootar -> ${seg.diagnostico()}`
  );
  await lider.handshake();
  await seg.handshake();

  let reindexTerminou = false;
  const oReindex = lider
    .chamarCru("reindex", { full: true, forcar: true })
    .then((r) => ((reindexTerminou = true), r));

  // Martela o seguidor ENQUANTO a transação do líder está aberta, em vez de disparar uma vez e
  // torcer para cair na janela certa. Cada rodada faz uma LEITURA e uma ESCRITA — os dois lados
  // que o CA1 exige que concluam —, e a condição do laço garante que toda rodada da lista foi
  // emitida com o reindex ainda em voo. O teto de 40 só impede laço infinito se algo travar.
  const rodadas = [];
  for (let i = 0; !reindexTerminou && i < 40; i++) {
    const busca = await seg.chamarCru("search_context", { query: "marmota alfazema", limit: 3 });
    const lembrar = await seg.chamarCru("lembrar", {
      fato: `Decisao ${i} gravada por um seguidor durante a reindexacao completa do lider.`,
      tipo: "descoberta",
      escopo: "concorrencia",
    });
    rodadas.push({ i, busca, lembrar });
  }

  const reindex = await oReindex;
  ok(!reindex.falhou, `o reindex do líder falhou: ${reindex.resumo()}`);
  ok(rodadas.length >= 1, "nenhuma rodada do seguidor foi emitida durante o reindex");

  for (const { i, busca, lembrar } of rodadas) {
    ok(!busca.falhou, `search_context da rodada ${i} falhou: ${busca.resumo()}`);
    ok(!busca.comLock, `search_context da rodada ${i} bateu em lock: ${busca.resumo()}`);
    ok(!lembrar.falhou, `lembrar da rodada ${i} falhou: ${lembrar.resumo()}`);
    ok(!lembrar.comLock, `lembrar da rodada ${i} bateu em lock: ${lembrar.resumo()}`);
    ok(lembrar.texto.length > 0, `lembrar da rodada ${i} respondeu vazio`);
  }
  // Deliberadamente NÃO se afirma que a busca trouxe resultado: `fullReindex` é `clearAll` (em
  // autocommit) seguido de `scan` (em transação), então existe uma janela COMMITADA de índice
  // vazio, e uma busca honesta do seguidor pode cair nela e responder "Nenhum resultado". O CA1
  // pede que a chamada conclua sem erro, e é isso — e só isso — que se afirma aqui.

  // A prova contra a falha parcial: para cada `lembrar` que respondeu ok tem de haver linha na
  // tabela E arquivo em disco. Era exatamente aqui que o defeito original se escondia.
  const db = openDb(fx.db);
  try {
    const linhas = db
      .prepare("SELECT id, fato, doc_path FROM decisoes WHERE escopo = 'concorrencia' ORDER BY id")
      .all();
    ok(
      linhas.length === rodadas.length,
      `${rodadas.length} lembrar concluíram, mas a tabela tem ${linhas.length} decisões`
    );
    for (const l of linhas) {
      ok(
        existsSync(l.doc_path),
        `decisão ${l.id} ficou pela metade: linha gravada e arquivo ausente (${l.doc_path})`
      );
    }
  } finally {
    db.close();
  }
});

caso("reindex-nao-derruba-lider", async () => {
  // CA3 pelo avesso: mandar o PRÓPRIO líder reindexar tudo não pode custar-lhe a liderança.
  // `clearAll` hoje apaga docs, chunks, FTS e files — se um dia alguém acrescentar `lider` ou
  // `meta` a essa lista, o líder se derrubaria no meio do próprio trabalho e o índice ficaria
  // órfão até o TTL vencer. Este caso é o alarme dessa mudança.
  const fx = criarFixture("reindex-nao-derruba-lider", {
    "alfa.md": "# Alfa\n\nDocumento de origem para a fixture do reindex.\n",
    "beta.md": "# Beta\n\nSegundo documento, para o scan ter o que reindexar.\n",
  });
  const a = subirServidor(fx, "a");
  await ate(() => a.eLider(), 30000, () => `o servidor A assumir a liderança -> ${a.diagnostico()}`);
  await a.handshake();

  // Primeiro full só para levantar o contador acima de 1: se `meta` fosse apagado e recriado pelo
  // bump seguinte, o valor voltaria a '1' — indistinguível de um índice novo se o teste comparasse
  // contra 1. Com o contador em 2+, a queda para 1 fica visível.
  const primeiro = await a.chamarCru("reindex", { full: true });
  ok(!primeiro.falhou, `o primeiro reindex falhou: ${primeiro.resumo()}`);

  const antes = lerLider(fx.db);
  const versaoAntes = lerVersao(fx.db);
  ok(antes !== null && Number(antes.pid) === a.pid, "a tabela não apontava o A antes do reindex");
  ok(versaoAntes >= 2, `esperava versao_indice >= 2 antes do 2º full, veio ${versaoAntes}`);

  const r = await a.chamarCru("reindex", { full: true });
  ok(!r.falhou, `o reindex falhou: ${r.resumo()}`);
  ok(
    /Varridos \d+ arquivos/.test(r.texto),
    `o reindex não relatou varredura: ${r.texto.slice(0, 200)}`
  );

  const depois = lerLider(fx.db);
  ok(depois !== null, "o lease sumiu da tabela no fullReindex — `clearAll` levou `lider` junto");
  ok(
    depois.instancia === antes.instancia,
    "a instância dona do lease mudou durante o reindex do próprio dono"
  );
  ok(Number(depois.expira_em) >= Number(antes.expira_em), "o lease do líder não foi renovado");
  const versaoDepois = lerVersao(fx.db);
  ok(
    versaoDepois > versaoAntes,
    `meta.versao_indice não sobreviveu ao clearAll (${versaoAntes} -> ${versaoDepois})`
  );
  ok(!a.err.includes("perdi a liderança"), "o líder se rebaixou durante o próprio reindex");

  // Líder na tabela é barato; líder DE FATO é o que importa. Arquivo novo tem de ser indexado.
  writeFileSync(
    join(fx.docsDir, "apos-reindex.md"),
    "# Apos\n\nArquivo criado depois do fullReindex do proprio lider.\n"
  );
  await ate(
    () => contar(fx.db, "SELECT COUNT(*) c FROM docs WHERE path LIKE '%apos-reindex.md'") === 1,
    30000,
    "o líder voltar a indexar depois do próprio fullReindex"
  );
});

caso("reindex-recusa-e-forca", async () => {
  // O portão da tool, nos dois lados: a recusa e a escapatória (TD-5). E, no fim, a emenda
  // 2026-09-09 desta task — quem é promovido pelo `forcar` tem de assumir o TRABALHO de líder e
  // não só o título, senão o índice fica com um dono que não vigia nada.
  const fx = criarFixture("reindex-recusa-e-forca", {
    "alfa.md": "# Alfa\n\nDocumento de origem para a fixture da recusa.\n",
  });
  const a = subirServidor(fx, "a");
  await ate(() => a.eLider(), 30000, () => `o servidor A assumir a liderança -> ${a.diagnostico()}`);
  const b = subirServidor(fx, "b");
  await ate(
    () => b.err.includes("boot (seguidor)"),
    30000,
    () => `o servidor B bootar como seguidor -> ${b.diagnostico()}`
  );
  await b.handshake();
  await ate(() => a.err.includes("vigia:"), 30000, "o líder A ligar o vigia");
  // ESPERAR o boot de B terminar é o que dá sentido à última metade do caso, e custou uma
  // mutação para descobrir. `index.ts` só avalia `if (lease.souLider) assumirTrabalhoPesado()`
  // dentro do `setTimeout(…, 500)` do boot; se o `forcar` chegasse antes disso, B ganharia vigia
  // POR AQUELE caminho e o caso passaria mesmo sem o `aoAssumirLideranca` desta task — verde por
  // escalonamento, não por comportamento. "modelo de embeddings pronto" sai de dentro do mesmo
  // setTimeout, então vê-lo no stderr prova que aquela janela já fechou.
  await ate(
    () => b.err.includes("modelo de embeddings pronto"),
    30000,
    () => `o boot de B passar do setTimeout inicial -> ${b.diagnostico()}`
  );

  // --- a recusa ---
  const docsAntes = contar(fx.db, "SELECT COUNT(*) c FROM docs");
  const donoAntes = lerLider(fx.db);
  const recusa = await b.chamarCru("reindex", { full: true });

  ok(!recusa.falhou, `a recusa veio como erro de protocolo, não como resposta: ${recusa.resumo()}`);
  ok(
    /não reindexei/i.test(recusa.texto),
    `a recusa não diz que não reindexou: ${recusa.texto.slice(0, 200)}`
  );
  ok(
    recusa.texto.includes(String(a.pid)),
    `a recusa não é acionável — não cita o pid ${a.pid} do dono: ${recusa.texto.slice(0, 200)}`
  );
  ok(/forcar/i.test(recusa.texto), "a recusa não diz como sair dela (forcar: true)");

  // "Não escreve NADA" é a metade que importa: um `full` que rodasse antes de recusar teria
  // esvaziado o índice. `uso` é a exceção conhecida da spec (TD-2) e não entra nesta conta.
  ok(
    contar(fx.db, "SELECT COUNT(*) c FROM docs") === docsAntes,
    "a recusa mexeu na tabela docs — algo escreveu antes de recusar"
  );
  ok(
    lerLider(fx.db).instancia === donoAntes.instancia,
    "a recusa trocou o dono do lease — a tentativa que falha não pode escrever em `lider`"
  );

  // --- a escapatória ---
  const forcado = await b.chamarCru("reindex", { full: true, forcar: true });
  ok(!forcado.falhou, `o reindex forçado falhou: ${forcado.resumo()}`);
  ok(
    /Varridos \d+ arquivos/.test(forcado.texto),
    `o forçado não varreu: ${forcado.texto.slice(0, 200)}`
  );

  const donoDepois = lerLider(fx.db);
  ok(
    Number(donoDepois.pid) === b.pid,
    `esperava o pid ${b.pid} como dono depois do forcar, veio ${donoDepois.pid}`
  );
  await ate(() => a.err.includes("perdi a liderança"), 30000, "o servidor A se rebaixar");

  // --- a emenda: o promovido assume o trabalho, não só o título ---
  // Sem o `aoAssumirLideranca` que esta task acrescentou, B renovaria o lease para sempre no ramo
  // `if (this.lider)` do tique, sem nunca ligar vigia nem backfill — e como A já se rebaixou e
  // desligou o dele, NINGUÉM indexaria mais nada. O arquivo abaixo é o que separa os dois mundos.
  ok(b.err.includes("vigia:"), "B tomou a liderança e não ligou o vigia (líder só no nome)");
  // E veio pelo caminho certo: o tique anuncia "assumi o índice" ao promover, o `reindex` não.
  // Sem esta linha, um vigia ligado por promoção do tique passaria por prova da emenda.
  ok(
    !b.err.includes("assumi o índice"),
    "B foi promovido pelo tique, não pelo reindex — o caso deixou de provar a emenda"
  );
  writeFileSync(
    join(fx.docsDir, "apos-forcar.md"),
    "# Apos\n\nArquivo criado depois de B tomar a lideranca a forca.\n"
  );
  await ate(
    () => contar(fx.db, "SELECT COUNT(*) c FROM docs WHERE path LIKE '%apos-forcar.md'") === 1,
    30000,
    "o novo líder B indexar um arquivo criado depois da promoção"
  );
});

caso("cli-disputa-o-lease", async () => {
  // A Área 7, que nenhum outro caso alcança: a CLI é um processo à parte, sem MCP e sem stdio, e
  // é o segundo caminho de escrita pesada da feature. Três coisas se provam aqui — a recusa, a
  // espera que de fato REPETE, e a liberação do lease inclusive quando o script sai por erro.
  const fx = criarFixture("cli-disputa-o-lease", {
    "alfa.md": "# Alfa\n\nDocumento de origem para a fixture da CLI.\n",
  });

  /** A CLI roda como o usuário a roda: processo próprio, argv de verdade, stdout/stderr lidos. */
  const rodarCli = (args, env = {}, script = join(root, "dist", "cli.js")) =>
    new Promise((res) => {
      const c = spawn(process.execPath, [script, ...args], {
        cwd: root,
        env: { ...process.env, BRAIN_DB: fx.db, BRAIN_CONFIG: fx.config, ...env },
      });
      let out = "";
      let err = "";
      c.stdout.on("data", (d) => (out += d.toString()));
      c.stderr.on("data", (d) => (err += d.toString()));
      c.on("exit", (code) => res({ code, out, err }));
    });

  const db = openDb(fx.db);
  const dono = new Lease(db);
  ok(dono.tentarAdquirir() === true, "não consegui montar a fixture do lease");
  // Segurar o lease renovando é obrigatório: o TTL deste processo de teste é de 500 ms, e sem a
  // renovação ele venceria no meio da própria asserção — a CLI acharia o índice livre e o caso
  // testaria o contrário do que promete.
  const segurando = setInterval(() => {
    try {
      dono.renovar();
    } catch {
      /* banco ocupado neste tique não muda nada */
    }
  }, 150);

  try {
    const linhaDono = lerLider(fx.db);
    const docsAntes = contar(fx.db, "SELECT COUNT(*) c FROM docs");

    // --- 1. recusa, e recusa ACIONÁVEL ---
    // BRAIN_CLI_ESPERA_MS=0 troca os 10 s de espera por uma tentativa só: a espera é exercitada
    // no passo 2, e pagá-la aqui seria 10 s a cada rodada da suíte por nada.
    const recusa = await rodarCli([], { BRAIN_CLI_ESPERA_MS: "0" });
    ok(recusa.code === 1, `esperava código 1 na recusa, veio ${recusa.code}: ${recusa.err.slice(0, 200)}`);
    ok(recusa.err.includes(String(linhaDono.pid)), `a recusa não cita o pid do dono: ${recusa.err.slice(0, 200)}`);
    ok(recusa.err.includes(linhaDono.host), "a recusa não cita o host do dono");
    ok(/lease até \S/.test(recusa.err), "a recusa não diz até quando vale o lease do dono");
    ok(recusa.err.includes("--force"), "a recusa não diz como sair dela (--force)");
    ok(
      !/Varredura incremental|Reindexação completa/.test(recusa.out),
      "a CLI varreu antes de recusar — a disputa tem de vir antes de qualquer escrita"
    );
    ok(
      contar(fx.db, "SELECT COUNT(*) c FROM docs") === docsAntes,
      "a recusa mexeu na tabela docs"
    );
    ok(lerLider(fx.db).instancia === linhaDono.instancia, "a CLI roubou o lease em vez de recusar");

    // --- 2. a espera REPETE, não é um sleep só ---
    // A CLI sobe com 6 s de prazo enquanto o lease ainda está preso; ~1 s depois o dono some. Se
    // `adquirirComEspera` tentasse uma vez e dormisse o resto, ela terminaria em recusa. Concluir
    // com sucesso só é possível tentando de novo DEPOIS de o lease ser liberado.
    const esperando = rodarCli([], { BRAIN_CLI_ESPERA_MS: "6000" });
    await dormir(1000);
    clearInterval(segurando);
    dono.liberar();
    const persistente = await esperando;
    ok(
      persistente.code === 0,
      `a CLI desistiu em vez de repetir a tentativa (código ${persistente.code}): ${persistente.err.slice(0, 200)}`
    );
    ok(/Varredura incremental/.test(persistente.out), "a CLI ganhou o lease mas não varreu");
    ok(lerLider(fx.db) === null, "a CLI terminou e não devolveu o lease");

    // --- 3. sair por ERRO também devolve o lease ---
    // Um lease órfão de processo morto barraria a próxima CLI e o próximo servidor até o TTL
    // vencer. Não há como fazer a CLI real falhar no meio sem um ponto de injeção de falha no
    // código de produção — que seria maquinário permanente para um caso só —, então o teste
    // injeta o erro numa CÓPIA do artefato já compilado. A cópia mora em dist/ porque os imports
    // dela são relativos (`./config.js`) e só resolvem ao lado dos irmãos.
    const copia = join(root, "dist", "cli-que-estoura.tmp.js");
    const fonte = readFileSync(join(root, "dist", "cli.js"), "utf8");
    const marca = "const indexer = new Indexer(db, config);";
    ok(fonte.includes(marca), "não achei onde injetar o erro na cópia do dist/cli.js");
    writeFileSync(copia, fonte.replace(marca, marca + '\nthrow new Error("estouro proposital");'));
    try {
      const quebrada = await rodarCli([], { BRAIN_CLI_ESPERA_MS: "0" }, copia);
      ok(quebrada.code === 1, `esperava código 1 no estouro, veio ${quebrada.code}`);
      ok(/estouro proposital/.test(quebrada.err), `estourou no lugar errado: ${quebrada.err.slice(0, 200)}`);
      ok(lerLider(fx.db) === null, "a CLI saiu por erro e deixou o lease para trás");
    } finally {
      rmSync(copia, { force: true });
    }
  } finally {
    clearInterval(segurando);
    db.close();
  }
});

// ---------------------------------------------------------------- coluna `semantica` em `uso`
// (card #18) A primeira migração de schema do repo, e quem a alimenta. O que estes casos afirmam
// está nas COLUNAS de `uso`, nunca no texto da resposta — o texto é prosa endereçada ao modelo, e
// foi justamente para não depender dele que o canal `_meta.brain` existe.

/** Última linha de `uso` de uma tool. */
const ultimoUso = (caminho, tool) => {
  const db = openDb(caminho);
  try {
    return db
      .prepare("SELECT vazio, semantica FROM uso WHERE tool = ? ORDER BY id DESC LIMIT 1")
      .get(tool);
  } finally {
    db.close();
  }
};

/** Um banco com o `uso` de ANTES da migração: as mesmas colunas, sem `semantica`. */
const bancoPreMigracao = (nome, linhas = 1) => {
  const caminho = join(fixture, nome);
  const cru = new DatabaseSync(caminho);
  cru.exec(
    "CREATE TABLE uso (id INTEGER PRIMARY KEY, ts INTEGER NOT NULL, tool TEXT NOT NULL," +
      " args TEXT, ms INTEGER NOT NULL, resp_chars INTEGER NOT NULL, vazio INTEGER NOT NULL);"
  );
  const ins = cru.prepare(
    "INSERT INTO uso (ts, tool, args, ms, resp_chars, vazio) VALUES (?, 'search_context', '{}', 10, 100, 0)"
  );
  for (let i = 0; i < linhas; i++) ins.run(i + 1);
  cru.close();
  return caminho;
};

caso("uso-pre-migracao-ganha-a-coluna", async () => {
  // `banco-antigo-abre-sem-passo-manual` acima cobre TABELA nova, que é aditiva de graça dentro do
  // CREATE TABLE IF NOT EXISTS. COLUNA nova não é: sem o ALTER, um banco vivo ficaria para sempre
  // sem `semantica` e o relatório do CA1 não teria o que ler.
  const caminho = bancoPreMigracao("uso-pre-migracao.db");

  const db = openDb(caminho);
  try {
    const cols = db
      .prepare("PRAGMA table_info(uso)")
      .all()
      .map((c) => c.name);
    ok(cols.includes("semantica"), `openDb nao migrou a coluna; veio [${cols.join(", ")}]`);
    for (const nova of ["sessao", "tool_use_id"]) {
      ok(cols.includes(nova), `openDb nao migrou a coluna ${nova}; veio [${cols.join(", ")}]`);
    }

    const linha = db.prepare("SELECT ts, semantica, sessao, tool_use_id FROM uso").get();
    ok(linha !== undefined, "a linha anterior a migracao sumiu");
    ok(Number(linha.ts) === 1, "a migracao reescreveu o dado que ja estava la");
    // O NULL é o contrato, não um detalhe: é ele que mantém a linha velha FORA do denominador da
    // fração de meia-busca. Um DEFAULT 0 aqui diluiria a fração e violaria o CA1 em silêncio.
    ok(
      linha.semantica === null,
      `linha pre-migracao devia ficar NULL, veio ${JSON.stringify(linha.semantica)}`
    );
    ok(linha.sessao === null, `sessao da linha pre-migracao devia ficar NULL, veio ${JSON.stringify(linha.sessao)}`);
    ok(linha.tool_use_id === null, `tool_use_id da linha pre-migracao devia ficar NULL, veio ${JSON.stringify(linha.tool_use_id)}`);

    db.prepare(
      "INSERT INTO uso (ts, tool, args, ms, resp_chars, vazio, semantica) VALUES (?, ?, ?, ?, ?, ?, ?)"
    ).run(2, "search_context", "{}", 5, 10, 0, 1);
  } finally {
    db.close();
  }

  // Reabrir é o caminho comum — toda sessão faz isso. Tem de ver a coluna e NÃO tentar o ALTER.
  const db2 = openDb(caminho);
  try {
    const n = Number(db2.prepare("SELECT COUNT(*) c FROM uso").get().c);
    ok(n === 2, `reabrir o banco migrado devia ver 2 linhas, viu ${n}`);
    const viva = db2.prepare("SELECT semantica FROM uso WHERE ts = 2").get();
    ok(Number(viva.semantica) === 1, `a escrita pos-migracao nao persistiu: ${viva.semantica}`);
  } finally {
    db2.close();
  }
});

caso("migracao-de-uso-sob-concorrencia", async () => {
  // A guarda do `duplicate column name`, e ela só é observável sob disputa real. São oito
  // servidores contra o mesmo arquivo na vida real: o busy_timeout serializa o ALTER, e todos
  // menos um chegam depois de a coluna existir. Quem tratasse isso como erro morreria no boot —
  // exatamente a falha que `abrir-em-paralelo-nao-quebra` documentou para o WAL, noutro PRAGMA.
  const PROCESSOS = 10;
  const caminho = bancoPreMigracao("uso-pre-migracao-paralelo.db", 3);
  const fonte = [
    `const { openDb } = await import(${JSON.stringify(modulo("db.js"))});`,
    `const db = openDb(process.env.D);`,
    `const cols = db.prepare("PRAGMA table_info(uso)").all().map((c) => c.name);`,
    `db.close();`,
    `if (!cols.includes("semantica")) { console.error("sem coluna: " + cols.join(",")); process.exit(3); }`,
  ].join("\n");

  const filhos = await Promise.all(
    Array.from(
      { length: PROCESSOS },
      () =>
        new Promise((res) => {
          const c = spawn(process.execPath, ["--input-type=module", "-e", fonte], {
            env: { ...process.env, D: caminho },
            stdio: ["ignore", "ignore", "pipe"],
          });
          let e = "";
          c.stderr.on("data", (d) => (e += d.toString()));
          c.on("exit", (code) => res({ code, e }));
        })
    )
  );

  const quebrados = filhos.filter((f) => f.code !== 0);
  ok(
    quebrados.length === 0,
    `${quebrados.length}/${filhos.length} processos morreram migrando o mesmo banco em paralelo: ` +
      `${(quebrados[0]?.e ?? "").split("\n").slice(0, 3).join(" | ").slice(0, 240)}`
  );
  ok(
    contar(caminho, "SELECT COUNT(*) c FROM uso") === 3,
    "a migracao concorrente perdeu linhas de uso"
  );
});

caso("busca-vazia-grava-semantica", async () => {
  // O caso que a spec chama de "fácil errar e que quebraria dois critérios de uma vez": a saída
  // `Nenhum resultado` tem o `diag` em escopo mas saía pelo helper `text()` sem ele. Resultado:
  // os negativos do golden set chegariam ao eval sem diagnóstico, e a coluna ficaria NULL
  // justamente nas linhas `vazio = 1` — parte da população cuja fração o CA1 manda medir.
  const fx = criarFixture("uso-busca-vazia", {
    "alfa.md": "# Alfa\n\nDocumento de origem sobre alfa.\n",
  });
  const s = subirServidor(fx, "busca-vazia");
  await ate(() => s.eLider(), 30000, "o servidor bootar");
  await s.handshake();

  // Vazio por construção, não por sorte: a fixture só tem root `docs`, então o filtro
  // `source: "github"` não casa nada nem pelo léxico nem pelo vetor. Um termo sem sentido não
  // serviria — o lado vetorial devolve vizinhos por cosseno mesmo para query que o FTS ignora.
  const r = await s.chamarCru("search_context", { query: "alfa documento", source: "github" });
  ok(!r.falhou, `search_context falhou: ${r.resumo()}`);
  ok(/^Nenhum resultado/.test(r.texto), `esperava resposta vazia, veio: ${r.texto.slice(0, 160)}`);

  await ate(() => ultimoUso(fx.db, "search_context") !== undefined, 10000, "a linha de uso");
  const linha = ultimoUso(fx.db, "search_context");
  ok(Number(linha.vazio) === 1, `vazio devia ser 1, veio ${JSON.stringify(linha.vazio)}`);
  ok(
    linha.semantica !== null && linha.semantica !== undefined,
    "busca vazia gravou semantica NULL: o diagnostico nao viajou no caminho do `Nenhum resultado`"
  );
  ok(
    Number(linha.semantica) === 0 || Number(linha.semantica) === 1,
    `semantica devia ser 0 ou 1, veio ${JSON.stringify(linha.semantica)}`
  );
});

caso("query-vazia-deixa-semantica-nula", async () => {
  // A única saída que legitimamente NÃO carrega diagnóstico: retorna antes de qualquer busca, e
  // ali não há o que diagnosticar. O NULL aqui é correto, e é o que distingue "não busquei" de
  // "busquei e a semântica não respondeu" — distinção de que o CA3 depende para invalidar rodada.
  const fx = criarFixture("uso-query-vazia", {
    "alfa.md": "# Alfa\n\nDocumento de origem sobre alfa.\n",
  });
  const s = subirServidor(fx, "query-vazia");
  await ate(() => s.eLider(), 30000, "o servidor bootar");
  await s.handshake();

  const r = await s.chamarCru("search_context", { query: "   " });
  ok(!r.falhou, `search_context falhou: ${r.resumo()}`);
  ok(/^Query vazia/.test(r.texto), `esperava 'Query vazia', veio: ${r.texto.slice(0, 160)}`);

  await ate(() => ultimoUso(fx.db, "search_context") !== undefined, 10000, "a linha de uso");
  const linha = ultimoUso(fx.db, "search_context");
  ok(Number(linha.vazio) === 1, `vazio devia ser 1, veio ${JSON.stringify(linha.vazio)}`);
  ok(
    linha.semantica === null,
    `'Query vazia' devia gravar semantica NULL, veio ${JSON.stringify(linha.semantica)}`
  );
});

// ---------------------------------------------------------------- modo somente-consulta
caso("somente-consulta-nao-varre", async () => {
  // (card #18) A flag de que o `--base` do eval depende: ele sobe DOIS servidores contra um
  // snapshot congelado do índice, e se qualquer um deles indexasse, base e head mediriam corpora
  // diferentes — deriva de índice vestida de regressão de ranking. O `ttl-zero-desliga-o-lease`
  // acima é o caso que prova por que BRAIN_LEASE_TTL_MS=0 não serviria: lá os DOIS processos se
  // elegem líder, que é o oposto do que se precisa aqui.
  const fx = criarFixture("somente-consulta", {
    "alfa.md": "# Alfa\n\nDocumento sobre alfa, indexado antes do snapshot.\n",
  });

  // 1) Um servidor NORMAL popula o índice e sai pela porta da frente. A saída graciosa esvazia a
  //    tabela `lider` (ver posse-apos-saida-graciosa) — é isso que permite afirmar depois que a
  //    tabela vazia é obra da flag, e não herança de um lease que ficou órfão.
  const normal = subirServidor(fx, "normal");
  await ate(
    () => contar(fx.db, "SELECT COUNT(*) c FROM docs") > 0,
    30000,
    () => `o servidor normal indexar a fixture -> ${normal.diagnostico()}`
  );
  normal.fecharStdin();
  await ate(() => lerLider(fx.db) === null, TTL_SERVIDOR_MS + 10000, "o lease sair da tabela");
  normal.matar();
  await ate(() => !normal.vivo, 15000, "o servidor normal morrer de vez");
  const docsNoSnapshot = contar(fx.db, "SELECT COUNT(*) c FROM docs");

  // 2) Um arquivo que só existe em disco. É a evidência POSITIVA de "não varre": sem ele o caso
  //    provaria apenas que nada mudou num índice que já estava completo.
  writeFileSync(
    join(fx.docsDir, "depois.md"),
    "# Depois\n\nArquivo criado depois do snapshot, sobre depois.\n"
  );

  const s = subirServidor(fx, "so-consulta", { BRAIN_SOMENTE_CONSULTA: "1" });
  await ate(
    () => s.err.includes("boot (somente-consulta)"),
    30000,
    () => `o boot em modo somente-consulta -> ${s.diagnostico()}`
  );
  await s.handshake();
  // O trabalho pesado mora dentro do `setTimeout(…, 500)` do boot, e "modelo de embeddings pronto"
  // sai de DENTRO dele: esperar por essa linha é o que prova que a janela já passou. Sem isto o
  // caso passaria por chegar cedo, e não por comportamento.
  await ate(
    () => s.err.includes("modelo de embeddings pronto"),
    30000,
    () => `o aquecimento do modelo -> ${s.diagnostico()}`
  );
  await dormir(1500);

  // --- não disputa o lease ---
  ok(lerLider(fx.db) === null, "com a flag ligada, alguém apareceu na tabela lider");
  ok(!s.eLider(), "o servidor se declarou líder em modo somente-consulta");
  ok(
    !s.err.includes("boot (seguidor)"),
    "o servidor disputou o lease e virou seguidor — em somente-consulta ele nem tenta"
  );

  // --- não varre ---
  ok(
    contar(fx.db, "SELECT COUNT(*) c FROM docs WHERE path LIKE '%depois.md'") === 0,
    "indexou um arquivo criado depois do snapshot: a flag não segurou a varredura"
  );
  ok(
    contar(fx.db, "SELECT COUNT(*) c FROM docs") === docsNoSnapshot,
    "o número de documentos mudou sob um servidor que só deveria consultar"
  );
  for (const marca of ["grafo:", "vigia:", "embeddings:", "sync GitHub"]) {
    ok(!s.err.includes(marca), `em somente-consulta e mesmo assim fez trabalho pesado (${marca})`);
  }

  // --- mas CONSULTA, e com a metade semântica de pé ---
  // O `aquecer()` que fica não é descuido: um servidor sem semântica faria o eval reprovar por
  // aquecimento (código 2) em vez de por ranking (código 1), e o portão mediria a si mesmo.
  const busca = await s.chamarCru("search_context", { query: "alfa" });
  ok(!busca.falhou, `search_context falhou no modo somente-consulta: ${busca.resumo()}`);
  ok(
    /alfa/i.test(busca.texto) && !/^Nenhum resultado/.test(busca.texto),
    `o servidor parou de achar o que o snapshot tem: ${busca.texto.slice(0, 160)}`
  );

  // --- a tool reindex recusa, e recusa TAMBÉM com forcar ---
  // A escapatória do TD-5 existe para disputar a liderança com outro processo. Aqui não há de
  // quem disputar: se o `forcar` passasse, o eval indexaria o próprio snapshot que congelou.
  for (const args of [{ full: true }, { full: true, forcar: true }]) {
    const r = await s.chamarCru("reindex", args);
    const como = JSON.stringify(args);
    ok(!r.falhou, `reindex ${como} veio como erro de protocolo, não como recusa: ${r.resumo()}`);
    ok(/não reindexei/i.test(r.texto), `reindex ${como} não recusou: ${r.texto.slice(0, 200)}`);
    ok(
      /somente-consulta/i.test(r.texto),
      `a recusa de ${como} não diz o motivo (modo somente-consulta): ${r.texto.slice(0, 200)}`
    );
  }
  ok(lerLider(fx.db) === null, "o reindex recusado promoveu o processo a líder assim mesmo");
  ok(
    contar(fx.db, "SELECT COUNT(*) c FROM docs") === docsNoSnapshot,
    "o reindex recusado escreveu no índice antes de recusar"
  );
  ok(!s.err.includes("vigia:"), "o reindex recusado ligou o vigia do líder");
});

// ---------------------------------------------------------------- relatório de uso (CA1)
// (card #18) O `npm run uso` é o único consumidor humano da tabela `uso`, e passou a vida
// rotulando `ms p50` uma coluna que era `AVG(ms)`. Estes casos afirmam as duas coisas que a
// correção precisa ter: o percentil sai do vetor ordenado, e a fração de meia-busca conta só
// quem foi medido.

/** Roda `scripts/uso.mjs` como um humano roda: processo próprio, banco escolhido pelo BRAIN_DB. */
const rodarUso = (caminho, dias = "14") => {
  const r = spawnSync(process.execPath, [join(root, "scripts", "uso.mjs"), dias], {
    env: { ...process.env, BRAIN_DB: caminho },
    encoding: "utf8",
  });
  return { code: r.status, saida: r.stdout ?? "", erro: r.stderr ?? "" };
};

/** A linha de uma tool no relatório, já quebrada nas colunas que o cabeçalho anuncia. */
const linhaDe = (saida, tool) => {
  const linha = saida.split("\n").find((l) => l.startsWith(tool + " "));
  if (!linha) return null;
  const [t, n, vazias, p50, p90, soLexico, chars] = linha.trim().split(/\s+/);
  return { tool: t, n: Number(n), vazias: Number(vazias), p50, p90, soLexico, chars };
};

/** Banco já migrado com `uso` semeado: valores escolhidos, para o relatório ter o que medir. */
const bancoDeUso = (nome, linhas) => {
  const caminho = join(fixture, nome);
  const db = openDb(caminho);
  try {
    const ins = db.prepare(
      "INSERT INTO uso (ts, tool, args, ms, resp_chars, vazio, semantica)" +
        " VALUES (?, ?, '{}', ?, ?, ?, ?)"
    );
    for (const l of linhas) {
      ins.run(
        l.ts ?? Date.now() - 60000,
        l.tool,
        l.ms,
        l.chars ?? 100,
        l.vazio ?? 0,
        l.semantica ?? null
      );
    }
  } finally {
    db.close();
  }
  return caminho;
};

caso("uso-percentil-e-fracao-de-meia-busca", async () => {
  // Três tools, cada uma existindo por um motivo que as outras não cobrem:
  //  `impar` — 9 chamadas com uma cauda de 900 ms. É aqui que p50 e média DIVERGEM, e a divergência
  //            é a mentira que o CA1 manda desfazer: um relatório que só mostra média faz uma
  //            busca de 50 ms parecer de 140.
  //  `par`   — 4 chamadas. Com n par o percentil por índice NÃO interpola: cai no elemento de
  //            baixo. É contrato, não acaso, e sem um caso par ninguém percebe se ele mudar.
  //  `nulo`  — 3 chamadas sem sinal nenhum. Denominador zero vira `—`, jamais `0 %`.
  const msImpar = [900, 40, 10, 70, 30, 80, 20, 60, 50]; // fora de ordem de propósito
  const semImpar = [null, 0, 1, 1, 0, 1, null, 1, 0]; //     3 zeros, 4 uns, 2 NULL -> 3/7
  const msPar = [30, 10, 40, 20];
  const semPar = [0, 1, 1, 1]; //                            1 zero de 4 medidos   -> 1/4
  const msNulo = [25, 5, 15];

  const caminho = bancoDeUso("uso-percentis.db", [
    ...msImpar.map((ms, i) => ({ tool: "impar", ms, semantica: semImpar[i] })),
    ...msPar.map((ms, i) => ({ tool: "par", ms, semantica: semPar[i] })),
    ...msNulo.map((ms) => ({ tool: "nulo", ms })),
  ]);

  const r = rodarUso(caminho);
  ok(r.code === 0, `uso.mjs saiu com ${r.code}: ${r.erro.slice(0, 400)}`);
  ok(/só-léxico/.test(r.saida), `o cabeçalho não anuncia a coluna só-léxico:\n${r.saida.slice(0, 300)}`);

  // O percentil esperado sai do MESMO vetor ordenado que o humano leria — é essa a definição, e
  // deixá-la no teste é o que permite trocar a implementação sem trocar o contrato.
  const esperado = (v, p) => String([...v].sort((a, b) => a - b)[Math.floor(p * (v.length - 1))]);

  const impar = linhaDe(r.saida, "impar");
  ok(impar !== null, `o relatório não trouxe a linha de 'impar':\n${r.saida}`);
  ok(impar.n === 9, `esperava 9 chamadas em 'impar', veio ${impar.n}`);
  ok(
    impar.p50 === esperado(msImpar, 0.5),
    `p50 de 'impar' veio ${impar.p50}, esperava ${esperado(msImpar, 0.5)}`
  );
  ok(
    impar.p90 === esperado(msImpar, 0.9),
    `p90 de 'impar' veio ${impar.p90}, esperava ${esperado(msImpar, 0.9)}`
  );
  // E a relação que dá sentido ao card: a cauda infla a média acima do p50 e até do p90. Com estes
  // valores a média é 140 e o p50 é 50. As duas asserções acima passariam se `esperado` estivesse
  // errado junto com a implementação; esta não passa, porque não depende da mesma conta.
  const mediaImpar = msImpar.reduce((a, b) => a + b, 0) / msImpar.length;
  ok(
    Number(impar.p50) < mediaImpar && Number(impar.p90) < mediaImpar,
    `p50=${impar.p50} p90=${impar.p90} deviam ficar abaixo da média (${mediaImpar}): a coluna ainda é AVG disfarçado`
  );
  ok(
    Number(impar.p50) === 50 && Number(impar.p90) === 80,
    `p50/p90 de 'impar' deviam ser 50/80, vieram ${impar.p50}/${impar.p90}`
  );

  const par = linhaDe(r.saida, "par");
  ok(par !== null, `o relatório não trouxe a linha de 'par':\n${r.saida}`);
  ok(par.p50 === esperado(msPar, 0.5), `p50 de 'par' veio ${par.p50}, esperava ${esperado(msPar, 0.5)}`);
  ok(par.p90 === esperado(msPar, 0.9), `p90 de 'par' veio ${par.p90}, esperava ${esperado(msPar, 0.9)}`);
  ok(Number(par.p50) === 20, `com n par o percentil cai no elemento de baixo (20), veio ${par.p50}`);

  // --- a fração de meia-busca, que é a metade nova do CA1 ---
  const fracao = (s) => Number(s.replace("%", ""));
  // 3 de 7 MEDIDOS, não 3 de 9: as duas linhas NULL ficam fora do denominador. Se entrassem, a
  // conta daria 33,3% — e é exatamente esse o erro que `COUNT(semantica IS NOT NULL)` cometeria.
  ok(
    Math.abs(fracao(impar.soLexico) - (100 * 3) / 7) < 0.05,
    `só-léxico de 'impar' veio ${impar.soLexico}, esperava ~${((100 * 3) / 7).toFixed(1)}% (3 de 7 medidos, não 3 de 9)`
  );
  ok(
    Math.abs(fracao(par.soLexico) - 25) < 0.05,
    `só-léxico de 'par' veio ${par.soLexico}, esperava 25.0%`
  );

  const nulo = linhaDe(r.saida, "nulo");
  ok(nulo !== null, `o relatório não trouxe a linha de 'nulo':\n${r.saida}`);
  ok(nulo.n === 3, `esperava 3 chamadas em 'nulo', veio ${nulo.n}`);
  ok(
    nulo.soLexico === "—",
    `tool sem nenhum sinal gravado tem de mostrar '—' e não um número; veio ${nulo.soLexico}`
  );
  // O percentil continua valendo para ela: não ter sinal semântico não é não ter latência.
  ok(nulo.p50 === esperado(msNulo, 0.5), `p50 de 'nulo' veio ${nulo.p50}, esperava ${esperado(msNulo, 0.5)}`);
});

caso("uso-relatorio-sobrevive-a-banco-pre-migracao", async () => {
  // O relatório abre somente-leitura e não passa pelo `dist/` — não tem como migrar o banco que
  // recebe. E vai receber bancos velhos: o BRAIN_DB aponta para qualquer instalação, e nem toda
  // instalação subiu o código novo. Sem a guarda do PRAGMA, `npm run uso` morreria inteiro em
  // "no such column: semantica" — uma coluna nova derrubando um relatório anterior a ela.
  const caminho = bancoPreMigracao("uso-relatorio-pre-migracao.db", 3);

  // `bancoPreMigracao` semeia ts = 1, 2, 3 (época de 1970); a janela precisa alcançar lá atrás.
  const antes = rodarUso(caminho, "30000");
  ok(
    antes.code === 0,
    `uso.mjs quebrou com banco pré-migração (code ${antes.code}): ${antes.erro.slice(0, 400)}`
  );
  ok(/só-léxico/.test(antes.saida), `o cabeçalho perdeu a coluna só-léxico:\n${antes.saida.slice(0, 300)}`);
  const l = linhaDe(antes.saida, "search_context");
  ok(l !== null, `o relatório não trouxe a linha de search_context:\n${antes.saida}`);
  ok(l.n === 3, `esperava 3 chamadas, veio ${l.n}`);
  ok(l.soLexico === "—", `banco sem a coluna tem de mostrar '—', veio ${l.soLexico}`);

  // Abre (migrando) e imprime de novo — o caminho real de uma instalação que acabou de subir o
  // código novo. As linhas velhas seguem NULL, então a fração segue `—`, e é assim que o CA1
  // quer: não se inventa medição para quem nunca foi medido.
  openDb(caminho).close();
  const depois = rodarUso(caminho, "30000");
  ok(
    depois.code === 0,
    `uso.mjs quebrou depois da migração (code ${depois.code}): ${depois.erro.slice(0, 400)}`
  );
  const l2 = linhaDe(depois.saida, "search_context");
  ok(l2 !== null, `o relatório sumiu com a linha depois da migração:\n${depois.saida}`);
  ok(l2.n === 3, `a migração mexeu na contagem do relatório: ${l2.n}`);
  ok(
    l2.soLexico === "—",
    `linhas pré-migração têm de ficar fora do denominador mesmo com a coluna presente; veio ${l2.soLexico}`
  );
});

// ---------------------------------------------------------------- colheita do golden set (CA2)
// (card #18) O golden set deixou de ser redigido e passou a ser COLHIDO do uso real. O que estes
// casos afirmam é o pareamento — a janela, o dedup e os dois motivos de descarte —, porque é ali
// que um golden set silenciosamente ganha caso que nunca pode acertar.

const { colher, JANELA_MS } = await import(pathToFileURL(join(root, "scripts", "colher-golden.mjs")).href);

/** Banco com `docs` e `uso` semeados: a colheita lê os dois e revalida um contra o outro. */
const bancoParaColher = (nome, docs, linhas) => {
  const caminho = join(fixture, nome);
  const db = openDb(caminho);
  try {
    const insDoc = db.prepare(
      "INSERT INTO docs (path, title, source, repo, feature, doc_type) VALUES (?, ?, ?, ?, ?, ?)"
    );
    for (const d of docs) {
      insDoc.run(
        d.path,
        d.title ?? d.path,
        d.source ?? "docs",
        d.repo ?? null,
        d.feature ?? null,
        d.doc_type ?? "doc"
      );
    }
    const insUso = db.prepare(
      "INSERT INTO uso (ts, tool, args, ms, resp_chars, vazio, semantica) VALUES (?, ?, ?, 10, 100, ?, ?)"
    );
    for (const l of linhas) insUso.run(l.ts, l.tool, JSON.stringify(l.args), l.vazio ?? 0, l.semantica ?? null);
  } finally {
    db.close();
  }
  return caminho;
};

const colherDe = (caminho) => {
  const db = new DatabaseSync(caminho, { readOnly: true });
  try {
    return colher(db);
  } finally {
    db.close();
  }
};

/** Roda o `colher` como um humano roda: processo próprio, banco e golden escolhidos pelo ambiente. */
const rodarColher = (caminhoDb, caminhoGolden) => {
  const r = spawnSync(process.execPath, [join(root, "scripts", "colher-golden.mjs")], {
    env: { ...process.env, BRAIN_DB: caminhoDb, BRAIN_GOLDEN: caminhoGolden },
    encoding: "utf8",
  });
  return { code: r.status, saida: r.stdout ?? "", erro: r.stderr ?? "" };
};

caso("colher-janela-dedup-e-os-dois-descartes", async () => {
  const T = 1700000000000;
  const P = (n) => "C:\\fx\\docs\\" + n + ".md";
  // Cenários separados por 1 h para não se contaminarem: a busca varre para a FRENTE, e um
  // `read_doc` solto seria pareado por qualquer busca anterior que ainda estivesse na janela.
  const h = (n) => T + n * 3600000;
  const docs = [
    { path: P("valido") },
    { path: P("limite") },
    { path: P("tardio") },
    { path: P("primeira") },
    { path: P("segunda") },
    { path: P("incoerente"), source: "mapa", repo: null },
    { path: P("vazia") },
  ];
  const uso = [
    // (a) par dentro da janela
    { ts: h(1), tool: "search_context", args: { query: "por que a consulta valida encontra o alvo dela?" } },
    { ts: h(1) + 89000, tool: "read_doc", args: { path: P("valido") } },
    // (b) EXATAMENTE 90 s: a borda é inclusiva, e é contrato — sem caso, ninguém nota se ela mudar
    { ts: h(2), tool: "search_context", args: { query: "consulta na borda" } },
    { ts: h(2) + JANELA_MS, tool: "read_doc", args: { path: P("limite") } },
    // (c) 91 s: fora. A leitura já é de outro assunto.
    { ts: h(3), tool: "search_context", args: { query: "consulta tardia" } },
    { ts: h(3) + JANELA_MS + 1000, tool: "read_doc", args: { path: P("tardio") } },
    // (d) query repetida: vence a PRIMEIRA, e a chave é normalizada (trim + lowercase)
    { ts: h(4), tool: "search_context", args: { query: "consulta repetida" } },
    { ts: h(4) + 1000, tool: "read_doc", args: { path: P("primeira") } },
    { ts: h(5), tool: "search_context", args: { query: "  CONSULTA Repetida  " } },
    { ts: h(5) + 1000, tool: "read_doc", args: { path: P("segunda") } },
    // (e) alvo que não está em `docs`: apodreceu ou saiu do índice
    { ts: h(6), tool: "search_context", args: { query: "consulta de alvo sumido" } },
    { ts: h(6) + 1000, tool: "read_doc", args: { path: P("nunca-indexado") } },
    // (f) alvo que não satisfaz os próprios filtros: par temporal FALSO (emenda 2026-09-11)
    { ts: h(7), tool: "search_context", args: { query: "consulta com filtro", repo: "operations-center" } },
    { ts: h(7) + 1000, tool: "read_doc", args: { path: P("incoerente") } },
    // (g) busca que voltou vazia nunca vira caso positivo, mesmo com leitura logo depois
    { ts: h(8), tool: "search_context", args: { query: "consulta que voltou vazia" }, vazio: 1 },
    { ts: h(8) + 1000, tool: "read_doc", args: { path: P("vazia") } },
  ];

  const caminho = bancoParaColher("colheita-pareamento.db", docs, uso);
  const { casos, avisos, contagem } = colherDe(caminho);
  const porQuery = new Map(casos.map((c) => [c.q.trim().toLowerCase(), c]));

  const valida = porQuery.get("por que a consulta valida encontra o alvo dela?");
  ok(valida !== undefined, "o par dentro da janela não virou caso");
  ok(
    valida.esperado[0] === "docs/valido.md",
    `o 'esperado' tem de ser os DOIS últimos segmentos, nunca o caminho absoluto da máquina; veio ${valida.esperado[0]}`
  );
  ok(valida.estilo === "natural", "query com '?' é 'natural' — é o que o filtro de CLI do eval usa");
  ok(porQuery.has("consulta na borda"), `90 s exatos ficam DENTRO da janela (${JANELA_MS} ms)`);
  ok(!porQuery.has("consulta tardia"), "91 s ficam fora da janela e o caso é descartado");

  const repetida = porQuery.get("consulta repetida");
  ok(repetida !== undefined, "a query repetida sumiu inteira em vez de sobrar uma vez");
  ok(repetida.esperado[0] === "docs/primeira.md", `no dedup vence a PRIMEIRA ocorrência; veio ${repetida.esperado[0]}`);
  ok(contagem.repetidas === 1, `esperava 1 repetida descartada, veio ${contagem.repetidas}`);

  ok(!porQuery.has("consulta de alvo sumido"), "alvo fora de 'docs' tem de ser descartado");
  ok(contagem.semAlvo === 1, `esperava 1 descarte por alvo ausente, veio ${contagem.semAlvo}`);
  ok(
    avisos.some((a) => a.includes("nunca-indexado")),
    "descarte por alvo ausente tem de sair como AVISO nomeando o alvo, não em silêncio"
  );

  // A emenda 2026-09-11, que é a razão de este caso existir: o alvo tem 'repo' null e a busca
  // filtrou por 'operations-center'. O search.ts:184-187 compara por igualdade, então aquela busca
  // JAMAIS devolveria aquele alvo — é par temporal falso, e emitido valeria 0 para sempre.
  ok(!porQuery.has("consulta com filtro"), "alvo que não satisfaz os próprios filtros tem de ser descartado");
  ok(contagem.incoerentes === 1, `esperava 1 descarte por incoerência, veio ${contagem.incoerentes}`);
  ok(
    avisos.some((a) => a.includes("par temporal falso")),
    "o descarte por incoerência tem de se explicar no aviso; senão vira mistério na próxima colheita"
  );

  ok(!porQuery.has("consulta que voltou vazia"), "busca com 'vazio = 1' não pode virar caso positivo");
  ok(casos.length === 3, `esperava 3 casos colhidos (válido, borda, repetida), vieram ${casos.length}`);
});

caso("colher-preserva-manuais-e-e-idempotente", async () => {
  const T = 1700000000000;
  const docs = [];
  const uso = [];
  // 60 pares sintéticos: é o piso do CA2, e a asserção de cobertura mora dentro do próprio script.
  // O primeiro alvo é 'source: code' e o segundo é do 'operations-center' — as duas coberturas que
  // o CA2 exige, e que ele exige POR ALVO, não pelo filtro do caso.
  for (let i = 0; i < 60; i++) {
    const path = "C:\\fx\\colhidos\\alvo-" + i + ".md";
    docs.push({ path, source: i === 0 ? "code" : "docs", repo: i === 1 ? "operations-center" : null });
    const ts = T + i * 600000;
    uso.push({ ts, tool: "search_context", args: { query: `pergunta numero ${i}` } });
    uso.push({ ts: ts + 1000, tool: "read_doc", args: { path } });
  }
  docs.push({ path: "C:\\fx\\docs\\alvo-manual.md" }, { path: "C:\\fx\\docs\\alvo-antigo.md" });

  const caminhoDb = bancoParaColher("colheita-preservacao.db", docs, uso);
  const caminhoGolden = join(fixture, "golden-preservacao.json");
  writeFileSync(
    caminhoGolden,
    JSON.stringify(
      [
        {
          q: "caso manual que ninguém pode apagar",
          filtros: { source: null, repo: null, feature: null, doc_type: null },
          esperado: ["docs/alvo-manual.md"],
          tipo: "positivo",
          estilo: "natural",
          origem: "manual",
          nota: "a nota também sobrevive",
        },
        // Formato antigo: sem 'origem', sem 'filtros', sem 'tipo'. É a remarcação única de que a
        // spec fala — depois dela o caso é 'manual' e nunca mais é tocado.
        { q: "caso do formato antigo", esperado: ["docs/alvo-antigo.md"], estilo: "keywords" },
        {
          q: "negativo estrutural do fixture",
          filtros: { source: "mapa", repo: "operations-center", feature: null, doc_type: null },
          esperado: [],
          tipo: "negativo",
          estilo: "natural",
          volatil: false,
          origem: "manual",
        },
        {
          q: "negativo volatil do fixture",
          filtros: { source: null, repo: "repo-que-nao-existe", feature: null, doc_type: null },
          esperado: [],
          tipo: "negativo",
          estilo: "keywords",
          volatil: true,
          origem: "manual",
        },
        // Colhido de uma safra velha: ESTE tem de ser substituído, senão "preservar" viraria "nunca
        // mais atualizar" e o golden set congelaria no primeiro dia.
        {
          q: "colhido de uma safra que já passou",
          filtros: { source: null, repo: null, feature: null, doc_type: null },
          esperado: ["docs/alvo-que-nem-existe.md"],
          tipo: "positivo",
          estilo: "keywords",
          origem: "uso:2020-01-01",
        },
      ],
      null,
      2
    )
  );

  const r1 = rodarColher(caminhoDb, caminhoGolden);
  ok(r1.code === 0, `colher saiu com ${r1.code}: ${r1.erro.slice(0, 500)}`);
  const depois1 = readFileSync(caminhoGolden, "utf8");
  const casos1 = JSON.parse(depois1);
  const acha = (q) => casos1.find((c) => c.q === q);

  const manual = acha("caso manual que ninguém pode apagar");
  ok(manual !== undefined, "o caso manual foi APAGADO pela recolheita");
  ok(manual.origem === "manual" && manual.nota === "a nota também sobrevive", "o caso manual voltou mutilado");
  ok(manual.esperado[0] === "docs/alvo-manual.md", "o 'esperado' do caso manual mudou");

  const antigo = acha("caso do formato antigo");
  ok(antigo !== undefined, "o caso do formato antigo sumiu em vez de ser remarcado");
  ok(antigo.origem === "manual", `formato antigo tem de virar 'manual'; veio ${antigo.origem}`);
  ok(antigo.tipo === "positivo" && antigo.filtros.source === null, "a remarcação tem de completar o formato novo");

  ok(
    acha("colhido de uma safra que já passou") === undefined,
    "caso 'uso:*' velho tem de ser SUBSTITUÍDO, não preservado — senão o golden set congela no primeiro dia"
  );
  ok(casos1.filter((c) => c.tipo === "negativo").length === 2, "os dois negativos têm de sobreviver");
  const colhidos1 = casos1.filter((c) => String(c.origem).startsWith("uso:")).length;
  ok(colhidos1 === 60, `esperava 60 casos colhidos, vieram ${colhidos1}`);

  // Idempotência: a segunda rodada não pode mexer em nada. Sem isto, "preserva os manuais" seria
  // verdade num dia e mentira no outro, e o 'git diff' de cada colheita viraria ruído ilegível.
  const r2 = rodarColher(caminhoDb, caminhoGolden);
  ok(r2.code === 0, `a segunda colheita saiu com ${r2.code}: ${r2.erro.slice(0, 500)}`);
  ok(readFileSync(caminhoGolden, "utf8") === depois1, "a segunda colheita mudou o arquivo: não é idempotente");
});

caso("colher-falha-sem-escrever-quando-a-cobertura-nao-fecha", async () => {
  // Um clone novo, com 'uso' quase vazio. Se o script escrevesse antes de conferir, ele APAGARIA o
  // golden set versionado — que é a ENTRADA do portão — justamente quando ninguém está olhando.
  const docs = [{ path: "C:\\fx\\docs\\unico.md" }];
  const uso = [
    { ts: 1700000000000, tool: "search_context", args: { query: "unica pergunta do clone novo" } },
    { ts: 1700000001000, tool: "read_doc", args: { path: "C:\\fx\\docs\\unico.md" } },
  ];
  const caminhoDb = bancoParaColher("colheita-magra.db", docs, uso);
  const caminhoGolden = join(fixture, "golden-magro.json");
  const antes = JSON.stringify(
    [
      {
        q: "o golden set que já existia",
        filtros: { source: null, repo: null, feature: null, doc_type: null },
        esperado: ["docs/unico.md"],
        tipo: "positivo",
        estilo: "keywords",
        origem: "manual",
      },
    ],
    null,
    2
  );
  writeFileSync(caminhoGolden, antes);

  const r = rodarColher(caminhoDb, caminhoGolden);
  ok(r.code !== 0, "colheita sem cobertura tem de sair com código diferente de zero");
  ok(/COLHEITA FALHOU/.test(r.erro), `a falha tem de ser RUIDOSA; stderr veio: ${r.erro.slice(0, 300)}`);
  ok(/mínimo do CA2/.test(r.erro), "a mensagem tem de dizer qual cobertura faltou, não só que falhou");
  ok(readFileSync(caminhoGolden, "utf8") === antes, "o golden.json foi SOBRESCRITO por uma colheita que falhou");
});

// ---------------------------------------------------------------- eval como portão (CA3)
// (card #18) O eval deixa de ser relatório e passa a ser portão, e portão tem uma obrigação a mais
// que relatório: distinguir "o ranking piorou" (código 1) de "a medição não aconteceu" (código 2).
// Os casos abaixo afirmam a métrica e, principalmente, as três formas de NÃO ter medido — cada uma
// delas, se tratada como medição, faria o portão devolver um número falso com toda a confiança.

const evalMod = await import(pathToFileURL(join(root, "scripts", "eval.mjs")).href);

const filtrosNulos = { source: null, repo: null, feature: null, doc_type: null };
const casoPositivo = (q, esperado) => ({
  q,
  filtros: filtrosNulos,
  esperado: [esperado],
  tipo: "positivo",
  estilo: "keywords",
  origem: "manual",
});
const casoNegativo = (q, filtros, volatil) => ({
  q,
  filtros: { ...filtrosNulos, ...filtros },
  esperado: [],
  tipo: "negativo",
  estilo: "keywords",
  volatil,
  origem: "manual",
});

/**
 * Mensagem JSON-RPC como a do `search_context`, montada à mão. `brain === null` forja a
 * resposta SEM `_meta.brain` — a que um servidor antigo daria, e que nenhum servidor atual produz.
 */
const respostaForjada = (caminhos, brain = { semantica: true, lexicais: 1, vetoriais: 1, colapsados: 0 }) => {
  const texto = caminhos.length
    ? caminhos
        .map((p, i) => `${i + 1}. Titulo ${i + 1}\n   [docs]\n   ${p}\n   trecho do resultado ${i + 1}`)
        .join("\n\n") + "\n\nUse read_doc(path) para ler o documento inteiro ou uma seção."
    : 'Nenhum resultado para "x". Tente termos mais curtos/sinônimos, ou remova filtros.';
  const result = { content: [{ type: "text", text: texto }] };
  if (brain !== null) result._meta = { brain };
  return { jsonrpc: "2.0", id: 1, result };
};

caso("eval-ndcg-sobre-ranks-conhecidos", async () => {
  const { ndcg5, avaliar, veredito } = evalMod;
  const veio = [1, 2, 3, 4, 5, 6].map((r) => Number(ndcg5(r).toFixed(2)));
  ok(
    JSON.stringify(veio) === JSON.stringify([1, 0.63, 0.5, 0.43, 0.39, 0]),
    `nDCG@5 dos ranks 1..6 devia ser [1, 0.63, 0.5, 0.43, 0.39, 0], veio [${veio.join(", ")}]`
  );
  ok(ndcg5(0) === 0, "rank 0 (não veio) tem de valer 0");

  // O mesmo número, agora saindo de uma resposta: o rank é a POSIÇÃO do bloco, não a primeira linha
  // que contém o alvo. O trecho do 1º resultado cita o caminho do alvo de propósito — um parser que
  // procurasse "linha parecida com caminho" daria rank 1 aqui.
  const alvo = "C:\\fx\\docs\\alvo.md";
  const ruido = (n) => `C:\\fx\\docs\\ruido-${n}.md`;
  const resposta = respostaForjada([ruido(1), ruido(2), alvo, ruido(4), ruido(5)]);
  resposta.result.content[0].text = resposta.result.content[0].text.replace(
    "trecho do resultado 1",
    "C:\\fx\\docs\\alvo.md citado dentro de um trecho"
  );
  const noTerceiro = avaliar(casoPositivo("q3", "docs/alvo.md"), resposta);
  ok(noTerceiro.rank === 3, `alvo no 3º bloco devia dar rank 3, deu ${noTerceiro.rank}`);
  ok(Math.abs(noTerceiro.ndcg - 0.5) < 1e-12, `rank 3 devia valer 0.5, valeu ${noTerceiro.ndcg}`);

  const noPrimeiro = avaliar(casoPositivo("q1", "docs/alvo.md"), respostaForjada([alvo]));
  const foraDoTop = avaliar(casoPositivo("q0", "docs/alvo.md"), respostaForjada([ruido(1), ruido(2)]));
  const negativoOk = avaliar(casoNegativo("n1", { source: "github" }, false), respostaForjada([]));
  const negativoFurado = avaliar(casoNegativo("n2", { source: "github" }, false), respostaForjada([ruido(1)]));
  ok(negativoOk.ndcg === 1 && negativoFurado.ndcg === 0, "negativo vale 1 se vazio e 0 se não");
  ok(!negativoFurado.invalido, "negativo ESTRUTURAL com resultado é medição (vale 0), não invalidação");

  // A métrica do portão é a média sobre TODOS os casos, negativos inclusive.
  const v = veredito([noPrimeiro, noTerceiro, foraDoTop, negativoOk, negativoFurado]);
  ok(v.codigo === 0, `rodada válida sem --base devia ser código 0, veio ${v.codigo}`);
  ok(Math.abs(v.ndcg - (1 + 0.5 + 0 + 1 + 0) / 5) < 1e-12, `nDCG@5 da rodada devia ser 0.5, veio ${v.ndcg}`);
  // Os secundários olham só os positivos: hit@k de um negativo não quer dizer nada.
  ok(v.positivos === 3 && v.hit1 === 1 && v.hit5 === 2, `hit@1/hit@5 errados: ${v.hit1}/${v.hit5} de ${v.positivos}`);
  ok(Math.abs(v.mrr - (1 + 1 / 3 + 0) / 3) < 1e-12, `MRR errado: ${v.mrr}`);
});

caso("eval-sem-diagnostico-e-distinto-de-so-lexico", async () => {
  const { avaliar, veredito, CODIGO } = evalMod;
  const positivo = casoPositivo("alvo", "docs/alvo.md");
  const alvo = ["C:\\fx\\docs\\alvo.md"];

  const semMeta = avaliar(positivo, respostaForjada(alvo, null));
  const soLexico = avaliar(positivo, respostaForjada(alvo, { semantica: false, lexicais: 1, vetoriais: 0, colapsados: 0 }));
  const metaSemSinal = avaliar(positivo, respostaForjada(alvo, { lexicais: 1 }));

  ok(semMeta.invalido?.tipo === "sem-diagnostico", `sem _meta.brain devia ser 'sem-diagnostico', veio ${semMeta.invalido?.tipo}`);
  ok(soLexico.invalido?.tipo === "so-lexico", `semantica === false devia ser 'so-lexico', veio ${soLexico.invalido?.tipo}`);
  ok(semMeta.invalido.tipo !== soLexico.invalido.tipo, "ausência de diagnóstico foi confundida com semântica caída");
  ok(metaSemSinal.invalido?.tipo === "sem-diagnostico", "`_meta.brain` sem `semantica` booleano tem de contar como ausente");

  // O caso que é fácil errar: negativo VAZIO sem diagnóstico. Vazio parece "passou", mas sem o sinal
  // não se sabe se veio vazio por construção ou porque a metade vetorial nem rodou.
  const negativoSemMeta = avaliar(casoNegativo("vazio", { source: "github" }, false), respostaForjada([], null));
  ok(negativoSemMeta.invalido?.tipo === "sem-diagnostico", "negativo vazio sem _meta.brain foi aceito como satisfeito");

  for (const [rotulo, a] of [["sem _meta.brain", semMeta], ["semantica false", soLexico], ["negativo sem _meta", negativoSemMeta]]) {
    const v = veredito([avaliar(positivo, respostaForjada(alvo)), a]);
    ok(v.codigo === CODIGO.NAO_MEDI, `${rotulo}: um caso inválido numa rodada boa devia dar código 2, deu ${v.codigo}`);
    ok(v.codigo !== CODIGO.REGREDIU, `${rotulo}: medição que não aconteceu virou 'regrediu'`);
  }
  ok(veredito([avaliar(positivo, respostaForjada(alvo))]).codigo === CODIGO.NAO_CAIU, "a rodada de controle devia dar 0");
});

/**
 * Um índice pequeno e COM vetores, montado uma vez e compartilhado pelos casos de ponta a ponta.
 * Compartilhar é seguro justamente pelo que eles provam: toda rodada do eval mede um snapshot, e o
 * primeiro caso afirma que o banco da fixture sai intocado.
 */
let indiceDoEval = null;
async function montarIndiceDoEval() {
  if (indiceDoEval) return indiceDoEval;
  const fx = criarFixture("eval", {
    "alfa.md": "# Alfa\n\nDocumento sobre alfa, o alvo do caso positivo.\n",
    "beta.md": "# Beta\n\nDocumento sobre beta, que fala de outra coisa.\n",
  });
  const s = subirServidor(fx, "indexa-eval");
  // `semantica` só sai true com chunk embutido (`search.ts`: `cobertura().comEmbedding > 0`), e o
  // servidor do eval, em somente-consulta, não embute nada: o índice tem de chegar pronto.
  await ate(
    () =>
      contar(fx.db, "SELECT COUNT(*) c FROM chunks") > 0 &&
      contar(fx.db, "SELECT COUNT(*) c FROM chunks WHERE embedding IS NULL") === 0,
    30000,
    () => `o índice da fixture ganhar vetores -> ${s.diagnostico()}`
  );
  s.fecharStdin();
  await ate(() => lerLider(fx.db) === null, TTL_SERVIDOR_MS + 10000, "o lease sair da tabela");
  s.matar();
  await ate(() => !s.vivo, 15000, "o servidor de indexação morrer de vez");
  indiceDoEval = fx;
  return fx;
}

const escreverGolden = (nome, casos) => {
  const caminho = join(fixture, nome);
  writeFileSync(caminho, JSON.stringify(casos, null, 2));
  return caminho;
};

/**
 * Roda o eval como o portão roda: processo próprio, banco/config/golden pelo ambiente. O stub de
 * embeddings chega ao servidor que o eval sobe pelo NODE_OPTIONS — o eval não tem, e não deve ter,
 * nenhuma opção que saiba que teste existe.
 *
 * `instalacao` roda uma CÓPIA do eval.mjs a partir de outra pasta (as guardas do `--base` leem a pasta
 * onde ele roda); `null` no `envExtra` tira a variável do ambiente herdado.
 */
const rodarEval = (fx, golden, envExtra = {}, { instalacao = root, args = [] } = {}) =>
  new Promise((res) => {
    const env = {
      ...process.env,
      BRAIN_DB: fx.db,
      BRAIN_CONFIG: fx.config,
      BRAIN_GOLDEN: golden,
      NODE_OPTIONS: [process.env.NODE_OPTIONS, `--import=${hookStub}`].filter(Boolean).join(" "),
      ...envExtra,
    };
    for (const [k, v] of Object.entries(env)) if (v === null) delete env[k];
    const c = spawn(process.execPath, [join(instalacao, "scripts", "eval.mjs"), ...args], {
      cwd: instalacao,
      stdio: ["ignore", "pipe", "pipe"],
      env,
    });
    let saida = "";
    let erro = "";
    c.stdout.on("data", (d) => (saida += d.toString()));
    c.stderr.on("data", (d) => (erro += d.toString()));
    const prazo = setTimeout(() => c.kill(), 90000);
    c.on("exit", (code) => {
      clearTimeout(prazo);
      const snapshot = saida.match(/^snapshot: (.+) \(\d/m)?.[1] ?? null;
      res({ code, saida, erro, snapshot, tudo: () => (saida + erro).slice(-1500) });
    });
  });

const golden3 = () => [
  casoPositivo("alfa", "docs/alfa.md"),
  // Estrutural: a fixture só tem root `docs`, então `source: github` não casa nem léxico nem vetor.
  casoNegativo("alfa estrutural", { source: "github" }, false),
  casoNegativo("alfa volatil", { repo: "repo-que-nao-esta-no-indice" }, true),
];

caso("eval-mede-sobre-snapshot-sem-tocar-o-indice", async () => {
  const fx = await montarIndiceDoEval();
  const usoAntes = contar(fx.db, "SELECT COUNT(*) c FROM uso");
  const docsAntes = contar(fx.db, "SELECT COUNT(*) c FROM docs");

  const r = await rodarEval(fx, escreverGolden("golden-eval-ok.json", golden3()));
  ok(r.code === 0, `rodada válida devia sair com 0, saiu com ${r.code}:\n${r.tudo()}`);
  // 1.000 prova os FILTROS: sem `source: github` repassado, "alfa estrutural" voltaria cheio e o
  // negativo valeria 0 — a média cairia para 0.667.
  ok(/nDCG@5 1\.000 \(3 casos\)/.test(r.saida), `esperava nDCG@5 1.000 sobre 3 casos:\n${r.tudo()}`);
  ok(/EVAL OK \(código 0\)/.test(r.saida), `faltou o veredito legível:\n${r.tudo()}`);

  ok(r.snapshot !== null, `o eval não disse onde tirou o snapshot:\n${r.tudo()}`);
  ok(!existsSync(r.snapshot), `o snapshot ficou para trás: ${r.snapshot}`);
  ok(!existsSync(dirname(r.snapshot)), `o diretório do snapshot ficou para trás: ${dirname(r.snapshot)}`);

  // As buscas da rodada gravaram `uso` — no snapshot. No banco da fixture, nada.
  ok(
    contar(fx.db, "SELECT COUNT(*) c FROM uso") === usoAntes,
    "o eval escreveu `uso` no banco medido: a rodada não correu sobre o snapshot"
  );
  ok(contar(fx.db, "SELECT COUNT(*) c FROM docs") === docsAntes, "o eval mexeu nos documentos do banco medido");
  ok(lerLider(fx.db) === null, "o servidor do eval disputou o lease do banco medido");
});

caso("eval-semantica-caida-sai-2-nao-1", async () => {
  const fx = await montarIndiceDoEval();
  const golden = escreverGolden("golden-eval-semantica.json", golden3());

  // (a) Servidor que nunca aquece: o laço de aquecimento estoura o teto. Teto curto só para a
  //     suíte não pagar os 60 s reais — a regra testada é a mesma.
  const sem = await rodarEval(fx, golden, { BRAIN_STUB_SEM_AQUECER: "1", BRAIN_EVAL_TETO_AQUECIMENTO_MS: "1500" });
  ok(sem.code === 2, `servidor sem aquecer devia dar código 2, deu ${sem.code}:\n${sem.tudo()}`);
  ok(/NÃO CONSEGUI MEDIR/.test(sem.erro), `a mensagem tem de dizer 'não consegui medir':\n${sem.tudo()}`);
  ok(/aquecimento/.test(sem.erro), `a mensagem tem de dizer que foi o aquecimento:\n${sem.tudo()}`);
  ok(!/nDCG@5 \d/.test(sem.saida), "sem aquecimento não há medição, e mesmo assim saiu um nDCG@5");
  ok(sem.snapshot && !existsSync(dirname(sem.snapshot)), "o snapshot ficou para trás no caminho de erro");

  // (b) A semântica cai NO MEIO da rodada: aquecimento (1ª consulta) e 1º caso (2ª) respondem, o 2º
  //     caso já sai só com léxico. A rodada inteira vale nada, e o caso tem de ser nomeado.
  const meio = await rodarEval(fx, golden, { BRAIN_STUB_QUERIES_ATE_CAIR: "2" });
  ok(meio.code === 2, `semântica caída no meio devia dar código 2, deu ${meio.code}:\n${meio.tudo()}`);
  ok(/NÃO CONSEGUI MEDIR/.test(meio.erro), `a mensagem tem de dizer 'não consegui medir':\n${meio.tudo()}`);
  ok(/\[so-lexico\] "alfa estrutural"/.test(meio.erro), `o caso que invalidou a rodada não foi nomeado:\n${meio.tudo()}`);
  ok(!/nDCG@5 \d/.test(meio.saida), "rodada invalidada imprimiu nDCG@5 — seria lido como medição");
  ok(meio.snapshot && !existsSync(dirname(meio.snapshot)), "o snapshot ficou para trás na rodada invalidada");
});

caso("eval-negativo-volatil-apodrecido-sai-2", async () => {
  const fx = await montarIndiceDoEval();
  // O assunto "chegou" ao índice: o filtro do negativo volátil agora casa o root da fixture.
  const golden = escreverGolden("golden-eval-apodreceu.json", [
    casoPositivo("alfa", "docs/alfa.md"),
    casoNegativo("alfa volatil", { source: "docs" }, true),
  ]);
  const r = await rodarEval(fx, golden);
  ok(r.code === 2, `negativo volátil com resultado devia dar código 2, deu ${r.code}:\n${r.tudo()}`);
  ok(r.code !== 1, "caso apodrecido foi reportado como regressão de ranking");
  ok(/\[apodreceu\] "alfa volatil"/.test(r.erro), `o caso apodrecido não foi nomeado:\n${r.tudo()}`);
  ok(/recolha de novo/.test(r.erro), `a mensagem tem de mandar recolher:\n${r.tudo()}`);
});

// ---------------------------------------------------------------- o --base-artefato (card #104)
// O base é uma pasta pronta, não um ref. Os três casos abaixo são os que dão código 2 ANTES de qualquer
// trabalho: nenhum deles pode ter tirado snapshot.

caso("eval-base-artefato-sem-dist-sai-2", async () => {
  const fx = await montarIndiceDoEval();
  const pasta = mkdtempSync(join(fixture, "artefato-sem-dist-"));
  writeFileSync(join(pasta, "package.json"), "{}");
  const r = await rodarEval(fx, escreverGolden("golden-art-1.json", golden3()), {}, { args: ["--base-artefato", pasta] });
  ok(r.code === 2, `artefato sem dist/index.js devia dar código 2, deu ${r.code}:\n${r.tudo()}`);
  ok(/dist[\\/]index\.js não existe/.test(r.erro), `a mensagem tem de nomear o que falta:\n${r.tudo()}`);
  ok(r.snapshot === null, "o snapshot foi tirado antes da validação do artefato");
});

caso("eval-base-artefato-com-base-sai-2", async () => {
  const fx = await montarIndiceDoEval();
  const r = await rodarEval(fx, escreverGolden("golden-art-2.json", golden3()), {}, {
    args: ["--base-artefato", fixture, "--base", "HEAD"],
  });
  ok(r.code === 2, `--base-artefato junto com --base devia dar código 2, deu ${r.code}:\n${r.tudo()}`);
  ok(/--base-artefato exclui --base e --repo/.test(r.erro), `faltou a razão da exclusão:\n${r.tudo()}`);
  ok(r.snapshot === null, "o snapshot foi tirado com argumentos que se excluem");
});

caso("eval-argumento-desconhecido-sai-2", async () => {
  const fx = await montarIndiceDoEval();
  const r = await rodarEval(fx, escreverGolden("golden-art-3.json", golden3()), {}, { args: ["--base-artefacto", fixture] });
  ok(r.code === 2, `opção desconhecida devia dar código 2, deu ${r.code}:\n${r.tudo()}`);
  ok(/opção não reconhecida: --base-artefacto/.test(r.erro), `a opção ignorada não foi nomeada:\n${r.tudo()}`);
  ok(r.snapshot === null, "o snapshot foi tirado com uma opção desconhecida");
});

// ---------------------------------------------------------------- o --base: comparação e guardas
// (card #18, task 6) O portão compara dois servidores, e o que mais custa caro nele não é a conta — é
// medir a coisa errada e devolver "não caiu" com toda a confiança. Por isso as guardas têm casos
// próprios, e cada um afirma também que NADA foi feito antes delas: nem snapshot, nem compilação.

caso("eval-comparar-e-estrito", async () => {
  const { avaliar, veredito, comparar, CODIGO } = evalMod;
  const alvo = "C:\\fx\\docs\\alvo.md";
  const ruido = (n) => `C:\\fx\\docs\\ruido-${n}.md`;
  const casos = [
    casoPositivo("a", "docs/alvo.md"),
    casoPositivo("b", "docs/alvo.md"),
    casoNegativo("n", { source: "github" }, false),
  ];
  const rodadaDe = (respostas) => {
    const avaliacoes = casos.map((c, i) => avaliar(c, respostas[i]));
    return { v: veredito(avaliacoes), avaliacoes };
  };
  const base = rodadaDe([respostaForjada([alvo]), respostaForjada([ruido(1), alvo]), respostaForjada([])]);

  const igual = comparar(base, rodadaDe([respostaForjada([alvo]), respostaForjada([ruido(1), alvo]), respostaForjada([])]));
  ok(igual.codigo === CODIGO.NAO_CAIU, `rodadas idênticas deviam dar 0, deram ${igual.codigo}`);
  ok(igual.mudaram.length === 0, `rodadas idênticas não têm caso que mudou, vieram ${igual.mudaram.length}`);

  // "a" cai do 1º para o 2º, "b" sobe do 2º para o 1º, o negativo passa a ter resultado.
  const caiu = comparar(base, rodadaDe([respostaForjada([ruido(1), alvo]), respostaForjada([alvo]), respostaForjada([ruido(2)])]));
  ok(caiu.codigo === CODIGO.REGREDIU, `queda de nDCG@5 devia dar código 1, deu ${caiu.codigo}`);
  ok(Math.abs(caiu.delta - -1 / 3) < 1e-12, `delta devia ser -1/3, veio ${caiu.delta}`);
  const ordem = caiu.mudaram.map((m) => m.caso.q).join(",");
  ok(ordem === "n,a,b", `os casos que mudaram, dos que mais caíram para os que subiram, deviam ser n,a,b — vieram ${ordem}`);
  ok(caiu.mudaram[1].base.rank === 1 && caiu.mudaram[1].head.rank === 2, "o caso que mudou tem de carregar as duas posições");

  // Troca que se compensa: a média não se move, então não barra — mas a tabela mostra onde mexeu.
  const trocou = comparar(base, rodadaDe([respostaForjada([ruido(1), alvo]), respostaForjada([alvo]), respostaForjada([])]));
  ok(trocou.codigo === CODIGO.NAO_CAIU, `troca que se compensa não é queda, deu ${trocou.codigo}`);
  ok(trocou.mudaram.length === 2, `a troca tem de aparecer nos casos que mudaram, vieram ${trocou.mudaram.length}`);

  // O épsilon é contra ruído de ponto flutuante e NÃO é faixa de tolerância: uma queda de um
  // milionésimo barra; só a diferença no último bit passa.
  const so = (ndcg) => ({ v: { ndcg }, avaliacoes: [] });
  ok(comparar(so(0.8), so(0.8 - 1e-6)).codigo === CODIGO.REGREDIU, "queda de 1e-6 passou: o épsilon virou faixa de tolerância");
  ok(comparar(so(0.8), so(0.8 - 1e-12)).codigo === CODIGO.NAO_CAIU, "ruído de ponto flutuante (1e-12) barrou");
  ok(comparar(so(0.8), so(0.9)).codigo === CODIGO.NAO_CAIU, "melhora não é regressão");
});

caso("eval-argumentos-do-portao", async () => {
  const { lerArgumentos } = evalMod;
  const a = lerArgumentos(["--base", "origin/dev", "--repo=C:\\repo", "natural"]);
  ok(a.base === "origin/dev" && a.repo === "C:\\repo" && a.estilo === "natural" && !a.erros.length, `leitura errada: ${JSON.stringify(a)}`);
  ok(lerArgumentos(["--base"]).erros.length === 1, "--base sem valor foi aceito");
  ok(lerArgumentos(["--base", "--repo", "x"]).erros.length > 0, "--base engoliu a flag seguinte como ref");
  ok(/só vale com --base/.test(lerArgumentos(["--repo", "x"]).erros.join()), "--repo sem --base foi aceito em silêncio");
  ok(/não reconhecida/.test(lerArgumentos(["--bse", "origin/dev"]).erros.join()), "flag com erro de digitação foi ignorada");
});

/**
 * Instalação de mentira para as guardas: o eval.mjs COPIADO, um dist/index.js e um src/*.ts com os
 * mtimes que o caso escolhe. Copiado, e não rodado do root, porque as guardas leem a pasta onde o eval
 * roda — e mexer no mtime do src/ do próprio repo sujaria o build de quem roda a suíte.
 */
function criarInstalacao(dir, { distVelho = false } = {}) {
  for (const sub of ["scripts", "dist", "src"]) mkdirSync(join(dir, sub), { recursive: true });
  writeFileSync(join(dir, "scripts", "eval.mjs"), readFileSync(join(root, "scripts", "eval.mjs")));
  writeFileSync(join(dir, "scripts", "sem-jev.mjs"), readFileSync(join(root, "scripts", "sem-jev.mjs")));
  writeFileSync(join(dir, "scripts", "artefato.mjs"), readFileSync(join(root, "scripts", "artefato.mjs"))); // o eval.mjs importa pastaDoPacote
  writeFileSync(join(dir, "dist", "index.js"), "// nunca roda: as guardas param antes\n");
  writeFileSync(join(dir, "src", "index.ts"), "export {};\n");
  const t = Date.now() / 1000 - 3600;
  utimesSync(join(dir, "src", "index.ts"), t, t);
  utimesSync(join(dir, "dist", "index.js"), t + (distVelho ? -60 : 60), t + (distVelho ? -60 : 60));
  return dir;
}

function criarRepo(dir, branch) {
  mkdirSync(dir, { recursive: true });
  const g = (...a) => {
    const r = spawnSync("git", ["-C", dir, "-c", "user.name=teste", "-c", "user.email=teste@exemplo", "-c", "commit.gpgsign=false", ...a], { encoding: "utf8" });
    ok(r.status === 0, `git ${a.join(" ")} falhou na fixture: ${r.stderr}`);
  };
  g("init", "-q");
  g("symbolic-ref", "HEAD", `refs/heads/${branch}`);
  g("commit", "-q", "--allow-empty", "-m", "fixture");
  return dir;
}

/**
 * O que toda guarda precisa para chegar até ela: banco, config e golden que existem, e um
 * `~/.claude` próprio. `GIT_CEILING_DIRECTORIES` impede o git de achar um repositório ACIMA da
 * fixture — sem isso "a instalação não é git" dependeria de onde fica o temporário de quem roda.
 */
function montarGuardas(nome) {
  const dir = join(fixture, nome);
  const claudeHome = join(dir, "claude-home");
  mkdirSync(join(claudeHome, "hooks"), { recursive: true });
  // Layout da instalação real: a cópia do eval acha o cliente pelo CLAUDE_CONFIG_DIR (passo 2 da resolução).
  // A origem é o cliente que o `semJev` do topo achou, e não um caminho fixo: rodado na instalação,
  // não há `../hooks/jev.js` ao lado do pacote.
  writeFileSync(join(claudeHome, "hooks", "jev.js"), readFileSync(limpeza.caminho));
  const db = join(dir, "vazio.db");
  const conexao = new DatabaseSync(db);
  conexao.exec("CREATE TABLE t (x)");
  conexao.close();
  const config = join(dir, "brain.config.json");
  writeFileSync(config, "{}");
  return {
    dir,
    claudeHome,
    fx: { db, config },
    golden: escreverGolden(`golden-${nome}.json`, golden3()),
    env: () => ({ CLAUDE_CONFIG_DIR: claudeHome, BRAIN_REPO: null, GIT_CEILING_DIRECTORIES: fixture }),
    marcador: (campos) =>
      writeFileSync(
        join(claudeHome, "brain-sync-origem.txt"),
        `# fixture\n${Object.entries(campos).map(([k, v]) => `${k}=${v}`).join("\n")}\ndata=2026-09-14 00:00:00\n`
      ),
  };
}

/** Nada de trabalho antes da guarda: o snapshot é o primeiro trabalho, e a compilação vem depois dele. */
const semTrabalho = (r, inst) => {
  ok(!/^snapshot: /m.test(r.saida), `a guarda deixou o eval tirar snapshot:\n${r.tudo()}`);
  ok(!/^base: /m.test(r.saida), `a guarda deixou o eval compilar o base:\n${r.tudo()}`);
  ok(!existsSync(join(inst, ".eval-base")) && !existsSync(join(inst, "dist-base")), "sobrou .eval-base/ ou dist-base/ na instalação");
};

/** `/c/Users/x`, como o `sync.sh` grava — o `sync.ps1` grava `C:\Users\x`, e o eval lê os dois. */
const comoGitBash = (p) => p.split("\\").join("/").replace(/^([A-Za-z]):/, (_, d) => `/${d.toLowerCase()}`);

caso("eval-base-sem-checkout-nomeia-as-tres-saidas", async () => {
  const g = montarGuardas("base-sem-checkout");
  const inst = criarInstalacao(join(g.dir, "inst"));

  const r = await rodarEval(g.fx, g.golden, g.env(), { instalacao: inst, args: ["--base", "origin/dev"] });
  ok(r.code === 2, `sem checkout devia dar código 2, deu ${r.code}:\n${r.tudo()}`);
  for (const saida of ["--repo", "BRAIN_REPO", "brain-sync-origem.txt"]) {
    ok(r.erro.includes(saida), `a mensagem tem de nomear a saída "${saida}":\n${r.tudo()}`);
  }
  semTrabalho(r, inst);

  // Emenda 2026-09-14, item 2: o --repo acha o checkout, mas numa instalação fora do git e sem
  // marcador ninguém sabe de que branch veio o dist/ — e passar em silêncio é o pior veredito.
  const repo = criarRepo(join(g.dir, "repo"), "dev");
  const semMarcador = await rodarEval(g.fx, g.golden, g.env(), { instalacao: inst, args: ["--base", "HEAD", "--repo", repo] });
  ok(semMarcador.code === 2, `--repo sem marcador numa instalação fora do git devia dar 2, deu ${semMarcador.code}:\n${semMarcador.tudo()}`);
  ok(/não sei de que branch veio o dist/.test(semMarcador.erro), `a mensagem tem de dizer que a branch do dist/ é desconhecida:\n${semMarcador.tudo()}`);
  semTrabalho(semMarcador, inst);
});

caso("eval-base-guarda-de-branch-nao-compila", async () => {
  const g = montarGuardas("base-guarda-branch");
  const repo = criarRepo(join(g.dir, "repo"), "feat/y");
  const inst = criarInstalacao(join(g.dir, "inst"));
  g.marcador({ worktree: comoGitBash(repo), branch: "feat/x" });

  const r = await rodarEval(g.fx, g.golden, g.env(), { instalacao: inst, args: ["--base", "HEAD"] });
  ok(r.code === 2, `marcador em feat/x e checkout em feat/y devia dar código 2, deu ${r.code}:\n${r.tudo()}`);
  ok(r.code !== 1, "branch trocada foi reportada como regressão");
  ok(/"feat\/x"/.test(r.erro) && /"feat\/y"/.test(r.erro), `a mensagem tem de nomear as duas branches:\n${r.tudo()}`);
  semTrabalho(r, inst);

  // Controle: com a branch certa, a MESMA instalação passa das duas guardas e só para na compilação
  // (a fixture não tem brain-mcp/src para arquivar). Prova que o 2 de cima foi a branch — e que o
  // `.eval-base/` criado no caminho de erro da compilação não fica para trás.
  g.marcador({ worktree: comoGitBash(repo), branch: "feat/y" });
  const passou = await rodarEval(g.fx, g.golden, g.env(), { instalacao: inst, args: ["--base", "HEAD"] });
  ok(passou.code === 2 && /o base não compilou/.test(passou.erro), `com a branch certa devia parar só na compilação:\n${passou.tudo()}`);
  ok(/^checkout: .* \(branch feat\/y, via o worktree= de /m.test(passou.saida), `o checkout não veio do marcador:\n${passou.tudo()}`);
  ok(!existsSync(join(inst, ".eval-base")) && !existsSync(join(inst, "dist-base")), "a compilação que falhou deixou .eval-base/ ou dist-base/ para trás");
  ok(passou.snapshot && !existsSync(dirname(passou.snapshot)), "o snapshot ficou para trás quando o base não compilou");
});

caso("eval-base-guarda-de-frescor", async () => {
  const g = montarGuardas("base-guarda-frescor");
  const repo = criarRepo(join(g.dir, "repo"), "dev");
  const inst = criarInstalacao(join(g.dir, "inst"), { distVelho: true });
  g.marcador({ worktree: repo, branch: "dev" });

  const r = await rodarEval(g.fx, g.golden, g.env(), { instalacao: inst, args: ["--base", "HEAD"] });
  ok(r.code === 2, `dist/ mais velho que src/ devia dar código 2, deu ${r.code}:\n${r.tudo()}`);
  ok(/npm run build/.test(r.erro), `a mensagem tem de mandar rodar npm run build:\n${r.tudo()}`);
  ok(/src\/index\.ts/.test(r.erro), `a mensagem tem de nomear o src/*.ts mais novo:\n${r.tudo()}`);
  semTrabalho(r, inst);
});

caso("eval-base-dentro-do-git-le-a-branch-do-git", async () => {
  // Emenda 2026-09-14, item 1: instalação DENTRO de uma worktree deste repo (quem instalou do clone,
  // ou a verificação feita de uma worktree). O marcador descreve outra pasta, noutra branch, e não
  // pode ser lido: se fosse, a guarda de branch pararia antes da de frescor.
  const g = montarGuardas("base-dentro-do-git");
  const repo = criarRepo(join(g.dir, "repo"), "feat/x");
  const inst = criarInstalacao(join(repo, "brain-mcp"), { distVelho: true });
  g.marcador({ worktree: criarRepo(join(g.dir, "instalacao-viva"), "main"), branch: "main" });

  const r = await rodarEval(g.fx, g.golden, g.env(), { instalacao: inst, args: ["--base", "HEAD"] });
  ok(r.code === 2, `devia parar com código 2 na guarda de frescor, deu ${r.code}:\n${r.tudo()}`);
  ok(!/veio da branch/.test(r.erro), `o marcador foi lido para a branch de uma instalação que é git:\n${r.tudo()}`);
  ok(/npm run build/.test(r.erro), `quem parou devia ser a guarda de frescor, com a branch resolvida pelo git:\n${r.tudo()}`);
  semTrabalho(r, inst);
});

// ---------------------------------------------------------------- #46: freio de contradição (unidade)
// Importa dist/contradicao.js neste processo. Nenhum caso daqui alcança o Jev real: o cliente é
// sempre um falso escrito no próprio caso.
const contradicao = () => import(modulo("contradicao.js"));
const vizinhaFalsa = (id, fato, extra = {}) => ({ id, data: "2026-11-10", escopo: "freio", fato, semelhanca: 0.9, ...extra });

// Cabeçalho copiado caractere a caractere de tools.ts:560-561 (origin/dev), travessão incluso.
const CABECALHO_AVISO =
  "\n\nJá havia registro sobre o mesmo assunto — confira se alguma contradiz esta e, se sim, " +
  "chame lembrar de novo com supersede:<id>:\n";

caso("contradicao-sem-juiz-nao-julga", async () => {
  const { julgarContradicoes } = await contradicao();
  ok((await julgarContradicoes("nova", [vizinhaFalsa(1, "a")], null)) === null, "sem juiz devia devolver null");
  let chamadas = 0;
  const juiz = async () => {
    chamadas++;
    return 0.99;
  };
  ok((await julgarContradicoes("nova", [], juiz)) === null, "sem vizinhas devia devolver null");
  ok(chamadas === 0, `sem vizinhas o juiz não podia ser chamado, foi ${chamadas}x`);
});

caso("contradicao-marca-so-acima-do-limiar", async () => {
  const { julgarContradicoes } = await contradicao();
  const probabilidades = { fatoA: 0.91, fatoB: 0.7, fatoC: 0.69, fatoD: 0.2 };
  const pares = [];
  const juiz = async (par) => {
    pares.push(par);
    return probabilidades[par.anterior];
  };
  const vizinhas = [1, 2, 3, 4].map((id, i) => vizinhaFalsa(id, ["fatoA", "fatoB", "fatoC", "fatoD"][i]));
  const marcas = await julgarContradicoes("fatoNovo", vizinhas, juiz);
  ok(marcas instanceof Map, "devia devolver Map");
  ok(marcas.size === 2 && marcas.get(1) === 0.91 && marcas.get(2) === 0.7, `marcas erradas: ${JSON.stringify([...(marcas ?? [])])}`);
  ok(pares.length === 4, `4 vizinhas = 4 chamadas, foram ${pares.length}`);
  for (const par of pares) {
    ok(JSON.stringify(Object.keys(par).sort()) === '["anterior","nova"]', `chaves do par: ${Object.keys(par)}`);
    ok(par.nova === "fatoNovo", "par.nova devia ser o fato da nova");
  }
  ok(pares.map((p) => p.anterior).sort().join() === "fatoA,fatoB,fatoC,fatoD", "par.anterior devia ser o fato de cada vizinha");

  let chamadasTeto = 0;
  const sete = Array.from({ length: 7 }, (_, i) => vizinhaFalsa(i + 1, `f${i}`));
  await julgarContradicoes("n", sete, async () => (chamadasTeto++, 0.1));
  ok(chamadasTeto === 5, `7 vizinhas = 5 chamadas, foram ${chamadasTeto}`);
});

caso("contradicao-falha-volta-ao-aviso-de-hoje", async () => {
  const { julgarContradicoes } = await contradicao();
  const vizinhas = [vizinhaFalsa(1, "a"), vizinhaFalsa(2, "b"), vizinhaFalsa(3, "c")];
  const umRejeita = async (par) => {
    if (par.anterior === "b") throw new Error("de propósito");
    return 0.95;
  };
  ok((await julgarContradicoes("n", vizinhas, umRejeita)) === null, "um par rejeitando devia dar null");
  const throwSincrono = () => {
    throw new Error("sincrono");
  };
  ok((await julgarContradicoes("n", vizinhas, throwSincrono)) === null, "throw síncrono devia dar null");
  for (const invalido of [1.7, -0.1, NaN, "0.9"]) {
    const r = await julgarContradicoes("n", vizinhas, async () => invalido);
    ok(r === null, `valor ${String(invalido)} devia dar null`);
  }
});

caso("contradicao-prazo-estoura", async () => {
  const { julgarContradicoes } = await contradicao();
  let sinal;
  const nuncaResolve = (_par, signal) => {
    sinal = signal;
    return new Promise(() => {});
  };
  const t0 = Date.now();
  const r = await julgarContradicoes("n", [vizinhaFalsa(1, "a")], nuncaResolve, 100);
  ok(r === null, "prazo estourado devia dar null");
  ok(Date.now() - t0 < 1000, `devia voltar em < 1000 ms, levou ${Date.now() - t0}`);
  ok(sinal?.aborted === true, "o signal devia estar abortado depois do prazo");

  // Regressão: rejeição que chega depois do prazo não pode virar unhandledRejection.
  let naoTratadas = 0;
  const contar = () => naoTratadas++;
  process.on("unhandledRejection", contar);
  try {
    const rejeitaTarde = () => new Promise((_, rejeitar) => setTimeout(() => rejeitar(new Error("tarde")), 200));
    ok((await julgarContradicoes("n", [vizinhaFalsa(1, "a")], rejeitaTarde, 100)) === null, "devia dar null");
    await dormir(300);
    ok(naoTratadas === 0, `${naoTratadas} unhandledRejection(s) depois do prazo`);
  } finally {
    process.off("unhandledRejection", contar);
  }
});

caso("juiz-jev-adaptador", async () => {
  const { criarJulgarPar, montarPergunta } = await contradicao();
  const par = { nova: "fato novo", anterior: "fato anterior" };
  const sinal = new AbortController().signal;
  const clienteCom = (ligado, perguntar) => ({ ligado, perguntar });

  ok((await criarJulgarPar(clienteCom(() => false, async () => null))) === null, "ligado=false devia dar null");
  const lancando = await criarJulgarPar(
    clienteCom(() => {
      throw new Error("predicado quebrou");
    }, async () => null)
  );
  ok(lancando === null, "ligado que lança devia dar null sem rejeitar");

  let recebido;
  let resposta = { resposta: "sim", probabilidade: 0.8 };
  const julgar = await criarJulgarPar(
    clienteCom(async () => true, async (texto, signal) => {
      recebido = { texto, signal };
      return resposta;
    })
  );
  ok(typeof julgar === "function", "ligado assíncrono true devia dar função");
  ok((await julgar(par, sinal)) === 0.8, "sim 0.8 devia dar 0.8");
  ok(recebido.texto === montarPergunta(par), "o texto entregue ao cliente devia ser montarPergunta(par)");
  ok(recebido.signal === sinal, "o signal entregue devia ser o passado");

  resposta = { resposta: "não", probabilidade: 0.8 };
  ok(Math.abs((await julgar(par, sinal)) - 0.2) < 1e-9, "não 0.8 devia dar 0.2");

  for (const ruim of [null, { resposta: "Sim", probabilidade: 0.9 }, { resposta: "nao", probabilidade: 0.9 }, { resposta: "sim", probabilidade: 1.5 }]) {
    resposta = ruim;
    let rejeitou = false;
    await julgar(par, sinal).catch(() => (rejeitou = true));
    ok(rejeitou, `devia rejeitar com ${JSON.stringify(ruim)}`);
  }
});

// G4 da PR #61, achado 4: a ponte de produção (`dist/juizJev.js` REAL + `hooks/jev.js`) num filho
// SEM o hook de troca, com o cliente falso do próprio #42 (`BRAIN_JEV=lembrar` + `BRAIN_JEV_FALSO`)
// e sem `TYPESAFE_API_KEY`. O `fetch` do filho lança e é contado: nenhuma chamada toca a rede.
caso("juiz-jev-ponte-real", async () => {
  const { montarPergunta } = await contradicao();
  const par = { nova: "fato novo da ponte", anterior: "fato anterior da ponte" };
  // O roteiro só responde à pergunta `contradiz` cujo `estado` é montarPergunta(par): P(sim) 0,37
  // prova a resolução do caminho, o `createRequire`, a chave, o `estado` (R6) e a P(sim) de uma vez.
  const roteiro = join(fixture, "ponte-jev-roteiro.json");
  writeFileSync(
    roteiro,
    JSON.stringify({
      regras: [{ quando: { pergunta: montarPergunta(par), id: "contradiz" }, responde: { probabilidade: 0.37 } }],
      padrao: { indisponivel: "rede" },
    })
  );
  const filho = [
    `let chamadasFetch = 0;`,
    `globalThis.fetch = () => { chamadasFetch++; throw new Error("rede proibida no teste"); };`,
    `const { obterJulgarPar } = await import(${JSON.stringify(modulo("juizJev.js"))});`,
    `const julgar = await obterJulgarPar();`,
    `const saida = { ligado: julgar !== null };`,
    `if (julgar) {`,
    `  try { saida.p = await julgar(JSON.parse(process.env.PONTE_PAR), new AbortController().signal); }`,
    `  catch (e) { saida.erro = e.message; }`,
    `}`,
    `saida.chamadasFetch = chamadasFetch;`,
    `console.log(JSON.stringify(saida));`,
  ].join("\n");
  const rodar = (rotulo, envJev, parDoCaso = par) => {
    const env = { ...envSemJev(process.env), ...envJev, PONTE_PAR: JSON.stringify(parDoCaso) };
    delete env.NODE_OPTIONS; // nenhum --import pode trocar o juizJev.js por baixo
    ok(!("TYPESAFE_API_KEY" in env), `${rotulo}: a chave chegou ao filho`);
    const r = spawnSync(process.execPath, ["--input-type=module", "-e", filho], { cwd: root, env, encoding: "utf8" });
    ok(r.status === 0, `${rotulo}: o filho saiu ${r.status}\n${r.stderr}`);
    const saida = JSON.parse(r.stdout.trim().split("\n").pop());
    ok(saida.chamadasFetch === 0, `${rotulo}: ${saida.chamadasFetch} chamada(s) de fetch`);
    return saida;
  };

  const doRoteiro = rodar("roteiro", { BRAIN_JEV: "lembrar", BRAIN_JEV_FALSO: roteiro });
  ok(doRoteiro.ligado && doRoteiro.p === 0.37, `com o roteiro devia dar P(sim) 0.37: ${JSON.stringify(doRoteiro)}`);

  const sim = rodar("sim", { BRAIN_JEV: "lembrar", BRAIN_JEV_FALSO: "sim" });
  ok(sim.ligado && sim.p === 0.95, `com o falso "sim" devia dar 0.95: ${JSON.stringify(sim)}`);

  // Outro par cai no `padrao` indisponível: a ponte devolve null e o juiz rejeita (R3).
  const outro = rodar("indisponivel", { BRAIN_JEV: "lembrar", BRAIN_JEV_FALSO: roteiro }, { nova: "outra", anterior: "coisa" });
  ok(outro.ligado && outro.p === undefined && outro.erro === "jev sem resposta", `indisponível devia rejeitar: ${JSON.stringify(outro)}`);

  // Cliente desligado: `lembrar` fora de BRAIN_JEV (ou BRAIN_JEV ausente) -> obterJulgarPar() null.
  ok(rodar("outro-uso", { BRAIN_JEV: "contexto", BRAIN_JEV_FALSO: "sim" }).ligado === false, "lembrar fora de BRAIN_JEV devia dar null");
  ok(rodar("sem-flag", { BRAIN_JEV_FALSO: "sim" }).ligado === false, "sem BRAIN_JEV devia dar null");
});

caso("aviso-sem-marca-igual-ao-de-hoje", async () => {
  const { formatarAviso } = await contradicao();
  const vizinhas = [
    { id: 12, data: "2026-11-09", escopo: "freio", fato: "primeiro fato", semelhanca: 0.9123 },
    { id: 7, data: "2026-11-01", escopo: null, fato: "segundo fato", semelhanca: 0.85 },
  ];
  const esperado = CABECALHO_AVISO + "  #12 (2026-11-09, freio, semelhança 0.91): primeiro fato\n" + "  #7 (2026-11-01, semelhança 0.85): segundo fato";
  ok(formatarAviso(vizinhas, null) === esperado, `sem marcas (null) mudou:\n${formatarAviso(vizinhas, null)}`);
  ok(formatarAviso(vizinhas, new Map()) === esperado, "com Map vazio devia ser igual");
  ok(formatarAviso([], null) === "", "sem vizinhas devia ser vazio");
});

caso("aviso-com-marca-muda-so-a-linha-marcada", async () => {
  const { formatarAviso } = await contradicao();
  const vizinhas = [
    { id: 12, data: "2026-11-09", escopo: "freio", fato: "primeiro fato", semelhanca: 0.9123 },
    { id: 7, data: "2026-11-01", escopo: null, fato: "segundo fato", semelhanca: 0.85 },
  ];
  const esperado =
    CABECALHO_AVISO +
    "  #12 (2026-11-09, freio, semelhança 0.91) [contradição provável, Jev 0.93]: primeiro fato\n" +
    "  #7 (2026-11-01, semelhança 0.85): segundo fato";
  const obtido = formatarAviso(vizinhas, new Map([[12, 0.934]]));
  ok(obtido === esperado, `aviso marcado errado:\n${obtido}`);
});

caso("montar-pergunta-e-prazo", async () => {
  const { montarPergunta, prazoJulgamentoMs } = await contradicao();
  const esperado =
    "Duas decisões registradas no mesmo cofre de decisões de projeto.\n\n" +
    "Decisão anterior: ANT\n\n" +
    "Decisão nova: NOV\n\n" +
    "A decisão nova contradiz a decisão anterior, isto é, as duas não podem valer ao mesmo tempo?";
  ok(montarPergunta({ nova: "NOV", anterior: "ANT" }) === esperado, "texto da pergunta diverge da spec");

  const original = process.env.BRAIN_CONTRADICAO_PRAZO_MS;
  try {
    const casosPrazo = [[undefined, 4000], ["250", 250], ["0", 4000], ["-5", 4000], ["abc", 4000], ["2.5", 4000]];
    // Teto do setTimeout (G4 da PR #61, achado 3): acima de 2^31 - 1 o timer dispararia em ~1 ms.
    casosPrazo.push(["2147483647", 2147483647], ["2147483648", 4000], ["99999999999999999999", 4000]);
    for (const [env, esperadoMs] of casosPrazo) {
      if (env === undefined) delete process.env.BRAIN_CONTRADICAO_PRAZO_MS;
      else process.env.BRAIN_CONTRADICAO_PRAZO_MS = env;
      ok(prazoJulgamentoMs() === esperadoMs, `env ${JSON.stringify(env)} devia dar ${esperadoMs}, deu ${prazoJulgamentoMs()}`);
    }
  } finally {
    if (original === undefined) delete process.env.BRAIN_CONTRADICAO_PRAZO_MS;
    else process.env.BRAIN_CONTRADICAO_PRAZO_MS = original;
  }
});

// ---------------------------------------------------------------- #46: freio de contradição (servidor)
// Sobem `dist/index.js` com o hook, que troca `dist/juizJev.js` pelo Jev falso: nenhum processo
// daqui alcança o Jev real, qualquer que seja o ambiente de quem roda. `BRAIN_CONTRADICAO_FALSO` vai
// SEMPRE explícito no `envExtra` (o `subirServidor` herda o ambiente de quem roda o teste, menos a
// chave e as `BRAIN_JEV*`, que o `envSemJev` tira).
const { cosseno } = await import(pathToFileURL(join(root, "scripts", "embeddings-falso.mjs")).href);

// Cada fato é uma frase só, de 22 palavras e 101 caracteres (o título do `.md` é a frase inteira,
// até 110), e os três diferem em UMA palavra entre as cinco primeiras: o nome do `.md` sai dos 60
// primeiros caracteres do slug, e palavra diferente depois deles faria um sobrescrever o outro.
const COLA_FATO_FREIO = "da nossa regra para gravar fato no cofre e avisar quem le se algo ja dito for do mesmo tema hoje";
const fatoFreio = (palavra, marcador = "") => `${palavra} ${COLA_FATO_FREIO}${marcador}`;
const hojeUtc = () => new Date().toISOString().slice(0, 10);

async function semelhancaEntre(a, b) {
  const [va] = await embutirFalso([a]);
  const [vb] = await embutirFalso([b]);
  return cosseno(vb, va).toFixed(2);
}

/** Sobe um servidor com o Jev falso no modo pedido e uma fixture com cofre de decisões. */
async function servidorComJevFalso(nome, modo, envExtra = {}) {
  const fx = criarFixture(nome, {}, { comDecisoes: true });
  fx.registroJev = join(fx.dir, "jev-falso.log");
  const s = subirServidor(fx, nome, {
    BRAIN_CONTRADICAO_FALSO: modo,
    BRAIN_CONTRADICAO_FALSO_REGISTRO: fx.registroJev,
    ...envExtra,
  });
  await ate(() => s.bootou(), 30000, () => `o servidor bootar -> ${s.diagnostico()}`);
  await s.handshake();
  return { fx, s };
}

const gravarFreio = (s, fato) => s.chamarCru("lembrar", { fato, tipo: "decisao", escopo: "freio" });

const linhasDoRegistro = (fx) =>
  existsSync(fx.registroJev)
    ? readFileSync(fx.registroJev, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l))
    : [];

/** R4 em cada caso de servidor: nada recusado, `supersede` vazio e nenhuma vizinha supersedida. */
function afirmarR4(fx, resposta, idNova, idsVizinhas) {
  ok(!resposta.falhou, `a tool recusou ou deu erro: ${resposta.resumo()}`);
  const db = openDb(fx.db);
  try {
    const nova = db.prepare("SELECT supersede FROM decisoes WHERE id = ?").get(idNova);
    ok(nova && nova.supersede === null, `supersede da nova devia ser NULL, veio ${JSON.stringify(nova)}`);
    for (const id of idsVizinhas) {
      const v = db.prepare("SELECT supersedida_por FROM decisoes WHERE id = ?").get(id);
      ok(v && v.supersedida_por === null, `a vizinha #${id} foi supersedida sozinha: ${JSON.stringify(v)}`);
    }
  } finally {
    db.close();
  }
}

function lerDecisaoPorFato(fx, fato) {
  const db = openDb(fx.db);
  try {
    return db.prepare("SELECT id, doc_path FROM decisoes WHERE fato = ?").get(fato) ?? null;
  } finally {
    db.close();
  }
}

/** O texto que o `lembrar` devolve hoje para B com uma única vizinha (A), sem marca. */
async function textoDeHoje(idB, pathB, idA, fatoA, fatoB) {
  const s = await semelhancaEntre(fatoB, fatoA);
  return `Registrado como #${idB} em ${pathB}` + CABECALHO_AVISO + `  #${idA} (${hojeUtc()}, freio, semelhança ${s}): ${fatoA}`;
}

caso("lembrar-com-jev-desligado-fica-como-hoje", async () => {
  const { fx, s } = await servidorComJevFalso("jev-desligado", "desligado");
  const fatoA = fatoFreio("Alfa");
  const fatoB = fatoFreio("Beta");
  const a = await gravarFreio(s, fatoA);
  ok(!a.falhou, `gravar A falhou: ${a.resumo()}`);
  const b = await gravarFreio(s, fatoB);
  const dA = lerDecisaoPorFato(fx, fatoA);
  const dB = lerDecisaoPorFato(fx, fatoB);
  ok(dA && dB, "A e B deviam estar gravadas");
  ok(b.texto.includes(`#${dA.id} (`), `A devia estar na lista de vizinhas: ${b.texto}`);
  const esperado = await textoDeHoje(dB.id, dB.doc_path, dA.id, fatoA, fatoB);
  ok(b.texto === esperado, `texto diverge do de hoje:\n${b.texto}\n--- esperado:\n${esperado}`);
  afirmarR4(fx, b, dB.id, [dA.id]);
  ok(linhasDoRegistro(fx).length === 0, "com o Jev desligado o juiz nem devia existir, mas o registro tem linhas");
});

caso("lembrar-com-jev-falso-marca-a-contradicao", async () => {
  const { fx, s } = await servidorComJevFalso("jev-ligado", "ligado");
  const fatoA1 = fatoFreio("Alfa", " [p=0.93]");
  const fatoA2 = fatoFreio("Beta");
  const fatoB = fatoFreio("Gama");
  ok(!(await gravarFreio(s, fatoA1)).falhou, "gravar A1 falhou");
  ok(!(await gravarFreio(s, fatoA2)).falhou, "gravar A2 falhou");
  const b = await gravarFreio(s, fatoB);
  const dA1 = lerDecisaoPorFato(fx, fatoA1);
  const dA2 = lerDecisaoPorFato(fx, fatoA2);
  const dB = lerDecisaoPorFato(fx, fatoB);
  ok(dA1 && dA2 && dB, "A1, A2 e B deviam estar gravadas");

  // Primeiro as vizinhas esperadas na lista, só depois a marca.
  const linhas = b.texto.split("\n");
  const linhaA1 = linhas.find((l) => l.startsWith(`  #${dA1.id} (`));
  const linhaA2 = linhas.find((l) => l.startsWith(`  #${dA2.id} (`));
  ok(linhaA1 && linhaA2, `A1 e A2 deviam estar na lista:\n${b.texto}`);
  const sA1 = await semelhancaEntre(fatoB, fatoA1);
  const sA2 = await semelhancaEntre(fatoB, fatoA2);
  ok(
    linhaA1 === `  #${dA1.id} (${hojeUtc()}, freio, semelhança ${sA1}) [contradição provável, Jev 0.93]: ${fatoA1}`,
    `linha de A1 sem a marca esperada: ${linhaA1}`
  );
  ok(
    linhaA2 === `  #${dA2.id} (${hojeUtc()}, freio, semelhança ${sA2}): ${fatoA2}`,
    `linha de A2 devia ser a de hoje: ${linhaA2}`
  );
  afirmarR4(fx, b, dB.id, [dA1.id, dA2.id]);

  // R6: só `nova` e `anterior` saem, e um par por vizinha.
  const registro = linhasDoRegistro(fx);
  for (const { par } of registro) {
    ok(
      JSON.stringify(Object.keys(par).sort()) === JSON.stringify(["anterior", "nova"]),
      `o par levou chaves a mais: ${JSON.stringify(par)}`
    );
  }
  const dessaNova = registro.filter(({ par }) => par.nova === fatoB);
  ok(dessaNova.length === 2, `esperava 2 pares com a nova, vieram ${dessaNova.length}`);
  const anteriores = dessaNova.map(({ par }) => par.anterior).sort();
  ok(JSON.stringify(anteriores) === JSON.stringify([fatoA1, fatoA2].sort()), `anteriores errados: ${anteriores}`);

  // R5: o `.md` é o de hoje, sem rastro do julgamento.
  const md = readFileSync(dB.doc_path, "utf8");
  const literal = `---\ndata: ${hojeUtc()}\ntipo: decisao\nescopo: freio\n---\n\n# ${fatoB}\n\n${fatoB}\n`;
  ok(md === literal, `o .md de B diverge do formato de hoje:\n${md}`);
});

// G4 da PR #61, achado 1: a vizinha que a própria chamada substitui não vai ao Jev. A1 e A2 trazem
// marcador, então o falso marcaria as duas; com `supersede: A1`, só A2 pode sair marcada, e A1
// continua na lista do aviso, sem marca.
caso("lembrar-com-supersede-nao-julga-a-substituida", async () => {
  const { fx, s } = await servidorComJevFalso("jev-supersede", "ligado");
  const fatoA1 = fatoFreio("Alfa", " [p=0.93]");
  const fatoA2 = fatoFreio("Beta", " [p=0.95]");
  const fatoB = fatoFreio("Gama");
  ok(!(await gravarFreio(s, fatoA1)).falhou, "gravar A1 falhou");
  ok(!(await gravarFreio(s, fatoA2)).falhou, "gravar A2 falhou");
  const dA1 = lerDecisaoPorFato(fx, fatoA1);
  ok(dA1, "A1 devia estar gravada");
  const b = await s.chamarCru("lembrar", { fato: fatoB, tipo: "decisao", escopo: "freio", supersede: dA1.id });
  ok(!b.falhou, `a tool recusou ou deu erro: ${b.resumo()}`);
  const dA2 = lerDecisaoPorFato(fx, fatoA2);
  const dB = lerDecisaoPorFato(fx, fatoB);
  ok(dA2 && dB, "A2 e B deviam estar gravadas");
  ok(b.texto.startsWith(`Registrado como #${dB.id} em ${dB.doc_path} (substitui #${dA1.id})${CABECALHO_AVISO}`), `cabeçalho inesperado:\n${b.texto}`);

  // Primeiro as duas vizinhas na lista, só depois as marcas.
  const linhas = b.texto.split("\n");
  const linhaA1 = linhas.find((l) => l.startsWith(`  #${dA1.id} (`));
  const linhaA2 = linhas.find((l) => l.startsWith(`  #${dA2.id} (`));
  ok(linhaA1 && linhaA2, `A1 e A2 deviam estar na lista:\n${b.texto}`);
  const sA1 = await semelhancaEntre(fatoB, fatoA1);
  const sA2 = await semelhancaEntre(fatoB, fatoA2);
  ok(linhaA1 === `  #${dA1.id} (${hojeUtc()}, freio, semelhança ${sA1}): ${fatoA1}`, `a substituída não podia sair marcada: ${linhaA1}`);
  ok(
    linhaA2 === `  #${dA2.id} (${hojeUtc()}, freio, semelhança ${sA2}) [contradição provável, Jev 0.95]: ${fatoA2}`,
    `A2 devia sair marcada (prova que o Jev rodou): ${linhaA2}`
  );

  // O `fato` da substituída não sai: o registro do falso só tem o par com A2.
  const dessaNova = linhasDoRegistro(fx).filter(({ par }) => par.nova === fatoB);
  ok(dessaNova.length === 1 && dessaNova[0].par.anterior === fatoA2, `pares da nova errados: ${JSON.stringify(dessaNova)}`);

  // O `supersede` é o que quem chamou passou, e só ele.
  const db = openDb(fx.db);
  try {
    ok(db.prepare("SELECT supersede FROM decisoes WHERE id = ?").get(dB.id).supersede === dA1.id, "supersede de B devia ser A1");
    ok(db.prepare("SELECT supersedida_por FROM decisoes WHERE id = ?").get(dA2.id).supersedida_por === null, "A2 foi supersedida sozinha");
  } finally {
    db.close();
  }
});

caso("lembrar-com-jev-em-erro-grava-e-avisa-como-hoje", async () => {
  const { fx, s } = await servidorComJevFalso("jev-erro", "erro");
  const fatoA = fatoFreio("Alfa");
  const fatoB = fatoFreio("Beta");
  ok(!(await gravarFreio(s, fatoA)).falhou, "gravar A falhou");
  const b = await gravarFreio(s, fatoB);
  const dA = lerDecisaoPorFato(fx, fatoA);
  const dB = lerDecisaoPorFato(fx, fatoB);
  ok(dA && dB, "A e B deviam estar gravadas apesar do erro do Jev");
  ok(existsSync(dB.doc_path), "o .md de B devia existir");
  const esperado = await textoDeHoje(dB.id, dB.doc_path, dA.id, fatoA, fatoB);
  ok(b.texto === esperado, `com o Jev em erro o texto devia ser o de hoje:\n${b.texto}`);
  afirmarR4(fx, b, dB.id, [dA.id]);
  const dessaNova = linhasDoRegistro(fx).filter(({ par }) => par.nova === fatoB);
  ok(dessaNova.length === 1, `esperava 1 chamada do juiz para B, vieram ${dessaNova.length}`);
});

caso("lembrar-com-jev-lento-respeita-o-prazo", async () => {
  const { fx, s } = await servidorComJevFalso("jev-lento", "lento", { BRAIN_CONTRADICAO_PRAZO_MS: "300" });
  const fatoA = fatoFreio("Alfa");
  const fatoB = fatoFreio("Beta");
  ok(!(await gravarFreio(s, fatoA)).falhou, "gravar A falhou");
  const inicio = Date.now();
  const b = await gravarFreio(s, fatoB);
  const levou = Date.now() - inicio;
  ok(levou < 5000, `o lembrar devia respeitar o prazo de 300 ms, levou ${levou} ms`);
  const dA = lerDecisaoPorFato(fx, fatoA);
  const dB = lerDecisaoPorFato(fx, fatoB);
  ok(dA && dB, "B devia estar gravada");
  ok(!b.texto.includes("contradição provável"), `não devia haver marca:\n${b.texto}`);
  const esperado = await textoDeHoje(dB.id, dB.doc_path, dA.id, fatoA, fatoB);
  ok(b.texto === esperado, `sem marca o texto devia ser o de hoje:\n${b.texto}`);
  afirmarR4(fx, b, dB.id, [dA.id]);
  await dormir(1000);
  ok(s.vivo, `o servidor morreu depois do prazo: ${s.diagnostico()}`);
  const busca = await s.chamarCru("search_context", { query: "regra para gravar fato", limit: 3 });
  ok(!busca.falhou, `search_context depois do prazo falhou: ${busca.resumo()}`);
});

caso("contradicao-mede-com-jev-falso", async () => {
  // Dois temas sem palavra em comum, para que só os do mesmo tema fiquem acima de 0,82. Os
  // marcadores `[p=...]` só entram em A e D (os "antigos"): N1 e N2 não têm, e é por isso que os
  // temas continuam sem palavra comum entre si.
  const COLA_Y = "o relogio do servidor precisa marcar horario de verao sem pular nenhuma execucao agendada durante a madrugada de domingo nesta regiao";
  const fatos = {
    A: `Alfa ${COLA_FATO_FREIO} [p=0.9]`,
    C: `Beta ${COLA_FATO_FREIO}`,
    D: `Delta ${COLA_Y} [p=0.8]`,
    N1: `Gama ${COLA_FATO_FREIO}`,
    N2: `Sigma ${COLA_Y}`,
  };
  const vetores = {};
  for (const [nome, fato] of Object.entries(fatos)) vetores[nome] = (await embutirFalso([fato]))[0];
  // Confere pelo próprio stub, antes de rodar o script, quem é vizinho de quem.
  for (const [a, b] of [["N1", "A"], ["N1", "C"], ["N2", "D"]]) {
    ok(cosseno(vetores[a], vetores[b]) >= 0.82, `${a}×${b} devia ficar >= 0,82: ${cosseno(vetores[a], vetores[b])}`);
  }
  for (const [a, b] of [["N1", "D"], ["N2", "A"], ["N2", "C"], ["N2", "N1"]]) {
    ok(cosseno(vetores[a], vetores[b]) < 0.82, `${a}×${b} devia ficar < 0,82: ${cosseno(vetores[a], vetores[b])}`);
  }

  const fx = criarFixture("contradicao-mede", {}, { comDecisoes: true });
  const db = openDb(fx.db);
  const ids = {};
  try {
    const inserir = db.prepare(
      "INSERT INTO decisoes (ts, data, tipo, escopo, fato, supersede, embedding) VALUES (?, ?, 'decisao', 'freio', ?, ?, ?)"
    );
    let ts = 1000;
    for (const nome of ["A", "C", "D", "N1", "N2"]) {
      const supersede = nome === "N1" ? ids.A : null;
      const r = inserir.run(ts++, hojeUtc(), fatos[nome], supersede, paraBlob(vetores[nome]));
      ids[nome] = Number(r.lastInsertRowid);
    }
  } finally {
    db.close();
  }
  const contar = () => {
    const d = openDb(fx.db);
    try {
      return d.prepare("SELECT COUNT(*) AS n FROM decisoes").get().n;
    } finally {
      d.close();
    }
  };
  const snapshots = () => readdirSync(tmpdir()).filter((n) => n.startsWith("brain-eval-")).sort();

  const rodar = (rotulo, jev, args) => {
    const registro = join(fx.dir, `jev-contradicao-${rotulo}.log`);
    const antes = { linhas: contar(), snapshots: snapshots() };
    const r = spawnSync(process.execPath, ["--import", hookStub, join(root, "scripts", "contradicao.mjs"), ...args], {
      cwd: root,
      env: {
        ...envSemJev(process.env),
        BRAIN_DB: fx.db,
        BRAIN_CONFIG: fx.config,
        BRAIN_CONTRADICAO_FALSO: jev,
        BRAIN_CONTRADICAO_FALSO_REGISTRO: registro,
      },
      encoding: "utf8",
    });
    ok(contar() === antes.linhas, `rodada ${rotulo}: a contagem de decisoes mudou`);
    ok(JSON.stringify(snapshots()) === JSON.stringify(antes.snapshots), `rodada ${rotulo}: sobrou diretório brain-eval-*`);
    const chamadas = existsSync(registro) ? readFileSync(registro, "utf8").split("\n").filter(Boolean).length : 0;
    return { ...r, chamadas };
  };

  // (1) Jev ligado, sem --enviar: o primeiro portão fechado.
  const semEnviar = rodar("sem-enviar", "ligado", []);
  ok(semEnviar.status === 2, `sem --enviar devia sair 2, saiu ${semEnviar.status}\n${semEnviar.stderr}`);
  ok(semEnviar.stdout.includes("não enviei nada"), `faltou "não enviei nada":\n${semEnviar.stdout}`);
  ok(semEnviar.chamadas === 0, "sem --enviar o juiz não podia ser chamado");

  // (2) --enviar com o Jev desligado: o segundo portão fechado.
  const desligado = rodar("desligado", "desligado", ["--enviar"]);
  ok(desligado.status === 2, `com o Jev desligado devia sair 2, saiu ${desligado.status}\n${desligado.stderr}`);
  ok(desligado.stdout.includes("não enviei nada"), `faltou "não enviei nada":\n${desligado.stdout}`);
  ok(desligado.chamadas === 0, "com o Jev desligado o juiz não podia ser chamado");

  // (3) Os dois portões abertos: mede.
  const medido = rodar("medido", "ligado", ["--enviar", "--max-novas", "1"]);
  ok(medido.status === 0, `a medição devia sair 0, saiu ${medido.status}\n${medido.stderr}`);
  const linhas = [
    "decisões novas: 2 (1 com substituição, 1 sem) · pares julgados: 3 · sem julgamento (erro ou prazo): 0",
    "substituições na lista: 1 · marcadas (acertos): 1 · não marcadas (perdidas): 0 · fora da lista: 0",
    "marcas sem substituição (teto das inventadas): 1 de 2 pares",
  ];
  for (const linha of linhas) ok(medido.stdout.includes(linha), `faltou a linha "${linha}":\n${medido.stdout}`);
  ok(medido.chamadas === 3, `esperava 3 pares no registro do juiz, vieram ${medido.chamadas}`);
});

// ---------------------------------------------------------------- execução
console.log(`fixture: ${fixture}`);
console.log(`TTL_MS=${TTL_MS} TIQUE_MS=${TIQUE_MS} | servidores: TTL=${TTL_SERVIDOR_MS} ms\n`);

let falhas = 0;
for (const c of casos) {
  try {
    await c.fn();
    console.log(`  ok      ${c.nome}`);
  } catch (err) {
    falhas++;
    console.error(`  FALHOU  ${c.nome}: ${err.message}`);
  } finally {
    // Derruba os servidores DESTE caso antes do próximo. Sem isto eles se acumulam — cada um com
    // seu vigia, seu tique de lease e sua conexão — e os casos passam a disputar CPU e disco
    // entre si, que é exatamente como um teste de concorrência vira intermitente.
    for (const s of servidores.splice(0)) s.matar();
    await dormir(200);
  }
}

try {
  rmSync(fixture, { recursive: true, force: true });
} catch {
  // Windows às vezes ainda segura o arquivo do WAL; é um diretório temporário, o SO limpa.
}

console.log(
  falhas === 0
    ? `\nCONCORRENCIA OK (${casos.length} casos)`
    : `\nCONCORRENCIA FALHOU: ${falhas}/${casos.length}`
);
process.exit(falhas === 0 ? 0 : 1);
