import { useCallback, useEffect, useState } from 'react';
import { api } from '../lib/api';
import { useDebounced, useRealtime } from '../lib/realtime';
import { useTabReceipts, useTableCalls } from './TableCalls';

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
