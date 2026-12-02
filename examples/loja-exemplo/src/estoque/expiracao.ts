import { RESERVA_TTL_MINUTOS, type Reserva } from "./reserva.js";

/** A reserva expirou quando passou de RESERVA_TTL_MINUTOS; o relogio e injetado para o teste. */
export function expirou(reserva: Reserva, agora: Date): boolean {
  return agora.getTime() - reserva.criadaEm.getTime() > RESERVA_TTL_MINUTOS * 60_000;
}

export function liberarExpiradas(reservas: Reserva[], agora: Date): Reserva[] {
  return reservas.filter((r) => !expirou(r, agora));
}
