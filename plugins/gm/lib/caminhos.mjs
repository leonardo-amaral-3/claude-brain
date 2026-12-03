// Onde as peças da esteira acham o que mora fora da própria pasta, nos DOIS layouts:
//   plugin   <raiz>/lib/config-efetiva.cjs   (plugins/gm/, ou o diretório do plugin instalado)
//   legado   <raiz>/hooks/config-efetiva.cjs (a instalação em ~/.claude, ou o repo antes do #105)
// A regra é a do primeiro que existir, nessa ordem. Quem chama diz quantos níveis separam a sua pasta
// da raiz (`subir`): de `skills/_esteira/` são 2, de `skills/_esteira/lib/` são 3.
//
// Este arquivo tem uma cópia byte a byte em `skills/_esteira/lib/caminhos.mjs` (a que a instalação
// legada leva junto com a skill); `scripts/config-efetiva-teste.mjs` confere que as duas são iguais.
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/** A pasta de quem chama, a partir do `import.meta.url` dele (ou de uma pasta, se já for uma). */
export function pastaDe(urlOuPasta) {
  return String(urlOuPasta).startsWith("file:") ? dirname(fileURLToPath(urlOuPasta)) : String(urlOuPasta);
}

/** Os dois candidatos, na ordem da regra (plugin primeiro, legado depois). */
export function candidatosConfigEfetiva(urlOuPasta, subir) {
  const raiz = join(pastaDe(urlOuPasta), ...Array(subir).fill(".."));
  return [join(raiz, "lib", "config-efetiva.cjs"), join(raiz, "hooks", "config-efetiva.cjs")];
}

/** O primeiro que existe; se nenhum, o do legado (o erro de quem carrega nomeia um caminho real). */
export function acharConfigEfetiva(urlOuPasta, subir, existe = existsSync) {
  const candidatos = candidatosConfigEfetiva(urlOuPasta, subir);
  return candidatos.find((c) => existe(c)) ?? candidatos[1];
}
