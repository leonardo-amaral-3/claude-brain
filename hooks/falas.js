'use strict';
// Registro das falas (R6 e E3 da F2 do #113): o hook `UserPromptSubmit` que grava TODA fala do usuario,
// por acrescimo, em <CLAUDE_HOME>/esteira/falas.jsonl. E a origem do pulo de QA: o portao confere esse
// log (nao o comentario do card) antes de aceitar um criterio `pulado`.
//
// Grava toda fala, e nao so os pedidos de pular: decidir "isto e um pedido de pular" seria um
// classificador que o proprio agente poderia contornar, e o prompt literal ja esta nos transcripts do
// mesmo CLAUDE_HOME, entao o log nao amplia a exposicao.
//
// Linha: {id, ts, sessao, origem, prompt_sha256, prompt}
//   id     = <ts compacto AAAAMMDDTHHMMSS UTC>-<12 primeiros hex do prompt_sha256> (o `fala_id` do R6)
//   origem = "despacho" se o prompt comeca com `[esteira passo=` (protocolo de despacho) ou o ambiente
//            traz CLAUDE_CODE_SESSION_ATTENDED=0; senao "humano". So fala "humano" libera pulo.
//
// Garantias: CommonJS sem dependencia; nunca escreve em stdout nem stderr; nunca bloqueia o prompt
// (qualquer falha sai 0 em silencio). Risco residual, aceito pela spec: um agente com Bash consegue
// anexar uma linha ao arquivo; a camada que nao depende da maquina e a protecao da `dev`.
//
// Este arquivo nao e registrado em settings nem em sync/install (F4c).

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const MARCADOR_DESPACHO = '[esteira passo=';

const claudeHome = (env) => env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
const compacto = (ts) => new Date(ts).toISOString().replace(/\.\d+Z$/, '').replace(/[-:]/g, '');

/** A linha do log para um prompt. Pura: o instante e o ambiente entram por parametro. */
function montarFala({ prompt, sessao, agora = Date.now(), env = process.env }) {
  const sha = crypto.createHash('sha256').update(prompt, 'utf8').digest('hex');
  const despachado = prompt.startsWith(MARCADOR_DESPACHO) || env.CLAUDE_CODE_SESSION_ATTENDED === '0';
  return {
    id: compacto(agora) + '-' + sha.slice(0, 12),
    ts: new Date(agora).toISOString(),
    sessao: sessao || null,
    origem: despachado ? 'despacho' : 'humano',
    prompt_sha256: sha,
    prompt,
  };
}

function gravar(fala, env = process.env) {
  const dir = path.join(claudeHome(env), 'esteira');
  // O prompt vai em claro: so o dono le (pasta 0700, arquivo 0600), tambem quando ja existiam.
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const arquivo = path.join(dir, 'falas.jsonl');
  fs.appendFileSync(arquivo, JSON.stringify(fala) + '\n', { flag: 'a', mode: 0o600 });
  try { fs.chmodSync(dir, 0o700); fs.chmodSync(arquivo, 0o600); } catch (_) { /* outro dono: nao bloqueia */ }
}

function principal() {
  let bruto = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (c) => { bruto += c; });
  process.stdin.on('error', () => process.exit(0));
  process.stdin.on('end', () => {
    try {
      const entrada = JSON.parse(bruto);
      if (typeof entrada.prompt === 'string' && entrada.prompt !== '') {
        gravar(montarFala({ prompt: entrada.prompt, sessao: entrada.session_id }));
      }
    } catch (_) { /* nunca bloqueia o prompt */ }
    process.exit(0);
  });
}

module.exports = { montarFala, compacto, MARCADOR_DESPACHO };
if (require.main === module) principal();
