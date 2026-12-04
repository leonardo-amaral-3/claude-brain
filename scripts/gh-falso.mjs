#!/usr/bin/env node
// `gh` falso dos testes do condutor (scripts/condutor-teste.mjs) e do ensaio (scripts/esteira-ensaio.mjs).
// Nunca chama a rede.
// O teste cria um shim executável chamado `gh` (na pasta temporária, à frente do PATH) que roda este arquivo.
//
// Estado: a pasta $FALSO_DIR, escrita pelo teste e alterada por este arquivo e pelo claude-falso.mjs:
//   config.json              {owner, repo, origin, projeto, bloqueado: {"<n>": "texto"}}   (só leitura)
//   issues.json              {"<n>": {number, title, state, labels: [nomes], body, parent, subs: [n]}} (só leitura)
//   comentarios/<n>.json     [{id, body, user, author, authorAssociation}]                  (mutável)
//   prs/<pr>.json            {number, state, url, headRefName, baseRefName, mergedAt}       (mutável)
//   checks/<pr>.json         [{bucket}]   (ausente → "no checks reported")                  (só leitura)
//   gh-chamadas.log          uma linha JSON por chamada
//
// A superfície é a que o condutor usa:
//   issue view <n> --repo R --json …
//   api repos/R/issues/<n>/sub_issues | /parent | /comments
//   api -X POST repos/R/issues/<n>/comments -F body=@arquivo   (o ensaio: resumos do condutor, paradas com marcador)
//   api -X PATCH repos/R/issues/comments/<id> -F body=@arquivo
//   api graphql -f query=…   (projectItems / ids da base e da issue / createLinkedBranch)
//   pr list --repo R --head B --state all --json …
//   pr checks <pr> --repo R --json bucket
// e a do `entregar` do ensaio (scripts/esteira-ensaio.mjs, cenário 3), que roda o `merge-dev.mjs` de verdade:
//   pr view <pr> --repo R --json …   (headRefOid lido da origin; corpo `Card: #n` da branch; comentários da PR)
//   pr update-branch <pr> --repo R   (merge da base na branch da PR, direto na origin, como o botão do GitHub)
//   issue create --repo R --title T --body-file F   (o card de follow-up; entra em issues.json)
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

const dir = process.env.FALSO_DIR;
if (!dir) {
  console.error("gh-falso: FALSO_DIR ausente");
  process.exit(2);
}
const args = process.argv.slice(2);
appendFileSync(join(dir, "gh-chamadas.log"), JSON.stringify(args) + "\n");

const lerJson = (nome, padrao) => (existsSync(join(dir, nome)) ? JSON.parse(readFileSync(join(dir, nome), "utf8")) : padrao);
const config = lerJson("config.json", {});
const issues = lerJson("issues.json", {});
const saida = (obj) => {
  process.stdout.write(JSON.stringify(obj) + "\n");
  process.exit(0);
};
const falha = (msg, codigo = 1) => {
  process.stderr.write(msg + "\n");
  process.exit(codigo);
};
const valorDe = (flag) => {
  const i = args.indexOf(flag);
  return i >= 0 ? args[i + 1] : undefined;
};

function comentarios(n) {
  return lerJson(join("comentarios", `${n}.json`), []);
}
function prs() {
  const pasta = join(dir, "prs");
  if (!existsSync(pasta)) return [];
  return readdirSync(pasta).filter((f) => f.endsWith(".json")).map((f) => JSON.parse(readFileSync(join(pasta, f), "utf8")));
}
const issue = (n) => issues[String(n)] || falha(`gh-falso: issue ${n} não existe (HTTP 404)`);

const [cmd, sub] = args;

if (cmd === "issue" && sub === "view") {
  const i = issue(args[2]);
  const autor = { login: i.autor || config.owner || "own" };
  saida({ number: i.number, title: i.title, state: i.state, body: i.body || "", labels: (i.labels || []).map((name) => ({ name })), author: autor, comments: [] });
}

if (cmd === "issue" && sub === "create") {
  const arq = valorDe("--body-file");
  const numero = Math.max(0, ...Object.keys(issues).map(Number)) + 1;
  issues[numero] = { number: numero, state: "OPEN", labels: [], parent: null, subs: [], title: valorDe("--title") || `card ${numero}`, body: arq ? readFileSync(arq, "utf8") : valorDe("--body") || "" };
  writeFileSync(join(dir, "issues.json"), JSON.stringify(issues, null, 2));
  process.stdout.write(`https://github.com/${config.owner}/${config.repo}/issues/${numero}\n`);
  process.exit(0);
}

const gitOrigem = (...a) => spawnSync("git", ["--git-dir", config.origin, ...a], { encoding: "utf8" });
const pr = (n) => prs().find((p) => String(p.number) === String(n)) || falha(`gh-falso: PR ${n} não existe (HTTP 404)`);

if (cmd === "pr" && sub === "view") {
  const p = pr(args[2]);
  const head = gitOrigem("rev-parse", `refs/heads/${p.headRefName}`);
  if (head.status !== 0) falha(`gh-falso: a branch ${p.headRefName} da PR ${p.number} não está na origin`);
  const card = /^(?:feat|fix)\/(\d+)-/.exec(p.headRefName)?.[1];
  saida({
    number: p.number, state: p.state, url: p.url, headRefName: p.headRefName, baseRefName: p.baseRefName || "dev",
    mergeable: "MERGEABLE", headRefOid: head.stdout.trim(), mergedAt: p.mergedAt ?? null,
    body: p.body ?? (card ? `Card: #${card}\n` : ""),
    comments: comentarios(p.number).map((c) => ({ author: c.author ?? c.user, authorAssociation: c.authorAssociation ?? c.author_association, body: c.body, id: c.id })),
  });
}

// O botão "Update branch" do GitHub: um commit de merge da base na branch da PR, feito na origin (numa
// cópia temporária; nada fora de $FALSO_DIR). Conflito → falha, como o real.
if (cmd === "pr" && sub === "update-branch") {
  const p = pr(args[2]);
  const base = p.baseRefName || "dev";
  const tmp = join(dir, `update-branch-${p.number}-${process.pid}`);
  const g = (...a) => spawnSync("git", ["-c", "user.name=gh-falso", "-c", "user.email=gh-falso@falso", "-c", "commit.gpgsign=false", ...a], { cwd: tmp, encoding: "utf8" });
  const c = spawnSync("git", ["clone", "-q", "--branch", p.headRefName, config.origin, tmp], { encoding: "utf8" });
  if (c.status !== 0) falha(`gh-falso: update-branch não clonou: ${c.stderr}`);
  const m = g("merge", "-q", "--no-edit", "--no-ff", `origin/${base}`, "-m", `Merge branch '${base}' into ${p.headRefName}`);
  const ps = m.status === 0 ? g("push", "-q", "origin", `HEAD:refs/heads/${p.headRefName}`) : null;
  rmSync(tmp, { recursive: true, force: true });
  if (m.status !== 0) falha(`gh-falso: update-branch com conflito: ${m.stderr || m.stdout}`);
  if (ps.status !== 0) falha(`gh-falso: update-branch não publicou: ${ps.stderr}`);
  process.stdout.write(`✓ PR branch updated\n`);
  process.exit(0);
}

if (cmd === "pr" && sub === "list") {
  const head = valorDe("--head");
  saida(prs().filter((p) => !head || p.headRefName === head).sort((a, b) => a.number - b.number));
}

if (cmd === "pr" && sub === "checks") {
  const f = join(dir, "checks", `${args[2]}.json`);
  if (!existsSync(f)) falha("no checks reported on the 'x' branch");
  saida(JSON.parse(readFileSync(f, "utf8")));
}

if (cmd === "api") {
  const metodo = valorDe("-X") || "GET";
  const alvo = args.find((a, k) => k > 0 && !a.startsWith("-") && args[k - 1] !== "-X" && args[k - 1] !== "-F" && args[k - 1] !== "-f");

  // A varredura de domínio (scripts/sem-dominio.mjs --github): `api --paginate --slurp repos/R/issues|issues/comments|pulls/comments`.
  // Lê $FALSO_DIR/github-lista.json {issues, comentarios, comentariosPr}; devolve uma página só, no formato do --slurp.
  const lista = /^repos\/[^/]+\/[^/?]+\/(issues\/comments|pulls\/comments|issues)(\?|$)/.exec(alvo || "");
  if (lista && metodo === "GET" && args.includes("--paginate")) {
    const dados = lerJson("github-lista.json", {});
    const chave = { issues: "issues", "issues/comments": "comentarios", "pulls/comments": "comentariosPr" }[lista[1]];
    saida([dados[chave] ?? []]);
  }

  if (alvo === "graphql") {
    const q = valorDe("-f") && valorDe("-f").startsWith("query=") ? valorDe("-f").slice(6) : args.find((a) => a.startsWith("query="))?.slice(6) || "";
    const numero = /issue\(number:\s*(\d+)\)/.exec(q)?.[1];
    if (q.includes("createLinkedBranch")) {
      const nome = /name:\s*"([^"]+)"/.exec(q)?.[1];
      const oid = /oid:\s*"([^"]+)"/.exec(q)?.[1];
      const r = spawnSync("git", ["--git-dir", config.origin, "branch", nome, oid], { encoding: "utf8" });
      if (r.status !== 0) falha(`gh-falso: createLinkedBranch falhou: ${r.stderr}`);
      saida({ data: { createLinkedBranch: { linkedBranch: { ref: { name: nome } } } } });
    }
    if (q.includes("qualifiedName")) {
      const ref = /qualifiedName:\s*"([^"]+)"/.exec(q)?.[1];
      const r = spawnSync("git", ["--git-dir", config.origin, "rev-parse", ref], { encoding: "utf8" });
      if (r.status !== 0) falha(`gh-falso: ref ${ref} não existe na origin`);
      saida({ data: { repository: { id: "R_falso", issue: { id: `I_${numero}` }, ref: { target: { oid: r.stdout.trim() } } } } });
    }
    if (q.includes("projectItems")) {
      issue(numero);
      const texto = (config.bloqueado || {})[numero];
      saida({
        data: { repository: { issue: { projectItems: { nodes: [{ project: { number: config.projeto }, fieldValueByName: texto ? { text: texto } : null }] } } } },
      });
    }
    falha("gh-falso: graphql que o frente.mjs não usa");
  }

  const m = /^repos\/[^/]+\/[^/]+\/issues\/(\d+)\/(sub_issues|parent|comments)$/.exec(alvo || "");
  if (m && metodo === "GET" && !(m[2] === "comments" && !issues[m[1]])) {
    const i = issue(m[1]);
    if (m[2] === "sub_issues") saida((i.subs || []).map((n) => ({ number: n, state: issue(n).state, title: issue(n).title })));
    if (m[2] === "parent") {
      if (!i.parent) falha("gh: Not Found (HTTP 404)");
      saida({ number: i.parent });
    }
    saida(comentarios(m[1]));
  }
  // Comentários de um número que não é issue do estado (o de uma PR): lista o que houver, sem 404.
  const mPr = /^repos\/[^/]+\/[^/]+\/issues\/(\d+)\/comments$/.exec(alvo || "");
  if (mPr && metodo === "GET") saida(comentarios(mPr[1]));
  if (mPr && metodo === "POST") {
    const campo = valorDe("-F") || valorDe("-f") || "";
    const corpo = campo.startsWith("body=@") ? readFileSync(campo.slice(6), "utf8") : campo.replace(/^body=/, "");
    const lista = comentarios(mPr[1]);
    // Id único entre todos os comentários (de card e de PR): o PATCH acha o comentário só pelo id.
    const pasta = join(dir, "comentarios");
    const ids = (existsSync(pasta) ? readdirSync(pasta).filter((f) => f.endsWith(".json")) : []).flatMap((f) => JSON.parse(readFileSync(join(pasta, f), "utf8")).map((c) => Number(c.id) || 0));
    const id = Math.max(90000 + Object.keys(issues).length * 1000, ...ids) + 1;
    lista.push({ id, body: corpo, user: { login: config.owner || "own" }, author: { login: config.owner || "own" }, author_association: "OWNER", authorAssociation: "OWNER" });
    mkdirSync(join(dir, "comentarios"), { recursive: true });
    writeFileSync(join(dir, "comentarios", `${mPr[1]}.json`), JSON.stringify(lista));
    saida({ id });
  }

  const p = /^repos\/[^/]+\/[^/]+\/issues\/comments\/(\d+)$/.exec(alvo || "");
  if (p && metodo === "PATCH") {
    const campo = valorDe("-F") || valorDe("-f") || "";
    const corpo = campo.startsWith("body=@") ? readFileSync(campo.slice(6), "utf8") : campo.replace(/^body=/, "");
    // Comentários de card e de PR (o `--publicar` do ensaio edita o gm:g4 na PR).
    const pasta = join(dir, "comentarios");
    const numeros = new Set([...Object.keys(issues), ...(existsSync(pasta) ? readdirSync(pasta).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5)) : [])]);
    for (const n of numeros) {
      const lista = comentarios(n);
      const c = lista.find((x) => String(x.id) === p[1]);
      if (c) {
        c.body = corpo;
        writeFileSync(join(dir, "comentarios", `${n}.json`), JSON.stringify(lista));
        saida({ id: c.id });
      }
    }
    falha(`gh-falso: comentário ${p[1]} não existe (HTTP 404)`);
  }
}

falha(`gh-falso: comando fora da superfície do condutor: ${args.join(" ")}`, 3);
