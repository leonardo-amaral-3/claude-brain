// Protocolo de despacho da esteira (F4a do #113, E1 e E3): montar o prompt de uma sessão `claude -p` e julgar a
// linha final que ela devolve. Sem efeito colateral além de ler o arquivo do passo.
//
// Prompt novo:   [esteira passo=<id> card=<repo>#<n> fase=<k>]  +  conteúdo de passos/<id>.md  +  `Argumento: <arg>`
// Transição (E3): passo sem arquivo → `/gm-<skill> <arg>` pelo mapa abaixo (a F4c remove este caminho).
// Linha final:   PROXIMO: passo:<id> [args] | PARADA caso=<a-e>: <motivo> | FIM: <resumo>
//                (e, na transição, PROXIMO: /gm-… e PARADA: <motivo>, sem caso)
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { comoDisallowedTools } from "./proibidos.mjs";

export const CASOS = Object.freeze(["a", "b", "c", "d", "e"]);

// passo → skill de hoje (E3). `entregar --merge` cai no mesmo gm-ship, com a opção no argumento.
export const SKILL_DO_PASSO = Object.freeze({
  especificar: "gm-spec",
  planejar: "gm-plan-tasks",
  implementar: "gm-implement",
  entregar: "gm-ship",
});

export const PASSOS_PADRAO = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "esteira", "passos");

const idValido = (id) => typeof id === "string" && /^[a-z][a-z0-9-]*$/.test(id);

// Devolve {prompt, forma: "novo"|"antigo", passo, skill?}. `contexto` é o bloco de texto do despacho (onde
// trabalhar, regras da sessão) que vai depois do argumento.
export function montarPrompt({ passo, card, fase = 1, arg = "", contexto = "", passosDir = PASSOS_PADRAO }) {
  if (!idValido(passo)) throw new Error(`passo inválido: ${passo}`);
  const arquivo = join(passosDir, `${passo}.md`);
  const fim = contexto ? `\n${contexto.replace(/\n+$/, "")}\n` : "";
  if (existsSync(arquivo)) {
    const corpo = readFileSync(arquivo, "utf8").replace(/\n+$/, "");
    const cab = `[esteira passo=${passo} card=${card} fase=${fase}]`;
    return { prompt: `${cab}\n\n${corpo}\n\nArgumento: ${arg}\n${fim}`, forma: "novo", passo };
  }
  const skill = SKILL_DO_PASSO[passo];
  if (!skill) throw new Error(`passo sem arquivo em ${passosDir} e sem skill equivalente: ${passo}`);
  return { prompt: `/${skill} ${arg}\n${fim}`, forma: "antigo", passo, skill };
}

// Argumentos do `claude -p`. A camada do despacho do controle em três camadas: o que nunca roda.
export function argsClaude({ prompt, addDir }) {
  const a = ["-p", prompt, "--permission-mode", "auto", "--permission-prompts", "none"];
  if (addDir) a.push("--add-dir", addDir);
  a.push("--disallowedTools", ...comoDisallowedTools(), "--output-format", "json");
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
  if ((m = /^(PROXIMO|PARADA): (.+)$/.exec(ultima))) {
    if (m[1] === "PROXIMO" && !m[2].startsWith("/gm-")) return erro(`última linha: «${ultima.slice(0, 80)}»`);
    return { tipo: m[1], motivo: m[2], linha: ultima };
  }
  return erro(`última linha: «${ultima.slice(0, 80)}»`);
}

// Julga o texto JSON da saída do `claude -p` (`--output-format json`).
export function julgarSaida(textoJson) {
  const semLinha = (q) => ({ tipo: "erro", motivo: `saída sem linha de despacho (${q})` });
  if (textoJson == null) return semLinha("arquivo de saída ausente");
  let j;
  try {
    j = JSON.parse(textoJson);
  } catch {
    return semLinha("JSON ilegível");
  }
  if (j.is_error) return semLinha(`is_error verdadeiro${j.subtype ? `: ${j.subtype}` : ""}`);
  const ultima = String(j.result ?? "").split("\n").map((l) => l.trim()).filter(Boolean).pop() || "";
  return julgarLinha(ultima);
}
