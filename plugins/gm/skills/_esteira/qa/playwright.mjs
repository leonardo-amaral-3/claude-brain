// Ponte para o Playwright, e o miolo que web-url.mjs e electron.mjs compartilham.
//
// A esteira NÃO instala navegador nem pacote: o Playwright é resolvido a partir do repo sob teste,
// que é quem o declara. Sem ele, `resolverPlaywright` devolve o motivo, e o QA o transforma em
// PARADA caso=c — nunca em pulo. Os adaptadores recebem o driver por injeção; os testes passam um
// falso com a mesma forma do Playwright (`chromium.launchPersistentContext`, `_electron.launch`).
import { createRequire } from "node:module";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const PACOTES = ["playwright", "@playwright/test", "playwright-core"];

const FORCADAS = ["HOME", "CLAUDE_CONFIG_DIR", "QA_CASA"];

/**
 * O ambiente do processo que o adaptador lança (o navegador, o app Electron): o `ctx.env` que o qa.mjs
 * monta (mínimo, com a casa temporária), o `env` do critério por cima e HOME, CLAUDE_CONFIG_DIR e
 * QA_CASA por último, sem como sobrescrever — como o cli. `tela` são as variáveis de display que só
 * o app gráfico precisa (DISPLAY e afins), tiradas do ambiente do processo. Sem `ctx.env`, lança:
 * falha fechada, nunca o `process.env` com token e HOME real.
 */
export function ambienteDoApp(ctx, criterio, { tela = {}, envDoCriterio = {} } = {}) {
  if (!ctx?.env || typeof ctx.env !== "object") {
    throw new Error(`critério ${criterio?.k}: o adaptador não recebeu ctx.env (o ambiente da casa temporária); não roda com o ambiente do processo`);
  }
  const env = { ...tela, ...ctx.env, ...envDoCriterio };
  for (const k of FORCADAS) if (ctx.env[k] !== undefined) env[k] = ctx.env[k];
  return env;
}

/** `{ ok: true, driver }` ou `{ ok: false, motivo }`. `importar` e `resolver` entram por injeção nos testes. */
export async function resolverPlaywright(repoDir, { resolver, importar } = {}) {
  const resolve = resolver ?? ((p) => createRequire(join(repoDir, "package.json")).resolve(p));
  const importa = importar ?? ((caminho) => import(pathToFileURL(caminho).href));
  const falhas = [];
  for (const pacote of PACOTES) {
    let caminho;
    try {
      caminho = resolve(pacote);
    } catch (err) {
      falhas.push(`${pacote}: ${err.code ?? err.message}`);
      continue;
    }
    try {
      const mod = await importa(caminho);
      const driver = mod.chromium || mod._electron ? mod : (mod.default ?? mod);
      if (!driver.chromium && !driver._electron) {
        falhas.push(`${pacote}: resolveu em ${caminho}, mas não exporta chromium nem _electron`);
        continue;
      }
      return { ok: true, driver };
    } catch (err) {
      falhas.push(`${pacote}: não carregou (${err.message})`);
    }
  }
  return {
    ok: false,
    motivo: `Playwright não resolve a partir de ${repoDir} (${falhas.join("; ")}). O repo tem de declará-lo nas dependências; a esteira não instala navegador nem pacote. Sem como testar: PARADA caso=c.`,
  };
}

const slug = (s) =>
  String(s)
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40) || "asercao";

/** Liga a captura do console e dos erros de página; devolve a lista (bruta, o núcleo filtra). */
export function capturarConsole(pagina) {
  const entradas = [];
  pagina.on("console", (m) => entradas.push({ tipo: m.type(), texto: m.text() }));
  pagina.on("pageerror", (e) => entradas.push({ tipo: "pageerror", texto: e?.message ?? String(e) }));
  return entradas;
}

/**
 * Executa os passos do critério numa página e confere UMA asserção, uma vez: o estado é lido depois
 * de a rede ficar ociosa (espera de pré-condição, não repetição da asserção) e não há laço de
 * tentativas. Passos: `{ acao: "clicar", seletor }`, `{ acao: "preencher", seletor, valor }`,
 * `{ acao: "pressionar", seletor, tecla }`. Asserção: `{ nome, seletor, texto }` — o texto do seletor
 * tem de conter `texto`.
 */
export async function executarPassos(pagina, bloco, console_) {
  const passos = [];
  const quieto = async () => {
    try {
      await pagina.waitForLoadState?.("networkidle");
    } catch {
      /* sem ociosidade medida: a leitura segue */
    }
  };
  const a = bloco.asercao;
  if (!a || !a.seletor || a.texto === undefined) throw new Error('o bloco precisa de `asercao: { nome, seletor, texto }`');
  // Seletor que não aparece (o Playwright estoura `TimeoutError`) é o app sob teste falhando, não o
  // QA: vira tentativa reprovada, com print, e a segunda execução classifica. Outro erro sobe.
  const sumiu = async (sel, err) => {
    if (err?.name !== "TimeoutError") throw err;
    passos.push(`esperar ${sel}: não apareceu`);
    const png = await pagina.screenshot({ fullPage: true });
    return {
      passou: false,
      asercao: a.nome ?? `${a.seletor} contém ${a.texto}`,
      passos,
      detalhe: `${sel} não apareceu (${String(err.message ?? err).split("\n")[0]})`,
      console: console_,
      print: { nome: `print-${slug(a.nome ?? a.seletor)}.png`, conteudo: png },
    };
  };
  for (const p of bloco.passos ?? []) {
    try {
      if (p.acao === "clicar") await pagina.click(p.seletor);
      else if (p.acao === "preencher") await pagina.fill(p.seletor, String(p.valor ?? ""));
      else if (p.acao === "pressionar") await pagina.press(p.seletor, p.tecla);
      else throw new Error(`passo desconhecido: ${p.acao}`);
    } catch (err) {
      return sumiu(p.seletor, err);
    }
    passos.push(`${p.acao} ${p.seletor}${p.valor !== undefined ? ` = ${p.valor}` : ""}${p.tecla ? ` (${p.tecla})` : ""}`);
    await quieto();
  }
  let lido;
  try {
    lido = await pagina.textContent(a.seletor);
  } catch (err) {
    return sumiu(a.seletor, err);
  }
  const real = (lido ?? "").trim();
  const passou = real.includes(a.texto);
  passos.push(`asserir ${a.seletor} contém "${a.texto}"`);
  const png = await pagina.screenshot({ fullPage: true });
  return {
    passou,
    asercao: a.nome ?? `${a.seletor} contém ${a.texto}`,
    passos,
    detalhe: passou ? `${a.seletor} mostra "${real}"` : `${a.seletor} mostra "${real}", esperado conter "${a.texto}"`,
    console: console_,
    print: { nome: `print-${slug(a.nome ?? a.seletor)}.png`, conteudo: png },
  };
}
