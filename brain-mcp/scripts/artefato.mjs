// Monta um ARTEFATO: uma pasta autocontida (package.json, dist/, node_modules) do brain-mcp em um ref
// do git, para o `eval.mjs --base-artefato` comparar sem depender do git do checkout onde roda.
//
//   node scripts/artefato.mjs --ref <ref> --repo <checkout> --node-modules <dir> --saida <dir>
//
// - A pasta do pacote no ref é a primeira que existir entre `packages/brain-mcp` e `brain-mcp`.
// - `git archive` + `tar -x --strip-components` extraem a pasta sem o prefixo: `<saida>/package.json`
//   e `<saida>/dist/index.js` ficam na raiz.
// - O `node_modules` é COPIADO da pasta dada (não roda `npm ci`: o `sharp` no Node 26 e o cache do modelo
//   de embeddings, que mora dentro dele, tornam a reinstalação lenta e pouco reprodutível), e o `tsc` é o
//   desse próprio `node_modules`.
// - `<saida>/ARTEFATO.txt` guarda ref, sha e data.
//
// Códigos: 0 montou · 2 não montou (argumento, saída não vazia, ref sem pasta de pacote, tsc falhou).
// Não há código 1: aqui nada é medido.
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const PASTAS_DO_PACOTE = ["packages/brain-mcp", "brain-mcp"];

/** `--ref`, `--repo`, `--node-modules`, `--saida`, também na forma `--x=<valor>`. Tudo o mais é erro. */
export function lerArgumentos(argv) {
  const r = { ref: null, repo: null, nodeModules: null, saida: null, erros: [] };
  const chaves = { ref: "ref", repo: "repo", "node-modules": "nodeModules", saida: "saida" };
  for (let i = 0; i < argv.length; i++) {
    const m = /^--(ref|repo|node-modules|saida)(?:=(.*))?$/.exec(argv[i]);
    if (!m) {
      r.erros.push(`argumento não reconhecido: ${argv[i]}`);
      continue;
    }
    const valor = m[2] ?? argv[++i];
    // Um ref que começa com "-" chegaria ao git como opção.
    if (!valor || valor.startsWith("-")) r.erros.push(`--${m[1]} precisa de um valor`);
    else r[chaves[m[1]]] = valor;
  }
  for (const [flag, chave] of [["--ref", "ref"], ["--repo", "repo"], ["--node-modules", "nodeModules"], ["--saida", "saida"]]) {
    if (!r[chave] && !r.erros.some((e) => e.startsWith(flag))) r.erros.push(`${flag} é obrigatório`);
  }
  return r;
}

/** A pasta do pacote no ref: a primeira de `PASTAS_DO_PACOTE` que o `ls-tree` devolver, ou `null`. */
export function pastaDoPacote(repo, ref) {
  const r = spawnSync("git", ["-C", repo, "ls-tree", "-d", "--name-only", ref, ...PASTAS_DO_PACOTE], {
    encoding: "utf8",
    windowsHide: true,
  });
  if (r.status !== 0) return { erro: `git ls-tree ${ref} falhou em ${repo}: ${String(r.stderr || r.error?.message || "").trim()}` };
  const achadas = new Set(r.stdout.split("\n").map((l) => l.trim()).filter(Boolean));
  const pasta = PASTAS_DO_PACOTE.find((p) => achadas.has(p));
  return pasta ? { pasta } : { erro: `o ref ${ref} não tem ${PASTAS_DO_PACOTE.join(" nem ")}` };
}

export function montar({ ref, repo, nodeModules, saida }) {
  const dirRepo = resolve(repo);
  const dirSaida = resolve(saida);
  const dirNm = resolve(nodeModules);

  if (!existsSync(dirNm)) return { erro: `--node-modules ${dirNm} não existe` };
  const tsc = join(dirNm, "typescript", "bin", "tsc");
  if (!existsSync(tsc)) return { erro: `${tsc} não existe — o artefato se compila com o tsc do node_modules dado` };
  if (existsSync(dirSaida) && readdirSync(dirSaida).length > 0) {
    return { erro: `--saida ${dirSaida} não está vazia — recuso sobrescrever um artefato` };
  }

  const sha = spawnSync("git", ["-C", dirRepo, "rev-parse", "--verify", `${ref}^{commit}`], { encoding: "utf8", windowsHide: true });
  if (sha.status !== 0) return { erro: `ref ${ref} não resolve em ${dirRepo}: ${String(sha.stderr).trim()}` };

  const achou = pastaDoPacote(dirRepo, ref);
  if (achou.erro) return achou;
  const profundidade = achou.pasta.split("/").length;

  const arquivo = spawnSync("git", ["-C", dirRepo, "archive", "--format=tar", ref, achou.pasta], {
    maxBuffer: 512 * 1024 * 1024,
    windowsHide: true,
  });
  if (arquivo.status !== 0) return { erro: `git archive ${ref} falhou: ${String(arquivo.stderr || arquivo.error?.message || "").trim()}` };

  mkdirSync(dirSaida, { recursive: true });
  // O tar roda com cwd no destino e lê do stdin: nenhum caminho vai na linha de comando, então o `C:`
  // de um caminho Windows nunca chega ao GNU tar do Git Bash, que o leria como host remoto.
  const tar = spawnSync("tar", ["-x", "-f", "-", `--strip-components=${profundidade}`], {
    cwd: dirSaida,
    input: arquivo.stdout,
    windowsHide: true,
  });
  if (tar.status !== 0) return { erro: `tar não extraiu o ref ${ref}: ${String(tar.stderr || tar.error?.message || "").trim()}` };

  // Resolvido antes: se a pasta dada for um link (worktree), copia-se o conteúdo real, não o link.
  cpSync(realpathSync(dirNm), join(dirSaida, "node_modules"), { recursive: true, verbatimSymlinks: true });

  const t0 = Date.now();
  const c = spawnSync(process.execPath, [join(dirSaida, "node_modules", "typescript", "bin", "tsc"), "-p", "tsconfig.json"], {
    cwd: dirSaida,
    encoding: "utf8",
    windowsHide: true,
  });
  if (c.status !== 0) {
    const rastro = `${c.stdout ?? ""}${c.stderr ?? ""}`.trim().split("\n").slice(-8).join("\n    ");
    return { erro: `o ref ${ref} não compilou:\n    ${rastro || c.error?.message || `tsc saiu com ${c.status}`}` };
  }
  for (const arq of ["package.json", join("dist", "index.js")]) {
    if (!existsSync(join(dirSaida, arq))) return { erro: `montado, mas ${arq} não existe em ${dirSaida}` };
  }

  writeFileSync(
    join(dirSaida, "ARTEFATO.txt"),
    `ref=${ref}\nsha=${sha.stdout.trim()}\ndata=${new Date().toISOString()}\npasta=${achou.pasta}\n`
  );
  return { saida: dirSaida, sha: sha.stdout.trim(), ms: Date.now() - t0 };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = lerArgumentos(process.argv.slice(2));
  let r;
  if (args.erros.length) r = { erro: args.erros.join("\n  x ") };
  else {
    try {
      r = montar(args);
    } catch (err) {
      r = { erro: `erro inesperado: ${err?.message ?? err}` };
    }
  }
  if (r.erro) {
    console.error(`ARTEFATO: NÃO MONTEI (código 2)\n  x ${r.erro}`);
    process.exit(2);
  }
  console.log(`artefato montado em ${r.saida} (sha ${r.sha.slice(0, 7)}, tsc ${(r.ms / 1000).toFixed(1)} s)`);
  process.exit(0);
}
