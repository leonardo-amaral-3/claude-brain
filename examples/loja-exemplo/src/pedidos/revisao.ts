const fila = new Map<string, { pedidoId: string; motivo: string }>();

/** Poe o pedido na fila de revisao e devolve o numero do protocolo. */
export function enfileirarRevisao(pedidoId: string, motivo: string): string {
  const protocolo = `REV-${fila.size + 1}`;
  fila.set(protocolo, { pedidoId, motivo });
  return protocolo;
}

export function pendentes(): string[] {
  return [...fila.keys()];
}
