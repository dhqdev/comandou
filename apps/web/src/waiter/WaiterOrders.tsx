import {
  ORDER_CHANNELS,
  ORDER_STATUSES,
  PAYMENT_STATUSES,
  fromCents,
  qtyLabel,
  toCents,
  type OrderStatus,
} from '@comandou/shared';
import { useCallback, useEffect, useState } from 'react';
import { Alert, EmptyState, Skeleton } from '../design-system';
import { CHANNEL_LABELS, ORDER_STATUS_LABELS, PAYMENT_STATUS_LABEL } from '../features/ui/format';
import {
  fold,
  ListToolbar,
  useListView,
  type ListField,
  type ListTab,
} from '../features/list-view';
import { api } from '../lib/api';
import { brl } from '../lib/money';
import { useDebounced, useRealtime } from '../lib/realtime';
import type { Order } from '../lib/types';
import { WaiterHead } from './common';
import { WaiterOrderCard, WaiterOrderSheet, whereOf } from './order-card';

/** Quantos dias de pedidos o garçom vê (o filtro de data escolhe dentro deles). */
const DAYS = 30;
const ACTIVE: OrderStatus[] = ['awaiting', 'new', 'in_production', 'cancel_requested'];
const opts = <K extends string>(keys: readonly K[], labels: Record<K, string>) =>
  keys.map((k) => ({ value: k, label: labels[k] }));

const FIELDS: ListField<Order>[] = [
  {
    key: 'date',
    label: 'Data',
    kind: 'date',
    date: (o) => o.createdAt,
    dateNote: `A data é a de criação do pedido (até ${DAYS} dias atrás).`,
    pinned: true,
  },
  {
    key: 'status',
    label: 'Situação',
    value: (o) => o.status,
    options: opts(ORDER_STATUSES, ORDER_STATUS_LABELS),
    pinned: true,
  },
  {
    key: 'channel',
    label: 'Tipo',
    value: (o) => o.channel,
    options: opts(ORDER_CHANNELS, CHANNEL_LABELS),
    pinned: true,
  },
  {
    key: 'payment',
    label: 'Pagamento',
    value: (o) => o.paymentStatus,
    options: opts(PAYMENT_STATUSES, PAYMENT_STATUS_LABEL),
  },
  {
    key: 'table',
    label: 'Mesa',
    value: (o) => (o.tableLabel ? `Mesa ${o.tableLabel}` : null),
  },
];

const TABS: ListTab[] = [
  { id: 'hoje', label: 'Hoje', filters: { date: ['today'] } },
  { id: 'andamento', label: 'Em andamento', filters: { date: ['today'], status: ACTIVE } },
  { id: 'prontos', label: 'Prontos', filters: { date: ['today'], status: ['ready'] } },
  { id: 'semana', label: 'Últimos 7 dias', filters: { date: ['7d'] } },
];

const searchText = (o: Order) =>
  fold(
    `#${o.number} ${o.number} ${whereOf(o)} ${o.customerName ?? ''} ${o.items
      .map((i) => `${qtyLabel(i.quantity, i.unit)} ${i.name}`)
      .join(' ')}`,
  );

/**
 * Aba Pedidos do garçom: os pedidos que ele lançou (até 30 dias), com a mesma barra de filtros
 * do sistema (abas, Pesquisar e filtros de data, situação e tipo) em tamanho de dedo. Tocar no
 * pedido abre o detalhe com os itens e a situação de cada um na cozinha.
 */
export function WaiterOrders() {
  const [orders, setOrders] = useState<Order[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);

  const load = useCallback(async () => {
    const from = new Date();
    from.setHours(0, 0, 0, 0);
    from.setDate(from.getDate() - DAYS);
    try {
      setOrders(
        await api<Order[]>(
          `/orders?mine=true&limit=500&from=${encodeURIComponent(from.toISOString())}`,
        ),
      );
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  const reload = useDebounced(load);
  useEffect(() => {
    void load();
  }, [load]);
  useRealtime((e) => {
    if (e.type === 'order.changed') reload();
  }, load);

  const lv = useListView({
    id: 'garcom-pedidos',
    rows: orders,
    fields: FIELDS,
    tabs: TABS,
    search: searchText,
    sorts: [{ key: 'when', label: 'Data', get: (o) => o.createdAt }],
  });
  const shown = lv.visible;
  const valid = (shown ?? []).filter((o) => o.status !== 'cancelled');
  const sold = valid.reduce((s, o) => s + toCents(o.total), 0);
  const open = orders?.find((o) => o.id === openId) ?? null;

  return (
    <div className="wt-page wt-orders">
      <WaiterHead title="Pedidos" sub="Lançados por você" />
      <div className="wt-lv">
        <ListToolbar
          lv={lv}
          searchLabel="Buscar pedido"
          searchHint="nº, mesa, comanda, cliente ou item"
          tabsScroll
          summary={
            shown &&
            `${shown.length} ${shown.length === 1 ? 'pedido' : 'pedidos'}${
              valid.length ? ` · ${brl(fromCents(sold))}` : ''
            }`
          }
        />
      </div>
      {error && <Alert tone="danger">{error}</Alert>}
      {shown === null ? (
        !error && <Skeleton variant="cards" />
      ) : shown.length === 0 ? (
        <EmptyState
          mascot="joy"
          title={orders?.length ? 'Nada com esses filtros' : 'Nenhum pedido ainda'}
          description="Os pedidos que você lançar aparecem aqui com o andamento da cozinha."
        />
      ) : (
        <div className="wt-olist">
          {shown.map((o) => (
            <WaiterOrderCard key={o.id} o={o} onOpen={() => setOpenId(o.id)} />
          ))}
        </div>
      )}
      <WaiterOrderSheet o={open} onClose={() => setOpenId(null)} />
    </div>
  );
}
