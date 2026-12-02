export interface FaixaFrete {
  cepDe: number;
  cepAte: number;
  valorCentavos: number;
}

export const FAIXAS: FaixaFrete[] = [
  { cepDe: 1000000, cepAte: 19999999, valorCentavos: 1500 },
  { cepDe: 20000000, cepAte: 59999999, valorCentavos: 2500 },
  { cepDe: 60000000, cepAte: 99999999, valorCentavos: 4000 },
];

/** Valor do frete pela faixa em que o CEP cai; CEP fora de todas as faixas nao tem entrega. */
export function calcularFrete(cep: number): number {
  const faixa = FAIXAS.find((f) => cep >= f.cepDe && cep <= f.cepAte);
  if (!faixa) throw new Error(`cep ${cep} fora das faixas de entrega`);
  return faixa.valorCentavos;
}
