import { ConflictException } from '@nestjs/common';

/**
 * Conta da mesa só se recebe com a cozinha terminada (0.285, David: "eu consegui fechar um
 * pedido mesmo ele não tendo acabado lá na cozinha"). Fechar a conta já era barrado com pedido em
 * produção, mas receber não: o pedido ficava "Pago" ainda como "Novo". Vale para quem recebe no
 * sistema (conta da mesa/comanda e o pedido dela avulso); o balcão e a entrega, que se pagam
 * antes de preparar, ficam como estão, e o cliente pagando pelo celular (Pix e PagBank) também.
 * Quem não usa a tela da cozinha marca "Pronto" no pedido (a janela da mesa tem o atalho).
 */
export const IN_KITCHEN = ['new', 'in_production', 'cancel_requested'] as const;

export const inKitchen = (status: string) => (IN_KITCHEN as readonly string[]).includes(status);

export const KITCHEN_PENDING_CODE = 'kitchen_pending';

export function kitchenPendingMessage(numbers: number[]) {
  const list = numbers.map((n) => `#${n}`).join(', ');
  return numbers.length === 1
    ? `O pedido ${list} ainda está na cozinha. Marque como pronto para receber.`
    : `Os pedidos ${list} ainda estão na cozinha. Marque como prontos para receber.`;
}

/** Barra o recebimento de pedido de mesa/comanda que a cozinha ainda não terminou. */
export function assertKitchenDone(
  orders: { number: number; status: string; tab_id: string | null }[],
) {
  const cooking = orders.filter((o) => o.tab_id && inKitchen(o.status));
  if (cooking.length)
    throw new ConflictException({
      code: KITCHEN_PENDING_CODE,
      message: kitchenPendingMessage(cooking.map((o) => o.number)),
    });
}
