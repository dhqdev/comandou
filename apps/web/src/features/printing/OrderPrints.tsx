import { ChevronDown, Printer } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Badge } from '../../design-system';
import { api } from '../../lib/api';
import { useRealtime } from '../../lib/realtime';
import type { OrderPrint } from '../../lib/types';
import { dateTime } from '../ui/format';
import { PaperText } from './PaperText';

const KIND: Record<OrderPrint['kind'], string> = {
  kitchen_ticket: 'Comanda da cozinha',
  receipt: 'Conferência de conta',
  delivery_slip: 'Via de entrega',
  test: 'Teste',
  fiscal_receipt: 'Cupom fiscal',
  kitchen_cancel: 'Item cancelado',
};
const STATUS: Record<OrderPrint['status'], [string, 'neutral' | 'info' | 'success' | 'danger']> = {
  queued: ['Na fila', 'neutral'],
  printing: ['Imprimindo', 'info'],
  done: ['Impresso', 'success'],
  failed: ['Falhou', 'danger'],
  cancelled: ['Tirado da fila', 'neutral'],
};

/** Reimpressão e 2ª via vêm marcadas no topo do papel. */
export function printKindLabel(p: OrderPrint) {
  const base = KIND[p.kind] ?? 'Impressão';
  if (/^\*\*\* (REIMPRESSÃO|2ª VIA) \*\*\*/.test(p.text)) return `${base} (de novo)`;
  return base;
}

/** Situação do papel para o selo (impresso, na fila, falhou…). */
export function printStatus(
  p: OrderPrint,
): readonly [string, 'neutral' | 'info' | 'success' | 'danger'] {
  return p.status === 'done' && p.spooled ? (['Enviado', 'info'] as const) : STATUS[p.status];
}

/**
 * Papéis do pedido (0.220): carrega uma vez e atualiza sozinho quando a impressora confirma. A
 * aba Impressões e o Histórico do pedido (0.322) usam a mesma lista.
 */
export function useOrderPrints(orderId: string) {
  const [rows, setRows] = useState<OrderPrint[] | null>(null);
  const load = useCallback(() => {
    api<OrderPrint[]>(`/orders/${orderId}/prints`)
      .then(setRows)
      .catch(() => setRows((r) => r ?? []));
  }, [orderId]);
  useEffect(() => {
    setRows(null);
    load();
  }, [load]);
  useRealtime((e) => {
    if (e.type === 'print.changed') load();
    if (e.type === 'order.changed' && e.orderId === orderId) load();
  }, load);
  return rows;
}

/**
 * Impressões do pedido (0.220; aba própria em 0.322, pedido do David: "mostre as impressões,
 * uma prévia delas"): cada papel que saiu, com a hora, o quê, para onde e quem mandou. Tocar abre
 * a prévia da bobina; a mais nova já vem aberta.
 */
export function OrderPrintsList({ rows }: { rows: OrderPrint[] }) {
  const [shown, setShown] = useState<string | null>(() => rows[0]?.id ?? null);
  if (rows.length === 0)
    return (
      <p className="od-empty od-tab-empty">
        <Printer size={22} aria-hidden />
        Nada deste pedido foi para a impressora ainda.
      </p>
    );
  return (
    <ul className="od-prints__list">
      {rows.map((p) => {
        const [label, tone] = printStatus(p);
        const isOpen = shown === p.id;
        const where = p.printerLabel ?? p.target;
        return (
          <li key={p.id} className="od-prints__row" data-open={isOpen || undefined}>
            <button
              type="button"
              className="od-prints__head"
              aria-expanded={isOpen}
              onClick={() => setShown(isOpen ? null : p.id)}
            >
              <Printer size={15} aria-hidden className="od-prints__icon" />
              <span className="od-prints__main">
                <strong>{printKindLabel(p)}</strong>
                <span className="od-item__sub">
                  {[dateTime(p.createdAt), where, p.byName].filter(Boolean).join(' · ')}
                </span>
                {(p.status === 'failed' || p.status === 'cancelled') && p.lastError && (
                  <span className="od-item__sub od-prints__error">{p.lastError}</span>
                )}
              </span>
              <Badge tone={tone}>{label}</Badge>
              <ChevronDown size={16} aria-hidden className="od-prints__chev" />
            </button>
            {isOpen && <PaperText text={p.text} className="receipt-paper od-prints__paper" />}
          </li>
        );
      })}
    </ul>
  );
}
