import { couponHeadline, fromCents, normalizeCouponCode, toCents } from '@comandou/shared';
import { Check, TicketPercent, X } from 'lucide-react';
import { type CSSProperties, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { api, type ApiError } from '../../lib/api';
import { brl } from '../../lib/money';
import { useStore } from './context';
import type { FeeNow } from './checkout-total';
import type { CouponCheck, PublicCoupon } from './store';
import { tap } from './community/motion';

const day = (iso: string) =>
  new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });

/** Regras do cupom numa linha: mínimo, validade, primeiro pedido e quantas vezes vale. */
export function couponRules(c: PublicCoupon) {
  const out: string[] = [];
  if (toCents(c.minOrder) > 0) out.push(`Pedido mínimo ${brl(c.minOrder)}`);
  if (c.kind === 'percent' && c.maxDiscount) out.push(`Até ${brl(c.maxDiscount)} de desconto`);
  if (c.kind === 'free_delivery') out.push('Só na entrega');
  if (c.firstOrderOnly) out.push('Só no primeiro pedido');
  if (c.perCustomer > 1) out.push(`Vale ${c.perCustomer} vezes`);
  if (c.endsAt) out.push(`Até ${day(c.endsAt)}`);
  return out.join(' · ');
}

/** Cupom aplicado (ou sendo conferido) na sacola. */
export type CouponQuote =
  | { kind: 'idle' }
  | { kind: 'checking'; prev: CouponOk | null }
  | CouponOk
  | { kind: 'error'; message: string };
export interface CouponOk {
  kind: 'ok';
  coupon: PublicCoupon;
  discountCents: number;
  freeDelivery: boolean;
}

/** O desconto que vale para o total agora (o último conferido enquanto confere de novo). */
export const couponApplied = (q: CouponQuote): CouponOk | null =>
  q.kind === 'ok' ? q : q.kind === 'checking' ? q.prev : null;

/**
 * Confere o cupom escolhido com a loja a cada mudança da sacola (mínimo, entrega, retirada) e
 * devolve quanto sai. Fica na sacola inteira (não só na finalização): o total bate nos dois passos.
 */
export function useCouponQuote(
  channel: 'delivery' | 'pickup' | 'table' | null | undefined,
  subtotal: number,
  fee: FeeNow,
): CouponQuote {
  const { coupon, account, rules } = useStore();
  const me = account?.customer ?? null;
  const [state, setState] = useState<CouponQuote>({ kind: 'idle' });
  useEffect(() => {
    if (!coupon || !me || !rules.coupons || !channel || subtotal <= 0) {
      setState({ kind: 'idle' });
      return;
    }
    let off = false;
    setState((s) => ({ kind: 'checking', prev: couponApplied(s) }));
    const id = window.setTimeout(() => {
      api<CouponCheck>('/store/coupons/check', {
        method: 'POST',
        json: {
          code: coupon,
          subtotal: fromCents(subtotal),
          deliveryFee: fromCents(fee.cents),
          channel,
        },
      })
        .then((r) => {
          if (off) return;
          const free = r.coupon.kind === 'free_delivery';
          if (r.coupon.blocked || r.discount === null)
            setState({ kind: 'error', message: r.coupon.blocked ?? 'Este cupom não vale agora' });
          else if (free && fee.cents <= 0 && !fee.pending)
            setState({ kind: 'error', message: 'A entrega deste pedido já é grátis' });
          else
            setState({
              kind: 'ok',
              coupon: r.coupon,
              discountCents: toCents(r.discount),
              freeDelivery: free,
            });
        })
        .catch((e: ApiError) => {
          if (off) return;
          setState({ kind: 'error', message: e.message || 'Não deu para conferir o cupom' });
        });
    }, 350);
    return () => {
      off = true;
      window.clearTimeout(id);
    };
  }, [coupon, me?.id, subtotal, fee.cents, fee.pending, channel, rules.coupons]);
  return state;
}

/**
 * Cupom na finalização (0.311): é o único lugar do cupom no app (a aba Cupons saiu). Digita o
 * código ou toca num dos cupons da loja; ao valer, o tíquete pula, brilha e solta confetes.
 */
export function CouponCheckout({ quote }: { quote: CouponQuote }) {
  const { coupon, setCoupon, account, rules } = useStore();
  const me = account?.customer ?? null;
  const [typed, setTyped] = useState('');
  const [list, setList] = useState<PublicCoupon[] | null>(null);
  const [cheer, setCheer] = useState(0);
  const cheered = useRef<string | null>(null);
  const meId = me?.id ?? null;
  const on = rules.coupons;
  // A vitrine depende de quem está vendo (limite por cliente e primeiro pedido).
  useEffect(() => {
    if (!on || !meId) return;
    let off = false;
    api<PublicCoupon[]>('/store/coupons').then(
      (l) => !off && setList(l),
      () => !off && setList([]),
    );
    return () => {
      off = true;
    };
  }, [on, meId]);
  // Festa uma vez por cupom: mudar a sacola confere de novo, mas não repete a animação.
  useEffect(() => {
    if (!coupon) cheered.current = null;
    else if (quote.kind === 'ok' && cheered.current !== coupon) {
      cheered.current = coupon;
      setCheer((n) => n + 1);
      tap('success');
    }
  }, [quote.kind, coupon]);
  if (!on) return null;
  const ok = couponApplied(quote);
  const shown = ok ? 'ok' : quote.kind === 'checking' ? 'checking' : quote.kind;
  const usable = (list ?? []).filter((c) => !c.blocked);
  return (
    <section className="ck-card ck-coupon">
      <h2 className="ck-card__title">
        <TicketPercent size={16} /> Cupom
      </h2>
      {!me ? (
        <p className="form-hint">
          <Link to="/pedir/conta" state={{ back: 'checkout' }}>
            Entre na sua conta
          </Link>{' '}
          para usar um cupom.
        </p>
      ) : coupon ? (
        <div
          className="ck-coupon__chip"
          data-state={shown}
          data-cheer={cheer > 0 && shown === 'ok' ? '' : undefined}
          key={`${coupon}-${shown === 'ok' ? cheer : 0}`}
          aria-live="polite"
        >
          {cheer > 0 && shown === 'ok' && (
            <span className="ck-coupon__burst" aria-hidden>
              {Array.from({ length: 12 }, (_, i) => (
                <i key={i} style={{ '--k': i } as CSSProperties} />
              ))}
            </span>
          )}
          <span className="ck-coupon__ic" aria-hidden>
            {shown === 'ok' ? <Check size={18} strokeWidth={3} /> : <TicketPercent size={18} />}
          </span>
          <span className="ck-coupon__text">
            <strong className="ck-coupon__code">{coupon}</strong>
            <small className="ck-coupon__what">
              {ok
                ? ok.freeDelivery
                  ? 'Entrega grátis neste pedido'
                  : `Você economiza ${brl(fromCents(ok.discountCents))}`
                : quote.kind === 'error'
                  ? quote.message
                  : 'Conferindo…'}
            </small>
          </span>
          <button
            type="button"
            className="ck-coupon__x"
            aria-label="Tirar o cupom"
            onClick={() => setCoupon(null)}
          >
            <X size={18} />
          </button>
        </div>
      ) : (
        <>
          <form
            className="ck-coupon__form"
            onSubmit={(e) => {
              e.preventDefault();
              const c = normalizeCouponCode(typed);
              if (c.length >= 3) setCoupon(c);
              setTyped('');
            }}
          >
            <input
              value={typed}
              onChange={(e) => setTyped(e.target.value.toUpperCase())}
              placeholder="Código do cupom"
              aria-label="Código do cupom"
              autoCapitalize="characters"
              autoComplete="off"
              maxLength={24}
              enterKeyHint="done"
            />
            <button type="submit" className="ck-coupon__apply" disabled={typed.trim().length < 3}>
              Aplicar
            </button>
          </form>
          {usable.length > 0 && (
            <ul className="ck-coupon__list" aria-label="Cupons da loja">
              {usable.map((c, i) => (
                <li key={c.id} style={{ '--i': Math.min(i, 6) } as CSSProperties}>
                  <button
                    type="button"
                    className="ck-tk"
                    onClick={() => {
                      tap('select');
                      setCoupon(c.code);
                    }}
                  >
                    <strong className="ck-tk__head">{couponHeadline(c)}</strong>
                    <small className="ck-tk__rules">
                      {couponRules(c) ||
                        (c.title.trim().toLowerCase() !== couponHeadline(c).toLowerCase()
                          ? c.title
                          : 'Vale em qualquer pedido')}
                    </small>
                    <span className="ck-tk__code">
                      {c.code} <span className="ck-tk__use">Usar</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
