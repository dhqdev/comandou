import { Skeleton } from '../../design-system';
import { fromCents, levelOf, type LoyaltyLevel } from '@comandou/shared';
import { Check, ChevronRight, Gift, KeyRound, Lock, UserPlus } from 'lucide-react';
import { CSSProperties, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useToast } from '../../design-system';
import { brl } from '../../lib/money';
import { LoyaltyArt } from './art';
import { useStore } from './context';
import {
  CartLine,
  cartPoints,
  LOYALTY_LABEL,
  loyaltyRule,
  loyaltyUnit,
  LoyaltyOn,
  LoyaltyReward,
  rewardDiscount,
  setPendingReward,
} from './store';
import { menuPathOf } from './social-home';
import { Photo, ScreenHeader } from './ui';
import './loyalty.css';
import { haptic } from '../../lib/haptics';

const int = (n: number) => n.toLocaleString('pt-BR');
const day = (iso: string) =>
  new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });

/** Programa ligado, ou null (carregando ou desligado). */
export function useLoyalty(): LoyaltyOn | null {
  const { loyalty, rules } = useStore();
  // Cardápio da mesa não mostra fidelidade (regras em store-rules.ts).
  return rules.loyalty && loyalty?.enabled ? loyalty : null;
}

/** Recompensa mais barata que o cliente ainda não alcança (a "próxima meta"). */
export function nextGoal(l: LoyaltyOn, balance: number) {
  const sorted = [...l.rewards].sort((a, b) => a.cost - b.cost);
  return sorted.find((r) => r.cost > balance) ?? null;
}

const rewardHint = (r: LoyaltyReward) =>
  r.kind === 'discount'
    ? `Desconto de ${brl(r.amount!)} no pedido`
    : `${r.productName ?? 'Produto'} grátis (vale ${brl(r.amount ?? '0')})`;

/** Cor do nível (a que a loja escolheu, senão a da loja). */
const levelStyle = (l: LoyaltyLevel | null | undefined) =>
  l?.color ? ({ '--lv': l.color } as CSSProperties) : undefined;

/** Barra de progresso (pontos) ou cartela de carimbos até a próxima recompensa. */
function Progress({ l, balance }: { l: LoyaltyOn; balance: number }) {
  const goal = nextGoal(l, balance) ?? [...l.rewards].sort((a, b) => b.cost - a.cost)[0];
  if (!goal) return null;
  if (l.mode === 'stamps' && goal.cost <= 20)
    return (
      <div className="loy-stamps" aria-label={`${balance} de ${goal.cost} carimbos`}>
        {Array.from({ length: goal.cost }, (_, i) => (
          <span key={i} data-on={i < balance || undefined}>
            {i < balance && <Check size={14} />}
          </span>
        ))}
      </div>
    );
  const pct = Math.min(100, Math.round((balance / goal.cost) * 100));
  return (
    <div
      className="loy-bar"
      role="progressbar"
      aria-label={`${pct}% do caminho até ${goal.name}`}
      aria-valuenow={pct}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <span style={{ width: `${pct}%` }} />
    </div>
  );
}

/**
 * PIN do balcão (03/12): os 4 últimos números do celular. O cliente mostra e a equipe acha a
 * conta para trocar os pontos ou usar o cupom ali mesmo. Toque esconde e mostra.
 */
function PinCard({ pin }: { pin: string }) {
  const [shown, setShown] = useState(true);
  return (
    <button
      type="button"
      className="loy-pin2"
      onClick={() => setShown((v) => !v)}
      aria-label={
        shown ? `Seu PIN: ${pin.split('').join(' ')}. Toque para esconder` : 'Mostrar o PIN'
      }
    >
      <span className="loy-pin2__label">
        <KeyRound size={15} aria-hidden /> PIN do balcão
      </span>
      <span className="loy-pin2__digits cm-selectable" aria-hidden>
        {pin.split('').map((d, i) => (
          <b key={`${i}-${shown}`} style={{ '--i': i } as CSSProperties}>
            {shown ? d : '•'}
          </b>
        ))}
      </span>
    </button>
  );
}

/** Número que sobe contando até o saldo (só na primeira vez que aparece). */
function CountUp({ to }: { to: number }) {
  const [n, setN] = useState(() =>
    typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
      ? to
      : 0,
  );
  useEffect(() => {
    if (n === to) return;
    const start = performance.now();
    const from = n;
    let raf = 0;
    const step = (t: number) => {
      const k = Math.min(1, (t - start) / 900);
      const e = 1 - Math.pow(1 - k, 3);
      setN(Math.round(from + (to - from) * e));
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
    // Só quando o saldo muda.
  }, [to]);
  return <>{int(n)}</>;
}

/**
 * Recompensas em quadradinhos (03/12, pedido do David: "cada recompensa um quadradinho animado
 * para o cliente clicar e o clique já vai ser o resgate"). Liberada: brilha e o toque resgata (o
 * quadradinho vira com o visto, sai confete e a recompensa já vai escolhida para a sacola; o
 * produto grátis entra na sacola). Bloqueada: mostra quanto falta e treme no toque.
 */
function RewardTiles({ l, balance }: { l: LoyaltyOn; balance: number | null }) {
  const { product, addToCart, menu, account } = useStore();
  const navigate = useNavigate();
  const toast = useToast();
  const [done, setDone] = useState<string | null>(null);
  const [shake, setShake] = useState<{ id: string; n: number } | null>(null);
  const unit = (n: number) => loyaltyUnit(l, n);
  const sorted = [...l.rewards].sort((a, b) => a.cost - b.cost);
  function redeem(r: LoyaltyReward, el: HTMLElement) {
    if (done) return;
    if (!account?.customer) {
      navigate('/pedir/conta');
      return;
    }
    if (balance === null || balance < r.cost) {
      haptic('warning');
      setShake((s) => ({ id: r.id, n: (s?.n ?? 0) + 1 }));
      toast(`Faltam ${int(r.cost - (balance ?? 0))} ${unit(r.cost - (balance ?? 0))}`);
      return;
    }
    haptic('success');
    setDone(r.id);
    setPendingReward(r.id);
    const p = r.productId ? product(r.productId) : undefined;
    const simple = p && !p.optionGroups?.length && !p.soldByWeight && !p.soldOut;
    if (p && simple)
      addToCart(
        {
          key: `${p.id}::`,
          productId: p.id,
          name: p.name,
          imageUrl: p.imageUrl,
          unit: p.price,
          optionIds: [],
          optionNames: [],
          quantity: 1,
          notes: '',
        },
        el,
      );
    window.setTimeout(() => {
      if (r.kind === 'product' && p && !simple) {
        toast('Resgatado! Escolha as opções e ele sai grátis');
        navigate(`/pedir/produto/${p.id}`);
      } else if (r.kind === 'product' || r.kind === 'discount') {
        toast('Resgatado! Já está na sua sacola', 'success');
        navigate(r.kind === 'discount' ? menuPathOf(menu) : '/pedir/sacola');
      }
    }, 1100);
  }
  return (
    <ul className="loy-tiles">
      {sorted.map((r, i) => {
        const ok = balance !== null && balance >= r.cost;
        const pct = balance === null ? 0 : Math.min(100, Math.round((balance / r.cost) * 100));
        return (
          <li key={r.id} style={{ '--i': Math.min(i, 8) } as CSSProperties}>
            <button
              type="button"
              className="loy-tile"
              data-ok={ok || undefined}
              data-done={done === r.id || undefined}
              data-shake={shake?.id === r.id ? shake.n % 2 : undefined}
              aria-label={
                ok
                  ? `${r.name}: toque para resgatar por ${int(r.cost)} ${unit(r.cost)}`
                  : `${r.name}: ${int(r.cost)} ${unit(r.cost)}`
              }
              onClick={(e) => redeem(r, e.currentTarget)}
            >
              <span className="loy-tile__art">
                {r.imageUrl ? (
                  <Photo src={r.imageUrl} alt="" className="loy-tile__photo" w={320} />
                ) : (
                  <span className="loy-tile__gift" aria-hidden>
                    <Gift size={30} />
                  </span>
                )}
                {!ok && (
                  <span className="loy-tile__lock" aria-hidden>
                    <Lock size={14} />
                  </span>
                )}
              </span>
              <strong className="loy-tile__name">{r.name}</strong>
              <span className="loy-tile__cost">
                {int(r.cost)} {unit(r.cost)}
              </span>
              {ok ? (
                <span className="loy-tile__cta">Resgatar</span>
              ) : (
                <span className="loy-tile__bar" aria-hidden>
                  <i style={{ width: `${pct}%` }} />
                </span>
              )}
              <span className="loy-tile__ok" aria-hidden>
                <Check size={34} strokeWidth={3} />
                {Array.from({ length: 10 }, (_, k) => (
                  <i key={k} style={{ '--k': k } as CSSProperties} />
                ))}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** Lista dos níveis: o atual marcado, o que cada um dá e a partir de quantos pontos. */
function Levels({
  l,
  levels,
  current,
}: {
  l: LoyaltyOn;
  levels: LoyaltyLevel[];
  current: LoyaltyLevel | null;
}) {
  const sorted = [...levels].sort((a, b) => a.minPoints - b.minPoints);
  return (
    <ol className="loy-levels">
      {sorted.map((lv) => (
        <li
          key={lv.id}
          className="loy-levels__item"
          data-on={lv.id === current?.id || undefined}
          style={levelStyle(lv)}
        >
          <span className="loy-levels__dot" aria-hidden />
          <span className="loy-levels__text">
            <strong>
              {lv.name}
              {lv.id === current?.id && <small className="loy-levels__you">Você está aqui</small>}
            </strong>
            <small>
              {lv.minPoints > 0
                ? `A partir de ${int(lv.minPoints)} ${loyaltyUnit(l, lv.minPoints)}`
                : 'Ao entrar no programa'}
            </small>
            {lv.perks && <span className="loy-levels__perks">{lv.perks}</span>}
          </span>
        </li>
      ))}
    </ol>
  );
}

/** Tela de pontos: nível, saldo com o PIN do balcão, recompensas, níveis e extrato. */
export function LoyaltyScreen() {
  const l = useLoyalty();
  const { loyalty, account } = useStore();
  const [allHistory, setAllHistory] = useState(false);
  if (!loyalty)
    return (
      <div className="sf-wrap sf-page">
        <Skeleton variant="cards" />
      </div>
    );
  if (!l)
    return (
      <div className="sf-wrap sf-page">
        <ScreenHeader title="Fidelidade" back="/pedir" />
        <p className="form-hint">Esta loja não tem programa de fidelidade no momento.</p>
      </div>
    );
  const acc = l.account;
  const me = account?.customer ?? null;
  const unit = (n: number) => loyaltyUnit(l, n);
  const goal = acc ? nextGoal(l, acc.balance) : null;
  const levels = l.levels ?? [];
  const lv = levels.length ? levelOf(levels, acc?.earned ?? 0) : null;
  const history = acc?.history ?? [];
  const shownHistory = allHistory ? history : history.slice(0, 6);
  const title = l.mode === 'stamps' ? 'Carimbos' : 'Pontos';
  return (
    <div className="sf-wrap sf-page loy">
      <ScreenHeader title={title} back="/pedir" />

      {acc && me ? (
        <>
          <section className="loy-hero" style={levelStyle(lv?.current)}>
            <LoyaltyArt live className="loy-hero__art" />
            {lv?.current && (
              <span className="loy-me__level loy-hero__level">{lv.current.name}</span>
            )}
            <strong className="loy-hero__balance">
              <CountUp to={acc.balance} />
              <small>{unit(acc.balance)}</small>
            </strong>
            <Progress l={l} balance={acc.balance} />
            <p className="loy-hero__hint">
              {goal
                ? `Faltam ${int(goal.cost - acc.balance)} para ${goal.name}`
                : l.rewards.length
                  ? 'Tudo liberado: escolha um prêmio'
                  : loyaltyRule(l)}
              {acc.pending > 0 && ` · +${int(acc.pending)} a caminho`}
            </p>
            {lv?.next && (
              <p className="loy-hero__next">
                {int(lv.missing)} {unit(lv.missing)} para o nível <strong>{lv.next.name}</strong>
              </p>
            )}
          </section>
          {acc.pin && <PinCard pin={acc.pin} />}
        </>
      ) : (
        <section className="loy-card">
          <LoyaltyArt live className="loy-card__art" />
          <strong className="loy-card__rule">{loyaltyRule(l)}</strong>
          {!me && (
            <Link className="cta cta--inline" to="/pedir/conta">
              Entrar para juntar {unit(2)}
            </Link>
          )}
        </section>
      )}

      {l.rewards.length > 0 && (
        <>
          <h2 className="sec__title loy-h2">Prêmios</h2>
          <RewardTiles l={l} balance={acc ? acc.balance : null} />
        </>
      )}
      {levels.length > 0 && (
        <>
          <h2 className="sec__title loy-h2">Níveis</h2>
          <Levels l={l} levels={levels} current={lv?.current ?? null} />
        </>
      )}

      {l.referral && me && (
        <Link className="loy-invite" to="/pedir/conta/indique">
          <UserPlus size={20} aria-hidden />
          <span>
            <strong>Indique um amigo</strong>
            <small>
              {l.referral.points > 0
                ? `Você ganha ${int(l.referral.points)} ${unit(l.referral.points)} no primeiro pedido dele`
                : `Seu amigo ganha ${int(l.referral.friendPoints)} ${unit(l.referral.friendPoints)}`}
            </small>
          </span>
          <ChevronRight size={18} aria-hidden />
        </Link>
      )}

      {history.length > 0 && (
        <>
          <h2 className="sec__title loy-h2">Extrato</h2>
          <ul className="loy-history">
            {shownHistory.map((e) => (
              <li key={e.id}>
                <span>
                  <strong>
                    {(e.kind === 'redeem' || e.kind === 'store') && e.note
                      ? e.note
                      : LOYALTY_LABEL[e.kind]}
                    {e.orderNumber ? ` · #${e.orderNumber}` : ''}
                  </strong>
                  <small>
                    {day(e.createdAt)}
                    {e.kind === 'store' && ' · no balcão'}
                    {e.kind === 'adjust' && e.note ? ` · ${e.note}` : ''}
                  </small>
                </span>
                <b data-neg={e.points < 0 || undefined}>
                  {e.points > 0 ? '+' : ''}
                  {int(e.points)}
                </b>
              </li>
            ))}
          </ul>
          {history.length > shownHistory.length && (
            <button type="button" className="link loy-more" onClick={() => setAllHistory(true)}>
              Ver o extrato todo
            </button>
          )}
        </>
      )}

      <p className="form-hint loy-note">
        {loyaltyRule(l)} em pedidos concluídos (sem a taxa de entrega).
        {l.expiryDays ? ` Os ${unit(2)} vencem após ${l.expiryDays} dias sem pedir.` : ''}
      </p>
    </div>
  );
}

/**
 * Bloco da finalização para quem está na conta: quanto o pedido rende e a troca por uma recompensa.
 * As que já dá para usar vêm na frente; as outras (faltam pontos, falta o item na sacola) abrem em
 * "Ver outras", para a lista não empurrar o botão de pedir. Sem conta, o convite mora em "Seus
 * dados". `value` é o id da recompensa escolhida (ou null). `locked`: por que não dá para trocar
 * agora (ex.: o pedido já usa um cupom).
 */
export function LoyaltyCheckout({
  cart,
  subtotal,
  discount: otherDiscount = 0,
  value,
  onChange,
  locked,
}: {
  cart: CartLine[];
  subtotal: number;
  /** Desconto que já sai do pedido por outro caminho (o cupom). */
  discount?: number;
  value: string | null;
  onChange(id: string | null): void;
  locked?: string | null;
}) {
  const l = useLoyalty();
  const { product } = useStore();
  const [all, setAll] = useState(false);
  if (!l) return null;
  const balance = l.account?.balance ?? 0;
  const chosen = l.rewards.find((r) => r.id === value);
  const discount = chosen ? (rewardDiscount(chosen, cart, subtotal) ?? 0) : 0;
  const earn = cartPoints(l, cart, product, subtotal - discount - otherDiscount);
  const unit = (n: number) => loyaltyUnit(l, n);
  if (!l.rewards.length && earn <= 0) return null;
  const rewards = l.rewards.map((r) => ({
    r,
    off: rewardDiscount(r, cart, subtotal),
    short: balance < r.cost,
  }));
  const usable = rewards.filter((x) => !x.short && x.off !== null);
  const others = rewards.filter((x) => x.short || x.off === null);
  return (
    <section className="ck-card">
      <h2 className="ck-card__title">
        <Gift size={16} /> Fidelidade
      </h2>
      <p className="form-hint loy-ck__head">
        Você tem <strong>{int(balance)}</strong> {unit(balance)}
        {earn > 0 && (
          <>
            {' '}
            · este pedido rende <strong>+{int(earn)}</strong>
          </>
        )}
      </p>
      {rewards.length > 0 && locked ? (
        <p className="form-hint">{locked}</p>
      ) : (
        <>
          {usable.length > 0 && (
            <div className="loy-pick" role="radiogroup" aria-label="Usar recompensa">
              <button
                type="button"
                role="radio"
                aria-checked={!value}
                className="loy-pick__opt"
                onClick={() => onChange(null)}
              >
                <span>
                  <strong>Não usar agora</strong>
                </span>
              </button>
              {usable.map(({ r, off }) => (
                <button
                  key={r.id}
                  type="button"
                  role="radio"
                  aria-checked={value === r.id}
                  className="loy-pick__opt"
                  onClick={() => onChange(r.id)}
                >
                  <span>
                    <strong>{r.name}</strong>
                    <small>−{brl(fromCents(off!))}</small>
                  </span>
                  <span className="loy-pick__cost">
                    {int(r.cost)} {unit(r.cost)}
                  </span>
                </button>
              ))}
            </div>
          )}
          {others.length > 0 && !all && (
            <button type="button" className="link loy-more" onClick={() => setAll(true)}>
              {usable.length === 0
                ? 'Ver as recompensas'
                : others.length === 1
                  ? 'Ver outra recompensa'
                  : `Ver outras ${others.length} recompensas`}
            </button>
          )}
          {all && (
            <ul className="loy-pick loy-pick--off">
              {others.map(({ r, short }) => (
                <li key={r.id} className="loy-pick__opt">
                  <span>
                    <strong>{r.name}</strong>
                    <small>
                      {short
                        ? `Faltam ${int(r.cost - balance)} ${unit(r.cost - balance)}`
                        : `Coloque ${r.productName ?? 'o produto'} na sacola`}
                    </small>
                  </span>
                  <span className="loy-pick__cost">
                    {int(r.cost)} {unit(r.cost)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
