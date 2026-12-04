#!/usr/bin/env node
// Testa plugins/gm/skills/_esteira/relator.mjs (o Relator do #174) sem rede, sem `claude` e sem `gh` de
// verdade: o executor é o falso `BRAIN_PAINEL_FALSO` (um script escrito aqui, que responde pela passada) e o
// `gh` é o scripts/gh-falso.mjs atrás de um shim à frente do PATH. As rodadas são gravadas direto em
// `<git-common-dir>/esteira/pareceres/`, no formato do parecer v1.
// Uso: node scripts/relator-teste.mjs
// Sai 0 se tudo passa, 1 se algum caso falha (vermelho: a PR não abre), 2 se o ambiente não deixa medir.
import { spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const aqui = dirname(fileURLToPath(import.meta.url));
const raizRepo = join(aqui, "..");
const ESTEIRA = join(raizRepo, "plugins", "gm", "skills", "_esteira");
const RELATOR = join(ESTEIRA, "relator.mjs");
const GH_FALSO = join(aqui, "gh-falso.mjs");
let R;
let ATA;
try {
  R = await import(RELATOR);
  ATA = await import(join(ESTEIRA, "lib", "ata.mjs"));
} catch (e) {
  console.error(`não consegui carregar ${RELATOR}: ${e.message}`);
  process.exit(2);
}

let falhas = 0;
function afirmar(ok, msg) {
  console.log(`  ${ok ? "ok  " : "FALHA"} ${msg}`);
  if (!ok) falhas++;
}

const tmp = mkdtempSync(join(tmpdir(), "relator-teste-"));
process.on("exit", () => rmSync(tmp, { recursive: true, force: true }));
const gravar = (caminho, conteudo, modo) => {
  mkdirSync(dirname(caminho), { recursive: true });
  writeFileSync(caminho, typeof conteudo === "string" ? conteudo : JSON.stringify(conteudo, null, 2), modo ? { mode: modo } : undefined);
  if (modo) chmodSync(caminho, modo);
  return caminho;
};

// O executor falso: responde pela chave `<papel>:<passada>` do cabeçalho do prompt. Um caso que é lista
// responde o item da vez (a nova tentativa pega o seguinte). Cada chamada vai para o log, com o mcp gravado.
const FALSO = `
import { appendFileSync, readFileSync, existsSync, writeFileSync } from "node:fs";
const [binario, ...args] = process.argv.slice(2);
let stdin = "";
for await (const c of process.stdin) stdin += c;
const cab = stdin.split("\\n")[0];
const papel = (/papel=([a-z0-9-]+)/.exec(cab) || [])[1] || "?";
const passada = (/passada=([a-z0-9]+)/.exec(cab) || [])[1] || "?";
const chave = papel + ":" + passada;
const casos = JSON.parse(readFileSync(process.env.FALSO_CASOS, "utf8"));
// Um contador por chave: os votos rodam em paralelo e não podem disputar o mesmo arquivo.
const arqCont = process.env.FALSO_CASOS + ".cont-" + chave.replace(":", "-");
const n = existsSync(arqCont) ? Number(readFileSync(arqCont, "utf8")) : 0;
writeFileSync(arqCont, String(n + 1));
let caso = casos[chave];
if (Array.isArray(caso)) caso = caso[Math.min(n, caso.length - 1)];
const i = args.indexOf("--mcp-config");
const mcp = i >= 0 && existsSync(args[i + 1]) ? readFileSync(args[i + 1], "utf8") : null;
appendFileSync(process.env.FALSO_LOG, JSON.stringify({ binario, chave, args, mcp, stdin }) + "\\n");
if (caso === undefined) { process.stderr.write("sem caso para " + chave); process.exit(9); }
process.stdout.write(JSON.stringify({ type: "result", is_error: false, result: typeof caso === "string" ? caso : JSON.stringify(caso), modelUsage: { "modelo-falso": { inputTokens: 1 } } }));
`;
const falso = gravar(join(tmp, "falso.mjs"), FALSO);

const SPEC = (crit) =>
  `# Spec\n\n## Requisitos & critérios de aceite\n\n### Requisitos\n\n- R1 — algo.\n\n### Critérios de aceite\n\n${crit}\n\n## Technical Overview\n\nTexto.\n`;
const CRIT_A = "1. **Um** critério com `codigo` e  dois espaços.\n2. Outro.";
const CRIT_A_ESPACO = "1. **Um**   critério com codigo e dois espaços.\n\n2.  Outro.";
const CRIT_B = "1. Um critério diferente.\n2. Outro.";
const CORPO_CARD = "Direção: quero a ata fixada no topo do card e nenhuma parada por emenda que a equipe resolve.";
const TRECHO_CARD = "quero a ata fixada no topo do card";
const ARGUMENTO = "O humano disse no despacho que a revisão precisa enxergar quem votou contra e o motivo de cada escolha da equipe.";
const OWNER = "dono";
const REPO = "repo";
const CARD = `${OWNER}/${REPO}#7`;

let contador = 0;
function mundo({ issues = null, comentarios = {}, spec = SPEC(CRIT_A) } = {}) {
  const dir = join(tmp, `m-${++contador}`);
  const repo = join(dir, "repo");
  mkdirSync(repo, { recursive: true });
  const g = (...a) => spawnSync("git", ["-C", repo, "-c", "user.name=t", "-c", "user.email=t@t", ...a], { encoding: "utf8" });
  g("init", "-q", "-b", "dev");
  g("remote", "add", "origin", `https://github.com/${OWNER}/${REPO}.git`);
  gravar(join(repo, "a.txt"), "um\ndois\ntres\n");
  const arqSpec = gravar(join(repo, "planning", "1-x", "spec.md"), spec);
  g("add", ".");
  g("commit", "-q", "-m", "um");
  const gh = join(dir, "gh");
  gravar(join(gh, "config.json"), { owner: OWNER, repo: REPO });
  gravar(join(gh, "issues.json"), issues || { 7: { number: 7, title: "card", state: "OPEN", body: CORPO_CARD, author: OWNER } });
  for (const [n, lista] of Object.entries(comentarios)) gravar(join(gh, "comentarios", `${n}.json`), lista);
  const bin = join(dir, "bin");
  gravar(join(bin, "gh"), `#!/bin/sh\nexec "${process.execPath}" "${GH_FALSO}" "$@"\n`, 0o755);
  const ws = gravar(join(dir, "ws.json"), { workspaces: [{ nome: "t", prefixo: dir }] });
  const claudeHome = join(dir, "claude-home");
  gravar(join(claudeHome, ".claude.json"), { mcpServers: { brain: { command: "node", args: ["/brain/dist/index.js"] } } });
  const log = join(dir, "falso.log");
  const env = {
    ...process.env,
    PATH: `${bin}:${process.env.PATH}`,
    FALSO_DIR: gh,
    BRAIN_PAINEL_FALSO: falso,
    FALSO_LOG: log,
    BRAIN_WORKSPACES: ws,
    CLAUDE_CONFIG_DIR: claudeHome,
    BRAIN_PAINEL_AGORA: "2026-12-03T10:00:00Z",
    BRAIN_ATA_ESPERA_MS: "1500",
  };
  for (const k of ["BRAIN_PAINEL_RESOLVEDOR", "BRAIN_PAINEL_TIMEOUT_MS", "FALSO_CASOS"]) delete env[k];
  const comum = join(repo, ".git");
  let nRodada = 0;
  let nCasos = 0;
  const m = {
    dir, repo, gh, env, comum, arqSpec, log,
    relatos: join(comum, "esteira", "relatos"),
    /** Grava uma rodada: `porPapel` = {papel: [[severidade, titulo, arquivo?, linha?], …]}. */
    rodada(etapa, porPapel, { divergencias = [], artefato = "planning/1-x/spec.md" } = {}) {
      const id = `${etapa}-0123456789ab-20261203T1000${String(++nRodada).padStart(2, "0")}`;
      const pasta = join(comum, "esteira", "pareceres", id);
      mkdirSync(pasta, { recursive: true });
      for (const [papel, lista] of Object.entries(porPapel)) {
        const achados = lista.map(([severidade, titulo, arquivo = "a.txt", linha = 1], i) => ({
          id: `${id}/${papel}-${i + 1}`, severidade, arquivo, linha, titulo, evidencia: `vi em ${arquivo}:${linha}`, sugestao: `mudar ${titulo}`,
        }));
        gravar(join(pasta, `${papel}.json`), {
          versao: 1, rodada: id, id_parecer: `${id}/${papel}`, papel, etapa, card: CARD, repo: `${OWNER}/${REPO}`, range: null,
          artefato: { caminho: artefato, sha256: "0".repeat(64) }, executor: "claude", executor_pedido: "claude", modelo: "m",
          head_revisado: null, estado: "ok", motivo: null, detalhe: null, envio_sha256: null, achados,
          divergencias: divergencias.filter((d) => [...d.papeis_a_favor, ...d.papeis_contra].includes(papel)).map((d) => ({ ...d, achado_id: `${id}/${d.achado}` })),
          resumo: "r",
        });
      }
      return id;
    },
    pedido(texto, nome = "7-20261203T100000.txt", modo = 0o600) {
      return gravar(join(comum, "esteira", "pedidos", nome), texto, modo);
    },
    casos(obj) {
      const arq = gravar(join(dir, `casos-${++nCasos}.json`), obj);
      env.FALSO_CASOS = arq;
    },
    rodar(args, { cwd = repo, script = RELATOR, extraEnv = {} } = {}) {
      const r = spawnSync(process.execPath, [script, ...args], { cwd, encoding: "utf8", env: { ...env, ...extraEnv } });
      let saida = null;
      try {
        saida = JSON.parse(r.stdout);
      } catch {
        /* sem JSON */
      }
      return { ...r, saida };
    },
    relatar(rodada, { tema = "Plano", argumento = null, extra = [], ...op } = {}) {
      return m.rodar(["--rodada", rodada, "--card", CARD, "--tema", tema, ...(argumento ? ["--argumento", argumento] : ["--sem-argumento"]), ...extra], op);
    },
    chamadas: () => (existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []),
    comentarios: (n = 7) => (existsSync(join(gh, "comentarios", `${n}.json`)) ? JSON.parse(readFileSync(join(gh, "comentarios", `${n}.json`), "utf8")) : []),
    ancora: () => join(m.relatos, `${OWNER}__${REPO}__7.ancora.json`),
  };
  return m;
}

const P1_DIVIDIDO = (r, extra = {}) => ({
  decisoes: [{ achados: [`${r}/dev-dominio-1`], tema: "Nome do campo", decisao: "aplicar", porque: "a.txt:2 confirma", descartado: "—", contradiz_pedido: false, trecho_pedido: null }],
  pontos: [{ id: "P1", achados: [`${r}/arquiteto-1`], papeis: ["arquiteto", "dev-dominio"], questao: "Aplicar a troca do módulo?", posicoes: "arquiteto quer trocar; dev-dominio não" }],
  artefato: { porque: "o plano cobre o pedido", descartado: "—" },
  ...extra,
});
const voto = (ponto, v, argumento = `porque a.txt:1 mostra ${v}`) => ({ votos: [{ ponto, voto: v, argumento }] });
const P2 = (ponto, decisao, extra = {}) => ({ decisoes: [{ ponto, decisao, porque: `decidido: a.txt:3 mostra o caso (${decisao})`, descartado: "o outro lado", contradiz_pedido: false, trecho_pedido: null, ...extra }] });
const lerRelato = (m, rodada) => JSON.parse(readFileSync(join(m.relatos, `${rodada}.json`), "utf8"));

// ---------------------------------------------------------------------------------------------
console.log("CA2: ponto dividido na 2ª rodada → o Relator decide, voto vencido registrado, saída 0");
{
  const m = mundo();
  const r = m.rodada("plano", { arquiteto: [["alta", "trocar módulo"]], "dev-dominio": [["media", "nome do campo", "a.txt", 2]], seguranca: [] });
  m.casos({ "relator:1": P1_DIVIDIDO(r), "arquiteto:votos": voto("P1", "aplicar"), "dev-dominio:votos": voto("P1", "nao-aplicar", "a.txt:2 já resolve"), "relator:2": P2("P1", "aplicar") });
  const s = m.relatar(r);
  afirmar(s.status === 0, `saída 0 (veio ${s.status}: ${s.stderr.trim().slice(0, 200)})`);
  const rel = lerRelato(m, r);
  const d = rel.decisoes.find((x) => x.ponto === "P1");
  afirmar(d?.fechamento === "relator" && d.decisao === "aplicar", "a decisão do ponto fecha com fechamento: relator");
  afirmar(d?.voto_vencido.length === 1 && d.voto_vencido[0].papel === "dev-dominio" && d.voto_vencido[0].argumento === "a.txt:2 já resolve", "voto_vencido traz o papel contrário com o argumento dele");
  const v = Object.fromEntries(d.votos.map((x) => [x.papel, x.voto]));
  afirmar(v.arquiteto === "levantou (alta) · a-favor" && v["dev-dominio"] === "contra" && v.seguranca === "sem-objecao", `votos calculados pelo script (${JSON.stringify(v)})`);
  const d1 = rel.decisoes.find((x) => !x.ponto);
  afirmar(d1.fechamento === "consenso" && d1.votos.find((x) => x.papel === "dev-dominio").voto === "levantou (media)", "a decisão da passada 1 fecha por consenso, com levantou (media)");
  afirmar(rel.artefato.aprovado === true && rel.artefato.votos.every((x) => x.voto === "aprova"), "o artefato é aprovado por todos (nenhum achado ficou nao-aplicar)");
  const ch = m.chamadas();
  // R2: só quem diverge vota.
  const votantes = ch.filter((c) => c.chave.endsWith(":votos")).map((c) => c.chave.split(":")[0]).sort();
  afirmar(JSON.stringify(votantes) === JSON.stringify(["arquiteto", "dev-dominio"]), `R2: a 2ª rodada chama só os papéis do ponto (${votantes.join(", ")})`);
  afirmar(ch.length === 4, `passada 1, dois votos e passada 2: 4 chamadas (veio ${ch.length})`);
  afirmar(ch.every((c) => c.mcp === '{"mcpServers":{}}'), "Relator e votos com mcpServers vazio");
  afirmar(ch.every((c) => !c.args.slice(0, c.args.indexOf("--disallowedTools")).some((a) => a.startsWith("mcp__brain__"))), "Relator e votos sem tool do brain permitida");
  const p1 = ch.find((c) => c.chave === "relator:1").stdin;
  afirmar(p1.includes("# Relator") && p1.includes("<pedido>") && p1.includes(CORPO_CARD), "a passada 1 leva o mandato e o pedido montado do card");
  const pv = ch.find((c) => c.chave === "arquiteto:votos").stdin;
  afirmar(pv.includes("<pontos>") && pv.includes("Aplicar a troca do módulo?") && !pv.includes(CORPO_CARD), "o voto leva os pontos do papel (e não o pedido)");
  const st = statSync(join(m.relatos, `${r}.json`));
  afirmar((st.mode & 0o777) === 0o600, "relato gravado com modo 0600");

  // Idempotência: mesma rodada, mesmo pedido e tema → mesmo relato, sem executor.
  const s2 = m.relatar(r);
  afirmar(s2.status === 0 && m.chamadas().length === 4 && s2.saida?.gravado_em === rel.gravado_em, "rodar de novo devolve o relato gravado, sem executor");
  const s3 = m.relatar(r, { tema: "Outro tema" });
  afirmar(s3.status === 2 && /outro pedido ou tema/.test(s3.stderr), "mesma rodada com outro tema → 2");
  const s4 = m.relatar(r, { argumento: m.pedido(ARGUMENTO) });
  afirmar(s4.status === 2 && /outro pedido ou tema/.test(s4.stderr), "mesma rodada com outro pedido → 2");
}

console.log("R2: voto unânime na 2ª rodada → segunda-rodada");
{
  const m = mundo();
  const r = m.rodada("plano", { arquiteto: [["alta", "trocar módulo"]], "dev-dominio": [["media", "nome"]] });
  m.casos({ "relator:1": P1_DIVIDIDO(r), "arquiteto:votos": voto("P1", "nao-aplicar"), "dev-dominio:votos": voto("P1", "nao-aplicar"), "relator:2": P2("P1", "nao-aplicar") });
  const s = m.relatar(r);
  const d = s.saida?.decisoes?.find((x) => x.ponto === "P1");
  afirmar(s.status === 0 && d?.fechamento === "segunda-rodada" && d.voto_vencido.length === 0, `unânime → segunda-rodada sem voto vencido (${s.status})`);
  const art = Object.fromEntries(s.saida.artefato.votos.map((x) => [x.papel, x.voto]));
  afirmar(/^aprova, vencido em arquiteto-1$/.test(art.arquiteto) && art["dev-dominio"] === "aprova", `artefato: quem teve achado nao-aplicar aprova vencido (${JSON.stringify(art)})`);
}

console.log("CA2: decisão que contradiz o pedido, com trecho literal do card → 3; trecho inventado → 1");
{
  const m = mundo();
  const r = m.rodada("plano", { arquiteto: [["alta", "x"]], "dev-dominio": [["media", "y"]] });
  m.casos({ "relator:1": P1_DIVIDIDO(r), "arquiteto:votos": voto("P1", "aplicar"), "dev-dominio:votos": voto("P1", "aplicar"), "relator:2": P2("P1", "aplicar", { contradiz_pedido: true, trecho_pedido: TRECHO_CARD }) });
  const s = m.relatar(r);
  const d = s.saida?.decisoes?.find((x) => x.ponto === "P1");
  afirmar(s.status === 3 && d?.contradiz_pedido === true && d.origem_trecho === "card" && d.trecho_pedido === TRECHO_CARD, `contradiz com trecho do card → 3, trecho literal (${s.status})`);
  const itens = ATA.itensDoRelato(s.saida);
  const it = itens.find((x) => x.id === d.id);
  afirmar(it?.fechamento === "aguarda-humano" && it.porque.includes(`"${TRECHO_CARD}"`), "na ata, o trecho de origem card sai literal e o item aguarda o humano");

  const m2 = mundo();
  const r2 = m2.rodada("plano", { arquiteto: [["alta", "x"]], "dev-dominio": [["media", "y"]] });
  m2.casos({ "relator:1": P1_DIVIDIDO(r2), "arquiteto:votos": voto("P1", "aplicar"), "dev-dominio:votos": voto("P1", "aplicar"), "relator:2": P2("P1", "aplicar", { contradiz_pedido: true, trecho_pedido: "um trecho que ninguém escreveu" }) });
  const s2 = m2.relatar(r2);
  afirmar(s2.status === 1 && !existsSync(join(m2.relatos, `${r2}.json`)), `trecho inventado → 1, nada gravado (${s2.status})`);
  afirmar(m2.chamadas().filter((c) => c.chave === "relator:2").length === 2, "a passada inválida tem uma nova tentativa, e só uma");
}

console.log("R1/R4: atalho, validações da passada 1 e parecer falhou");
{
  const m = mundo();
  const r = m.rodada("plano", { arquiteto: [["media", "a"]], "dev-dominio": [["baixa", "b"]] });
  m.casos({});
  const s = m.relatar(r);
  afirmar(s.status === 0 && s.saida?.atalho === true && m.chamadas().length === 0, `sem divergência nem alta → nenhum executor, atalho: true (${s.status} ${s.stderr.trim().slice(0, 200)})`);
  afirmar(s.saida.decisoes.length === 2 && s.saida.decisoes.every((d) => d.fechamento === "consenso" && d.decisao === "aplicar") && s.saida.modelo === null, "uma decisão aplicar por achado, por consenso");

  const m2 = mundo();
  const r2 = m2.rodada("plano", { arquiteto: [["alta", "a"]], "dev-dominio": [] });
  const nao = { decisoes: [{ achados: [`${r2}/arquiteto-1`], tema: "t", decisao: "nao-aplicar", porque: "p", descartado: "d" }], pontos: [], artefato: { porque: "p", descartado: "d" } };
  m2.casos({ "relator:1": nao });
  afirmar(m2.relatar(r2).status === 1, "passada 1 com nao-aplicar → inválida → 1");
  const m3 = mundo();
  const r3 = m3.rodada("plano", { arquiteto: [["alta", "a"], ["baixa", "b"]], "dev-dominio": [] });
  m3.casos({ "relator:1": { decisoes: [{ achados: [`${r3}/arquiteto-1`], tema: "t", decisao: "aplicar", porque: "p", descartado: "d" }], pontos: [], artefato: { porque: "p", descartado: "d" } } });
  const s3 = m3.relatar(r3);
  afirmar(s3.status === 1 && /esquecido/.test(s3.stderr), "achado esquecido → inválida → 1");
  // Divergência do painel tem de ir para um ponto ou para divergencias_falsas.
  const m4 = mundo();
  const r4 = m4.rodada("plano", { arquiteto: [["media", "a"]], "dev-dominio": [["baixa", "b"]] }, { divergencias: [{ achado: "arquiteto-1", papeis_a_favor: ["arquiteto"], papeis_contra: ["dev-dominio"] }] });
  m4.casos({
    "relator:1": {
      decisoes: [{ achados: [`${r4}/arquiteto-1`], tema: "t", decisao: "aplicar", porque: "p", descartado: "d" }, { achados: [`${r4}/dev-dominio-1`], tema: "t2", decisao: "aplicar", porque: "p", descartado: "d" }],
      pontos: [],
      divergencias_falsas: [{ achado_id: `${r4}/arquiteto-1`, porque: "falam de assuntos diferentes no mesmo arquivo" }],
      artefato: { porque: "p", descartado: "d" },
    },
  });
  const s4 = m4.relatar(r4);
  afirmar(s4.status === 0 && s4.saida.divergencias_falsas.length === 1 && s4.saida.atalho === false, `divergência falsa do painel fecha por consenso com o porquê (${s4.status} ${s4.stderr.trim().slice(0, 200)})`);

  const m5 = mundo();
  const r5 = m5.rodada("plano", { arquiteto: [["media", "a"]] });
  const arqP = join(m5.comum, "esteira", "pareceres", r5, "arquiteto.json");
  const p = JSON.parse(readFileSync(arqP, "utf8"));
  writeFileSync(arqP, JSON.stringify({ ...p, estado: "falhou", motivo: "timeout" }));
  const s5 = m5.relatar(r5);
  afirmar(s5.status === 2 && /parecer falhou/.test(s5.stderr), "rodada com parecer falhou → 2");
  afirmar(m5.relatar("plano-inexistente-20261203T000000").status === 2, "rodada inexistente → 2");
}

console.log("CA4: escolha de produto da passada 1 chega ao relato e vira item próprio na ata");
{
  const m = mundo();
  const r = m.rodada("spec-feature", { produto: [["alta", "escolher o formato"]], arquiteto: [] });
  m.casos({
    "relator:1": {
      decisoes: [{ achados: [`${r}/produto-1`], tema: "Formato da ata", decisao: "aplicar", porque: "o card não fixa; a.txt:1", descartado: "um comentário por decisão", contradiz_pedido: false, trecho_pedido: null, escolha_de_produto: true }],
      pontos: [],
      artefato: { porque: "a spec cobre o pedido", descartado: "—" },
    },
  });
  const s = m.relatar(r, { tema: "Spec" });
  const d = s.saida?.decisoes?.[0];
  afirmar(s.status === 0 && s.saida.atalho === false && d?.escolha_de_produto === true && d.fechamento === "consenso" && lerRelato(m, r).decisoes[0].escolha_de_produto === true, `escolha_de_produto da passada 1 vai para o relato gravado (${s.status} ${s.stderr.trim().slice(0, 200)})`);
  const it = ATA.itensDoRelato(s.saida).find((x) => x.id === d?.id);
  afirmar(it?.decisao.startsWith("Escolha de produto: ") && it.fechamento === "consenso", "a escolha vira item próprio na ata, mesmo fechada por consenso");
}

console.log("Prazo total: as passadas cabem abaixo do timeout de Bash da skill");
{
  const ctx = { prazoFinal: 1000, prazoMs: 1000, timeoutMs: 180_000 };
  afirmar(R.timeoutDaChamada(ctx, { id: "relator" }, 400) === 600, "a chamada recebe o que sobra do prazo quando é menor que o timeout do painel");
  afirmar(R.timeoutDaChamada({ ...ctx, prazoFinal: 10_000_000 }, { id: "relator" }, 0) === 180_000, "com prazo folgado, vale o timeout do painel");
  let lancou = null;
  try {
    R.timeoutDaChamada(ctx, { id: "arquiteto" }, 1000);
  } catch (e) {
    lancou = e;
  }
  afirmar(lancou instanceof R.ErroDeExecutor && /prazo total/.test(lancou.message), "prazo estourado → erro de executor (código 1)");
  afirmar(R.PRAZO_TOTAL_MS < 600_000, `o prazo padrão (${R.PRAZO_TOTAL_MS} ms) fica abaixo dos 600 s do Bash da skill`);
  const m = mundo();
  const r = m.rodada("plano", { arquiteto: [["alta", "trocar módulo"]], "dev-dominio": [["media", "nome"]] });
  m.casos({ "relator:1": P1_DIVIDIDO(r) });
  const s = m.relatar(r, { extraEnv: { BRAIN_RELATOR_PRAZO_MS: "0" } });
  afirmar(s.status === 1 && /prazo total do relator/.test(s.stderr) && m.chamadas().length === 0 && !existsSync(join(m.relatos, `${r}.json`)), `prazo esgotado → 1 sem chamar executor nem gravar relato (${s.status} ${s.stderr.trim().slice(0, 200)})`);
}

console.log("R1/R4: etapa codigo — evidência do nao-aplicar e restrição do G4");
{
  const m = mundo();
  const r = m.rodada("codigo", { revisor: [["alta", "bug"]], arquiteto: [["media", "estilo"]] }, { artefato: "a.txt" });
  const p1 = {
    decisoes: [{ achados: [`${r}/arquiteto-1`], tema: "estilo", decisao: "aplicar", porque: "a.txt:1", descartado: "—" }],
    pontos: [{ id: "P1", achados: [`${r}/revisor-1`], papeis: ["revisor", "arquiteto"], questao: "Aplicar a correção?", posicoes: "revisor sim, arquiteto não" }],
    artefato: { porque: "p", descartado: "—" },
  };
  m.casos({ "relator:1": p1, "revisor:votos": voto("P1", "aplicar"), "arquiteto:votos": voto("P1", "nao-aplicar", "não é bug"), "relator:2": { decisoes: [{ ponto: "P1", decisao: "nao-aplicar", porque: "não é bug, confiei no arquiteto", descartado: "—" }] } });
  const s = m.relatar(r, { tema: "Tratamento do G4" });
  afirmar(s.status === 1 && /arquivo:linha/.test(s.stderr), `codigo: nao-aplicar sem arquivo:linha nem saída → inválido → 1 (${s.status})`);

  const m2 = mundo();
  const r2 = m2.rodada("codigo", { revisor: [["alta", "bug"]], arquiteto: [["media", "estilo"]] }, { artefato: "a.txt" });
  m2.casos({ "relator:1": { ...p1, decisoes: [{ ...p1.decisoes[0], achados: [`${r2}/arquiteto-1`] }], pontos: [{ ...p1.pontos[0], achados: [`${r2}/revisor-1`] }] }, "revisor:votos": voto("P1", "aplicar"), "arquiteto:votos": voto("P1", "nao-aplicar", "não é bug"), "relator:2": { decisoes: [{ ponto: "P1", decisao: "nao-aplicar", porque: "a.txt:2 mostra que o caso não ocorre", descartado: "—" }] } });
  const s2 = m2.relatar(r2, { tema: "Tratamento do G4" });
  const d = s2.saida?.decisoes?.find((x) => x.ponto === "P1");
  afirmar(s2.status === 0 && d?.decisao === "aplicar" && d.fechamento === "relator" && d.porque.startsWith(R.PREFIXO_G4), `alta sem divergência do painel: nao-aplicar vira aplicar com o prefixo do G4, saída 0 (${s2.status})`);
  afirmar(d?.voto_vencido.some((v) => v.papel === "arquiteto") && d.voto_vencido.some((v) => v.papel === "relator" && v.argumento.includes("a.txt:2")), "voto vencido: o papel que votou nao-aplicar e o argumento do Relator");
}

console.log("R1/R4 e trecho privado: argumento mascarado nos campos livres e só como sha");
{
  const m = mundo();
  const arg = m.pedido(ARGUMENTO);
  const r = m.rodada("plano", { arquiteto: [["alta", "x"]], "dev-dominio": [["media", "y"]] });
  const repete = `Como pediu: ${ARGUMENTO.slice(10, 70)}`;
  m.casos({
    "relator:1": P1_DIVIDIDO(r, { artefato: { porque: repete, descartado: "—" } }),
    "arquiteto:votos": voto("P1", "aplicar"),
    "dev-dominio:votos": voto("P1", "aplicar"),
    "relator:2": P2("P1", "aplicar", { contradiz_pedido: true, trecho_pedido: ARGUMENTO.slice(4, 60) }),
  });
  const s = m.relatar(r, { argumento: arg });
  afirmar(s.status === 3, `contradiz com trecho do argumento → 3 (${s.status} ${s.stderr.trim().slice(0, 200)})`);
  const bruto = readFileSync(join(m.relatos, `${r}.json`), "utf8");
  afirmar(s.saida.artefato.porque === R.TEXTO_OMITIDO, "campo que repete 40 caracteres do argumento → omitido");
  const d = s.saida.decisoes.find((x) => x.ponto === "P1");
  afirmar(d.origem_trecho === "argumento" && d.trecho_pedido === null && /^[0-9a-f]{64}$/.test(d.trecho_pedido_sha256), "trecho do argumento gravado só como sha");
  afirmar(!bruto.includes(ARGUMENTO.slice(4, 60)) && !bruto.includes(ARGUMENTO.slice(10, 70)), "o relato não guarda o texto do argumento");
  const it = ATA.itensDoRelato(s.saida).find((x) => x.id === d.id);
  afirmar(/trecho do argumento do despacho \(privado\) · sha256 [0-9a-f]{12}/.test(it.porque), "na ata, o trecho do argumento sai como (privado) · sha256");
  const p1 = m.chamadas().find((c) => c.chave === "relator:1").stdin;
  afirmar(p1.includes("## Argumento do despacho") && p1.includes(ARGUMENTO), "o argumento entra no pedido do Relator");
}

console.log("pedido lido do card: pai permitido, terceiro omitido, pai de outro repo em sha");
{
  const m = mundo({
    issues: {
      7: { number: 7, title: "card", state: "OPEN", body: CORPO_CARD, author: OWNER, parent: 8 },
      8: { number: 8, title: "pai", state: "OPEN", body: "Texto do pai escrito por terceiro, que não entra.", author: "terceiro", authorAssociation: "NONE" },
    },
  });
  const r = m.rodada("plano", { arquiteto: [["alta", "x"]], "dev-dominio": [] });
  m.casos({ "relator:1": { decisoes: [{ achados: [`${r}/arquiteto-1`], tema: "t", decisao: "aplicar", porque: "a.txt:1", descartado: "—" }], pontos: [], artefato: { porque: "p", descartado: "—" } } });
  const s = m.relatar(r);
  const p1 = m.chamadas().find((c) => c.chave === "relator:1")?.stdin ?? "";
  afirmar(s.status === 0 && p1.includes(CORPO_CARD) && p1.includes("## Card pai dono/repo#8") && p1.includes("corpo omitido: autor fora dos autores permitidos") && !p1.includes("Texto do pai"), "o corpo do card entra; o do pai de terceiro é omitido");
  const view = readFileSync(join(m.gh, "gh-chamadas.log"), "utf8");
  afirmar(view.includes('"issue","view","7"') && view.includes("body,author,parent"), "o pedido vem de gh issue view --json body,author,parent");

  const m2 = mundo({
    issues: {
      7: { number: 7, title: "card", state: "OPEN", body: CORPO_CARD, author: OWNER, parent: { repo: "outro/priv", number: 3 } },
      "outro/priv#3": { number: 3, title: "pai", state: "OPEN", body: "O pai de outro repo pede que a ata nunca cite o cliente pelo nome em lugar algum.", author: OWNER },
    },
  });
  const r2 = m2.rodada("plano", { arquiteto: [["alta", "x"]], "dev-dominio": [["media", "y"]] });
  m2.casos({ "relator:1": P1_DIVIDIDO(r2), "arquiteto:votos": voto("P1", "aplicar"), "dev-dominio:votos": voto("P1", "aplicar"), "relator:2": P2("P1", "aplicar", { contradiz_pedido: true, trecho_pedido: "a ata nunca cite o cliente pelo nome" }) });
  const s2 = m2.relatar(r2);
  const d = s2.saida?.decisoes?.find((x) => x.ponto === "P1");
  afirmar(s2.status === 3 && d?.origem_trecho === "pai" && d.trecho_pedido === null, `pai de outro repo: trecho só como sha (${s2.status})`);
  afirmar(/card pai de outro repo \(privado\) · sha256/.test(ATA.itensDoRelato(s2.saida).find((x) => x.id === d.id).porque), "na ata, o trecho do pai de outro repo sai como (privado) · sha256");
}

console.log("guarda do --argumento e segredo no pedido");
{
  const m = mundo();
  const r = m.rodada("plano", { arquiteto: [["media", "a"]] });
  m.casos({});
  const naArvore = gravar(join(m.repo, "pedido.txt"), ARGUMENTO, 0o600);
  afirmar(m.relatar(r, { argumento: naArvore }).status === 2, "--argumento dentro da árvore de trabalho → 2");
  const fora = gravar(join(m.dir, "casa", "pedido.txt"), ARGUMENTO, 0o600);
  afirmar(m.relatar(r, { argumento: fora }).status === 2, "--argumento fora de esteira/pedidos (na casa) → 2");
  const alvo = m.pedido(ARGUMENTO, "7-alvo.txt");
  const link = join(m.comum, "esteira", "pedidos", "7-link.txt");
  symlinkSync(alvo, link);
  afirmar(m.relatar(r, { argumento: link }).status === 2, "--argumento symlink → 2");
  const aberto = m.pedido(ARGUMENTO, "7-aberto.txt", 0o644);
  afirmar(m.relatar(r, { argumento: aberto }).status === 2, "--argumento com modo diferente de 0600 → 2");
  const vazio = m.pedido("   \n", "7-vazio.txt");
  afirmar(m.relatar(r, { argumento: vazio }).status === 2, "--argumento vazio → 2");
  const s = m.relatar(r, { argumento: m.pedido(ARGUMENTO) });
  afirmar(s.status === 0, `--argumento em <.git do checkout principal>/esteira/pedidos, 0600 → aceito (${s.status} ${s.stderr.trim().slice(0, 200)})`);

  const segredo = "gh" + "p_" + "A1b2C3d4".repeat(5);
  const m2 = mundo({ issues: { 7: { number: 7, title: "c", state: "OPEN", body: `token vazado ${segredo}`, author: OWNER } } });
  const r2 = m2.rodada("plano", { arquiteto: [["media", "a"]] });
  m2.casos({});
  const s2 = m2.relatar(r2);
  afirmar(s2.status === 1 && /segredo-no-pedido/.test(s2.stderr) && !existsSync(join(m2.relatos, `${r2}.json`)), "pedido com segredo → 1, nada gravado");
  afirmar(m.relatar(r, { extra: ["--argumento", "x"] }).status === 2, "--argumento e --sem-argumento juntos → 2");
}

console.log("R3 / Âncora: adoção do gm:spec, critérios contra a âncora, tema Spec não move");
{
  const comentarios = {
    7: [
      { id: 101, body: `<!-- gm:spec -->\n${SPEC(CRIT_B)}`, user: { login: "terceiro" }, author: { login: "terceiro" }, authorAssociation: "NONE" },
      { id: 102, body: `<!-- gm:spec -->\n${SPEC(CRIT_A)}`, user: { login: OWNER }, author: { login: OWNER }, authorAssociation: "OWNER", updated_at: "2026-12-01T00:00:00Z" },
    ],
  };
  const m = mundo({ comentarios });
  const r = m.rodada("spec-feature", { produto: [["media", "a"]], arquiteto: [], seguranca: [] });
  m.casos({});
  const s = m.relatar(r, { tema: "Spec" });
  afirmar(s.status === 0 && s.saida?.ancora === "gm:spec-na-adocao" && existsSync(m.ancora()), `sem arquivo, a âncora nasce do gm:spec de autor permitido (o de terceiro é ignorado) (${s.status} ${s.stderr.trim().slice(0, 200)})`);
  afirmar(s.saida.criterios_sha256 === s.saida.ancora_sha256 && s.saida.toca_pedido === false, "critérios iguais à âncora → toca_pedido false");
  const ancoraAntes = readFileSync(m.ancora(), "utf8");
  // O gm:spec editado com critérios novos não move a âncora.
  const lista = m.comentarios();
  lista[1].body = `<!-- gm:spec -->\n${SPEC(CRIT_B)}`;
  writeFileSync(join(m.gh, "comentarios", "7.json"), JSON.stringify(lista));
  const r2 = m.rodada("spec-feature", { produto: [["baixa", "b"]] });
  const s2 = m.relatar(r2, { tema: "Spec" });
  afirmar(s2.status === 0 && s2.saida.ancora === "gm:spec-na-adocao" && readFileSync(m.ancora(), "utf8") === ancoraAntes, "gm:spec editado depois não move a âncora");
  // Critérios do artefato diferentes da âncora → toca_pedido, 3, mesmo sem nada a disputar (o Relator diria aplicar).
  writeFileSync(m.arqSpec, SPEC(CRIT_B));
  const r3 = m.rodada("spec-feature", { produto: [["baixa", "b"]] });
  const s3 = m.relatar(r3, { tema: "Spec" });
  const sint = s3.saida?.decisoes?.find((d) => d.id === `${r3}/pedido`);
  afirmar(s3.status === 3 && s3.saida.toca_pedido === true && sint?.fechamento === "aguarda-humano" && sint.contradiz_pedido === true, `critérios diferentes da âncora → toca_pedido, saída 3 (${s3.status})`);
  afirmar(readFileSync(m.ancora(), "utf8") === ancoraAntes, "um relato de tema Spec não move a âncora");
  // Só crase e espaço diferentes → 0.
  writeFileSync(m.arqSpec, SPEC(CRIT_A_ESPACO));
  const r4 = m.rodada("spec-feature", { produto: [["baixa", "b"]] });
  afirmar(m.relatar(r4, { tema: "Spec" }).status === 0, "só crase ou espaço diferente → 0");
  // Uma cópia só de `_esteira/` (sem peso/, scripts/ nem o resolvedor ao lado) roda o relator.
  const copia = join(m.dir, "copia", "skills", "_esteira");
  cpSync(ESTEIRA, copia, { recursive: true });
  writeFileSync(m.arqSpec, SPEC(CRIT_B));
  const r5 = m.rodada("spec-feature", { produto: [["baixa", "b"]] });
  const s5 = m.relatar(r5, { tema: "Spec", script: join(copia, "relator.mjs") });
  afirmar(s5.status === 3 && s5.saida?.toca_pedido === true, `relator.mjs roda de uma cópia só de _esteira/ (${s5.status} ${s5.stderr.trim().slice(0, 200)})`);

  // A âncora apagada não renasce do gm:spec editado: o card já tem relatos que gravaram âncora → 2.
  rmSync(m.ancora());
  const r7 = m.rodada("spec-feature", { produto: [["baixa", "b"]] });
  const s7 = m.relatar(r7, { tema: "Spec" });
  afirmar(s7.status === 2 && /âncora ausente num card que já tem relato/.test(s7.stderr) && !existsSync(m.ancora()), `âncora apagada num card com relatos → 2, sem readotar o gm:spec atual (${s7.status} ${s7.stderr.trim().slice(0, 200)})`);
  const c7 = m.rodar(["--conferir-emendas", "--card", CARD, "--spec", m.arqSpec]);
  afirmar(c7.status === 2 && c7.saida?.sem_ancora !== true && !existsSync(m.ancora()), `a conferência também recusa readotar (2 sem sem_ancora: o condutor para com caso=c) (${c7.status})`);

  // Card especificado depois do deploy cujo especificar não rodou o --ancorar: o relato de spec antes do gm:spec
  // impede a adoção quando o gm:spec aparece.
  const m3 = mundo();
  const r8 = m3.rodada("spec-feature", { produto: [["baixa", "b"]] });
  m3.casos({});
  const s8 = m3.relatar(r8, { tema: "Spec" });
  afirmar(s8.status === 0 && s8.saida?.ancora === null && !existsSync(m3.ancora()), `primeira especificação, antes do gm:spec: sem âncora, sem 7a (${s8.status} ${s8.stderr.trim().slice(0, 200)})`);
  gravar(join(m3.gh, "comentarios", "7.json"), [{ id: 301, body: `<!-- gm:spec -->\n${SPEC(CRIT_A)}`, user: { login: OWNER }, author: { login: OWNER }, authorAssociation: "OWNER" }]);
  const r9 = m3.rodada("spec-feature", { produto: [["baixa", "b"]] });
  const s9 = m3.relatar(r9, { tema: "Emenda 2026-12-03-1 · troca" });
  afirmar(s9.status === 2 && /âncora ausente num card que já tem relato/.test(s9.stderr) && !existsSync(m3.ancora()), `gm:spec publicado sem --ancorar num card com relato de spec → 2 (${s9.status} ${s9.stderr.trim().slice(0, 200)})`);

  // Emenda sem âncora possível → 2.
  const m2 = mundo();
  const r6 = m2.rodada("spec-feature", { produto: [["baixa", "b"]] });
  m2.casos({});
  const s6 = m2.relatar(r6, { tema: "Emenda 2026-12-03-1 · troca" });
  afirmar(s6.status === 2 && /sem âncora possível/.test(s6.stderr), "emenda sem âncora possível → 2");
}

console.log("Emenda: P0 recusado → 4; conferir emendas (recusa→aceite, sem relato, forjado, critérios)");
{
  const m = mundo();
  afirmar(m.rodar(["--ancorar", "--card", CARD, "--spec", m.arqSpec]).status === 0 && existsSync(m.ancora()), "--ancorar cria a âncora");
  afirmar(m.rodar(["--ancorar", "--card", CARD, "--spec", m.arqSpec]).status === 2, "--ancorar de novo → 2 (a âncora já existe)");
  const r = m.rodada("spec-feature", { seguranca: [["alta", "a emenda abre um buraco"]], produto: [["media", "texto"]], arquiteto: [] });
  m.casos({
    "relator:1": {
      decisoes: [{ achados: [`${r}/produto-1`], tema: "texto", decisao: "aplicar", porque: "planning/1-x/spec.md:3", descartado: "—" }],
      pontos: [],
      sobre_emenda: [`${r}/seguranca-1`],
      sobre_emenda_papeis: ["arquiteto"],
      artefato: { porque: "a emenda troca o caminho", descartado: "—" },
    },
    "seguranca:votos": voto("P0", "nao-aplicar", "abre um buraco em a.txt:1"),
    "arquiteto:votos": voto("P0", "nao-aplicar", "concordo"),
    "relator:2": P2("P0", "nao-aplicar"),
  });
  const tema1 = "Emenda 2026-12-03-1 · troca do caminho";
  const s = m.relatar(r, { tema: tema1 });
  const p0 = s.saida?.pontos?.find((p) => p.id === "P0");
  afirmar(s.status === 4 && s.saida.artefato.aprovado === false && p0?.sobre_emenda === true, `P0 votado nao-aplicar → aprovado: false, saída 4 (${s.status} ${s.stderr.trim().slice(0, 200)})`);
  const art = Object.fromEntries(s.saida.artefato.votos.map((x) => [x.papel, x.voto]));
  afirmar(art.seguranca === "recusa" && art.arquiteto === "recusa", `votos do artefato: recusa de quem venceu (${JSON.stringify(art)})`);
  // A proposta refeita, com id novo, passa.
  const r2 = m.rodada("spec-feature", { produto: [["baixa", "ok"]] });
  const tema2 = "Emenda 2026-12-03-2 · troca refeita";
  afirmar(m.relatar(r2, { tema: tema2 }).status === 0, "a emenda refeita passa (0)");
  const conferir = (spec) => {
    writeFileSync(m.arqSpec, spec);
    return m.rodar(["--conferir-emendas", "--card", CARD, "--spec", m.arqSpec]);
  };
  const base = SPEC(CRIT_A);
  const c1 = conferir(`${base}\n## Emendas\n\n### Emenda recusada 2026-12-03-1 · troca do caminho\n\nrecusada.\n\n### Emenda 2026-12-03-2 · troca refeita\n\nok.\n`);
  afirmar(c1.status === 0 && c1.saida?.ok === true && c1.saida.recusadas.includes("2026-12-03-1"), `recusa seguida de aceite → --conferir-emendas 0 (${c1.status} ${c1.stdout.trim()})`);
  const c2 = conferir(`${base}\n## Emendas\n\n### Emenda 2026-12-03-2 · troca refeita\n\n### Emenda 2026-12-03-3 · sem relato\n`);
  afirmar(c2.status === 1 && c2.saida?.sem_relato.includes("2026-12-03-3") && /neste clone/.test(c2.stderr), "emenda sem relato → 1, dizendo que pode ser de outro clone");
  // Relato forjado: o mesmo relato aprovado com outro hash de pareceres não conta.
  const forjado = { ...lerRelato(m, r2), rodada: "spec-feature-0123456789ab-20261203T100099", tema: "Emenda 2026-12-03-4 · forjada" };
  gravar(join(m.relatos, `${forjado.rodada}.json`), forjado);
  mkdirSync(join(m.comum, "esteira", "pareceres", forjado.rodada), { recursive: true });
  cpSync(join(m.comum, "esteira", "pareceres", r2), join(m.comum, "esteira", "pareceres", forjado.rodada), { recursive: true });
  const c3 = conferir(`${base}\n## Emendas\n\n### Emenda 2026-12-03-4 · forjada\n`);
  afirmar(c3.status === 1 && c3.saida?.sem_relato.includes("2026-12-03-4"), "relato sem a rodada que o sustente (pareceres de outra rodada) → 1");
  const c4 = conferir(`${SPEC(CRIT_B)}\n## Emendas\n\n### Emenda 2026-12-03-2 · troca refeita\n`);
  afirmar(c4.status === 5 && c4.saida?.criterios_mudaram === true, "critérios mudados sem emenda que os cubra → 5");
}

console.log("Âncora: --resposta-humana");
{
  const c = (id, body, login = OWNER, assoc = "OWNER") => ({ id, body, user: { login }, author: { login }, authorAssociation: assoc, updated_at: "2026-12-03T00:00:00Z" });
  const url = (id) => `https://github.com/${OWNER}/${REPO}/issues/7#issuecomment-${id}`;
  const comentarios = {
    7: [
      c(200, "antes da parada, humano"),
      c(201, "<!-- gm:parada caso=b -->\nA decisão contradiz o pedido: posso mudar o critério?"),
      c(202, "Resposta de fora", "terceiro", "NONE"),
      c(203, "<!-- gm:resumo -->\nresumo do condutor"),
      c(204, "Pode mudar o critério 1."),
      c(205, "Outra fala minha, depois."),
    ],
  };
  const m = mundo({ comentarios });
  m.rodar(["--ancorar", "--card", CARD, "--spec", m.arqSpec]);
  const antes = JSON.parse(readFileSync(m.ancora(), "utf8"));
  writeFileSync(m.arqSpec, SPEC(CRIT_B));
  // A emenda que trocou os critérios saiu 3 (é ela que levou à parada respondida abaixo).
  const temaEmenda = "Emenda 2026-12-03-1 · troca do critério";
  m.casos({});
  const rEmenda = m.rodada("spec-feature", { produto: [["baixa", "b"]] });
  afirmar(m.relatar(rEmenda, { tema: temaEmenda }).status === 3, "a emenda que muda os critérios sai 3 (parada caso=b)");
  writeFileSync(m.arqSpec, `${SPEC(CRIT_B)}\n## Emendas\n\n### ${temaEmenda}\n`);
  const mover = (id) => m.rodar(["--ancorar", "--card", CARD, "--spec", m.arqSpec, "--resposta-humana", url(id)]);
  afirmar(mover(203).status === 2, "--resposta-humana com um gm:resumo posterior à parada → 2");
  afirmar(mover(202).status === 2, "--resposta-humana de terceiro → 2");
  afirmar(mover(200).status === 2, "--resposta-humana anterior à parada → 2");
  afirmar(mover(205).status === 2, "--resposta-humana que não é o primeiro comentário humano depois da parada → 2");
  afirmar(JSON.parse(readFileSync(m.ancora(), "utf8")).criterios_sha256 === antes.criterios_sha256, "nenhuma recusa moveu a âncora");
  const s = mover(204);
  const depois = JSON.parse(readFileSync(m.ancora(), "utf8"));
  afirmar(s.status === 0 && s.saida?.movida === true && depois.criterios_sha256 !== antes.criterios_sha256 && depois.parada_respondida === 201 && depois.resposta.id === 204, `resposta humana certa move a âncora (${s.status} ${s.stderr.trim().slice(0, 200)})`);
  const ata = m.comentarios().find((x) => x.body.startsWith("<!-- gm:ata -->"));
  afirmar(s.saida?.ata?.ok === true && ata && ata.body.includes("Âncora dos critérios movida") && ata.body.includes(antes.criterios_sha256.slice(0, 12)), "mover a âncora grava o item na ata, com o sha antigo e o novo");
  afirmar(mover(204).status === 2, "a mesma resposta não move a âncora duas vezes");
  // A re-especificação que responde à parada: com a âncora movida antes do painel, a rodada de Spec com os
  // critérios novos sai 0 (não gera outra parada).
  m.casos({});
  const r = m.rodada("spec-feature", { produto: [["baixa", "b"]] });
  const sr = m.relatar(r, { tema: "Spec" });
  afirmar(sr.status === 0 && sr.saida?.toca_pedido === false && sr.saida.criterios_sha256 === depois.criterios_sha256, `re-especificação depois da resposta: rodada de Spec com os critérios novos → 0 (${sr.status} ${sr.stderr.trim().slice(0, 200)})`);
  // O relato de Spec não cobre o `### Emenda`: o da parada segue com toca_pedido e a conferência para.
  const conf = () => m.rodar(["--conferir-emendas", "--card", CARD, "--spec", m.arqSpec]);
  const c1 = conf();
  afirmar(c1.status === 1 && c1.saida?.paradas?.includes("2026-12-03-1"), `só com o relato de Spec, a emenda respondida segue parada (${c1.status} ${c1.stdout.trim()})`);
  // Com uma rodada fechada com o tema da emenda, contra a âncora movida, a conferência passa.
  const re = m.rodada("spec-feature", { produto: [["baixa", "b"]] });
  const sre = m.relatar(re, { tema: temaEmenda });
  const c2 = conf();
  afirmar(sre.status === 0 && sre.saida?.toca_pedido === false && c2.status === 0 && c2.saida?.ok === true, `emenda respondida, âncora movida e rodada com o tema da emenda → --conferir-emendas 0 (${sre.status}/${c2.status} ${c2.stdout.trim()})`);
}

console.log("Âncora: fase de épico usa a do pai; sem âncora possível na conferência");
{
  const doDono = (id, body) => ({ id, body, user: { login: OWNER }, author: { login: OWNER }, authorAssociation: "OWNER", updated_at: "2026-12-01T00:00:00Z" });
  const issues = {
    7: { number: 7, title: "fase", state: "OPEN", body: CORPO_CARD, author: OWNER, parent: 8 },
    8: { number: 8, title: "épico", state: "OPEN", body: "o épico", author: OWNER },
  };
  const comentarios = { 7: [doDono(301, "<!-- gm:spec-ref -->\nesta fase cobre o CA1")], 8: [doDono(302, `<!-- gm:spec -->\n${SPEC(CRIT_A)}`)] };
  const m = mundo({ issues, comentarios });
  const conferir = () => m.rodar(["--conferir-emendas", "--card", CARD, "--spec", m.arqSpec]);
  const c1 = conferir();
  const doPai = join(m.relatos, `${OWNER}__${REPO}__8.ancora.json`);
  afirmar(c1.status === 0 && c1.saida?.ok === true && existsSync(doPai) && !existsSync(m.ancora()), `fase sem gm:spec: a âncora é a do pai, nascida do gm:spec dele (${c1.status} ${c1.stderr.trim().slice(0, 200)})`);
  writeFileSync(m.arqSpec, SPEC(CRIT_B));
  afirmar(conferir().status === 5, "fase: critérios diferentes da âncora do pai → 5");
  m.casos({});
  const r = m.rodada("spec-feature", { produto: [["baixa", "b"]] });
  const s = m.relatar(r, { tema: "Emenda 2026-12-03-1 · troca" });
  afirmar(s.status === 3 && s.saida?.ancora === "gm:spec-na-adocao", `fase: emenda tem âncora (a do pai) e a guarda vale (${s.status} ${s.stderr.trim().slice(0, 200)})`);
  // Sem gm:spec-ref, o pai não conta: sem âncora possível → 2, com a saída que o diz.
  const m2 = mundo({ issues, comentarios: { 8: comentarios[8] } });
  const c2 = m2.rodar(["--conferir-emendas", "--card", CARD, "--spec", m2.arqSpec]);
  afirmar(c2.status === 2 && c2.saida?.sem_ancora === true && /sem âncora possível/.test(c2.stderr), `card sem gm:spec nem gm:spec-ref → 2 com sem_ancora (${c2.status} ${c2.stdout.trim()})`);
  // Âncora ilegível → 2 sem sem_ancora: quem chama não confunde com "sem âncora".
  mkdirSync(m2.relatos, { recursive: true });
  writeFileSync(m2.ancora(), "x");
  const c3 = m2.rodar(["--conferir-emendas", "--card", CARD, "--spec", m2.arqSpec]);
  afirmar(c3.status === 2 && c3.saida?.sem_ancora !== true && /âncora ilegível/.test(c3.stderr), "âncora ilegível → 2 sem sem_ancora");
}

console.log("validarPassada1: autor do achado no ponto; divergência em sobre_emenda");
{
  const rd = "codigo-x";
  const ctx = (ehEmenda) => ({
    achados: [{ id: `${rd}/seguranca-1`, papel: "seguranca" }, { id: `${rd}/produto-1`, papel: "produto" }],
    papeis: ["seguranca", "produto", "arquiteto"],
    divergencias: [{ achado_id: `${rd}/seguranca-1` }],
    ehEmenda,
    pedido: { partes: [] },
  });
  const dec = { achados: [`${rd}/produto-1`], tema: "t", decisao: "aplicar", porque: "a.txt:1", descartado: "—" };
  const art = { porque: "p", descartado: "—" };
  const ponto = (papeis) => ({ id: "P1", achados: [`${rd}/seguranca-1`], papeis, questao: "Aplicar?", posicoes: "uns sim, outros não" });
  const semAutor = R.validarPassada1({ decisoes: [dec], pontos: [ponto(["produto", "arquiteto"])], artefato: art }, ctx(false));
  afirmar(semAutor.some((e) => /quem levantou codigo-x\/seguranca-1/.test(e)), `ponto sem o papel que levantou o achado é recusado (${JSON.stringify(semAutor)})`);
  const comAutor = R.validarPassada1({ decisoes: [dec], pontos: [ponto(["seguranca", "arquiteto"])], artefato: art }, ctx(false));
  afirmar(comAutor.length === 0, `ponto com o papel que levantou passa (${JSON.stringify(comAutor)})`);
  const emenda = R.validarPassada1({ decisoes: [dec], pontos: [], sobre_emenda: [`${rd}/seguranca-1`], sobre_emenda_papeis: ["arquiteto"], artefato: art }, ctx(true));
  afirmar(emenda.length === 0, `divergência do painel em sobre_emenda conta como coberta pelo P0 (${JSON.stringify(emenda)})`);
}

console.log("uso");
{
  const m = mundo();
  afirmar(m.rodar(["--card", CARD]).status === 2, "sem --rodada → 2");
  afirmar(m.rodar(["--rodada", "x", "--card", "repo#7", "--tema", "t", "--sem-argumento"]).status === 2, "card sem owner → 2");
  afirmar(m.rodar(["--rodada", "x", "--card", CARD, "--tema", "a".repeat(121), "--sem-argumento"]).status === 2, "--tema acima de 120 → 2");
  afirmar(m.rodar(["--conferir-emendas", "--card", CARD]).status === 2, "--conferir-emendas sem --spec → 2");
}

console.log(falhas ? `\n${falhas} caso(s) falharam` : "\ntodos os casos passaram");
process.exit(falhas ? 1 : 0);
