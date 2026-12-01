import { useCallback, useEffect, useState } from 'react';
import type { AreaStatus } from '../../design-system';
import { api } from '../../lib/api';
import { useDebounced, useRealtime } from '../../lib/realtime';
import { useTabReceipts, useTableCalls } from '../salon/TableCalls';

/**
 * Avisos das abas do celular e do trilho do tablet (redesenho de 30/11):
 * - Pedidos: quantos pedidos estão em Análise (esperando aceitar);
 * - Salão: bolinha quando alguma mesa chama o garçom, pede a conta ou mandou o Pix.
 *
 * Só busca quando a barra está na tela (celular e tablet): no notebook o PDV já mostra tudo.
 * Sem som aqui: a faixa do topo (TableServiceAlerts) e o PDV já tocam os avisos.
 */
export function useNavCounts({
  enabled,
  orders,
  tables,
}: {
  enabled: boolean;
  /** Pode ver pedidos. */
  orders: boolean;
  /** Pode atender mesas ou receber pagamentos. */
  tables: boolean;
}) {
  const [awaiting, setAwaiting] = useState(0);
  const on = enabled && orders;
  const load = useCallback(async () => {
    if (!on) return;
    try {
      const list = await api<{ status: string }[]>('/orders?active=true&limit=300');
      setAwaiting(list.filter((o) => o.status === 'awaiting').length);
    } catch {
      /* sem rede: fica o último número */
    }
  }, [on]);
  const reload = useDebounced(() => void load(), 400);
  useEffect(() => {
    void load();
    if (!on) return;
    const id = window.setInterval(() => document.visibilityState === 'visible' && load(), 60_000);
    return () => window.clearInterval(id);
  }, [load, on]);
  useRealtime(
    (e) => {
      if (on && e.type === 'order.changed') reload();
    },
    () => void load(),
  );
  const calls = useTableCalls(enabled && tables, false);
  const receipts = useTabReceipts(enabled && tables, false);
  return {
    awaiting: on ? awaiting : 0,
    salonAlert: enabled && tables && (calls.items.length > 0 || receipts.items.length > 0),
  };
}

/**
 * Situação de cada área nos blocos da tela Menu do celular e do tablet (redesenho de 30/11):
 * Cozinha "3 a fazer", Entregas "1 na rua", Caixa "Aberto" (bolinha verde), Estoque "2 acabando"
 * (bolinha âmbar). Só busca com a tela Menu aberta; sem permissão ou sem resposta, o bloco fica
 * com a linha fixa de sempre (`hint`).
 */
export function useAreaStatus({
  enabled,
  orders,
  cash,
  stock,
  finance,
  store,
}: {
  enabled: boolean;
  orders: boolean;
  cash: boolean;
  stock: boolean;
  /** Pode ver o Financeiro: "2 vencidas" em vermelho. */
  finance?: boolean;
  /** Pode mexer na Loja online: "Aberta" em verde ou "Fechada". */
  store?: boolean;
}): Record<string, AreaStatus> {
  const [out, setOut] = useState<Record<string, AreaStatus>>({});
  const load = useCallback(async () => {
    if (!enabled) return;
    const next: Record<string, AreaStatus> = {};
    await Promise.all([
      orders &&
        api<{ status: string; channel: string }[]>('/orders?active=true&limit=300')
          .then((list) => {
            const todo = list.filter((o) => o.status === 'new' || o.status === 'in_production');
            const out = list.filter((o) => o.status === 'dispatched');
            next['/cozinha'] = { text: todo.length ? `${todo.length} a fazer` : 'Nada a fazer' };
            next['/entregas'] = { text: out.length ? `${out.length} na rua` : 'Ninguém na rua' };
          })
          .catch(() => undefined),
      cash &&
        api<{ openSessionId: string | null }[]>('/cash-registers')
          .then((list) => {
            const open = list.filter((r) => r.openSessionId).length;
            next['/caixa'] = open
              ? { text: open === 1 ? 'Aberto' : `${open} abertos`, tone: 'ok' }
              : { text: 'Fechado' };
          })
          .catch(() => undefined),
      stock &&
        api<{ active: boolean; low: boolean; quantity: string }[]>('/stock/items')
          .then((list) => {
            const low = list.filter((i) => i.active && (i.low || Number(i.quantity) <= 0));
            next['/estoque'] = low.length
              ? { text: `${low.length} acabando`, tone: 'warn' }
              : { text: 'Tudo acima do mínimo' };
          })
          .catch(() => undefined),
      finance &&
        api<{ status: string; overdue: boolean }[]>('/finance/entries')
          .then((list) => {
            const late = list.filter((e) => e.status === 'open' && e.overdue).length;
            next['/financeiro'] = late
              ? { text: `${late} ${late === 1 ? 'vencida' : 'vencidas'}`, tone: 'bad' }
              : { text: 'Contas em dia' };
          })
          .catch(() => undefined),
      store &&
        api<{ isOpen: boolean }>('/store/settings')
          .then((s) => {
            next['/loja-online'] = s.isOpen ? { text: 'Aberta', tone: 'ok' } : { text: 'Fechada' };
          })
          .catch(() => undefined),
    ]);
    setOut(next);
  }, [enabled, orders, cash, stock, finance, store]);
  const reload = useDebounced(() => void load(), 600);
  useEffect(() => {
    void load();
  }, [load]);
  useRealtime(
    (e) => {
      if (
        enabled &&
        (e.type === 'order.changed' || e.type === 'cash.changed' || e.type === 'stock.changed')
      )
        reload();
    },
    () => void load(),
  );
  return enabled ? out : {};
}
