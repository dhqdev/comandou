import {
  PAYMENT_METHOD_LABELS,
  type PaymentMethod,
  type PixKeyType,
  type PixReceiptStatus,
  qtyLabel,
} from '@comandou/shared';
import {
  ArrowLeft,
  BadgeCheck,
  Bike,
  Check,
  ChefHat,
  ChevronRight,
  CircleCheckBig,
  Gift,
  HandPlatter,
  Hourglass,
  MapPin,
  MessageCircle,
  PackageCheck,
  Store,
  UtensilsCrossed,
  Wallet,
  XCircle,
  Clock3,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { Bone } from '../../design-system';
import {
  CustomerLiveMap,
  DeliveryCode,
  type CustomerCourier,
} from '../../features/delivery/CustomerTrack';
import { time, whenTime } from '../../features/ui/format';
import { api, ApiError } from '../../lib/api';
import { brl } from '../../lib/money';
import { BagArt, CookingArt, MotoboyArt, OrdersArt, PickupArt } from './art';
import { forgetOrders, isTableClosed } from './store';
import { InstallHint } from './InstallHint';
import { PixPay, ReceiptPicker, sendReceipt, type ReceiptFile } from './PixPay';
import { OnlineTrack, type OnlinePayView } from './OnlinePay';
import { Photo } from './ui';
import './public.css';
import { haptic } from '../../lib/haptics';

type Step = 'awaiting' | 'accepted' | 'ready' | 'dispatched' | 'completed';
interface PublicOrder {
  restaurant: { name: string; whatsapp: string | null; logoUrl: string | null; chat?: boolean };
  etaMin: number;
  etaMax: number;
  number: number;
  channel: 'delivery' | 'pickup' | 'table';
  /** Mesa do pedido feito pelo QR Code. */
  tableLabel?: string | null;
  /** Mesa em que o cliente busca o pedido pronto no balcão. */
  selfPickup?: boolean;
  /** Pronto e esperando no balcão: o cliente toca em "Já peguei". */
  canPickUp?: boolean;
  step: Step | 'cancelled';
  canCancel: boolean;
  createdAt: string;
  /** Encomenda: dia e hora em que o cliente quer o pedido. */
  scheduledFor?: string | null;
  customerName: string | null;
  deliveryAddress: string | null;
  notes: string | null;
  subtotal: string;
  deliveryFee: string;
  discount: string;
  /** Taxa de serviço (pedido de mesa). */
  surcharge?: string;
  total: string;
  paymentHint: PaymentMethod | null;
  changeFor: string | null;
  paymentStatus: 'unpaid' | 'partial' | 'paid';
  cancelReason: string | null;
  timeline: Record<Step | 'cancelled', string | null>;
  items: {
    /** Item do cardápio (null = saiu do cardápio): toca e abre a tela dele. */
    productId: string | null;
    name: string;
    quantity: string;
    unit?: string;
    total: string;
    notes: string | null;
    imageUrl: string | null;
    options: string[];
  }[];
  courier: CustomerCourier | null;
  /** Pix pelo cardápio: código com o que falta pagar e como está o comprovante. */
  pix?: {
    status: PixReceiptStatus;
    amount: string;
    code: string | null;
    payee: { name: string; keyType: PixKeyType; key: string } | null;
    receipt: { status: string; at: string; reason: string | null; amount?: string } | null;
    canSend: boolean;
  } | null;
  /** Pago pelo app (PagBank): cartão ou Pix e como está. */
  online?: OnlinePayView | null;
  /** Pontos deste pedido (null = programa de pontos desligado). */
  loyalty?: {
    mode: 'points' | 'stamps';
    /** Pedido feito com a conta (sem conta, não pontua). */
    account: boolean;
    /** Já entraram (pedido concluído). */
    earned: number;
    /** Quanto o pedido rende. */
    estimate: number;
    /** Trocados por recompensa neste pedido. */
    redeemed: number;
  } | null;
}

const HERO: Record<
  PublicOrder['step'],
  { icon: typeof Hourglass; tone: string; title: string; text: (o: PublicOrder) => string }
> = {
  awaiting: {
    icon: Hourglass,
    tone: 'var(--cm-warning)',
    title: 'Aguardando o restaurante',
    text: (o) =>
      o.scheduledFor
        ? `Sua encomenda para ${whenTime(o.scheduledFor)} chegou. Assim que a loja confirmar, ela fica agendada.`
        : 'Seu pedido chegou. Assim que a loja aceitar, ele vai para a cozinha.',
  },
  accepted: {
    icon: ChefHat,
    tone: 'var(--cm-brand-deep)',
    title: 'Pedido em preparo',
    text: (o) =>
      o.channel === 'table'
        ? o.selfPickup
          ? 'A cozinha está preparando. Quando ficar pronto, avisamos aqui.'
          : `A cozinha está preparando. A gente leva na ${atTable(o)}.`
        : o.scheduledFor
          ? `Encomenda confirmada para ${whenTime(o.scheduledFor)}.`
          : `Previsão de ${o.etaMin} a ${o.etaMax} minutos.`,
  },
  ready: {
    icon: PackageCheck,
    tone: 'var(--cm-info)',
    title: 'Pedido pronto',
    text: (o) =>
      o.channel === 'table'
        ? o.selfPickup
          ? 'Quando estiver com ele, toque em "Já peguei".'
          : `O garçom já leva na ${atTable(o)}.`
        : o.channel === 'pickup'
          ? 'Já pode retirar na loja.'
          : 'Separado e esperando o entregador sair.',
  },
  dispatched: {
    icon: Bike,
    tone: 'var(--cm-brand-deep)',
    title: 'Saiu para entrega',
    text: (o) => (o.courier ? `${o.courier.name} está a caminho.` : 'Está a caminho.'),
  },
  completed: {
    icon: CircleCheckBig,
    tone: 'var(--cm-success)',
    title: 'Pedido concluído',
    text: (o) =>
      o.channel === 'pickup'
        ? 'Retirado. Bom apetite!'
        : o.channel === 'table'
          ? o.selfPickup
            ? 'Retirado. Bom apetite!'
            : 'Na mesa. Bom apetite!'
          : 'Entregue. Bom apetite!',
  },
  cancelled: {
    icon: XCircle,
    tone: 'var(--cm-danger)',
    title: 'Pedido cancelado',
    text: (o) => o.cancelReason ?? 'Este pedido foi cancelado.',
  },
};

const atTable = (o: Pick<PublicOrder, 'tableLabel'>) =>
  o.tableLabel ? `Mesa ${o.tableLabel}` : 'sua mesa';

/** Celular (o "phone" do cardápio) e celular baixo, como no public.css. */
const PHONE = '(max-width: 699px)';
const SHORT_PHONE = '(max-width: 699px) and (max-height: 760px)';
function useMedia(q: string) {
  return useSyncExternalStore(
    (cb) => {
      const m = window.matchMedia?.(q);
      m?.addEventListener?.('change', cb);
      return () => m?.removeEventListener?.('change', cb);
    },
    () => !!window.matchMedia?.(q).matches,
    () => false,
  );
}

/** Pedido já buscado antes de abrir a tela (vindo da confirmação): abre pronto, sem piscar. */
const warm = new Map<string, PublicOrder>();
export function prefetchOrder(token: string) {
  const base = `/store/orders/${encodeURIComponent(token)}`;
  void api<PublicOrder>(base)
    .then((o) => warm.set(base, o))
    .catch(() => undefined);
}

/**
 * Acompanhamento do pedido. Pelo link (/pedido/:token, sem conta) ou pelo histórico da conta
 * (/pedir/pedidos/:id, com o cookie do cliente).
 */
export function PublicOrderPage() {
  const { token = '', id = '' } = useParams();
  const navigate = useNavigate();
  const base = id
    ? `/store/account/orders/${encodeURIComponent(id)}`
    : `/store/orders/${encodeURIComponent(token)}`;
  const [o, setO] = useState<PublicOrder | null>(() => warm.get(base) ?? null);
  const [error, setError] = useState<string | null>(null);
  // Pedido da mesa cuja conta já foi paga: sai deste celular (não mostra mais o que foi pedido).
  const [ended, setEnded] = useState(false);
  // Link que não acha mais o pedido: para de perguntar (não adianta e gasta o limite do Wi-Fi).
  const [gone, setGone] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [picking, setPicking] = useState(false);
  // Celular: o resumo mostra 2 itens e "+ N itens" quando o pedido é grande (tudo numa tela só).
  const [allItems, setAllItems] = useState(false);
  const isPhone = useMedia(PHONE);
  const short = useMedia(SHORT_PHONE);

  const load = useCallback(async () => {
    try {
      setO(await api<PublicOrder>(base));
      setError(null);
    } catch (e) {
      if (isTableClosed(e)) {
        warm.delete(base);
        forgetOrders([token]);
        setO(null);
        setEnded(true);
        return;
      }
      const err = e as ApiError;
      if (err.status === 404) setGone(true);
      setError(
        err.status === 404
          ? 'Não encontramos este pedido. O link pode ter expirado.'
          : 'Sem conexão agora. Vamos tentar de novo sozinhos.',
      );
    }
  }, [base]);

  // Pedido concluído não muda mais: lê uma vez e para de atualizar sozinho.
  const finished = o?.step === 'completed';
  useEffect(() => {
    if (ended || gone) return;
    void load();
    if (finished) return;
    // Atualiza a cada 8 s e na hora em que o cliente volta para a aba.
    const id = window.setInterval(() => document.visibilityState === 'visible' && load(), 8_000);
    const onVis = () => document.visibilityState === 'visible' && load();
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [load, ended, gone, finished]);

  useEffect(() => {
    if (o) document.title = `Pedido #${o.number} · ${o.restaurant.name}`;
  }, [o]);

  // Ficou pronto com a página aberta: o celular vibra (o cliente pode estar olhando outra coisa).
  const step = o?.step;
  const lastStep = useRef(step);
  useEffect(() => {
    if (lastStep.current && lastStep.current !== step && step === 'ready') haptic('success');
    lastStep.current = step;
  }, [step]);

  async function pickedUp() {
    setPicking(true);
    try {
      await api(`${base}/picked-up`, { method: 'POST' });
      haptic('success');
    } catch (e) {
      window.alert((e as Error).message);
    } finally {
      await load();
      setPicking(false);
    }
  }

  async function cancel() {
    if (!window.confirm('Cancelar este pedido?')) return;
    setCancelling(true);
    try {
      await api(`${base}/cancel`, { method: 'POST' });
      await load();
    } catch (e) {
      window.alert((e as Error).message);
      await load();
    } finally {
      setCancelling(false);
    }
  }

  if (ended) return <TableBillEnded />;

  /*
   * Carregando: esqueleto num <main> com chave própria. Quando o pedido chega, o React monta a tela
   * do zero em vez de reaproveitar o esqueleto. Antes, o <div> do esqueleto (que pulsava a opacidade
   * entre 1 e 0,5 sem parar) virava o .track que embrulha a página inteira, passando de bloco para
   * grade no meio de uma animação acelerada; o Safari do iPhone deixava a animação presa e a tela
   * toda ficava mais fraca e mais forte, sem parar (os ~50% dos prints do David, 2026-11-23). No
   * computador o pedido costuma chegar antes de o esqueleto aparecer. O esqueleto também não mexe em
   * opacidade: só o brilho que passa (Bone).
   */
  if (!o)
    return error ? (
      <main key="erro" className="store store--center">
        <Store size={36} />
        <p>{error}</p>
        <Link to="/pedir">Ver o cardápio</Link>
      </main>
    ) : (
      <main key="carregando" className="store store--track" aria-busy="true">
        <TrackSkeleton />
      </main>
    );

  const hero = HERO[o.step];
  const Icon = hero.icon;
  const steps: { key: Step; label: string; hint?: string }[] = [
    { key: 'awaiting', label: 'Pedido enviado', hint: 'Aguardando a loja aceitar' },
    { key: 'accepted', label: 'Aceito e em preparo' },
    {
      key: 'ready',
      label: o.channel === 'pickup' ? 'Pronto para retirar' : 'Pronto',
    },
    ...(o.channel === 'delivery'
      ? [{ key: 'dispatched' as const, label: 'Saiu para entrega' }]
      : []),
    {
      key: 'completed',
      label:
        o.channel === 'pickup' || (o.channel === 'table' && o.selfPickup)
          ? 'Retirado'
          : o.channel === 'table'
            ? 'Na mesa'
            : 'Entregue',
    },
  ];
  const order: Step[] = steps.map((s) => s.key);
  const curIdx = o.step === 'cancelled' ? -1 : order.indexOf(o.step);
  const phone = o.restaurant.whatsapp?.replace(/\D/g, '');

  const live = o.step !== 'completed' && o.step !== 'cancelled';
  // Celular: 2 itens (1 no celular baixo) e "+ N itens"; abre todos com um toque.
  const keep = short ? 1 : 2;
  const fold = isPhone && !allItems && o.items.length > keep + 1;
  const shownItems = fold ? o.items.slice(0, keep) : o.items;

  /*
   * Celular: uma coluna (status, código, mapa, resumo, ações). Notebook (public.css): o status e o
   * mapa à esquerda e o resumo com as ações à direita, preso no topo, para caber sem rolar.
   */
  return (
    <main key="pedido" className="store store--track">
      <div className="track">
        <header className="track__top">
          <button
            type="button"
            className="track__back"
            aria-label="Voltar"
            title="Voltar"
            onClick={() =>
              // Veio de outra tela do cardápio: volta para ela; abriu pelo link: Meus pedidos.
              (window.history.state?.idx ?? 0) > 0 ? navigate(-1) : navigate('/pedir/pedidos')
            }
          >
            <ArrowLeft size={20} aria-hidden />
          </button>
          <Photo src={o.restaurant.logoUrl} alt={o.restaurant.name} w={320} />
          <strong>{o.restaurant.name}</strong>
          <Link to="/pedir">
            <UtensilsCrossed size={15} aria-hidden /> Cardápio
          </Link>
        </header>

        <div className="track__main">
          <section
            className="track__card track__status"
            style={{ ['--tone' as string]: hero.tone }}
          >
            {/*
              Desenhos com movimento, mas sem nada que some e aparece. O vapor que esmaecia e voltava
              (opacidade animada) fazia o Safari do iPhone esmaecer a TELA INTEIRA junto, sem parar
              (o topo e o Resumo também, ~50%): pedido do David, 2026-11-23. Agora o vapor sobe
              desenhando a linha, as rodas giram e o alfinete flutua, só com transform e traço
              (art.css). Atualizar os dados a cada 8 s não mexe em nada na tela. Nenhuma animação
              desta tela pode mexer em opacidade (PublicOrderPage.test.tsx confere).
            */}
            <div className="track__hero" aria-live="polite">
              {o.step === 'awaiting' ? (
                <OrdersArt live className="track__art" />
              ) : o.step === 'accepted' ? (
                <CookingArt live className="track__art" />
              ) : o.step === 'ready' ? (
                o.channel === 'pickup' ? (
                  <PickupArt live className="track__art" />
                ) : (
                  <BagArt live className="track__art" />
                )
              ) : o.step === 'dispatched' ? (
                <MotoboyArt ride className="track__art" />
              ) : o.step === 'completed' ? (
                <BagArt done live className="track__art" />
              ) : (
                <span className="track__badge">
                  <Icon size={28} />
                </span>
              )}
              <div className="track__head" key={o.step}>
                <span className="cm-hint">Pedido #{o.number}</span>
                <h1>
                  {o.step === 'ready' && o.channel === 'table' && o.selfPickup
                    ? 'Pronto! Busque no balcão'
                    : hero.title}
                </h1>
                <p>{hero.text(o)}</p>
              </div>
            </div>

            {o.step !== 'cancelled' && (
              <ol className="steps">
                {steps.map((s, i) => {
                  const state =
                    i < curIdx || o.step === 'completed'
                      ? 'done'
                      : i === curIdx
                        ? 'current'
                        : 'todo';
                  const at = o.timeline[s.key];
                  return (
                    <li
                      key={s.key}
                      className="step"
                      data-state={state}
                      style={{ ['--i' as string]: i }}
                    >
                      <span className="step__dot">{state === 'done' && <Check size={14} />}</span>
                      <span className="step__label">
                        {s.label}
                        {state === 'current' && s.hint && <small>{s.hint}</small>}
                      </span>
                      <span className="step__time">{at && state !== 'todo' ? time(at) : ''}</span>
                    </li>
                  );
                })}
              </ol>
            )}

            {o.canPickUp && (
              <button
                type="button"
                className="track__picked"
                onClick={() => void pickedUp()}
                disabled={picking}
              >
                <PackageCheck size={18} /> {picking ? 'Um instante…' : 'Já peguei'}
              </button>
            )}

            {live && (
              <p className="track__live" title="Esta página se atualiza sozinha">
                <span>Esta página se atualiza sozinha</span>
              </p>
            )}
          </section>

          {error && <p className="form-error">{error}</p>}

          {o.step === 'dispatched' && o.courier && (
            <CustomerLiveMap courier={o.courier} className="track__map" />
          )}
        </div>

        <div className="track__side">
          {o.step === 'dispatched' && o.courier?.code && <DeliveryCode code={o.courier.code} />}

          {o.online && (o.step !== 'cancelled' || o.online.status !== 'expired') && (
            <OnlineTrack online={o.online} base={base} onChange={load} />
          )}
          {o.pix && o.step !== 'cancelled' && (
            <PixTrack pix={o.pix} path={`${base}/pix-receipt`} onSent={load} />
          )}
          {o.pix && o.step === 'cancelled' && o.pix.status !== 'approved' && (
            <PixCancelled pix={o.pix} />
          )}

          <section className="track__card track__sum">
            <h2>Resumo</h2>
            <ul className="track__items">
              {shownItems.map((i, n) => {
                const body = (
                  <>
                    <Photo src={i.imageUrl} alt={i.name} className="track__photo" w={320} />
                    <span>{qtyLabel(i.quantity, i.unit)}</span>
                    <span>
                      {i.name}
                      {i.options.length > 0 && <small>{i.options.join(', ')}</small>}
                      {i.notes && <small>Obs.: {i.notes}</small>}
                    </span>
                    <span>{brl(i.total)}</span>
                  </>
                );
                // Toca no item e abre a tela dele no cardápio (pedir de novo, ver detalhes).
                return (
                  <li key={n}>
                    {i.productId ? (
                      <Link
                        to={`/pedir/produto/${i.productId}`}
                        className="track__item-link"
                        aria-label={`Ver ${i.name} no cardápio`}
                      >
                        {body}
                      </Link>
                    ) : (
                      body
                    )}
                  </li>
                );
              })}
            </ul>
            {fold && (
              <button type="button" className="track__more" onClick={() => setAllItems(true)}>
                + {o.items.length - keep} {o.items.length - keep === 1 ? 'item' : 'itens'}
              </button>
            )}
            <dl className="sum">
              <dt>Subtotal</dt>
              <dd>{brl(o.subtotal)}</dd>
              {o.channel === 'delivery' && (
                <>
                  <dt>Entrega</dt>
                  <dd>{Number(o.deliveryFee) ? brl(o.deliveryFee) : 'Grátis'}</dd>
                </>
              )}
              {Number(o.discount) > 0 && (
                <>
                  <dt>Desconto</dt>
                  <dd>− {brl(o.discount)}</dd>
                </>
              )}
              {Number(o.surcharge ?? 0) > 0 && (
                <>
                  <dt>{o.channel === 'table' ? 'Serviço' : 'Acréscimo'}</dt>
                  <dd>{brl(o.surcharge!)}</dd>
                </>
              )}
              <dt className="sum__total">Total</dt>
              <dd className="sum__total">{brl(o.total)}</dd>
            </dl>
            {o.loyalty && <OrderPoints p={o.loyalty} step={o.step} />}
            <div className="track__info">
              {o.paymentHint && (
                <div className="track__row">
                  <Wallet size={15} aria-hidden />
                  <span>
                    Pagamento: {PAYMENT_METHOD_LABELS[o.paymentHint]}
                    {o.changeFor && ` (troco para ${brl(o.changeFor)})`}
                    {o.paymentStatus === 'paid' && ' · pago'}
                  </span>
                </div>
              )}
              {o.deliveryAddress && (
                <div className="track__row">
                  <MapPin size={15} aria-hidden /> <span>{o.deliveryAddress}</span>
                </div>
              )}
              {o.channel === 'pickup' && (
                <div className="track__row">
                  <Store size={15} aria-hidden /> <span>Retirada na loja</span>
                </div>
              )}
              {o.channel === 'table' && (
                <div className="track__row">
                  <HandPlatter size={15} aria-hidden />
                  <span>
                    {atTable(o)}
                    {o.paymentStatus === 'paid'
                      ? ' · pago'
                      : o.pix
                        ? ' · Pix pelo app'
                        : ' · você paga no fim, com o garçom'}
                  </span>
                </div>
              )}
            </div>
          </section>

          <div className="track__actions">
            {/* Pedido da mesa: quem resolve é o garçom (sem conversa nem WhatsApp). */}
            {o.channel === 'table' ? null : o.restaurant.chat ? (
              <Link className="btn-line" to={`/pedir/conversa?pedido=${o.number}`}>
                <MessageCircle size={16} /> Falar com a loja
              </Link>
            ) : (
              phone && (
                <a
                  className="btn-line"
                  href={`https://wa.me/${phone.length <= 11 ? `55${phone}` : phone}?text=${encodeURIComponent(`Olá! Sobre o meu pedido #${o.number}`)}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  <MessageCircle size={16} /> Falar com a loja
                </a>
              )
            )}
            {o.canCancel && (
              <button className="btn-line btn-line--danger" onClick={cancel} disabled={cancelling}>
                <XCircle size={16} /> {cancelling ? 'Cancelando…' : 'Cancelar pedido'}
              </button>
            )}
            {/* Na mesa dá para pedir mais a qualquer hora (vai para a mesma conta). */}
            {(!live || o.channel === 'table') && (
              <Link className="btn-line" to="/pedir">
                {o.channel === 'table' ? 'Pedir mais' : 'Fazer outro pedido'}
              </Link>
            )}
          </div>
        </div>
      </div>
      {/* Esperando a comida: bom momento para sugerir o app (acompanha daqui na próxima vez). */}
      {o.channel !== 'table' && (
        <InstallHint name={o.restaurant.name} logoUrl={o.restaurant.logoUrl} delay={2500} />
      )}
    </main>
  );
}

/**
 * Esqueleto no formato da tela (topo, status com as etapas e resumo). Só o brilho que passa pelos
 * blocos (background), nada de opacidade: é a tela que o cliente deixa aberta na mão.
 */
function TrackSkeleton() {
  return (
    <div className="track track--sk">
      <p className="cm-sr-only" role="status">
        Carregando o pedido
      </p>
      <div className="track__top" aria-hidden>
        <Bone w={40} h={40} r="full" />
        <Bone w={44} h={44} r={10} />
        {/* O nome encolhe (como o nome da loja na tela pronta); a pílula do Cardápio, não. */}
        <Bone w={150} h={16} style={{ flex: '0 1 150px', minWidth: 40 }} />
        <Bone w={104} h={36} r="full" style={{ marginLeft: 'auto' }} />
      </div>
      <div className="track__card track__status" aria-hidden>
        <div className="track__hero">
          <Bone w={150} h={112} r={18} />
          <Bone w={90} h={12} style={{ marginTop: 10 }} />
          <Bone w={180} h={22} />
          <Bone w={220} h={14} />
        </div>
        <div className="track__sk-steps">
          {[0, 1, 2, 3].map((i) => (
            <div key={i}>
              <Bone w={26} h={26} r="full" />
              <Bone w={`${62 - i * 8}%`} h={14} />
            </div>
          ))}
        </div>
      </div>
      <div className="track__card track__sum" aria-hidden>
        <Bone w={84} h={16} />
        <div className="track__sk-row">
          <Bone w={44} h={44} r={10} />
          <Bone w="58%" h={14} />
        </div>
        <Bone w="100%" h={14} />
      </div>
    </div>
  );
}

/** Pedido cancelado que era pago por Pix: o que acontece com o dinheiro do cliente. */
function PixCancelled({ pix }: { pix: NonNullable<PublicOrder['pix']> }) {
  const r = pix.receipt;
  const value = r?.amount ? ` de ${brl(r.amount)}` : '';
  return (
    <section className="track__card track__pix">
      <h2>Pagamento por Pix</h2>
      {pix.status === 'refund_due' ? (
        <p className="pixpay__state">
          <Clock3 size={18} aria-hidden />
          <span>
            <strong>A loja vai devolver o seu Pix</strong>
            <small>
              O pedido foi cancelado com o comprovante enviado. A loja confere o Pix{value} e
              devolve para a sua conta.
            </small>
          </span>
        </p>
      ) : pix.status === 'refunded' ? (
        <p className="pixpay__state" data-tone="ok">
          <BadgeCheck size={18} aria-hidden />
          <span>
            <strong>Pix devolvido</strong>
            <small>A loja informou que devolveu o seu Pix{value}. Confira no app do banco.</small>
          </span>
        </p>
      ) : pix.status === 'rejected' && r ? (
        <p className="pixpay__state" data-tone="bad">
          <XCircle size={18} aria-hidden />
          <span>
            <strong>A loja não encontrou o seu Pix</strong>
            <small>{r.reason ? `Motivo: ${r.reason}. ` : ''}Se você pagou, fale com a loja.</small>
          </span>
        </p>
      ) : (
        <p className="pixpay__state">
          <Clock3 size={18} aria-hidden />
          <span>
            <strong>Pedido cancelado</strong>
            <small>Se você já fez o Pix, fale com a loja para receber de volta.</small>
          </span>
        </p>
      )}
    </section>
  );
}

/** Pagamento por Pix no acompanhamento: pagar, mandar o comprovante e ver o que a loja decidiu. */
function PixTrack({
  pix,
  path,
  onSent,
}: {
  pix: NonNullable<PublicOrder['pix']>;
  path: string;
  onSent(): Promise<void>;
}) {
  const [file, setFile] = useState<ReceiptFile | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Comprovante já enviado: "mandar outro" fica escondido até o cliente pedir.
  const [again, setAgain] = useState(false);

  async function send() {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      await sendReceipt(path, file);
      setFile(null);
      setAgain(false);
      await onSent();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const r = pix.receipt;
  const showPay = pix.canSend && (pix.status !== 'submitted' || again);
  return (
    <section className="track__card track__pix">
      <h2>Pagamento por Pix</h2>
      {pix.status === 'approved' ? (
        <p className="pixpay__state" data-tone="ok">
          <BadgeCheck size={18} aria-hidden />
          <span>
            <strong>Pix confirmado pela loja</strong>
            <small>O pagamento do pedido está certo. Bom apetite!</small>
          </span>
        </p>
      ) : pix.status === 'submitted' && r ? (
        <p className="pixpay__state">
          <Clock3 size={18} aria-hidden />
          <span>
            <strong>Comprovante enviado às {time(r.at)}</strong>
            <small>A loja está conferindo. Esta página avisa quando confirmar.</small>
          </span>
        </p>
      ) : pix.status === 'rejected' && r ? (
        <p className="pixpay__state" data-tone="bad">
          <XCircle size={18} aria-hidden />
          <span>
            <strong>A loja recusou o comprovante</strong>
            <small>
              {r.reason ? `Motivo: ${r.reason}. ` : ''}Confira o valor e mande outro, ou fale com a
              loja.
            </small>
          </span>
        </p>
      ) : null}
      {showPay && (
        <PixPay
          code={pix.code}
          amount={pix.amount}
          payee={
            pix.payee
              ? { name: pix.payee.name, keyType: pix.payee.keyType, keyLabel: pix.payee.key }
              : null
          }
          pending="A loja desligou o Pix pelo cardápio. Fale com a loja para pagar."
        >
          <ReceiptPicker value={file} onChange={setFile} disabled={busy} />
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <button
            type="button"
            className="cta pixpay__send"
            disabled={!file || busy}
            onClick={() => void send()}
          >
            {busy ? 'Enviando…' : 'Enviar comprovante'}
          </button>
        </PixPay>
      )}
      {pix.status === 'submitted' && pix.canSend && !again && (
        <button type="button" className="link pixpay__again" onClick={() => setAgain(true)}>
          Mandei o comprovante errado
        </button>
      )}
    </section>
  );
}

/**
 * A conta da mesa foi paga: o pedido sai do celular (quem pega o aparelho depois não vê o que foi
 * pedido). Quem quer guardar o histórico pede com a conta aberta.
 */
export function TableBillEnded() {
  return (
    <main className="store store--center order-ended" role="status">
      <span className="order-ended__icon" aria-hidden>
        <CircleCheckBig size={34} />
      </span>
      <h1>Conta paga. Obrigado pela visita!</h1>
      <p>O que foi pedido nesta conta da mesa não fica mais neste celular.</p>
      <Link to="/pedir">Ver o cardápio</Link>
    </main>
  );
}

/**
 * Pontos deste pedido no Resumo (0.281, David: "melhore os pontos nele"): quanto ele rende e
 * quando entra, o que já entrou, o que foi trocado, e o caminho para a tela Pontos. Pedido sem
 * conta mostra quanto teria rendido, para o cliente criar a conta da próxima vez.
 */
function OrderPoints({
  p,
  step,
}: {
  p: NonNullable<PublicOrder['loyalty']>;
  step: PublicOrder['step'];
}) {
  const unit = (n: number) =>
    p.mode === 'stamps' ? (n === 1 ? 'carimbo' : 'carimbos') : n === 1 ? 'ponto' : 'pontos';
  const done = p.earned > 0;
  const n = done ? p.earned : p.estimate;
  if (!n && !p.redeemed) return null;
  if (step === 'cancelled' && !p.redeemed) return null;
  const title = !p.account
    ? `Este pedido renderia ${n} ${unit(n)}`
    : done
      ? `Você ganhou ${n} ${unit(n)}!`
      : step === 'cancelled'
        ? 'Pedido cancelado'
        : `Este pedido rende ${n} ${unit(n)}`;
  const text = !p.account
    ? 'Crie sua conta para juntar pontos e trocar por recompensas nos próximos pedidos.'
    : done
      ? 'Já estão no seu saldo para trocar por recompensas.'
      : step === 'cancelled'
        ? `Os ${unit(2)} trocados voltam para o seu saldo.`
        : `Entram no seu saldo quando o pedido for ${step === 'completed' ? 'concluído' : 'entregue'}.`;
  return (
    <Link to={p.account ? '/pedir/fidelidade' : '/pedir/conta'} className="track__points">
      <span className="track__points-icon" aria-hidden>
        <Gift size={20} />
      </span>
      <span className="track__points-text">
        <strong>{title}</strong>
        <small>{text}</small>
        {p.redeemed > 0 && (
          <small>
            {p.redeemed} {unit(p.redeemed)} trocados por recompensa neste pedido.
          </small>
        )}
      </span>
      <ChevronRight size={18} aria-hidden />
    </Link>
  );
}
