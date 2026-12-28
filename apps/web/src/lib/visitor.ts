/**
 * Telas de quem não é da equipe, no endereço do restaurante: cardápio, acompanhamento do pedido,
 * rastreio, QR Code da mesa e preços. Elas não guardam o sistema da equipe no aparelho nem se
 * recarregam no meio do uso. O link do entregador é da equipe: precisa abrir sem internet na rua.
 */
export const isVisitorPath = (pathname: string) =>
  /^\/(pedir|pedido|rastreio|mesa|site|pre[cç]os)(\/|$)/.test(safeDecode(pathname));

function safeDecode(path: string) {
  try {
    return decodeURI(path);
  } catch {
    return path;
  }
}
