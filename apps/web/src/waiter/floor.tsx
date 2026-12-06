import { qtyLabel } from '@comandou/shared';
import { Check, HandPlatter } from 'lucide-react';
import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { useToast } from '../design-system';
import { minutesSince } from '../features/ui/format';
import { sortTables } from '../features/salon/table-state';
import { api } from '../lib/api';
import { haptic } from '../lib/haptics';
import { useDebounced, useRealtime } from '../lib/realtime';
import { useArrivalSound } from '../lib/sounds';
import type { DiningTable, Order, Tab } from '../lib/types';

/** Mesas e comandas abertas, sempre em dia (Atender, Mesas e Comandas). */
export function useFloor() {
  const [tables, setTables] = useState<DiningTable[] | null>(null);
  const [tabs, setTabs] = useState<Tab[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      const [t, tb] = await Promise.all([
        api<DiningTable[]>('/tables'),
        api<Tab[]>('/tabs?status=open'),
      ]);
      setTables(sortTables(t));
      setTabs(tb);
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
    if (e.type === 'tab.changed' || e.type === 'order.changed') reload();
  }, load);
  return { tables, tabs, error, reload: load };
}

interface ToServe {
  /** Pedidos de mesa prontos que ainda não chegaram na mesa (de qualquer garçom ou do QR Code). */
  orders: Order[] | null;
  serving: string[];
  serve(o: Order): Promise<void>;
}

const ToServeContext = createContext<ToServe>({
  orders: null,
  serving: [],
  serve: async () => undefined,
});
export const useToServe = () => useContext(ToServeContext);

/**
 * Prontos para levar, carregados uma vez no app do garçom: o aviso sonoro toca em qualquer aba
 * (Atender, Pedidos ou Perfil) e a aba Atender mostra quantos estão esperando.
 */
export function ToServeProvider({ children }: { children: React.ReactNode }) {
  const toast = useToast();
  const [orders, setOrders] = useState<Order[] | null>(null);
  const [serving, setServing] = useState<string[]>([]);
  const load = useCallback(async () => {
    const rd = await api<Order[]>('/orders?toServe=true&limit=60').catch(() => null);
    if (rd) setOrders(rd.slice().reverse());
  }, []);
  const reload = useDebounced(load);
  useEffect(() => {
    void load();
  }, [load]);
  useRealtime((e) => {
    if (e.type === 'tab.changed' || e.type === 'order.changed') reload();
  }, load);
  // Aviso sonoro quando a cozinha termina um pedido de mesa (para o garçom levar).
  useArrivalSound('ready', orders ? orders.map((o) => o.id) : null);

  // "Entreguei": sai da lista na hora; pago (Pix do cardápio), o pedido conclui e a mesa se libera.
  const serve = useCallback(
    async (o: Order) => {
      setServing((s) => [...s, o.id]);
      try {
        const r = await api<Order>(`/orders/${o.id}/served`, { method: 'POST' });
        setOrders((l) => l?.filter((x) => x.id !== o.id) ?? l);
        haptic('heavy');
        if (r.status === 'completed' && r.paymentStatus === 'paid')
          toast(`${placeOf(o)} entregue e já pago`, 'success');
        reload();
      } catch (e) {
        toast((e as Error).message, 'danger');
      } finally {
        setServing((s) => s.filter((x) => x !== o.id));
      }
    },
    [reload, toast],
  );

  return (
    <ToServeContext.Provider value={{ orders, serving, serve }}>{children}</ToServeContext.Provider>
  );
}

/** Lista "Prontos para levar" com o botão Entreguei (some quando não há nada pronto). */
export function ServeList() {
  const navigate = useNavigate();
  const { orders, serving, serve } = useToServe();
  if (!orders?.length) return null;
  return (
    <section className="wt-serve" aria-label="Prontos para levar">
      <h2 className="wt-serve__title">
        <HandPlatter size={18} aria-hidden /> Prontos para levar <span>{orders.length}</span>
      </h2>
      <ul className="wt-serve__list">
        {orders.map((o) => (
          <li key={o.id} className="wt-serve__row" data-busy={serving.includes(o.id) || undefined}>
            <button
              type="button"
              className="wt-serve__info"
              onClick={() => o.tabId && navigate(`/garcom/comanda/${o.tabId}`)}
            >
              <strong>{placeOf(o)}</strong>
              <span>
                #{o.number} · {itemsOf(o)}
              </span>
              <small>
                pronto há {readyMinutes(o)} min
                {o.source === 'online' ? ' · pelo QR Code' : ''}
                {o.paymentStatus === 'paid' ? ' · pago' : ''}
              </small>
            </button>
            <button
              type="button"
              className="wt-serve__done"
              disabled={serving.includes(o.id)}
              onClick={() => void serve(o)}
            >
              <Check size={20} aria-hidden /> Entreguei
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** "Mesa 4" ou, na comanda avulsa, "Comanda 12". */
export const placeOf = (o: Order) =>
  o.tableLabel ? `Mesa ${o.tableLabel}` : o.tabNumber ? `Comanda ${o.tabNumber}` : `#${o.number}`;

/** "2× X-Burger, 1× Coca" (sem os cancelados). */
export const itemsOf = (o: Order) =>
  o.items
    .filter((i) => i.status !== 'cancelled')
    .map((i) => `${qtyLabel(i.quantity, i.unit)} ${i.name}`)
    .join(', ');

/** Há quanto tempo a cozinha deu pronto (o item mais recente). */
function readyMinutes(o: Order) {
  const at = o.items.reduce<string | null>(
    (m, i) => (i.readyAt && (!m || i.readyAt > m) ? i.readyAt : m),
    null,
  );
  return minutesSince(at ?? o.createdAt);
}
