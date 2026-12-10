import {
  canTransition,
  documentProblem,
  formatBRL,
  formatDocument,
  fromCents,
  normalizeDocument,
  PAYMENT_METHODS,
  type PaymentMethod,
  toCents,
} from '@comandou/shared';
import { DOCUMENT_KEYBOARD } from '../../lib/br-format';
import {
  Banknote,
  Check,
  ChevronDown,
  CircleAlert,
  CreditCard,
  Ellipsis,
  Gift,
  IdCard,
  Minus,
  NotebookPen,
  Plus,
  Printer,
  QrCode,
  Ticket,
  Users,
  X,
} from 'lucide-react';
import {
  type CSSProperties,
  type ReactNode,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Alert, Button, Modal, Select, TextField } from '../../design-system';
import { useCan, useModuleOn } from '../../app/auth';
import { api, ApiError } from '../../lib/api';
import { newIdempotencyKey } from '../../lib/idempotency';
import { CASH_ONLY, isOfflineResult, offlineEnabled, reachable } from '../../lib/offline';
import type { Order } from '../../lib/types';
import {
  cashSuggestions,
  centsOf,
  closeTotals,
  percentCents,
  percentFrom,
  percentOf,
  planPayments,
  resplitRows,
  type KeyedPayRow,
} from './close-math';
import { PAYMENT_METHOD_LABELS } from '../ui/format';
import { useOpenSessions } from './open-sessions';
import { perkQuote, SalePerks, type SalePerk } from '../orders/SalePerks';
import { printReceiptNow } from '../printing/ReceiptPreview';
import { FiadoForm } from './FiadoDialog';
import { CardNoteFields, cardPayload, useCardFields } from './CardNoteFields';
import './close-order.css';

const money = (cents: number) => formatBRL(cents);
/** Parte do desconto que já veio da recompensa ou do cupom do pedido (entrega grátis não conta). */
const perkCentsOf = (o: Order | null) =>
  o?.perk && !o.perk.freeDelivery ? toCents(o.perk.discount) : 0;
type Unit = 'brl' | 'pct';

/** R$ ou %: o mesmo botão duplo da taxa de serviço, do frete e do desconto. */
function UnitSwitch({
  label,
  value,
  disabled,
  onChange,
}: {
  label: string;
  value: Unit;
  disabled?: boolean;
  onChange(u: Unit): void;
}) {
  return (
    <span className="cb-unit" role="radiogroup" aria-label={label}>
      {(['brl', 'pct'] as const).map((u) => (
        <button
          key={u}
          type="button"
          role="radio"
          aria-checked={value === u}
          disabled={disabled}
          onClick={() => value !== u && onChange(u)}
        >
          {u === 'brl' ? 'R$' : '%'}
        </button>
      ))}
    </span>
  );
}

/** Taxa de serviço do salão e taxa de entrega da loja (uma busca por sessão do caixa). */
type BillDefaults = { serviceFeePercent: string | null; deliveryFee: string | null };
let defaultsCache: Promise<BillDefaults> | null = null;
function useBillDefaults(active: boolean) {
  const [d, setD] = useState<BillDefaults | null>(null);
  useEffect(() => {
    if (!active) return;
    let live = true;
    defaultsCache ??= Promise.all([
      api<{ serviceFeePercent?: string | null }>('/salon/settings').catch(() => null),
      api<{ deliveryFee?: string | null }>('/store/settings').catch(() => null),
    ]).then(([salon, store]) => ({
      serviceFeePercent: salon?.serviceFeePercent ?? null,
      deliveryFee: store?.deliveryFee ?? null,
    }));
    void defaultsCache.then((v) => live && setD(v));
    // Configuração pode mudar: a próxima conta aberta busca de novo.
    const t = window.setTimeout(() => (defaultsCache = null), 60_000);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [active]);
  return d;
}

const input = (cents: number) => (cents / 100).toFixed(2).replace('.', ',');

/** Linha de pagamento com chave própria; `done` = confirmada numa tentativa que parou no meio. */
type Row = KeyedPayRow;

const newRow = (method: Row['method'], cents: number): Row => ({
  method,
  amount: input(cents),
  key: newIdempotencyKey(),
});

/** As formas em botões (um toque), na ordem do dia a dia do caixa. */
const METHODS: PaymentMethod[] = ['cash', 'pix', 'credit', 'debit', 'voucher', 'other'];
const METHOD_ICON: Record<PaymentMethod, ReactNode> = {
  cash: <Banknote size={18} aria-hidden />,
  pix: <QrCode size={18} aria-hidden />,
  credit: <CreditCard size={18} aria-hidden />,
  debit: <CreditCard size={18} aria-hidden />,
  voucher: <Ticket size={18} aria-hidden />,
  other: <Ellipsis size={18} aria-hidden />,
};
const METHOD_SHORT: Partial<Record<PaymentMethod, string>> = {
  cash: 'Dinheiro',
  pix: 'Pix',
  credit: 'Crédito',
  debit: 'Débito',
  voucher: 'Vale',
  other: 'Outro',
};

/** O que aconteceu ao fechar, para a janela do pedido mostrar (sem aviso flutuante). */
export interface CloseNote {
  text: string;
  tone: 'success' | 'warning';
}

/**
 * "Fechar conta" dentro da própria janela do pedido (pedido do David, 01/12: "não dá pra ser
 * tudo na mesma aba?"). Antes era um segundo painel por cima do pedido; agora a janela mostra, na
 * coluna do dinheiro, a **Conta** (subtotal, taxa de serviço, frete, desconto, total) e o
 * **Pagamento** (receber agora ou deixar a receber, dividir por pessoa, a forma em botões, o valor
 * com atalhos de nota e o CPF na nota), e o rodapé tem um botão só para fechar, com a situação
 * do pagamento ao lado (valor certo, falta, troco).
 *
 * `form` vai no corpo da janela; `actions` vai no rodapé. Nada aparece como pago até o servidor
 * confirmar cada linha. As regras do servidor continuam valendo: desconto alto e "a receber"
 * exigem o gerente, e o pedido só é concluído quando o saldo zera (ou fica a receber, com motivo).
 */
/** Forma escolhida no Fechar conta, para o topo do pedido acompanhar (0.323). */
export interface BillChoice {
  when: 'now' | 'later' | 'fiado';
  methods: Row['method'][];
}

export function useCloseBill({
  order,
  active,
  onDone,
  onCancel,
}: {
  order: Order | null;
  /** A conta está à vista (a janela mostra o formulário): carrega os caixas e começa do zero. */
  active: boolean;
  onDone(o: Order, note: CloseNote): void;
  /** Aberta por um botão (pedido em análise, "Receber agora" da entrega): "Agora não" fecha. */
  onCancel?: () => void;
}): {
  form: ReactNode;
  actions: ReactNode;
  /** O que está escolhido agora na conta (0.323): o topo do pedido mostra "Vai pagar com" junto. */
  choice: BillChoice | null;
} {
  const canAdjustRole = useCan('orders:manage');
  const canBigDiscount = useCan('orders:discount');
  const canReceivable = useCan('orders:cancel');
  const { sessions, sessionId, choose } = useOpenSessions(active);
  /** Bandeira e autorização do cartão para a nota (estado que exige ou o dono pediu). */
  const cardRule = useCardFields(active);
  const uid = useId();

  /** Pedido mais novo que a própria conta recebeu do servidor (pagamento ou ajuste aceito). */
  const [fresh, setFresh] = useState<Order | null>(null);
  // O mais novo entre o que veio em tempo real e o que o servidor devolveu: o saldo já desconta
  // as linhas confirmadas, mesmo antes do tempo real chegar.
  const live = order && fresh && fresh.version > order.version ? fresh : order;
  const subtotal = toCents(live?.subtotal ?? '0');
  const paid = toCents(live?.paidAmount ?? '0');
  const base0 = subtotal - toCents(live?.discount ?? '0');
  const [feePct, setFeePct] = useState('0');
  /** Taxa de serviço e frete em % ou em R$ (0.313, pedido do David), como o desconto. */
  const [feeMode, setFeeMode] = useState<Unit>('pct');
  const [freight, setFreight] = useState('0,00');
  const [freightMode, setFreightMode] = useState<Unit>('brl');
  const [discMode, setDiscMode] = useState<'brl' | 'pct'>('brl');
  const [disc, setDisc] = useState('0,00');
  /** Receber agora, deixar a receber ou vender fiado (0.321: o fiado saiu da barra e veio para cá). */
  const [when, setWhen] = useState<'now' | 'later' | 'fiado'>('now');
  /** O fiado está sendo gravado (o formulário do fiado avisa). */
  const [fiadoBusy, setFiadoBusy] = useState(false);
  const [rows, setRows] = useState<Row[]>([]);
  const [split, setSplit] = useState(1);
  const [taxDoc, setTaxDoc] = useState('');
  /** CPF na nota aberto (fica fechado até o cliente pedir, para a conta caber sem rolar). */
  const [docOpen, setDocOpen] = useState(false);
  const [reason, setReason] = useState('');
  /**
   * Recompensa ou cupom do cliente escolhido agora (01/12, pedido do David: o desconto ligado aos
   * pontos e cupons do cliente na hora de fechar). Só vale quando a conta fecha: o ajuste leva o
   * id e o servidor confere de novo, tira os pontos e marca o cupom.
   */
  const [perk, setPerk] = useState<SalePerk | null>(null);
  const [perkOpen, setPerkOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Retirada não tem taxa de serviço nem frete (o servidor também zera os dois).
  const pickup = order?.channel === 'pickup';
  // Conta já fechada uma vez (fiado, a receber) ou pedido de aplicativo: valores não mudam aqui
  // (a API barra o ajuste); só se recebe o que falta.
  const frozen = !!order && (!!order.fiadoAt || !!order.receivableAt || order.source === 'app');
  const canAdjust = canAdjustRole && !frozen;
  /** O caixa mexeu nos valores das linhas: o total mudar não reescreve o que ele digitou. */
  const typed = useRef(false);

  // Cada vez que a conta aparece, começa do pedido como está agora.
  useEffect(() => {
    if (!active || !order) return;
    setFeePct(pickup ? '0' : percentFrom(toCents(order.surcharge), base0));
    setFeeMode('pct');
    setFreight(pickup ? '0,00' : input(toCents(order.deliveryFee)));
    setFreightMode('brl');
    setDiscMode('brl');
    // O campo é o desconto da equipe: a parte da recompensa/cupom já usado aparece numa linha à parte.
    setDisc(input(Math.max(toCents(order.discount) - perkCentsOf(order), 0)));
    setPerk(null);
    setPerkOpen(false);
    setWhen('now');
    setFiadoBusy(false);
    setFresh(null);
    setRows([newRow(order.paymentHint ?? 'cash', Math.max(toCents(order.balance), 0))]);
    setSplit(1);
    setTaxDoc('');
    setDocOpen(false);
    setReason('');
    setError(null);
    typed.current = false;
    // Só ao abrir: o pedido em tempo real não apaga o que está sendo digitado.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, order?.id]);

  // Valores já configurados nas outras telas (0.313): a taxa de serviço do salão entra na conta
  // da mesa e a taxa de entrega da loja na entrega, quando o pedido chegou sem elas.
  const defaults = useBillDefaults(active);
  const seeded = useRef<string | null>(null);
  useEffect(() => {
    if (!active || !order || !defaults || seeded.current === order.id || frozen) return;
    seeded.current = order.id;
    const fee = Number(defaults.serviceFeePercent ?? 0);
    if (order.channel === 'table' && !order.tabId && toCents(order.surcharge) === 0 && fee > 0)
      setFeePct(String(fee).replace('.', ','));
    const ship = toCents(defaults.deliveryFee ?? '0');
    if (order.channel === 'delivery' && toCents(order.deliveryFee) === 0 && ship > 0)
      setFreight(input(ship));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, order?.id, defaults]);
  useEffect(() => {
    if (!active) seeded.current = null;
  }, [active]);

  const feeIn = feeMode === 'pct' ? percentOf(feePct) : centsOf(feePct);
  const pct = pickup ? 0 : feeMode === 'pct' ? feeIn : 0;
  const freightIn = freightMode === 'brl' ? centsOf(freight) : percentOf(freight);
  const typedFreight = pickup
    ? 0
    : freightIn === null
      ? null
      : freightMode === 'brl'
        ? freightIn
        : percentCents(subtotal, freightIn);
  const discRaw = discMode === 'brl' ? centsOf(disc) : percentOf(disc);
  /** Desconto que a equipe digitou (sem a recompensa ou o cupom). */
  const staffC =
    discRaw === null ? null : discMode === 'brl' ? discRaw : percentCents(subtotal, discRaw);
  // Recompensa/cupom: o já usado no pedido e o escolhido agora (mesma conta do servidor).
  const existingPerk = perkCentsOf(live);
  const unitByProduct = new Map<string, number>();
  for (const i of live?.items ?? []) {
    if (i.status === 'cancelled' || !i.productId) continue;
    const base = toCents(i.unitPrice) - i.options.reduce((n, op) => n + toCents(op.priceDelta), 0);
    const one = Math.min(base, Math.round(base * Number(i.quantity)));
    unitByProduct.set(i.productId, Math.max(one, unitByProduct.get(i.productId) ?? 0));
  }
  const perkInfo = perkQuote(perk, {
    channel: live?.channel ?? 'counter',
    subtotalCents: subtotal,
    feeCents: typedFreight ?? 0,
    unitByProduct,
  });
  const perkOk = !!perk && !perkInfo.problem;
  const freeDelivery = perkOk && perkInfo.freeDelivery;
  const newPerk = perkOk && !perkInfo.freeDelivery ? perkInfo.discountCents : 0;
  const freightC = freeDelivery ? 0 : typedFreight;
  /** Desconto do pedido: o da equipe mais a recompensa/cupom. */
  const discountC = staffC === null ? null : staffC + existingPerk + newPerk;
  const loyaltyOn = useModuleOn('loyalty');
  const canPerks =
    loyaltyOn && canAdjust && !!live?.customerId && !live?.perk && live?.channel !== undefined;
  const surchargeC =
    pct === null || feeIn === null || discountC === null
      ? null
      : pickup
        ? 0
        : feeMode === 'brl'
          ? feeIn
          : // Mantém o centavo já cobrado quando o percentual não mudou (ex.: 10% arredondado).
            feePct === percentFrom(toCents(live?.surcharge ?? '0'), base0) &&
              discountC === toCents(live?.discount ?? '0')
            ? toCents(live?.surcharge ?? '0')
            : percentCents(subtotal - discountC, pct);
  const valid =
    pct !== null &&
    feeIn !== null &&
    freightC !== null &&
    discountC !== null &&
    surchargeC !== null &&
    discountC <= subtotal;
  const totals = closeTotals({
    subtotal,
    paid,
    discount: discountC ?? 0,
    surcharge: surchargeC ?? 0,
    deliveryFee: freightC ?? 0,
  });
  const changedValues =
    !!live &&
    valid &&
    (perkOk ||
      totals.discount !== toCents(live.discount) ||
      totals.surcharge !== toCents(live.surcharge) ||
      totals.deliveryFee !== toCents(live.deliveryFee));
  // Mesma regra do servidor (OrdersService.adjust): acima de 10% de desconto, só o gerente.
  // Só a parte da equipe conta (a recompensa e o cupom vêm do programa da loja).
  const discountPct = subtotal > 0 ? ((staffC ?? 0) * 100) / subtotal : 0;
  const bigDiscount =
    !canBigDiscount &&
    discountPct > 10 &&
    (staffC ?? 0) !== toCents(live?.discount ?? '0') - existingPerk;

  // Total mudou e o caixa ainda não mexeu nas linhas: refaz a divisão sobre o novo saldo
  // (o que já foi recebido fica; linha com valor novo ganha chave nova). Durante o envio espera:
  // as linhas que estão indo ao servidor não podem mudar no meio.
  useEffect(() => {
    if (!active || busy || typed.current || !valid) return;
    setRows((cur) => resplitRows(cur, totals.balance, Math.max(split, 1), newIdempotencyKey));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [totals.balance, active, busy]);

  const plan = useMemo(() => planPayments(rows, totals.balance), [rows, totals.balance]);
  const perPerson = split > 1 ? Math.ceil(Math.max(totals.balance, 0) / split) : null;

  // CPF ou CNPJ sem pontuação; o CNPJ novo (desde 07/2026) pode ter letras.
  const taxId = normalizeDocument(taxDoc);
  const taxError = documentProblem(taxId);

  // "A receber" só fecha o pedido: precisa poder concluir (pronto, fora da rua) e do gerente.
  const canComplete =
    !!order &&
    order.status !== 'dispatched' &&
    canTransition(order.status, 'completed', order.channel);
  // Pedido já concluído (a receber) só recebe: não tem "deixar a receber" de novo.
  // Fiado já é conta para depois: também não oferece "deixar a receber".
  // Entrega ainda na rua: quem não paga agora paga ao entregador (acerto na volta), sem a receber.
  const deliveryOpen = !!order && order.channel === 'delivery' && order.status !== 'completed';
  const offerLater =
    !!order && canReceivable && order.status !== 'completed' && !order.fiadoAt && !deliveryOpen;
  // Fiado (0.321): mesma regra que tinha na barra do pedido (gerente, pedido da loja, com saldo).
  const offerFiado =
    !!order &&
    canReceivable &&
    order.source !== 'app' &&
    order.status !== 'cancelled' &&
    toCents(order.balance) > 0;
  const laterBlocked = !canComplete ? 'Fica disponível quando o pedido estiver pronto.' : null;

  /**
   * Taxa, frete ou desconto mudou: o total é outro, então os valores dos pagamentos voltam a
   * seguir o saldo novo. Sem isso, o dinheiro digitado sobre o total antigo virava "troco"
   * (ex.: R$ 2,00 de desconto aparecendo como R$ 2,00 de troco no comprovante).
   */
  function adjust(set: (v: string) => void, v: string) {
    typed.current = false;
    set(v);
  }
  function setRow(i: number, patch: Partial<Row>) {
    if ('amount' in patch) typed.current = true;
    setRows((cur) => cur.map((r, k) => (k === i ? { ...r, ...patch } : r)));
  }
  function addRow() {
    typed.current = true;
    setRows((cur) => [...cur, newRow('pix', plan.missing)]);
  }
  function removeRow(i: number) {
    typed.current = true;
    setRows((cur) => (cur.length > 1 ? cur.filter((_, k) => k !== i) : cur));
    setSplit((s) => (s > 1 ? s - 1 : s));
  }
  function changeSplit(n: number) {
    const next = Math.min(Math.max(n, 1), 20);
    setSplit(next);
    typed.current = false;
    setRows((cur) => resplitRows(cur, totals.balance, next, newIdempotencyKey));
  }

  const nowReady =
    when === 'now' &&
    !plan.invalid &&
    plan.excess === 0 &&
    plan.missing === 0 &&
    !!sessionId &&
    totals.balance >= 0;
  const laterReady = when === 'later' && !laterBlocked && reason.trim().length >= 3;
  const ready =
    !!order &&
    valid &&
    !bigDiscount &&
    !(perk && perkInfo.problem) &&
    !taxError &&
    !busy &&
    (nowReady || laterReady || (totals.balance === 0 && canComplete));

  /** Grava taxa/acréscimo, frete, desconto e a recompensa/cupom digitados na conta. */
  async function saveAdjustments(): Promise<Order> {
    const current = await api<Order>(`/orders/${order!.id}/adjustments`, {
      method: 'PATCH',
      json: {
        discount: fromCents(totals.discount),
        surcharge: fromCents(totals.surcharge),
        deliveryFee: fromCents(totals.deliveryFee),
        rewardId: perkOk && perk?.kind === 'reward' ? perk.reward.id : undefined,
        couponCode: perkOk && perk?.kind === 'coupon' ? perk.coupon.code : undefined,
        reason: 'Ajuste no fechamento da conta',
      },
    });
    setFresh(current);
    // Gravada a recompensa/cupom, ela já vem no pedido (não conta duas vezes).
    if (perkOk) setPerk(null);
    return current;
  }

  /** Antes de vender fiado: confere e grava os ajustes da conta (o fiado fica com o total novo). */
  async function prepareFiado(): Promise<Order> {
    if (!valid || bigDiscount || (perk && perkInfo.problem) || totals.balance <= 0)
      throw new Error('Confira os valores da conta antes de vender fiado.');
    if (offlineEnabled() && !reachable())
      throw new Error('Sem internet: o fiado precisa da conexão.');
    return changedValues ? saveAdjustments() : order!;
  }

  async function finish(print = false) {
    if (!order || !valid) return;
    // Sem internet (modo offline): dinheiro vai para a fila; o resto precisa da conexão. Confere
    // antes de mandar qualquer parte, para não ficar metade recebida.
    if (offlineEnabled() && !reachable()) {
      if (changedValues) {
        setError('Sem internet: desconto, acréscimo e taxa de entrega só mudam com a conexão.');
        return;
      }
      if (
        when === 'now' &&
        rows.some((r, i) => !r.done && (plan.applied[i] ?? 0) > 0 && r.method !== 'cash')
      ) {
        setError(CASH_ONLY);
        return;
      }
    }
    setBusy(true);
    setError(null);
    let current: Order = order;
    try {
      if (changedValues) {
        current = await saveAdjustments();
        if (toCents(current.balance) !== totals.balance) {
          setError(
            'O pedido mudou enquanto a conta era fechada. Confira os valores e tente de novo.',
          );
          return;
        }
      }
      if (when === 'now' && totals.balance > 0) {
        // O saldo já desconta as linhas confirmadas antes; só as que faltam abatem dele.
        let left = totals.balance;
        for (let i = 0; i < rows.length; i++) {
          const r = rows[i]!;
          const amount = plan.applied[i] ?? 0;
          if (r.done || amount <= 0) continue;
          const tendered = plan.tendered[i];
          const res = await api<{ order?: Order }>(`/orders/${order.id}/payments`, {
            method: 'POST',
            headers: { 'Idempotency-Key': r.key },
            json: {
              cashSessionId: sessionId,
              method: r.method,
              amount: fromCents(amount),
              tendered: tendered ? fromCents(tendered) : undefined,
              taxDocument: taxId || undefined,
              ...cardPayload(r, cardRule),
            },
          });
          left -= amount;
          if (res?.order) setFresh(res.order);
          setRows((cur) => cur.map((x) => (x.key === r.key ? { ...x, done: true } : x)));
        }
        if (left > 0) {
          setError(`Ainda falta receber ${money(left)}. Confira os valores e tente de novo.`);
          return;
        }
      }
      current = await api<Order>(`/orders/${order.id}`);
      // Conta paga e pedido pronto no salão/balcão: fecha de vez. Entrega segue para despacho.
      const complete =
        when === 'later' ||
        (canComplete && order.channel !== 'delivery' && toCents(current.balance) === 0);
      if (complete) {
        const done = await api<Order>(`/orders/${order.id}/status`, {
          method: 'POST',
          json: {
            to: 'completed',
            expectedVersion: current.version,
            reason: when === 'later' ? reason.trim() : undefined,
            receivable: when === 'later' || undefined,
          },
        });
        // Sem internet a resposta é provisória: o pedido da tela só muda de situação.
        current = isOfflineResult(done) ? { ...current, status: 'completed' } : done;
      }
      // Fechar a conta já conclui: sem o clique a mais em "Concluir". A janela do pedido mostra o
      // resultado (com o troco) no lugar da conta. "Fechar e imprimir" imprime o comprovante
      // direto (app de impressão ou impressora do navegador), sem prévia, já com tudo gravado.
      const troco = when === 'now' ? plan.change : 0;
      const note: CloseNote = {
        text:
          when === 'later'
            ? 'Pedido concluído a receber'
            : troco > 0
              ? `Conta fechada. Troco: ${money(troco)}`
              : 'Conta fechada',
        tone: 'success',
      };
      if (print) {
        try {
          const where = await printReceiptNow({ kind: 'order', id: order.id });
          if (where === 'agent') note.text += ' · comprovante enviado para a impressora do caixa';
        } catch (e) {
          note.text += ` · o comprovante não imprimiu: ${(e as Error).message}`;
          note.tone = 'warning';
        }
      }
      onDone(current, note);
    } catch (e) {
      setError(
        e instanceof ApiError && e.status === 0 && !offlineEnabled()
          ? 'Sem conexão. O que não apareceu como pago NÃO foi confirmado. Tente de novo: não haverá cobrança duplicada.'
          : (e as Error).message,
      );
    } finally {
      setBusy(false);
    }
  }

  if (!active || !order) return { form: null, actions: null, choice: null };

  // Mesa: taxa de serviço; balcão e entrega: acréscimo (o antigo "Desconto / Acréscimo" da barra
  // do pedido agora é só esta linha e a do desconto, 0.321).
  const feeLabel = order.channel === 'table' ? 'Taxa de serviço' : 'Acréscimo';
  const nItems = order.items.filter((i) => i.status !== 'cancelled').length;
  const ids = {
    sum: `${uid}-sum`,
    pay: `${uid}-pay`,
    fee: `${uid}-fee`,
    freight: `${uid}-freight`,
    disc: `${uid}-disc`,
    amount: `${uid}-amount`,
    split: `${uid}-split`,
    fiado: `${uid}-fiado`,
  };
  const single = rows.length === 1 && !rows[0]!.done && split === 1;
  const only = rows[0];
  const quick =
    single && only?.method === 'cash' && totals.balance > 0 ? cashSuggestions(totals.balance) : [];
  const due = Math.max(totals.balance, 0);
  const noCash = sessions !== null && sessions.length === 0;

  const status: { tone: 'success' | 'warning' | 'danger' | 'neutral'; text: string } =
    when === 'fiado'
      ? { tone: 'warning', text: `Fica devendo ${money(due)}` }
      : when === 'later'
        ? { tone: 'warning', text: `Fica a receber ${money(due)}` }
        : noCash
          ? { tone: 'danger', text: 'Nenhum caixa aberto' }
          : plan.invalid
            ? { tone: 'danger', text: 'Confira os valores' }
            : plan.excess > 0
              ? { tone: 'danger', text: `Passou ${money(plan.excess)} do total` }
              : plan.missing > 0
                ? { tone: 'danger', text: `Falta ${money(plan.missing)}` }
                : plan.change > 0
                  ? { tone: 'warning', text: `Troco ${money(plan.change)}` }
                  : { tone: 'success', text: due > 0 ? 'Valor certo' : 'Nada a receber' };

  const form = (
    <div className="cb">
      <section className="cb-card" aria-labelledby={ids.sum}>
        <header className="cb-card__head">
          <h3 id={ids.sum} className="cb-card__title">
            Conta
          </h3>
          <span className="cb-card__sub">
            {nItems} {nItems === 1 ? 'item' : 'itens'}
          </span>
          {onCancel && (
            <button type="button" className="cb-link" disabled={busy} onClick={onCancel}>
              Agora não
            </button>
          )}
        </header>
        {/* Conta em extrato (01/12, pedido do David: "bem encaixado e identado"): nome à
            esquerda, o campo no meio e o valor à direita, com os campos e os valores alinhados
            na mesma coluna (subgrade); o total embaixo da linha fina. */}
        <div className="cb-ledger">
          <div className="cb-ledger__row">
            <span className="cb-ledger__label">Subtotal</span>
            <span className="cb-ledger__val">{money(subtotal)}</span>
          </div>
          {!pickup && (
            <>
              <div className="cb-ledger__row">
                <label className="cb-ledger__label" htmlFor={ids.fee}>
                  {feeLabel}
                </label>
                <span className="cb-ledger__ctl">
                  <UnitSwitch
                    label={`${feeLabel} em`}
                    value={feeMode}
                    disabled={!canAdjust || busy}
                    onChange={(u) => {
                      const c = surchargeC ?? 0;
                      typed.current = false;
                      setFeeMode(u);
                      setFeePct(
                        u === 'brl' ? input(c) : percentFrom(c, subtotal - (discountC ?? 0)),
                      );
                    }}
                  />
                  <span className="cb-in cb-in--disc" data-invalid={feeIn === null || undefined}>
                    <input
                      id={ids.fee}
                      inputMode="decimal"
                      value={feePct}
                      disabled={!canAdjust || busy}
                      aria-invalid={feeIn === null || undefined}
                      onChange={(e) => adjust(setFeePct, e.target.value)}
                    />
                  </span>
                </span>
                <span className="cb-ledger__val">
                  {totals.surcharge > 0 ? `+ ${money(totals.surcharge)}` : money(0)}
                </span>
              </div>
              <div className="cb-ledger__row">
                <label className="cb-ledger__label" htmlFor={ids.freight}>
                  Frete
                </label>
                <span className="cb-ledger__ctl">
                  <UnitSwitch
                    label="Frete em"
                    value={freightMode}
                    disabled={!canAdjust || busy || freeDelivery}
                    onChange={(u) => {
                      const c = freightC ?? 0;
                      typed.current = false;
                      setFreightMode(u);
                      setFreight(u === 'brl' ? input(c) : percentFrom(c, subtotal));
                    }}
                  />
                  <span className="cb-in cb-in--disc" data-invalid={freightC === null || undefined}>
                    <input
                      id={ids.freight}
                      inputMode="decimal"
                      value={freeDelivery ? (freightMode === 'brl' ? '0,00' : '0') : freight}
                      disabled={!canAdjust || busy || freeDelivery}
                      aria-invalid={freightC === null || undefined}
                      onChange={(e) => adjust(setFreight, e.target.value)}
                    />
                  </span>
                </span>
                <span className="cb-ledger__val">
                  {totals.deliveryFee > 0 ? `+ ${money(totals.deliveryFee)}` : money(0)}
                </span>
              </div>
            </>
          )}
          <div className="cb-ledger__row">
            <label className="cb-ledger__label" htmlFor={ids.disc}>
              Desconto
            </label>
            <span className="cb-ledger__ctl">
              <UnitSwitch
                label="Desconto em"
                value={discMode}
                disabled={!canAdjust || busy}
                onChange={(u) => {
                  const c = staffC ?? 0;
                  typed.current = false;
                  setDiscMode(u);
                  setDisc(u === 'brl' ? input(c) : percentFrom(c, subtotal));
                }}
              />
              <span
                className="cb-in cb-in--disc"
                data-invalid={
                  discountC === null || (discountC ?? 0) > subtotal || bigDiscount || undefined
                }
              >
                <input
                  id={ids.disc}
                  inputMode="decimal"
                  value={disc}
                  disabled={!canAdjust || busy}
                  aria-invalid={
                    discountC === null || (discountC ?? 0) > subtotal || bigDiscount || undefined
                  }
                  onChange={(e) => adjust(setDisc, e.target.value)}
                />
              </span>
            </span>
            <span className="cb-ledger__val" data-good={totals.discount > 0 || undefined}>
              {totals.discount > 0 ? `− ${money(totals.discount)}` : money(0)}
            </span>
          </div>
          {live?.perk ? (
            <div className="cb-ledger__row cb-ledger__row--perk">
              <span className="cb-ledger__label cb-perk__name">
                <Gift size={14} aria-hidden /> {live.perk.name}
              </span>
              <span className="cb-ledger__val" data-good>
                {live.perk.freeDelivery ? 'Entrega grátis' : `− ${money(existingPerk)}`}
              </span>
            </div>
          ) : perk ? (
            <div className="cb-ledger__row cb-ledger__row--perk">
              <span className="cb-ledger__label cb-perk__name">
                <Gift size={14} aria-hidden />{' '}
                {perk.kind === 'reward' ? perk.reward.name : `Cupom ${perk.coupon.code}`}
              </span>
              <button
                type="button"
                className="cb-perk__x"
                disabled={busy}
                onClick={() => {
                  typed.current = false;
                  setPerk(null);
                }}
              >
                Tirar
              </button>
              <span className="cb-ledger__val" data-good={perkOk || undefined}>
                {!perkOk ? '—' : freeDelivery ? 'Entrega grátis' : `− ${money(newPerk)}`}
              </span>
            </div>
          ) : (
            canPerks && (
              <div className="cb-ledger__row cb-ledger__row--perk">
                <button
                  type="button"
                  className="cb-perk__open"
                  disabled={busy}
                  onClick={() => setPerkOpen(true)}
                >
                  <Gift size={14} aria-hidden /> Pontos e cupons do cliente
                </button>
              </div>
            )
          )}
          {paid > 0 && (
            <div className="cb-ledger__row">
              <span className="cb-ledger__label">Já pago</span>
              <span className="cb-ledger__val" data-good>
                − {money(paid)}
              </span>
            </div>
          )}
          <div className="cb-ledger__row cb-ledger__row--total">
            <span className="cb-ledger__label">{paid > 0 ? 'Falta receber' : 'Total'}</span>
            <span className="cb-ledger__val">{money(due)}</span>
          </div>
        </div>
        {perk && perkInfo.problem && <Alert tone="warning">{perkInfo.problem}</Alert>}
        {canPerks && live?.customerId && (
          <Modal
            open={perkOpen}
            onClose={() => setPerkOpen(false)}
            title={`Pontos e cupons${live.customerName ? ` · ${live.customerName}` : ''}`}
          >
            <SalePerks
              customer={{
                id: live.customerId,
                name: live.customerName ?? '',
                phone: live.customerPhone ?? '',
              }}
              onCustomer={() => undefined}
              perk={perk}
              onPerk={(p) => {
                typed.current = false;
                setPerk(p);
                if (p) setPerkOpen(false);
              }}
            />
          </Modal>
        )}
        {pickup && <p className="cb-hint">Retirada no balcão: sem taxa de serviço e sem frete.</p>}
        {deliveryOpen && (
          <p className="cb-hint">
            Entrega: receba aqui se o cliente já pagou (ex.: Pix). Se ele paga na porta, o
            entregador recebe e acerta quando voltar.
          </p>
        )}
        {frozen && (
          <p className="cb-hint">
            {order.source === 'app'
              ? 'Pedido de aplicativo: os valores vêm do aplicativo.'
              : 'Conta já fechada uma vez: os valores não mudam, só se recebe o que falta.'}
          </p>
        )}
        {!canAdjustRole && !frozen && (
          <p className="cb-hint">
            Taxa, frete e desconto só podem ser mudados pelo caixa ou gerente.
          </p>
        )}
        {(discountC ?? 0) > subtotal && <Alert tone="danger">Desconto maior que os itens.</Alert>}
        {bigDiscount && <Alert tone="danger">Desconto acima de 10% só o gerente aplica.</Alert>}
        {totals.balance < 0 && (
          <Alert tone="danger">O novo total fica abaixo do que já foi pago.</Alert>
        )}
      </section>

      <section className="cb-card" aria-labelledby={ids.pay}>
        <header className="cb-card__head">
          <h3 id={ids.pay} className="cb-card__title">
            Pagamento
          </h3>
          {when === 'now' && due > 0 && (
            <div className="cb-split" role="group" aria-labelledby={ids.split}>
              <span id={ids.split} className="cb-split__label">
                <Users size={15} aria-hidden /> Dividir
              </span>
              <span className="cb-stepper">
                <button
                  type="button"
                  aria-label="Menos uma pessoa"
                  disabled={split <= 1 || busy}
                  onClick={() => changeSplit(split - 1)}
                >
                  <Minus size={15} aria-hidden />
                </button>
                <input
                  aria-label="Pessoas"
                  inputMode="numeric"
                  value={split}
                  disabled={busy}
                  onChange={(e) => changeSplit(Number(e.target.value.replace(/\D/g, '')) || 1)}
                />
                <button
                  type="button"
                  aria-label="Mais uma pessoa"
                  disabled={split >= 20 || busy}
                  onClick={() => changeSplit(split + 1)}
                >
                  <Plus size={15} aria-hidden />
                </button>
              </span>
            </div>
          )}
        </header>

        {(offerLater || offerFiado) && (
          <div
            className="cb-when"
            role="radiogroup"
            aria-label="Quando recebe"
            style={{ '--n': 1 + (offerLater ? 1 : 0) + (offerFiado ? 1 : 0) } as CSSProperties}
          >
            <button
              type="button"
              role="radio"
              aria-checked={when === 'now'}
              disabled={busy || fiadoBusy}
              onClick={() => setWhen('now')}
            >
              Receber agora
            </button>
            {offerLater && (
              <button
                type="button"
                role="radio"
                aria-checked={when === 'later'}
                disabled={busy || fiadoBusy}
                onClick={() => setWhen('later')}
              >
                {offerFiado ? 'A receber' : 'Deixar a receber'}
              </button>
            )}
            {offerFiado && (
              <button
                type="button"
                role="radio"
                aria-checked={when === 'fiado'}
                disabled={busy || fiadoBusy}
                onClick={() => setWhen('fiado')}
              >
                <NotebookPen size={14} aria-hidden /> {order.fiadoAt ? 'Editar fiado' : 'Fiado'}
              </button>
            )}
          </div>
        )}

        {when === 'fiado' ? (
          <FiadoForm
            order={live ?? order}
            onCancel={() => setWhen('now')}
            onDone={(o, message) => {
              setWhen('now');
              onDone(o, { text: message, tone: 'success' });
            }}
            embedded={{
              formId: ids.fiado,
              amountCents: due,
              prepare: prepareFiado,
              onBusy: setFiadoBusy,
            }}
          />
        ) : when === 'later' ? (
          <div className="cb-later">
            {laterBlocked ? (
              <Alert tone="warning">{laterBlocked}</Alert>
            ) : (
              <>
                <p className="cb-hint">
                  O pedido é concluído com {money(due)} em aberto e aparece em "Concluídos em
                  aberto" até ser recebido.
                </p>
                <TextField
                  label="Motivo (quem vai pagar e quando)"
                  value={reason}
                  maxLength={300}
                  disabled={busy}
                  onChange={(e) => setReason(e.target.value)}
                />
              </>
            )}
          </div>
        ) : (
          <>
            {noCash ? (
              <Alert tone="warning">Nenhum caixa aberto para receber pagamentos.</Alert>
            ) : (
              (sessions?.length ?? 0) > 1 && (
                <label className="cm-field">
                  <span className="cm-label">Caixa</span>
                  <Select
                    className="cm-input"
                    value={sessionId}
                    onChange={(e) => choose(e.target.value)}
                  >
                    {(sessions ?? []).map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.registerName} · sessão {s.number}
                      </option>
                    ))}
                  </Select>
                </label>
              )
            )}

            {perPerson !== null && (
              <p className="cb-per">
                <b className="cb-num">{money(perPerson)}</b> por pessoa · {split} pessoas
              </p>
            )}

            {single && only ? (
              <>
                <div className="cb-methods" role="radiogroup" aria-label="Meio de pagamento 1">
                  {METHODS.map((m) => (
                    <button
                      key={m}
                      type="button"
                      role="radio"
                      className="cb-method"
                      aria-checked={only.method === m}
                      title={PAYMENT_METHOD_LABELS[m]}
                      disabled={busy}
                      onClick={() => setRow(0, { method: m })}
                    >
                      {METHOD_ICON[m]}
                      <span>{METHOD_SHORT[m] ?? PAYMENT_METHOD_LABELS[m]}</span>
                    </button>
                  ))}
                </div>
                {due > 0 && (
                  <div className="cb-amount">
                    <label htmlFor={ids.amount}>Valor recebido</label>
                    <span
                      className="cb-in cb-in--lg"
                      data-invalid={centsOf(only.amount) === null || undefined}
                    >
                      <i aria-hidden>R$</i>
                      <input
                        id={ids.amount}
                        inputMode="decimal"
                        value={only.amount}
                        disabled={busy}
                        aria-invalid={centsOf(only.amount) === null || undefined}
                        onChange={(e) => setRow(0, { amount: e.target.value })}
                      />
                    </span>
                    {quick.length > 0 && (
                      <div className="cb-quick" role="group" aria-label="Notas do cliente">
                        <button
                          type="button"
                          aria-pressed={centsOf(only.amount) === totals.balance}
                          disabled={busy}
                          onClick={() => setRow(0, { amount: input(totals.balance) })}
                        >
                          Exato
                        </button>
                        {quick.map((v) => (
                          <button
                            key={v}
                            type="button"
                            aria-pressed={centsOf(only.amount) === v}
                            disabled={busy}
                            onClick={() => setRow(0, { amount: input(v) })}
                          >
                            {money(v).replace(',00', '')}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
                <CardNoteFields
                  row={only}
                  rule={cardRule}
                  disabled={busy}
                  onChange={(p) => setRow(0, p)}
                />
              </>
            ) : (
              <ul className="cb-rows" aria-label="Meios de pagamento">
                {rows.map((r, i) => (
                  <li key={r.key} className="cb-row" data-done={r.done || undefined}>
                    <span className="cb-row__who">
                      {split > 1 ? `Pessoa ${i + 1}` : `Pagamento ${i + 1}`}
                    </span>
                    <Select
                      className="cm-input"
                      aria-label={`Meio de pagamento ${i + 1}`}
                      value={r.method}
                      disabled={r.done || busy}
                      onChange={(e) => setRow(i, { method: e.target.value as Row['method'] })}
                    >
                      {PAYMENT_METHODS.map((m) => (
                        <option key={m} value={m}>
                          {PAYMENT_METHOD_LABELS[m]}
                        </option>
                      ))}
                    </Select>
                    <span className="cb-in" data-invalid={centsOf(r.amount) === null || undefined}>
                      <i aria-hidden>R$</i>
                      <input
                        inputMode="decimal"
                        aria-label={`Valor ${i + 1}`}
                        value={r.amount}
                        disabled={r.done || busy}
                        aria-invalid={centsOf(r.amount) === null || undefined}
                        onChange={(e) => setRow(i, { amount: e.target.value })}
                      />
                    </span>
                    {r.done ? (
                      <span className="cb-row__ok">
                        <Check size={14} aria-hidden /> Recebido
                      </span>
                    ) : (
                      <button
                        type="button"
                        className="cb-row__x"
                        aria-label={`Tirar pagamento ${i + 1}`}
                        title="Tirar"
                        disabled={rows.length <= 1 || busy}
                        onClick={() => removeRow(i)}
                      >
                        <X size={15} aria-hidden />
                      </button>
                    )}
                    <CardNoteFields
                      row={r}
                      n={i + 1}
                      rule={cardRule}
                      disabled={r.done || busy}
                      onChange={(p) => setRow(i, p)}
                    />
                  </li>
                ))}
              </ul>
            )}
            {plan.excess > 0 && (
              <Alert tone="warning">
                Só dinheiro pode passar do total (vira troco). Ajuste os valores.
              </Alert>
            )}
            {/* Outra forma é um botão de verdade, logo acima do CPF (0.323). */}
            {due > 0 && (
              <button type="button" className="cb-addpay" disabled={busy} onClick={addRow}>
                <Plus size={16} aria-hidden /> Outra forma de pagamento
              </button>
            )}
            {/* CPF na nota abre e fecha num toque (0.313); fechado, o número fica no botão. */}
            <div className="cb-doc" data-open={docOpen || undefined}>
              <button
                type="button"
                className="cb-doc__head"
                aria-expanded={docOpen}
                disabled={busy}
                onClick={(e) => {
                  const open = !docOpen;
                  setDocOpen(open);
                  const box = e.currentTarget.parentElement;
                  if (open) window.setTimeout(() => box?.querySelector('input')?.focus(), 60);
                }}
              >
                <IdCard size={16} aria-hidden />
                <span className="cb-doc__title">CPF na nota</span>
                {taxId && !docOpen && (
                  <span className="cb-doc__val" data-bad={!!taxError || undefined}>
                    {taxError ? 'Conferir' : formatDocument(taxId)}
                  </span>
                )}
                <ChevronDown size={16} className="cb-doc__chev" aria-hidden />
              </button>
              <div className="cb-doc__body" inert={!docOpen}>
                <div>
                  {
                    <TextField
                      label="CPF/CNPJ na nota (opcional)"
                      {...DOCUMENT_KEYBOARD}
                      placeholder="Só se o cliente pedir"
                      value={taxDoc}
                      maxLength={18}
                      disabled={busy}
                      onChange={(e) => setTaxDoc(e.target.value)}
                      onBlur={() => taxId && !taxError && setTaxDoc(formatDocument(taxId))}
                      error={taxError}
                    />
                  }
                </div>
              </div>
            </div>
          </>
        )}
        {error && <Alert tone="danger">{error}</Alert>}
      </section>
    </div>
  );

  const closeLabel =
    when === 'later' ? 'Concluir a receber' : due > 0 ? 'Fechar conta' : 'Concluir pedido';
  const fiadoReady = valid && !bigDiscount && !(perk && perkInfo.problem) && due > 0;
  const actions =
    when === 'fiado' ? (
      <div className="cb-actions">
        <p className="cb-status" data-tone={status.tone} role="status">
          <NotebookPen size={16} aria-hidden />
          {status.text}
        </p>
        <div className="cb-actions__btns">
          <Button
            type="submit"
            form={ids.fiado}
            className="cb-close cb-close--fiado"
            icon={<NotebookPen size={18} />}
            loading={fiadoBusy}
            disabled={!fiadoReady || busy}
          >
            {order.fiadoAt ? 'Salvar fiado' : 'Vender fiado'}{' '}
            <span className="cb-close__amt">{money(due)}</span>
          </Button>
        </div>
      </div>
    ) : (
      <div className="cb-actions">
        <p className="cb-status" data-tone={status.tone} role="status">
          {status.tone === 'success' ? (
            <Check size={16} aria-hidden />
          ) : (
            <CircleAlert size={16} aria-hidden />
          )}
          {status.text}
        </p>
        <div className="cb-actions__btns">
          {when === 'now' && (
            <Button
              variant="secondary"
              className="cb-print"
              icon={<Printer size={18} />}
              disabled={!ready}
              aria-label="Fechar e imprimir"
              title="Fecha a conta e imprime o comprovante na hora, já com taxa, frete, desconto e pagamentos"
              onClick={() => void finish(true)}
            >
              <span className="cb-print__text">Fechar e imprimir</span>
            </Button>
          )}
          <Button
            className="cb-close"
            loading={busy}
            disabled={!ready}
            onClick={() => void finish()}
          >
            {closeLabel}{' '}
            {when === 'now' && due > 0 && <span className="cb-close__amt">{money(due)}</span>}
          </Button>
        </div>
      </div>
    );

  const choice: BillChoice = {
    when,
    methods: [...new Set(rows.filter((r) => !r.done).map((r) => r.method))],
  };
  return { form, actions, choice };
}
