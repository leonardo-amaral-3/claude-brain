#!/usr/bin/env node
// Testa skills/_esteira/lib/tratamento.mjs (R3 e R11) sem rede, sem git e sem framework:
// a consulta externa entra por funções injetadas.
// Uso: node scripts/portao-tratamento-teste.mjs
// Sai 0 se todos os cenários passam, 1 se algum falha.
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const aqui = dirname(fileURLToPath(import.meta.url));
const { autoresPermitidos, lerTratamento, validarTratamento, avaliarAchado, refutacaoAnteriorValida } = await import(
  join(aqui, "..", "plugins", "gm", "skills", "_esteira", "lib", "tratamento.mjs")
);

let falhas = 0;
function afirmar(ok, msg) {
  console.log(`  ${ok ? "ok  " : "FALHA"} ${msg}`);
  if (!ok) falhas++;
}

const RODADA = "codigo-aaaaaaaaaaaa-20261202T100000";
const A1 = `${RODADA}/revisor-1`;
const A2 = `${RODADA}/revisor-2`;
const A3 = `${RODADA}/arquiteto-1`;
const SHA_BOM = "1234567abcdef";
const SHA_FORA = "9999999fffff"; // squash/rebase: não está no histórico do head
const SHA_NA_DEV = "7777777aaaaa";

const parecerArq = {
  id_parecer: `${RODADA}/arquiteto`, rodada: RODADA, papel: "arquiteto", estado: "ok",
  divergencias: [{ achado_id: A1, papeis_a_favor: ["revisor"], papeis_contra: ["arquiteto"] }],
};
const ctx = {
  ehAncestralDoHead: (sha) => sha === SHA_BOM || sha === SHA_NA_DEV,
  estaNaBase: (sha) => sha === SHA_NA_DEV,
  card: (n) => ({ 10: { estado: "OPEN", citaPr: true }, 11: { estado: "CLOSED", citaPr: true }, 12: { estado: "OPEN", citaPr: false } })[n] ?? null,
  parecer: (id) => ({
    [`${RODADA}/arquiteto`]: parecerArq,
    [`${RODADA}/revisor`]: { id_parecer: `${RODADA}/revisor`, rodada: RODADA, papel: "revisor", estado: "ok", divergencias: [] },
    [`${RODADA}/seguranca`]: { id_parecer: `${RODADA}/seguranca`, rodada: RODADA, papel: "seguranca", estado: "falhou", divergencias: [] },
    // JSON de outro id que o comentário tenta passar por este
    [`${RODADA}/produto`]: { id_parecer: `${RODADA}/qa`, rodada: RODADA, papel: "qa", estado: "ok", divergencias: [] },
  })[id] ?? null,
};
const alta = { id: A1, severidade: "alta", papel: "revisor" };
const media = { id: A2, severidade: "media", papel: "revisor" };
const baixa = { id: A3, severidade: "baixa", papel: "arquiteto" };
const julga = (achado, linha) => avaliarAchado(achado, linha, ctx);

console.log("autor permitido (R11)");
{
  const dono = autoresPermitidos(undefined, "Dono-Do-Repo");
  const c = (login, assoc, corpo) => ({ author: { login }, authorAssociation: assoc, body: corpo });
  const corpo = `<!-- gm:g4 rodada=${RODADA} -->\n${A1}: corrigido em ${SHA_BOM}\n`;
  afirmar(dono.has("dono-do-repo"), "sem `autores` na política, o dono do repo é o autor padrão");
  const bom = lerTratamento({ comentarios: [c("dono-do-repo", "OWNER", corpo)], rodada: RODADA, autores: dono });
  afirmar(bom.comentarioEncontrado && bom.linhas.get(A1) === `corrigido em ${SHA_BOM}`, "comentário do dono com associação de escrita vale");
  const terceiro = lerTratamento({ comentarios: [c("intruso", "NONE", corpo)], rodada: RODADA, autores: dono });
  afirmar(!terceiro.comentarioEncontrado && terceiro.ignorados === 1, "comentário de autor não permitido é ignorado (e contado)");
  const logado = lerTratamento({ comentarios: [c("intruso", "OWNER", corpo)], rodada: RODADA, autores: dono });
  afirmar(!logado.comentarioEncontrado, "associação de escrita sem o login em `autores` não vale");
  const semEscrita = lerTratamento({ comentarios: [c("dono-do-repo", "CONTRIBUTOR", corpo)], rodada: RODADA, autores: dono });
  afirmar(!semEscrita.comentarioEncontrado, "login permitido sem associação de escrita não vale");
  const outraRodada = lerTratamento({ comentarios: [c("dono-do-repo", "OWNER", corpo)], rodada: "codigo-bbbbbbbbbbbb-20261202T110000", autores: dono });
  afirmar(!outraRodada.comentarioEncontrado, "comentário de outra rodada não vale para esta");
  const lote = lerTratamento({
    comentarios: [c("dono-do-repo", "OWNER", `<!-- gm:g4 rodada=${RODADA} -->\n- \`${A2}\`, ${A3}: aceito: estilo, sem risco\n`)],
    rodada: RODADA, autores: dono,
  });
  afirmar(lote.linhas.get(A2) === "aceito: estilo, sem risco" && lote.linhas.get(A3) === "aceito: estilo, sem risco", "`aceito` em lote: uma linha cobre vários ids");
}

console.log("achado sem linha");
afirmar(!julga(alta, undefined).ok && /sem linha/.test(julga(alta, undefined).motivo), "achado sem linha é recusado");

console.log("corrigido em <sha>");
afirmar(julga(media, `corrigido em ${SHA_BOM}`).ok, "sha ancestral do head e fora da dev vale");
afirmar(julga(media, `corrigido em \`${SHA_BOM}\`: ajustei o limite`).ok, "sha entre crases e nota depois vale");
afirmar(/não é ancestral/.test(julga(media, `corrigido em ${SHA_FORA}`).motivo ?? ""), "sha fora do range é recusado");
afirmar(!julga(media, `corrigido em ${SHA_FORA}`).ok, "squash/rebase: o sha que sumiu do histórico é recusado");
afirmar(/já estava na dev/.test(julga(media, `corrigido em ${SHA_NA_DEV}`).motivo ?? ""), "sha que já estava na dev não corrige a PR");

console.log("card #<n>");
afirmar(julga(media, "card #10").ok, "card aberto que cita a PR vale");
afirmar(/não está aberto/.test(julga(media, "card #11").motivo ?? ""), "card fechado é recusado");
afirmar(/não cita a PR/.test(julga(media, "card #12").motivo ?? ""), "card que não cita a PR é recusado");
afirmar(/não existe/.test(julga(media, "card #99").motivo ?? ""), "card inexistente é recusado");
afirmar(/card da própria PR/.test(avaliarAchado(media, "card #10", { ...ctx, cardDaPr: 10 }).motivo ?? ""), "card #n com o card da própria PR é recusado: não adia nada");
afirmar(avaliarAchado(media, "card #10", { ...ctx, cardDaPr: 117 }).ok, "outro card, com o card da PR conhecido, vale");
afirmar(/achado do seguranca não vai a card/.test(julga({ ...media, papel: "seguranca" }, "card #10").motivo ?? ""), "achado do seguranca em card # é recusado, mesmo com o card aberto e citando a PR");
{
  const { cardDaIssue, cardDoCorpoDaPr } = await import(join(aqui, "..", "plugins", "gm", "skills", "_esteira", "lib", "tratamento.mjs"));
  const aut = new Set(["dono"]);
  const de = (login, assoc, body) => ({ author: { login }, authorAssociation: assoc, body });
  afirmar(cardDaIssue({ state: "OPEN", author: { login: "dono" }, body: "vem da PR #7", comments: [] }, { pr: "7", autores: aut }).citaPr, "corpo do card aberto pelo autor permitido cita a PR");
  afirmar(!cardDaIssue({ state: "OPEN", author: { login: "estranho" }, body: "vem da PR #7", comments: [] }, { pr: "7", autores: aut }).citaPr, "corpo de card aberto por terceiro não conta como citação");
  afirmar(!cardDaIssue({ state: "OPEN", author: { login: "dono" }, body: "", comments: [de("estranho", "NONE", "#7")] }, { pr: "7", autores: aut }).citaPr, "comentário de terceiro citando a PR não conta");
  afirmar(cardDaIssue({ state: "OPEN", author: { login: "dono" }, body: "", comments: [de("dono", "OWNER", "/pull/7")] }, { pr: "7", autores: aut }).citaPr, "comentário do autor permitido citando a PR conta");
  const { cardDaPrConferido } = await import(join(aqui, "..", "plugins", "gm", "skills", "_esteira", "lib", "tratamento.mjs"));
  afirmar(cardDaPrConferido("Card: #9", "feat/9-x") === 9 && cardDaPrConferido("", "fix/9-x") === 9 && cardDaPrConferido("Card: #9", "topico") === 9, "card da PR: corpo e branch concordam, ou só um existe → ele");
  afirmar(cardDaPrConferido("Card: #10", "feat/9-x") === null, "card da PR: o corpo diverge da branch → desconhecido (null), e card #n é recusado");
  afirmar(cardDoCorpoDaPr("**Card:** #117\n\nresto") === 117 && cardDoCorpoDaPr("Card: #9") === 9 && cardDoCorpoDaPr("x\nCard: #9") === null, "o card da PR vem só da primeira linha do corpo");
}

console.log("refutado");
afirmar(julga(media, "refutado: o guard está em skills/x/y.mjs:42").ok, "media refutado com arquivo:linha vale");
afirmar(julga(media, "refutado: $ node t.mjs saiu 0").ok, "media refutado com a saída de um comando vale");
afirmar(/sem evidência/.test(julga(media, "refutado: não acho que seja problema").motivo ?? ""), "refutado sem arquivo:linha nem saída é recusado (o furo do `refutado:\\s*\\S.*`)");
afirmar(/exige `concorda/.test(julga(alta, "refutado: veja a/b.mjs:3").motivo ?? ""), "alta refutado sem `concorda` é recusado");
afirmar(julga(alta, `refutado: veja a/b.mjs:3 concorda: ${RODADA}/arquiteto`).ok, "alta refutado com `concorda` de outro papel, conforme o JSON, vale");
afirmar(/não existe/.test(julga(alta, `refutado: a/b.mjs:3 concorda: ${RODADA}/inexistente`).motivo ?? ""), "`concorda` de parecer que não existe é recusado");
afirmar(/não bate com o JSON/.test(julga(alta, `refutado: a/b.mjs:3 concorda: ${RODADA}/produto`).motivo ?? ""), "`concorda` que não bate com o JSON do parecer é recusado");
afirmar(/mesmo papel/.test(julga(alta, `refutado: a/b.mjs:3 concorda: ${RODADA}/revisor`).motivo ?? ""), "`concorda` do próprio papel do achado é recusado");
afirmar(/falhou/.test(julga(alta, `refutado: a/b.mjs:3 concorda: ${RODADA}/seguranca`).motivo ?? ""), "`concorda` de parecer `falhou` é recusado");
afirmar(/não registra discordância/.test(julga({ ...alta, id: `${RODADA}/revisor-9` }, `refutado: a/b.mjs:3 concorda: ${RODADA}/arquiteto`).motivo ?? ""), "o parecer citado precisa registrar a discordância deste achado");

console.log("refutado: já refutado em <id> (#177)");
{
  const ANTES = "codigo-0000000000aa-20261201T100000";
  const anterior = { id: `${ANTES}/revisor-3`, papel: "revisor", severidade: "media", titulo: "Laço sem   saída em  Função", arquivo: "a/b.mjs", linha: 40 };
  const ctxR = { ...ctx, refutadoAntes: (id) => (id === anterior.id ? anterior : null) };
  const atual = { id: A2, severidade: "media", papel: "revisor", titulo: "laço sem saída em funcao", arquivo: "a/b.mjs", linha: 48 };
  const julgaR = (achado, linha, c = ctxR) => avaliarAchado(achado, linha, c);
  const r = julgaR(atual, `refutado: já refutado em \`${anterior.id}\``);
  afirmar(r.ok && r.tratamento === "refutado" && r.detalhe === `já refutado em ${anterior.id}`, "o mesmo achado (título normalizado, linha a 8) já refutado: vale");
  afirmar(julgaR(atual, `refutado: ja refutado em ${anterior.id}`).ok, "aceita `ja` sem acento");
  afirmar(/retomar/.test(julgaR({ ...atual, titulo: `[retoma ${anterior.id}] laço sem saída em funcao` }, `refutado: já refutado em ${anterior.id}`).motivo ?? ""), "achado com `[retoma` é recusado");
  afirmar(/não verificável aqui/.test(julgaR(atual, `refutado: já refutado em ${anterior.id}`, ctx).motivo ?? ""), "sem ctx.refutadoAntes é recusado");
  afirmar(/não há refutação válida/.test(julgaR(atual, `refutado: já refutado em ${ANTES}/revisor-9`).motivo ?? ""), "id que não foi refutado antes é recusado");
  afirmar(/mesma rodada/.test(julgaR(atual, `refutado: já refutado em ${A1}`).motivo ?? ""), "id da mesma rodada é recusado");
  for (const [rotulo, mudanca, motivo] of [
    ["outro papel", { papel: "arquiteto" }, /outro papel/],
    ["outro arquivo", { arquivo: "a/c.mjs" }, /outro arquivo/],
    ["um com arquivo e o outro sem", { arquivo: null }, /outro arquivo/],
    ["linha a 11", { linha: 51 }, /mais de 10/],
    ["título diferente", { titulo: "laço sem saída em outra" }, /outro título/],
  ]) {
    const x = julgaR({ ...atual, ...mudanca }, `refutado: já refutado em ${anterior.id}`);
    afirmar(!x.ok && motivo.test(x.motivo ?? ""), `não corresponde (${rotulo}) → recusado`);
  }
  const semLugar = { ...anterior, arquivo: null, linha: null };
  afirmar(julgaR({ ...atual, arquivo: null, linha: null }, `refutado: já refutado em ${anterior.id}`, { ...ctxR, refutadoAntes: () => semLugar }).ok, "os dois sem arquivo nem linha: corresponde pelo papel e título");
  const altaAtual = { ...atual, id: A1, severidade: "alta" };
  afirmar(/exige também `concorda/.test(julgaR(altaAtual, `refutado: já refutado em ${anterior.id}`).motivo ?? ""), "alta já refutado sem `concorda` da rodada atual é recusado");
  afirmar(julgaR(altaAtual, `refutado: já refutado em ${anterior.id} concorda: ${RODADA}/arquiteto`).ok, "alta já refutado com `concorda` da rodada atual vale");
  afirmar(/outra rodada|não existe/.test(julgaR(altaAtual, `refutado: já refutado em ${anterior.id} concorda: ${ANTES}/arquiteto`).motivo ?? ""), "alta: o `concorda` precisa ser da rodada atual");
}

console.log("refutação anterior reavaliada (#177, seguranca-2 e revisor-3 da rodada de código)");
{
  const ANTES = "codigo-0000000000bb-20261201T100000";
  const ant = { id: `${ANTES}/revisor-1`, papel: "revisor", severidade: "media", titulo: "t", arquivo: "a/b.mjs", linha: 4 };
  afirmar(refutacaoAnteriorValida(ant, "refutado: a/b.mjs:4 cobre o caso", ctx) === ant, "refutação anterior com evidência → vale");
  afirmar(refutacaoAnteriorValida(ant, "refutado: não acho que seja", ctx) === null, "refutação anterior sem evidência → não vale");
  afirmar(refutacaoAnteriorValida(ant, "corrigido em abc1234", ctx) === null, "linha que não é refutado → não vale");
  afirmar(refutacaoAnteriorValida(null, "refutado: a/b.mjs:4", ctx) === null, "achado ausente → não vale");
  const antAlta = { ...ant, severidade: "alta" };
  afirmar(refutacaoAnteriorValida(antAlta, "refutado: a/b.mjs:4 cobre", ctx) === null, "alta anterior refutado sem `concorda` → não vale");
  // Ciclo de `já refutado em`: A cita B e B cita A.
  const B = "codigo-0000000000cc-20261201T110000";
  const antB = { ...ant, id: `${B}/revisor-1` };
  const linhas = new Map([[ant.id, `refutado: já refutado em ${antB.id}`], [antB.id, `refutado: já refutado em ${ant.id}`]]);
  const achados = new Map([[ant.id, ant], [antB.id, antB]]);
  const ctxCiclo = { ...ctx, refutadoAntes: (id, c) => refutacaoAnteriorValida(achados.get(id) ?? null, linhas.get(id), c) };
  afirmar(refutacaoAnteriorValida(ant, linhas.get(ant.id), ctxCiclo) === null, "ciclo de `já refutado em` → não vale (sem laço infinito)");
}

console.log("aceito");
afirmar(julga(baixa, "aceito: nome de variável, sem risco").ok, "aceito em achado baixa vale");
afirmar(/só vale para achado baixa/.test(julga(media, "aceito: deixa").motivo ?? ""), "aceito em achado que não é baixa é recusado");
afirmar(!julga(alta, "aceito: deixa").ok, "aceito em achado alta é recusado");
afirmar(!julga(baixa, "talvez depois").ok, "tratamento que ninguém reconhece é recusado");

console.log("o R3 inteiro");
{
  const linhas = new Map([[A1, `refutado: a/b.mjs:3 concorda: ${RODADA}/arquiteto`], [A3, "aceito: ok"]]);
  const r = validarTratamento({ achados: [alta, media, baixa], linhas, ctx });
  afirmar(!r.ok && r.pendentes.length === 1 && r.pendentes[0].id === A2, "um achado sem linha derruba o conjunto, e só ele é apontado");
  linhas.set(A2, `corrigido em ${SHA_BOM}`);
  const r2 = validarTratamento({ achados: [alta, media, baixa], linhas, ctx });
  afirmar(r2.ok && r2.tratados.length === 3, "com todos tratados, o portão libera");
  afirmar(validarTratamento({ achados: [], linhas: new Map(), ctx }).ok, "sem achados não há o que tratar");
}

console.log(falhas === 0 ? "\ntudo certo" : `\n${falhas} falha(s)`);
process.exit(falhas === 0 ? 0 : 1);
