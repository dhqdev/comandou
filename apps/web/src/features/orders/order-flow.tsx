import type { OrderChannel, OrderStatus } from '@comandou/shared';
import { Bike, Check, HandPlatter, ShoppingBag, Store, Utensils, Wallet } from 'lucide-react';
import type { ReactNode } from 'react';
import { appDriverTakes } from '../channels/AppDriver';
import type { Order } from '../../lib/types';

/**
 * As quatro etapas do pedido no celular e no tablet (redesenho de 30/11): Análise, Produção,
 * Prontos e Saiu. Mesmo agrupamento das colunas do quadro do PDV.
 */
export type StageKey = 'analise' | 'producao' | 'prontos' | 'saiu';
export const STAGES: { key: StageKey; label: string; statuses: OrderStatus[] }[] = [
  { key: 'analise', label: 'Análise', statuses: ['awaiting'] },
  { key: 'producao', label: 'Produção', statuses: ['new', 'in_production'] },
  { key: 'prontos', label: 'Prontos', statuses: ['ready'] },
  { key: 'saiu', label: 'Saiu', statuses: ['dispatched'] },
];
export const isStage = (v: string | null | undefined): v is StageKey =>
  !!v && STAGES.some((s) => s.key === v);
export const stageOf = (o: Pick<Order, 'status'>) =>
  STAGES.find((s) => s.statuses.includes(o.status))?.key ?? null;

/** Pedido de mesa que já chegou na mesa sai da lista (a conta fica na comanda). */
export const onBoard = (o: Order) =>
  o.status !== 'cancel_requested' && !(o.channel === 'table' && o.status === 'ready' && o.servedAt);

export const CHANNEL_ICON: Record<OrderChannel, ReactNode> = {
  delivery: <Bike />,
  pickup: <ShoppingBag />,
  counter: <Store />,
  table: <Utensils />,
};

export const CHANNEL_NAME: Record<OrderChannel, string> = {
  delivery: 'Delivery',
  pickup: 'Retirada',
  counter: 'Balcão',
  table: 'Mesa',
};

/** "Delivery", "Mesa 5", "Retirada": o canal como aparece na linha. */
export const channelText = (o: Pick<Order, 'channel' | 'tableLabel'>) =>
  o.channel === 'table' && o.tableLabel ? `Mesa ${o.tableLabel}` : CHANNEL_NAME[o.channel];

export const minutesAgo = (iso: string, now = Date.now()) =>
  Math.max(0, Math.floor((now - Date.parse(iso)) / 60_000));

/** Tempo na pílula: cinza, âmbar com 12 min e vermelho com 15 min (Componentes, 30/11). */
export const ageTone = (min: number) => (min >= 15 ? 'danger' : min >= 12 ? 'warning' : 'neutral');
export const ageText = (min: number) =>
  min < 1
    ? 'agora'
    : min < 60
      ? `${min} min`
      : min < 1440
        ? `${Math.floor(min / 60)}h${String(min % 60).padStart(2, '0')}`
        : `${Math.floor(min / 1440)} d`;

/** Atrasado: em produção há 15 minutos ou mais. */
export const isLate = (o: Order, now = Date.now()) =>
  (o.status === 'new' || o.status === 'in_production') &&
  minutesAgo(o.acceptedAt ?? o.createdAt, now) >= 15;

export type NextStep =
  | { kind: 'status'; label: string; to: OrderStatus; icon: ReactNode }
  | { kind: 'serve'; label: string; icon: ReactNode }
  | { kind: 'dispatch'; label: string; icon: ReactNode }
  | { kind: 'open'; label: string; icon: ReactNode };

/**
 * Próximo passo do pedido, **com nome** (Aceitar, Pronto, Saiu, Entregue): o botão da linha faz
 * a ação sem abrir o pedido. Delivery pronto: "Saiu" (escolher quem leva); nos outros, "Entregue".
 * Com saldo em aberto, "Receber" abre o pedido (não conclui sem pagamento).
 */
export function nextStep(o: Order): NextStep | null {
  if (o.status === 'awaiting')
    return { kind: 'status', label: 'Aceitar', to: 'new', icon: <Check /> };
  if (o.status === 'new' || o.status === 'in_production')
    return { kind: 'status', label: 'Pronto', to: 'ready', icon: <Check /> };
  if (o.status === 'ready' && o.channel === 'table')
    return { kind: 'serve', label: 'Entregue', icon: <HandPlatter /> };
  if (o.status === 'ready' && o.channel === 'delivery' && appDriverTakes(o)) return null;
  if (o.status === 'ready' && o.channel === 'delivery')
    return { kind: 'dispatch', label: 'Saiu', icon: <Bike /> };
  if (o.status === 'ready' && Number(o.balance) > 0)
    return { kind: 'open', label: 'Receber', icon: <Wallet /> };
  if (o.status === 'ready')
    return { kind: 'status', label: 'Entregue', to: 'completed', icon: <Check /> };
  if (o.status === 'dispatched')
    return { kind: 'status', label: 'Entregue', to: 'completed', icon: <Check /> };
  return null;
}

/** "3 itens", "1 item". */
export const itemsText = (o: Pick<Order, 'items'>) => {
  const n = o.items.reduce(
    (t, i) => t + (Number(i.quantity) >= 1 ? Math.round(Number(i.quantity)) : 1),
    0,
  );
  return `${n} ${n === 1 ? 'item' : 'itens'}`;
};
