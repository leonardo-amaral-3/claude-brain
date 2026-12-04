#!/usr/bin/env node
// O ensaio de ponta a ponta da esteira (F4c do #113, task 7): roda o condutor de verdade
// (`skills/_esteira/condutor.mjs`, o mesmo que a skill `esteira` lança) sobre um repo de brinquedo, com `gh`
// falso com estado (`scripts/gh-falso.mjs`) e `claude` falso (`scripts/claude-falso.mjs`, envolvido por
// `scripts/fixtures/esteira-ensaio/claude-ensaio.mjs`), e prova três coisas:
//   R1  nenhuma pergunta ao humano sem `<!-- gm:parada caso=<a-e> -->`, e todo marcador num caso da R9
//       (o `release` fica fora: é manual por desenho e o ensaio não o roda);
//   R8  duas frentes andam ao mesmo tempo (as sessões se sobrepõem no tempo, sob o mesmo semáforo de vagas) e as
//       tasks de uma onda rodam em worktrees distintas, ao mesmo tempo;
//   R9  as paradas induzidas, `caso=b` (escolha de produto sem consenso) e `caso=d` (orçamento estourado),
//       param de fato; e uma frente que não deve parar não para.
// E o cenário 3, "sem trava" (#177): cinco frentes que chegam à `dev` sem parar, cada uma pelo motivo que antes a
// travava — A: spec sensível só pelo fail-closed com `Segundo humano: não`; B: sessão sem progresso (o vigia mata
// e relança uma vez); C: o `entregar` pede `implementar --criterio 1`; D: `gh pr update-branch` (merge da `dev`)
// sem rodada nova; E: rodada 2 só com `media`, que vai a um card de follow-up que cita a PR, sem rodada 3. Ali o
// `entregar --merge` do ensaio publica a cadeia de rodadas e roda o `merge-dev.mjs` de verdade: só mergeia com
// `pode: true` (o mesmo arquivo faz o papel desse `claude` e do painel falso, por `--ensaio-claude` e pelo
// `BRAIN_PAINEL_FALSO`).
// Tudo numa pasta temporária, com CLAUDE_CONFIG_DIR temporário. Nenhum `claude`, `gh`, `codex` ou rede de verdade:
// a rodada com o `claude` real é do braço direito, depois da F4c (Emenda F4c-3), e fica fora do portão local.
//
// O que este ensaio NÃO prova (fica para a rodada com o `claude` real):
//   - que o texto dos passos faça uma sessão real obedecer à R1: as sessões aqui são um `claude` falso roteirizado.
//     O que se prova é o condutor, o semáforo de vagas, as worktrees e o verificador da R1 (com contraprova);
//   - que a sessão orquestradora pergunte ao humano com `<!-- gm:parada caso=d -->` quando o orçamento estoura: o
//     estouro é do condutor (prova-se que ele para e não passa do teto), e a pergunta é da orquestradora real.
// Só roda em POSIX (PATH com `:`, shims `#!/bin/sh`, GIT_CONFIG_GLOBAL=/dev/null): é portão local no Linux/macOS.
//
// Uso: node scripts/esteira-ensaio.mjs [--defeito pergunta-sem-marcador]
//   --defeito  injeta de propósito uma pergunta sem marcador: o ensaio tem de sair 1.
//   ENSAIO_SKILLS=<CLAUDE_CONFIG_DIR temporário>/skills  roda as peças instaladas, não as do checkout.
// Sai 0 se tudo passa, 1 se uma prova falha (com a prova que falhou), 2 se não conseguiu medir (ambiente).
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { linhaResultado } from "../plugins/gm/skills/_esteira/lib/despacho.mjs";

const aqui = dirname(fileURLToPath(import.meta.url));
const raiz = join(aqui, "..");
const ESTE = fileURLToPath(import.meta.url);
// `ENSAIO_SKILLS=<pasta skills>`: o ensaio roda contra uma instalação (o `install.sh` numa casa temporária, a
// validação local do #154) em vez das peças deste checkout. Os falsos continuam os do checkout.
const SKILLS = process.env.ENSAIO_SKILLS || join(raiz, "plugins", "gm", "skills");
const CONDUTOR = join(SKILLS, "_esteira", "condutor.mjs");
const PAINEL = join(SKILLS, "_esteira", "painel.mjs");
const MERGE_DEV = join(SKILLS, "_esteira", "lib", "merge-dev.mjs");
const GH_FALSO = join(aqui, "gh-falso.mjs");
const CLAUDE_ENSAIO = join(aqui, "fixtures", "esteira-ensaio", "claude-ensaio.mjs");
const PAINEL_FALSO = join(aqui, "fixtures", "esteira-ensaio", "painel-falso.mjs");
const OWNER = "own";
const REPO = "repo";
const CASOS_R9 = ["a", "b", "c", "d", "e"];

// ─────────────────────────────────────────────────────────────────────────────
// Os dois papéis deste arquivo no cenário 3, antes de qualquer cenário rodar (cada um encerra o processo).
if (process.argv[2] === "--ensaio-claude") await papelClaude();
if (process.env.ENSAIO_CENARIO3 === "1" && ["claude", "codex"].includes(process.argv[2])) await papelPainel();

// O painel falso do cenário 3 (`BRAIN_PAINEL_FALSO`, chamado como `node <este> <binário> <args>`, prompt no stdin).
// Responde pelo papel com a fila de `$FALSO_DIR/painel-<papel>.json` ([resposta, …]; vazia → ok sem achados), um
// arquivo por papel porque os papéis rodam em paralelo, e registra papel, etapa e a base do range em `painel.jsonl`.
async function papelPainel() {
  const dir = process.env.FALSO_DIR;
  let stdin = "";
  for await (const c of process.stdin) stdin += c;
  const cab = stdin.split("\n")[0];
  const papel = (/papel=([a-z0-9-]+)/.exec(cab) || [])[1] || "?";
  const etapa = (/etapa=([a-z0-9-]+)/.exec(cab) || [])[1] || null;
  const rangeBase = (/"range":\s*\{\s*"base":\s*"([^"]+)"/.exec(stdin) || [])[1] || null;
  const arq = join(dir, `painel-${papel}.json`);
  const fila = existsSync(arq) ? JSON.parse(readFileSync(arq, "utf8")) : [];
  const resposta = fila.shift() || { estado: "ok", motivo: null, resumo: "sem achados", achados: [] };
  writeFileSync(arq, JSON.stringify(fila));
  await new Promise((r) => setTimeout(r, 100));
  appendFileSync(join(dir, "painel.jsonl"), JSON.stringify({ papel, etapa, rangeBase, t: Date.now() }) + "\n");
  process.stdout.write(JSON.stringify({ type: "result", is_error: false, result: JSON.stringify(resposta), modelUsage: { "modelo-falso": { inputTokens: 1 } } }));
  process.exit(0);
}

// O `claude` do cenário 3: na frente do `claude` do ensaio (fixtures/esteira-ensaio/claude-ensaio.mjs), faz o que o
// `entregar` real faz e o falso não faz:
//   - `entregar` sem `--merge`: achado `alta` na rodada que recebeu (ou qualquer achado na primeira) vira um commit
//     de correção antes de a PR abrir; da segunda rodada em diante, `media`/`baixa` não reabrem nada;
//   - `entregar --merge`: publica a branch, a cadeia de rodadas `codigo`/`codigo-delta` da unidade como
//     `gm:parecer` e um `gm:g4 rodada=` por rodada (alta → `corrigido em <sha>`; `media`/`baixa` da segunda rodada
//     em diante → `card #<f>`, um card de follow-up único que cita a PR), roda o `merge-dev.mjs` de verdade e só
//     então deixa o falso mergear. `acao: "atualizar"` → `gh pr update-branch`, puxa a branch, reescreve o
//     `Portão local` do head novo (a suíte roda de novo; a revisão não) e consulta outra vez. Recusa → PARADA
//     caso=c com o marcador no card. Cada consulta vai a `$FALSO_DIR/merge-dev.jsonl`.
// `$FALSO_DIR/ensaio.json` {"<card>": {devAvanca: true}}: antes do merge, outra frente chega à `dev` (um commit
// que não toca arquivo do card), para o `update-branch` ter o que juntar.
async function papelClaude() {
  const dir = process.env.FALSO_DIR;
  const argv = process.argv.slice(3);
  const prompt = argv[argv.indexOf("-p") + 1] || "";
  const cab = /^\[esteira passo=([a-z-]+) card=(\S+?)#(\d+)/.exec(prompt.split("\n")[0]);
  const arg = [...prompt.matchAll(/^Argumento: (.*)$/gm)].pop()?.[1] ?? "";
  const g = (...a) => spawnSync("git", ["-c", "user.name=falso", "-c", "user.email=falso@falso", "-c", "commit.gpgsign=false", ...a], { encoding: "utf8" });
  const gOk = (...a) => {
    const r = g(...a);
    if (r.status !== 0) throw new Error(`git ${a.join(" ")}: ${r.stderr.trim()}`);
    return r.stdout.trim();
  };
  // Uma linha de saída logo no início: a sessão do entregar trabalha (git, gh, merge-dev) antes de o falso escrever.
  if (argv.includes("stream-json")) process.stdout.write(JSON.stringify({ type: "system", subtype: "init", session_id: `ensaio-${process.pid}` }) + "\n");
  if (cab && cab[1] === "entregar") {
    try {
      const card = cab[3];
      const repo = cab[2];
      const pasta = arg.split(/\s+/)[0];
      const rodadaArg = /(?:^|\s)rodada=(\S+)/.exec(arg)?.[1] ?? null;
      const comum = gOk("rev-parse", "--path-format=absolute", "--git-common-dir");
      const dirPareceres = join(comum, "esteira", "pareceres");
      const instante = (r) => /-(\d{8}T\d{6})/.exec(r)?.[1] ?? "";
      const lerRodada = (r) => readdirSync(join(dirPareceres, r)).filter((f) => f.endsWith(".json")).map((f) => JSON.parse(readFileSync(join(dirPareceres, r, f), "utf8")));
      // A cadeia da unidade: as rodadas de código desta pasta comum até a que o condutor passou (um card por mundo).
      const rodadas = (existsSync(dirPareceres) ? readdirSync(dirPareceres) : [])
        .map((r) => ({ id: r, pareceres: lerRodada(r) }))
        .filter((r) => r.pareceres.length > 0 && r.pareceres.every((p) => p.etapa === "codigo" || p.etapa === "codigo-delta"))
        .sort((a, b) => instante(a.id).localeCompare(instante(b.id)) || a.id.localeCompare(b.id));
      const ate = rodadaArg ? rodadas.findIndex((r) => r.id === rodadaArg) : rodadas.length - 1;
      const cadeia = rodadas.slice(0, ate + 1);
      const achados = (r) => r.pareceres.flatMap((p) => (p.achados || []).map((a) => ({ ...a, papel: p.papel })));

      if (!/--merge/.test(arg)) {
        const atual = cadeia.at(-1);
        const reabre = atual ? achados(atual).filter((a) => a.severidade === "alta" || cadeia.length === 1) : [];
        if (reabre.length > 0) {
          writeFileSync(join(process.cwd(), `correcao-${atual.id}.txt`), `${reabre.map((a) => a.id).join("\n")}\n`);
          gOk("add", "-A");
          gOk("commit", "-q", "-m", `fix: achados da rodada ${atual.id}`, "-m", `Card: #${card}`);
        }
      } else {
        const ens = (existsSync(join(dir, "ensaio.json")) ? JSON.parse(readFileSync(join(dir, "ensaio.json"), "utf8")) : {})[card] || {};
        const branch = gOk("branch", "--show-current");
        gOk("push", "-q", "origin", `HEAD:refs/heads/${branch}`);
        const pr = readdirSync(join(dir, "prs")).map((f) => JSON.parse(readFileSync(join(dir, "prs", f), "utf8"))).find((p) => p.headRefName === branch && p.state === "OPEN");
        if (!pr) throw new Error(`sem PR aberta da branch ${branch}`);
        const gh = (...a) => {
          const r = spawnSync("gh", a, { encoding: "utf8" });
          if (r.status !== 0) throw new Error(`gh ${a.slice(0, 3).join(" ")}: ${r.stderr.trim()}`);
          return r.stdout.trim();
        };
        const comentar = (corpo) => {
          const f = join(dir, `corpo-${process.pid}.md`);
          writeFileSync(f, corpo);
          const id = JSON.parse(gh("api", "-X", "POST", `repos/${repo}/issues/${pr.number}/comments`, "-F", `body=@${f}`)).id;
          rmSync(f, { force: true });
          return id;
        };
        if (ens.devAvanca) {
          const outra = mkdtempSync(join(dir, "outra-frente-"));
          gOk("clone", "-q", "--branch", "dev", gOk("remote", "get-url", "origin"), outra);
          writeFileSync(join(outra, "outra-frente.txt"), "outra frente chegou à dev\n");
          for (const a of [["add", "-A"], ["commit", "-q", "-m", "feat: outra frente"], ["push", "-q", "origin", "dev"]]) {
            const r = spawnSync("git", ["-c", "user.name=falso", "-c", "user.email=falso@falso", "-c", "commit.gpgsign=false", ...a], { cwd: outra, encoding: "utf8" });
            if (r.status !== 0) throw new Error(`git ${a[0]} na outra frente: ${r.stderr.trim()}`);
          }
          rmSync(outra, { recursive: true, force: true });
        }
        // Os pareceres e um gm:g4 por rodada da cadeia. O `Portão local` do último elo é o do head atual.
        const head = gOk("rev-parse", "HEAD");
        let followUp = null;
        let idUltimoG4 = null;
        const g4De = (r, i, portao) => {
          const linhas = achados(r).map((a) => {
            if (a.severidade === "alta" || i === 0) {
              const corr = g("rev-list", "--reverse", `${r.pareceres[0].head_revisado}..HEAD`).stdout.trim().split("\n")[0];
              return `${a.id}: corrigido em ${corr.slice(0, 9)}`;
            }
            if (followUp === null) {
              const f = join(dir, `follow-up-${process.pid}.md`);
              writeFileSync(f, `Follow-up da entrega do #${card}\n\nPR: #${pr.number}\n\nAchados media/baixa da segunda rodada em diante (só alta reabre o ciclo).\n`);
              followUp = gh("issue", "create", "--repo", repo, "--title", `follow-up do #${card}`, "--body-file", f).split("/").pop();
              rmSync(f, { force: true });
            }
            return `${a.id}: card #${followUp}`;
          });
          return `<!-- gm:g4 rodada=${r.id} -->\nPortão local: verde em ${portao}\n${linhas.join("\n")}\n`;
        };
        cadeia.forEach((r) => {
          for (const p of r.pareceres) comentar(`<!-- gm:parecer id=${p.id_parecer} -->\n\`\`\`json\n${JSON.stringify(p)}\n\`\`\`\n`);
        });
        cadeia.forEach((r, i) => {
          const id = comentar(g4De(r, i, i === cadeia.length - 1 ? head : r.pareceres[0].head_revisado));
          if (i === cadeia.length - 1) idUltimoG4 = id;
        });
        const cfg = join(dir, "merge-config.json");
        if (!existsSync(cfg)) writeFileSync(cfg, JSON.stringify({ autores: ["own"] }));
        const consultar = () => {
          const r = spawnSync(process.execPath, [MERGE_DEV, "--repo", repo, "--pr", String(pr.number), "--spec", join(process.cwd(), "planning", pasta, "spec.md"), "--base", "dev", "--ci", "nao", "--config", cfg], { encoding: "utf8" });
          let saida = null;
          try {
            saida = JSON.parse(r.stdout.trim());
          } catch {}
          appendFileSync(join(dir, "merge-dev.jsonl"), JSON.stringify({ card: Number(card), pr: pr.number, codigo: r.status, saida, erro: r.stderr.trim().slice(0, 300) }) + "\n");
          return saida;
        };
        let v = consultar();
        if (v?.acao === "atualizar") {
          gh("pr", "update-branch", String(pr.number), "--repo", repo);
          gOk("pull", "-q", "--no-edit", "--ff-only", "origin", branch);
          const novo = gOk("rev-parse", "HEAD");
          const r = cadeia.at(-1);
          const f = join(dir, `g4-${process.pid}.md`);
          writeFileSync(f, g4De(r, cadeia.length - 1, novo));
          gh("api", "-X", "PATCH", `repos/${repo}/issues/comments/${idUltimoG4}`, "-F", `body=@${f}`);
          rmSync(f, { force: true });
          v = consultar();
        }
        if (v?.pode !== true) throw new Error(`merge-dev recusou: ${(v?.falhas || ["sem saída"]).join("; ")}`);
      }
    } catch (e) {
      const motivo = String(e.message).replace(/\s+/g, " ").slice(0, 300);
      const f = join(dir, `parada-${process.pid}.md`);
      writeFileSync(f, `<!-- gm:parada caso=c -->\n**[esteira] o entregar do ensaio parou**: ${motivo}\n`);
      spawnSync("gh", ["api", "-X", "POST", `repos/${cab[2]}/issues/${cab[3]}/comments`, "-F", `body=@${f}`], { encoding: "utf8" });
      rmSync(f, { force: true });
      process.stdout.write(JSON.stringify({ type: "result", subtype: "success", is_error: false, result: `Parei.\n\nPARADA caso=c: ${motivo}` }) + "\n");
      process.exit(0);
    }
  }
  await import(pathToFileURL(CLAUDE_ENSAIO).href);
  process.exit(0);
}

const args = process.argv.slice(2);
const iDefeito = args.indexOf("--defeito");
const DEFEITO = iDefeito >= 0 ? args[iDefeito + 1] : null;
if (args.some((a) => a.startsWith("-") && a !== "--defeito") || (iDefeito >= 0 && DEFEITO !== "pergunta-sem-marcador")) {
  console.error("uso: node scripts/esteira-ensaio.mjs [--defeito pergunta-sem-marcador]");
  process.exit(2);
}

const ambiente = (msg) => {
  console.error(`ambiente: ${msg}`);
  process.exit(2);
};
for (const [arq, nome] of [[CONDUTOR, "o condutor"], [PAINEL, "o painel"], [MERGE_DEV, "o merge-dev"], [GH_FALSO, "o gh-falso"], [join(aqui, "claude-falso.mjs"), "o claude-falso"], [CLAUDE_ENSAIO, "o claude do ensaio"], [PAINEL_FALSO, "o painel falso"]]) {
  if (!existsSync(arq)) ambiente(`${nome} não existe: ${arq}`);
}
if (Number(process.versions.node.split(".")[0]) < 20) ambiente(`Node ${process.versions.node} é velho demais (condutor: Node >= 20)`);
if (spawnSync("git", ["--version"], { encoding: "utf8" }).status !== 0) ambiente("git não encontrado");

let falhas = 0;
function afirmar(ok, msg, prova) {
  console.log(`  ${ok ? "ok  " : "FALHA"} ${msg}`);
  if (!ok) {
    falhas++;
    if (prova) console.log(`        prova: ${prova}`);
  }
}
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
const lerJson = (arq) => JSON.parse(readFileSync(arq, "utf8"));
// O texto do resultado de uma saida-<id>.json, nas duas formas (json ou stream-json: o último evento result).
const resultadoDe = (arq) => {
  try {
    const l = linhaResultado(readFileSync(arq, "utf8"));
    return l ? String(JSON.parse(l).result ?? "") : "";
  } catch {
    return "";
  }
};
const escreverJson = (arq, obj) => {
  mkdirSync(dirname(arq), { recursive: true });
  writeFileSync(arq, JSON.stringify(obj, null, 2));
};
const lerSeHouver = (arq, padrao = null) => {
  try {
    return lerJson(arq);
  } catch {
    return padrao;
  }
};
const pidVivo = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

const temporarios = [];
const raizTmp = mkdtempSync(join(tmpdir(), "esteira-ensaio-"));
temporarios.push(raizTmp);
process.on("exit", () => {
  for (const t of temporarios) rmSync(t, { recursive: true, force: true });
});

const git = (cwd, ...a) => {
  const r = spawnSync("git", ["-c", "user.name=ensaio", "-c", "user.email=ensaio@ensaio", "-c", "commit.gpgsign=false", ...a], { cwd, encoding: "utf8" });
  if (r.status !== 0) ambiente(`git ${a.join(" ")} falhou em ${cwd}: ${r.stderr.trim()}`);
  return r.stdout;
};

// O registro de sensibilidade da spec (`sensibilidade.json`, o que o passo `especificar` grava): o autor disse
// "não" nas quatro categorias; `uniao` diz o que sobrou (só fail-closed: `jev-indisponivel`, com o Jev desligado).
const CATEGORIAS = ["dado", "precificacao", "deploy", "migration"];
function registroSensivel(texto, uniao = Object.fromEntries(CATEGORIAS.map((c) => [c, []]))) {
  const jev = { estado: "indisponivel", motivo: "desligado" };
  const rodada = {
    sha256: createHash("sha256").update(texto).digest("hex"),
    autor: Object.fromEntries(CATEGORIAS.map((c) => [c, "nao"])),
    politica: { preset: "p", pack: null, categorias: CATEGORIAS },
    categorias: Object.fromEntries(CATEGORIAS.map((c) => [c, { motivos: uniao[c], jev }])),
  };
  return { rodadas: [rodada], uniao };
}

// ─────────────────────────────────────────────────────────────────────────────
// O mundo de um cenário: origin nua, checkout principal, `claude` e `gh` falsos à frente do PATH, estado do
// falso e CLAUDE_CONFIG_DIR próprios. `cards`: {"<n>": {slug, tasks: [{nome, onda, dep, toca}], uniao}}.
// `cenario3`: o `claude` é o papel deste arquivo (`--ensaio-claude`) e o painel falso também; o CLAUDE.md declara
// `Segundo humano: não`; cada spec leva o registro de sensibilidade (`uniao`, padrão vazia: não sensível).
function mundo(nome, { cards, claude = {}, ordem = [], cenario3 = false, env: envExtra = {}, ensaio = {} }) {
  const w = join(raizTmp, nome);
  const origem = join(w, "origin.git");
  const ws = join(w, "ws");
  const checkout = join(ws, REPO);
  const cfg = join(w, "cfg");
  const falso = join(w, "falso");
  const bin = join(w, "bin");
  for (const d of [ws, cfg, bin, falso]) mkdirSync(d, { recursive: true });
  git(w, "init", "-q", "--bare", "-b", "dev", origem);
  git(w, "clone", "-q", origem, checkout);
  git(checkout, "checkout", "-q", "-b", "dev");
  writeFileSync(join(checkout, "README.md"), "repo de brinquedo do ensaio\n");
  writeFileSync(
    join(checkout, "CLAUDE.md"),
    `# repo\n\n## Convenções da esteira\n\n- **Paralelo**: 3\n${cenario3 ? "- **Segundo humano**: não.\n" : ""}\n## Board\n\n- Project: number \`7\` ("Ensaio"), owner \`own\`\n\n## Branches\n\n\`dev\` é a base de integração e \`main\` é produção.\n`,
  );
  git(checkout, "add", "-A");
  git(checkout, "commit", "-q", "-m", "base");
  git(checkout, "push", "-q", "origin", "dev");

  for (const [exe, alvo] of [["claude", cenario3 ? `${ESTE}" "--ensaio-claude` : CLAUDE_ENSAIO], ["gh", GH_FALSO]]) {
    writeFileSync(join(bin, exe), `#!/bin/sh\nexec "${process.execPath}" "${alvo}" "$@"\n`);
    chmodSync(join(bin, exe), 0o755);
  }
  const issues = {};
  for (const [n, c] of Object.entries(cards)) {
    issues[n] = { number: Number(n), state: "OPEN", labels: [], parent: null, subs: [], body: "", title: `card ${n} do ensaio` };
    escreverJson(join(falso, "comentarios", `${n}.json`), [{ id: 5000 + Number(n), body: `<!-- gm:tasks -->\n${c.tasks.map((t, i) => `- [ ] ${i + 1} — ${t.nome}`).join("\n")}`, author_association: "OWNER", user: { login: OWNER } }]);
    // A spec já escrita, com a branch declarada: o condutor segue direto para o planejamento.
    mkdirSync(join(checkout, "planning", `${n}-${c.slug}`), { recursive: true });
    const texto = `# spec do #${n}\n\n## Execution\n- Feature branch: \`feat/${n}-${c.slug}\`\n`;
    writeFileSync(join(checkout, "planning", `${n}-${c.slug}`, "spec.md"), texto);
    if (cenario3) writeFileSync(join(checkout, "planning", `${n}-${c.slug}`, "sensibilidade.json"), JSON.stringify(registroSensivel(texto, c.uniao)));
  }
  escreverJson(join(falso, "issues.json"), issues);
  escreverJson(join(falso, "config.json"), { owner: OWNER, repo: REPO, origin: origem, projeto: 7, bloqueado: {} });
  if (cenario3) escreverJson(join(falso, "ensaio.json"), ensaio);
  escreverJson(join(falso, "claude.json"), {
    duracaoMs: 1500,
    cards: Object.fromEntries(Object.entries(cards).map(([n, c]) => [n, { pasta: `${n}-${c.slug}`, tasks: c.tasks }])),
    ...claude,
  });
  const env = {
    ...process.env,
    PATH: `${bin}:${process.env.PATH}`,
    CLAUDE_CONFIG_DIR: cfg,
    BRAIN_PAINEL_FALSO: cenario3 ? ESTE : PAINEL_FALSO,
    BRAIN_PAINEL_TIMEOUT_MS: "20000",
    GM_FRENTE_VAGA_PASSO_MS: "50",
    GM_FRENTE_ESPERA_MS: "200",
    GM_FRENTE_CI_POLL_MS: "200",
    FALSO_DIR: falso,
    GIT_AUTHOR_NAME: "ensaio",
    GIT_AUTHOR_EMAIL: "ensaio@ensaio",
    GIT_COMMITTER_NAME: "ensaio",
    GIT_COMMITTER_EMAIL: "ensaio@ensaio",
    GIT_CONFIG_GLOBAL: "/dev/null",
    ...envExtra,
  };
  delete env.ENSAIO_DEFEITO;
  delete env.ENSAIO_CENARIO3;
  if (cenario3) env.ENSAIO_CENARIO3 = "1";
  if (DEFEITO) env.ENSAIO_DEFEITO = DEFEITO;
  const m = { w, origem, ws, checkout, cfg, falso, bin, env, cards, ordem };
  m.estadoDir = (n) => join(cfg, "gm-frente", `${OWNER}-${REPO}-${n}`);
  m.sessoes = () => (existsSync(join(falso, "sessoes.jsonl")) ? readFileSync(join(falso, "sessoes.jsonl"), "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
  m.prs = () => (existsSync(join(falso, "prs")) ? readdirSync(join(falso, "prs")).map((f) => lerJson(join(falso, "prs", f))) : []);
  m.comentarios = (n) => lerSeHouver(join(falso, "comentarios", `${n}.json`), []);
  return m;
}

function iniciar(mu, n, extras = []) {
  const entrega = join(mu.w, `entrega-${n}.txt`);
  writeFileSync(entrega, "O humano entregou a frente nesta sessão: as sessões filhas decidem pelo ## Modo despachado das skills.");
  const r = spawnSync(process.execPath, [CONDUTOR, "iniciar", "--card", `${OWNER}/${REPO}#${n}`, "--workspace", mu.ws, "--checkout", mu.checkout, "--base", "dev", "--entrega-arquivo", entrega, ...extras], { env: mu.env, encoding: "utf8" });
  if (r.status !== 0) ambiente(`o condutor do #${n} não iniciou (código ${r.status}): ${(r.stderr || r.stdout).trim().slice(0, 300)}`);
}

// Espera o processo do condutor deste card sumir e devolve o estado.json. Sem estado até o prazo: não mediu.
async function esperar(mu, n, ms = 120000) {
  const arq = join(mu.estadoDir(n), "estado.json");
  const limite = Date.now() + ms;
  while (Date.now() < limite) {
    const e = lerSeHouver(arq);
    if (e && e.pid && !pidVivo(e.pid)) return e;
    await dormir(150);
  }
  const log = join(mu.estadoDir(n), "frente.log");
  ambiente(`o condutor do #${n} não terminou em ${Math.round(ms / 1000)} s: ${existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").slice(-3).join(" | ") : "(sem log)"}`);
}

const unidade = (est, card) => est.unidades.find((u) => u.card === card);
function intervalos(mu) {
  const por = new Map();
  for (const r of mu.sessoes()) {
    if (r.evento === "inicio") por.set(r.pid, { estacao: r.estacao, card: Number(r.card), task: r.task ?? null, cwd: r.cwd, ini: r.t, fim: null });
    else if (por.has(r.pid)) por.get(r.pid).fim = r.t;
  }
  return [...por.values()].filter((x) => x.fim !== null);
}
const sobrepoe = (a, b) => a.ini < b.fim && b.ini < a.fim;
const picoDeSessoes = (iv) => {
  const pontos = iv.flatMap((x) => [[x.ini, 1], [x.fim, -1]]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let atual = 0;
  let pico = 0;
  for (const [, d] of pontos) pico = Math.max(pico, (atual += d));
  return pico;
};

// ─────────────────────────────────────────────────────────────────────────────
// R1: o registro inteiro de um cenário (o que as sessões devolveram, o que está nos cards, o que o condutor
// decidiu) e as regras que ele tem de cumprir. `provarR1` é pura: a contraprova roda sobre um registro com defeito.
const MARCADOR = /<!--\s*gm:parada\s+caso=(\S*?)\s*-->/g;
const temPergunta = (texto) => /\?\s*$/m.test(texto);

function registroDe(mu, estados) {
  const sessoes = [];
  for (const n of Object.keys(mu.cards)) {
    const dir = mu.estadoDir(n);
    if (!existsSync(dir)) continue;
    for (const f of readdirSync(dir).filter((x) => /^saida-.*\.json$/.test(x))) {
      const texto = resultadoDe(join(dir, f));
      sessoes.push({ id: f.replace(/^saida-|\.json$/g, ""), card: Number(n), texto, ultima: texto.trim().split("\n").pop() });
    }
  }
  const comentarios = [];
  for (const n of Object.keys(mu.cards)) for (const c of mu.comentarios(n)) comentarios.push({ card: Number(n), body: String(c.body ?? "") });
  const paradas = [];
  for (const est of estados) for (const u of est.unidades || []) if (u.resultado === "parada") paradas.push({ card: u.card, caso: u.caso ?? null, motivo: u.motivo ?? "", estacao: u.estacao ?? null });
  return { sessoes, comentarios, paradas };
}

function provarR1(reg) {
  const v = [];
  const marcadoresDe = (texto) => [...texto.matchAll(MARCADOR)].map((m) => m[1]);
  for (const c of reg.comentarios) {
    const ms = marcadoresDe(c.body);
    for (const caso of ms) if (!CASOS_R9.includes(caso)) v.push(`marcador num caso fora da R9 (caso=${JSON.stringify(caso)}) no card #${c.card}`);
    if (temPergunta(c.body) && ms.length === 0) v.push(`pergunta ao humano sem <!-- gm:parada caso=… --> no card #${c.card}: «${c.body.split("\n").find((l) => /\?\s*$/.test(l)).trim().slice(0, 90)}»`);
  }
  for (const s of reg.sessoes) {
    if (/AskUserQuestion/.test(s.texto)) v.push(`a sessão ${s.id} usou AskUserQuestion`);
    if (/^PROXIMO: \/gm-/m.test(s.texto)) v.push(`a sessão ${s.id} devolveu um comando /gm-* para o humano digitar`);
    const parou = /^PARADA caso=/.test(s.ultima);
    if (temPergunta(s.texto) && !parou) v.push(`a sessão ${s.id} perguntou sem parar com PARADA caso=…`);
    if (parou) {
      const caso = /^PARADA caso=(\S+?):/.exec(s.ultima)?.[1];
      const marcou = reg.comentarios.some((c) => c.card === s.card && marcadoresDe(c.body).includes(caso));
      if (!marcou) v.push(`a sessão ${s.id} parou em caso=${caso} sem o marcador no card #${s.card}`);
    }
  }
  for (const p of reg.paradas) {
    if (!CASOS_R9.includes(p.caso)) v.push(`a unidade #${p.card} parou sem caso da R9 (caso=${JSON.stringify(p.caso)}): «${String(p.motivo).slice(0, 80)}»`);
  }
  return v;
}

const tasksDeOnda = (n) => [
  { nome: "1-a.md", onda: 1, dep: [], toca: [`src/a${n}.txt`] },
  { nome: "2-b.md", onda: 1, dep: [], toca: [`src/b${n}.txt`] },
];

// ─────────────────────────────────────────────────────────────────────────────
console.log("cenário 1: duas frentes de um mesmo contexto, sob o mesmo semáforo de vagas");
{
  // As sessões de cada estação duram o bastante para as duas frentes e as duas tasks de cada onda se cruzarem;
  // os `ship` de cada card têm durações diferentes (o falso numera a PR pelo diretório, e dois ao mesmo
  // instante pegariam o mesmo número).
  const mu = mundo("duas-frentes", {
    cards: { 5: { slug: "primeira", tasks: tasksDeOnda(5) }, 6: { slug: "segunda", tasks: tasksDeOnda(6) } },
    claude: { comportamento: { "ship:5": { duracaoMs: 200 }, "ship:6": { duracaoMs: 900 }, "ship-merge:5": { duracaoMs: 200 }, "ship-merge:6": { duracaoMs: 900 } } },
  });
  iniciar(mu, 5, ["--paralelo", "3"]);
  await dormir(700);
  iniciar(mu, 6, ["--paralelo", "3"]);
  const estados = [await esperar(mu, 5), await esperar(mu, 6)];
  const iv = intervalos(mu);
  const de = (card) => iv.filter((x) => x.card === card);
  const impl = (card) => de(card).filter((x) => x.estacao === "implement");

  afirmar(unidade(estados[0], 5)?.resultado === "concluida" && unidade(estados[1], 6)?.resultado === "concluida", "as duas frentes chegam ao fim", JSON.stringify(estados.map((e) => e.unidades.map((u) => [u.card, u.resultado, u.motivo]))));
  const prs = mu.prs();
  afirmar(prs.length === 2 && new Set(prs.map((p) => p.headRefName)).size === 2 && prs.every((p) => p.state === "MERGED"), "R8: cada frente chegou à sua PR (duas PRs, em duas branches, no gh falso)", JSON.stringify(prs));
  afirmar(de(5).some((a) => de(6).some((b) => sobrepoe(a, b))), "R8: as sessões das duas frentes se sobrepõem no tempo", JSON.stringify(iv.map((x) => [x.card, x.estacao, x.ini % 100000, x.fim % 100000])));
  for (const n of [5, 6]) {
    const [t1, t2] = impl(n);
    afirmar(impl(n).length === 2 && sobrepoe(t1, t2), `R8: as duas tasks da onda do #${n} rodam ao mesmo tempo`, JSON.stringify(impl(n)));
    afirmar(impl(n).length === 2 && t1.cwd !== t2.cwd && /-t1$/.test(t1.cwd) !== /-t1$/.test(t2.cwd), `R8: ...em worktrees distintas (${impl(n).map((x) => x.cwd.split("/").pop()).join(" e ")})`);
  }
  const pico = picoDeSessoes(iv);
  afirmar(pico >= 2 && pico <= 3, `R8: o semáforo global limita as sessões ao teto de 3 mesmo com duas frentes (pico medido: ${pico})`);
  const vagas = join(mu.cfg, "esteira", "vagas");
  afirmar(!existsSync(vagas) || readdirSync(vagas).length === 0, "R8: nenhuma vaga ficou presa depois do fim das duas frentes");
  const reg = registroDe(mu, estados);
  const v = provarR1(reg);
  afirmar(v.length === 0, `R1: nenhuma pergunta sem marcador nas duas frentes (${reg.sessoes.length} sessões, ${reg.comentarios.length} comentários lidos)`, v.join(" | "));
}

console.log("cenário 2: paradas induzidas (R9) e o cenário que não deve parar");
{
  const b = mundo("caso-b", {
    cards: { 7: { slug: "produto", tasks: [{ nome: "1-a.md", onda: 1, dep: [], toca: ["src/a7.txt"] }] } },
    claude: { duracaoMs: 300, comportamento: { "ship:7": { acao: "parada", caso: "b", motivo: "escolha de produto sem consenso: o arquiteto e o produto discordam e a segunda rodada não fechou" } } },
  });
  const d = mundo("caso-d", {
    cards: { 8: { slug: "orcamento", tasks: [{ nome: "1-a.md", onda: 1, dep: [], toca: ["src/a8.txt"] }, { nome: "2-b.md", onda: 1, dep: [], toca: ["src/b8.txt"] }] } },
    claude: { duracaoMs: 300 },
  });
  const limpo = mundo("limpo", { cards: { 9: { slug: "limpa", tasks: [{ nome: "1-a.md", onda: 1, dep: [], toca: ["src/a9.txt"] }] } }, claude: { duracaoMs: 300 } });
  iniciar(b, 7);
  iniciar(d, 8, ["--orcamento", "2"]);
  iniciar(limpo, 9);
  const [eb, ed, el] = [await esperar(b, 7), await esperar(d, 8), await esperar(limpo, 9)];

  const ub = unidade(eb, 7);
  afirmar(ub?.resultado === "parada" && ub.caso === "b" && ub.estacao === "ship", `R9 caso=b: a frente da escolha de produto sem consenso parou (${ub?.resultado} caso=${ub?.caso} em ${ub?.estacao})`, JSON.stringify(ub));
  afirmar(eb.terminal === true && b.prs().every((p) => p.state !== "MERGED"), "R9 caso=b: o condutor terminou parado e nada foi mergeado");
  afirmar(b.comentarios(7).some((c) => /<!--\s*gm:parada caso=b\s*-->/.test(String(c.body))), "R9 caso=b: a pergunta no card carrega <!-- gm:parada caso=b -->");

  const ud = unidade(ed, 8);
  afirmar(ud?.resultado === "parada" && ud.caso === "d" && ed.terminal === true, `R9 caso=d: o orçamento estourado parou a frente (${ud?.resultado} caso=${ud?.caso}: ${String(ud?.motivo).slice(0, 70)})`, JSON.stringify(ud));
  const sessoesD = intervalos(d).length;
  afirmar(ed.orcamento?.reservado === 2 && ed.orcamento?.teto === 2 && sessoesD <= 2 && d.prs().length === 0, `R9 caso=d: nada passou do teto (reservado ${ed.orcamento?.reservado} de ${ed.orcamento?.teto}, ${sessoesD} sessões abertas, sem PR)`);

  const ul = unidade(el, 9);
  afirmar(ul?.resultado === "concluida" && ul.caso == null && el.terminal === true, `não deve parar: a frente limpa chegou ao fim sem parar (${ul?.resultado}${ul?.motivo ? `: ${ul.motivo}` : ""})`, JSON.stringify(ul));
  const saidasLimpo = readdirSync(limpo.estadoDir(9)).filter((f) => /^saida-/.test(f)).map((f) => resultadoDe(join(limpo.estadoDir(9), f)).trim().split("\n").pop());
  afirmar(saidasLimpo.length > 0 && saidasLimpo.every((l) => !/^PARADA/.test(l)) && /^FIM: /.test(saidasLimpo.at(-1) ?? "") && limpo.prs().length === 1 && limpo.prs()[0].state === "MERGED", `não deve parar: nenhuma sessão devolveu PARADA, a última fechou em FIM e a PR foi mergeada (${saidasLimpo.length} sessões)`, saidasLimpo.join(" | "));
  afirmar(!limpo.comentarios(9).some((c) => /gm:parada/.test(String(c.body))), "não deve parar: nenhum marcador gm:parada no card");

  for (const [nome, mu, est] of [["caso b", b, eb], ["caso d", d, ed], ["cenário limpo", limpo, el]]) {
    const reg = registroDe(mu, [est]);
    const v = provarR1(reg);
    afirmar(v.length === 0, `R1: ${nome}: nenhuma pergunta sem marcador, todo marcador num caso da R9 (${reg.sessoes.length} sessões, ${reg.comentarios.length} comentários)`, v.join(" | "));
  }
}

console.log("cenário 3: sem trava (#177) — cinco frentes chegam à dev, cada uma pelo motivo que antes a parava");
{
  const umaTask = (n) => [{ nome: "1-a.md", onda: 1, dep: [], toca: [`src/a${n}.txt`] }];
  const soFailClosed = Object.fromEntries(CATEGORIAS.map((c) => [c, ["jev-indisponivel"]]));
  const achado = (severidade, titulo) => ({ estado: "ok", motivo: null, resumo: `um achado ${severidade}`, achados: [{ severidade, arquivo: "README.md", linha: 1, titulo, evidencia: "README.md:1", sugestao: "corrigir" }] });
  const A = mundo("sem-trava-a", { cenario3: true, cards: { 11: { slug: "fail-closed", tasks: umaTask(11), uniao: soFailClosed } }, claude: { duracaoMs: 300 } });
  const B = mundo("sem-trava-b", {
    cenario3: true,
    cards: { 12: { slug: "vigia", tasks: umaTask(12) } },
    claude: { duracaoMs: 300, comportamento: { "implement:12:1": { acao: "dormir", duracaoMs: 60000, vezes: 1 } } },
    env: { GM_FRENTE_SEM_PROGRESSO_MS: "2500", GM_FRENTE_VIGIA_PASSO_MS: "200" },
  });
  const C = mundo("sem-trava-c", {
    cenario3: true,
    cards: { 13: { slug: "criterio", tasks: umaTask(13) } },
    claude: { duracaoMs: 300, cards: { 13: { pasta: "13-criterio", tasks: umaTask(13), criterios: [1, 2] } }, comportamento: { "ship:13": { acao: "proximo", linha: "PROXIMO: passo:implementar 13-criterio --card 13 --criterio 1", vezes: 1 } } },
  });
  const D = mundo("sem-trava-d", { cenario3: true, cards: { 14: { slug: "atualiza", tasks: umaTask(14) } }, claude: { duracaoMs: 300 }, ensaio: { 14: { devAvanca: true } } });
  const E = mundo("sem-trava-e", { cenario3: true, cards: { 15: { slug: "so-media", tasks: umaTask(15) } }, claude: { duracaoMs: 300 } });
  escreverJson(join(E.falso, "painel-revisor.json"), [achado("alta", "achado alta"), achado("media", "achado media")]);

  // A spec da frente A passou pelo painel da spec (o passo `especificar` faz isso): a rodada `spec-feature` fica nos
  // pareceres locais, com o `seguranca` `ok` e o `sha256_corpo` da versão atual. É o painel.mjs de verdade.
  const specA = join(A.checkout, "planning", "11-fail-closed", "spec.md");
  const rSpec = spawnSync(process.execPath, [PAINEL, "spec-feature", "--card", `${OWNER}/${REPO}#11`, "--artefato", specA, "--cwd", A.checkout], { cwd: A.checkout, env: A.env, encoding: "utf8" });
  if (rSpec.status !== 0) ambiente(`o painel da spec da frente A não rodou (código ${rSpec.status}): ${(rSpec.stderr || rSpec.stdout).trim().slice(0, 300)}`);
  const rodadaSpec = JSON.parse(rSpec.stdout).rodada;
  git(A.checkout, "add", "-A");
  git(A.checkout, "commit", "-q", "-m", "spec e registros");
  git(A.checkout, "push", "-q", "origin", "dev");
  for (const mu of [B, C, D, E]) {
    git(mu.checkout, "add", "-A");
    git(mu.checkout, "commit", "-q", "-m", "registros de sensibilidade");
    git(mu.checkout, "push", "-q", "origin", "dev");
  }

  const frentes = [["A", A, 11], ["B", B, 12], ["C", C, 13], ["D", D, 14], ["E", E, 15]];
  for (const [, mu, n] of frentes) iniciar(mu, n);
  const estados = {};
  for (const [nome, mu, n] of frentes) estados[nome] = await esperar(mu, n, 180000);
  const u = (nome, n) => unidade(estados[nome], n);
  const consultas = (mu) => (existsSync(join(mu.falso, "merge-dev.jsonl")) ? readFileSync(join(mu.falso, "merge-dev.jsonl"), "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
  const codigo = (x) => (x?.rodadas || []).filter((r) => r.etapa === "codigo" || r.etapa === "codigo-delta");
  const chegou = (nome, mu, n) => {
    const x = u(nome, n);
    const ultima = consultas(mu).at(-1);
    afirmar(x?.resultado === "concluida" && estados[nome].terminal === true && mu.prs().some((p) => p.state === "MERGED"), `${nome}: a frente chegou à dev sem parar (${x?.resultado}${x?.motivo ? `: ${x.motivo}` : ""})`, JSON.stringify({ x, consultas: consultas(mu) }).slice(0, 1500));
    afirmar(ultima?.saida?.pode === true && ultima.saida.acao === "merge", `${nome}: o merge-dev.mjs de verdade devolveu pode: true antes do merge`, JSON.stringify(ultima));
    return x;
  };

  {
    const x = chegou("A", A, 11);
    const s = consultas(A).at(-1)?.saida ?? {};
    const nota = s.notas?.[0] ?? "";
    const rod = codigo(x).at(-1)?.rodada;
    afirmar(s.condicoes?.sensivel === true && s.condicoes?.["segundo-humano"] === true, "A (critério 1): spec sensível só pelo fail-closed, sem segundo humano → a condição sensivel é dispensada");
    afirmar(nota.startsWith("sensivel: só por fail-closed (Spec sensível: ") && nota.includes("sem segundo humano (CLAUDE.md do repo em origin/dev)") && nota.includes(`aceito com o painel de IA independente (rodada ${rod})`) && nota.includes("Jev: desligado") && nota.includes(`painel da spec: rodada ${rodadaSpec}`), `A: a nota traz a linha do --consultar, o rótulo, a rodada do código, o Jev e a rodada da spec (${nota.slice(0, 160)}…)`);
    afirmar(codigo(x).every((r) => r.papeis?.seguranca === "ok"), `A: o seguranca entrou em toda rodada de código (spec sensível) (${JSON.stringify(codigo(x).map((r) => r.papeis))})`);
    afirmar(!nota.includes(raizTmp), "A: a nota não leva caminho");
  }
  {
    const x = chegou("B", B, 12);
    const impl = (x?.sessoes || []).filter((s) => s.estacao === "implement").map((s) => s.id);
    afirmar((x?.travas || []).length === 1 && x.travas[0].estacao === "implement", `B (critério 2): uma trava registrada em u.travas (${JSON.stringify(x?.travas)})`);
    afirmar(impl.length === 2 && impl.every((id) => /^12-implement-t1-\d+$/.test(id)), `B: a estação travada foi relançada uma vez (${impl.join(", ")})`);
    afirmar(/sem progresso por [\d.]+ min; relançando/.test(readFileSync(join(B.estadoDir(12), "frente.log"), "utf8")), "B: o frente.log diz a trava e que relança");
  }
  {
    const x = chegou("C", C, 13);
    const ordem = intervalos(C).map((i) => i.estacao).filter((e) => e !== "plan-tasks");
    afirmar(x?.voltas === 1 && ordem.indexOf("implement", ordem.indexOf("ship")) > 0, `C (critério 8): o entregar pediu implementar --criterio 1 e o condutor voltou sem parar (voltas ${x?.voltas}; ${ordem.join(", ")})`);
    afirmar(codigo(x).length === 2 && codigo(x)[1].etapa === "codigo-delta", `C (critério 3): duas rodadas antes da PR, a segunda delta, aceitas pelo merge-dev como cadeia (${codigo(x).map((r) => r.etapa).join(", ")})`);
  }
  {
    const x = chegou("D", D, 14);
    const cs = consultas(D);
    afirmar(cs.length === 2 && cs[0].saida?.acao === "atualizar" && cs[0].saida.condicoes.atualizada === false && cs[1].saida?.condicoes?.atualizada === true && cs[1].saida.pode === true, `D (critério 7): a dev andou, o merge-dev pediu atualizar, o gh pr update-branch juntou a dev e a segunda consulta passou (${cs.map((c) => c.saida?.acao).join(" → ")})`);
    afirmar(cs[1]?.saida?.head !== cs[0]?.saida?.head && codigo(x).length === 1, `D: o head do merge herdou a rodada do head revisado, sem rodada nova (${codigo(x).length} rodada)`);
    const painelD = readFileSync(join(D.falso, "painel.jsonl"), "utf8").trim().split("\n").length;
    afirmar(painelD === 2, `D: o painel rodou uma vez só, revisor e arquiteto (${painelD} papéis)`);
    const pais = git(D.checkout, "--git-dir", D.origem, "log", "-1", "--format=%P", `refs/heads/${x?.branch}`).trim().split(" ");
    afirmar(pais.length === 2, "D: o head da PR na origin é o commit de merge do update-branch");
  }
  {
    const x = chegou("E", E, 15);
    const rods = codigo(x);
    afirmar(rods.length === 2 && rods[1].etapa === "codigo-delta", `E (critério 5): duas rodadas, sem a terceira (${rods.map((r) => r.etapa).join(", ")})`);
    const issues = lerJson(join(E.falso, "issues.json"));
    const prE = E.prs().find((p) => p.state === "MERGED");
    const follow = Object.values(issues).filter((i) => i.number !== 15);
    afirmar(follow.length === 1 && follow[0].body.includes(`PR: #${prE?.number}`), `E: um card de follow-up único, que cita a PR (${follow.map((i) => `#${i.number}`).join(", ")})`);
    const g4 = E.comentarios(prE?.number).map((c) => String(c.body)).find((b) => b.includes(`gm:g4 rodada=${rods[1]?.rodada}`)) || "";
    afirmar(follow.length === 1 && new RegExp(`${rods[1]?.rodada}/revisor-1: card #${follow[0].number}`).test(g4), "E: o achado media da rodada 2 foi tratado como card #<f> no gm:g4");
    afirmar(!(x?.avisos || []).length, `E: sem aviso (a rodada 1 teve alta, o commit depois dela é a correção) (${JSON.stringify(x?.avisos)})`);
  }
  for (const [nome, mu] of frentes) {
    const reg = registroDe(mu, [estados[nome]]);
    const v = provarR1(reg);
    afirmar(v.length === 0, `R1: frente ${nome}: nenhuma pergunta sem marcador (${reg.sessoes.length} sessões, ${reg.comentarios.length} comentários)`, v.join(" | "));
  }
}

console.log("contraprova da R1: o verificador pega os defeitos que ele existe para pegar");
{
  const base = { sessoes: [], comentarios: [], paradas: [] };
  const pega = (nome, reg, re) => afirmar(provarR1({ ...base, ...reg }).some((x) => re.test(x)), `a R1 reprova ${nome}`);
  pega("uma pergunta no card sem marcador", { comentarios: [{ card: 1, body: "Posso seguir com a opção B?" }] }, /pergunta ao humano sem/);
  pega("um marcador num caso fora da R9", { comentarios: [{ card: 1, body: "<!-- gm:parada caso=z -->\nSeguimos?" }] }, /fora da R9/);
  pega("uma sessão que para sem marcar o card", { sessoes: [{ id: "s", card: 1, texto: "Parei.\nPARADA caso=b: x", ultima: "PARADA caso=b: x" }] }, /sem o marcador/);
  pega("uma sessão que pergunta sem parar", { sessoes: [{ id: "s", card: 1, texto: "Qual você prefere?\nFIM: ok", ultima: "FIM: ok" }] }, /perguntou sem parar/);
  pega("uma unidade parada sem caso", { paradas: [{ card: 1, caso: null, motivo: "erro", estacao: "painel" }] }, /sem caso da R9/);
  pega("um comando /gm-* devolvido ao humano", { sessoes: [{ id: "s", card: 1, texto: "PROXIMO: /gm-ship 1", ultima: "PROXIMO: /gm-ship 1" }] }, /comando \/gm-\*/);
  afirmar(provarR1({ ...base, comentarios: [{ card: 1, body: "<!-- gm:parada caso=a -->\nPublico a release?" }, { card: 1, body: "**[esteira] resumo**\nFeito." }] }).length === 0, "...e deixa passar o que cumpre a regra (pergunta com marcador de caso da R9, resumo sem pergunta)");
}

if (DEFEITO) {
  console.log(`\ndefeito induzido (${DEFEITO}): ${falhas > 0 ? "o ensaio reprovou, como devia" : "ATENÇÃO: o ensaio NÃO reprovou o defeito"}`);
  if (falhas === 0) {
    console.log("FALHA o defeito induzido passou despercebido");
    process.exit(1);
  }
}
console.log(falhas === 0 ? "\ntudo certo: R1, R8, R9 (caso=b, caso=d), o cenário que não para e o cenário sem trava (#177) provados" : `\n${falhas} prova(s) falharam`);
process.exit(falhas === 0 ? 0 : 1);
