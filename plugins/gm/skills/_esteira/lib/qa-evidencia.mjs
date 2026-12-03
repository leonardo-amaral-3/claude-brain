// A condição de QA do portão da F2 (R4, R5 e R6, com E2 e E3): dado o array de critérios (forma do
// contrato `### Critério`, o que a tool `criterio listar` da F3 devolve), o head da PR, a política `qa` e o
// log de falas, decide se o QA está provado. Só lê; nada aqui chama `gh`, `git` nem a rede.
//
// Regras:
//   - sem `qa` na política → "não se aplica" (e a saída diz isso);
//   - `verificado` vale só com evidência de `head` igual ao da PR e cada `sha256` conferindo com o arquivo;
//   - `pulado` vale só com `fala_id` que existe no log, `origem: "humano"` e `prompt_sha256` conferindo
//     com o `prompt` (a fala de despacho e a fala adulterada não liberam pulo);
//   - qualquer outro estado (`aberto`, `reprovado`, `inconclusivo`) recusa;
//   - sem critério nenhum, com `qa` declarado, recusa: não há o que provar.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

/** `<CLAUDE_HOME>/esteira/falas.jsonl`, com o mesmo CLAUDE_HOME do hook. */
export const caminhoDoLogDeFalas = (env = process.env) => join(env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude"), "esteira", "falas.jsonl");

const sha256 = (buffer) => createHash("sha256").update(buffer).digest("hex");
const mesmoSha = (a, b) => typeof a === "string" && typeof b === "string" && a.length >= 7 && b.length >= 7 && (a.startsWith(b) || b.startsWith(a));

/** Lê o log inteiro; linha quebrada é ignorada (um acréscimo truncado não derruba o portão). Id repetido: vale o primeiro. */
export function lerFalas({ caminho, ler = (c) => readFileSync(c, "utf8") }) {
  let texto;
  try {
    texto = ler(caminho);
  } catch {
    return new Map();
  }
  const falas = new Map();
  for (const linha of texto.split("\n")) {
    if (linha.trim() === "") continue;
    try {
      const f = JSON.parse(linha);
      // A primeira ocorrência de um id vale: uma linha acrescentada depois não reescreve a fala original.
      if (typeof f?.id === "string" && !falas.has(f.id)) falas.set(f.id, f);
    } catch {
      /* linha truncada */
    }
  }
  return falas;
}

/** Uma fala vale como pedido humano: origem "humano" e o hash confere com o prompt literal. */
export function falaHumanaValida(fala) {
  if (!fala) return "a fala não existe no log";
  if (fala.origem !== "humano") return `a fala é de origem ${fala.origem}: só fala humana libera pulo`;
  if (typeof fala.prompt !== "string" || sha256(Buffer.from(fala.prompt, "utf8")) !== fala.prompt_sha256) return "o hash da fala não confere com o prompt (log adulterado)";
  return null;
}

/**
 * A condição de QA. `lerArquivo(caminho) → Buffer` entra injetado (padrão: o disco), e `base` resolve
 * os caminhos relativos de `evidencia.arquivos`.
 * Devolve `{ aplica, ok, motivos[], resumo: {verificado, pulado}, nota }`.
 */
export function avaliarQa({ criterios, head, qa, falas, base = process.cwd(), lerArquivo = (c) => readFileSync(c) }) {
  if (!qa) return { aplica: false, ok: true, motivos: [], resumo: { verificado: 0, pulado: 0 }, nota: "o repo não declara `qa` na política: a condição de QA não se aplica" };
  const motivos = [];
  const resumo = { verificado: 0, pulado: 0 };
  if (!Array.isArray(criterios) || criterios.length === 0) {
    return { aplica: true, ok: false, motivos: ["a política declara `qa`, mas não há critério (passe --criterios com o que a tool `criterio listar` devolve)"], resumo, nota: null };
  }
  for (const c of criterios) {
    const rotulo = c?.id ?? c?.criterio ?? c?.texto?.slice?.(0, 40) ?? "(sem id)";
    if (c?.estado === "verificado") {
      const falha = conferirEvidencia(c, head, base, lerArquivo);
      if (falha) motivos.push(`${rotulo}: ${falha}`);
      else resumo.verificado++;
    } else if (c?.estado === "pulado") {
      if (typeof c.fala_id !== "string" || c.fala_id === "") motivos.push(`${rotulo}: pulado sem fala_id`);
      else {
        const falha = falaHumanaValida(falas.get(c.fala_id));
        if (falha) motivos.push(`${rotulo}: pulo recusado, ${falha}`);
        else resumo.pulado++;
      }
    } else motivos.push(`${rotulo}: estado ${c?.estado ?? "ausente"} (só verificado ou pulado liberam)`);
  }
  return { aplica: true, ok: motivos.length === 0, motivos, resumo, nota: null };
}

function conferirEvidencia(c, head, base, lerArquivo) {
  const ev = c.evidencia;
  if (!ev || typeof ev !== "object") return "verificado sem evidência";
  if (!mesmoSha(ev.head, head)) return `evidência velha: head ${String(ev.head ?? "ausente").slice(0, 9)}, a PR está em ${String(head).slice(0, 9)}`;
  if (!Array.isArray(ev.arquivos) || ev.arquivos.length === 0) return "evidência sem arquivos";
  if (!Array.isArray(ev.sha256) || ev.sha256.length !== ev.arquivos.length) return "evidência sem um sha256 por arquivo";
  for (let i = 0; i < ev.arquivos.length; i++) {
    let atual;
    try {
      atual = sha256(lerArquivo(resolve(base, ev.arquivos[i])));
    } catch {
      return `arquivo de evidência não lido: ${ev.arquivos[i]}`;
    }
    if (atual !== ev.sha256[i]) return `o arquivo ${ev.arquivos[i]} mudou desde a evidência (sha256 não confere)`;
  }
  return null;
}
