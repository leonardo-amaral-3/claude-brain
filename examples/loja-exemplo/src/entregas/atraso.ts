import { avisarCliente } from "../notificacao/enviar.js";

/** Dias alem do prazo prometido a partir dos quais a entrega conta como atrasada. */
export const TOLERANCIA_ATRASO_DIAS = 2;

export function atrasada(prazo: Date, agora: Date): boolean {
  const dias = (agora.getTime() - prazo.getTime()) / 86_400_000;
  return dias > TOLERANCIA_ATRASO_DIAS;
}

export function verificarEntrega(pedidoId: string, prazo: Date, agora: Date): boolean {
  const atraso = atrasada(prazo, agora);
  if (atraso) avisarCliente(pedidoId, "sua entrega esta atrasada");
  return atraso;
}
