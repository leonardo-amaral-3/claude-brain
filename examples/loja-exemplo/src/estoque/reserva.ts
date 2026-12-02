/** Minutos que uma reserva de estoque vale sem pagamento. */
export const RESERVA_TTL_MINUTOS = 30;

export interface Reserva {
  sku: string;
  quantidade: number;
  criadaEm: Date;
}

export function reservar(sku: string, quantidade: number, agora = new Date()): Reserva {
  if (quantidade <= 0) throw new Error("quantidade invalida");
  return { sku, quantidade, criadaEm: agora };
}
