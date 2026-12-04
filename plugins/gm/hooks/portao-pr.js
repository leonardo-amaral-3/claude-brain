'use strict';
// Aviso precoce do portao de achados (F2 do #113): hook PreToolUse, matcher Bash, com duas entradas
// (`gh pr create *` e `gh pr merge *`). E SO o aviso precoce: o controle de verdade e a protecao da `dev`
// mais o status check (o `portao.yml`). Por isso:
//   - qualquer erro do proprio hook, do portao ou timeout NAO bloqueia (sai 0 sem decisao);
//   - so a recusa clara do portao (codigo 1) vira `permissionDecision: "deny"`, com o motivo.
//
// Reconhece `gh pr create` e `gh pr merge` tambem em comandos compostos (`&&`, `||`, `;`, `|`, `&`, quebra
// de linha, subshell, `$(...)`, crases, `bash -c "..."`, `eval "..."`) e com flags globais do gh no meio
// (`gh -R o/r pr merge 3`, `gh pr -R o/r merge 3`), depois de palavras reservadas (`then`, `do`, `else`, `!`)
// e de envoltorios com flags (`env -i`, `sudo -u x`). Aspas protegem: `echo "gh pr create"` nao e um comando gh.
//
// Limites conhecidos (aviso precoce, nao fronteira; spec `### Technical Decisions`, controle em tres camadas):
// `$(...)` dentro de aspas duplas, o comando montado por variavel (`$g pr merge`), `cd $VAR`, a PR dada pelo
// nome da branch (`gh pr merge feat/x` avalia a PR da branch atual) e `gh pr create --head outra` (avalia o
// HEAD do cwd). Nesses casos o hook nao avisa; o check `portao` e o `merge-dev.mjs` continuam valendo.
// O pulo da main (#170) vale so para a base literal `main` (`--base main`, `--base=main`, `-B main`; nao `-Bmain`,
// `origin/main` nem `master`) e pelo nome da branch, que quem chama escolhe (sem `--base`, o hook supoe `dev`,
// mesmo num repo cuja branch padrao e a main); `Card: #0` no corpo conta como sem card (o corpo vale sobre a
// branch). Na main, o que compensa e o merge humano, que e regra de instrucao (CLAUDE.md do repo), nao controle
// tecnico: a protecao da main exige PR com 0 aprovacoes (controle tecnico: card #143). Uma PR de card com
// `--base main` fora dos formatos do gm-release segue julgada contra a main, onde as rodadas de cards ja
// mesclados contam (o sintoma e o do #170).
//
// Antes da PR (`create`): roda `portao-pr.mjs --local`. Com base main, nao roda quando a branch da PR esta num
// formato do gm-release (`release/v...`, `release/hotfix-<n>-...`, `release/<data>`) ou quando nao ha card: contra
// a main toda rodada de card ja mesclado na dev contaria (#170); escreve o motivo no stderr. O controle tecnico
// da main e o #143. Se o card da PR e reconhecido, repassa `tratamento.md`
// e `criterios.json` de <git-common-dir>/esteira/card/<n>/ quando existem (o passo `entregar` os grava ali, uma
// pasta por card, para frentes em paralelo nao lerem o tratamento umas das outras, #162); sem card, nao repassa
// nenhum.
// No merge: roda `portao-pr.mjs --so-comentarios --pr <n>` (o que o CI tambem confere).
// O portao: BRAIN_PORTAO_PR (para teste) ou ../skills/_esteira/portao-pr.mjs (o mesmo caminho relativo no
// repo e em <CLAUDE_HOME>/hooks/ -> <CLAUDE_HOME>/skills/_esteira/).
//
// CommonJS, sem dependencia. Registrado pelo `hooks.json` do plugin e pelo manifesto (PreToolUse, Bash).

const cp = require('child_process');
const fs = require('fs');
const path = require('path');

const TIMEOUT_MS = 25000;

// Divide em palavras respeitando aspas; os operadores viram tokens {op}. Quebra em `$(`, crase e parenteses.
function tokenizar(texto) {
  const toks = [];
  let atual = '';
  let temAtual = false;
  let aspa = null;
  const fecha = () => { if (temAtual) toks.push(atual); atual = ''; temAtual = false; };
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i];
    if (aspa) {
      if (c === aspa) aspa = null;
      else if (c === '\\' && aspa === '"' && i + 1 < texto.length) { atual += texto[++i]; }
      else atual += c;
      continue;
    }
    if (c === "'" || c === '"') { aspa = c; temAtual = true; continue; }
    if (c === '\\' && i + 1 < texto.length) { atual += texto[++i]; temAtual = true; continue; }
    if (c === '\n' || c === ';' || c === '(' || c === ')' || c === '`' || c === '{' || c === '}') { fecha(); toks.push({ op: c }); continue; }
    if (c === '&' || c === '|') {
      fecha();
      if (texto[i + 1] === c) i++;
      toks.push({ op: c });
      continue;
    }
    if (/\s/.test(c)) { fecha(); continue; }
    atual += c; temAtual = true;
  }
  fecha();
  return toks;
}

const FLAGS_GH_COM_VALOR = new Set(['-R', '--repo', '--hostname']);
const ENVOLTORIOS = new Set(['sudo', 'command', 'exec', 'time', 'env', 'nohup', 'nice', 'xargs', 'timeout', 'stdbuf']);
// Envoltorios que levam um argumento posicional antes do comando (`timeout 60 gh ...`).
const POSICIONAIS = { timeout: 1 };
// Flags que levam valor na palavra seguinte, por envoltorio (`sudo -u x gh ...`; mas `sudo -E gh ...` e
// `time -p gh ...` nao levam): a uniao de todas engoliria o `gh`.
const FLAGS_ENVOLTORIO_COM_VALOR = {
  sudo: new Set(['-u', '-g', '-h', '-p', '-C', '-U', '-r', '-t', '-D', '-R', '-T']),
  env: new Set(['-u', '-C', '-S']),
  nice: new Set(['-n']),
  xargs: new Set(['-n', '-I', '-L', '-P', '-d', '-s', '-E', '-a']),
  exec: new Set(['-a']),
  time: new Set(['-o', '-f']),
  timeout: new Set(['-s', '-k']),
  stdbuf: new Set(['-i', '-o', '-e']),
};
// Palavras reservadas do shell que podem abrir um segmento: `if x; then gh pr merge 3; fi`.
const RESERVADAS = new Set(['then', 'do', 'else', 'elif', '!', 'if', 'while', 'until']);
const SHELLS = new Set(['bash', 'sh', 'zsh', 'dash']);

// Acha as invocacoes de `gh pr create|merge` num comando. Devolve [{ acao, args, cd }].
function acharInvocacoes(comando, cdInicial, profundidade) {
  if (profundidade > 4) return [];
  const toks = tokenizar(comando);
  const achados = [];
  let cd = cdInicial || null;
  let seg = [];
  const processa = () => {
    if (seg.length === 0) return;
    let i = 0;
    while (i < seg.length) {
      if (RESERVADAS.has(seg[i]) || /^[A-Za-z_][A-Za-z0-9_]*=/.test(seg[i])) { i++; continue; }
      const envoltorio = path.basename(seg[i]);
      if (!ENVOLTORIOS.has(envoltorio)) break;
      const comValor = FLAGS_ENVOLTORIO_COM_VALOR[envoltorio] || new Set();
      i++;
      while (i < seg.length && seg[i].startsWith('-')) i += comValor.has(seg[i]) ? 2 : 1;
      i += POSICIONAIS[envoltorio] || 0;
    }
    const palavras = seg.slice(i);
    seg = [];
    if (palavras.length === 0) return;
    const nome = path.basename(palavras[0]);
    if (nome === 'cd' && palavras[1]) { cd = palavras[1]; return; }
    if (SHELLS.has(nome)) {
      const k = palavras.findIndex((p) => /^-[a-z]*c$/.test(p));
      if (k !== -1 && palavras[k + 1]) achados.push(...acharInvocacoes(palavras[k + 1], cd, profundidade + 1));
      return;
    }
    if (nome === 'eval') { achados.push(...acharInvocacoes(palavras.slice(1).join(' '), cd, profundidade + 1)); return; }
    if (nome !== 'gh') return;
    let j = 1;
    while (j < palavras.length && palavras[j].startsWith('-')) {
      const flag = palavras[j].split('=')[0];
      j += FLAGS_GH_COM_VALOR.has(flag) && !palavras[j].includes('=') ? 2 : 1;
    }
    if (palavras[j] !== 'pr') return;
    j++;
    while (j < palavras.length && palavras[j].startsWith('-')) {
      const flag = palavras[j].split('=')[0];
      j += FLAGS_GH_COM_VALOR.has(flag) && !palavras[j].includes('=') ? 2 : 1;
    }
    const acao = palavras[j];
    if (acao === 'create' || acao === 'merge') achados.push({ acao, args: palavras.slice(j + 1), todos: palavras.slice(1), cd });
  };
  for (const t of toks) {
    if (typeof t === 'string') seg.push(t);
    else processa();
  }
  processa();
  return achados;
}

const valorDe = (args, curta, longa) => {
  for (let i = 0; i < args.length; i++) {
    if (args[i] === curta || args[i] === longa) return args[i + 1];
    if (args[i].startsWith(longa + '=')) return args[i].slice(longa.length + 1);
  }
  return null;
};

function git(cwd, ...args) {
  const r = cp.spawnSync('git', args, { cwd, encoding: 'utf8', timeout: 10000 });
  return r.status === 0 ? r.stdout.trim() : null;
}

function repoDoCwd(cwd) {
  const url = git(cwd, 'remote', 'get-url', 'origin');
  const m = url && url.match(/github\.com[:/]([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/);
  return m ? m[1] + '/' + m[2] : null;
}

function caminhoDoPortao() {
  return process.env.BRAIN_PORTAO_PR || path.join(__dirname, '..', 'skills', '_esteira', 'portao-pr.mjs');
}

// A branch da PR que vai nascer: `--head`/`-H`, senao a atual (null se nenhuma).
function branchDoCreate(args, cwd) {
  return valorDe(args, '-H', '--head') || git(cwd, 'rev-parse', '--abbrev-ref', 'HEAD');
}

// Os tres formatos de branch do gm-release: o trem (`release/v...`), o hotfix (`release/hotfix-<n>-...`) e o trem
// partido (`release/<data>`, AAAA-MM-DD ou AAAA.MM.DD). Sem prefixo `owner:`: a PR de fork segue julgada.
const BRANCH_DE_RELEASE = /^release\/(?:v[0-9]|hotfix-[0-9]+-|[0-9]{4}[-.][0-9]{2}[-.][0-9]{2})/;

// O card da PR que vai nascer: a linha `Card: #n` no topo do `--body`/`--body-file`, senao a branch
// (`--head` ou a atual) no formato `feat/<n>-...` ou `fix/<n>-...`. Sem card valido, o portao roda sem --card
// (base dev) ou nao roda (base main, #170).
function cardDoCreate(args, cwd) {
  const doCorpo = (texto) => {
    const m = String(texto || '').split('\n')[0].match(/^\W*Card:\W*#(\d+)\b/i);
    return m ? m[1] : null;
  };
  const corpo = valorDe(args, '-b', '--body');
  if (corpo !== null && doCorpo(corpo)) return doCorpo(corpo);
  const arquivo = valorDe(args, '-F', '--body-file');
  if (arquivo && arquivo !== '-') {
    try { const c = doCorpo(fs.readFileSync(path.resolve(cwd, arquivo), 'utf8')); if (c) return c; } catch (_) { /* segue para a branch */ }
  }
  const branch = branchDoCreate(args, cwd);
  const m = String(branch || '').match(/^(?:[^:]+:)?(?:feat|fix)\/(\d+)-/);
  return m ? m[1] : null;
}

// Monta os argumentos do portao para a invocacao, ou null se nao ha como avaliar (entao nao bloqueia).
function montarArgumentos(inv, cwdBase) {
  const cwd = inv.cd ? path.resolve(cwdBase, inv.cd) : cwdBase;
  const repo = valorDe(inv.todos, '-R', '--repo') || repoDoCwd(cwd);
  if (!repo || !/^[^/\s]+\/[^/\s]+$/.test(repo)) return null;
  const base = valorDe(inv.args, '-B', '--base') || 'dev';
  if (inv.acao === 'create') {
    const card = cardDoCreate(inv.args, cwd);
    // So numero de card valido: um `--card 0` faria o portao sair 2 (uso), e o 2 nao bloqueia.
    const cardValido = !!card && /^[1-9][0-9]*$/.test(card);
    // #170: contra a main, o --local conta a rodada de todo card ja mesclado na dev (classificar, antes da regra
    // por card): julgar ali e julgar outros cards. O trem e o hotfix do gm-release (release/*) e a PR sem card
    // para a main nao sao avaliados; na main o controle e o merge humano.
    if (base === 'main') {
      if (BRANCH_DE_RELEASE.test(String(branchDoCreate(inv.args, cwd) || ''))) return { pulo: 'PR do gm-release (release/*) para a main' };
      if (!cardValido) return { pulo: 'PR sem card para a main' };
    }
    const comum = git(cwd, 'rev-parse', '--path-format=absolute', '--git-common-dir');
    const argumentos = ['--local', '--repo', repo, '--base', base];
    if (cardValido) argumentos.push('--card', card);
    // Uma pasta por card (#162), sem fallback para <git-common-dir>/esteira/: sem card, nada e repassado.
    if (comum && cardValido) {
      for (const [flag, arquivo] of [['--tratamento', 'tratamento.md'], ['--criterios', 'criterios.json']]) {
        const f = path.join(comum, 'esteira', 'card', card, arquivo);
        if (fs.existsSync(f)) argumentos.push(flag, f);
      }
    }
    return { cwd, argumentos };
  }
  // merge: o numero vem do comando; sem ele, da PR da branch atual.
  let numero = inv.args.find((a) => /^[1-9][0-9]*$/.test(a)) || null;
  if (!numero) {
    const r = cp.spawnSync('gh', ['pr', 'view', '--repo', repo, '--json', 'number', '-q', '.number'], { cwd, encoding: 'utf8', timeout: 15000 });
    if (r.status === 0 && /^[1-9][0-9]*$/.test(r.stdout.trim())) numero = r.stdout.trim();
  }
  if (!numero) return null;
  // Na maquina a config existe: os `autores` dela valem (o CI, sem ela, cai no dono do repo). So quando a PR e
  // do repo do cwd: o resolvedor escolhe o workspace pelo cwd, e `gh -R outro/repo` nao herda os autores daqui.
  const autoresDaConfig = repoDoCwd(cwd) === repo ? ['--autores-da-config'] : [];
  return { cwd, argumentos: ['--so-comentarios', ...autoresDaConfig, '--repo', repo, '--base', base, '--pr', numero] };
}

function avaliar(entrada) {
  if (!entrada || entrada.tool_name !== 'Bash' || typeof (entrada.tool_input || {}).command !== 'string') return null;
  const cwdBase = entrada.cwd || process.cwd();
  const invocacoes = acharInvocacoes(entrada.tool_input.command, null, 0);
  for (const inv of invocacoes) {
    const alvo = montarArgumentos(inv, cwdBase);
    if (!alvo) continue;
    if (alvo.pulo) { process.stderr.write('portao-pr: ' + alvo.pulo + ': portao local nao avaliado; na main a revisao e humana (regra de instrucao, sem check)\n'); continue; }
    const r = cp.spawnSync(process.execPath, [caminhoDoPortao(), ...alvo.argumentos], { cwd: alvo.cwd, encoding: 'utf8', timeout: TIMEOUT_MS });
    if (r.error || r.status !== 1) continue; // erro, timeout, uso (2) ou verde (0): nao bloqueia
    let motivo = 'o portao de achados recusou (codigo 1)';
    try {
      const saida = JSON.parse(r.stdout.trim().split('\n').pop());
      if (Array.isArray(saida.falhas) && saida.falhas.length > 0) motivo = saida.falhas.slice(0, 6).join('; ');
    } catch (_) { /* fica a mensagem generica */ }
    return 'portao de achados (' + (inv.acao === 'create' ? 'antes da PR' : 'merge') + '): ' + motivo;
  }
  return null;
}

function principal() {
  let bruto = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (c) => { bruto += c; });
  process.stdin.on('error', () => process.exit(0));
  process.stdin.on('end', () => {
    try {
      const motivo = avaliar(JSON.parse(bruto));
      if (motivo) {
        process.stdout.write(JSON.stringify({
          hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: motivo },
        }) + '\n');
      }
    } catch (_) { /* aviso precoce: erro do hook nunca bloqueia */ }
    process.exit(0);
  });
}

module.exports = { tokenizar, acharInvocacoes };
if (require.main === module) principal();
