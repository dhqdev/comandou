import {
  ORDER_CHANNELS,
  ORDER_STATUSES,
  PAYMENT_METHODS,
  PAYMENT_STATUSES,
  type OrderStatus,
  qtyLabel,
} from '@comandou/shared';
import { ChevronDown, ChevronUp, ChevronsUpDown, ClipboardList, RotateCw } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { Alert, Badge, EmptyState, PHONE_MQ, Skeleton, useMedia } from '../../design-system';
import {
  CHANNEL_LABELS,
  ORDER_STATUS_LABELS,
  PAYMENT_METHOD_LABELS,
  PAYMENT_STATUS_LABEL,
  PAYMENT_STATUS_TONE,
  STATUS_TONE,
  dateTime,
  time,
} from '../../features/ui/format';
import {
  boundsToIso,
  DATE_PRESETS,
  dateBounds,
  fold,
  ListTable,
  ListToolbar,
  useListView,
  type ListField,
  type ListSort,
  type ListTab,
} from '../../features/list-view';
import { OrderDetailModal } from '../../features/orders/OrderDetailModal';
import { STAGES } from '../../features/orders/order-flow';
import { api } from '../../lib/api';
import { useLinkParam } from '../../lib/deep-link';
import { brl } from '../../lib/money';
import { useDebounced, useRealtime } from '../../lib/realtime';
import type { Order } from '../../lib/types';
import './orders.css';
import { appLabel, hasCustomApp, useAppLabels } from '../../features/channels/app-labels';
import { ChannelBadge } from '../../features/channels/ChannelBadge';

const LIMIT = 500;

const ACTIVE: OrderStatus[] = ORDER_STATUSES.filter((s) => s !== 'completed' && s !== 'cancelled');

const who = (o: Order) =>
  o.tableLabel
    ? `Mesa ${o.tableLabel}`
    : o.tabNumber
      ? `Comanda ${o.tabNumber}`
      : (o.customerName ?? '');

/** Nome e telefone do cliente embaixo da mesa/comanda (ou só o telefone). */
function subline(o: Order) {
  const name = o.customerName && o.customerName !== who(o) ? o.customerName : null;
  return [name, o.customerPhone].filter(Boolean).join(' · ');
}

function itemsSummary(o: Order) {
  return o.items.map((i) => `${qtyLabel(i.quantity, i.unit)} ${i.name}`).join(', ');
}

const digits = (s: string) => s.replace(/\D/g, '');
const opts = <K extends string>(keys: readonly K[], labels: Record<K, string>) =>
  keys.map((k) => ({ value: k, label: labels[k] }));

const FIELDS: ListField<Order>[] = [
  {
    key: 'date',
    label: 'Data',
    kind: 'date',
    date: (o) => o.createdAt,
    dateNote: 'A data é a de criação do pedido.',
    pinned: true,
    server: true,
  },
  {
    key: 'status',
    label: 'Status op.',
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
    label: 'Status fin.',
    value: (o) => o.paymentStatus,
    options: opts(PAYMENT_STATUSES, PAYMENT_STATUS_LABEL),
  },
  {
    key: 'source',
    label: 'Origem',
    value: (o) => o.source ?? 'staff',
    options: [
      { value: 'staff', label: 'Equipe' },
      { value: 'online', label: 'Cardápio online' },
      { value: 'app', label: 'Aplicativos de delivery' },
    ],
  },
  {
    // Cada aplicativo pelo nome (iFood, 99Food, aiqfome...); as opções vêm dos pedidos da lista.
    key: 'app',
    label: 'Aplicativo',
    value: (o) => (o.appChannel ? appLabel(o.appChannel) : null),
  },
  {
    key: 'paymentHint',
    label: 'Forma de pagamento',
    value: (o) => [
      ...new Set([
        ...(o.payments ?? []).map((p) => p.method),
        ...(o.paymentHint ? [o.paymentHint] : []),
      ]),
    ],
    options: opts(PAYMENT_METHODS, PAYMENT_METHOD_LABELS),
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
  {
    id: 'receber',
    label: 'A receber',
    filters: { date: ['today'], payment: ['unpaid', 'partial'] },
  },
  {
    // Concluídos sem pagar tudo (fiado / acerto pendente do entregador): a cobrar.
    id: 'em-aberto',
    label: 'Concluídos em aberto',
    filters: { date: ['30d'], status: ['completed'], payment: ['unpaid', 'partial'] },
  },
  { id: 'semana', label: 'Últimos 7 dias', filters: { date: ['7d'] } },
  // Todos os aplicativos de delivery juntos (o filtro "Aplicativo" separa um por um).
  { id: 'aplicativos', label: 'Aplicativos', filters: { date: ['today'], source: ['app'] } },
];

const SORTS: ListSort<Order>[] = [
  { key: 'createdAt', label: 'Data', get: (o) => o.createdAt },
  { key: 'number', label: 'Número', get: (o) => o.number },
  { key: 'customer', label: 'Cliente / mesa', get: (o) => fold(who(o)), asc: true },
  { key: 'status', label: 'Status op.', get: (o) => ORDER_STATUSES.indexOf(o.status), asc: true },
  {
    key: 'payment',
    label: 'Status fin.',
    get: (o) => PAYMENT_STATUSES.indexOf(o.paymentStatus),
    asc: true,
  },
  { key: 'total', label: 'Valor', get: (o) => Number(o.total) },
];

const searchText = (o: Order) =>
  `#${o.number} ${who(o)} ${o.customerName ?? ''} ${digits(o.customerPhone ?? '')} ${itemsSummary(o)} ${
    o.appChannel ? `${appLabel(o.appChannel)} ${o.externalCode ?? ''}` : ''
  }`;

/** Pedido de hoje mostra só a hora; de outro dia, a data e a hora. */
const when = (iso: string) =>
  new Date(iso).toDateString() === new Date().toDateString() ? time(iso) : dateTime(iso);

/**
 * Pedidos. Uma lista com os filtros em todo tamanho: no notebook e no tablet a tabela; no celular
 * (0.343, pedido do David: "quero que fique em lista, daí eu aplico os filtros") uma linha
 * compacta por pedido (`PhoneRows`), sem a visão por etapa de antes (OrdersNow, de 30/11).
 */
export function OrdersPage() {
  return <OrdersList />;
}

function OrdersList() {
  const phone = useMedia(PHONE_MQ);
  const [orders, setOrders] = useState<Order[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  useLinkParam('abrir', setOpenId);
  // Aplicativo Open Delivery cadastrado: o filtro e a busca usam o nome dado no Super Admin.
  const labelsVersion = useAppLabels(hasCustomApp(orders?.map((o) => o.appChannel) ?? []));
  useEffect(() => {
    if (labelsVersion) setOrders((list) => (list ? [...list] : list));
  }, [labelsVersion]);
  const lv = useListView({
    id: 'pedidos',
    rows: orders,
    fields: FIELDS,
    tabs: TABS,
    search: searchText,
    sorts: SORTS,
  });
  // Os números de "Pedidos agora" do Hoje (celular) abrem aqui com ?etapa=: vira o filtro de
  // situação de hoje (a tela por etapa saiu na 0.343).
  const [params, setParams] = useSearchParams();
  const stage = params.get('etapa');
  useEffect(() => {
    const st = STAGES.find((x) => x.key === stage);
    if (!stage) return;
    if (st) {
      lv.setField('date', ['today']);
      lv.setField('status', st.statuses);
    }
    setParams(
      (p) => {
        p.delete('etapa');
        return p;
      },
      { replace: true },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage]);
  const period = lv.filters.date?.[0];
  const [periodCounts, setPeriodCounts] = useState<Record<string, number> | null>(null);

  const load = useCallback(async () => {
    const p = new URLSearchParams({ limit: String(LIMIT) });
    const b = dateBounds(period);
    if (b) {
      const [from, to] = boundsToIso(b);
      p.set('from', from);
      p.set('to', to);
    }
    // Quantos pedidos cada atalho do filtro de data tem (a lista só traz o período escolhido).
    const c = new URLSearchParams();
    for (const preset of DATE_PRESETS)
      c.append('r', [preset.value, ...boundsToIso(dateBounds(preset.value)!)].join(','));
    void api<Record<string, number>>(`/orders/period-counts?${c}`)
      .then(setPeriodCounts)
      .catch(() => setPeriodCounts(null));
    try {
      setOrders(await api<Order[]>(`/orders?${p}`));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [period]);
  // Um pedido andando manda vários avisos seguidos: a lista do dia se refaz uma vez só.
  const reload = useDebounced(load, 1000);
  useEffect(() => {
    void load();
  }, [load]);
  useRealtime((e) => {
    if (e.type === 'order.changed') reload();
  }, load);

  const rows = lv.visible;
  const total =
    rows?.reduce((s, o) => (o.status === 'cancelled' ? s : s + Number(o.total)), 0) ?? 0;

  const th = (key: string, label: string, className?: string) => {
    const on = lv.sort.key === key;
    const Icon = !on ? ChevronsUpDown : lv.sort.desc ? ChevronDown : ChevronUp;
    return (
      <th
        className={className}
        aria-sort={on ? (lv.sort.desc ? 'descending' : 'ascending') : undefined}
      >
        <button
          type="button"
          className="ord-sort"
          data-on={on || undefined}
          onClick={() =>
            lv.setSort(
              on
                ? { key, desc: !lv.sort.desc }
                : { key, desc: !SORTS.find((x) => x.key === key)?.asc },
            )
          }
        >
          {label}
          <Icon size={13} aria-hidden />
        </button>
      </th>
    );
  };

  return (
    <>
      <section className="cm-card ord-board">
        <h1 className="cm-sr-only">Pedidos</h1>
        <ListToolbar
          lv={lv}
          searchLabel="Buscar pedido"
          dateCounts={{ date: periodCounts }}
          searchHint="nº, cliente, telefone, mesa ou item"
          tabsScroll
          actions={
            // No celular a lista já se atualiza sozinha: sem o botão, as abas ficam numa linha só.
            phone ? undefined : (
              <>
                <button
                  type="button"
                  className="ord-icon-btn"
                  onClick={() => void load()}
                  aria-label="Atualizar"
                  title="Atualizar"
                >
                  <RotateCw size={15} aria-hidden />
                </button>
              </>
            )
          }
          summary={
            rows === null
              ? '…'
              : `${rows.length} ${rows.length === 1 ? 'pedido' : 'pedidos'}${rows.length ? ` · ${brl(total.toFixed(2))}` : ''}${
                  // A lista traz no máximo LIMIT pedidos: avisa que o período tem mais.
                  orders?.length === LIMIT ? ` · só os ${LIMIT} mais recentes` : ''
                }`
          }
        />

        {error && (
          <div className="ord-alert">
            <Alert tone="danger">{error}</Alert>
          </div>
        )}

        {rows === null ? (
          <div style={{ padding: 16 }}>
            <Skeleton height={160} />
          </div>
        ) : rows.length === 0 ? (
          <EmptyState
            icon={<ClipboardList size={20} />}
            title="Nenhum pedido para os filtros selecionados"
            action={
              lv.active || lv.query ? (
                <button type="button" className="ord-clear" onClick={lv.clear}>
                  Limpar filtros
                </button>
              ) : undefined
            }
          />
        ) : phone ? (
          <PhoneRows rows={rows} onOpen={setOpenId} />
        ) : (
          <ListTable>
            <table className="cm-table cm-table--click lv-table ord-table">
              <thead>
                <tr>
                  {th('number', 'Nº')}
                  {th('createdAt', 'Data')}
                  <th className="ord-col-type">Tipo</th>
                  {th('customer', 'Cliente / mesa', 'ord-col-who')}
                  <th className="ord-col-items">Itens</th>
                  {th('status', 'Status op.')}
                  {th('payment', 'Status fin.')}
                  {th('total', 'Valor', 'cm-num')}
                </tr>
              </thead>
              <tbody>
                {rows.map((o) => (
                  <tr
                    key={o.id}
                    onClick={() => setOpenId(o.id)}
                    tabIndex={0}
                    onKeyDown={(e) => e.key === 'Enter' && setOpenId(o.id)}
                  >
                    <td className="ord-nowrap">
                      <strong className="ord-num">#{o.number}</strong>
                    </td>
                    <td className="ord-nowrap ord-muted">{dateTime(o.createdAt)}</td>
                    <td className="ord-nowrap ord-col-type">
                      <span>
                        {CHANNEL_LABELS[o.channel]}
                        {o.source === 'online' && <span className="ord-tag">online</span>}
                        {o.appChannel && (
                          <ChannelBadge channel={o.appChannel} code={o.externalCode} size="sm" />
                        )}
                      </span>
                    </td>
                    <td className="ord-col-who">
                      <span className="ord-who">
                        <span className="ord-who__main">{who(o) || '—'}</span>
                        <span className="ord-sub">
                          <span className="ord-narrow-type">
                            {CHANNEL_LABELS[o.channel]}
                            {o.source === 'online' && ' online'}
                            {subline(o) && ' · '}
                          </span>
                          {subline(o)}
                        </span>
                      </span>
                    </td>
                    <td className="ord-col-items">
                      <span className="ord-items" title={itemsSummary(o)}>
                        {itemsSummary(o) || '—'}
                      </span>
                    </td>
                    <td>
                      <Badge tone={STATUS_TONE[o.status]}>{ORDER_STATUS_LABELS[o.status]}</Badge>
                    </td>
                    <td>
                      <Badge tone={PAYMENT_STATUS_TONE[o.paymentStatus]}>
                        {PAYMENT_STATUS_LABEL[o.paymentStatus]}
                      </Badge>
                    </td>
                    <td className="cm-num">{brl(o.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ListTable>
        )}
        {orders?.length === LIMIT && (
          <p className="lv-foot">
            Mostrando os {LIMIT} pedidos mais recentes do período. Escolha um período menor para ver
            os demais.
          </p>
        )}
      </section>
      <OrderDetailModal orderId={openId} onClose={() => setOpenId(null)} />
    </>
  );
}

/**
 * Celular: uma linha por pedido, sem rótulos repetidos. Em cima o número e quem (mesa, comanda ou
 * cliente) com o valor à direita; no meio os itens; embaixo a situação, o pagamento, o tipo e a
 * hora. Tocar abre o pedido.
 */
function PhoneRows({ rows, onOpen }: { rows: Order[]; onOpen(id: string): void }) {
  return (
    <ul className="ord-list" aria-label="Pedidos">
      {rows.map((o) => {
        // Só o nome do cliente quando não é ele no título; o telefone fica no pedido aberto.
        const sub = o.customerName && o.customerName !== who(o) ? o.customerName : null;
        return (
          <li key={o.id}>
            <button
              type="button"
              className="ord-li"
              data-cancelled={o.status === 'cancelled' || undefined}
              onClick={() => onOpen(o.id)}
            >
              <span className="ord-li__top">
                <span className="ord-li__title">
                  <strong className="ord-num">#{o.number}</strong>
                  <span className="ord-li__who">{who(o) || CHANNEL_LABELS[o.channel]}</span>
                </span>
                <strong className="ord-li__total">{brl(o.total)}</strong>
              </span>
              {(sub || o.items.length > 0) && (
                <span className="ord-li__items">
                  {[sub, itemsSummary(o)].filter(Boolean).join(' · ')}
                </span>
              )}
              <span className="ord-li__meta">
                <Badge tone={STATUS_TONE[o.status]}>{ORDER_STATUS_LABELS[o.status]}</Badge>
                <Badge tone={PAYMENT_STATUS_TONE[o.paymentStatus]}>
                  {PAYMENT_STATUS_LABEL[o.paymentStatus]}
                </Badge>
                <span className="ord-li__kind">
                  {CHANNEL_LABELS[o.channel]}
                  {o.source === 'online' && ' online'}
                </span>
                {o.appChannel && (
                  <ChannelBadge channel={o.appChannel} code={o.externalCode} size="sm" />
                )}
                <span className="ord-li__at">{when(o.createdAt)}</span>
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
