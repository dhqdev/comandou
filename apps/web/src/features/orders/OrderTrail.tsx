import { CHANNEL_ACTION_LABELS, type ChannelAction, channelInfo, toCents } from '@comandou/shared';
import {
  Ban,
  Bike,
  ChefHat,
  CircleCheckBig,
  CreditCard,
  Flag,
  NotebookPen,
  PackageCheck,
  PencilLine,
  Printer,
  RotateCcw,
  Smartphone,
  TriangleAlert,
  UtensilsCrossed,
} from 'lucide-react';
import { type ReactNode, useCallback, useEffect, useState } from 'react';
import { Skeleton } from '../../design-system';
import { api } from '../../lib/api';
import { brl } from '../../lib/money';
import { useRealtime } from '../../lib/realtime';
import type { Order, OrderPrint } from '../../lib/types';
import { printKindLabel, printStatus } from '../printing/OrderPrints';
import { CHANNEL_LABELS, ORDER_STATUS_LABELS, paymentLabel, qty, time } from '../ui/format';

/** Um registro do percurso que o servidor devolve (GET /orders/:id/timeline). */
export interface TimelineEntry {
  at: string;
  action: string;
  actor: string | null;
  courier?: string;
  viaSupport?: boolean;
  data: Record<string, unknown>;
}

export type TrailIcon =
  | 'start'
  | 'status'
  | 'kitchen'
  | 'ready'
  | 'done'
  | 'cancel'
  | 'pay'
  | 'refund'
  | 'edit'
  | 'print'
  | 'courier'
  | 'app'
  | 'served'
  | 'fiado'
  | 'warning';
export type TrailTone = 'success' | 'warning' | 'danger';

export interface TrailStep {
  key: string;
  at: string;
  icon: TrailIcon;
  title: string;
  /** Linhas de detalhe (o que mudou, motivo, para onde foi). */
  lines: string[];
  who?: string;
  tone?: TrailTone;
}

const money = (v: unknown) =>
  typeof v === 'string' || typeof v === 'number' ? brl(String(v)) : null;
const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
const num = (v: unknown) =>
  typeof v === 'number' ? v : typeof v === 'string' && v !== '' ? Number(v) : NaN;
const cents = (v: unknown) =>
  typeof v === 'string' || typeof v === 'number' ? toCents(String(v)) : 0;

/** "2× X-Burger" (kg vem com vírgula). */
function amountOf(q: unknown, name: string) {
  const n = num(q);
  return Number.isFinite(n) ? `${qty(String(n))}× ${name}` : name;
}

/** O que mudou numa edição do pedido (order.edited), uma linha por item. */
function editLines(data: Record<string, unknown>): string[] {
  const out: string[] = [];
  const changes = Array.isArray(data.changes) ? (data.changes as Record<string, unknown>[]) : [];
  for (const c of changes) {
    const name = str(c.name);
    if (c.removed && name) out.push(`Tirou ${amountOf(c.quantity, name)}`);
    else if (typeof c.added === 'string') out.push(`Acrescentou ${amountOf(c.quantity, c.added)}`);
    else if (typeof c.added === 'number' && name) out.push(`Mais ${amountOf(c.added, name)}`);
    else if (name && c.from !== undefined && c.to !== undefined) {
      const from = num(c.from);
      const to = num(c.to);
      if (from !== to) out.push(`${name}: de ${qty(String(from))} para ${qty(String(to))}`);
      const notes = str(c.notes);
      if (notes) out.push(`${name}: obs. "${notes}"`);
      else if (from === to) out.push(`${name}: tirou a observação`);
    } else if ('orderNotes' in c) {
      const notes = str(c.orderNotes);
      out.push(notes ? `Observação do pedido: "${notes}"` : 'Tirou a observação do pedido');
    }
  }
  const reason = str(data.reason);
  if (reason) out.push(`Motivo: ${reason}`);
  return out;
}

/** Desconto, acréscimo e frete que mudaram (order.adjusted). */
function adjustLines(data: Record<string, unknown>): string[] {
  const from = (data.from ?? {}) as Record<string, unknown>;
  const to = (data.to ?? {}) as Record<string, unknown>;
  const out: string[] = [];
  const pairs: [string, string][] = [
    ['discount', 'Desconto'],
    ['surcharge', 'Acréscimo'],
    ['deliveryFee', 'Frete'],
  ];
  for (const [k, label] of pairs)
    if (cents(from[k]) !== cents(to[k]))
      out.push(`${label}: ${brl(String(from[k] ?? '0'))} → ${brl(String(to[k] ?? '0'))}`);
  const perk = (data.perk ?? null) as Record<string, unknown> | null;
  if (perk && str(perk.coupon)) out.push(`Cupom ${str(perk.coupon)}`);
  if (perk && str(perk.reward)) out.push(`Recompensa: ${str(perk.reward)}`);
  const reason = str(data.reason);
  if (reason) out.push(`Motivo: ${reason}`);
  return out;
}

/** Registro do servidor em passo do percurso; o que não tem rótulo fica de fora. */
function fromAudit(e: TimelineEntry, i: number, appName: string): TrailStep | null {
  const d = e.data ?? {};
  const base = { key: `a${i}`, at: e.at, who: who(e) };
  const amount = money(d.amount);
  const reason = str(d.reason);
  switch (e.action) {
    case 'order.customer_changed':
      return {
        ...base,
        icon: 'edit',
        title: 'Cliente trocado',
        lines: [
          [str(d.from), str(d.to)].some(Boolean) &&
            `${str(d.from) ?? 'Sem cliente'} → ${str(d.to) ?? '—'}`,
        ].filter((x): x is string => !!x),
      };
    case 'order.adjusted':
      return { ...base, icon: 'edit', title: 'Desconto e acréscimo', lines: adjustLines(d) };
    case 'order.edited': {
      const lines = editLines(d);
      if (d.newTotal !== undefined) lines.push(`Total: ${brl(String(d.newTotal))}`);
      return { ...base, icon: 'edit', title: 'Pedido alterado', lines };
    }
    case 'order.item_cancelled':
      return {
        ...base,
        icon: 'cancel',
        tone: 'danger',
        title: `Item cancelado: ${str(d.name) ?? 'item'}`,
        lines: [money(d.total) && `− ${money(d.total)}`, reason && `Motivo: ${reason}`].filter(
          (x): x is string => !!x,
        ),
      };
    case 'order.moved':
      return {
        ...base,
        icon: 'status',
        title: 'Passado para outra conta',
        lines: cents(d.surcharge) > 0 ? [`Acréscimo de ${money(d.surcharge)}`] : [],
      };
    case 'order.served':
      return {
        ...base,
        icon: 'served',
        tone: 'success',
        title: 'Entregue na mesa',
        lines: d.by === 'customer' ? ['Confirmado pelo cliente'] : [],
      };
    case 'order.stock_short':
      return {
        ...base,
        icon: 'warning',
        tone: 'warning',
        title: 'Faltou estoque',
        lines: str(d.message) ? [str(d.message)!] : [],
      };
    case 'order.pix_receipt_sent':
      return {
        ...base,
        icon: 'pay',
        title: 'Comprovante Pix enviado',
        lines: amount ? [amount] : [],
        who: base.who ?? 'Cliente',
      };
    case 'order.pix_receipt_approved':
      return {
        ...base,
        icon: 'pay',
        tone: 'success',
        title: 'Comprovante Pix aprovado',
        lines: amount ? [amount] : [],
      };
    case 'order.pix_receipt_rejected':
      return {
        ...base,
        icon: 'cancel',
        tone: 'danger',
        title: 'Comprovante Pix recusado',
        lines: reason ? [`Motivo: ${reason}`] : [],
      };
    case 'order.pix_refund_due':
      return {
        ...base,
        icon: 'refund',
        tone: 'warning',
        title: 'Pix a devolver',
        lines: amount ? [amount] : [],
      };
    case 'order.pix_refunded':
      return { ...base, icon: 'refund', title: 'Pix devolvido', lines: amount ? [amount] : [] };
    case 'payment.refunded':
      return {
        ...base,
        icon: 'refund',
        tone: 'warning',
        title: 'Pagamento estornado',
        lines: [amount, reason && `Motivo: ${reason}`].filter((x): x is string => !!x),
      };
    case 'payment.app_voided':
      return {
        ...base,
        icon: 'refund',
        tone: 'warning',
        title: `Pagamento ${appName ? `do ${appName}` : 'do app'} desfeito`,
        lines:
          d.before !== undefined && d.after !== undefined
            ? [`Pago: ${brl(String(d.before))} → ${brl(String(d.after))}`]
            : [],
      };
    case 'delivery.dispatched':
      return {
        ...base,
        icon: 'courier',
        title: e.courier ? `Saiu com ${e.courier}` : 'Saiu para entrega',
        lines: [],
      };
    case 'delivery.claimed':
      return {
        ...base,
        icon: 'courier',
        title: e.courier ? `${e.courier} pegou a entrega` : 'Entregador pegou a entrega',
        lines: [],
        who: undefined,
      };
    case 'delivery.settled':
      return {
        ...base,
        icon: 'courier',
        tone: 'success',
        title: 'Acerto do entregador',
        lines: amount && cents(d.amount) > 0 ? [amount] : [],
      };
    case 'delivery.tracking_link':
      return { ...base, icon: 'courier', title: 'Link de rastreio gerado', lines: [] };
    case 'online_pay.launched':
      return {
        ...base,
        icon: 'pay',
        tone: 'success',
        title: 'Pago online',
        lines: amount ? [amount] : [],
        who: base.who ?? 'Cliente',
      };
    case 'online_pay.charge_failed':
      return {
        ...base,
        icon: 'warning',
        tone: 'danger',
        title: 'Pagamento online não passou',
        lines: str(d.error) ? [str(d.error)!] : [],
      };
    case 'online_pay.refund_due':
      return {
        ...base,
        icon: 'refund',
        tone: 'warning',
        title: 'Pagamento online a devolver',
        lines: [amount, reason].filter((x): x is string => !!x),
      };
    case 'online_pay.refunded':
      return {
        ...base,
        icon: 'refund',
        title: 'Pagamento online devolvido',
        lines: amount ? [amount] : [],
      };
    case 'online_pay.refund_without_cash':
      return {
        ...base,
        icon: 'warning',
        tone: 'warning',
        title: 'Devolvido no PagBank, falta o estorno no caixa',
        lines: amount ? [amount] : [],
      };
    case 'channel.driver_requested':
      return {
        ...base,
        icon: 'courier',
        title: `Entregador ${appName ? `do ${appName}` : 'do app'} chamado`,
        lines: cents(d.fee) > 0 ? [`Taxa ${money(d.fee)}`] : [],
      };
    case 'channel.driver_cancelled':
      return {
        ...base,
        icon: 'courier',
        tone: 'warning',
        title: `Entregador ${appName ? `do ${appName}` : 'do app'} cancelado`,
        lines: [],
      };
    default:
      return null;
  }
}

function who(e: TimelineEntry) {
  if (e.viaSupport) return 'Suporte do Comandou';
  return e.actor ?? undefined;
}

/** Itens que a cozinha pegou ou terminou no mesmo minuto viram um passo só. */
function kitchenSteps(order: Order): TrailStep[] {
  const groups = new Map<string, { at: string; ready: boolean; names: string[] }>();
  for (const it of order.items) {
    if (it.status === 'cancelled') continue;
    const marks: [string | null | undefined, boolean][] = [
      [it.startedAt, false],
      [it.readyAt, true],
    ];
    for (const [at, ready] of marks) {
      if (!at) continue;
      const key = `${ready ? 'r' : 's'}${at.slice(0, 16)}`;
      const g = groups.get(key) ?? { at, ready, names: [] };
      g.names.push(amountOf(it.quantity, it.name));
      groups.set(key, g);
    }
  }
  return [...groups.entries()].map(([key, g]) => ({
    key: `k${key}`,
    at: g.at,
    icon: g.ready ? 'ready' : 'kitchen',
    title: g.ready ? 'Pronto na cozinha' : 'Começou a preparar',
    lines: [g.names.join(', ')],
    tone: g.ready ? 'success' : undefined,
  }));
}

const STATUS_ICON: Partial<Record<Order['status'], TrailIcon>> = {
  in_production: 'kitchen',
  ready: 'ready',
  dispatched: 'courier',
  completed: 'done',
  cancel_requested: 'warning',
  cancelled: 'cancel',
};

/**
 * Percurso do pedido (aba Histórico, 0.322, pedido do David: "no histórico todo o percurso do
 * pedido"): a situação (quem mudou e quando), o que o registro guardou (desconto, edição, item
 * cancelado, estorno, entregador, Pix), os pagamentos, a cozinha, os papéis impressos e o que foi
 * avisado ao app, do mais antigo ao mais novo.
 */
export function buildTrail(
  order: Order,
  timeline: TimelineEntry[] | null,
  prints: OrderPrint[] | null,
): TrailStep[] {
  const steps: TrailStep[] = [];
  const appName = order.app ? channelInfo(order.app.channel).label : '';
  const history = order.history ?? [];

  history.forEach((h, i) => {
    if (h.from === null) {
      steps.push({
        key: `h${i}`,
        at: h.at,
        icon: 'start',
        title: 'Pedido feito',
        lines: [
          [appName || CHANNEL_LABELS[order.channel], h.to === 'awaiting' && 'aguardando aceite']
            .filter(Boolean)
            .join(' · '),
        ],
        who: h.actorName ?? undefined,
      });
      return;
    }
    steps.push({
      key: `h${i}`,
      at: h.at,
      icon: STATUS_ICON[h.to] ?? 'status',
      title: h.from === 'awaiting' && h.to === 'new' ? 'Pedido aceito' : ORDER_STATUS_LABELS[h.to],
      lines: h.reason ? [h.reason] : [],
      who: h.actorName ?? undefined,
      tone: h.to === 'cancelled' ? 'danger' : h.to === 'completed' ? 'success' : undefined,
    });
  });
  // Pedido antigo sem a situação inicial gravada: a hora em que foi feito.
  if (!history.some((h) => h.from === null))
    steps.push({
      key: 'created',
      at: order.createdAt,
      icon: 'start',
      title: 'Pedido feito',
      lines: [appName || CHANNEL_LABELS[order.channel]],
    });

  let served = false;
  (timeline ?? []).forEach((e, i) => {
    const s = fromAudit(e, i, appName);
    if (e.action === 'order.served') served = true;
    if (s) steps.push(s);
  });
  if (!served && order.servedAt)
    steps.push({
      key: 'served',
      at: order.servedAt,
      icon: 'served',
      tone: 'success',
      title: 'Entregue na mesa',
      lines: [],
    });

  for (const p of order.payments ?? [])
    steps.push({
      key: `p${p.id}`,
      at: p.createdAt,
      icon: 'pay',
      tone: 'success',
      title: `Pagamento · ${paymentLabel(p)}`,
      lines: [brl(p.amount)],
      who: p.createdByName ?? undefined,
    });
  if (order.fiadoAt)
    steps.push({
      key: 'fiado',
      at: order.fiadoAt,
      icon: 'fiado',
      title: 'Vendido fiado',
      lines: toCents(order.balance) > 0 ? [`${brl(order.balance)} na conta do cliente`] : [],
    });
  if (order.receivableAt)
    steps.push({
      key: 'receivable',
      at: order.receivableAt,
      icon: 'fiado',
      title: 'Deixado a receber',
      lines: [],
    });

  steps.push(...kitchenSteps(order));

  for (const p of prints ?? []) {
    const [label, tone] = printStatus(p);
    steps.push({
      key: `r${p.id}`,
      at: p.createdAt,
      icon: 'print',
      tone: tone === 'danger' ? 'danger' : undefined,
      title: `Impressão · ${printKindLabel(p)}`,
      lines: [[p.printerLabel ?? p.target, label].filter(Boolean).join(' · ')],
      who: p.byName ?? undefined,
    });
  }

  for (const a of order.app?.actions ?? [])
    steps.push({
      key: `c${a.id}`,
      at: a.createdAt,
      icon: 'app',
      tone: a.status === 'failed' ? 'danger' : undefined,
      title: `${appName || 'App'} avisado: ${CHANNEL_ACTION_LABELS[a.action as ChannelAction] ?? a.action}`,
      lines:
        a.status === 'failed'
          ? [a.lastError ? `Não foi: ${a.lastError}` : 'Não foi']
          : a.status === 'pending' || a.status === 'sending'
            ? ['Enviando']
            : [],
    });

  return steps
    .map((s) => ({ ...s, lines: s.lines.filter(Boolean) }))
    .sort((a, b) => a.at.localeCompare(b.at) || a.key.localeCompare(b.key));
}

/** Percurso do pedido no servidor: carrega quando a aba abre e acompanha as mudanças. */
export function useOrderTimeline(orderId: string, enabled: boolean) {
  const [rows, setRows] = useState<TimelineEntry[] | null>(null);
  const load = useCallback(() => {
    api<TimelineEntry[]>(`/orders/${orderId}/timeline`)
      .then(setRows)
      .catch(() => setRows((r) => r ?? []));
  }, [orderId]);
  useEffect(() => {
    setRows(null);
  }, [orderId]);
  useEffect(() => {
    if (enabled) load();
  }, [enabled, load]);
  useRealtime(
    (e) => {
      if (enabled && e.type === 'order.changed' && e.orderId === orderId) load();
    },
    () => {
      if (enabled) load();
    },
  );
  return rows;
}

const ICONS: Record<TrailIcon, ReactNode> = {
  start: <Flag size={14} />,
  status: <PackageCheck size={14} />,
  kitchen: <ChefHat size={14} />,
  ready: <CircleCheckBig size={14} />,
  done: <CircleCheckBig size={14} />,
  cancel: <Ban size={14} />,
  pay: <CreditCard size={14} />,
  refund: <RotateCcw size={14} />,
  edit: <PencilLine size={14} />,
  print: <Printer size={14} />,
  courier: <Bike size={14} />,
  app: <Smartphone size={14} />,
  served: <UtensilsCrossed size={14} />,
  fiado: <NotebookPen size={14} />,
  warning: <TriangleAlert size={14} />,
};

const dayOf = (iso: string) =>
  new Date(iso).toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' });

/** A linha do tempo: hora à esquerda, bolinha com o ícone e o que aconteceu. */
export function OrderTrail({
  order,
  timeline,
  prints,
}: {
  order: Order;
  timeline: TimelineEntry[] | null;
  prints: OrderPrint[] | null;
}) {
  if (!timeline) return <Skeleton variant="list" />;
  const steps = buildTrail(order, timeline, prints);
  const days = new Set(steps.map((s) => s.at.slice(0, 10)));
  let lastDay = '';
  return (
    <ol className="od-trail" aria-label="Percurso do pedido">
      {steps.map((s) => {
        const day = s.at.slice(0, 10);
        const showDay = days.size > 1 && day !== lastDay;
        lastDay = day;
        return (
          <li key={s.key} className="od-trail__step" data-tone={s.tone} data-icon={s.icon}>
            {showDay && <span className="od-trail__day">{dayOf(s.at)}</span>}
            <time className="od-trail__time" dateTime={s.at}>
              {time(s.at)}
            </time>
            <span className="od-trail__dot" aria-hidden>
              {ICONS[s.icon]}
            </span>
            <div className="od-trail__body">
              <strong>{s.title}</strong>
              {s.lines.map((l, i) => (
                <span key={i} className="od-trail__line">
                  {l}
                </span>
              ))}
              {s.who && <span className="od-trail__who">{s.who}</span>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
