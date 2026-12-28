import { fromCents, toCents } from '@comandou/shared';
import { brl } from '../../lib/money';
import {
  type AccountState,
  addressLine,
  type CustomerInfo,
  guestPinFor,
  type PublicMenu,
  type PublicTable,
  type SavedAddress,
  tableOrders,
} from './store';

/**
 * O que o alto do Cardápio diz, sem React: como o cliente vai pedir (OrderMode.tsx) e a mesa do
 * QR Code (TableCard.tsx). Os cartões e a primeira tela da abertura (`src/boot/first-menu.ts`) leem
 * daqui, então mostram sempre a mesma coisa.
 */

export type OrderMode = 'delivery' | 'pickup' | 'table';

/** Jeitos de pedir que a loja aceita agora, na ordem em que aparecem. */
export function orderModes({ store: s }: PublicMenu) {
  const out: { value: OrderMode; label: string; hint: string }[] = [];
  if (s.acceptsDelivery)
    out.push({ value: 'delivery', label: 'Delivery', hint: `${s.etaMin}–${s.etaMax} min` });
  if (s.acceptsPickup) out.push({ value: 'pickup', label: 'Retirar', hint: 'No balcão' });
  if (s.tables && s.isOpen) out.push({ value: 'table', label: 'Na mesa', hint: 'Estou aqui' });
  return out;
}

/** O jeito marcado: o último que o cliente escolheu, se a loja ainda aceita. */
export function orderMode({ store: s }: PublicMenu, customer: CustomerInfo): OrderMode {
  if (customer.channel === 'pickup' && s.acceptsPickup) return 'pickup';
  if (s.acceptsDelivery) return 'delivery';
  return s.acceptsPickup ? 'pickup' : 'table';
}

export interface DeliveryPlace {
  /** Endereço salvo da conta (o padrão, senão o primeiro). */
  home: SavedAddress | null;
  title: string;
  text: string;
  fee: string;
  /** Endereço com o ponto confirmado no mapa. */
  ok: boolean;
}

/** Para onde vai a entrega: o endereço da conta, o digitado neste aparelho ou nenhum ainda. */
export function deliveryPlace(
  { store: s }: PublicMenu,
  customer: CustomerInfo,
  account: AccountState | null,
): DeliveryPlace {
  const saved = account?.addresses ?? [];
  const home = saved.find((a) => a.isDefault) ?? saved[0] ?? null;
  const typed = !!(customer.street.trim() && customer.number.trim() && customer.district.trim());
  const address = home ? addressLine(home) : typed ? addressLine(customer) : null;
  const ok = home
    ? !!(home.lat && home.lng)
    : typed && !account?.customer && !!guestPinFor(customer);
  return {
    home,
    title: !address
      ? 'Onde vamos entregar?'
      : ok
        ? 'Entregar em · local confirmado'
        : 'Entregar em · confirme no mapa',
    text: address ?? 'Informe o endereço e confirme no mapa',
    fee: s.deliveryZones
      ? 'Taxa pelo bairro'
      : toCents(s.deliveryFee)
        ? `Entrega ${brl(s.deliveryFee)}`
        : 'Entrega grátis',
    ok,
  };
}

/** Mesa do QR Code: a frase dela, o que dá para fazer por ali e os pedidos deste aparelho. */
export function tableFacts(menu: PublicMenu, table: PublicTable) {
  const sent = tableOrders(table.id);
  const spent = sent.reduce((n, o) => n + (o.totalCents ?? 0), 0);
  const pickup = !!table.selfPickup;
  const fee = Number(table.serviceFeePercent ?? 0) || 0;
  // Pagar pelo celular: Pix (com comprovante ou do PagBank) e cartão pelo PagBank.
  const card = !!menu.onlinePay;
  const pix = !!menu.pix || card;
  return {
    pickup,
    pix,
    line:
      (!menu.store.isOpen
        ? 'Pedidos pelo celular pausados. Chame o garçom.'
        : pickup
          ? 'Peça por aqui e avisamos quando estiver pronto no balcão.'
          : 'Peça por aqui e a gente leva até a mesa.') +
      (fee > 0 ? ` Serviço de ${fee.toLocaleString('pt-BR')}%.` : ''),
    payHint: pix && card ? 'Pix ou cartão' : pix ? 'Pelo Pix' : 'Ver o total',
    ordersHint: sent.length
      ? `${sent.length} ${sent.length === 1 ? 'pedido' : 'pedidos'}`
      : 'Nada ainda',
    /** "2 pedidos enviados · R$ 84,00" (null sem pedido com valor). */
    sent:
      sent.length && spent > 0
        ? `${sent.length === 1 ? '1 pedido enviado' : `${sent.length} pedidos enviados`} · ${brl(fromCents(spent))}`
        : null,
  };
}
