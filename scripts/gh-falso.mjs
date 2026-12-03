#!/usr/bin/env node
// `gh` falso dos testes do condutor (scripts/condutor-teste.mjs) e do ensaio (scripts/esteira-ensaio.mjs).
// Nunca chama a rede.
// O teste cria um shim executável chamado `gh` (na pasta temporária, à frente do PATH) que roda este arquivo.
//
// Estado: a pasta $FALSO_DIR, escrita pelo teste e alterada por este arquivo e pelo claude-falso.mjs:
//   config.json              {owner, repo, origin, projeto, bloqueado: {"<n>": "texto"},
//                             severidade: {"<n>": "S1 …"}, foraDoBoard: [n]}               (só leitura)
//                            severidade: a opção do campo Severidade do card no board (ausente → sem valor);
//                            foraDoBoard: cards sem item em projeto nenhum (projectItems vazio)
//   issues.json              {"<n>": {number, title, state, labels: [nomes], body, parent, subs: [n], autor}} (só leitura)
//                            autor: o author_association da issue (padrão "OWNER")
//   comentarios/<n>.json     [{id, body, user, author, authorAssociation}]                  (mutável)
//   prs/<pr>.json            {number, state, url, headRefName, baseRefName, mergedAt}       (mutável)
//   checks/<pr>.json         [{bucket}]   (ausente → "no checks reported")                  (só leitura)
//   falhas-post.json         {"<n>": k}   os próximos k POSTs de comentário no <n> falham      (mutável)
//   status.json              [{item, opcao}]   (criado pelo project item-edit; uma entrada por chamada)
//   gh-chamadas.log          uma linha JSON por chamada
//
// A superfície é a que o condutor usa:
//   issue view <n> --repo R --json …
//   api repos/R/issues/<n>     → {number, state, author_association}
//   api repos/R/issues/<n>/sub_issues | /parent | /comments
//   api -X POST repos/R/issues/<n>/comments -F body=@arquivo   (o ensaio: resumos do condutor, paradas com marcador)
//   api -X PATCH repos/R/issues/comments/<id> -F body=@arquivo
//   api graphql -f query=…   (projectItems com id e, se pedido, sev:fieldValueByName(name:"Severidade") /
//                             ids da base e da issue / createLinkedBranch)
//   project item-edit --id <item> --single-select-option-id <opt> …   (acrescenta {item, opcao} a status.json)
//   pr list --repo R --head B --state all --json …
//   pr checks <pr> --repo R --json bucket
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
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
  saida({ number: i.number, title: i.title, state: i.state, body: i.body || "", labels: (i.labels || []).map((name) => ({ name })) });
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
      const no = { id: `PVTI_${numero}`, project: { number: config.projeto }, fieldValueByName: texto ? { text: texto } : null };
      if (/\bsev:\s*fieldValueByName\(name:\s*"Severidade"\)/.test(q)) {
        const sev = (config.severidade || {})[numero];
        no.sev = sev ? { name: sev } : null;
      }
      const fora = (config.foraDoBoard || []).map(String).includes(String(numero));
      saida({ data: { repository: { issue: { projectItems: { nodes: fora ? [] : [no] } } } } });
    }
    falha("gh-falso: graphql que o frente.mjs não usa");
  }

  // A issue em si (a varredura de achados: estado e author_association do card anunciado).
  const sozinha = /^repos\/[^/]+\/[^/]+\/issues\/(\d+)$/.exec(alvo || "");
  if (sozinha && metodo === "GET") {
    const i = issue(sozinha[1]);
    saida({ number: i.number, state: i.state === "closed" || i.state === "CLOSED" ? "closed" : "open", author_association: i.autor || "OWNER" });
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
    // falhas-post.json {"<n>": k}: os próximos k POSTs de comentário no <n> falham (o teste da queda entre os dois comentários).
    const falhas = lerJson("falhas-post.json", {});
    if (falhas[mPr[1]] > 0) {
      falhas[mPr[1]]--;
      writeFileSync(join(dir, "falhas-post.json"), JSON.stringify(falhas));
      falha("gh: Server Error (HTTP 502)");
    }
    const campo = valorDe("-F") || valorDe("-f") || "";
    const corpo = campo.startsWith("body=@") ? readFileSync(campo.slice(6), "utf8") : campo.replace(/^body=/, "");
    const lista = comentarios(mPr[1]);
    const id = 90000 + lista.length + 1 + Object.keys(issues).length * 1000;
    lista.push({ id, body: corpo, user: { login: config.owner || "own" }, author: { login: config.owner || "own" }, author_association: "OWNER", authorAssociation: "OWNER" });
    mkdirSync(join(dir, "comentarios"), { recursive: true });
    writeFileSync(join(dir, "comentarios", `${mPr[1]}.json`), JSON.stringify(lista));
    saida({ id });
  }

  const p = /^repos\/[^/]+\/[^/]+\/issues\/comments\/(\d+)$/.exec(alvo || "");
  if (p && metodo === "PATCH") {
    const campo = valorDe("-F") || valorDe("-f") || "";
    const corpo = campo.startsWith("body=@") ? readFileSync(campo.slice(6), "utf8") : campo.replace(/^body=/, "");
    for (const n of Object.keys(issues)) {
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

if (cmd === "project" && sub === "item-edit") {
  const item = valorDe("--id");
  const opcao = valorDe("--single-select-option-id");
  if (!item || !opcao) falha("gh-falso: project item-edit sem --id ou --single-select-option-id");
  const status = lerJson("status.json", []);
  status.push({ item, opcao });
  writeFileSync(join(dir, "status.json"), JSON.stringify(status));
  process.exit(0);
}

falha(`gh-falso: comando fora da superfície do condutor: ${args.join(" ")}`, 3);
