import {
  CHANNEL_LABELS,
  formatBRL,
  ORDER_STATUS_LABELS,
  toCents,
  type OrderChannel,
  type OrderStatus,
} from '@comandou/shared';
import { Bike, ChevronRight, ShoppingBag, Store, Utensils } from 'lucide-react';

/** Pedido do cliente no topo da conversa (o em andamento, senão o último dos 30 dias). */
export interface ChatOrder {
  id: string;
  number: number;
  status: string;
  channel: string;
  total: string;
  paymentStatus: string;
  createdAt: string;
  items: { name: string; quantity: number }[];
  itemCount: number;
}

/** Quem é o cliente da conversa: cadastro, quantos pedidos já fez e o pedido do topo. */
export interface ChatCustomer {
  customerId: string | null;
  name: string | null;
  orders: number;
  since: string | null;
  order: ChatOrder | null;
}

/** Cor de cada situação: esperando, na cozinha, pronto, a caminho, concluído, cancelado. */
const TONE: Record<string, string> = {
  awaiting: 'wait',
  new: 'wait',
  in_production: 'cook',
  ready: 'ready',
  dispatched: 'road',
  completed: 'done',
  cancel_requested: 'bad',
  cancelled: 'bad',
};

const CHANNEL_ICON: Record<string, typeof Bike> = {
  delivery: Bike,
  pickup: ShoppingBag,
  counter: Store,
  table: Utensils,
};

const qty = (n: number) => (Number.isInteger(n) ? String(n) : String(n).replace('.', ','));

/** "há 5 min", "há 2 h", "ontem", "12/11". */
function ago(iso: string) {
  const min = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60_000));
  if (min < 1) return 'agora';
  if (min < 60) return `há ${min} min`;
  if (min < 24 * 60) return `há ${Math.floor(min / 60)} h`;
  if (min < 48 * 60) return 'ontem';
  return new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
}

/**
 * Faixa do pedido no topo da conversa (0.304, pedido do David: "status do pedido e as
 * informações de forma minimalista"): a situação com a cor, o número, os itens numa linha, o
 * canal e o total. Tocar abre o pedido.
 */
export function OrderStrip({ order: o, onOpen }: { order: ChatOrder; onOpen?(id: string): void }) {
  const Icon = CHANNEL_ICON[o.channel] ?? Store;
  const label = ORDER_STATUS_LABELS[o.status as OrderStatus] ?? o.status;
  const items =
    o.items.map((i) => `${qty(i.quantity)}× ${i.name}`).join(', ') +
    (o.itemCount > o.items.length ? ` e mais ${o.itemCount - o.items.length}` : '');
  const total = (() => {
    try {
      return formatBRL(toCents(o.total));
    } catch {
      return o.total;
    }
  })();
  return (
    <button
      type="button"
      className="wab-order"
      data-tone={TONE[o.status] ?? 'done'}
      disabled={!onOpen}
      onClick={() => onOpen?.(o.id)}
      title={onOpen ? 'Abrir o pedido' : undefined}
    >
      <span className="wab-order__status">
        <i aria-hidden />
        {label}
      </span>
      <strong className="wab-order__num">Pedido #{o.number}</strong>
      <span className="wab-order__items">{items || 'Sem itens'}</span>
      <span className="wab-order__meta">
        <span className="wab-order__channel" title={CHANNEL_LABELS[o.channel as OrderChannel]}>
          <Icon size={13} aria-hidden />
          <span>{CHANNEL_LABELS[o.channel as OrderChannel] ?? o.channel}</span>
        </span>
        <span className="wab-order__total">{total}</span>
        {o.paymentStatus === 'paid' && <span className="wab-order__paid">Pago</span>}
        <time dateTime={o.createdAt}>{ago(o.createdAt)}</time>
      </span>
      {onOpen && <ChevronRight size={16} className="wab-order__go" aria-hidden />}
    </button>
  );
}
