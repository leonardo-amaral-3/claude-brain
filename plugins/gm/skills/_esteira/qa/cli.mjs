// Adaptador `cli` do QA: executa o comando do critério com captura e confere o que ele devolveu.
// Interface em ./nucleo.mjs. O critério traz:
//   cli: { comando, args?, cwd?, env?, stdin?, timeout_ms?,
//          espera: { nome?, codigo?, saida_contem?: string[], saida_nao_contem?: string[] } }
// `cwd` é relativo ao repo sob teste e não sai dele. A asserção roda uma vez por execução, sem repetir.
// O ambiente do comando é o `ctx.env` que o qa.mjs monta (mínimo, com a casa temporária), nunca o
// `process.env`: um `ctx` sem `env` é recusado (falha fechada). O `env` do critério entra por cima do
// `ctx.env`, e por baixo de HOME, CLAUDE_CONFIG_DIR e QA_CASA, que ele não sobrescreve.
import { spawnSync } from "node:child_process";
import { isAbsolute, relative, resolve } from "node:path";

const FORCADAS = ["HOME", "CLAUDE_CONFIG_DIR", "QA_CASA"];

export function criar() {
  return {
    nome: "cli",
    async preparar() {
      return { ok: true };
    },
    async executar(criterio, ctx) {
      const c = criterio.cli;
      if (!c || typeof c.comando !== "string") throw new Error(`critério ${criterio.k}: falta o bloco "cli.comando"`);
      if (!ctx?.env || typeof ctx.env !== "object") {
        throw new Error(`critério ${criterio.k}: o adaptador cli não recebeu ctx.env (o ambiente da casa temporária); não roda com o ambiente do processo`);
      }
      const env = { ...ctx.env, ...(c.env ?? {}) };
      for (const k of FORCADAS) if (ctx.env[k] !== undefined) env[k] = ctx.env[k];
      const espera = c.espera ?? {};
      // `cwd` fica dentro do repo sob teste: caminho absoluto ou `..` que saia dele é recusado.
      const cwd = c.cwd ? resolve(ctx.repoDir, c.cwd) : ctx.repoDir;
      const rel = relative(resolve(ctx.repoDir), cwd);
      if (rel.startsWith("..") || isAbsolute(rel)) throw new Error(`critério ${criterio.k}: cli.cwd sai do repo sob teste (${c.cwd})`);
      const args = c.args ?? [];
      const r = spawnSync(c.comando, args, {
        cwd,
        env,
        input: c.stdin ?? "",
        encoding: "utf8",
        timeout: c.timeout_ms ?? 30000,
        maxBuffer: 4 * 1024 * 1024,
      });
      const stdout = r.stdout ?? "";
      const stderr = r.stderr ?? "";
      const passos = [`executar: ${[c.comando, ...args].join(" ")}`, `cwd: ${cwd}`];
      const falhas = [];
      if (r.error) falhas.push(`o comando não rodou: ${r.error.message}`);
      const codigoEsperado = espera.codigo ?? 0;
      if (!r.error && r.status !== codigoEsperado) falhas.push(`código de saída ${r.status}, esperado ${codigoEsperado}`);
      for (const t of espera.saida_contem ?? []) if (!stdout.includes(t)) falhas.push(`a saída não contém "${t}"`);
      for (const t of espera.saida_nao_contem ?? []) if (stdout.includes(t)) falhas.push(`a saída contém "${t}", que não devia`);
      const passou = falhas.length === 0;
      return {
        passou,
        asercao: espera.nome ?? "saída e código do comando",
        passos,
        detalhe: passou ? `código ${r.status} e saída conferem` : falhas.join("; "),
        console: stderr
          .split("\n")
          .filter(Boolean)
          .map((texto) => ({ tipo: "stderr", texto })),
        print: { nome: "saida.txt", conteudo: `$ ${[c.comando, ...args].join(" ")}\n--- stdout ---\n${stdout}\n--- stderr ---\n${stderr}\n--- codigo: ${r.status} ---\n` },
      };
    },
  };
}
