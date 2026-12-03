#!/usr/bin/env node
// Testa scripts/sem-dominio.mjs (F5, R5.7) com termos FICTÍCIOS, numa pasta temporária, e o `gh` falso para --github.
// Sem rede e sem `claude`. Uso: node scripts/sem-dominio-teste.mjs — sai 0 se tudo passa, 1 se algo falha.
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const aqui = dirname(fileURLToPath(import.meta.url));
const script = join(aqui, "sem-dominio.mjs");
let falhas = 0;
const afirmar = (ok, msg) => {
  console.log(`  ${ok ? "ok  " : "FALHA"} ${msg}`);
  if (!ok) falhas++;
};

const tmp = mkdtempSync(join(tmpdir(), "sem-dominio-"));
try {
  const raiz = join(tmp, "repo");
  mkdirSync(join(raiz, "src"), { recursive: true });
  mkdirSync(join(raiz, "planning"), { recursive: true });
  const termos = join(tmp, "termos.txt");
  writeFileSync(termos, "# termos fictícios\nZorbax\nflurb-core\nprecificação\n");
  const rodar = (args, env = {}) => {
    const r = spawnSync(process.execPath, [script, ...args], { encoding: "utf8", env: { ...process.env, ...env } });
    return { status: r.status, saida: r.stdout + r.stderr };
  };
  const arq = (rel, texto) => {
    mkdirSync(dirname(join(raiz, rel)), { recursive: true });
    writeFileSync(join(raiz, rel), texto);
  };
  const varre = (extra = []) => rodar(["--termos", termos, "--raiz", raiz, ...extra]);

  console.log("limpo");
  arq("src/a.ts", "export const x = 1; // nada de domínio aqui\n");
  let r = varre();
  afirmar(r.status === 0 && /limpo \(3 termos\)/.test(r.saida), "sem termo: código 0");

  console.log("acerto, palavra inteira, camelCase, acento e caixa");
  arq("src/b.ts", "const a = 'ZORBAX';\n");
  r = varre();
  afirmar(r.status === 1 && /src\/b\.ts:1: termo\(s\) 1/.test(r.saida), "termo em MAIÚSCULAS casa; diz arquivo:linha e o número do termo");
  afirmar(!/zorbax/i.test(r.saida), "a saída nunca repete o termo");
  arq("src/b.ts", "const zorbaxado = 1; const ZorbaxosX = 2; const lerZorbaxar = 3;\n");
  r = varre();
  afirmar(r.status === 0, "substring dentro de outra palavra não casa (falso positivo evitado)");
  arq("src/b.ts", "const estornoZorbax = 1;\nconst x_zorbax_y = 2;\nconst zorbaxs = 3;\n");
  r = varre();
  afirmar(r.status === 1 && ["b.ts:1", "b.ts:2", "b.ts:3"].every((l) => r.saida.includes(l)), "camelCase, _ e plural `s` casam");
  arq("src/b.ts", "a PRECIFICAÇÃO muda\nprecificacao tambem\n");
  r = varre();
  afirmar(r.status === 1 && r.saida.includes("b.ts:1") && r.saida.includes("b.ts:2"), "acento e caixa não importam (nos dois sentidos)");
  arq("src/b.ts", "o pacote flurb-core entra\n");
  r = varre();
  afirmar(r.status === 1 && /termo\(s\) 2/.test(r.saida), "termo com hífen casa");
  arq("src/b.ts", "nada\n");
  arq("src/zorbax-notas.md", "x\n");
  r = varre();
  afirmar(r.status === 1 && /no caminho/.test(r.saida), "o termo no NOME do arquivo também conta");
  rmSync(join(raiz, "src", "zorbax-notas.md"));

  console.log("--permitir e o marcador");
  arq("planning/spec.md", "fala de Zorbax\n");
  r = varre();
  afirmar(r.status === 1, "sem --permitir, planning/ conta");
  r = varre(["--permitir", "planning/**"]);
  afirmar(r.status === 0, "--permitir 'planning/**' libera a pasta");
  arq("src/c.yml", "permissions: Zorbax # sem-dominio:ignorar\n");
  r = varre(["--permitir", "planning/**"]);
  afirmar(r.status === 0, "a linha com `sem-dominio:ignorar` é pulada");

  console.log("termos ausentes ou vazios, e uso errado → 2");
  r = rodar(["--termos", join(tmp, "nao-existe.txt"), "--raiz", raiz]);
  afirmar(r.status === 2, "arquivo de termos ausente → 2");
  writeFileSync(join(tmp, "vazio.txt"), "\n# so comentario\n");
  r = rodar(["--termos", join(tmp, "vazio.txt"), "--raiz", raiz]);
  afirmar(r.status === 2 && /vazio/.test(r.saida), "arquivo de termos vazio → 2");
  afirmar(rodar([]).status === 2 && rodar(["--termos"]).status === 2 && rodar(["--xyz"]).status === 2, "sem --termos, valor faltando e opção desconhecida → 2");

  console.log("--github, com o gh falso");
  const bin = join(tmp, "bin");
  const falsoDir = join(tmp, "falso");
  mkdirSync(bin);
  mkdirSync(falsoDir);
  writeFileSync(join(bin, "gh"), `#!/bin/sh\nexec node "${join(aqui, "gh-falso.mjs")}" "$@"\n`);
  chmodSync(join(bin, "gh"), 0o755);
  const env = { PATH: `${bin}:${process.env.PATH}`, FALSO_DIR: falsoDir };
  arq("planning/spec.md", "limpo\n");
  arq("src/c.yml", "limpo\n");
  writeFileSync(join(falsoDir, "github-lista.json"), JSON.stringify({ issues: [{ number: 1, title: "ok", body: "nada", html_url: "https://x/1" }], comentarios: [], comentariosPr: [] }));
  r = rodar(["--termos", termos, "--raiz", raiz, "--github", "o/r"], env);
  afirmar(r.status === 0, "GitHub limpo → 0");
  writeFileSync(join(falsoDir, "github-lista.json"), JSON.stringify({ issues: [], comentarios: [{ id: 9, body: "olha o flurb-core", html_url: "https://x/c9" }], comentariosPr: [] }));
  r = rodar(["--termos", termos, "--raiz", raiz, "--github", "o/r"], env);
  afirmar(r.status === 1 && /github:comentario https:\/\/x\/c9: termo\(s\) 2/.test(r.saida), "termo num comentário → 1, com a URL e o número do termo");
  r = rodar(["--termos", termos, "--raiz", raiz, "--github", "o/r"], { PATH: bin, FALSO_DIR: join(tmp, "sem-estado") });
  afirmar(r.status === 2, "gh que falha → 2 (medição que não aconteceu)");
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
console.log(falhas === 0 ? "\ntudo certo" : `\n${falhas} falha(s)`);
process.exit(falhas === 0 ? 0 : 1);
