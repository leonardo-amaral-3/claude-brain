export type EstadoPedido = "aberto" | "pago" | "enviado" | "cancelado";

export interface Pedido {
  id: string;
  estado: EstadoPedido;
  totalCentavos: number;
  criadoEm: Date;
  enviadoEm?: Date;
}

export function novoPedido(id: string, totalCentavos: number, agora = new Date()): Pedido {
  return { id, estado: "aberto", totalCentavos, criadoEm: agora };
}

export function pagar(pedido: Pedido): Pedido {
  if (pedido.estado !== "aberto") throw new Error(`pedido ${pedido.id} nao esta aberto`);
  return { ...pedido, estado: "pago" };
}
