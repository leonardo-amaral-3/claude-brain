#!/usr/bin/env bash
# Sincroniza este repo com a instalacao viva em ~/.claude. Equivalente ao sync.ps1.
#
#   ./sync.sh status   o que esta diferente, sem escrever nada
#   ./sync.sh pull     ~/.claude + brain-mcp  ->  repo   (antes de commitar)
#   ./sync.sh push     repo -> ~/.claude + brain-mcp     (depois de um git pull)
#
#   ./sync.sh push --sobrescrever    nao pergunta ao trocar a origem da instalacao
#   ./sync.sh push --remover-antigas remove da instalacao o que o manifesto.json lista em `antigas`
#
# O manifesto.json (na raiz do repo) diz o que a instalacao leva (skills e hooks) e o que saiu dela
# (`antigas`). O `status` e o `push` listam o que saiu e continua instalado; o `push` so remove com
# --remover-antigas, sem pergunta (roda tambem sem terminal), e nunca toca o que nao esta em `antigas`.
#
# A instalacao e uma so e as worktrees sao varias. O push anota em ~/.claude/brain-sync-origem.txt
# de qual pasta e branch ele veio, e pergunta antes de sobrescrever a instalacao de outra origem.
#
# O CLAUDE.md do workspace (workspaces/pessoal/CLAUDE.md, so quando a pasta acima do repo se chama
# `pessoal`) e MONTADO, nao copiado: o repo guarda so a parte generica, com uma linha marcadora, e o
# `push` instala generico + CLAUDE.privado.md (local, nunca versionado, na pasta do workspace, ao
# lado do CLAUDE.md instalado) no lugar da marcadora. O `pull` faz o inverso e nunca escreve o
# privado; o `status` compara so a parte generica.
#
# Nunca entra na sincronia: brain.config.json, ~/.claude/brain-workspaces.json, o proprio
# brain-sync-origem.txt (pessoais de cada maquina) e a pasta data/ (o indice, que se reconstroi).
set -euo pipefail

USO="uso: $0 [status|pull|push] [--sobrescrever] [--remover-antigas]"
ACAO=""
SOBRESCREVER=0
REMOVER_ANTIGAS=0
for arg in "$@"; do
  case "$arg" in
    --sobrescrever) SOBRESCREVER=1 ;;
    --remover-antigas) REMOVER_ANTIGAS=1 ;;
    -h|--help) echo "$USO"; exit 0 ;;
    -*) echo "opcao desconhecida: $arg" >&2; echo "$USO" >&2; exit 2 ;;
    *) if [ -z "$ACAO" ]; then ACAO="$arg"; else echo "$USO" >&2; exit 2; fi ;;
  esac
done
ACAO="${ACAO:-status}"
case "$ACAO" in status|pull|push) ;; *) echo "$USO" >&2; exit 2 ;; esac
if [ "$REMOVER_ANTIGAS" -eq 1 ] && [ "$ACAO" != push ]; then echo "--remover-antigas so vale no push" >&2; exit 2; fi

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CLAUDE_HOME="${CLAUDE_CONFIG_DIR:-$HOME/.claude}"

# ------------------------------------------------- o manifesto: o que a instalacao leva e o que saiu
# Lista de uma chave do manifesto.json (skills, hooks, antigas.skills, antigas.hooks), separada por espaco.
MANIFESTO="$REPO/manifesto.json"
[ -f "$MANIFESTO" ] || { echo "erro: $MANIFESTO nao existe; sem ele nao sei o que a instalacao leva." >&2; exit 2; }
manifesto() {
  node -e '
    const m = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
    let v = m;
    for (const c of process.argv[2].split(".")) v = (v || {})[c];
    // skills e hooks viram caminho de copia: so nome simples, sem / nem .. nem espaco.
    const ruim = (["skills", "hooks"].includes(process.argv[2]) && Array.isArray(v) ? v : []).filter((n) => typeof n !== "string" || !/^[A-Za-z0-9_][A-Za-z0-9._-]*$/.test(n));
    if (ruim.length) { process.stderr.write("erro: nome invalido em " + process.argv[2] + " do manifesto.json: " + JSON.stringify(ruim) + "\n"); process.exit(2); }
    process.stdout.write(Array.isArray(v) ? v.join(" ") : "");' "$MANIFESTO" "$1"
}

# De onde sai no repo um nome do manifesto (origens.<tipo>.<nome>): pasta relativa a raiz do repo,
# nunca absoluta nem com `..` (e caminho de copia).
origem_de() {
  node -e '
    const m = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
    const o = ((m.origens || {})[process.argv[2]] || {})[process.argv[3]];
    if (typeof o !== "string" || o === "" || o.startsWith("/") || /(^|[\\/])\.\.([\\/]|$)/.test(o) || /^[A-Za-z]:/.test(o)) {
      process.stderr.write("erro: origens." + process.argv[2] + "." + process.argv[3] + " do manifesto.json ausente ou invalida\n"); process.exit(2);
    }
    process.stdout.write(o);' "$MANIFESTO" "$1" "$2"
}

# O `name:` da SKILL.md e o nome da pasta onde ela esta: no repo a pasta e `triage`, na instalacao e
# `gm-triage`. Escreve no stdout o arquivo com o `name:` do frontmatter trocado por $2.
com_nome() {
  awk -v n="$2" '
    NR == 1 && $0 == "---" { fm = 1; print; next }
    fm && $0 == "---" { fm = 0; print; next }
    fm && !feito && /^name:/ { print "name: " n; feito = 1; next }
    { print }' "$1"
}
MANIFESTO_SKILLS="$(manifesto skills)" || { echo "erro: $MANIFESTO ilegivel." >&2; exit 2; }
HOOKS_VERSIONADOS="$(manifesto hooks)" || exit 2
ANTIGAS_SKILLS="$(manifesto antigas.skills)"
ANTIGAS_HOOKS="$(manifesto antigas.hooks)"
[ -n "$MANIFESTO_SKILLS" ] && [ -n "$HOOKS_VERSIONADOS" ] || { echo "erro: $MANIFESTO sem skills ou sem hooks." >&2; exit 2; }

# ------------------------------------------------- de qual worktree veio a instalacao viva
# O destino e unico e global (~/.claude) e as worktrees sao varias: sem marcador, a ultima que
# rodar `push` enterra o dogfood da outra em silencio. Este arquivo fica fora do git de
# proposito - descreve esta maquina, nao o repo -, e por morar na raiz de ~/.claude nao cai em
# nenhum dos pares abaixo (que sao skills/<nome> e uma lista fixa em hooks/).
MARCADOR="$CLAUDE_HOME/brain-sync-origem.txt"

# Windows escreve o mesmo caminho de dois jeitos (C:\x no PowerShell, /c/x aqui). Minusculas,
# barras normais e sem o dois-pontos do drive fazem os dois scripts baterem no mesmo texto.
normaliza_caminho() {
  local c="${1//\\//}"                 # barra invertida do Windows vira barra normal
  printf '%s' "$c" | tr 'A-Z' 'a-z' | sed -e 's|:||g' -e 's|^/*||' -e 's|/*$||'
}

# O sync.ps1 escreve este mesmo arquivo; o tr tira o \r se ele aparecer, senao o caminho nao bate.
campo_marcador() { [ -f "$MARCADOR" ] || return 0; sed -n "s|^$1=||p" "$MARCADOR" | tr -d '\r' | tail -n 1; }

branch_atual() { git -C "$REPO" rev-parse --abbrev-ref HEAD 2>/dev/null || true; }

registra_origem() {
  mkdir -p "$(dirname "$MARCADOR")"
  {
    echo '# De qual pasta veio a instalacao viva em ~/.claude. Escrito pelo `sync push`.'
    echo '# Fora do git de proposito: descreve esta maquina, nao o repo. Apagar so faz o'
    echo '# proximo push nao ter com o que comparar - ele se reescreve no push seguinte.'
    echo "worktree=$REPO"
    echo "branch=$BRANCH_AGORA"
    echo "data=$(date '+%Y-%m-%d %H:%M:%S')"
  } > "$MARCADOR"
  echo "Origem registrada: $MARCADOR"
}

# Onde esta o brain instalado: a verdade ja esta no MCP registrado (args[0] = .../dist/index.js).
BRAIN_DIR="${BRAIN_DIR:-}"
if [ -z "$BRAIN_DIR" ] && [ -f "$HOME/.claude.json" ]; then
  BRAIN_DIR="$(node -e '
    try {
      const c = require(process.env.HOME + "/.claude.json");
      const a = c.mcpServers && c.mcpServers.brain && c.mcpServers.brain.args[0];
      if (a) process.stdout.write(require("path").dirname(require("path").dirname(a)));
    } catch {}' 2>/dev/null || true)"
fi
# Arquivos do consumidor (golden set, casos do smoke) que moram na instalacao e nunca no repo publico:
# nem o status os compara, nem o pull os traz, nem o push os apaga. Casa pelo nome do arquivo.
PRIVADOS=" $(manifesto privados) "
PACOTE_REL="$(node -e 'const m=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));process.stdout.write((m.origens&&m.origens.pacote)||"packages/brain-mcp")' "$MANIFESTO")"
[ -n "$BRAIN_DIR" ] || BRAIN_DIR="$REPO/$PACOTE_REL"

# Pares "origem_no_repo :: destino_vivo :: lista opcional de arquivos".
# Sem a lista, a subarvore inteira entra.
pares=()
# As skills e os hooks vem do manifesto.json, e nao da pasta: pasta de skills/ fora do manifesto nao
# e instalada (o status avisa).
# A pasta de origem de cada skill e de cada hook vem de `origens` do manifesto (plugins/<plugin>/...).
for nome in $MANIFESTO_SKILLS; do
  orig="$(origem_de skills "$nome")" || exit 2
  [ -d "$REPO/$orig" ] || { echo "aviso: o manifesto lista a skill $nome, que nao existe em $orig." >&2; continue; }
  pares+=("$REPO/$orig::$CLAUDE_HOME/skills/$nome::")
done
# Lista fixa, e nao a pasta inteira: a instalacao guarda copia de seguranca (.bak, .pre-detach)
# e pode ter hook de terceiro. A mesma lista e o gabarito do relato de orfao la embaixo. Um par por hook:
# eles saem de duas pastas (plugins/brain/hooks e plugins/gm/hooks).
for arq in $HOOKS_VERSIONADOS; do
  orig="$(origem_de hooks "$arq")" || exit 2
  pares+=("$REPO/$orig::$CLAUDE_HOME/hooks::$arq")
done

if [ "$(cd "$REPO/$PACOTE_REL" && pwd)" = "$(cd "$BRAIN_DIR" 2>/dev/null && pwd || echo x)" ]; then
  echo "brain-mcp: o registrado E o deste repo - nada a sincronizar nele."
elif [ -d "$BRAIN_DIR" ]; then
  pares+=("$REPO/$PACOTE_REL/src::$BRAIN_DIR/src::")
  pares+=("$REPO/$PACOTE_REL/scripts::$BRAIN_DIR/scripts::")
  pares+=("$REPO/$PACOTE_REL::$BRAIN_DIR::package.json package-lock.json tsconfig.json README.md")
else
  echo "brain-mcp: nao achei em $BRAIN_DIR - defina BRAIN_DIR=... " >&2
fi

# Rascunho local nao e divergencia: .bak/.orig/.tmp so poluiriam o status.
relativos() {
  local raiz="$1" lista="$2"
  [ -d "$raiz" ] || return 0
  if [ -n "$lista" ]; then
    for f in $lista; do [ -f "$raiz/$f" ] && echo "$f"; done
    return 0
  fi
  ( cd "$raiz" && find . -type f \
      ! -name '*.bak' ! -name '*.orig' ! -name '*.tmp' ! -name '.DS_Store' \
      | sed 's|^\./||' ) | while IFS= read -r f; do
    case "$PRIVADOS" in *" ${f##*/} "*) ;; *) echo "$f" ;; esac
  done
}

# SKILL.md de skill: no repo a pasta e `triage`, instalada e `gm-triage`, e o `name:` segue a pasta.
# `eh_skill_md` vale para <...>/skills/<nome>/SKILL.md ou <...>/plugins/<p>/skills/<nome>/SKILL.md.
eh_skill_md() { [ "$(basename "$1")" = SKILL.md ] && [ "$(basename "$(dirname "$(dirname "$1")")")" = skills ]; }
# O que o arquivo do repo e depois de instalado ($1 = repo, $2 = onde vai): com o `name:` do destino.
como_instalado() {
  if [ -f "$1" ] && eh_skill_md "$1" && eh_skill_md "$2"; then
    com_nome "$1" "$(basename "$(dirname "$2")")" > "$WS_TMP/como-instalado.$$" && echo "$WS_TMP/como-instalado.$$"
  else echo "$1"; fi
}
# O que o arquivo instalado e no repo ($1 = instalado, $2 = onde vai no repo): com o `name:` da pasta de la.
como_no_repo() {
  if [ -f "$1" ] && eh_skill_md "$1" && eh_skill_md "$2"; then
    com_nome "$1" "$(basename "$(dirname "$2")")" > "$WS_TMP/como-no-repo.$$" && echo "$WS_TMP/como-no-repo.$$"
  else echo "$1"; fi
}

soma() { [ -f "$1" ] && (sha256sum "$1" 2>/dev/null || shasum -a 256 "$1") | cut -d' ' -f1 || echo ''; }

# ------------------------------------------------- CLAUDE.md do workspace: generico no repo, privado local
# O repo e publico; o CLAUDE.md instalado tem coordenadas do repo privado. @import nao serve (e
# ignorado em silencio em subpasta e worktree), entao o push monta e o pull desmonta.
WS_ATIVO=0
WS_DIR="$(dirname "$REPO")"
[ "$(basename "$WS_DIR")" = pessoal ] && WS_ATIVO=1
WS_REPO="$REPO/workspaces/pessoal/CLAUDE.md"
WS_VIVO="$WS_DIR/CLAUDE.md"
WS_PRIV="$WS_DIR/CLAUDE.privado.md"
WS_MARCA='<!-- privado: CLAUDE.privado.md entra aqui -->'
WS_INI='<!-- privado:inicio CLAUDE.privado.md (edite o arquivo local e rode sync push, nao aqui) -->'
WS_FIM='<!-- privado:fim -->'
WS_TMP="$(mktemp -d)"
trap 'rm -rf "$WS_TMP"' EXIT
aviso() { echo "aviso: $*" >&2; }

# Instalado -> generico: troca o bloco inicio..fim pela marcadora. Sem bloco, devolve como esta.
# Codigo 2 quando o bloco esta torto (orfao, repetido, fim antes do inicio).
ws_desmonta() {
  local f="$1" ini fim
  ini="$(grep -c '^<!-- privado:inicio ' "$f" || true)"
  fim="$(grep -cx '<!-- privado:fim -->' "$f" || true)"
  if [ "$ini" -eq 0 ] && [ "$fim" -eq 0 ]; then cat "$f"; return 0; fi
  [ "$ini" -eq 1 ] && [ "$fim" -eq 1 ] || return 2
  awk -v m="$WS_MARCA" '
    /^<!-- privado:inicio /     { if (s || d) bad = 1; s = 1; print m; next }
    $0 == "<!-- privado:fim -->" { if (!s || d) bad = 1; d = 1; s = 0; next }
    !s                          { print }
    END                         { exit bad ? 2 : 0 }' "$f"
}

# O miolo do bloco privado instalado (entre os delimitadores, sem eles).
ws_miolo() {
  awk '$0 == "<!-- privado:fim -->" { s = 0 } s { print } /^<!-- privado:inicio / { s = 1 }' "$1"
}

# Generico + privado -> instalado: a marcadora vira inicio, o conteudo do privado e fim.
ws_monta() {
  awk -v m="$WS_MARCA" -v i="$WS_INI" -v f="$WS_FIM" -v priv="$WS_PRIV" '
    $0 == m && !feito { print i; while ((getline l < priv) > 0) print l; print f; feito = 1; next }
    { print }' "$1"
}

# Prepara o que as acoes precisam: o generico desmontado do instalado e (no push) o instalado esperado.
WS_DESMONTADO=""; WS_ESPERADO=""; WS_RC_DESMONTA=0; WS_TEM_PRIV=0; WS_SEM_MARCA=0
if [ "$WS_ATIVO" -eq 1 ] && [ -f "$WS_REPO" ]; then
  [ -f "$WS_PRIV" ] && WS_TEM_PRIV=1
  if [ -f "$WS_VIVO" ]; then
    WS_DESMONTADO="$WS_TMP/desmontado.md"
    ws_desmonta "$WS_VIVO" > "$WS_DESMONTADO" || WS_RC_DESMONTA=$?
  fi
  if [ "$ACAO" = push ]; then
    WS_ESPERADO="$WS_TMP/esperado.md"
    nmarca="$(grep -cx "$WS_MARCA" "$WS_REPO" || true)"
    if [ "$WS_TEM_PRIV" -eq 0 ]; then
      aviso "nao achei $WS_PRIV: o CLAUDE.md instalado leva so a parte generica."
      cp "$WS_REPO" "$WS_ESPERADO"
    elif [ "$nmarca" -ne 1 ]; then
      aviso "workspaces/pessoal/CLAUDE.md tem $nmarca linhas marcadoras (esperada: 1): instalando o generico sem o privado."
      cp "$WS_REPO" "$WS_ESPERADO"
    else
      ws_monta "$WS_REPO" > "$WS_ESPERADO"
    fi
  fi
  # Instalado sem bloco privado e sem marcadora (o CLAUDE.md antigo, inteiro, ou editado a mao):
  # nao ha como saber o que nele e privado. Diferente do repo, o pull recusa e o status avisa.
  if [ -n "$WS_DESMONTADO" ] && [ "$WS_RC_DESMONTA" -eq 0 ] \
     && ! grep -q '^<!-- privado:inicio ' "$WS_VIVO" && ! grep -qxF "$WS_MARCA" "$WS_VIVO" \
     && ! cmp -s "$WS_REPO" "$WS_VIVO"; then
    WS_SEM_MARCA=1
  fi
  if [ "$ACAO" = pull ] && [ "$WS_SEM_MARCA" -eq 1 ]; then
    echo "erro: $WS_VIVO nao tem bloco privado nem linha marcadora; sem eles nao da para separar o que e privado. Nada foi escrito (rode push primeiro ou edite o repo)." >&2
    exit 2
  fi
  # Delimitador torto no instalado: o pull nao tem como desmontar e nao escreve nada.
  if [ "$ACAO" = pull ] && [ "$WS_RC_DESMONTA" -eq 2 ]; then
    echo "erro: $WS_VIVO tem delimitador privado:inicio/privado:fim orfao ou repetido; nada foi escrito." >&2
    exit 2
  fi
  # Bloco privado instalado diferente do arquivo local: o pull/status avisam, o push resolve.
  if [ "$ACAO" != push ] && [ -f "$WS_VIVO" ] && [ "$WS_RC_DESMONTA" -eq 0 ] && grep -q '^<!-- privado:inicio ' "$WS_VIVO"; then
    ws_miolo "$WS_VIVO" > "$WS_TMP/miolo.md"
    if [ "$WS_TEM_PRIV" -eq 0 ] || ! awk 1 "$WS_PRIV" | cmp -s - "$WS_TMP/miolo.md"; then
      if [ "$ACAO" = pull ]; then
        aviso "o bloco privado instalado difere de $WS_PRIV; essa edicao nao volta a lugar nenhum (o pull nunca escreve o privado)."
      else
        aviso "o bloco privado instalado esta defasado em relacao a $WS_PRIV (nao conta como diferenca; rode push)."
      fi
    fi
  fi
fi

# O que saiu do manifesto (`antigas`) e continua instalado. So o que o manifesto nomeia: skill ou hook
# de terceiro nunca entra aqui. O nome e conferido antes de virar caminho (nada de barra nem `..`).
nome_seguro() { case "$1" in ''|.|..|*/*|*\\*|*[[:space:]]*) return 1 ;; esac; return 0; }
ANTIGAS_INSTALADAS=()
for n in $ANTIGAS_SKILLS; do
  nome_seguro "$n" || { aviso "nome invalido em antigas.skills: $n"; continue; }
  [ -d "$CLAUDE_HOME/skills/$n" ] && ANTIGAS_INSTALADAS+=("$CLAUDE_HOME/skills/$n")
done
for n in $ANTIGAS_HOOKS; do
  nome_seguro "$n" || { aviso "nome invalido em antigas.hooks: $n"; continue; }
  [ -f "$CLAUDE_HOME/hooks/$n" ] && ANTIGAS_INSTALADAS+=("$CLAUDE_HOME/hooks/$n")
done

lista_antigas() {
  [ ${#ANTIGAS_INSTALADAS[@]} -gt 0 ] || return 0
  printf '\nSaiu do manifesto e continua instalado (%s):\n' "${#ANTIGAS_INSTALADAS[@]}"
  for a in "${ANTIGAS_INSTALADAS[@]}"; do echo "  - $a"; done
}

# Chamado no fim do push (e no "nada a copiar"): lista e, so com --remover-antigas, remove.
trata_antigas() {
  [ ${#ANTIGAS_INSTALADAS[@]} -gt 0 ] || return 0
  lista_antigas
  if [ "$REMOVER_ANTIGAS" -ne 1 ]; then
    echo 'Nada foi removido. Rode `./sync.sh push --remover-antigas` para tirar essa lista da instalacao.'
    return 0
  fi
  local r=0
  for a in "${ANTIGAS_INSTALADAS[@]}"; do
    if [ -d "$a" ] && [ ! -L "$a" ]; then rm -rf -- "$a"; else rm -f -- "$a"; fi
    echo "  - removido: $a"
    r=$((r + 1))
  done
  printf '%s item(ns) removido(s) da instalacao.\n' "$r"
}

difs=()
for par in "${pares[@]}"; do
  origem="${par%%::*}"; resto="${par#*::}"
  vivo="${resto%%::*}"; lista="${resto#*::}"
  while IFS= read -r rel; do
    [ -n "$rel" ] || continue
    [ "$(soma "$(como_instalado "$origem/$rel" "$vivo/$rel")")" = "$(soma "$vivo/$rel")" ] && continue
    difs+=("$origem/$rel::$vivo/$rel")
  done < <( { relativos "$origem" "$lista"; relativos "$vivo" "$lista"; } | sort -u )
done

if [ "$WS_ATIVO" -eq 1 ] && [ -f "$WS_REPO" ]; then
  if [ "$ACAO" = push ]; then
    [ "$(soma "$WS_ESPERADO")" = "$(soma "$WS_VIVO")" ] || difs+=("$WS_REPO::$WS_VIVO")
  elif [ -z "$WS_DESMONTADO" ]; then
    difs+=("$WS_REPO::$WS_VIVO")
  elif [ "$WS_RC_DESMONTA" -eq 2 ]; then
    aviso "$WS_VIVO tem delimitador privado orfao ou repetido: o par entra na lista, mas nao da para desmontar."
    difs+=("$WS_REPO::$WS_VIVO")
  elif [ "$WS_SEM_MARCA" -eq 1 ]; then
    aviso "$WS_VIVO nao tem bloco privado nem linha marcadora: o par entra na lista, mas o pull recusa (rode push)."
    difs+=("$WS_REPO::$WS_VIVO")
  else
    [ "$(soma "$WS_REPO")" = "$(soma "$WS_DESMONTADO")" ] || difs+=("$WS_REPO::$WS_VIVO")
  fi
fi

if [ "$ACAO" = status ]; then
  if [ ${#difs[@]} -eq 0 ]; then echo 'Tudo igual entre repo e maquina.'; else
    printf '\n%s arquivo(s) fora de sincronia:\n' "${#difs[@]}"
    for d in "${difs[@]}"; do echo "  ${d%%::*}"; done
    echo 'pull = trazer da maquina para o repo | push = levar o repo para a maquina'
  fi
  # Skill viva que nao esta no repo nao e diferenca, e skill nova ainda nao versionada.
  if [ -d "$CLAUDE_HOME/skills" ]; then
    novas=""
    for s in "$CLAUDE_HOME"/skills/*/; do
      n="$(basename "$s")"
      case " $ANTIGAS_SKILLS " in *" $n "*) continue ;; esac # ja listada como antiga, abaixo
      case " $MANIFESTO_SKILLS " in *" $n "*) ;; *) novas="$novas  - $n"$'\n' ;; esac
    done
    [ -n "$novas" ] && printf '\nSkills em ~/.claude/skills fora do repo:\n%s' "$novas"
  fi
  # Skill do repo que nao esta no manifesto: nao e instalada.
  # Skill de plugin que nenhuma `origens.skills` aponta: nao e instalada.
  ORIGENS_SKILLS=" $(for n in $MANIFESTO_SKILLS; do origem_de skills "$n"; printf ' '; done) "
  for d in "$REPO"/plugins/*/skills/*/; do
    [ -d "$d" ] || continue
    rel="${d#"$REPO"/}"; rel="${rel%/}"
    case "$ORIGENS_SKILLS" in *" $rel "*) ;; *) printf '\naviso: %s nao esta no manifesto.json: o push nao a instala.\n' "$rel" ;; esac
  done
  lista_antigas
  [ ${#ANTIGAS_INSTALADAS[@]} -eq 0 ] || echo 'O push so remove isso com --remover-antigas.' 
  # Hook vivo fora da lista fixa e invisivel ao laco acima - foi assim que o brain-contexto.js
  # ficou dois dias fora do git sem ninguem notar. So *.js: a instalacao guarda copias de
  # seguranca (.bak, .pre-detach) que nao sao hook e virariam falso positivo permanente.
  if [ -d "$CLAUDE_HOME/hooks" ]; then
    orfaos=""
    for h in "$CLAUDE_HOME"/hooks/*.js; do
      [ -f "$h" ] || continue
      nome="$(basename "$h")"
      case " $HOOKS_VERSIONADOS " in *" $nome "*) continue ;; esac
      case " $ANTIGAS_HOOKS " in *" $nome "*) continue ;; esac
      orfaos="$orfaos  - $nome"$'\n'
    done
    [ -n "$orfaos" ] && printf '\nHooks em ~/.claude/hooks fora do repo:\n%s' "$orfaos"
  fi
  exit 0
fi

if [ ${#difs[@]} -eq 0 ]; then
  echo 'Nada a copiar: ja esta tudo igual.'
  [ "$ACAO" = push ] && trata_antigas
  exit 0
fi

# O push sobrescreve a instalacao inteira. Se ela veio de outra pasta ou de outra branch, seguir
# apaga o dogfood de outro card em voo - e apagar em silencio e o que esta pergunta impede.
# Instalacao sem marcador nao tem origem registrada: ai o push grava sem perguntar, porque
# perguntar seria pedir confirmacao contra um dado que nao existe.
BRANCH_AGORA="$(branch_atual)"
if [ "$ACAO" = push ]; then
  ORIGEM_ANTIGA="$(campo_marcador worktree)"
  BRANCH_ANTIGA="$(campo_marcador branch)"
  OUTRA_PASTA=0
  OUTRA_BRANCH=0
  if [ -n "$ORIGEM_ANTIGA" ]; then
    if [ "$(normaliza_caminho "$ORIGEM_ANTIGA")" != "$(normaliza_caminho "$REPO")" ]; then OUTRA_PASTA=1; fi
    if [ "$BRANCH_ANTIGA" != "$BRANCH_AGORA" ]; then OUTRA_BRANCH=1; fi
  fi
  if [ "$OUTRA_PASTA" -eq 1 ] || [ "$OUTRA_BRANCH" -eq 1 ]; then
    BRANCH_ANTIGA_TXT="$BRANCH_ANTIGA"; [ -n "$BRANCH_ANTIGA_TXT" ] || BRANCH_ANTIGA_TXT='(nao registrada)'
    BRANCH_AGORA_TXT="$BRANCH_AGORA";   [ -n "$BRANCH_AGORA_TXT" ]  || BRANCH_AGORA_TXT='(nenhuma)'
    DATA_ANTIGA="$(campo_marcador data)"; [ -n "$DATA_ANTIGA" ] || DATA_ANTIGA='(sem data)'
    TITULO='A instalacao viva nao veio desta pasta.'
    [ "$OUTRA_PASTA" -eq 1 ] || TITULO='A instalacao viva veio desta pasta, mas de outra branch.'
    cat <<FIM

$TITULO

  instalada a partir de: $ORIGEM_ANTIGA
             na branch:  $BRANCH_ANTIGA_TXT   em $DATA_ANTIGA
  este push vem de:      $REPO
             na branch:  $BRANCH_AGORA_TXT

Cada worktree tem a sua versao das skills e dos hooks. Seguir agora troca ${#difs[@]} arquivo(s) da
instalacao pelos desta pasta: a sessao que estiver rodando com a outra passa a ler o texto desta
aqui, sem aviso nenhum.

  [s] sobrescrever - a instalacao viva passa a ser a desta pasta
  [n] cancelar     - nada e copiado, a instalacao continua como esta (padrao)
FIM
    echo ''
    if [ "$SOBRESCREVER" -eq 1 ]; then
      echo 'Escolhido em --sobrescrever: seguindo sem perguntar.'
    elif [ -t 0 ]; then
      printf 'Sobrescrever? [s/N] '
      RESPOSTA=''
      read -r RESPOSTA || true
      case "$RESPOSTA" in
        [sS]|[sS][iI][mM]|[yY]|[yY][eE][sS]) ;;
        *) echo 'Cancelado: nada foi copiado.'; exit 1 ;;
      esac
    else
      echo 'Sem terminal para perguntar, e silencio nao e aprovacao: nada foi copiado.'
      echo 'Rode num terminal, ou passe --sobrescrever se a decisao ja esta tomada.'
      exit 1
    fi
  fi
fi

n=0
for d in "${difs[@]}"; do
  a="${d%%::*}"; b="${d#*::}"
  if [ "$ACAO" = pull ]; then de="$b"; para="$a"; else de="$a"; para="$b"; fi
  if [ "$WS_ATIVO" -eq 1 ] && [ "$a" = "$WS_REPO" ]; then
    # o par do workspace nao e copia: push instala o montado, pull devolve o desmontado
    if [ "$ACAO" = pull ]; then de="$WS_DESMONTADO"; else de="$WS_ESPERADO"; fi
  fi
  [ -n "$de" ] && [ -f "$de" ] || { echo "  ? $(basename "$a"): nao existe na origem, pulado"; continue; }
  if [ "$ACAO" = pull ]; then de="$(como_no_repo "$de" "$para")"; else de="$(como_instalado "$de" "$para")"; fi
  mkdir -p "$(dirname "$para")"
  cp "$de" "$para"
  echo "  + $para"
  n=$((n + 1))
done

printf '\n%s arquivo(s) copiados.\n' "$n"
if [ "$ACAO" = pull ]; then
  echo "Agora: git -C \"$REPO\" add -A && git commit && git push"
else
  if [ "$n" -gt 0 ]; then registra_origem; fi
  trata_antigas
  echo "Se mudou algo em brain-mcp/src, recompile:  cd \"$BRAIN_DIR\" && npm install && npm run build"
  echo 'E reinicie o Claude Code para o servidor novo subir.'
fi
