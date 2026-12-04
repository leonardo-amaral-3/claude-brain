#!/usr/bin/env node
// O portão de achados da PR (F2 do #113): junta o tratamento (R3), os pareceres (R2), a evidência de QA e o
// pulo (R4, R5, R6) e o autor permitido (R11) em três momentos. A lógica mora em `lib/`; aqui só se liga
// cada consulta externa ao `git` e ao `gh` de verdade.
//
//   --local            antes da PR. Valida pareceres em <git-common-dir>, o tratamento (arquivo) e o QA, e
//                      grava o veredito, preso ao sha, em <git-common-dir>/esteira/vereditos/<head>.json.
//                      Com --card e sinal de esteira (--exigir-qa, ou <git-common-dir>/esteira/pareceres/ ou qa/),
//                      exige o registro verde do head (esteira/qa/<card>/<head>.json) em todos os caminhos (#154).
//                      #177: o tratamento válido da rodada é arquivado em esteira/card/<card>/rodadas/<rodada>.md;
//                      uma rodada delta vale com a cadeia até uma inteira (o tratamento dos elos anteriores vem
//                      desse arquivo); `já refutado em` é conferido por ele; sem registro de QA do head, vale o
//                      de um head que este herda (só merge limpo da base desde então), com nota.
//   --publicar         depois de abrir. Exige o veredito local verde do head da PR, publica os pareceres
//                      locais como `gm:parecer`, o tratamento (`--tratamento`, os mesmos bytes que o --local
//                      julgou) como `gm:g4 rodada=` (#177: e os de cada elo da cadeia e de cada rodada citada por
//                      `já refutado em`, com o tratamento arquivado) e termina reexecutando o check `portao` do head quando a
//                      execução começou antes dos comentários (idempotente). As escritas do script são
//                      `gh pr comment`, `gh api -X PATCH repos/<repo>/issues/comments/<id>` e `gh run rerun`.
//   --so-comentarios   o check do CI (E4): só comentários e git. Não lê <CLAUDE_HOME> (salvo `--autores-da-config`,
//                      que o hook passa na máquina: só os `autores` da config), não roda suíte, não
//                      confere QA nem falas (moram na máquina).
//
// Uso:
//   node portao-pr.mjs --local|--publicar|--so-comentarios --repo <owner>/<repo> [--pr <n>] [--base dev]
//        [--spec <spec.md>] [--tratamento <arquivo>] [--criterios <arquivo.json>] [--config <arquivo.json>]
//        [--autores a,b] [--papeis a,b,c] [--head <sha>] [--card <n>] [--exigir-qa] [--autores-da-config] [--cwd <pasta>]
// `--card` é o card da própria PR no `--local` (depois de aberta, vem do `Card: #n` do corpo): um achado
// tratado como `card #<esse>` é recusado, porque não adia nada.
// Saída: uma linha JSON {modo, ok, head, rodada, condicoes, falhas[], notas[]} (o --publicar soma
// `publicados`, `tratamento` ("publicado", "atualizado", "igual" ou null) e `check` ({acao, run?} ou null na
// recusa). A espera pela execução em curso: BRAIN_PORTAO_ESPERA_S e BRAIN_PORTAO_INTERVALO_S. Código 0 verde, 1 recusa com
// motivo, 2 uso ou leitura (mensagem em pt-BR no stderr). Lê `gh` do ambiente; nada de segredo em arquivo.
//
// Transição (até a F4c): uma PR sem nenhum `gm:parecer` segue a regra antiga, o `gm:g4` de hoje.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { achadoDosPareceres, lerG4, rodadaDoAchado, refutadoAntesDeComentarios, validarElos } from "./lib/merge-dev.mjs";
import { escolherRodada, gitPadrao, herdaRevisao, lerPareceresDeComentarios, lerPareceresLocais } from "./lib/pareceres.mjs";
import { autoresDaConfig, consultarSensivel, lerConfig, papeisDaEtapa, qaDaConfig } from "./lib/portao-config.mjs";
import { avaliarQa, caminhoDoLogDeFalas, caminhoDoRegistro, criteriosDoPortao, lerFalas, lerRegistro } from "./lib/qa-evidencia.mjs";
import { autoresPermitidos, cardDaIssue, cardDaPrConferido, caminhoDaRodada, comentarioPermitido, lerRodadaArquivada, lerTratamento, refutacaoAnteriorValida } from "./lib/tratamento.mjs";
import { caminhosDeMaquina, parecerPublicavel } from "./lib/sem-caminho.mjs";

const MODOS = ["--local", "--publicar", "--so-comentarios"];
const COM_VALOR = ["--repo", "--pr", "--base", "--spec", "--tratamento", "--criterios", "--config", "--autores", "--papeis", "--head", "--card", "--cwd"];
const SEM_VALOR = ["--exigir-qa", "--autores-da-config"];
const LIMITE_COMENTARIO = 60000;
const WORKFLOW_PORTAO = "portao.yml";
const STATUS_NA_FILA = new Set(["queued", "waiting", "pending", "requested"]);

class ErroDeUso extends Error {}

export function lerArgumentos(argv) {
  const v = { modo: null };
  for (let i = 0; i < argv.length; i++) {
    const nome = argv[i];
    if (MODOS.includes(nome)) {
      if (v.modo) throw new ErroDeUso(`só um modo por vez (${v.modo} e ${nome})`);
      v.modo = nome.slice(2);
    } else if (SEM_VALOR.includes(nome)) {
      if (nome in v) throw new ErroDeUso(`${nome} repetido`);
      v[nome] = true;
    } else if (COM_VALOR.includes(nome)) {
      const valor = argv[++i];
      if (valor === undefined || valor.startsWith("--")) throw new ErroDeUso(`${nome} precisa de um valor`);
      if (nome in v) throw new ErroDeUso(`${nome} repetido`);
      v[nome] = valor;
    } else throw new ErroDeUso(`argumento inesperado: ${nome}. Modos: ${MODOS.join(" | ")}`);
  }
  if (!v.modo) throw new ErroDeUso(`falta o modo: ${MODOS.join(" | ")}`);
  if (!v["--repo"] || !/^[^/\s]+\/[^/\s]+$/.test(v["--repo"])) throw new ErroDeUso("--repo <owner>/<repo> é obrigatório");
  if (v["--pr"] !== undefined && !/^[1-9][0-9]*$/.test(v["--pr"])) throw new ErroDeUso("--pr deve ser um número de PR");
  if (v["--head"] !== undefined && !/^[0-9a-f]{7,40}$/i.test(v["--head"])) throw new ErroDeUso("--head deve ser um sha em hex");
  if (v["--card"] !== undefined && !/^[1-9][0-9]*$/.test(v["--card"])) throw new ErroDeUso("--card deve ser um número de card");
  if (v["--exigir-qa"] && v["--card"] === undefined) throw new ErroDeUso("--exigir-qa precisa de --card (o registro do QA é por card)");
  if (v.modo !== "local" && v["--pr"] === undefined) throw new ErroDeUso(`${v.modo} precisa de --pr`);
  return {
    modo: v.modo, repo: v["--repo"], pr: v["--pr"] ?? null, base: v["--base"] ?? "dev", spec: v["--spec"] ?? null,
    tratamento: v["--tratamento"] ?? null, criterios: v["--criterios"] ?? null, config: v["--config"] ?? null,
    autores: v["--autores"] ? v["--autores"].split(",").map((s) => s.trim()).filter(Boolean) : null,
    papeis: v["--papeis"] ? v["--papeis"].split(",").map((s) => s.trim()).filter(Boolean) : null,
    head: v["--head"] ?? null, card: v["--card"] ? Number(v["--card"]) : null, exigirQa: v["--exigir-qa"] === true, autoresDaConfig: v["--autores-da-config"] === true, cwd: resolve(v["--cwd"] ?? process.cwd()),
  };
}

function executar(comando, argumentos, cwd) {
  const r = spawnSync(comando, argumentos, { encoding: "utf8", timeout: 120000, cwd });
  if (r.error) throw new ErroDeUso(`não consegui rodar ${comando}: ${r.error.message}`);
  return r;
}

function jsonDe(texto, rotulo) {
  try {
    return JSON.parse(texto);
  } catch {
    throw new ErroDeUso(`${rotulo}: resposta que não é JSON`);
  }
}

function lerArquivo(caminho, rotulo) {
  try {
    return readFileSync(resolve(caminho), "utf8");
  } catch (erro) {
    throw new ErroDeUso(`não consegui ler ${rotulo} (${caminho}): ${erro.message}`);
  }
}

// Comentário publicado: marcador + o JSON num bloco. As crases viram \u0060 para o bloco não fechar antes.
export const corpoDoParecer = (p) => `<!-- gm:parecer id=${p.id_parecer} -->\n\`\`\`json\n${JSON.stringify(p, null, 2).replace(/`/g, "\\u0060")}\n\`\`\`\n`;

/**
 * O corpo do comentário `gm:g4 rodada=<rodada>`: o arquivo, com o marcador da rodada quando ainda não o traz.
 * Arquivo com blocos de mais de uma rodada (#177: o tratamento de um elo anterior da cadeia, julgado no head
 * atual): só o bloco da rodada, com o texto de antes do primeiro marcador logo depois do marcador dela.
 */
export function corpoDoTratamento(corpo, rodada) {
  const { preambulo, blocos } = blocosDoTratamento(corpo);
  if (blocos.size > 1 && blocos.has(rodada)) {
    const bloco = blocos.get(rodada);
    if (preambulo.trim() === "") return bloco;
    const quebra = bloco.indexOf("\n");
    return quebra < 0 ? `${bloco}\n${preambulo}` : `${bloco.slice(0, quebra + 1)}${preambulo}${bloco.slice(quebra + 1)}`;
  }
  return corpo.includes(`gm:g4 rodada=${rodada}`) ? corpo : `<!-- gm:g4 rodada=${rodada} -->\n${corpo}`;
}

/**
 * Os blocos `<!-- gm:g4 rodada=<r> -->` de um arquivo de tratamento: cada um vai do seu marcador até o próximo.
 * Devolve `{ preambulo, blocos: Map<rodada, texto> }` (a mesma rodada duas vezes: vale a última).
 */
export function blocosDoTratamento(corpo) {
  const texto = String(corpo ?? "");
  const marcador = /<!--\s*gm:g4\s+rodada=([A-Za-z0-9][A-Za-z0-9-]*)\s*-->/g;
  const achados = [...texto.matchAll(marcador)];
  const blocos = new Map();
  achados.forEach((m, i) => blocos.set(m[1], texto.slice(m.index, i + 1 < achados.length ? achados[i + 1].index : texto.length)));
  return { preambulo: achados.length ? texto.slice(0, achados[0].index) : texto, blocos };
}

const sha256 = (texto) => createHash("sha256").update(texto).digest("hex");

export function main(argv = process.argv.slice(2)) {
  let saida;
  let codigo = 0;
  try {
    const a = lerArgumentos(argv);
    saida = rodar(a);
    codigo = saida.ok ? 0 : 1;
  } catch (erro) {
    if (!(erro instanceof ErroDeUso)) throw erro;
    process.stderr.write(`portao-pr.mjs: ${erro.message}\n`, () => process.exit(2));
    return;
  }
  process.stdout.write(JSON.stringify(saida) + "\n", () => process.exit(codigo));
}

function rodar(a) {
  const gh = (args) => executar("gh", args, a.cwd);
  const git = gitPadrao(a.cwd);
  const falhas = [];
  const notas = [];
  const condicoes = {};
  const [dono] = a.repo.split("/");

  // Quem pode falar: `--autores`, senão `autores` da política (modos com config), senão o dono do repo.
  // O `--so-comentarios` do CI não lê a config (ela mora na máquina); o hook, na máquina, pede `--autores-da-config`,
  // e só os `autores` dela entram (papéis e QA seguem como no CI).
  let configLida = { config: {}, origem: "nao-lida", nota: null };
  if (a.modo !== "so-comentarios" || a.autoresDaConfig) {
    configLida = a.config ? { config: jsonDe(lerArquivo(a.config, "--config"), "--config"), origem: "arquivo", nota: null } : lerConfig({ cwd: a.cwd, repo: a.repo });
    if (configLida.nota) notas.push(configLida.nota);
    // No `--so-comentarios`, da config só os `autores` entram: papéis e QA ficam os do CI, senão o hook
    // libera o que o check recusa (um pack com `por_etapa.codigo` mais curto, por exemplo).
    if (a.modo === "so-comentarios") configLida = { ...configLida, config: { autores: autoresDaConfig(configLida.config) } };
  }
  const autores = autoresPermitidos(a.autores ?? autoresDaConfig(configLida.config), dono);

  // PR (quando existe): head e comentários.
  let pr = null;
  if (a.pr !== null) {
    const r = gh(["pr", "view", a.pr, "--repo", a.repo, "--json", "state,headRefOid,headRefName,body,comments"]);
    if (r.status !== 0) throw new ErroDeUso(`gh pr view falhou: ${r.stderr.trim()}`);
    pr = jsonDe(r.stdout, "gh pr view");
    if (typeof pr?.headRefOid !== "string" || pr.headRefOid === "") throw new ErroDeUso("gh pr view: sem headRefOid");
  }
  const comentarios = Array.isArray(pr?.comments) ? pr.comments : [];
  const head = pr?.headRefOid ?? a.head ?? headDoCwd(a.cwd);

  // Pareceres: do disco (antes da PR) ou dos comentários (CI). O `--publicar` lê os dois.
  // A pasta de pareceres é do `<git-common-dir>`, comum a todas as worktrees e a todos os cards que já passaram
  // por ela. Só a etapa `codigo` interessa. Uma rodada local:
  //   - CONTA se algum `head_revisado` dela está em `origin/<base>..head` (o head ou um ancestral, fora da base);
  //   - é IGNORADA só quando se prova que é de outra coisa: um head dela já está na base (card mesclado), todos
  //     os heads estão em branch de outro card (e em nenhuma desta), ou o parecer traz `card` diferente do `--card`;
  //   - senão BLOQUEIA a transição (falha fechada): rodada deste card que ficou velha (amend, rebase), rodada só de
  //     `falhou` (o `falhou` nunca vale como "sem achados") ou parecer local ilegível. Ela entra em `lidos`, a PR
  //     sai da transição e o `escolherRodada` recusa se nenhuma rodada revisou o head. A nota diz o que remover.
  const doDisco = [];
  if (a.modo !== "so-comentarios") {
    const dirPareceres = git.dirDePareceres();
    const baseExiste = executar("git", ["rev-parse", "--verify", "--quiet", `origin/${a.base}`], a.cwd).status === 0;
    const naBase = (h) => baseExiste && git.ehAncestral(h, `origin/${a.base}`);
    const desteIntervalo = (h) => (h === head || git.ehAncestral(h, head)) && !naBase(h);
    const atual = executar("git", ["symbolic-ref", "--quiet", "--short", "HEAD"], a.cwd).stdout.trim();
    const minhas = new Set([`refs/heads/${atual}`, `refs/remotes/origin/${atual}`]);
    const deOutroCard = (h) => {
      const r = executar("git", ["for-each-ref", "--contains", h, "--format=%(refname)", "refs/heads", "refs/remotes"], a.cwd);
      if (r.status !== 0) return false; // objeto que não existe mais: não se prova de quem é
      const refs = r.stdout.split("\n").filter((x) => x && !x.endsWith("/HEAD"));
      return refs.length > 0 && !refs.some((x) => minhas.has(x));
    };
    const classificar = (pareceres) => {
      // A etapa `codigo` junta a rodada inteira e a delta (`codigo-delta`, #177): só as outras são de outra etapa.
      if (pareceres.length > 0 && pareceres.every((p) => typeof p.etapa === "string" && p.etapa !== "codigo" && p.etapa !== "codigo-delta")) return "ignora";
      const heads = pareceres.map((p) => p.head_revisado).filter((h) => typeof h === "string" && /^[0-9a-f]{7,40}$/i.test(h));
      if (heads.some(desteIntervalo)) return "conta";
      if (heads.some(naBase)) return "ignora";
      if (heads.length > 0 && heads.every(deOutroCard)) return "ignora";
      if (a.card !== null && pareceres.length > 0 && pareceres.every((p) => p.card !== undefined && p.card !== null && Number(String(p.card).replace(/^.*#/, "")) !== a.card)) return "ignora";
      return "bloqueia";
    };
    const porRodada = new Map();
    for (const l of lerPareceresLocais({ dir: dirPareceres })) {
      // Ilegível: tenta o JSON cru só para classificar (mesclado ou de outro card); senão bloqueia.
      let p = l.parecer;
      if (p === null) {
        try {
          p = JSON.parse(readFileSync(join(dirPareceres, l.origem), "utf8"));
        } catch {
          p = {};
        }
      }
      const chave = typeof p?.rodada === "string" ? p.rodada : l.origem;
      porRodada.set(chave, [...(porRodada.get(chave) ?? []), { l, p }]);
    }
    let ignoradas = 0;
    for (const [rodada, itens] of porRodada) {
      const c = classificar(itens.map((i) => i.p ?? {}));
      if (c === "ignora") ignoradas++;
      else {
        doDisco.push(...itens.map((i) => i.l));
        if (c === "bloqueia") notas.push(`rodada local ${rodada} não revisou este head nem se prova de outro card: rode o painel de novo; se ela não é deste card, remova ${join(dirPareceres, rodada.split("/")[0])}`);
      }
    }
    if (ignoradas > 0) notas.push(`${ignoradas} rodada(s) local(is) de card já mesclado, de outro card ou de outra etapa: ignorada(s)`);
  }
  const doPr = lerPareceresDeComentarios({ comentarios, autores });
  if (doPr.ignorados > 0) notas.push(`${doPr.ignorados} gm:parecer de autor não permitido ignorado(s)`);
  const lidos = [...doDisco, ...doPr.lidos];
  const invalidos = lidos.filter((l) => l.parecer === null);
  const pareceres = lidos.filter((l) => l.parecer !== null).map((l) => l.parecer);
  for (const i of invalidos) notas.push(`parecer ilegível ou fora da forma (${i.origem}): ${i.erros.join("; ")}`);

  // Transição (até a F4c): PR sem nenhum `gm:parecer` segue a regra antiga, o `gm:g4`.
  // Um marcador `gm:parecer` de qualquer autor, mesmo ilegível, tira a PR da regra antiga: senão um parecer
  // malformado (ou de terceiro) rebaixaria o portão para o gm:g4.
  const temMarcador = comentarios.some((c) => typeof c?.body === "string" && c.body.includes("<!-- gm:parecer"));
  const semParecer = lidos.length === 0 && !temMarcador;
  if (lidos.length === 0 && temMarcador) notas.push("a PR saiu da transição só por um marcador gm:parecer, sem parecer válido: se ele é de terceiro, o dono apaga o comentário");
  if (semParecer && a.modo === "so-comentarios") return regraAntiga({ a, comentarios, head, notas, falhas, condicoes, autores });
  if (semParecer && a.modo === "publicar") {
    // Só com o veredito de transição do --local neste head: sem ele, "nada a publicar" não se prova.
    const v = lerVeredito(git, head);
    if (!(v?.head === head && v.ok === true && v.condicoes?.transicao === true)) {
      falhas.push(`veredito local: nenhum veredito verde para o head ${head.slice(0, 9)} (rode --local nesse sha)`);
      return { modo: "publicar", ok: false, head, rodada: null, condicoes, falhas, notas, publicados: [], tratamento: null, check: null };
    }
    notas.push("transição: nenhum parecer a publicar; vale a regra antiga (gm:g4) até a F4c");
    if (a.tratamento) notas.push("transição: o tratamento segue a regra antiga (gm:g4 sem rodada); não publicado");
    // O passo `entregar` para na transição: reexecutar ali só gastaria uma execução.
    notas.push("transição: o check segue a regra antiga; nada reexecutado");
    return { modo: "publicar", ok: true, head, rodada: null, condicoes: { transicao: true }, falhas, notas, publicados: [], tratamento: null, check: { acao: "transicao" } };
  }
  if (semParecer && a.modo === "local") {
    notas.push("transição: nenhum parecer local; vale a regra antiga (gm:g4) até a F4c");
    condicoes.transicao = true;
    qaLocal({ a, configLida, head, git, falhas, notas, condicoes, transicao: true });
    const saida = { ok: falhas.length === 0, head, rodada: null, condicoes, falhas, notas };
    gravarVeredito(git, head, { ...saida, pareceres_sha256: null, tratamento_sha256: null });
    return resultado(a, saida);
  }

  // Papéis exigidos da etapa `codigo` (`seguranca?` só com spec sensível).
  let sensivel = false;
  if (a.spec) sensivel = consultarSensivel({ spec: resolve(a.cwd, a.spec) });
  else if (a.modo !== "so-comentarios") notas.push("sem --spec: `seguranca?` não entra nos papéis exigidos");
  const papeis = a.papeis ?? papeisDaEtapa({ config: configLida.config, etapa: "codigo", sensivel }).papeis;
  if (a.modo === "so-comentarios" && !a.papeis) {
    notas.push(`sem --papeis: valem os padrões do contrato${a.spec ? "" : " (e sem --spec, `seguranca?` fora)"}`);
    if (a.spec && sensivel) papeis.splice(0, papeis.length, ...papeisDaEtapa({ config: {}, etapa: "codigo", sensivel: true }).papeis);
  }

  // #177: com a base, a rodada de um head que este herda vale, e a delta vale com a cadeia até uma inteira.
  const refBase = `origin/${a.base}`;
  const rodada = escolherRodada({ pareceres, papeis, head, ehAncestral: git.ehAncestral, diffVazio: git.diffVazio, base: refBase, git });
  condicoes.pareceres = rodada.ok;
  const elos = rodada.rodada ? (rodada.cadeia?.length ? rodada.cadeia : [{ rodada: rodada.rodada, achados: rodada.achados }]) : [];
  // Os pareceres locais inteiros (sem a classificação acima): os da rodada citada por `já refutado em` podem ser de
  // uma rodada velha deste card, e o --publicar os publica.
  const todosLocais = a.modo === "so-comentarios" ? [] : lerPareceresLocais({ dir: git.dirDePareceres() }).filter((l) => l.parecer).map((l) => l.parecer);
  const dirComum = a.modo === "so-comentarios" ? null : dirname(dirname(git.dirDePareceres()));
  if (!rodada.ok) falhas.push(...rodada.motivos.map((m) => `pareceres: ${m}`));

  // Tratamento: o arquivo (antes da PR) ou o comentário `gm:g4 rodada=` (depois). O `--publicar` não
  // revalida o que o veredito local já provou para este head.
  let tratamentoSha = null; // o que o --local julgou: vai para o veredito
  let extras = []; // #177: as outras rodadas que o --publicar publica (cadeia e citadas), presas ao veredito
  if (a.modo === "publicar") {
    /* o veredito local do head é a prova */
  } else if (rodada.rodada) {
    const cardDaPr = a.card ?? (pr ? cardDaPrConferido(pr.body, pr.headRefName) : null);
    let marcado = null;
    let ignorados = 0; // gm:g4 de autor não permitido, para a nota
    let linhasDe;
    let refutadoAntes;
    let blocosDoArquivo = new Map(); // #177: blocos de elos anteriores no arquivo do --local
    if (a.modo === "local") {
      if (!a.tratamento && rodada.achados.length > 0) falhas.push("tratamento: há achados e falta --tratamento <arquivo>");
      // O arquivo é o corpo do futuro comentário; se faltar o marcador da rodada, ele entra aqui.
      const corpo = a.tratamento ? lerArquivo(a.tratamento, "--tratamento") : "";
      marcado = corpoDoTratamento(corpo, rodada.rodada);
      if (a.tratamento) tratamentoSha = sha256(marcado);
      const daEscolhida = lerTratamento({ comentarios: [{ author: { login: [...autores][0] }, authorAssociation: "OWNER", body: marcado }], rodada: rodada.rodada, autores }).linhas;
      // Os elos anteriores da cadeia: o bloco `gm:g4 rodada=<r>` do próprio arquivo, julgado no head atual (o
      // `corrigido em` de uma rodada só se prova depois do commit da correção, num head que ela não revisou), ou
      // o tratamento que um --local anterior julgou e arquivou.
      blocosDoArquivo = blocosDoTratamento(corpo).blocos;
      blocosDoArquivo.delete(rodada.rodada);
      linhasDe = (r) => {
        if (r === rodada.rodada) return { linhas: daEscolhida, encontrado: !!a.tratamento };
        if (blocosDoArquivo.has(r)) return { linhas: lerRodadaArquivada(blocosDoArquivo.get(r)).linhas, encontrado: true };
        const texto = lerRodadaDoArquivo({ dirComum, card: a.card, rodada: r });
        return texto === null ? { linhas: new Map(), encontrado: false } : { linhas: lerRodadaArquivada(texto).linhas, encontrado: true };
      };
      refutadoAntes = a.card === null ? undefined : (id, ctx = {}) => {
        const texto = lerRodadaDoArquivo({ dirComum, card: a.card, rodada: rodadaDoAchado(id) });
        const linha = texto === null ? undefined : lerRodadaArquivada(texto).linhas.get(id);
        if (typeof linha !== "string" || !/^refutado:/i.test(linha)) return null;
        // Reavaliada, com o `concorda` procurado também nos pareceres locais da rodada citada.
        const parecer = (pid) => todosLocais.find((p) => p.id_parecer === pid) ?? ctx.parecer?.(pid) ?? null;
        return refutacaoAnteriorValida(achadoDosPareceres(todosLocais, id), linha, { ...ctx, parecer });
      };
    } else {
      linhasDe = (r) => {
        const t = lerTratamento({ comentarios, rodada: r, autores });
        ignorados += t.ignorados;
        return { linhas: t.linhas, encontrado: t.comentarioEncontrado };
      };
      refutadoAntes = refutadoAntesDeComentarios({ comentarios, autores, pareceres });
    }
    const ctx = contexto({ a, gh, git, pareceres, head, notas, autores, cardDaPr, refutadoAntes });
    const v = validarElos({ elos, ctx, linhasDe });
    if (ignorados > 0) notas.push(`${ignorados} gm:g4 de autor não permitido ignorado(s)`);
    for (const r of v.semTratamento.filter((x) => x !== rodada.rodada)) {
      falhas.push(a.modo === "local"
        ? `tratamento: a rodada ${r} da cadeia não tem tratamento arquivado em rodadas/ (rode --local dela${a.card === null ? "; e passe --card" : ""})`
        : `tratamento: a rodada ${r} da cadeia não tem gm:g4 rodada=${r} de autor permitido`);
    }
    const escolhidaOk = !v.pendentes.some((p) => p.rodada === rodada.rodada);
    condicoes.tratamento = v.pendentes.length === 0 && !falhas.some((f) => f.startsWith("tratamento:"));
    for (const p of v.pendentes) falhas.push(`tratamento: ${p.rodada === rodada.rodada ? "" : `(rodada ${p.rodada}) `}${p.id}: ${p.motivo}`);
    if (rodada.achados.length === 0) notas.push("nenhum achado na rodada");
    if (a.modo === "local") {
      // O tratamento válido da rodada vira o histórico local (P12): o painel lê dali as refutações, e a cadeia e o
      // `já refutado em` são conferidos por ele antes da PR.
      if (a.tratamento && escolhidaOk) {
        if (a.card === null) notas.push("tratamento válido não arquivado em rodadas/: sem --card");
        else arquivarRodada({ dirComum, card: a.card, rodada: rodada.rodada, corpo: marcado });
      }
      // O bloco de um elo anterior, válido no head atual, vira o arquivo dele: o --publicar o publica como o
      // `gm:g4 rodada=<r>` daquela rodada. Bloco de rodada que não é elo da cadeia: nota, nunca arquivado.
      for (const [r, bloco] of blocosDoArquivo) {
        if (!elos.some((e) => e.rodada === r)) notas.push(`tratamento: o bloco da rodada ${r} não é elo da cadeia; ignorado`);
        else if (v.pendentes.some((p) => p.rodada === r)) continue;
        else if (a.card === null) notas.push(`tratamento da rodada ${r} não arquivado em rodadas/: sem --card`);
        else arquivarRodada({ dirComum, card: a.card, rodada: r, corpo: bloco });
      }
      const outras = new Set([...elos.slice(1).map((e) => e.rodada), ...v.citadas]);
      outras.delete(rodada.rodada);
      extras = impressaoDosExtras({ rodadas: [...outras], todosLocais, dirComum, card: a.card });
    }
  } else condicoes.tratamento = false;

  // QA (R5/R6): só na máquina. O CI não confere (E4).
  if (a.modo === "publicar") {
    /* idem */
  } else if (a.modo === "so-comentarios") notas.push("QA e falas ficam fora do check do CI (moram na máquina): conferidos no --local e no merge");
  else qaLocal({ a, configLida, head, git, falhas, notas, condicoes, transicao: false });

  const ok = falhas.length === 0;
  const saida = { ok, head, rodada: rodada.rodada, condicoes, falhas, notas };

  if (a.modo === "local") {
    // O veredito prende o sha E o conteúdo dos pareceres da rodada: o `--publicar` só publica o que foi julgado.
    // Só o disco: é o que o --local julgou (o --publicar compara com o mesmo recorte).
    // O tratamento também: o `--publicar` só publica o corpo com este sha256.
    gravarVeredito(git, head, { ...saida, pareceres_sha256: rodada.rodada ? impressaoDosPareceres(doDisco.map((l) => l.parecer), rodada.rodada) : null, tratamento_sha256: tratamentoSha, extras });
  }
  if (a.modo === "publicar") return { modo: "publicar", ...publicar({ a, gh, git, pr, ok, saida, rodada, pareceres, doDisco: doDisco.map((l) => l.parecer), todosLocais, dirComum, comentarios, autores }) };
  return resultado(a, saida);
}

const resultado = (a, saida) => ({ modo: a.modo, ...saida });

/**
 * O QA do `--local`, nos dois caminhos (#154). EXIGE com `--card` e sinal de esteira: `--exigir-qa`, ou
 * `<git-common-dir>/esteira/pareceres/` ou `qa/` existentes (gravadas só pelo painel e pelo passo qa, nunca
 * pelo portão, que cria `vereditos/`). Exigindo, os critérios vêm do registro do head, e o `--criterios` só
 * soma `pulado` do mesmo card. Sem exigir: o de hoje (na transição, nada), com nota.
 */
function qaLocal({ a, configLida, head, git, falhas, notas, condicoes, transicao }) {
  const refBase = `origin/${a.base}`;
  const dirComum = dirname(dirname(git.dirDePareceres()));
  const comEsteira = ["pareceres", "qa"].some((p) => existsSync(join(dirComum, "esteira", p)));
  // Lido só quando avaliado: na transição sem exigência, o de hoje não lê o --criterios.
  const extras = () => (a.criterios ? jsonDe(lerArquivo(a.criterios, "--criterios"), "--criterios") : null);
  const falas = () => lerFalas({ caminho: caminhoDoLogDeFalas() });
  if (a.card === null || !(a.exigirQa || comEsteira)) {
    notas.push(`validação local não exigida: ${a.card === null ? "sem card" : "repo sem esteira"}`);
    if (transicao) return;
    const r = avaliarQa({ criterios: extras(), head, qa: qaDaConfig(configLida.config), falas: falas(), base: a.cwd });
    condicoes.qa = r.ok;
    if (r.nota) notas.push(r.nota);
    falhas.push(...r.motivos.map((m) => `qa: ${m}`));
    return;
  }
  let registro;
  try {
    registro = lerRegistro({ caminho: caminhoDoRegistro({ dirComum, card: a.card, head }), card: a.card, head });
  } catch (erro) {
    condicoes.qa = false;
    falhas.push(`qa: ${erro.message}`);
    return;
  }
  if (registro === null) {
    // #177: sem registro do head, vale o de um head que este herda (só merge limpo da base desde então).
    const herdado = registroHerdado({ dirComum, card: a.card, head, git, refBase });
    if (herdado) {
      registro = herdado;
      notas.push(`qa: registro herdado do head ${herdado.head.slice(0, 9)} (só merge da dev desde então)`);
    }
  }
  if (registro === null) {
    condicoes.qa = false;
    falhas.push(`qa: nenhuma validação local registrada para o head ${head.slice(0, 9)} (rode o passo qa)`);
    return;
  }
  const c = criteriosDoPortao({ registro, extras: extras(), card: `${a.repo}#${a.card}` });
  notas.push(...c.notas);
  const naEspera = registro.viva_mudou_na_espera;
  if (naEspera !== undefined && naEspera !== null) {
    // O registro é autodeclarado: a forma do aviso é conferida, e o texto vai cortado.
    const forma = Number.isInteger(naEspera?.total) && naEspera.total > 0 && Array.isArray(naEspera.caminhos) && naEspera.caminhos.every((c) => typeof c === "string");
    notas.push(
      forma
        ? `qa: a instalação viva mudou enquanto o QA esperava a trava (${naEspera.total} arquivo(s): ${naEspera.caminhos.slice(0, 5).map((c) => c.slice(0, 200)).join(", ")}); a rodada não parou (D9), confira se foi outra sessão`
        : "qa: o aviso viva_mudou_na_espera do registro está ilegível (forma inesperada); ignorado"
    );
  }
  const r = avaliarQa({ criterios: c.criterios, head, qa: qaDaConfig(configLida.config), falas: falas(), base: registro.base ?? a.cwd, exigir: true, git, refBase });
  condicoes.qa = r.ok;
  if (r.nota) notas.push(r.nota);
  falhas.push(...r.motivos.map((m) => `qa: ${m}`));
}

/**
 * O registro de QA mais recente (`atualizado`) do card cujo head H' é herdado pelo head (`herdaRevisao`), ou null.
 * Registro ilegível, de outro card ou de head fora da forma é pulado: só um que se prove herdado vale.
 */
function registroHerdado({ dirComum, card, head, git, refBase }) {
  const pasta = join(dirComum, "esteira", "qa", String(card));
  let nomes = [];
  try {
    nomes = readdirSync(pasta).filter((n) => /^[0-9a-f]{7,40}\.json$/i.test(n));
  } catch {
    return null;
  }
  const candidatos = [];
  for (const nome of nomes) {
    const h = nome.slice(0, -".json".length);
    if (h === head) continue;
    let reg;
    try {
      reg = lerRegistro({ caminho: join(pasta, nome), card, head: h });
    } catch {
      continue;
    }
    if (reg && herdaRevisao({ revisado: h, head, base: refBase, git }).herda) candidatos.push(reg);
  }
  candidatos.sort((x, y) => String(x.atualizado ?? "").localeCompare(String(y.atualizado ?? "")));
  return candidatos.at(-1) ?? null;
}

function headDoCwd(cwd) {
  const r = executar("git", ["rev-parse", "HEAD"], cwd);
  if (r.status !== 0) throw new ErroDeUso(`git rev-parse HEAD falhou: ${r.stderr.trim()}`);
  return r.stdout.trim();
}

const caminhoDoVeredito = (git, head) => join(dirname(git.dirDePareceres()), "vereditos", `${head}.json`);

function gravarVeredito(git, head, conteudo) {
  const arquivo = caminhoDoVeredito(git, head);
  mkdirSync(dirname(arquivo), { recursive: true });
  // Escrita atômica: um processo morto no meio não deixa um veredito truncado.
  const temporario = `${arquivo}.${process.pid}.tmp`;
  writeFileSync(temporario, JSON.stringify({ ...conteudo, modo: "local", ts: new Date().toISOString() }) + "\n");
  renameSync(temporario, arquivo);
}

function lerVeredito(git, head) {
  try {
    return JSON.parse(readFileSync(caminhoDoVeredito(git, head), "utf8"));
  } catch {
    return null;
  }
}

/** O texto de `rodadas/<rodada>.md` do card, ou null (sem card, rodada fora da forma ou arquivo ausente). */
function lerRodadaDoArquivo({ dirComum, card, rodada }) {
  if (card === null || card === undefined) return null;
  try {
    return readFileSync(caminhoDaRodada({ dirComum, card, rodada }), "utf8");
  } catch {
    return null;
  }
}

/** Grava o tratamento julgado em `rodadas/<rodada>.md` (atômico; o último julgado vale). */
function arquivarRodada({ dirComum, card, rodada, corpo }) {
  const arquivo = caminhoDaRodada({ dirComum, card, rodada });
  mkdirSync(dirname(arquivo), { recursive: true });
  const temporario = `${arquivo}.${process.pid}.tmp`;
  writeFileSync(temporario, corpo);
  renameSync(temporario, arquivo);
}

/**
 * As outras rodadas que o `--publicar` publica (#177): os elos anteriores da cadeia e as citadas por `já refutado
 * em`, cada uma com o sha256 dos pareceres locais e do tratamento arquivado (null quando não há) — o que o --local
 * julgou e o --publicar confere antes de escrever. Ordenada pela rodada.
 */
function impressaoDosExtras({ rodadas, todosLocais, dirComum, card }) {
  return [...rodadas].sort().map((r) => {
    const texto = lerRodadaDoArquivo({ dirComum, card, rodada: r });
    return { rodada: r, pareceres_sha256: impressaoDosPareceres(todosLocais, r), tratamento_sha256: texto === null ? null : sha256(texto) };
  });
}

/** sha256 dos pareceres da rodada, ordenados por id: o que o veredito julgou. */
export function impressaoDosPareceres(pareceres, rodada) {
  const unicos = new Map();
  for (const p of pareceres) if (p.rodada === rodada && !unicos.has(p.id_parecer)) unicos.set(p.id_parecer, p);
  const ordem = [...unicos.keys()].sort();
  return createHash("sha256").update(JSON.stringify(ordem.map((id) => unicos.get(id)))).digest("hex");
}

// Consultas externas do R3, ligadas ao git e ao gh de verdade.
function contexto({ a, gh, git, pareceres, head, notas, autores, cardDaPr, refutadoAntes }) {
  const porId = new Map(pareceres.map((p) => [p.id_parecer, p]));
  // Sem a base remota o "fora da dev" não se prova: recusa em vez de aceitar em silêncio.
  if (executar("git", ["rev-parse", "--verify", "--quiet", `origin/${a.base}`], a.cwd).status !== 0) {
    throw new ErroDeUso(`origin/${a.base} não existe neste clone (rode git fetch origin; no CI, fetch-depth: 0)`);
  }
  return {
    ehAncestralDoHead: (sha) => git.ehAncestral(sha, head),
    estaNaBase: (sha) => git.ehAncestral(sha, `origin/${a.base}`),
    parecer: (id) => porId.get(id) ?? null,
    cardDaPr,
    // `undefined` (no --local sem --card) faz o `já refutado em` ser recusado como não verificável.
    refutadoAntes,
    card: (n) => {
      const r = gh(["issue", "view", String(n), "--repo", a.repo, "--json", "state,author,body,comments"]);
      if (r.status !== 0) return null;
      // a PR ainda não existe: a citação é conferida no --publicar e no merge
      if (a.pr === null && !notas.some((n2) => n2.startsWith("card #"))) notas.push("card #n: a citação da PR só pode ser conferida depois de aberta (--publicar e merge)");
      return cardDaIssue(jsonDe(r.stdout, "gh issue view"), { pr: a.pr, autores });
    },
  };
}

// A regra antiga (transição): o `gm:g4` do último comentário permitido, com tratamento e Head final no head.
function regraAntiga({ a, comentarios, head, notas, falhas, condicoes, autores }) {
  notas.push("transição: nenhum gm:parecer na PR; vale a regra antiga (gm:g4) até a F4c");
  const permitidos = comentarios.filter((c) => autores.has(String(c?.author?.login ?? "").toLowerCase()));
  const g4 = lerG4(permitidos);
  condicoes.transicao = true;
  if (g4 === null) falhas.push(`g4: a PR não tem comentário gm:g4 de autor permitido (autores: ${[...autores].join(", ") || "nenhum"})`);
  else if (g4.semTratamento.length > 0) falhas.push(`g4: achado sem tratamento: ${g4.semTratamento.join("; ")}`);
  else if (!(typeof g4.headFinal === "string" && g4.headFinal.length >= 7 && head.startsWith(g4.headFinal))) falhas.push(`g4: Head final (${g4.headFinal ?? "ausente"}) não é o head atual`);
  condicoes.g4 = falhas.length === 0;
  return resultado(a, { ok: falhas.length === 0, head, rodada: null, condicoes, falhas, notas });
}

// `--publicar`: o veredito local do head da PR precisa estar verde; publica o que ainda não está na PR.
// Ordem: as recusas (antes de qualquer escrita), os `gm:parecer` que faltam, o tratamento `gm:g4 rodada=` e,
// por último, a reexecução do check `portao` do head.
function publicar({ a, gh, git, pr, ok, saida, rodada, pareceres, doDisco, todosLocais, dirComum, comentarios, autores }) {
  // O veredito é o do head exato da PR: o de um head revisado R nunca vale para H (o Portão local não herda).
  const veredito = lerVeredito(git, saida.head);
  const falhas = [...saida.falhas];
  if (!veredito) falhas.push(`veredito local: nenhum veredito para o head ${saida.head.slice(0, 9)} (rode --local nesse sha)`);
  else if (veredito.head !== saida.head || veredito.ok !== true) falhas.push("veredito local: o do head da PR não está verde");
  else if (veredito.pareceres_sha256 !== impressaoDosPareceres(doDisco, rodada.rodada)) falhas.push("veredito local: os pareceres da rodada mudaram depois do --local (rode --local de novo)");

  // #177: as outras rodadas (elos da cadeia e citadas por `já refutado em`), como o --local as julgou. Um elo da
  // cadeia de hoje que o veredito não traz, ou um sha que mudou, é recusa antes de qualquer escrita.
  const extras = Array.isArray(veredito?.extras) ? veredito.extras : [];
  // O card dos arquivos de `rodadas/`: o `--card`, senão o da PR (`Card: #n` conferido com a branch).
  const card = a.card ?? cardDaPrConferido(pr.body, pr.headRefName);
  if (veredito && rodada.rodada) {
    const julgadas = new Set(extras.map((x) => x?.rodada));
    const faltam = (rodada.cadeia ?? []).slice(1).map((e) => e.rodada).filter((r) => !julgadas.has(r));
    if (faltam.length > 0) falhas.push(`veredito local: a cadeia tem rodada(s) que o --local não julgou: ${faltam.join(", ")} (rode --local de novo)`);
    const agora = impressaoDosExtras({ rodadas: extras.map((x) => x?.rodada).filter((r) => typeof r === "string"), todosLocais, dirComum, card });
    for (const x of extras) {
      const atual = agora.find((y) => y.rodada === x?.rodada);
      if (!atual || atual.pareceres_sha256 !== x.pareceres_sha256 || atual.tratamento_sha256 !== x.tratamento_sha256) {
        falhas.push(`veredito local: a rodada ${x?.rodada} (cadeia ou citada) mudou depois do --local (rode --local de novo)`);
      }
    }
  }

  const notas = [...saida.notas];
  // O tratamento é lido UMA vez: os bytes conferidos contra o veredito são os enviados ao `gh`.
  let corpoTratamento = null;
  if (veredito && !rodada.rodada && a.tratamento !== null) notas.push("--tratamento ignorado: sem rodada; não publicado");
  if (veredito && rodada.rodada) {
    const julgado = veredito.tratamento_sha256 ?? null; // veredito de antes do campo: null
    if (a.tratamento === null) {
      if (julgado !== null) falhas.push("tratamento: o --local julgou um tratamento; passe o mesmo arquivo em --tratamento");
    } else {
      // Arquivo que sumiu depois do --local é recusa (1), como o arquivo trocado: nada é escrito.
      const texto = existsSync(resolve(a.tratamento)) ? lerArquivo(a.tratamento, "--tratamento") : null;
      corpoTratamento = texto === null ? null : corpoDoTratamento(texto, rodada.rodada);
      if (texto === null) falhas.push("tratamento: o arquivo julgado pelo --local não existe mais (rode --local de novo)");
      else if (sha256(corpoTratamento) !== julgado) falhas.push("tratamento: o arquivo mudou depois do --local (rode --local de novo)");
      else if (corpoTratamento.length > LIMITE_COMENTARIO) throw new ErroDeUso(`tratamento grande demais para um comentário (${corpoTratamento.length} caracteres)`);
    }
  }
  // Os tratamentos arquivados das outras rodadas, lidos uma vez (os bytes conferidos acima são os enviados).
  const corposExtras = [];
  if (falhas.length === 0 && ok) {
    for (const x of extras) {
      if (x.tratamento_sha256 === null) continue;
      const texto = lerRodadaDoArquivo({ dirComum, card, rodada: x.rodada });
      if (texto === null || sha256(texto) !== x.tratamento_sha256) {
        falhas.push(`veredito local: a rodada ${x.rodada} (cadeia ou citada) mudou depois do --local (rode --local de novo)`);
        continue;
      }
      if (texto.length > LIMITE_COMENTARIO) throw new ErroDeUso(`tratamento da rodada ${x.rodada} grande demais para um comentário (${texto.length} caracteres)`);
      corposExtras.push({ rodada: x.rodada, corpo: corpoDoTratamento(texto, x.rodada) });
    }
  }

  // #193: o repo pode ser público e um caminho de máquina num corpo entrega o usuário e a árvore de pastas. O
  // parecer sai na cópia publicável (o caminho do artefato e as raízes das worktrees trocados pelo que se sabe, o
  // resto pelo rótulo); o tratamento, escrito pela sessão, é recusado com o remédio. Todo corpo que esta execução
  // vai escrever é conferido aqui, antes de qualquer escrita, e os bytes conferidos são os enviados.
  const jaPublicados = new Set(lerPareceresDeComentarios({ comentarios, autores }).lidos.map((l) => l.parecer?.id_parecer).filter(Boolean));
  const raizes = raizesDasWorktrees(a.cwd);
  const corposPareceres = [];
  // Os de cada rodada extra (deduplicados) e, por último, os da escolhida; os já na PR ficam de fora.
  const aPublicar = [...extras.flatMap((x) => todosLocais.filter((p) => p.rodada === x.rodada)), ...pareceres.filter((p) => p.rodada === rodada.rodada)];
  const vistos = new Set(jaPublicados);
  for (const p of aPublicar) {
    if (vistos.has(p.id_parecer)) continue;
    vistos.add(p.id_parecer);
    corposPareceres.push({ id: p.id_parecer, rodada: p.rodada, papel: p.papel, corpo: corpoDoParecer(parecerPublicavel(p, { raizes })) });
  }
  for (const c of corposPareceres) {
    const nomes = caminhosDeMaquina(c.corpo);
    if (nomes.length > 0) falhas.push(`caminho de máquina no corpo de ${c.id} (${nomes.join(", ")}): nada publicado`);
  }
  // Tratamento já na PR, igual, de autor permitido: o --publicar não o reescreve (`igual`), então não é conferido.
  const jaNaPr = (corpo, r) => ultimoG4(comentarios, r, autores)?.body.trim() === corpo.trim();
  if (corpoTratamento !== null && rodada.rodada && !jaNaPr(corpoTratamento, rodada.rodada)) {
    const nomes = caminhosDeMaquina(corpoTratamento);
    if (nomes.length > 0) falhas.push(`caminho de máquina no corpo de tratamento ${rodada.rodada} (${nomes.join(", ")}): nada publicado; reescreva o arquivo de --tratamento sem o caminho e rode --local de novo`);
  }
  for (const c of corposExtras) {
    if (jaNaPr(c.corpo, c.rodada)) continue;
    const nomes = caminhosDeMaquina(c.corpo);
    if (nomes.length > 0) falhas.push(`caminho de máquina no tratamento arquivado da rodada ${c.rodada} (${nomes.join(", ")}): nada publicado; reescreva o arquivo dessa rodada em rodadas/ do card e rode --local de novo`);
  }
  if (falhas.length > 0 || !ok) return { ...saida, ok: false, falhas, notas, publicados: [], tratamento: null, check: null };

  const publicados = [];
  // Uma pasta por execução: duas publicações ao mesmo tempo não dividem o arquivo do corpo.
  const raizPublicacao = join(dirname(git.dirDePareceres()), "publicacao");
  mkdirSync(raizPublicacao, { recursive: true });
  const dir = mkdtempSync(join(raizPublicacao, "pub-"));
  // Publica os corpos conferidos acima (`corposPareceres`) da rodada pedida.
  const publicarPareceres = (r) => {
    for (const c of corposPareceres) {
      if (c.rodada !== r || jaPublicados.has(c.id)) continue;
      if (c.corpo.length > LIMITE_COMENTARIO) throw new ErroDeUso(`parecer ${c.id} grande demais para um comentário (${c.corpo.length} caracteres)`);
      const arquivo = join(dir, `${c.rodada}-${c.papel}.md`);
      writeFileSync(arquivo, c.corpo);
      const res = gh(["pr", "comment", a.pr, "--repo", a.repo, "--body-file", arquivo]);
      if (res.status !== 0) throw new ErroDeUso(`gh pr comment falhou em ${c.id}: ${res.stderr.trim()} (já publicados nesta execução: ${publicados.join(", ") || "nenhum"}; rodar de novo é seguro)`);
      jaPublicados.add(c.id);
      publicados.push(c.id);
    }
  };

  // Primeiro as outras rodadas (pareceres e tratamento de cada uma), por último a escolhida: o `gm:g4` dela fica
  // como o último comentário. Sem as outras na PR, o `merge-dev` (que só lê comentários) não fecha a cadeia nem
  // confere o `já refutado em`.
  const tratamentos = {};
  let editadoEm = null;
  const marcarEdicao = (pubT) => {
    if (pubT?.comentario) notas.push(`tratamento: o comentário ${pubT.comentario} (do login do gh) foi editado; o GitHub guarda o corpo anterior`);
    if (Number.isFinite(pubT?.editadoEm) && (editadoEm === null || pubT.editadoEm > editadoEm)) editadoEm = pubT.editadoEm;
  };
  for (const x of extras) {
    publicarPareceres(x.rodada);
    const c = corposExtras.find((y) => y.rodada === x.rodada);
    if (c) {
      const pubT = publicarTratamento({ a, gh, dir, corpo: c.corpo, rodada: x.rodada, comentarios, autores, publicados });
      tratamentos[x.rodada] = pubT.estado;
      marcarEdicao(pubT);
    }
  }
  publicarPareceres(rodada.rodada);

  const pubT = corpoTratamento === null ? null : publicarTratamento({ a, gh, dir, corpo: corpoTratamento, rodada: rodada.rodada, comentarios, autores, publicados });
  const tratamento = pubT?.estado ?? null;
  marcarEdicao(pubT);

  const check = reexecutarCheck({ a, gh, pr, head: saida.head, autores, falhas, notas, editadoEm });

  return { ...saida, ok: falhas.length === 0, falhas, notas, publicados, tratamento, tratamentos, check };
}

/** Espera total e intervalo (segundos) da execução em curso: inteiros ≥ 0 até o teto; fora disso, o padrão. */
export function configDaEspera(env = process.env) {
  const ler = (nome, padrao, teto) => {
    const v = env[nome];
    if (typeof v !== "string" || !/^[0-9]+$/.test(v.trim())) return padrao;
    const n = Number(v.trim());
    return n <= teto ? n : padrao;
  };
  return { espera: ler("BRAIN_PORTAO_ESPERA_S", 120, 600), intervalo: ler("BRAIN_PORTAO_INTERVALO_S", 10, 60) };
}

const dormir = (ms) => {
  if (ms > 0) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
};

/**
 * Reexecuta o check `portao` do head quando a execução mais recente (evento `pull_request`, na branch da PR)
 * começou antes do último `gm:parecer`/`gm:g4` permitido, qualquer que seja a conclusão: ela não leu os
 * comentários. Começou depois, ou está na fila → já os lê. Em curso e anterior → espera limitada. Não espera
 * o resultado da reexecução (o verde é do condutor e do `merge-dev.mjs`).
 */
function reexecutarCheck({ a, gh, pr, head, autores, falhas, notas, editadoEm = null }) {
  // Os comentários relidos depois das escritas: os que este --publicar criou entram no marco.
  const v = gh(["pr", "view", a.pr, "--repo", a.repo, "--json", "comments"]);
  if (v.status !== 0) {
    falhas.push(`check: gh pr view falhou antes de reexecutar o check: ${v.stderr.trim()}; rode --publicar de novo (idempotente)`);
    return { acao: "erro" };
  }
  // Depois das escritas, resposta que não é JSON também é falha `check:` (repetir é seguro), não erro de uso.
  const json = (texto, rotulo) => {
    try {
      return { valor: JSON.parse(texto) };
    } catch {
      return { erro: `${rotulo}: resposta que não é JSON` };
    }
  };
  const pv = json(v.stdout, "gh pr view");
  if (pv.erro !== undefined) {
    falhas.push(`check: ${pv.erro}; rode --publicar de novo (idempotente)`);
    return { acao: "erro" };
  }
  const relidos = pv.valor?.comments;
  // Um PATCH não muda o `createdAt`: a edição deste --publicar entra pelo `updated_at` que o GitHub devolveu, e
  // a de uma execução anterior (que morreu antes do rerun, ou saiu 1) pelo `updated_at` do REST do comentário
  // marcado `includesCreatedEdit`: o `gh pr view` não traz a data da edição.
  let marco = Number.isFinite(editadoEm) ? editadoEm : null;
  for (const c of Array.isArray(relidos) ? relidos : []) {
    if (typeof c?.body !== "string" || !(c.body.includes("<!-- gm:parecer") || c.body.includes("<!-- gm:g4"))) continue;
    if (!comentarioPermitido(c, autores)) continue;
    let t = Date.parse(c.createdAt);
    if (c.includesCreatedEdit === true) {
      const id = String(c.url ?? "").match(/#issuecomment-(\d+)$/)?.[1];
      const u = id ? gh(["api", `repos/${a.repo}/issues/comments/${id}`, "--jq", ".updated_at"]) : null;
      const editado = u && u.status === 0 ? Date.parse(u.stdout.trim()) : NaN;
      if (!Number.isFinite(editado)) {
        falhas.push(`check: não consegui ler a data da edição do comentário ${id ?? c.url ?? "sem url"}: ${u ? u.stderr.trim() || "updated_at ausente" : "sem id numérico na url"}; rode --publicar de novo (idempotente)`);
        return { acao: "erro" };
      }
      if (!Number.isFinite(t) || editado > t) t = editado;
    }
    if (Number.isFinite(t) && (marco === null || t > marco)) marco = t;
  }

  const listar = () => {
    const r = gh(["run", "list", "--repo", a.repo, "--workflow", WORKFLOW_PORTAO, "--commit", head, "--json", "databaseId,status,conclusion,event,headBranch,startedAt,createdAt", "--limit", "20"]);
    if (r.status !== 0) return { erro: r.stderr.trim() };
    const rl = json(r.stdout, "gh run list");
    if (rl.erro !== undefined) return { erro: rl.erro, naoJson: true };
    const linhas = rl.valor;
    const doHead = (Array.isArray(linhas) ? linhas : []).filter((x) => x?.event === "pull_request" && x?.headBranch === pr.headRefName);
    doHead.sort((x, y) => (Date.parse(x.createdAt) || 0) - (Date.parse(y.createdAt) || 0));
    return { run: doHead.at(-1) ?? null };
  };

  const { espera, intervalo } = configDaEspera();
  const limite = Date.now() + espera * 1000;
  for (;;) {
    const l = listar();
    if (l.erro !== undefined) {
      if (!l.naoJson && /HTTP 404|not found/i.test(l.erro)) {
        notas.push(`o repo não tem o workflow ${WORKFLOW_PORTAO} na branch padrão: nada a reexecutar`);
        return { acao: "sem-workflow" };
      }
      falhas.push(`check: gh run list falhou: ${l.erro}; rode --publicar de novo (idempotente)`);
      return { acao: "erro" };
    }
    const run = l.run;
    if (run === null) {
      notas.push(`nenhuma execução do portao para o head ${head.slice(0, 9)}; a que o evento pull_request criar lê os comentários`);
      return { acao: "sem-execucao" };
    }
    const id = run.databaseId;
    if (marco === null) {
      notas.push("nenhum gm:parecer/gm:g4 permitido na PR: nada que o check leia");
      return { acao: "nada-a-ler", run: id };
    }
    if (STATUS_NA_FILA.has(run.status)) {
      notas.push(`a execução ${id} ainda está na fila: lê os comentários quando rodar`);
      return { acao: "ja-le", run: id };
    }
    const inicio = Date.parse(run.startedAt);
    if (Number.isFinite(inicio) && inicio > marco) {
      notas.push(`a execução ${id} começou depois dos comentários: não reexecutada`);
      return { acao: "ja-le", run: id };
    }
    if (run.status !== "completed") {
      const resta = limite - Date.now();
      if (resta <= 0) {
        falhas.push(`check: a execução ${id} do portao começou antes dos comentários e ainda roda; rode --publicar de novo (idempotente)`);
        return { acao: "em-andamento", run: id };
      }
      dormir(Math.min(intervalo * 1000, resta));
      continue;
    }
    const r = gh(["run", "rerun", String(id), "--repo", a.repo]);
    if (r.status !== 0) {
      falhas.push(`check: gh run rerun falhou: ${r.stderr.trim()}; rode --publicar de novo (idempotente)`);
      return { acao: "erro", run: id };
    }
    notas.push(`a execução ${id} do portao começou antes dos comentários: reexecutada`);
    return { acao: "reexecutado", run: id };
  }
}

/**
 * Create-or-update do `gm:g4 rodada=<rodada>`. O comentário que vale é o último permitido da rodada (o que
 * `lerTratamento` lê): corpo igual → nada; do próprio login do `gh` → edita esse; de outro autor → cria um
 * novo, que vira o último, e o dele não é tocado. Só o arquivo da pasta `pub-*` vai para o `gh`.
 * Devolve `{ estado }` (`publicado`, `igual`, `atualizado`); o `atualizado` traz também o id do comentário e
 * `editadoEm`, o marco da edição para a reexecução do check.
 */
function publicarTratamento({ a, gh, dir, corpo, rodada, comentarios, autores, publicados }) {
  const falhou = (o, r) => new ErroDeUso(`${o} falhou no tratamento: ${r.stderr.trim()} (gm:parecer publicados nesta execução: ${publicados.join(", ") || "nenhum"}; rodar de novo é seguro)`);
  const arquivo = join(dir, `tratamento-${rodada}.md`);
  writeFileSync(arquivo, corpo);
  const ultimo = ultimoG4(comentarios, rodada, autores);
  const criar = () => {
    const r = gh(["pr", "comment", a.pr, "--repo", a.repo, "--body-file", arquivo]);
    if (r.status !== 0) throw falhou("gh pr comment", r);
    return { estado: "publicado" };
  };
  if (!ultimo) return criar();
  if (ultimo.body.trim() === corpo.trim()) return { estado: "igual" };
  const u = gh(["api", "user", "--jq", ".login"]);
  if (u.status !== 0 || u.stdout.trim() === "") throw new ErroDeUso(`gh api user falhou: ${u.stderr.trim() || "login vazio"} (gm:parecer publicados nesta execução: ${publicados.join(", ") || "nenhum"}; rodar de novo é seguro)`);
  if (String(ultimo.author?.login ?? "").toLowerCase() !== u.stdout.trim().toLowerCase()) return criar();
  const id = String(ultimo.url ?? "").match(/#issuecomment-(\d+)$/)?.[1];
  if (!id) throw new ErroDeUso("comentário gm:g4 sem id numérico na url");
  const r = gh(["api", "-X", "PATCH", `repos/${a.repo}/issues/comments/${id}`, "-F", `body=@${arquivo}`]);
  if (r.status !== 0) throw falhou("gh api -X PATCH", r);
  // O `updated_at` da resposta (relógio do GitHub) é o marco da edição; sem ele, um marco que reexecuta a
  // execução concluída e espera a em curso (nunca deixa passar a leitura do corpo antigo).
  let editadoEm = Number.MAX_SAFE_INTEGER;
  try {
    const t = Date.parse(JSON.parse(r.stdout)?.updated_at);
    if (Number.isFinite(t)) editadoEm = t;
  } catch {
    /* resposta sem JSON: fica o marco conservador */
  }
  return { estado: "atualizado", comentario: id, editadoEm };
}

/** O último comentário `gm:g4 rodada=<rodada>` de autor permitido (o que vale; `undefined` sem nenhum). */
function ultimoG4(comentarios, rodada, autores) {
  const marcador = new RegExp(`<!--\\s*gm:g4\\s+rodada=${rodada.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*-->`);
  return comentarios.filter((c) => typeof c?.body === "string" && marcador.test(c.body) && comentarioPermitido(c, autores)).at(-1);
}

/** As raízes de todas as worktrees do repo (`git worktree list --porcelain`); falhou → `[]`, sem erro (#193). */
function raizesDasWorktrees(cwd) {
  try {
    const r = spawnSync("git", ["worktree", "list", "--porcelain"], { encoding: "utf8", timeout: 120000, cwd });
    if (r.error || r.status !== 0) return [];
    return r.stdout.split("\n").filter((l) => l.startsWith("worktree ")).map((l) => l.slice("worktree ".length)).filter(Boolean);
  } catch {
    return [];
  }
}

function ehPontoDeEntrada() {
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (ehPontoDeEntrada()) main();
