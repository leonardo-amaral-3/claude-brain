const enviadas: { pedidoId: string; texto: string }[] = [];

/** Registra o aviso ao cliente; o envio de verdade fica fora desta loja fictícia. */
export function avisarCliente(pedidoId: string, texto: string): void {
  enviadas.push({ pedidoId, texto });
}

export function historico(pedidoId: string): string[] {
  return enviadas.filter((e) => e.pedidoId === pedidoId).map((e) => e.texto);
}
