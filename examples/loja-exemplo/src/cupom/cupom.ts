export interface Cupom {
  codigo: string;
  percentual: number;
}

/** Um cupom por pedido: cupons nao acumulam, o segundo e recusado. */
export function aplicarCupom(totalCentavos: number, cupons: Cupom[]): number {
  if (cupons.length > 1) throw new Error("cupons nao acumulam");
  const [cupom] = cupons;
  if (!cupom) return totalCentavos;
  return Math.round(totalCentavos * (1 - cupom.percentual / 100));
}
