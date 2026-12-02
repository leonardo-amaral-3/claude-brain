import { cancelar } from "./pedidos/cancelamento.js";
import { novoPedido } from "./pedidos/pedido.js";
import { calcularFrete } from "./frete/faixas.js";
import { aplicarCupom } from "./cupom/cupom.js";

/** Monta o fluxo de uma compra de ponta a ponta; as rotas HTTP ficam fora do exemplo. */
export function exemploDeCompra(cep: number) {
  const frete = calcularFrete(cep);
  const total = aplicarCupom(10_000 + frete, [{ codigo: "BEMVINDO", percentual: 10 }]);
  const pedido = novoPedido("p-1", total);
  return { pedido, cancelamento: cancelar(pedido) };
}
