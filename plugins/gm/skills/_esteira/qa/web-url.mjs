// Adaptador `web-url` do QA: abre a URL num Chromium com perfil LIMPO (uma pasta temporária nova a
// cada execução, apagada no fim), roda os passos e confere a asserção. Interface em ./nucleo.mjs.
// O critério traz: web: { url, passos: [...], asercao: { nome, seletor, texto } } (ver ./playwright.mjs).
// O driver vem por injeção (`criar({ driver })`); sem ele, é resolvido a partir do repo sob teste.
// O navegador roda com o `ctx.env` da casa temporária, nunca o process.env.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { hostPermitido } from "./nucleo.mjs";
import { ambienteDoApp, capturarConsole, executarPassos, resolverPlaywright } from "./playwright.mjs";

export async function criar({ repoDir, driver, resolver, importar } = {}) {
  let pw = driver ? { ok: true, driver } : null;
  return {
    nome: "web-url",
    async preparar() {
      pw ??= await resolverPlaywright(repoDir, { resolver, importar });
      if (!pw.ok) return pw;
      if (!pw.driver.chromium) return { ok: false, motivo: "o Playwright resolvido não tem `chromium`" };
      return { ok: true };
    },
    async executar(criterio, ctx) {
      const b = criterio.web;
      if (!b || typeof b.url !== "string") throw new Error(`critério ${criterio.k}: falta o bloco "web.url"`);
      const envNavegador = ambienteDoApp(ctx, criterio);
      const host = hostPermitido(b.url, ctx.hostsEnsaio);
      if (!host.ok) throw new Error(`PARADA caso=c: ${host.motivo}`);
      const perfil = mkdtempSync(join(tmpdir(), "qa-perfil-"));
      let contexto;
      try {
        contexto = await pw.driver.chromium.launchPersistentContext(perfil, { headless: true, env: envNavegador });
        const pagina = contexto.pages?.()[0] ?? (await contexto.newPage());
        const log = capturarConsole(pagina);
        await pagina.goto(b.url);
        const t = await executarPassos(pagina, b, log);
        t.passos.unshift(`abrir ${b.url} (perfil limpo)`);
        return t;
      } finally {
        try {
          await contexto?.close();
        } finally {
          rmSync(perfil, { recursive: true, force: true });
        }
      }
    },
  };
}
