import { fromCents, isMoneyString, toCents } from '@comandou/shared';

/**
 * Dinheiro recebido e conta fechada sem internet (lib/offline.ts): a fila guarda o envio, mas as
 * leituras guardadas no aparelho são de antes. Sem isto, a comanda paga continuaria com saldo e a
 * mesa fechada continuaria ocupada até a conexão voltar.
 *
 * Aqui, cada leitura guardada da comanda, da mesa e do pedido recebe por cima o que ainda está na
 * fila (só as pendentes: a recusada pelo servidor volta a aparecer como em aberto).
 */

export interface PendingWrite {
  method: string;
  path: string;
  json?: unknown;
}

/** Recebimento de pedido ou comanda (`/orders/<id>/payments`, `/tabs/<id>/payments`). */
export const PAYMENT_PATH = /^\/(orders|tabs)\/([^/?]+)\/payments$/;
/** Fechar a conta da comanda. */
export const TAB_CLOSE_PATH = /^\/tabs\/([^/?]+)\/close$/;

const clean = (path: string) => path.split('?')[0]!;

const cents = (v: unknown) => (typeof v === 'string' && isMoneyString(v) ? toCents(v) : 0);
const plus = (v: unknown, add: number) => fromCents(cents(v) + add);

interface Effects {
  tabPaid: Map<string, number>;
  orderPaid: Map<string, number>;
  tabClosed: Set<string>;
}

function effectsOf(list: PendingWrite[]): Effects {
  const fx: Effects = { tabPaid: new Map(), orderPaid: new Map(), tabClosed: new Set() };
  for (const w of list) {
    if (w.method.toUpperCase() !== 'POST') continue;
    const p = clean(w.path);
    const pay = p.match(PAYMENT_PATH);
    if (pay) {
      const amount = cents((w.json as { amount?: unknown } | undefined)?.amount);
      if (amount <= 0) continue;
      const map = pay[1] === 'tabs' ? fx.tabPaid : fx.orderPaid;
      map.set(pay[2]!, (map.get(pay[2]!) ?? 0) + amount);
      continue;
    }
    const close = p.match(TAB_CLOSE_PATH);
    if (close) fx.tabClosed.add(close[1]!);
  }
  return fx;
}

type Rec = Record<string, unknown>;
const isRec = (x: unknown): x is Rec => !!x && typeof x === 'object' && !Array.isArray(x);

function tab(t: Rec, fx: Effects): Rec {
  const id = t.id as string;
  const paid = fx.tabPaid.get(id) ?? 0;
  let out = t;
  if (paid > 0)
    out = {
      ...out,
      paid: plus(out.paid, paid),
      balance: fromCents(Math.max(cents(out.balance) - paid, 0)),
    };
  if (fx.tabClosed.has(id) && out.status === 'open') out = { ...out, status: 'closed' };
  return out;
}

function order(o: Rec, fx: Effects): Rec {
  const paid = fx.orderPaid.get(o.id as string) ?? 0;
  if (paid <= 0) return o;
  const balance = Math.max(cents(o.balance) - paid, 0);
  return {
    ...o,
    paidAmount: plus(o.paidAmount, paid),
    balance: fromCents(balance),
    paymentStatus: balance === 0 ? 'paid' : 'partial',
  };
}

function table(t: Rec, fx: Effects): Rec {
  const tabId = t.tabId as string | null;
  if (!tabId) return t;
  if (fx.tabClosed.has(tabId))
    return {
      ...t,
      tabId: null,
      tabNumber: null,
      openedAt: null,
      tabTotal: '0.00',
      tabPaid: '0.00',
      tabCustomer: null,
      billRequestedAt: null,
      pixReceiptAt: null,
    };
  const paid = fx.tabPaid.get(tabId) ?? 0;
  return paid > 0 ? { ...t, tabPaid: plus(t.tabPaid, paid) } : t;
}

/** A leitura guardada de `path` com o que está na fila por cima. Sem nada a mudar, devolve igual. */
export function withPending(path: string, body: unknown, list: PendingWrite[]): unknown {
  if (!list.length) return body;
  const fx = effectsOf(list);
  if (!fx.tabPaid.size && !fx.orderPaid.size && !fx.tabClosed.size) return body;
  const parts = clean(path).split('/').filter(Boolean);
  const [area, id, rest] = parts;
  if (area === 'tabs' && id && !rest && isRec(body)) return tab(body, fx);
  if (area === 'tabs' && !id && Array.isArray(body)) {
    const open = !/[?&]status=closed/.test(path);
    return body
      .map((t) => (isRec(t) ? tab(t, fx) : t))
      .filter((t) => !(open && isRec(t) && t.status === 'closed'));
  }
  if (area === 'tables' && !id && Array.isArray(body))
    return body.map((t) => (isRec(t) ? table(t, fx) : t));
  if (area === 'orders' && id && !rest && isRec(body)) return order(body, fx);
  return body;
}
