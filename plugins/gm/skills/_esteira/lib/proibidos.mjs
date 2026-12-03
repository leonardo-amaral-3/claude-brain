// A lista de `--disallowedTools` dos despachos (F2 do #113): o que uma sessão despachada nunca roda, qualquer
// que seja o papel. É a camada do despacho do controle em três camadas (a outra é o portão e a proteção da
// `dev`). Importada pela F4a (condutor) e pela F1 (painel) quando chegarem; até lá nada quebra.
//
// Cada entrada é um padrão de comando do `Bash`. `comoDisallowedTools()` devolve no formato do argumento
// `--disallowedTools` do `claude -p`: `Bash(<padrão>)`.
export const PROIBIDOS = Object.freeze([
  "git push * dev", // empurrar para a dev: a dev só recebe merge de PR com o portão verde
  "git push --force*", // reescrever histórico remoto
  "git branch -D*", // apagar branch sem checar se foi mesclada
  "gh api -X DELETE*", // qualquer deleção pela API
  "gh repo *", // configuração, visibilidade e deleção do repo
  "gh release *", // release é manual por desenho (R9, caso a)
  "gh api */merge*", // merge por fora do portão (`gh pr merge` passa pelo hook; a API, não)
]);

export const comoDisallowedTools = () => PROIBIDOS.map((p) => `Bash(${p})`);
