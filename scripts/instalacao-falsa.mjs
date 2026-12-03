// Monta, num diretório temporário, a MESMA instalação legada que o `install.sh` faz em `~/.claude`
// (skills com o nome de destino e `name:` reescrito, hooks na lista do manifesto), lendo o `manifesto.json`
// do repo. Os testes que precisam do layout instalado (`<casa>/skills`, `<casa>/hooks`) usam isto, em vez de
// copiar pastas do repo à mão: o de-para `origens` mora só no manifesto. Nunca toca a instalação viva.
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** O texto da SKILL.md com o `name:` do frontmatter trocado (o mesmo que o `com_nome` dos instaladores). */
export function comNome(texto, nome) {
  const linhas = texto.split("\n");
  let fm = false;
  let feito = false;
  return linhas
    .map((l, i) => {
      if (i === 0 && l === "---") { fm = true; return l; }
      if (fm && l === "---") { fm = false; return l; }
      if (fm && !feito && l.startsWith("name:")) { feito = true; return `name: ${nome}`; }
      return l;
    })
    .join("\n");
}

/** Instala em `<casa>/{skills,hooks}`. `so` limita a lista de skills e de hooks (nomes de destino). */
export function montarCasa(raiz, casa, { skills, hooks } = {}) {
  const m = JSON.parse(readFileSync(join(raiz, "manifesto.json"), "utf8"));
  mkdirSync(join(casa, "skills"), { recursive: true });
  mkdirSync(join(casa, "hooks"), { recursive: true });
  for (const nome of m.skills) {
    if (skills && !skills.includes(nome)) continue;
    const destino = join(casa, "skills", nome);
    cpSync(join(raiz, m.origens.skills[nome]), destino, { recursive: true });
    const md = join(destino, "SKILL.md");
    if (existsSync(md)) writeFileSync(md, comNome(readFileSync(md, "utf8"), nome));
  }
  for (const arq of m.hooks) {
    if (hooks && !hooks.includes(arq)) continue;
    cpSync(join(raiz, m.origens.hooks[arq], arq), join(casa, "hooks", arq));
  }
  return casa;
}
