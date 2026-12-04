#!/usr/bin/env node
// Testa skills/_esteira/lib/ata.mjs (#174: CA3, R5, a parte da ata de CA1 e CA4) sem rede e sem framework.
// O `gh` é o falso (scripts/gh-falso.mjs) atrás de um shim na frente do PATH, que falha o PATCH ou o pin
// quando a pasta do falso tem o arquivo-bandeira `falhar-patch` ou `falhar-pin`.
// Uso: node scripts/ata-teste.mjs
// Sai 0 se todos os cenários passam, 1 se algum falha.
import { spawn, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { hostname, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const aqui = dirname(fileURLToPath(import.meta.url));
const ATA = join(aqui, "..", "plugins", "gm", "skills", "_esteira", "lib", "ata.mjs");
const GH_FALSO = join(aqui, "gh-falso.mjs");
const { itensDoRelato, renderizar, lerItens, lerPaginas, limparTexto, escanearAta, validarItem, renderizarItem, ehSoRender, cabecalho } = await import(ATA);

let falhas = 0;
function afirmar(ok, msg) {
  console.log(`  ${ok ? "ok  " : "FALHA"} ${msg}`);
  if (!ok) falhas++;
}
const titulo = (t) => console.log(`\n${t}`);

const OWNER = "own";
const REPO = "repo";
const N = 7;
const CARD = `${OWNER}/${REPO}#${N}`;
const RODADA = "spec-feature-abcdef012345-20261203T100000";
const tmps = [];

const SHIM = `
import { existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
const a = process.argv.slice(2);
const dir = process.env.FALSO_DIR;
if (existsSync(join(dir, "falhar-patch")) && a.includes("PATCH")) { process.stderr.write("HTTP 502 (falso)\\n"); process.exit(1); }
if (existsSync(join(dir, "falhar-pin")) && a.some((x) => x.includes("pinIssueComment"))) { process.stderr.write("GraphQL: Resource not accessible (falso)\\n"); process.exit(1); }
const r = spawnSync(process.execPath, [${JSON.stringify(GH_FALSO)}, ...a], { stdio: "inherit" });
process.exit(r.status ?? 1);
`;

/** Um mundo novo: repo git (o cwd), pasta do falso e o shim do gh. */
function mundo({ comentarios = [] } = {}) {
  const raiz = mkdtempSync(join(tmpdir(), "ata-teste-"));
  tmps.push(raiz);
  const repo = join(raiz, "repo");
  const falso = join(raiz, "falso");
  const bin = join(raiz, "bin");
  for (const d of [repo, join(falso, "comentarios"), bin]) mkdirSync(d, { recursive: true });
  spawnSync("git", ["init", "-q", repo]);
  writeFileSync(join(falso, "config.json"), JSON.stringify({ owner: OWNER, repo: REPO }));
  writeFileSync(join(falso, "issues.json"), JSON.stringify({ [N]: { number: N, title: "card", state: "OPEN", labels: [], body: "", parent: null, subs: [] } }));
  writeFileSync(join(falso, "comentarios", `${N}.json`), JSON.stringify(comentarios));
  writeFileSync(join(raiz, "shim.mjs"), SHIM);
  writeFileSync(join(bin, "gh"), `#!/bin/sh\nexec "${process.execPath}" "${join(raiz, "shim.mjs")}" "$@"\n`);
  chmodSync(join(bin, "gh"), 0o755);
  const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, FALSO_DIR: falso, BRAIN_ATA_ESPERA_MS: "1500" };
  const pastaAta = join(repo, ".git", "esteira", "ata");
  return {
    raiz,
    repo,
    falso,
    env,
    diario: join(pastaAta, `${OWNER}__${REPO}__${N}.jsonl`),
    trava: join(pastaAta, `${OWNER}__${REPO}__${N}.lock`),
    pastaAta,
    comentarios: () => JSON.parse(readFileSync(join(falso, "comentarios", `${N}.json`), "utf8")),
    chamadas: () =>
      existsSync(join(falso, "gh-chamadas.log"))
        ? readFileSync(join(falso, "gh-chamadas.log"), "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l))
        : [],
    fixados: () => (existsSync(join(falso, "fixados.json")) ? JSON.parse(readFileSync(join(falso, "fixados.json"), "utf8")) : []),
    arquivo(nome, obj) {
      const f = join(raiz, nome);
      writeFileSync(f, typeof obj === "string" ? obj : JSON.stringify(obj));
      return f;
    },
    ata(...args) {
      const r = spawnSync(process.execPath, [ATA, "--card", CARD, "--cwd", repo, ...args], { encoding: "utf8", env, timeout: 60_000 });
      let saida = null;
      try {
        saida = JSON.parse(r.stdout.trim().split("\n").at(-1));
      } catch {}
      return { codigo: r.status, saida, stderr: r.stderr, stdout: r.stdout };
    },
  };
}

const atasDe = (lista) => lista.filter((c) => c.body.startsWith("<!-- gm:ata -->"));
const contar = (chamadas, metodo) => chamadas.filter((a) => a[0] === "api" && a.includes("-X") && a[a.indexOf("-X") + 1] === metodo).length;
const pins = (chamadas) => chamadas.filter((a) => a.some((x) => x.includes("pinIssueComment"))).length;
const diarioIds = (m) => (existsSync(m.diario) ? readFileSync(m.diario, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l).item.id) : []);

const itemSessao = (id, extra = {}) => ({
  id,
  etapa: "spec",
  tema: "Profundidade da spec",
  decisao: "Spec completa",
  porque: "A mudança altera o formato em disco.",
  descartado: "Spec curta.",
  fechamento: "sessao",
  votos: [],
  regra: "especificar · Profundidade",
  refs: [],
  data: "2026-12-03",
  ...extra,
});

/** Relato v1 à mão (o relator.mjs é a task 4). */
function relato({ tema = "Spec", rodada = RODADA, decisoes, pontos = [], artefato, papeis = ["produto", "arquiteto", "seguranca"], card = CARD, extra = {} } = {}) {
  return {
    versao: 1,
    rodada,
    etapa: "spec-feature",
    card,
    tema,
    executor: "claude",
    modelo: "falso",
    papeis,
    pedido_sha256: "0".repeat(64),
    toca_pedido: false,
    criterios_sha256: null,
    ancora_sha256: null,
    ancora: null,
    gravado_em: "2026-12-03T10:00:00.000Z",
    pareceres_sha256: "1".repeat(64),
    artefato: artefato ?? { tema, aprovado: true, porque: "Os achados aplicados resolvem o que a equipe levantou.", descartado: "Manter a spec como estava.", votos: papeis.map((papel) => ({ papel, voto: "aprova" })) },
    decisoes,
    pontos,
    ...extra,
  };
}
const consenso = (k, achado, papel, sev, titulo = "TITULO-SECRETO-DO-ACHADO") => ({
  id: `${RODADA}/D${k}`,
  achados: [`${RODADA}/${achado}`],
  ponto: null,
  tema: "tema curto",
  decisao: "aplicar",
  porque: "Procede, ver painel.mjs:541.",
  descartado: "—",
  fechamento: "consenso",
  votos: [{ papel, voto: `levantou (${sev})` }, ...["produto", "arquiteto", "seguranca"].filter((p) => p !== papel).map((p) => ({ papel: p, voto: "sem-objecao" }))],
  voto_vencido: [],
  contradiz_pedido: false,
  trecho_pedido: null,
  titulo,
});
const CINCO = ["**Decisão:**", "**Votos:**", "**Por quê:**", "**Descartado:**", "**Como fechou:**"];
const blocosCom5Linhas = (corpo) => lerItens(corpo).every((b) => CINCO.every((l) => b.bloco.includes(`\n${l} `)));

try {
  // ------------------------------------------------------------------------------------------------
  titulo("CA3 · um POST e depois só PATCH; id repetido substitui no lugar mantendo k");
  {
    const m = mundo();
    const r1 = m.ata("--item", m.arquivo("i1.json", itemSessao("spec/profundidade")));
    afirmar(r1.codigo === 0 && r1.saida?.ok === true, `1ª chamada sai 0 (${r1.codigo} ${r1.stderr.trim()})`);
    afirmar(r1.saida?.fixado === true && r1.saida?.novos?.[0] === "spec/profundidade", "1ª chamada cria e fixa");
    const r2 = m.ata("--relato", m.arquivo("r.json", relato({ decisoes: [consenso(1, "arquiteto-1", "arquiteto", "media")] })));
    afirmar(r2.codigo === 0 && r2.saida?.itens === 2, `2ª chamada (relato) sai 0 com 2 itens (${r2.codigo} ${r2.stderr.trim()})`);
    const r3 = m.ata("--item", m.arquivo("i3.json", itemSessao("spec/profundidade", { decisao: "Spec completa, revista" })));
    afirmar(r3.codigo === 0 && r3.saida?.atualizados?.includes("spec/profundidade") && r3.saida?.novos?.length === 0, "3ª chamada reenvia o id: atualizado, nada novo");
    const ch = m.chamadas();
    afirmar(contar(ch, "POST") === 1 && contar(ch, "PATCH") === 2, `1 POST e 2 PATCH (POST=${contar(ch, "POST")} PATCH=${contar(ch, "PATCH")})`);
    afirmar(pins(ch) === 1 && m.fixados().length === 1, "1 pin, gravado em fixados.json");
    const atas = atasDe(m.comentarios());
    afirmar(atas.length === 1, "um único comentário que começa com <!-- gm:ata -->");
    const corpo = atas[0].body;
    const itens = lerItens(corpo);
    afirmar(itens.length === 2 && itens[0].id === "spec/profundidade" && itens[0].k === 1 && itens[1].k === 2, "o id repetido manteve k=1; o do relato é k=2");
    afirmar(corpo.includes("Spec completa, revista") && !corpo.includes("**Decisão:** Spec completa\n"), "o item reenviado foi substituído no lugar");
    afirmar(blocosCom5Linhas(corpo), "cada item tem Decisão, Votos, Por quê, Descartado e Como fechou");
    afirmar(corpo.includes("**Votos:** sem rodada — decidido pela sessão pela regra de especificar · Profundidade"), "item de sessão: Votos diz `sem rodada — decidido pela sessão pela regra de <skill>`");
    afirmar(corpo.includes("**Votos:** produto: aprova · arquiteto: aprova · seguranca: aprova"), "item do artefato: votos de todos os papéis");
    afirmar(corpo.includes("## 📜 Ata de decisões · #7") && corpo.includes("**Esta ata é a fonte**"), "cabeçalho do §2.2");
    afirmar(!corpo.includes("Antes desta ata"), "sem gm:decisao anterior, sem a linha 'Antes desta ata'");
  }

  // ------------------------------------------------------------------------------------------------
  titulo("CA1 (ata) · relato de emenda vira item");
  {
    const m = mundo();
    const tema = "Emenda 2026-12-03-1 · trava antes do diário";
    const r = m.ata("--relato", m.arquivo("r.json", relato({ tema, decisoes: [consenso(1, "arquiteto-1", "arquiteto", "media"), consenso(2, "produto-2", "produto", "baixa")] })));
    afirmar(r.codigo === 0, `sai 0 (${r.codigo} ${r.stderr.trim()})`);
    const corpo = atasDe(m.comentarios())[0]?.body ?? "";
    const itens = lerItens(corpo);
    afirmar(itens.length === 1 && itens[0].id === `${RODADA}/artefato`, "consenso-aplicar não vira item próprio: só o item do artefato");
    afirmar(itens[0]?.bloco.includes(`### D1 · ${tema} — spec-feature · 2026-12-03`), "o item do artefato tem o tema da emenda");
    afirmar(corpo.includes("Aprovado pela equipe; aplicados por consenso: arquiteto-1 (media), produto-2 (baixa)"), "lista curta `papel-k (severidade)` dos aplicados");
    afirmar(!corpo.includes("TITULO-SECRETO-DO-ACHADO"), "o título do achado não vai para a ata");
    afirmar(corpo.includes("**Como fechou:** consenso") && corpo.includes(`**Refs:** rodada \`${RODADA}\``), "como fechou e refs da rodada");
  }
  {
    const muitos = Array.from({ length: 23 }, (_, k) => consenso(k + 1, `arquiteto-${k + 1}`, "arquiteto", "baixa"));
    const [art] = itensDoRelato(relato({ decisoes: muitos }));
    afirmar(/arquiteto-20 \(baixa\) e mais 3$/.test(art.decisao), "até 20 achados no item do artefato, depois 'e mais N'");
  }

  // ------------------------------------------------------------------------------------------------
  titulo("CA4 · escolha de produto tem item próprio");
  {
    const m = mundo();
    const escolha = { ...consenso(2, "produto-1", "produto", "media"), tema: "Ata cheia segue ou para", escolha_de_produto: true };
    const r = m.ata("--relato", m.arquivo("r.json", relato({ decisoes: [consenso(1, "arquiteto-1", "arquiteto", "media"), escolha] })));
    afirmar(r.codigo === 0, `sai 0 (${r.codigo} ${r.stderr.trim()})`);
    const corpo = atasDe(m.comentarios())[0]?.body ?? "";
    const itens = lerItens(corpo);
    afirmar(itens.length === 2 && itens[1].id === `${RODADA}/D2`, "a escolha de produto em consenso tem item próprio");
    afirmar(itens[1]?.bloco.includes("**Decisão:** Escolha de produto: aplicar (produto-1 (media))"), "o item diz que é escolha de produto");
    afirmar(itens[1]?.bloco.includes("**Votos:** produto: levantou (media) · demais: não levantaram (2)"), "Votos: quem levantou e `demais: não levantaram (N)`");
  }

  // ------------------------------------------------------------------------------------------------
  titulo("Decisões fora do consenso: Relator, 2ª rodada, contradiz o pedido");
  {
    const pontos = [{ id: "P1", achados: [`${RODADA}/produto-1`], papeis: ["produto", "arquiteto"], questao: "Aplicar a trava de 60 000?", votos: [] }];
    const dividido = {
      id: `${RODADA}/D1`, achados: [`${RODADA}/produto-1`], ponto: "P1", tema: "Teto da ata", decisao: "aplicar",
      porque: "O teto protege o card.", descartado: "Sem teto.", fechamento: "relator",
      votos: [{ papel: "produto", voto: "levantou (alta) · a-favor" }, { papel: "arquiteto", voto: "contra" }, { papel: "seguranca", voto: "sem-objecao" }],
      voto_vencido: [{ papel: "arquiteto", argumento: "O teto esconde decisão." }], contradiz_pedido: false, trecho_pedido: null,
    };
    const unanime = { ...dividido, id: `${RODADA}/D2`, ponto: null, decisao: "nao-aplicar", fechamento: "segunda-rodada", voto_vencido: [], votos: [{ papel: "seguranca", voto: "levantou (baixa) · a-favor" }, { papel: "produto", voto: "a-favor" }, { papel: "arquiteto", voto: "sem-objecao" }], achados: [`${RODADA}/seguranca-1`] };
    const doCard = { ...dividido, id: `${RODADA}/D3`, ponto: null, fechamento: "relator", voto_vencido: [], contradiz_pedido: true, origem_trecho: "card", trecho_pedido: "a ata fica no card" };
    const doArg = { ...doCard, id: `${RODADA}/D4`, origem_trecho: "argumento", trecho_pedido: null, trecho_pedido_sha256: "abcdef0123456789".padEnd(64, "0") };
    const itens = itensDoRelato(relato({ decisoes: [dividido, unanime, doCard, doArg], pontos }));
    const limpos = itens.map((i) => validarItem(i, `${OWNER}/${REPO}`));
    const bloco = (id) => renderizarItem(limpos.find((i) => i.id === id), 1);
    afirmar(bloco(`${RODADA}/D1`).includes('**Como fechou:** Relator — voto vencido: arquiteto: "O teto esconde decisão."'), "fechamento relator mostra o voto vencido com o argumento");
    afirmar(bloco(`${RODADA}/D1`).includes("**Votos:** produto: levantou (alta) · a-favor · arquiteto: contra · demais: não levantaram (1)"), "Votos nominais na ordem da rodada, silêncio contado");
    afirmar(bloco(`${RODADA}/D1`).includes("**Decisão:** Aplicar a trava de 60 000? → aplicar"), "a decisão de um ponto traz a questão");
    afirmar(bloco(`${RODADA}/D2`).includes("**Como fechou:** 2ª rodada (unânime)") && bloco(`${RODADA}/D2`).includes("não aplicar"), "nao-aplicar unânime vira item, 2ª rodada (unânime)");
    afirmar(bloco(`${RODADA}/D3`).includes("**Como fechou:** aguarda o humano: contradiz o pedido") && bloco(`${RODADA}/D3`).includes('trecho do card: "a ata fica no card"'), "contradiz o pedido (origem card): aguarda-humano, trecho literal");
    afirmar(bloco(`${RODADA}/D4`).includes("trecho do argumento do despacho (privado) · sha256 abcdef012345"), "origem argumento: só o sha, nunca o texto");
    const sintetica = itensDoRelato(relato({ decisoes: [{ id: `${RODADA}/pedido`, tema: "A emenda muda requisitos ou critérios de aceite", decisao: "aguardar o humano", fechamento: "aguarda-humano", contradiz_pedido: true, trecho_pedido: null }] }));
    const s = validarItem(sintetica[1], `${OWNER}/${REPO}`);
    afirmar(s.fechamento === "aguarda-humano" && renderizarItem(s, 1).includes("demais: não levantaram (3)"), "a decisão sintética do 7a vira item aguarda-humano com os papéis da rodada");
  }

  // ------------------------------------------------------------------------------------------------
  titulo("R5 · a trava");
  {
    const m = mundo();
    mkdirSync(m.pastaAta, { recursive: true });
    writeFileSync(m.trava, JSON.stringify({ pid: process.pid, host: hostname(), desde: new Date().toISOString() }));
    const ocupada = m.ata("--item", m.arquivo("i.json", itemSessao("a")));
    afirmar(ocupada.codigo === 1 && /trava ocupada/.test(ocupada.stderr), `trava de pid vivo não é retomada: sai 1 (${ocupada.codigo})`);
    afirmar(m.chamadas().length === 0, "nada chamado no gh com a trava ocupada");
    afirmar(existsSync(m.trava), "a trava alheia continua lá");

    const morto = spawnSync(process.execPath, ["-e", "process.stdout.write(String(process.pid))"], { encoding: "utf8" });
    writeFileSync(m.trava, JSON.stringify({ pid: Number(morto.stdout), host: hostname(), desde: new Date().toISOString() }));
    const retomada = m.ata("--item", m.arquivo("i.json", itemSessao("a")));
    afirmar(retomada.codigo === 0, `trava de pid morto é retomada: sai 0 (${retomada.codigo} ${retomada.stderr.trim()})`);
    afirmar(!existsSync(m.trava), "a trava é liberada no fim");

    writeFileSync(m.trava, JSON.stringify({ pid: process.pid, host: "outra-maquina", desde: new Date().toISOString() }));
    const outroHost = m.ata("--item", m.arquivo("i.json", itemSessao("b")));
    afirmar(outroHost.codigo === 1, "trava de outro host, recente, não é retomada");
    rmSync(m.trava);
  }
  {
    // Uma sessão viva segura a trava enquanto outra chama: a segunda espera e publica depois.
    const m = mundo();
    mkdirSync(m.pastaAta, { recursive: true });
    const dono = spawn(process.execPath, ["-e", `require("fs").writeFileSync(${JSON.stringify(m.trava)}, JSON.stringify({pid: process.pid, host: require("os").hostname()})); setTimeout(() => require("fs").unlinkSync(${JSON.stringify(m.trava)}), 600)`]);
    await new Promise((ok) => setTimeout(ok, 200));
    const r = m.ata("--item", m.arquivo("i.json", itemSessao("c")));
    await new Promise((ok) => dono.on("exit", ok).exitCode !== null && ok());
    afirmar(r.codigo === 0, `trava liberada dentro da espera: a chamada publica (${r.codigo} ${r.stderr.trim()})`);
  }

  // ------------------------------------------------------------------------------------------------
  titulo("R5 · autor permitido, duplicadas e gm:decisao");
  {
    const falsa = `<!-- gm:ata -->\n## 📜 Ata de decisões · #7\n\n<!-- gm:ata-item id=x k=1 -->\n### D1 · falso\n<!-- /gm:ata-item -->`;
    const m = mundo({
      comentarios: [
        { id: 10, body: falsa, user: { login: "intruso" }, author_association: "NONE" },
        { id: 11, body: "<!-- gm:decisao -->\numa decisão", user: { login: OWNER }, author_association: "OWNER" },
        { id: 12, body: "<!-- gm:decisao -->\noutra", user: { login: OWNER }, author_association: "OWNER" },
        { id: 13, body: "<!-- gm:decisao -->\nde terceiro", user: { login: "intruso" }, author_association: "NONE" },
      ],
    });
    const r = m.ata("--item", m.arquivo("i.json", itemSessao("a")));
    afirmar(r.codigo === 0, `sai 0 (${r.codigo} ${r.stderr.trim()})`);
    const cs = m.comentarios();
    afirmar(cs.find((c) => c.id === 10).body === falsa, "a ata falsa de terceiro ficou intocada");
    afirmar(contar(m.chamadas(), "POST") === 1, "a ata de terceiro é ignorada: a esteira cria a sua");
    const nova = atasDe(cs).find((c) => c.id !== 10);
    afirmar(nova && !lerItens(nova.body).some((b) => b.id === "x"), "os itens da ata de terceiro não entram");
    afirmar(nova?.body.includes("Antes desta ata, 2 decisões foram publicadas neste card como comentários `gm:decisao`; ficam como estão."), "conta só os gm:decisao de autor permitido");
  }
  {
    const item = (id, k) => renderizarItem(validarItem(itemSessao(id), `${OWNER}/${REPO}`), k);
    const primeira = `${cabecalho(N)}\n\n${item("a", 1)}\n`;
    const soRender = `${cabecalho(N)}\n\n${item("b", 1)}\n\n${item("a", 2)}\n`;
    afirmar(ehSoRender(soRender, N) && !ehSoRender(soRender + "\nnota do humano\n", N), "ehSoRender reconhece corpo só de render");
    const m = mundo({
      comentarios: [
        { id: 20, body: primeira, user: { login: OWNER }, author_association: "OWNER", created_at: "2026-12-01T00:00:00Z" },
        { id: 21, body: soRender, user: { login: OWNER }, author_association: "OWNER", created_at: "2026-12-02T00:00:00Z" },
        { id: 22, body: `${cabecalho(N)}\n\nnota do humano\n\n${item("z", 1)}\n`, user: { login: OWNER }, author_association: "OWNER", created_at: "2026-12-02T01:00:00Z" },
      ],
    });
    const r = m.ata("--item", m.arquivo("i.json", itemSessao("c")));
    afirmar(r.codigo === 0, `sai 0 (${r.codigo} ${r.stderr.trim()})`);
    const cs = m.comentarios();
    const ids = lerItens(cs.find((c) => c.id === 20).body).map((b) => `${b.id}:${b.k}`);
    afirmar(ids.join(",") === "a:1,b:2,c:3", `a mais antiga é a ata; os itens da duplicada só-render entram (${ids.join(",")})`);
    afirmar(cs.find((c) => c.id === 21).body.startsWith("<!-- gm:ata-duplicada -->\nEsta ata foi juntada à ata do card: https://github.com/"), "a duplicada só-render vira gm:ata-duplicada com o link");
    afirmar(cs.find((c) => c.id === 22).body.includes("nota do humano"), "a duplicada com texto a mais fica intocada");
    afirmar(/ata duplicada com texto fora dos itens: https:\/\/github\.com\/.*issuecomment-22/.test(r.saida?.aviso ?? ""), "… e a saída traz o aviso com o link");
    afirmar(contar(m.chamadas(), "POST") === 0 && cs.length === 3, "nada criado, nada apagado");
  }

  // ------------------------------------------------------------------------------------------------
  titulo("R5 · diário: PATCH que falha, ata cheia, segredo não envenena, edição humana");
  {
    const m = mundo();
    afirmar(m.ata("--item", m.arquivo("i.json", itemSessao("a"))).codigo === 0, "cria a ata");
    writeFileSync(join(m.falso, "falhar-patch"), "");
    const r = m.ata("--item", m.arquivo("i.json", itemSessao("b")));
    afirmar(r.codigo === 1 && r.saida?.ok === false, `PATCH que falha → sai 1 (${r.codigo})`);
    afirmar(diarioIds(m).includes("b"), "o item ficou no diário");
    rmSync(join(m.falso, "falhar-patch"));
    const r2 = m.ata("--item", m.arquivo("i.json", itemSessao("c")));
    const ids = lerItens(atasDe(m.comentarios())[0].body).map((b) => b.id);
    afirmar(r2.codigo === 0 && ids.join(",") === "a,b,c", `a chamada seguinte publica o pendente do diário (${ids.join(",")})`);
    afirmar(r2.saida?.novos?.join(",") === "b,c", "… e o conta entre os novos");

    // Edição humana de um item já publicado fica até a esteira reenviar aquele id.
    const cs = m.comentarios();
    const ata = atasDe(cs)[0];
    ata.body = ata.body.replace(/\*\*Por quê:\*\* A mudança altera o formato em disco\.(?=\n\*\*Descartado:\*\* Spec curta\.\n\*\*Como fechou:\*\* sem rodada — decidido pela sessão pela regra de especificar · Profundidade\n\*\*Refs:\*\* —\n<!-- \/gm:ata-item -->\n\n<!-- gm:ata-item id=b)/, "**Por quê:** EDITADO PELO HUMANO.");
    writeFileSync(join(m.falso, "comentarios", `${N}.json`), JSON.stringify(cs));
    afirmar(ata.body.includes("EDITADO PELO HUMANO"), "(preparo) o humano editou o item a");
    afirmar(m.ata("--item", m.arquivo("i.json", itemSessao("d"))).codigo === 0, "nova chamada com outro item");
    afirmar(atasDe(m.comentarios())[0].body.includes("EDITADO PELO HUMANO"), "a edição humana do item a foi preservada (o diário não a sobrescreve)");
  }
  {
    // Uma ata publicada logo abaixo do teto; o item novo (~2 400 caracteres) a passa de 60 000.
    const longo = "x".repeat(790);
    const blocos = [];
    let corpo = cabecalho(N);
    for (let k = 1; corpo.length < 58_500; k++) {
      blocos.push(renderizarItem(validarItem({ ...itemSessao(`g${k}`), decisao: longo, porque: longo, descartado: longo }, `${OWNER}/${REPO}`), k));
      corpo = `${cabecalho(N)}\n\n${blocos.join("\n\n")}\n`;
    }
    if (corpo.length > 60_000) blocos.pop(), (corpo = `${cabecalho(N)}\n\n${blocos.join("\n\n")}\n`);
    const m = mundo({ comentarios: [{ id: 30, body: corpo, user: { login: OWNER }, author_association: "OWNER" }] });
    const r = m.ata("--item", m.arquivo("i.json", { ...itemSessao("estoura"), decisao: longo, porque: longo, descartado: longo }));
    afirmar(corpo.length <= 60_000 && r.codigo === 1 && /ata cheia: \d+ caracteres/.test(r.saida?.aviso ?? ""), `> 60 000 → sai 1 com aviso 'ata cheia' (corpo antes: ${corpo.length}; ${r.codigo})`);
    afirmar(!diarioIds(m).includes("estoura"), "o item da ata cheia não entra no diário");
    afirmar(contar(m.chamadas(), "PATCH") === 0, "nada publicado");
  }
  {
    const m = mundo();
    const segredo = m.ata("--item", m.arquivo("i.json", itemSessao("s", { porque: `chave ${"AKIA"}ABCDEFGHIJKLMNOP vazou` })));
    afirmar(segredo.codigo === 1 && /chave-aws/.test(segredo.stderr) && !segredo.stderr.includes("ABCDEFGHIJKLMNOP"), "segredo → sai 1, com o nome da regra, nunca o trecho");
    afirmar(diarioIds(m).length === 0 && m.chamadas().length === 0, "o item com segredo não entra no diário e nada vai ao gh");
    const limpo = m.ata("--item", m.arquivo("i.json", itemSessao("limpo")));
    const ids = lerItens(atasDe(m.comentarios())[0]?.body).map((b) => b.id);
    afirmar(limpo.codigo === 0 && ids.join(",") === "limpo", "segredo não envenena: a chamada seguinte com item limpo sai 0, sem o item ruim");
  }

  // ------------------------------------------------------------------------------------------------
  titulo("R5 · limpeza e identificadores pessoais");
  {
    const sujo = "fecha <!-- gm:ata --> e --> aqui; @login e @-x; outro/coisa#12 e own/repo#3; ![img](https://x.test/a.png) e http://exemplo.test/p e https://github.com/own/repo/pull/1\nsegunda linha";
    const t = limparTexto(sujo, `${OWNER}/${REPO}`);
    afirmar(!t.includes("<!--") && !t.includes("-->") && t.includes("<​!—") && t.includes("—>"), "`<!--` e `-->` viram `<!—` e `—>` (e o `<` ganha U+200B)");
    afirmar(t.includes("@​login") && t.includes("@​-x"), "`@login` ganha U+200B");
    afirmar(t.includes("outro/coisa#​12") && t.includes("own/repo#3"), "referência a outro repo ganha U+200B; a do próprio repo fica");
    afirmar(t.includes("!​[img]") && t.includes("https://​x.test") && t.includes("http://​exemplo.test"), "imagem e URL externa neutralizadas");
    afirmar(t.includes("https://github.com/own/repo/pull/1"), "URL do github.com fica");
    afirmar(!t.includes("\n"), "quebra de linha vira espaço");
    const html = limparTexto('veja <img src="//host.externo/x.png"> e <a href="//host">x</a> e 1 < 2', `${OWNER}/${REPO}`);
    afirmar(!/<[A-Za-z\/]/.test(html) && html.includes("<​img") && html.includes("<​/a>") && html.includes("1 < 2"), "tag HTML crua perde o `<` de abertura (U+200B); `<` solto fica");

    const m = mundo();
    const r = m.ata("--item", m.arquivo("i.json", itemSessao("sujo", { porque: sujo, tema: "<!-- /gm:ata-item -->" })));
    const corpo = atasDe(m.comentarios())[0]?.body ?? "";
    afirmar(r.codigo === 0 && lerItens(corpo).length === 1 && blocosCom5Linhas(corpo), "o item limpo publica e o marcador de dentro do campo não fecha o bloco");
  }
  {
    const casos = [
      ["e-mail", "fale com fulano@exemplo.com.br"],
      ["11 dígitos sem separador", "o número 12345678901"],
      ["11 dígitos com separador", "o número 123.456.789-01"],
      ["15 dígitos", "o número 123456789012345"],
      ["15 dígitos com separador", "o número 1234 5678 9012 345"],
      ["20 dígitos", "o número 12345678901234567890"],
      ["20 dígitos com separador", "o número 1234-5678-9012-3456-7890"],
      ["telefone com DDD", "ligue (11) 98765-4321"],
    ];
    const m = mundo();
    for (const [nome, texto] of casos) {
      const r = m.ata("--item", m.arquivo("i.json", itemSessao("pii", { descartado: texto })));
      afirmar(r.codigo === 1 && !r.stderr.includes(texto.split(" ").at(-1)), `${nome} num campo → sai 1, sem o trecho na saída`);
    }
    afirmar(m.chamadas().length === 0 && diarioIds(m).length === 0, "nada publicado, nada no diário");
    afirmar(escanearAta(`rodada \`${RODADA}\` e spec-feature-a1b2c3d4e555-20261203T101010 e https://github.com/o/r/issues/1#issuecomment-25123456789`, {}).length === 0, "id de rodada e link de comentário do GitHub não são identificador");
    afirmar(escanearAta("veja https://github.com/o/r/pull/12 e https://github.com/o/r/issues/3#issuecomment-25123456789.", {}).length === 0, "PR e comentário do GitHub no fim da frase não são identificador");
    afirmar(escanearAta("https://github.com/o/r?x=12345678901", {}).includes("identificador-11-digitos"), "URL do GitHub com query string passa pelo padrão de 11 dígitos");
    afirmar(escanearAta("https://github.com/o/r/issues/1?e=nome@dominio.com", {}).includes("email"), "e-mail na query de uma URL do GitHub é achado");
  }

  // ------------------------------------------------------------------------------------------------
  titulo("#193 · caminho de máquina: recusa o item novo, rotula o que vem de ata antiga");
  {
    // (a) item novo com caminho do Windows → ErroDePublicacao antes do diário e de qualquer escrita.
    const m = mundo();
    const r = m.ata("--item", m.arquivo("i.json", itemSessao("win", { porque: "o arquivo em C:\\Users\\x\\spec.md" })));
    afirmar(r.codigo === 1 && r.saida?.ok === false && /caminho de máquina no item novo win da ata \(C:\/Users\/\)/.test(r.stderr), `item novo com C:\\Users\\x → sai 1 nomeando o item e o padrão (${r.codigo} ${r.stderr.trim()})`);
    afirmar(!r.stderr.includes("spec.md"), "a mensagem não traz o caminho casado");
    afirmar(diarioIds(m).length === 0, "o diário não ganha linha");
    afirmar(contar(m.chamadas(), "POST") === 0 && contar(m.chamadas(), "PATCH") === 0, "nenhum POST nem PATCH");
  }
  {
    // (b) ata já publicada com caminho e item novo limpo → publica, com o rótulo no lugar do caminho antigo.
    const velho = renderizarItem(validarItem(itemSessao("velho", { porque: "parou em /home/fulano/x/spec.md" }), `${OWNER}/${REPO}`), 1);
    const m = mundo({ comentarios: [{ id: 40, body: `${cabecalho(N)}\n\n${velho}\n`, user: { login: OWNER }, author_association: "OWNER" }] });
    const r = m.ata("--item", m.arquivo("i.json", itemSessao("novo")));
    const corpo = atasDe(m.comentarios())[0]?.body ?? "";
    const ids = lerItens(corpo).map((b) => b.id);
    afirmar(r.codigo === 0 && ids.join(",") === "velho,novo", `publica com o item antigo e o novo (${r.codigo} ${ids.join(",")} ${r.stderr.trim()})`);
    afirmar(corpo.includes("parou em ‹caminho local›") && !corpo.includes("/home/"), "o corpo enviado traz ‹caminho local› e nenhum /home/");
    afirmar(contar(m.chamadas(), "PATCH") === 1, "a ata foi editada no lugar (um PATCH)");
  }

  // ------------------------------------------------------------------------------------------------
  titulo("Pin, formato e card");
  {
    const m = mundo();
    writeFileSync(join(m.falso, "falhar-pin"), "");
    const r = m.ata("--item", m.arquivo("i.json", itemSessao("a")));
    afirmar(r.codigo === 0 && r.saida?.fixado === false && /não consegui fixar/.test(r.saida?.aviso ?? ""), "falha ao fixar → fixado: false, aviso, sai 0");
    afirmar(atasDe(m.comentarios()).length === 1, "a ata existe mesmo sem pino");
  }
  {
    const m = mundo();
    const usos = [
      ["id fora do formato", itemSessao("id com espaço")],
      ["sessao com votos", itemSessao("a", { votos: [{ papel: "produto", voto: "aprova" }] })],
      ["sessao sem regra", itemSessao("a", { regra: undefined })],
      ["consenso sem votos", itemSessao("a", { fechamento: "consenso" })],
      ["fechamento desconhecido", itemSessao("a", { fechamento: "talvez" })],
      ["etapa desconhecida", itemSessao("a", { etapa: "deploy" })],
      ["data fora do formato", itemSessao("a", { data: "03/12/2026" })],
    ];
    for (const [nome, item] of usos) afirmar(m.ata("--item", m.arquivo("i.json", item)).codigo === 2, `${nome} → 2`);
    afirmar(m.ata("--item", join(m.raiz, "nao-existe.json")).codigo === 2, "arquivo ilegível → 2");
    afirmar(m.ata("--item", m.arquivo("ruim.json", "{nao é json")).codigo === 2, "arquivo que não é JSON → 2");
    const rc = spawnSync(process.execPath, [ATA, "--card", "repo#7", "--item", m.arquivo("i.json", itemSessao("a")), "--cwd", m.repo], { encoding: "utf8", env: m.env });
    afirmar(rc.status === 2, "card fora do formato <owner>/<repo>#<n> → 2");
    afirmar(m.ata("--relato", m.arquivo("r.json", relato({ card: "own/repo#8", decisoes: [] }))).codigo === 2, "relato de outro card → 2");
    afirmar(m.ata("--relato", m.arquivo("r.json", { versao: 2 })).codigo === 2, "relato fora da versão 1 → 2");
    afirmar(m.chamadas().length === 0 && diarioIds(m).length === 0, "nenhum uso ruim chega ao gh ou ao diário");
    const cortado = validarItem(itemSessao("a", { tema: "t".repeat(300), porque: "p".repeat(900) }), `${OWNER}/${REPO}`);
    afirmar(Array.from(cortado.tema).length === 120 && cortado.tema.endsWith("…") && Array.from(cortado.porque).length === 800, "campo acima do teto é cortado com `…`, não é erro");
  }
  {
    afirmar(lerPaginas('[{"id":1}][{"id":2}]').map((c) => c.id).join(",") === "1,2", "lerPaginas junta as páginas do --paginate");
    const corpo = renderizar({ numero: N, blocos: [{ id: "b", k: 2, bloco: "<!-- gm:ata-item id=b k=2 -->\nB\n<!-- /gm:ata-item -->" }, { id: "a", k: 1, bloco: "<!-- gm:ata-item id=a k=1 -->\nA\n<!-- /gm:ata-item -->" }], decisoesAntes: 1 });
    afirmar(corpo.indexOf("id=a") < corpo.indexOf("id=b") && corpo.includes("Antes desta ata, 1 decisão foi publicada neste card como comentário `gm:decisao`"), "renderizar ordena por k e escreve a linha 'Antes desta ata'");
  }
} finally {
  for (const d of tmps) rmSync(d, { recursive: true, force: true });
}

console.log(falhas === 0 ? "\nata-teste: tudo ok" : `\nata-teste: ${falhas} falha(s)`);
process.exit(falhas === 0 ? 0 : 1);
