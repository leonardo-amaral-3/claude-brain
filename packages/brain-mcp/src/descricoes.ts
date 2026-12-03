/**
 * As descrições de tools que citam exemplos do domínio de quem instalou. Os exemplos vêm da config
 * efetiva (padrão, preset, pack, config); a prosa e a pontuação são fixas, para que um pack com os
 * exemplos de antes devolva as mesmas strings de antes, byte a byte.
 */
export interface Exemplos {
  buscaPalavraChave: string;
  buscaPergunta: string;
  repos: string[];
  card: string;
  arquivo: string;
}

export function descricoes(
  produto: string,
  ex: Exemplos
): { search: string; repo: string; vizinhanca: string; alvo: string } {
  return {
    search:
      `Busca híbrida (BM25 + similaridade semântica) sobre TODO o contexto do produto ${produto}: specs de planning (PRD/tech-spec/tasks), docs, diário de sessões, memória, mapas de arquitetura, notas do produto, cards/PRs do GitHub e o próprio código-fonte dos repos. ` +
      "USE ESTA TOOL ANTES de explorar arquivos manualmente ou lançar agentes de exploração — uma consulta aqui costuma achar de uma vez a spec, o card e o arquivo que implementam algo. " +
      `Aceita tanto palavras-chave (\`${ex.buscaPalavraChave}\`) quanto a pergunta inteira (\`${ex.buscaPergunta}\`) — a metade semântica cobre o caso em que você não sabe o termo exato. ` +
      "Filtre por source ('mapa' para arquitetura, 'code' para código, 'diario' para histórico de sessões, 'github' para cards/PRs).",
    repo: `ex.: ${ex.repos.join(", ")}`,
    vizinhanca:
      "Percorre o grafo do produto a partir de um card, PR, feature ou arquivo e mostra o que está ligado a ele: " +
      "qual PR implementou o card, qual spec o descreve, quais arquivos ele toca, quais sessões e decisões o mencionam. " +
      `Use ANTES de mexer em algo para saber o que aquilo puxa junto ('o que mudou por causa do #${ex.card}?', ` +
      `'quais decisões tocaram ${ex.arquivo}?'). As ligações vêm dos dados (corpo do PR, branch, pasta de planning, ` +
      "arquivos citados em crase), não de adivinhação — arquivo com nome ambíguo simplesmente não é ligado.",
    alvo: `número do card (${ex.card}), #${ex.card}, repo#${ex.card}, slug da feature, ou nome de arquivo (${ex.arquivo})`,
  };
}
