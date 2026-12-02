// Config compartilhada dos hooks: quais workspaces existem e onde fica o indice do brain.
//
// Um arquivo so, porque o hook de briefing e o de diario precisam da MESMA lista de workspaces.
// Enquanto ela morava duplicada dentro dos dois, trocar de maquina (ou acrescentar um workspace)
// significava lembrar de editar os dois — e esquecer um deles falha em silencio, que e o pior
// modo de falhar que um hook tem.
//
// Este arquivo agora e uma FACHADA fina: a logica mora em config-efetiva.cjs, o resolvedor unico
// que o servidor MCP, os hooks e os scripts das skills compartilham. Os nomes exportados
// (carregar, doCwd, expandir, barras, ARQUIVO) sao os de sempre, para brain-briefing.js e
// brain-contexto.js nao mudarem.
//
// Formato de ~/.claude/brain-workspaces.json:
//   {
//     "db": "${HOME}/trabalho/claude/brain-mcp/data/brain.db",
//     "workspaces": [
//       { "nome": "trabalho", "prefixo": "${HOME}/trabalho", "exceto": ["projeto-pessoal"],
//         "pack": "${HOME}/trabalho/claude/packs/meu-dominio" },
//       { "nome": "pessoal", "prefixo": "${HOME}/pessoal", "repos": ["projeto-pessoal"] }
//     ]
//   }
//
// `repos` lista os repos do workspace; `exceto` = todos os outros. Serve para filtrar as fontes
// (github, git) cujo caminho no indice nao diz a que workspace pertencem.
// `pack` (opcional) aponta para a pasta ou o arquivo pack.json do dominio do workspace, e `preset`
// (opcional; `null` desliga) escolhe o preset. SO as skills leem os dois, pelo config-efetiva.cjs:
// nenhum hook le pack. Pack invalido nao pode calar o briefing, entao aqui eles passam sem ser lidos.
// O prefixo casa com fronteira de pasta: `${HOME}/pessoal` pega `.../pessoal/x`, nao `.../pessoal-x`.
const fs = require('fs');
const os = require('os');
const path = require('path');

const BS = String.fromCharCode(92);
const CLAUDE_HOME = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
const ARQUIVO = process.env.BRAIN_WORKSPACES || path.join(CLAUDE_HOME, 'brain-workspaces.json');

// Se o resolvedor faltar (instalacao com este arquivo novo e sem o .cjs, ou o contrario por um
// sync parcial), a fachada nao pode derrubar o hook: cai na implementacao de antes, abaixo.
let resolvedor = null;
try {
  resolvedor = require('./config-efetiva.cjs');
} catch {
  resolvedor = null;
}

// ---- implementacao anterior (sem fronteira de pasta), mantida so como rede de seguranca ----
const barrasLegado = (p) => String(p == null ? '' : p).split(BS).join('/');

function expandirLegado(valor) {
  return String(valor).replace(/\$\{(\w+)\}/g, (_, nome) => {
    if (nome === 'HOME') return barrasLegado(os.homedir());
    if (nome === 'CLAUDE_HOME') return barrasLegado(CLAUDE_HOME);
    return barrasLegado(process.env[nome] || '');
  });
}

/** Config inteira, ou null se nao houver arquivo. Hook sem config nao faz nada — de proposito. */
function carregarLegado() {
  try {
    const c = JSON.parse(fs.readFileSync(ARQUIVO, 'utf8'));
    const workspaces = (c.workspaces || []).map((w) =>
      Object.assign({}, w, { prefixo: expandirLegado(w.prefixo) })
    );
    if (!workspaces.length) return null;
    return { db: c.db ? expandirLegado(c.db) : null, workspaces };
  } catch {
    return null;
  }
}

/** O workspace que contem este cwd (com `db` junto), ou null se o cwd estiver fora de todos. */
function doCwdLegado(cwd) {
  const c = carregarLegado();
  if (!c) return null;
  const alvo = barrasLegado(cwd).toLowerCase();
  const ws = c.workspaces.find((w) => alvo.startsWith(w.prefixo.toLowerCase()));
  return ws ? Object.assign({}, ws, { db: c.db }) : null;
}

// ---- a API de sempre ----
const barras = resolvedor ? resolvedor.barras : barrasLegado;

const expandir = resolvedor
  ? (valor) => resolvedor.expandir(valor, { HOME: os.homedir(), CLAUDE_HOME }, { estrito: false })
  : expandirLegado;

const carregar = resolvedor ? () => resolvedor.lerWorkspaces({ arquivo: ARQUIVO }) : carregarLegado;

const doCwd = resolvedor ? (cwd) => resolvedor.workspaceDoCwd(cwd, { arquivo: ARQUIVO }) : doCwdLegado;

module.exports = { carregar, doCwd, expandir, barras, ARQUIVO };
