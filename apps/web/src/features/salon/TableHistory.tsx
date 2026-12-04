import { toCents } from '@comandou/shared';
import { ChevronDown, History, Users } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Badge, EmptyState, Modal, Segmented, Select, Skeleton } from '../../design-system';
import { api } from '../../lib/api';
import { brl } from '../../lib/money';
import type { DiningTable } from '../../lib/types';
import { OrderDetailModal } from '../orders/OrderDetailModal';
import { elapsed, PAYMENT_METHOD_LABELS, time } from '../ui/format';
import './table-history.css';

/** Uma comanda já encerrada, como `GET /tabs/history` devolve. */
export interface TabHistoryRow {
  id: string;
  number: number;
  status: 'closed' | 'cancelled';
  customerName: string | null;
  tableId: string | null;
  tableLabel: string | null;
  openedAt: string;
  closedAt: string | null;
  openedBy: string | null;
  closedBy: string | null;
  total: string;
  serviceFee: string;
  orderCount: number;
  customers: string[];
  methods: (keyof typeof PAYMENT_METHOD_LABELS)[];
  orders: {
    id: string;
    number: number;
    status: string;
    total: string;
    createdAt: string;
    by: string | null;
    items: string | null;
  }[];
}

type Period = '1' | '7' | '30';
const ALL = '';

const minutesBetween = (a: string, b: string | null) =>
  b ? Math.max(0, Math.round((new Date(b).getTime() - new Date(a).getTime()) / 60_000)) : 0;

const dayKey = (iso: string) => new Date(iso).toLocaleDateString('sv-SE');
function dayLabel(iso: string) {
  const d = new Date(iso);
  const today = new Date();
  const yesterday = new Date(Date.now() - 86_400_000);
  if (dayKey(iso) === dayKey(today.toISOString())) return 'Hoje';
  if (dayKey(iso) === dayKey(yesterday.toISOString())) return 'Ontem';
  return d.toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: '2-digit' });
}

/** Quem ficou na mesa: o nome da comanda e os nomes dos pedidos, sem repetir. */
export function tabCustomers(r: Pick<TabHistoryRow, 'customerName' | 'customers'>) {
  const names = [r.customerName, ...r.customers]
    .map((n) => n?.trim())
    .filter((n): n is string => !!n);
  return [...new Set(names)];
}

/**
 * Histórico das mesas (0.323, pedido do David: "crie um histórico de cada mesa, ou seja qual
 * cliente ficou em cada mesa e quanto tempo também até fechar a conta, quais os pedidos de cada mesa
 * e tudo mais"). Cada atendimento encerrado: mesa, clientes, de que horas a que horas e quanto
 * tempo, total, formas de pagamento, quem abriu e quem fechou; tocar mostra os pedidos com os
 * itens, e o número do pedido abre o pedido inteiro.
 */
export function TableHistoryModal({
  open,
  onClose,
  tables,
  tableId: initialTable,
}: {
  open: boolean;
  onClose(): void;
  tables: DiningTable[];
  /** Abre já filtrado numa mesa (vindo da própria mesa). */
  tableId?: string | null;
}) {
  const [tableId, setTableId] = useState<string>(initialTable ?? ALL);
  const [period, setPeriod] = useState<Period>('7');
  const [rows, setRows] = useState<TabHistoryRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [shown, setShown] = useState<string | null>(null);
  const [orderId, setOrderId] = useState<string | null>(null);

  useEffect(() => {
    if (open) setTableId(initialTable ?? ALL);
  }, [open, initialTable]);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    setRows(null);
    setError(null);
    const qs = new URLSearchParams({ days: period, limit: '200' });
    if (tableId) qs.set('tableId', tableId);
    api<TabHistoryRow[]>(`/tabs/history?${qs}`)
      .then((r) => alive && setRows(r))
      .catch((e: Error) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [open, tableId, period]);

  const groups = useMemo(() => {
    const out: { key: string; label: string; rows: TabHistoryRow[] }[] = [];
    for (const r of rows ?? []) {
      const at = r.closedAt ?? r.openedAt;
      const key = dayKey(at);
      const last = out[out.length - 1];
      if (last?.key === key) last.rows.push(r);
      else out.push({ key, label: dayLabel(at), rows: [r] });
    }
    return out;
  }, [rows]);

  const summary = useMemo(() => {
    const done = (rows ?? []).filter((r) => r.status === 'closed');
    const total = done.reduce((a, r) => a + toCents(r.total), 0);
    const mins = done.map((r) => minutesBetween(r.openedAt, r.closedAt)).filter((m) => m > 0);
    return {
      count: done.length,
      total,
      avgTicket: done.length ? Math.round(total / done.length) : 0,
      avgMin: mins.length ? Math.round(mins.reduce((a, b) => a + b, 0) / mins.length) : 0,
    };
  }, [rows]);

  const table = tables.find((t) => t.id === tableId);
  const money = (c: number) => brl((c / 100).toFixed(2));

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        size="lg"
        title={table ? `Histórico da mesa ${table.label}` : 'Histórico das mesas'}
      >
        <div className="th">
          <div className="th-filters">
            <Select
              className="cm-input th-filters__table"
              aria-label="Mesa"
              value={tableId}
              onChange={(e) => setTableId(e.target.value)}
            >
              <option value={ALL}>Todas as mesas</option>
              {tables.map((t) => (
                <option key={t.id} value={t.id}>
                  Mesa {t.label}
                </option>
              ))}
            </Select>
            <Segmented<Period>
              label="Período"
              value={period}
              onChange={setPeriod}
              options={[
                { value: '1', label: 'Hoje' },
                { value: '7', label: '7 dias' },
                { value: '30', label: '30 dias' },
              ]}
            />
          </div>

          {rows && rows.length > 0 && (
            <dl className="th-sum">
              <div>
                <dt>Atendimentos</dt>
                <dd>{summary.count}</dd>
              </div>
              <div>
                <dt>Tempo médio</dt>
                <dd>{summary.avgMin ? elapsed(summary.avgMin) : '—'}</dd>
              </div>
              <div>
                <dt>Ticket médio</dt>
                <dd>{money(summary.avgTicket)}</dd>
              </div>
              <div>
                <dt>Total</dt>
                <dd>{money(summary.total)}</dd>
              </div>
            </dl>
          )}

          {error ? (
            <p className="th-error">{error}</p>
          ) : !rows ? (
            <Skeleton variant="list" />
          ) : rows.length === 0 ? (
            <EmptyState
              icon={<History size={22} />}
              title="Nada por aqui ainda"
              description={
                table
                  ? `Nenhuma conta fechada na mesa ${table.label} neste período.`
                  : 'Nenhuma conta de mesa fechada neste período.'
              }
            />
          ) : (
            groups.map((g) => (
              <section key={g.key} className="th-day" aria-label={g.label}>
                <h4 className="th-day__title">{g.label}</h4>
                <ul className="th-list">
                  {g.rows.map((r) => {
                    const isOpen = shown === r.id;
                    const people = tabCustomers(r);
                    const mins = minutesBetween(r.openedAt, r.closedAt);
                    return (
                      <li key={r.id} className="th-row" data-open={isOpen || undefined}>
                        <button
                          type="button"
                          className="th-row__head"
                          aria-expanded={isOpen}
                          onClick={() => setShown(isOpen ? null : r.id)}
                        >
                          <span className="th-row__table">
                            {r.tableLabel ? `Mesa ${r.tableLabel}` : `Comanda ${r.number}`}
                          </span>
                          <span className="th-row__main">
                            <strong>
                              {people.length ? people.join(', ') : 'Cliente sem nome'}
                            </strong>
                            <span className="th-row__sub">
                              {time(r.openedAt)}
                              {r.closedAt && ` → ${time(r.closedAt)}`}
                              {mins > 0 && ` · ${elapsed(mins)}`}
                              {` · ${r.orderCount} ${r.orderCount === 1 ? 'pedido' : 'pedidos'}`}
                            </span>
                          </span>
                          {r.status === 'cancelled' ? (
                            <Badge tone="neutral">Cancelada</Badge>
                          ) : (
                            <span className="th-row__total">{brl(r.total)}</span>
                          )}
                          <ChevronDown size={16} aria-hidden className="th-row__chev" />
                        </button>
                        {isOpen && (
                          <div className="th-row__body">
                            <ul className="th-orders">
                              {r.orders.map((o) => (
                                <li
                                  key={o.id}
                                  data-cancelled={o.status === 'cancelled' || undefined}
                                >
                                  <div className="th-orders__top">
                                    <button
                                      type="button"
                                      className="th-orders__num"
                                      onClick={() => setOrderId(o.id)}
                                    >
                                      #{o.number}
                                    </button>
                                    <span className="th-row__sub">
                                      {time(o.createdAt)}
                                      {o.by && ` · ${o.by}`}
                                      {o.status === 'cancelled' && ' · cancelado'}
                                    </span>
                                    <span className="th-orders__total">{brl(o.total)}</span>
                                  </div>
                                  {o.items && <p className="th-orders__items">{o.items}</p>}
                                </li>
                              ))}
                            </ul>
                            <p className="th-meta">
                              <Users size={14} aria-hidden />
                              <span>
                                {[
                                  `Comanda ${r.number}`,
                                  r.openedBy && `abriu: ${r.openedBy}`,
                                  r.closedBy && `fechou: ${r.closedBy}`,
                                  r.methods.length > 0 &&
                                    r.methods.map((m) => PAYMENT_METHOD_LABELS[m] ?? m).join(' + '),
                                  toCents(r.serviceFee) > 0 && `taxa ${brl(r.serviceFee)}`,
                                ]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </span>
                            </p>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))
          )}
        </div>
      </Modal>
      <OrderDetailModal orderId={orderId} onClose={() => setOrderId(null)} />
    </>
  );
}
