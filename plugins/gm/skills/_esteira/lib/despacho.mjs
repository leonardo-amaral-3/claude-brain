// Protocolo de despacho da esteira (F4a do #113, E1 e E3): montar o prompt de uma sessão `claude -p` e julgar a
// linha final que ela devolve. Sem efeito colateral além de ler o arquivo do passo.
//
// Prompt novo:   [esteira passo=<id> card=<repo>#<n> fase=<k>]  +  conteúdo de passos/<id>.md  +  `Argumento: <arg>`
// Passo sem arquivo é erro (a transição para `/gm-<skill>` acabou na F4c do #113).
// Linha final:   PROXIMO: passo:<id> [args] | PARADA caso=<a-e>: <motivo> | FIM: <resumo>
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { comoDisallowedTools } from "./proibidos.mjs";

export const CASOS = Object.freeze(["a", "b", "c", "d", "e"]);

export const PASSOS_PADRAO = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "esteira", "passos");

const idValido = (id) => typeof id === "string" && /^[a-z][a-z0-9-]*$/.test(id);

// Devolve {prompt, passo}. `contexto` é o bloco de texto do despacho (onde
// trabalhar, regras da sessão) que vai depois do argumento.
export function montarPrompt({ passo, card, fase = 1, arg = "", contexto = "", passosDir = PASSOS_PADRAO }) {
  if (!idValido(passo)) throw new Error(`passo inválido: ${passo}`);
  const arquivo = join(passosDir, `${passo}.md`);
  const fim = contexto ? `\n${contexto.replace(/\n+$/, "")}\n` : "";
  if (!existsSync(arquivo)) throw new Error(`passo sem arquivo em ${passosDir}: ${passo}`);
  const corpo = readFileSync(arquivo, "utf8").replace(/\n+$/, "");
  const cab = `[esteira passo=${passo} card=${card} fase=${fase}]`;
  return { prompt: `${cab}\n\n${corpo}\n\nArgumento: ${arg}\n${fim}`, passo };
}

// Argumentos do `claude -p`. A camada do despacho do controle em três camadas: o que nunca roda.
export function argsClaude({ prompt, addDir }) {
  const a = ["-p", prompt, "--permission-mode", "auto", "--permission-prompts", "none"];
  if (addDir) a.push("--add-dir", addDir);
  // `stream-json` escreve enquanto a sessão trabalha (o vigia do condutor mede o tamanho da saída); o `claude -p`
  // recusa `stream-json` sem `--verbose`, e com as mensagens parciais uma resposta longa também escreve bytes.
  a.push("--disallowedTools", ...comoDisallowedTools(), "--output-format", "stream-json", "--verbose", "--include-partial-messages");
  return a;
}

// Julga a última linha de texto. Devolve {tipo: "PROXIMO"|"PARADA"|"FIM"|"erro", motivo, linha, ...}.
export function julgarLinha(ultima) {
  const erro = (m) => ({ tipo: "erro", motivo: `saída sem linha de despacho (${m})` });
  let m;
  if ((m = /^PROXIMO: passo:([a-z][a-z0-9-]*)(?:\s+(.*))?$/.exec(ultima))) {
    return { tipo: "PROXIMO", motivo: `passo:${m[1]}${m[2] ? ` ${m[2]}` : ""}`, linha: ultima, passo: m[1], args: m[2] ?? "" };
  }
  if ((m = /^PARADA caso=(\S*?):\s*(.+)$/.exec(ultima))) {
    if (!CASOS.includes(m[1])) return erro(`caso «${m[1]}» fora de a-e`);
    return { tipo: "PARADA", motivo: m[2], linha: ultima, caso: m[1] };
  }
  if ((m = /^FIM: (.+)$/.exec(ultima))) return { tipo: "FIM", motivo: m[1], linha: ultima };
  return erro(`última linha: «${ultima.slice(0, 80)}»`);
}

// Lê o objeto de resultado da saída do `claude -p` nas duas formas: `json` (um objeto só: sessões adotadas de antes da
// troca, e os testes) ou `stream-json` (JSONL; vale o **último** evento `type:"result"`). Devolve o objeto ou null.
function objetoResultado(texto) {
  try {
    const j = JSON.parse(texto);
    // Um evento solto do stream (o `init` sozinho) não é resultado; o JSON da forma antiga sempre traz `result`.
    if (j && typeof j === "object" && !Array.isArray(j) && (j.type === "result" || "result" in j || "is_error" in j)) return j;
  } catch {
    // não é um JSON único: segue como stream
  }
  let ultimo = null;
  for (const linha of String(texto).split("\n")) {
    const l = linha.trim();
    if (!l.startsWith("{")) continue;
    try {
      const o = JSON.parse(l);
      if (o && o.type === "result") ultimo = o;
    } catch {
      // linha cortada (sessão morta no meio): ignora
    }
  }
  return ultimo;
}

// `true` quando a saída já tem o resultado final (o arquivo do `stream-json` cresce antes do fim da sessão).
export function temResultado(texto) {
  if (texto == null || texto === "") return false;
  return objetoResultado(texto) !== null;
}

// A linha `result` sozinha (JSON de uma linha), ou null: é o que o condutor guarda da saída depois de julgá-la (o
// `stream-json --verbose` traz a saída das ferramentas, que não fica em disco).
export function linhaResultado(texto) {
  if (texto == null || texto === "") return null;
  const j = objetoResultado(texto);
  return j ? JSON.stringify(j) : null;
}

// Julga a saída do `claude -p` (`--output-format json` ou `stream-json`).
export function julgarSaida(texto) {
  const semLinha = (q) => ({ tipo: "erro", motivo: `saída sem linha de despacho (${q})` });
  if (texto == null) return semLinha("arquivo de saída ausente");
  const j = objetoResultado(texto);
  // Uma linha só que não parseia é a forma `json` quebrada; várias linhas sem `result` é o stream incompleto.
  if (!j) return semLinha(String(texto).trim().includes("\n") ? "sem evento result no stream" : "JSON ilegível");
  if (j.is_error) return semLinha(`is_error verdadeiro${j.subtype ? `: ${j.subtype}` : ""}`);
  const ultima = String(j.result ?? "").split("\n").map((l) => l.trim()).filter(Boolean).pop() || "";
  return julgarLinha(ultima);
}
