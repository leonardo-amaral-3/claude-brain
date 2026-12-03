import { type Pedido } from "./pedido.js";
import { enfileirarRevisao } from "./revisao.js";

/** Valor acima do qual todo cancelamento passa por revisao humana. */
export const LIMITE_CANCELAMENTO_DIRETO_CENTAVOS = 50_000;

export type ResultadoCancelamento = { cancelado: Pedido } | { emRevisao: string };

/**
 * Cancela um pedido. Pedido enviado ou de valor alto nunca cancela direto: vai para a fila de
 * revisao, porque o estorno de um pedido que ja saiu nao se desfaz.
 */
export function cancelar(pedido: Pedido): ResultadoCancelamento {
  const precisaRevisao = pedido.estado === "enviado" || pedido.totalCentavos > LIMITE_CANCELAMENTO_DIRETO_CENTAVOS;
  if (precisaRevisao) return { emRevisao: enfileirarRevisao(pedido.id, "cancelamento") };
  return { cancelado: { ...pedido, estado: "cancelado" } };
}
