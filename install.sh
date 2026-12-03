#!/usr/bin/env bash
# Instala o brain-mcp (packages/brain-mcp), as skills e os hooks deste repo na maquina atual (macOS/Linux/Git Bash).
# Equivalente ao install.ps1. Uso:
#   ./install.sh            instala
#   ./install.sh --dry-run  mostra o que faria
#   ./install.sh --skip-build
set -euo pipefail

DRY=0
SKIP_BUILD=0
for arg in "$@"; do
  case "$arg" in
    --dry-run) DRY=1 ;;
    --skip-build) SKIP_BUILD=1 ;;
    -h|--help) sed -n '2,8p' "$0"; exit 0 ;;
    *) echo "opcao desconhecida: $arg" >&2; exit 2 ;;
  esac
done

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CLAUDE_HOME="${CLAUDE_CONFIG_DIR:-$HOME/.claude}"
PACOTE_REL="$(node -e 'const m=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));process.stdout.write((m.origens&&m.origens.pacote)||"packages/brain-mcp")' "$REPO/manifesto.json")"
BRAIN_DIR="$REPO/$PACOTE_REL"
MANIFESTO="$REPO/manifesto.json"

# No Git Bash o pwd sai como /c/Users/... — forma que o bash entende e o Node no Windows nao.
# Caminho que vai virar CONTEUDO de arquivo (JSON lido depois pelos hooks) tem que ser nativo,
# senao o fs.existsSync falha em silencio e o hook nunca roda. Fora do Windows, e identidade.
nativo() {
  if command -v cygpath >/dev/null 2>&1; then cygpath -m "$1"; else printf '%s' "$1"; fi
}

passo() { printf '\n\033[36m==> %s\033[0m\n' "$1"; }
feito() { printf '    \033[32m+ %s\033[0m\n' "$1"; }
aviso() { printf '    \033[33m! %s\033[0m\n' "$1"; }
diz()   { printf '    %s\n' "$1"; }

# manifesto.json: o que a instalacao leva (skills, hooks), o que liga no settings.json (registro) e o
# que saiu (antigas). Mesma fonte do sync.sh; node ja e pre-requisito.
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

[ "$DRY" = 1 ] && printf '\033[35mMODO DRY-RUN: nada sera escrito.\033[0m\n'

# ------------------------------------------------------------------ 1. pre-requisitos
passo 'Conferindo pre-requisitos'
command -v node >/dev/null || { echo 'Node nao encontrado. Instale Node 22+: https://nodejs.org' >&2; exit 1; }
NODE_V="$(node --version | sed 's/^v//')"
# O indice usa node:sqlite, que so existe a partir do Node 22.
[ "${NODE_V%%.*}" -ge 22 ] || { echo "Node $NODE_V e velho demais; o brain usa node:sqlite (Node 22+)." >&2; exit 1; }
feito "node $NODE_V"

for par in "gh:sincronizar cards e PRs do GitHub" "git:indexar historico de commits" "claude:registrar o MCP automaticamente"; do
  bin="${par%%:*}"; para="${par#*:}"
  if command -v "$bin" >/dev/null; then feito "$bin"; else aviso "$bin nao encontrado - sem ele voce perde: $para"; fi
done

# ------------------------------------------------------------------ 2. compilar
if [ "$SKIP_BUILD" = 1 ]; then
  passo 'Build do brain-mcp: pulado (--skip-build)'
else
  passo 'Compilando o brain-mcp'
  if [ "$DRY" = 1 ]; then
    diz "npm ci + npm run build em $BRAIN_DIR"
  else
    ( cd "$BRAIN_DIR"
      if [ -f package-lock.json ]; then npm ci; else npm install; fi
      npm run build )
    feito 'dist/ gerado'
  fi
fi

# ------------------------------------------------------------------ 3. configuracao pessoal
passo 'Configuracao pessoal (criada so se ainda nao existir)'
CONFIG_NOVA=0
if [ -f "$BRAIN_DIR/brain.config.json" ]; then
  diz '= brain.config.json ja existe, mantido'
else
  CONFIG_NOVA=1
  [ "$DRY" = 1 ] || cp "$BRAIN_DIR/brain.config.example.json" "$BRAIN_DIR/brain.config.json"
  feito 'brain.config.json criado a partir do exemplo'
fi

WS_DEST="$CLAUDE_HOME/brain-workspaces.json"
WS_NOVO=0
if [ -f "$WS_DEST" ]; then
  diz '= brain-workspaces.json ja existe, mantido'
else
  WS_NOVO=1
  if [ "$DRY" != 1 ]; then
    mkdir -p "$CLAUDE_HOME"
    # O db do exemplo aponta para ~/claude-brain; corrige para onde o repo foi mesmo clonado.
    # O caminho entra na substituicao do sed: escapa \, | e &, que ali sao metacaracteres.
    DB_SED="$(nativo "$BRAIN_DIR" | sed 's/[\\|&]/\\&/g')"
    sed "s|\"db\": \"[^\"]*\"|\"db\": \"$DB_SED/data/brain.db\"|" \
      "$REPO/templates/brain-workspaces.example.json" > "$WS_DEST"
  fi
  feito "brain-workspaces.json criado: $WS_DEST"
fi

# ------------------------------------------------------------------ 4. skills e hooks
passo 'Copiando skills e hooks para ~/.claude'
[ -f "$MANIFESTO" ] || { echo "manifesto.json nao encontrado em $REPO." >&2; exit 1; }
MANIFESTO_SKILLS="$(manifesto skills)" || exit 1
MANIFESTO_HOOKS="$(manifesto hooks)" || exit 1
[ -n "$MANIFESTO_SKILLS" ] && [ -n "$MANIFESTO_HOOKS" ] || { echo "manifesto.json sem skills ou sem hooks." >&2; exit 1; }
if [ "$DRY" = 1 ]; then
  diz "-> $CLAUDE_HOME/skills/  e  $CLAUDE_HOME/hooks/  (so o que o manifesto.json lista)"
else
  mkdir -p "$CLAUDE_HOME/skills" "$CLAUDE_HOME/hooks"
  for nome in $MANIFESTO_SKILLS; do
    orig="$(origem_de skills "$nome")" || exit 1
    [ -d "$REPO/$orig" ] || { aviso "o manifesto lista a skill $nome, que nao existe em $orig"; continue; }
    mkdir -p "$CLAUDE_HOME/skills/$nome"
    cp -R "$REPO/$orig"/. "$CLAUDE_HOME/skills/$nome/"
    # No repo a pasta e `triage`; instalada e `gm-triage`: o `name:` acompanha o nome da pasta de destino.
    if [ -f "$CLAUDE_HOME/skills/$nome/SKILL.md" ]; then
      com_nome "$CLAUDE_HOME/skills/$nome/SKILL.md" "$nome" > "$CLAUDE_HOME/skills/$nome/SKILL.md.novo" \
        && mv "$CLAUDE_HOME/skills/$nome/SKILL.md.novo" "$CLAUDE_HOME/skills/$nome/SKILL.md"
    fi
  done
  for arq in $MANIFESTO_HOOKS; do
    orig="$(origem_de hooks "$arq")" || exit 1
    [ -f "$REPO/$orig/$arq" ] || { aviso "o manifesto lista o hook $arq, que nao existe em $orig"; continue; }
    cp "$REPO/$orig/$arq" "$CLAUDE_HOME/hooks/$arq"
  done
fi
feito "$(echo $MANIFESTO_SKILLS | wc -w | tr -d ' ') skills + $(echo $MANIFESTO_HOOKS | wc -w | tr -d ' ') hooks (manifesto.json)"
# O que saiu do manifesto e continua instalado: o install nao remove nada, quem remove e o sync.
ANTIGAS_AQUI=""
for n in $(manifesto antigas.skills); do [ -d "$CLAUDE_HOME/skills/$n" ] && ANTIGAS_AQUI="$ANTIGAS_AQUI skills/$n"; done
for n in $(manifesto antigas.hooks); do [ -f "$CLAUDE_HOME/hooks/$n" ] && ANTIGAS_AQUI="$ANTIGAS_AQUI hooks/$n"; done
if [ -n "$ANTIGAS_AQUI" ]; then
  aviso "saiu do manifesto e continua em $CLAUDE_HOME:$ANTIGAS_AQUI"
  diz "  para remover: ./sync.sh push --remover-antigas"
fi

# ------------------------------------------------------------------ 5. settings.json
passo 'Ligando os hooks no settings.json'
if [ "$DRY" = 1 ]; then
  diz "registro do manifesto.json: SessionStart -> brain-briefing.js ; SessionEnd -> obsidian-diario.js ; UserPromptSubmit -> brain-contexto.js, falas.js ; PreToolUse (Bash) -> portao-pr.js"
else
  # A fusao e feita em node porque jq nao e pre-requisito e node ja e. O que ligar vem do manifesto.json.
  CLAUDE_HOME="$(nativo "$CLAUDE_HOME")" MANIFESTO="$(nativo "$MANIFESTO")" node - <<'JS'
const fs = require('fs'), path = require('path');
const home = process.env.CLAUDE_HOME;
const p = path.join(home, 'settings.json');
const s = fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : {};
s.hooks = s.hooks || {};
const desejados = JSON.parse(fs.readFileSync(process.env.MANIFESTO, 'utf8')).registro || [];
let mudou = false;
for (const d of desejados) {
  const lista = (s.hooks[d.evento] = s.hooks[d.evento] || []);
  const rotulo = d.arquivo + (d.if ? ' [' + d.if + ']' : '');
  // Compara pelo NOME DO ARQUIVO (e pelo `if`, quando ha): o caminho muda de maquina para maquina, e
  // comparar a linha inteira criaria um hook duplicado a cada clone novo.
  const jaTem = lista.some((g) => (g.hooks || []).some((h) => String(h.command || '').includes(d.arquivo) && (h.if || '') === (d.if || '')));
  if (jaTem) { console.log(`    = ${d.evento}: ${rotulo} ja estava ligado`); continue; }
  // Barra normal mesmo no Windows: a linha vai para dentro de um JSON, e "\" vira escape.
  const cmd = path.join(home, 'hooks', d.arquivo).replace(/\\/g, '/');
  const h = { type: 'command', command: `node ${cmd}`, timeout: d.timeout };
  if (d.if) h.if = d.if;
  if (d.statusMessage) h.statusMessage = d.statusMessage;
  // Com `matcher`, as entradas do mesmo evento e matcher dividem o grupo; sem ele, um grupo por hook.
  const grupo = d.matcher ? lista.find((g) => g.matcher === d.matcher) : null;
  if (grupo) (grupo.hooks = grupo.hooks || []).push(h);
  else lista.push(d.matcher ? { matcher: d.matcher, hooks: [h] } : { hooks: [h] });
  mudou = true;
  console.log(`    + ${d.evento}: ${rotulo}`);
}
if (mudou) {
  if (fs.existsSync(p)) fs.copyFileSync(p, p + '.bak');
  fs.writeFileSync(p, JSON.stringify(s, null, 2) + '\n');
}
JS
fi

# ------------------------------------------------------------------ 6. registrar o MCP
passo 'Registrando o MCP no Claude Code'
ENTRY="$(nativo "$BRAIN_DIR")/dist/index.js"
if command -v claude >/dev/null; then
  if [ "$DRY" = 1 ]; then
    diz "claude mcp add --scope user brain -- node $ENTRY"
  else
    claude mcp remove --scope user brain >/dev/null 2>&1 || true
    if claude mcp add --scope user brain -- node "$ENTRY"; then feito 'MCP "brain" registrado (escopo user)'
    else aviso 'claude mcp add falhou - registre a mao (veja o README)'; fi
  fi
else
  aviso 'CLI claude nao encontrada. Registre a mao:'
  diz "  claude mcp add --scope user brain -- node $ENTRY"
fi

# ------------------------------------------------------------------ 7. proximos passos
printf '\n\033[32mInstalado.\033[0m\n\nFalta voce fazer, nesta ordem:\n'
n=1
if [ "$CONFIG_NOVA" = 1 ]; then
  echo "  $n. Editar $BRAIN_DIR/brain.config.json"
  echo "     (quais pastas e repos indexar - e a unica etapa que exige pensar)"
  n=$((n + 1))
fi
if [ "$WS_NOVO" = 1 ]; then
  echo "  $n. Editar $WS_DEST  (onde ficam seus workspaces)"; n=$((n + 1))
fi
echo "  $n. cd \"$BRAIN_DIR\""; n=$((n + 1))
echo "  $n. npm run index    # varre e indexa"; n=$((n + 1))
echo "  $n. npm run embed    # gera os embeddings (a 1a vez baixa o modelo e demora)"; n=$((n + 1))
echo "  $n. npm run grafo    # monta o grafo de entidades"; n=$((n + 1))
echo "  $n. npm run smoke    # confere que o servidor responde"
printf '\nDepois abra o Claude Code numa pasta do workspace: as tools mcp__brain__* aparecem.\n'
