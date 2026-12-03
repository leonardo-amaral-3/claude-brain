// Estado da frente do condutor (#113 F4a, E1/E5): gravação atômica, orçamento por tentativa,
// intenção antes do lançamento e PID depois, e as primitivas de reconciliação da retomada.
// Só dado e função pura (mais a gravação); quem decide o que fazer com cada classe é o condutor.
//
// API:
//   VERSAO (2) · VERSOES_LIDAS ({1,2}) · ORCAMENTO_PADRAO (40)
//   escreverAtomico(arquivo, conteudo)
//   migrarEstado(est, {orcamento?})      v1 (frente em voo do frente.mjs antigo) → v2, sem perder campo;
//                                        versão desconhecida → Error
//   carregarEstado(dir, {orcamento?})    null se não há estado; senão o estado migrado
//   salvarEstado(dir, est)               troca atômica de `estado.json`
//   reservarOrcamento(est, motivo)       consome 1 unidade na memória:
//                                        {ok:true, reservado, teto} | {ok:false, parada:{caso:"d", motivo}}
//   reservarOrcamentoGravando(dir, est, motivo)   idem, e grava no disco ANTES de devolver (antes do disparo)
//   devolverOrcamento(est, motivo)       estorna 1 unidade quando se sabe que o disparo não aconteceu
//                                        (sem vaga, `claude` que não abriu); o chamador grava em seguida
//   registrarGasto(est, motivo)          conta 1 unidade já gasta, mesmo acima do teto (a sessão que o
//                                        painel abriu por dentro, como o fallback GPT→Claude do papel)
//   registrarIntencao(u, {id, estacao, task, prompt?, saida?, erro?})   põe a sessão em `u.sessoes`
//                                        com `intencao` e sem `pid`; o chamador grava o estado em seguida
//   registrarPid(u, id, pid, inicio?)    grava o PID da filha na sessão (depois do spawn) e o instante de
//                                        partida dela (`/proc/<pid>/stat`), para um PID reaproveitado não
//                                        passar pela filha na retomada
//   CLASSES                              'encerrada' | 'intencao-sem-pid' | 'viva' | 'morta-com-saida' | 'perdida'
//   classificarSessao(s, {pidVivo, temSaida})   uma classe por sessão, sem efeito colateral
//   reconciliar(est, {pidVivo, temSaida})       [{unidade, sessao, classe}] das sessões sem `fim`
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const VERSAO = 2;
export const VERSOES_LIDAS = new Set([1, 2]);
export const ORCAMENTO_PADRAO = 40;
export const CLASSES = Object.freeze({
  ENCERRADA: "encerrada",
  INTENCAO_SEM_PID: "intencao-sem-pid",
  VIVA: "viva",
  MORTA_COM_SAIDA: "morta-com-saida",
  PERDIDA: "perdida",
});

// Estado, prompts e saídas falam de repo que pode ser privado: só o dono lê (0600).
export function escreverAtomico(arquivo, conteudo) {
  const tmp = `${arquivo}.tmp-${process.pid}`;
  writeFileSync(tmp, conteudo, { mode: 0o600 });
  renameSync(tmp, arquivo);
}

export function migrarEstado(est, { orcamento } = {}) {
  if (!est || !VERSOES_LIDAS.has(est.versao)) {
    throw new Error(`versão de estado desconhecida: ${est && est.versao} (este condutor lê a ${[...VERSOES_LIDAS].join(" e ")})`);
  }
  if (est.versao === 2) return est;
  // v1: nada se perde; só ganha o orçamento (as sessões já abertas contam como reservadas). As sessões de
  // papel do painel nunca estiveram em `u.sessoes` (o frente.mjs antigo não rodava painel): a contagem é a
  // das sessões de passo, e um v1 em voo começa com o que de fato abriu.
  const gasto = (est.unidades || []).reduce((n, u) => n + (u.sessoes || []).length, 0);
  return { ...est, versao: VERSAO, orcamento: { teto: orcamento ?? ORCAMENTO_PADRAO, reservado: gasto, motivos: [] } };
}

export function carregarEstado(dir, opcoes) {
  const arq = join(dir, "estado.json");
  if (!existsSync(arq)) return null;
  return migrarEstado(JSON.parse(readFileSync(arq, "utf8")), opcoes);
}

export function salvarEstado(dir, est) {
  escreverAtomico(join(dir, "estado.json"), JSON.stringify(est, null, 2));
}

export function reservarOrcamento(est, motivo = "") {
  est.orcamento ||= { teto: ORCAMENTO_PADRAO, reservado: 0, motivos: [] };
  const o = est.orcamento;
  if (o.reservado >= o.teto) {
    return { ok: false, parada: { caso: "d", motivo: `orçamento da frente esgotado: ${o.reservado} de ${o.teto} sessões já reservadas${motivo ? ` (pedida: ${motivo})` : ""}` } };
  }
  o.reservado += 1;
  (o.motivos ||= []).push(motivo);
  return { ok: true, reservado: o.reservado, teto: o.teto };
}

export function reservarOrcamentoGravando(dir, est, motivo = "") {
  const r = reservarOrcamento(est, motivo);
  if (r.ok) salvarEstado(dir, est);
  return r;
}

export function devolverOrcamento(est, motivo = "") {
  const o = est.orcamento;
  if (!o || o.reservado <= 0) return;
  o.reservado -= 1;
  (o.motivos ||= []).push(`estorno: ${motivo}`);
}

export function registrarGasto(est, motivo = "") {
  est.orcamento ||= { teto: ORCAMENTO_PADRAO, reservado: 0, motivos: [] };
  est.orcamento.reservado += 1;
  (est.orcamento.motivos ||= []).push(motivo);
}

export function registrarIntencao(u, { id, estacao, task = null, prompt = null, saida = null, erro = null, agora = Date.now() }) {
  const reg = { id, pid: null, estacao, task, inicio: agora, fim: null, intencao: agora, prompt, saida, erro };
  (u.sessoes ||= []).push(reg);
  return reg;
}

export function registrarPid(u, id, pid, inicio = null) {
  const s = (u.sessoes || []).find((x) => x.id === id);
  if (!s) throw new Error(`sessão ${id} não registrada`);
  s.pid = pid;
  s.pidInicio = inicio;
  return s;
}

export function classificarSessao(s, { pidVivo = () => false, temSaida = () => false } = {}) {
  if (s.fim) return CLASSES.ENCERRADA;
  if (s.pid == null) return CLASSES.INTENCAO_SEM_PID;
  if (pidVivo(s.pid, s.pidInicio ?? null)) return CLASSES.VIVA;
  return temSaida(s) ? CLASSES.MORTA_COM_SAIDA : CLASSES.PERDIDA;
}

export function reconciliar(est, opcoes) {
  const fora = [];
  for (const unidade of est.unidades || []) {
    for (const sessao of unidade.sessoes || []) {
      const classe = classificarSessao(sessao, opcoes);
      if (classe !== CLASSES.ENCERRADA) fora.push({ unidade, sessao, classe });
    }
  }
  return fora;
}
