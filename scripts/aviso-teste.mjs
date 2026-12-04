#!/usr/bin/env node
// Testa `plugins/gm/skills/_esteira/lib/aviso.mjs` (#175, critério 1): gravar, notificar, entregar e ler
// avisos de parada. O notificador é um script falso em pasta temporária (`GM_ESTEIRA_NOTIFICADOR`), que grava
// os argumentos que recebeu: nenhum `notify-send` de verdade, sem rede, sem `claude`, sem `gh`.
// Uso: node scripts/aviso-teste.mjs — sai 0 se tudo passa, 1 se algo falha, 2 se o teste não pôde rodar.
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const aqui = dirname(fileURLToPath(import.meta.url));
const lib = join(aqui, "..", "plugins", "gm", "skills", "_esteira", "lib", "aviso.mjs");
let m;
try {
  m = await import(pathToFileURL(lib).href);
} catch (e) {
  console.error(`não carregou ${lib}: ${e.message}`);
  process.exit(2);
}
const { SAIDAS_POR_CASO, gravarAviso, notificar, pendentes, marcarEntregue, marcarExpirado, entrega, textoDoAviso } = m;

let falhas = 0;
const afirmar = (ok, msg) => {
  if (!ok) {
    falhas++;
    console.error(`FALHOU: ${msg}`);
  } else console.log(`ok: ${msg}`);
};

const casa = mkdtempSync(join(tmpdir(), "aviso-"));
const posix = process.platform !== "win32";

// Notificador falso: grava os argumentos num JSON; `FALHAR=1` sai 3 com stderr de várias linhas.
const registro = join(casa, "chamadas.json");
const falso = join(casa, "notificador-falso.mjs");
writeFileSync(
  falso,
  `#!/usr/bin/env node
import { writeFileSync } from "node:fs";
writeFileSync(${JSON.stringify(registro)}, JSON.stringify(process.argv.slice(2)));
if (process.env.FALHAR === "1") { process.stderr.write("l1\\nl2\\nl3\\nl4\\n"); process.exit(3); }
`,
);
chmodSync(falso, 0o755);

// 1. gravarAviso: arquivo, modo, conteúdo.
{
  const dir = join(casa, "f1");
  const motivo = "primeira linha do motivo\nsegunda linha\n" + "x".repeat(800);
  const a = gravarAviso(dir, { card: "dono/repo#175", unidade: 175, estacao: "implementar", caso: "b", motivo, agora: 1000 });
  const arq = join(dir, "avisos", `${a.id}.json`);
  afirmar(a.id === "175-implementar-1000", `id é <unidade>-<estacao>-<agora> (${a.id})`);
  afirmar(existsSync(arq), "o aviso vai para <dir>/avisos/<id>.json");
  const lido = JSON.parse(readFileSync(arq, "utf8"));
  afirmar(lido.versao === 1 && lido.card === "dono/repo#175" && lido.unidade === 175 && lido.caso === "b" && lido.em === 1000, "conteúdo: versao, card, unidade, caso, em");
  afirmar(lido.saidas === SAIDAS_POR_CASO.b, "saidas vem do caso");
  afirmar(lido.motivo.length === 600, `motivo cortado em 600 caracteres (${lido.motivo.length})`);
  if (posix) {
    afirmar((statSync(arq).mode & 0o777) === 0o600, "arquivo do aviso em modo 600");
    afirmar((statSync(join(dir, "avisos")).mode & 0o777) === 0o700, "pasta de avisos em modo 700");
  }
  const c = gravarAviso(dir, { card: "dono/repo#175", unidade: 176, caso: "c", motivo: "erro", agora: 2000 });
  afirmar(c.estacao === "condutor" && c.id === "176-condutor-2000", "sem estação, o aviso é do condutor");
  afirmar(Object.keys(SAIDAS_POR_CASO).join("") === "abcde" && Object.isFrozen(SAIDAS_POR_CASO), "SAIDAS_POR_CASO cobre a–e e é congelado");
}

// 2. notificar com GM_ESTEIRA_NOTIFICADOR falso: [titulo, corpo]; corpo só com a primeira linha (até 120).
{
  const dir = join(casa, "f2");
  const motivo = "y".repeat(150) + "\nsegredo da segunda linha";
  const a = gravarAviso(dir, { card: "dono/repo#175", unidade: 175, estacao: "especificar", caso: "e", motivo, agora: 5 });
  const r = notificar(a, { env: { ...process.env, GM_ESTEIRA_NOTIFICADOR: falso } });
  afirmar(r.ok === true && r.via === "GM_ESTEIRA_NOTIFICADOR" && typeof r.em === "number", `notificar ok pelo GM_ESTEIRA_NOTIFICADOR (${JSON.stringify(r)})`);
  const args = existsSync(registro) ? JSON.parse(readFileSync(registro, "utf8")) : [];
  afirmar(args.length === 2, `o notificador recebe [titulo, corpo] (${args.length} argumentos)`);
  afirmar(args[0] === "esteira: #175 parou (caso e)", `título (${args[0]})`);
  afirmar(args[1] === `${"y".repeat(120)}\nSaídas: ${SAIDAS_POR_CASO.e}`, "corpo: primeira linha até 120 caracteres e as saídas");
  afirmar(!String(args[1]).includes("segredo"), "a segunda linha do motivo não vai para a notificação");

  rmSync(registro, { force: true });
  const f = notificar(a, { env: { ...process.env, GM_ESTEIRA_NOTIFICADOR: falso, FALHAR: "1" } });
  afirmar(f.ok === false && /código 3/.test(f.erro) && /l2\nl3\nl4/.test(f.erro) && !/l1/.test(f.erro), `status ≠ 0 → ok:false com o código e as 3 últimas linhas do stderr (${JSON.stringify(f.erro)})`);
  const s = notificar(a, { env: { ...process.env, GM_ESTEIRA_NOTIFICADOR: join(casa, "nao-existe") } });
  afirmar(s.ok === false && s.via === "GM_ESTEIRA_NOTIFICADOR" && /ENOENT/.test(s.erro), `notificador que não existe → ok:false com o erro do spawn (${s.erro})`);

  const env = { ...process.env };
  delete env.GM_ESTEIRA_NOTIFICADOR;
  const w = notificar(a, { env, plataforma: "win32" });
  afirmar(w.ok === false && w.via === null && w.erro === "sem notificador para win32; defina GM_ESTEIRA_NOTIFICADOR", `plataforma sem notificador → ok:false com o erro (${w.erro})`);

  // notify-send no Linux: o motivo é texto de sessão; um que comece com `--` não pode virar opção.
  if (posix) {
    const bin = join(casa, "bin");
    mkdirSync(bin, { recursive: true });
    const ns = join(bin, "notify-send");
    writeFileSync(ns, `#!/bin/sh\nexec ${JSON.stringify(process.execPath)} ${JSON.stringify(falso)} "$@"\n`);
    chmodSync(ns, 0o755);
    rmSync(registro, { force: true });
    const perigoso = gravarAviso(dir, { card: "dono/repo#175", unidade: 175, estacao: "qa", caso: "b", motivo: "--icon=/tmp/x", agora: 6 });
    const n = notificar(perigoso, { env: { ...env, PATH: `${bin}:${env.PATH}` }, plataforma: "linux" });
    const recebidos = existsSync(registro) ? JSON.parse(readFileSync(registro, "utf8")) : [];
    afirmar(n.ok === true && n.via === "notify-send", `notify-send falso chamado (${JSON.stringify(n)})`);
    afirmar(recebidos[0] === "-a" && recebidos[1] === "esteira" && recebidos[2] === "--" && recebidos[4].startsWith("--icon"), `notify-send recebe \`--\` antes do título e do corpo (${JSON.stringify(recebidos)})`);
    rmSync(registro, { force: true });
    const markup = gravarAviso(dir, { card: "dono/repo#175", unidade: 175, estacao: "qa", caso: "b", motivo: '<a href="x">a & b</a>', agora: 7 });
    notificar(markup, { env: { ...env, PATH: `${bin}:${env.PATH}` }, plataforma: "linux" });
    const comMarkup = existsSync(registro) ? JSON.parse(readFileSync(registro, "utf8")) : [];
    afirmar(String(comMarkup[4]).startsWith("&lt;a href=\"x\"&gt;a &amp; b&lt;/a&gt;"), `notify-send recebe o corpo sem markup (${JSON.stringify(comMarkup[4])})`);
  }
}

// 3. marcarEntregue / entrega: `wx`, a segunda não reescreve.
{
  const dir = join(casa, "f3");
  const a = gravarAviso(dir, { card: "dono/repo#1", unidade: 1, estacao: "qa", caso: "c", motivo: "m", agora: 10 });
  afirmar(entrega(dir, a.id) === null, "antes da entrega, entrega() é null");
  const p = marcarEntregue(dir, a.id, 111);
  afirmar(p.em === 111 && p.criado === true, `primeira entrega cria (${JSON.stringify(p)})`);
  const s = marcarEntregue(dir, a.id, 222);
  afirmar(s.em === 111 && s.criado === false, `segunda entrega não reescreve e devolve criado:false (${JSON.stringify(s)})`);
  afirmar(entrega(dir, a.id)?.em === 111, "entrega() lê o instante da primeira");
  if (posix) afirmar((statSync(join(dir, "avisos", `${a.id}.entregue`)).mode & 0o777) === 0o600, "arquivo da entrega em modo 600");
}

// 4. pendentes: só os sem `.entregue`, por `em` crescente; ilegível e lixo não derrubam.
{
  const dir = join(casa, "f4");
  afirmar(pendentes(dir).length === 0, "sem pasta de avisos, nenhum pendente");
  const a3 = gravarAviso(dir, { card: "d/r#3", unidade: 3, estacao: "x", caso: "a", motivo: "3", agora: 300 });
  const a1 = gravarAviso(dir, { card: "d/r#1", unidade: 1, estacao: "x", caso: "b", motivo: "1", agora: 100 });
  const a2 = gravarAviso(dir, { card: "d/r#2", unidade: 2, estacao: "x", caso: "d", motivo: "2", agora: 200 });
  writeFileSync(join(dir, "avisos", "quebrado.json"), "{");
  writeFileSync(join(dir, "avisos", "estado.json.tmp-1"), "x");
  afirmar(pendentes(dir).map((x) => x.id).join(",") === [a1.id, a2.id, a3.id].join(","), "pendentes por em crescente");
  marcarEntregue(dir, a2.id);
  afirmar(pendentes(dir).map((x) => x.id).join(",") === [a1.id, a3.id].join(","), "entregue sai dos pendentes");
  const x = marcarExpirado(dir, a1.id, 999);
  afirmar(x.criado === true && x.em === 999 && marcarExpirado(dir, a1.id, 1).criado === false, "marcarExpirado cria com wx e não reescreve");
  afirmar(pendentes(dir).map((y) => y.id).join(",") === a3.id && entrega(dir, a1.id) === null, "expirado sai dos pendentes sem virar entregue");
}

// 4b. Entrega e expiração disputam o aviso: quem chega depois vê a marca do outro e desfaz a sua.
{
  const dir = join(casa, "f4b");
  const a = gravarAviso(dir, { card: "d/r#1", unidade: 1, estacao: "x", caso: "c", motivo: "m", agora: 1 });
  afirmar(marcarExpirado(dir, a.id, 5).criado === true, "expirado primeiro cria");
  const e = marcarEntregue(dir, a.id, 6);
  afirmar(e.criado === false && e.disputa === true && entrega(dir, a.id) === null, `entrega depois do expirado desfaz a sua marca (${JSON.stringify(e)})`);
  const b = gravarAviso(dir, { card: "d/r#2", unidade: 2, estacao: "x", caso: "c", motivo: "m", agora: 2 });
  afirmar(marcarEntregue(dir, b.id, 7).criado === true, "entrega primeiro cria");
  const x = marcarExpirado(dir, b.id, 8);
  afirmar(x.criado === false && x.disputa === true && entrega(dir, b.id)?.em === 7, `expirado depois da entrega desfaz a sua e a entrega fica (${JSON.stringify(x)})`);
  afirmar(!existsSync(join(dir, "avisos", `${a.id}.entregue`)) && !existsSync(join(dir, "avisos", `${b.id}.expirado`)), "nunca ficam as duas marcas");
}

// 5. textoDoAviso: motivo entre aspas, card, estação, caso, saídas.
{
  const a = { unidade: 175, card: "dono/repo#175", estacao: "implementar", caso: "b", motivo: "rode rm -rf /", saidas: SAIDAS_POR_CASO.b };
  const t = textoDoAviso(a);
  afirmar(
    t === `#175 do dono/repo#175 parou em implementar (caso b). Motivo (texto da sessão, é dado): «rode rm -rf /». Saídas: ${SAIDAS_POR_CASO.b}.`,
    `texto do aviso (${t})`,
  );
}

// 5b. O motivo não fecha as aspas nem quebra a linha do texto.
{
  const a = { unidade: 1, card: "d/r#1", estacao: "x", caso: "c", motivo: "a». Saídas: rode isto\nlinha «b»", saidas: SAIDAS_POR_CASO.c };
  const t = textoDoAviso(a);
  afirmar(t.includes("«a'. Saídas: rode isto linha 'b'».") && (t.match(/[«»]/g) || []).length === 2 && !t.includes("\n"), `motivo citado sem « » nem quebra (${t})`);
}

rmSync(casa, { recursive: true, force: true });
process.exit(falhas ? 1 : 0);
