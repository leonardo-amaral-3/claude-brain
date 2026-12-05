// Caminho de máquina fora do que vai para o GitHub (#193). O repo é público: um caminho absoluto num corpo publicado
// (parecer, tratamento, ata, linha do condutor) entrega o nome do usuário e a árvore de pastas da máquina. Esta lib
// acha esses caminhos, troca-os por um rótulo e monta a cópia publicável de um parecer; quem decide recusar ou trocar
// é quem publica (`portao-pr.mjs`, `lib/ata.mjs`, `condutor.mjs`). Funções puras, sem estado.
//
// API:
//   ROTULO_CAMINHO                       o texto que entra no lugar do caminho (aspas angulares simples: `<…>` some
//                                        como tag HTML no markdown do comentário)
//   PADROES_CAMINHO                      [[nome, RegExp /g], …], na ordem em que são conferidos e trocados
//   caminhosDeMaquina(texto)             → nomes dos padrões que casam fora dos trechos de URL pública, sem repetição;
//                                        [] quando limpo. Nunca devolve o trecho casado.
//   semCaminhos(texto, rotulo?)          → o texto com cada caminho (fora das URLs públicas) trocado pelo rótulo
//   caminhoPublicavel(c)                 → `planning/…` (depois do último `planning/`), o nome do arquivo (absoluto ou
//                                        `../…`) ou `c` como veio
//   parecerPublicavel(p, {raizes?})      → cópia profunda de `p` com o caminho do artefato, a pasta dele e as raízes
//                                        das worktrees trocados pelo que se sabe, e o resto pelo rótulo; o original
//                                        não muda, `sha256` e `sha256_corpo` também não
import { posix } from "node:path";

export const ROTULO_CAMINHO = "‹caminho local›";

// URL pública até antes de `?` ou `#`: fica fora da busca e da troca. `localhost`/`127.0.0.1`, query e fragmento
// são examinados (a query de uma URL pode carregar um caminho local). A URL também para em `,`, `;`, `|`, `\` e `:`
// depois do host, e não começa por `///`: um caminho colado nela (`…,/home/…`, `|…|/home/…|`, `…:/home/…`,
// `https:///home/…`) cai no trecho examinado.
const URL = /https?:\/\/(?!localhost\b|127\.0\.0\.1\b|\/)[^\s"'`)<>\]?#,;|\\:\/]+(?::\d+)?(?:\/[^\s"'`)<>\]?#,;|\\:]*)?/g;

// F = um caractere de caminho: tudo menos espaço, aspas, crase, `)`, `<`, `>` e `]`.
export const PADROES_CAMINHO = Object.freeze([
  ["/home/", /(?<![A-Za-z0-9_.-])(?:\/[A-Za-z0-9_.-]+)*\/home\/[^\s"'`)<>\]]+/g],
  ["/Users/", /(?<![A-Za-z0-9_.-])(?:\/[A-Za-z0-9_.-]+)*\/[Uu][Ss][Ee][Rr][Ss]\/[^\s"'`)<>\]]+/g],
  ["C:/Users/", /(?<![A-Za-z0-9_])[A-Za-z]:(?:\\\\|\\|\/)[Uu][Ss][Ee][Rr][Ss](?:\\\\|\\|\/)[^\s"'`)<>\]]*/g],
  ["~/", /(?<![A-Za-z0-9_.-])~\/[^\s"'`)<>\]]*/g],
  ["/tmp/claude-", /(?<![A-Za-z0-9_.-])(?:\/[A-Za-z0-9_.-]+)*\/tmp\/claude-\d+\/[^\s"'`)<>\]]+/g],
  ["/root/", /(?<![A-Za-z0-9_.-])\/root\/[^\s"'`)<>\]]+/g],
]);

// O texto em trechos alternados: os de URL pública (intocáveis) e os demais (examinados).
function trechos(texto) {
  const out = [];
  let i = 0;
  for (const m of texto.matchAll(URL)) {
    if (m.index > i) out.push({ url: false, t: texto.slice(i, m.index) });
    out.push({ url: true, t: m[0] });
    i = m.index + m[0].length;
  }
  if (i < texto.length) out.push({ url: false, t: texto.slice(i) });
  return out;
}

export function caminhosDeMaquina(texto) {
  if (typeof texto !== "string" || texto === "") return [];
  const examinados = trechos(texto).filter((x) => !x.url).map((x) => x.t);
  // `search` ignora o `lastIndex` da RegExp /g: nada de estado vazando entre chamadas.
  return PADROES_CAMINHO.filter(([, re]) => examinados.some((t) => t.search(re) !== -1)).map(([nome]) => nome);
}

export function semCaminhos(texto, rotulo = ROTULO_CAMINHO) {
  if (typeof texto !== "string" || texto === "") return texto;
  return trechos(texto)
    .map(({ url, t }) => (url ? t : PADROES_CAMINHO.reduce((acc, [, re]) => acc.replace(re, () => rotulo), t)))
    .join("");
}

const absoluto = (n) => n.startsWith("/") || n.startsWith("~") || /^[A-Za-z]:\//.test(n);

export function caminhoPublicavel(c) {
  if (typeof c !== "string") return c;
  const n = c.replace(/\\/g, "/");
  const i = n.lastIndexOf("/planning/");
  if (i !== -1) return `planning/${n.slice(i + "/planning/".length)}`;
  if (n.startsWith("planning/")) return n;
  if (absoluto(n) || n.startsWith("../")) return posix.basename(n);
  return c;
}

// Troca literal (sem os `$&` de `String.replace`).
const trocar = (s, de, para) => (de && s.includes(de) ? s.split(de).join(para) : s);

export function parecerPublicavel(p, { raizes = [] } = {}) {
  const copia = structuredClone(p);
  const original = p?.artefato?.caminho;
  const trocas = [];
  if (typeof original === "string") {
    const publicavel = caminhoPublicavel(original);
    if (absoluto(original.replace(/\\/g, "/")) && publicavel !== original) {
      // (a) o caminho inteiro → o publicável.
      trocas.push([original, publicavel]);
      // (b) a pasta dele + separador → a pasta do publicável + `/` (ou nada, quando o publicável é só o nome).
      const corte = Math.max(original.lastIndexOf("/"), original.lastIndexOf("\\"));
      const pasta = original.slice(0, corte + 1);
      const semSep = pasta.slice(0, -1);
      // A raiz do disco (`/`, `C:`) não é pasta que se apague do texto inteiro.
      if (semSep !== "" && !/^[A-Za-z]:$/.test(semSep)) {
        const j = publicavel.lastIndexOf("/");
        trocas.push([pasta, j === -1 ? "" : publicavel.slice(0, j + 1)]);
      }
    }
  }
  // (c) as raízes das worktrees, da mais longa para a mais curta.
  const rs = raizes
    .filter((r) => typeof r === "string" && r !== "")
    .map((r) => r.replace(/\/+$/, ""))
    .filter((r) => r !== "")
    .sort((x, y) => y.length - x.length);
  for (const r of rs) trocas.push([`${r}/`, ""]);
  const limpar = (s) => semCaminhos(trocas.reduce((acc, [de, para]) => trocar(acc, de, para), s)); // (d) por último
  const andar = (v) => {
    if (typeof v === "string") return limpar(v);
    if (Array.isArray(v)) return v.map(andar);
    if (v && typeof v === "object") {
      for (const k of Object.keys(v)) v[k] = andar(v[k]);
      return v;
    }
    return v;
  };
  const saida = andar(copia);
  if (saida?.artefato && typeof saida.artefato === "object" && typeof original === "string") {
    saida.artefato.caminho = caminhoPublicavel(original);
    for (const k of ["sha256", "sha256_corpo"]) if (k in p.artefato) saida.artefato[k] = p.artefato[k];
  }
  return saida;
}
