// Adaptador `electron` do QA: `_electron.launch` do Playwright sobre o app do repo, em perfil limpo
// (`--user-data-dir` numa pasta temporária nova). Interface em ./nucleo.mjs. O critério traz:
//   electron: { app?: ".", args?: [], env?: {}, passos: [...], asercao: { nome, seletor, texto } }
// O app roda com o `ctx.env` da casa temporária (mais as variáveis de display), nunca o process.env.
//
// No Linux sem display (nem DISPLAY nem WAYLAND_DISPLAY) ele precisa do `xvfb-run`: o Electron é
// lançado por um script-ponte que faz `exec xvfb-run -a <electron> "$@"`. Sem display e sem
// `xvfb-run`, `preparar` devolve o motivo (PARADA caso=c), nunca uma exceção e nunca um pulo.
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { ambienteDoApp, capturarConsole, executarPassos, resolverPlaywright } from "./playwright.mjs";

// Do ambiente do processo, só o que abre a janela; o resto vem do ctx.env (a casa temporária). O
// XDG_RUNTIME_DIR só com Wayland, que precisa dele para o socket. Como ele também levaria ao D-Bus de
// sessão (`$XDG_RUNTIME_DIR/bus`, e por ele ao chaveiro), o app recebe DBUS_SESSION_BUS_ADDRESS=disabled:.
const TELA = ["DISPLAY", "WAYLAND_DISPLAY", "XAUTHORITY"];
const temXvfb = () => spawnSync("sh", ["-c", "command -v xvfb-run"], { encoding: "utf8" }).status === 0;

export async function criar({ repoDir, driver, resolver, importar, plataforma = process.platform, env = process.env, xvfb = temXvfb, binarioElectron } = {}) {
  let pw = driver ? { ok: true, driver } : null;
  const semDisplay = plataforma === "linux" && !env.DISPLAY && !env.WAYLAND_DISPLAY;
  let bin = binarioElectron;
  return {
    nome: "electron",
    async preparar() {
      pw ??= await resolverPlaywright(repoDir, { resolver, importar });
      if (!pw.ok) return pw;
      if (!pw.driver._electron) return { ok: false, motivo: "o Playwright resolvido não tem `_electron`" };
      if (semDisplay && !xvfb()) {
        return { ok: false, motivo: "sem display (DISPLAY e WAYLAND_DISPLAY vazios) e sem `xvfb-run` no PATH: não há como abrir a janela do Electron" };
      }
      if (semDisplay && !bin) {
        // Resolvido aqui, e não em `executar`: Electron ausente no repo é falta de como testar
        // (PARADA caso=c), não um critério inconclusivo.
        try {
          bin = createRequire(join(repoDir, "package.json"))("electron");
        } catch (err) {
          return { ok: false, motivo: `o Electron não resolve a partir de ${repoDir} (${err.message}): sem como testar` };
        }
      }
      return { ok: true };
    },
    async executar(criterio, ctx) {
      const b = criterio.electron;
      if (!b) throw new Error(`critério ${criterio.k}: falta o bloco "electron"`);
      const tela = Object.fromEntries(TELA.filter((k) => env[k] !== undefined).map((k) => [k, env[k]]));
      if (env.WAYLAND_DISPLAY && env.XDG_RUNTIME_DIR) tela.XDG_RUNTIME_DIR = env.XDG_RUNTIME_DIR;
      const envApp = { ...ambienteDoApp(ctx, criterio, { tela, envDoCriterio: b.env ?? {} }), DBUS_SESSION_BUS_ADDRESS: "disabled:" };
      const perfil = mkdtempSync(join(tmpdir(), "qa-perfil-"));
      const opcoes = {
        args: [resolve(repoDir, b.app ?? "."), `--user-data-dir=${perfil}`, ...(b.args ?? [])],
        cwd: repoDir,
        env: envApp,
      };
      if (semDisplay) {
        const ponte = join(perfil, "electron-xvfb.sh");
        // Aspas simples: nada no caminho é expandido pelo sh (`$`, crase, barra invertida).
        const citado = `'${String(bin).replaceAll("'", `'\\''`)}'`;
        writeFileSync(ponte, `#!/bin/sh\nexec xvfb-run -a ${citado} "$@"\n`);
        chmodSync(ponte, 0o755);
        opcoes.executablePath = ponte;
      }
      let app;
      try {
        app = await pw.driver._electron.launch(opcoes);
        const janela = await app.firstWindow();
        const log = capturarConsole(janela);
        const t = await executarPassos(janela, b, log);
        t.passos.unshift(`abrir o app ${b.app ?? "."} (perfil limpo${semDisplay ? ", sob xvfb-run" : ""})`);
        return t;
      } finally {
        try {
          await app?.close();
        } finally {
          rmSync(perfil, { recursive: true, force: true });
        }
      }
    },
  };
}
