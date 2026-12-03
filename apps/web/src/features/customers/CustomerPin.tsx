import { couponHeadline, levelOf, toCents, type LoyaltyLevel } from '@comandou/shared';
import { Gift, KeyRound, Search, TicketPercent } from 'lucide-react';
import { FormEvent, useState } from 'react';
import { Button, EmptyState, Modal, Skeleton, useToast } from '../../design-system';
import { api, ApiError } from '../../lib/api';
import { brl } from '../../lib/money';
import './customer-pin.css';

export interface PinReward {
  id: string;
  name: string;
  cost: number;
  kind: 'discount' | 'product';
  amount: string | null;
  productId: string | null;
  productName: string | null;
  productPrice: string | null;
}
export interface PinView {
  customer: { id: string; name: string; phoneEnd: string };
  enabled: boolean;
  mode: 'points' | 'stamps';
  balance: number;
  expiresAt: string | null;
  earned: number;
  levels: LoyaltyLevel[];
  rewards: PinReward[];
}
export interface PinCoupon {
  id: string;
  code: string;
  title: string;
  kind: 'percent' | 'fixed' | 'free_delivery';
  value: string | null;
  maxDiscount: string | null;
  minOrder: string;
  blocked: string | null;
}

export interface PinCandidate {
  id: string;
  name: string;
  phoneEnd: string;
}

/** PIN do balcão: os 4 números do fim do celular do cliente (ou o PIN antigo de 6). */
export const PIN_OK = /^(?:\d{4}|\d{6})$/;

/** Dois clientes com o mesmo final de celular: a API devolve a lista para escolher. */
export function pinChoices(err: unknown): PinCandidate[] | null {
  const b = (err as ApiError)?.body as { code?: string; candidates?: PinCandidate[] } | undefined;
  return (err as ApiError)?.status === 409 && b?.code === 'pin_ambiguous' && b.candidates?.length
    ? b.candidates
    : null;
}

/** Botões para escolher o cliente quando o final do celular é de mais de um. */
export function PinChoiceList({
  list,
  onPick,
}: {
  list: PinCandidate[];
  onPick(c: PinCandidate): void;
}) {
  return (
    <div className="cpin__choices" role="group" aria-label="Clientes com esse final">
      <p className="cm-hint">Mais de um cliente com esse final. Quem é?</p>
      {list.map((c) => (
        <button key={c.id} type="button" className="cpin__choice" onClick={() => onPick(c)}>
          <strong>{c.name}</strong>
          <small>final {c.phoneEnd}</small>
        </button>
      ))}
    </div>
  );
}

const int = (n: number) => n.toLocaleString('pt-BR');
const unitOf = (mode: PinView['mode'], n = 2) =>
  mode === 'stamps' ? (n === 1 ? 'carimbo' : 'carimbos') : n === 1 ? 'ponto' : 'pontos';

/**
 * Balcão: a equipe digita o PIN que o cliente mostra na tela de pontos do app (os 4 números do
 * fim do celular, 03/12; o PIN antigo de 6 continua valendo) e vê
 * quem é (só o fim do celular), o saldo e o nível; troca uma recompensa (desconta os pontos) ou
 * registra o uso de um cupom. O desconto em si é dado no caixa, na venda.
 */
export function CustomerPinModal({ open, onClose }: { open: boolean; onClose(): void }) {
  const toast = useToast();
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<PinView | null>(null);
  const [coupons, setCoupons] = useState<PinCoupon[]>([]);
  const [choices, setChoices] = useState<PinCandidate[] | null>(null);
  // Chave das chamadas do balcão: o que foi digitado ou, depois de escolher o cliente na lista,
  // o PIN de 6 da conta dele (único na loja).
  const [key, setKey] = useState('');

  function reset() {
    setPin('');
    setKey('');
    setChoices(null);
    setView(null);
    setCoupons([]);
    setError(null);
  }
  function close() {
    reset();
    onClose();
  }

  async function look(e?: FormEvent) {
    e?.preventDefault();
    if (!PIN_OK.test(pin)) return setError('O PIN são os 4 últimos números do celular');
    setBusy('look');
    setError(null);
    setChoices(null);
    try {
      const v = await api<PinView>(`/loyalty/pin/${pin}`);
      setKey(pin);
      setView(v);
      setCoupons(await api<PinCoupon[]>(`/coupons/pin/${pin}`).catch(() => [] as PinCoupon[]));
    } catch (err) {
      setView(null);
      const list = pinChoices(err);
      if (list) setChoices(list);
      else setError((err as ApiError).message || 'Não deu para buscar o PIN');
    } finally {
      setBusy(null);
    }
  }

  async function pick(c: PinCandidate) {
    setBusy('look');
    try {
      const v = await api<PinView & { pin: string }>(`/loyalty/customers/${c.id}/pin`);
      setKey(v.pin);
      setView(v);
      setChoices(null);
      setCoupons(await api<PinCoupon[]>(`/coupons/pin/${v.pin}`).catch(() => [] as PinCoupon[]));
    } catch (err) {
      setError((err as ApiError).message || 'Não deu para abrir o cliente');
    } finally {
      setBusy(null);
    }
  }

  async function redeem(r: PinReward) {
    if (!view) return;
    const what =
      r.kind === 'discount'
        ? `${brl(r.amount ?? '0')} de desconto`
        : `${r.productName ?? 'o produto'} grátis`;
    if (
      !window.confirm(
        `Trocar ${int(r.cost)} ${unitOf(view.mode, r.cost)} de ${view.customer.name} por ${r.name}? Dê ${what} no caixa.`,
      )
    )
      return;
    setBusy(r.id);
    try {
      setView(
        await api<PinView>(`/loyalty/pin/${key}/redeem`, {
          method: 'POST',
          json: { rewardId: r.id },
        }),
      );
      toast(`Troca feita: dê ${what} no caixa`, 'success');
    } catch (err) {
      toast((err as Error).message, 'danger');
    } finally {
      setBusy(null);
    }
  }

  async function applyCoupon(c: PinCoupon) {
    if (!view) return;
    if (!window.confirm(`Registrar o uso do cupom ${c.code} por ${view.customer.name}?`)) return;
    setBusy(c.id);
    try {
      await api(`/coupons/pin/${key}/use`, { method: 'POST', json: { couponId: c.id } });
      toast(`Cupom ${c.code} registrado: dê o desconto no caixa`, 'success');
      setCoupons(await api<PinCoupon[]>(`/coupons/pin/${key}`).catch(() => coupons));
    } catch (err) {
      toast((err as Error).message, 'danger');
    } finally {
      setBusy(null);
    }
  }

  const level = view && view.levels.length ? levelOf(view.levels, view.earned) : null;
  const usable = coupons.filter((c) => !c.blocked);
  return (
    <Modal
      open={open}
      title={
        <span className="cpin__title">
          <KeyRound size={18} aria-hidden /> PIN do cliente
        </span>
      }
      onClose={close}
      footer={
        view ? (
          <>
            <Button variant="ghost" onClick={close}>
              Fechar
            </Button>
            <Button variant="secondary" onClick={reset}>
              Outro PIN
            </Button>
          </>
        ) : (
          <Button variant="ghost" onClick={close}>
            Cancelar
          </Button>
        )
      }
    >
      {!view ? (
        <form className="cpin__form" onSubmit={look}>
          <p className="cm-hint">
            O PIN são os 4 últimos números do celular do cliente (aparece na tela de pontos do app).
            Com ele você troca os pontos e usa os cupons aqui no balcão.
          </p>
          <div className="cpin__row">
            <input
              className="cm-input cpin__pin"
              inputMode="numeric"
              autoComplete="off"
              aria-label="PIN: 4 últimos números do celular"
              placeholder="0000"
              maxLength={6}
              value={pin}
              autoFocus
              onChange={(e) => {
                setPin(e.target.value.replace(/\D/g, '').slice(0, 6));
                setError(null);
              }}
            />
            <Button
              type="submit"
              icon={<Search size={16} />}
              loading={busy === 'look'}
              disabled={!PIN_OK.test(pin)}
            >
              Buscar
            </Button>
          </div>
          {error && <p className="form-error">{error}</p>}
          {choices && <PinChoiceList list={choices} onPick={(c) => void pick(c)} />}
        </form>
      ) : (
        <div className="cpin">
          <section className="cpin__who">
            <span className="cpin__name">
              <strong>{view.customer.name}</strong>
              <small>Celular com final {view.customer.phoneEnd}</small>
            </span>
            {level?.current && (
              <span
                className="cpin__level"
                style={level.current.color ? { color: level.current.color } : undefined}
              >
                {level.current.name}
              </span>
            )}
          </section>
          <div className="cpin__balance">
            <span>Saldo</span>
            <strong>
              {int(view.balance)} <small>{unitOf(view.mode, view.balance)}</small>
            </strong>
            {!view.enabled && <small>O programa está pausado: dá para ver, não para trocar.</small>}
          </div>

          <h3 className="cpin__sec">
            <Gift size={16} aria-hidden /> Trocar {unitOf(view.mode)}
          </h3>
          {view.rewards.length === 0 ? (
            <p className="cm-hint">A loja ainda não cadastrou recompensas.</p>
          ) : (
            <ul className="cpin__list">
              {view.rewards.map((r) => {
                const short = view.balance < r.cost;
                return (
                  <li key={r.id}>
                    <span className="cpin__item">
                      <strong>{r.name}</strong>
                      <small>
                        {int(r.cost)} {unitOf(view.mode, r.cost)} ·{' '}
                        {r.kind === 'discount'
                          ? `${brl(r.amount ?? '0')} de desconto`
                          : `${r.productName ?? 'Produto'} grátis`}
                      </small>
                    </span>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={short || !view.enabled || !!busy}
                      loading={busy === r.id}
                      title={short ? `Faltam ${int(r.cost - view.balance)}` : undefined}
                      onClick={() => redeem(r)}
                    >
                      {short ? `Faltam ${int(r.cost - view.balance)}` : 'Trocar'}
                    </Button>
                  </li>
                );
              })}
            </ul>
          )}

          <h3 className="cpin__sec">
            <TicketPercent size={16} aria-hidden /> Cupons
          </h3>
          {busy === 'look' ? (
            <Skeleton rows={2} />
          ) : coupons.length === 0 ? (
            <EmptyState
              icon={<TicketPercent size={20} />}
              title="Nenhum cupom valendo"
              description="Os cupons ativos da loja aparecem aqui."
            />
          ) : (
            <ul className="cpin__list">
              {[...usable, ...coupons.filter((c) => c.blocked)].map((c) => (
                <li key={c.id} data-off={c.blocked ? '' : undefined}>
                  <span className="cpin__item">
                    <strong>
                      <code className="cpin__code">{c.code}</code> {couponHeadline(c)}
                    </strong>
                    <small>
                      {c.blocked ??
                        (toCents(c.minOrder) > 0
                          ? `${c.title} · pedido mínimo ${brl(c.minOrder)}`
                          : c.title)}
                    </small>
                  </span>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={!!c.blocked || !!busy}
                    loading={busy === c.id}
                    onClick={() => applyCoupon(c)}
                  >
                    Usar
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Modal>
  );
}
