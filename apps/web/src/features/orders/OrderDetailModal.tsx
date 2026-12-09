import {
  canTransition,
  CHANNEL_ACTION_LABELS,
  type ChannelAction,
  fromCents,
  toCents,
  type ItemStatus,
  type OrderStatus,
  qtyLabel,
} from '@comandou/shared';
import {
  BadgePercent,
  Ban,
  BellRing,
  Bike,
  CalendarClock,
  ChefHat,
  Check,
  ChevronLeft,
  ArrowUpRight,
  ChevronRight,
  CircleCheckBig,
  Flame,
  PackageCheck,
  RotateCcw,
  Pencil,
  CreditCard,
  MapPin,
  MessageCircle,
  MessageSquare,
  NotebookPen,
  Phone,
  Printer,
  Receipt,
  ReceiptText,
  ShoppingBag,
  UserRound,
  Timer,
  User,
  UtensilsCrossed,
  Wallet,
  XCircle,
  Smartphone,
} from 'lucide-react';
import { mapsPlaceUrl } from '../delivery/nav-apps';
import {
  type CSSProperties,
  type ReactNode,
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import { Link, useNavigate } from 'react-router';
import {
  ItemThumb,
  Alert,
  Badge,
  Button,
  Modal,
  TextField,
  useToast,
  Select,
  Skeleton,
  useDevice,
} from '../../design-system';
import { useCan, useModuleOn } from '../../app/auth';
import { FiscalSection } from '../fiscal/FiscalSection';
import { OrderEditor } from './OrderEditor';
import { OrderSideTabs } from './OrderSideTabs';
import { OrderCustomerModal, useWhatsAppInbox } from './OrderCustomer';
import { itemExtras } from './item-extras';
import { OrderLiveMap } from '../delivery/OrderLiveMap';
import { api } from '../../lib/api';
import { maskPhone } from '../../lib/br-format';
import { ReceiptPreview } from '../printing/ReceiptPreview';
import { mediaUrl } from '../../lib/media';
import { newIdempotencyKey } from '../../lib/idempotency';
import { brl, changeToBring, parseBrlInput } from '../../lib/money';
import { useRealtime } from '../../lib/realtime';
import type { AppOrderInfo, Order, OrderItem, Payment } from '../../lib/types';
import {
  CHANNEL_LABELS,
  dateTime,
  elapsed,
  minutesSince,
  ORDER_STATUS_LABELS,
  PAYMENT_METHOD_LABELS,
  PAYMENT_STATUS_LABEL,
  PAYMENT_STATUS_TONE,
  paymentLabel,
  qty,
  STATUS_TONE,
  time,
} from '../ui/format';
import { useCloseBill, type CloseNote } from '../payments/CloseBill';
import { FiadoForm, localPhone } from '../payments/FiadoDialog';
import { OnlineCharges } from '../payments/OnlineCharges';
import { useOpenSessions } from '../payments/open-sessions';
import {
  PixReceiptChip,
  PixReceiptReview,
  ReceiptFileModal,
  receiptFile,
  type ReceiptFile,
} from '../payments/PixReceipt';
import { SidePanel } from '../ui/SidePanel';
import { AcceptDeadline } from '../channels/AcceptDeadline';
import { AppCancelForm, AppDisputeCard } from '../channels/AppDispute';
import { AppDriverCard, appDriverTakes } from '../channels/AppDriver';
import { AppOrderFinance } from '../channels/AppOrderFinance';
import { OrderReviewNote } from '../channels/AppReviews';
import { ChannelBadge } from '../channels/ChannelBadge';
import { TabPixHistory, TabReceiptModal, useTabReceipts } from '../salon/TableCalls';

// Ícone de cada passo do rodapé (0.211.1, pedido do David: todo botão do pedido com símbolo).
const CustomerPanel = lazy(() =>
  import('../../pages/customers/CustomersPage').then((m) => ({ default: m.CustomerPanel })),
);

const STEP_ICON: Partial<Record<OrderStatus, ReactNode>> = {
  new: <Check size={18} />,
  in_production: <Flame size={18} />,
  ready: <BellRing size={18} />,
  completed: <CircleCheckBig size={18} />,
};

const NEXT: Partial<Record<OrderStatus, { to: OrderStatus; label: string }[]>> = {
  awaiting: [{ to: 'new', label: 'Aceitar pedido' }],
  new: [
    { to: 'in_production', label: 'Iniciar preparo' },
    { to: 'ready', label: 'Marcar pronto' },
  ],
  in_production: [{ to: 'ready', label: 'Marcar pronto' }],
  ready: [{ to: 'completed', label: 'Concluir' }],
  dispatched: [{ to: 'completed', label: 'Entregue' }],
  cancel_requested: [{ to: 'new', label: 'Manter pedido' }],
};

export function OrderDetailModal({
  orderId,
  onClose,
  variant = 'panel',
  startWith,
  openPay,
}: {
  orderId: string | null;
  onClose(): void;
  /** Abre já no passo de despachar o entregador ou de recusar o pedido. */
  startWith?: 'dispatch' | 'reject';
  /**
   * Abre já com a conta à vista (Fechar conta da conversa do WhatsApp, 0.383), também na entrega
   * que acertaria na porta.
   */
  openPay?: boolean;
  /** "panel" (padrão): desliza da direita, como uma gaveta. */
  variant?: 'modal' | 'panel';
}) {
  const toast = useToast();
  const canCancel = useCan('orders:cancel');
  const canPay = useCan('payments:create');
  const canRefund = useCan('payments:refund');
  const [order, setOrder] = useState<Order | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Despachar com o entregador da loja só com Entregas na assinatura (Super Admin › Preço).
  const deliveryOn = useModuleOn('delivery');
  const canDispatch = useCan('delivery:manage') && deliveryOn;
  const canFinance = useCan('finance:read');
  const canWrite = useCan('orders:write');
  const canManagePrint = useCan('printing:manage');
  const canPrint = canWrite || canManagePrint;
  const [printing, setPrinting] = useState(false);
  /** Comprovante do Pix aberto na prévia (na mesma tela, sem outra aba). */
  const [receiptView, setReceiptView] = useState<ReceiptFile | null>(null);
  const [previewKind, setPreviewKind] = useState<'receipt' | 'delivery' | null>(null);
  /** Ficha do cliente aberta por cima do pedido e a janela de trocar o cliente (0.323). */
  const [profileId, setProfileId] = useState<string | null>(null);
  const [pickCustomer, setPickCustomer] = useState(false);
  const canChangeCustomer = useCan('orders:manage');
  const canSeeCustomer = useCan('customers:read');
  const navigate = useNavigate();
  async function print(kind: 'kitchen' | 'receipt') {
    if (!orderId) return;
    setPrinting(true);
    try {
      await api(`/orders/${orderId}/print`, { method: 'POST', json: { kind } });
      toast('Enviado para a impressora', 'success');
    } catch (e) {
      toast((e as Error).message, 'danger');
    } finally {
      setPrinting(false);
    }
  }
  /** Conta aberta por um botão (pedido em análise, "Receber agora" da entrega). */
  const [payOpen, setPayOpen] = useState(false);
  /** Resultado do fechamento (troco, comprovante), mostrado na própria janela. */
  const [closeNote, setCloseNote] = useState<CloseNote | null>(null);
  const phone = useDevice() === 'phone';
  /** Conferindo o comprovante do Pix da conta da mesa; `tabPrint` = conta fechada, imprimir. */
  const [reviewTabPix, setReviewTabPix] = useState<{ reject: boolean } | null>(null);
  const [tabPrint, setTabPrint] = useState<string | null>(null);
  const [mode, setMode] = useState<
    | null
    | 'cancel'
    | 'reject'
    | 'adjust'
    | 'dispatch'
    | 'fiado'
    | 'edit'
    | { refund: Payment }
    | { cancelItem: OrderItem }
  >(null);
  // Cancelar o pedido (fora dos aplicativos) é um painel pequeno que sobe no rodapé (0.359.6,
  // pedido do David): o resto do pedido não muda nem some enquanto ele está aberto, por isso as
  // regras de layout abaixo olham `layoutMode`, que ignora esse modo.
  const cancelSheet = mode === 'cancel' && order?.source !== 'app';
  const layoutMode = cancelSheet ? null : mode;
  /** Rodapé fixo da edição de itens: o editor põe ali o Subtotal e o Pronto (sempre à vista). */
  const [editFoot, setEditFoot] = useState<HTMLDivElement | null>(null);

  // Pedido aberto agora: resposta de um pedido aberto antes (rede lenta) não entra na tela, senão
  // Receber/Cancelar agiriam no pedido errado.
  const current = useRef(orderId);
  current.current = orderId;
  const load = useCallback(async () => {
    if (!orderId) return;
    try {
      const o = await api<Order>(`/orders/${orderId}`);
      if (current.current !== orderId) return;
      setOrder(o);
      setError(null);
    } catch (e) {
      if (current.current !== orderId) return;
      setError((e as Error).message);
    }
  }, [orderId]);

  useEffect(() => {
    setOrder(null);
    setMode(startWith ?? null);
    setPayOpen(!!openPay);
    setCloseNote(null);
    void load();
  }, [load, startWith, openPay]);
  useRealtime((e) => {
    if (e.type === 'order.changed' && e.orderId === orderId) void load();
    if (e.type === 'kitchen.changed' && e.orderId === orderId) void load();
  }, load);

  async function serve() {
    if (!order) return;
    setBusy(true);
    try {
      setOrder(await api<Order>(`/orders/${order.id}/served`, { method: 'POST' }));
    } catch (e) {
      toast((e as Error).message, 'danger');
      void load();
    } finally {
      setBusy(false);
    }
  }

  async function go(
    to: OrderStatus,
    reason?: string,
    receivable?: boolean,
    channelReason?: string,
  ) {
    if (!order) return;
    setBusy(true);
    try {
      setOrder(
        await api<Order>(`/orders/${order.id}/status`, {
          method: 'POST',
          json: { to, reason, expectedVersion: order.version, receivable, channelReason },
        }),
      );
      setMode(null);
    } catch (e) {
      toast((e as Error).message, 'danger');
      void load();
    } finally {
      setBusy(false);
    }
  }

  async function cancelItem(item: OrderItem, reason: string) {
    if (!order) return;
    setBusy(true);
    try {
      setOrder(
        await api<Order>(`/orders/${order.id}/items/${item.id}/cancel`, {
          method: 'POST',
          json: { reason },
        }),
      );
      setMode(null);
      toast(`${item.name} cancelado`, 'success');
    } catch (e) {
      toast((e as Error).message, 'danger');
      void load();
    } finally {
      setBusy(false);
    }
  }

  const open = !!orderId;
  const Frame = variant === 'panel' ? SidePanel : Modal;
  // Próximo passo do pedido (avançar, receber, despachar) fica no rodapé fixo, numa linha só,
  // junto com cancelar e o menu de impressão/ajustes: à vista mesmo rolando o detalhe.
  const hasBalance = !!order && toCents(order.balance) > 0;
  const changeDue = order ? changeToBring(order.changeFor, order.balance) : null;
  // Concluir com saldo em aberto só vale saindo da rua (vira acerto do entregador) ou "a receber".
  const nextSteps =
    order && !layoutMode
      ? (NEXT[order.status] ?? []).filter(
          (a) =>
            canTransition(order.status, a.to, order.channel) &&
            // Fiado marcado: conclui com saldo (vira "a receber" sozinho).
            !(
              a.to === 'completed' &&
              hasBalance &&
              order.status !== 'dispatched' &&
              !order.fiadoAt
            ) &&
            // Mesa: "Entregue na mesa" no lugar de concluir (pago, conclui sozinho).
            !(a.to === 'completed' && order.channel === 'table' && !order.servedAt),
        )
      : [];
  const canServe =
    !!order &&
    !layoutMode &&
    canWrite &&
    order.channel === 'table' &&
    order.status === 'ready' &&
    !order.servedAt;
  // Vender fiado: só o gerente, em qualquer pedido com saldo (substitui o antigo "a receber").
  // Pedido de aplicativo: itens, valores e cobrança mandam no aplicativo (sem fiado, desconto ou
  // troca de itens aqui; a observação interna continua).
  const isApp = order?.source === 'app';
  // A mesa mandou o comprovante do Pix da conta: a conta já foi paga pelo cliente, então aqui só
  // se aprova ou recusa (nada de desconto, fiado ou outra cobrança enquanto isso).
  const tabPix = useTabReceipts(canPay && !!order?.tabId, false);
  const tabReceipt = order?.tabId
    ? (tabPix.items.find((r) => r.tabId === order.tabId) ?? null)
    : null;
  const pixLocked = !!tabReceipt;
  const canFiado =
    !!order && !isApp && !pixLocked && canCancel && hasBalance && order.status !== 'cancelled';
  // Quem lançou: o primeiro passo do histórico (sem situação anterior).
  const launchedBy = order?.history?.find((h) => h.from === null)?.actorName ?? null;
  const activeItems = order ? order.items.filter((i) => i.status !== 'cancelled').length : 0;
  const canCancelItem =
    !!order &&
    !layoutMode &&
    !isApp &&
    canCancel &&
    !['completed', 'cancelled'].includes(order.status);
  const canReceive =
    !!order && !layoutMode && canPay && order.status !== 'cancelled' && toCents(order.balance) > 0;
  // Pedido que o entregador do aplicativo leva (ou com entregador do aplicativo chamado) não sai
  // com o motoboy da loja.
  const appTakes = !!order && appDriverTakes(order);
  const canSend =
    !!order &&
    !layoutMode &&
    order.channel === 'delivery' &&
    order.status === 'ready' &&
    canDispatch &&
    !appTakes;
  const canReject = !!order && !layoutMode && order.status === 'awaiting' && canWrite;
  // Delivery que ainda não foi entregue tem um botão principal só: o próximo passo (despachar,
  // Entregue). O pagamento é acertado na entrega e o "Entregue" com saldo vira acerto do
  // entregador; quem já recebeu antes (Pix na hora, por exemplo) usa o "Receber agora" da barra
  // de Cobrança (0.227.2, pedido do David).
  const receiveOnDelivery =
    !!order &&
    canReceive &&
    order.channel === 'delivery' &&
    !appTakes &&
    ['awaiting', 'new', 'in_production', 'ready', 'dispatched'].includes(order.status);
  const canCloseBill = canReceive && !receiveOnDelivery && !pixLocked;
  // Fechar conta na própria janela (01/12, pedido do David: "não dá pra ser tudo na mesma aba?"):
  // com saldo para receber, a coluna do dinheiro já mostra a conta e o pagamento e o rodapé tem o
  // botão de fechar. Pedido em análise e entrega que acerta na rua abrem pelo botão.
  const inlinePay =
    !!order &&
    canPay &&
    !layoutMode &&
    !pixLocked &&
    order.status !== 'cancelled' &&
    toCents(order.balance) > 0 &&
    (payOpen || (canCloseBill && order.status !== 'awaiting'));
  const bill = useCloseBill({
    order,
    active: inlinePay,
    onCancel: payOpen ? () => setPayOpen(false) : undefined,
    onDone: (o, note) => {
      setOrder(o);
      setPayOpen(false);
      setCloseNote(note);
      void load();
    },
  });
  const leadIsStep = !canCloseBill && !canSend;
  // Pago inteiro ou vendido fiado: a conta fechou, sem desconto ou acréscimo (0.285; a API barra).
  const settled =
    !!order &&
    (!!order.fiadoAt ||
      !!order.receivableAt ||
      (toCents(order.paidAmount ?? '0') > 0 &&
        toCents(order.paidAmount ?? '0') >= toCents(order.total)));
  const canAdjust =
    !!order &&
    !isApp &&
    !pixLocked &&
    !settled &&
    !['completed', 'cancelled', 'awaiting'].includes(order.status);
  // Editar itens: pedido aceito que ainda não saiu nem fechou (o servidor confere o resto).
  const canManage = useCan('orders:manage');
  const canEdit =
    !!order && !isApp && canManage && ['new', 'in_production', 'ready'].includes(order.status);
  // Pedido de aplicativo: o cancelamento é pedido ao aplicativo e só vale quando ele confirmar.
  const cancelLabel = !order
    ? null
    : isApp
      ? ['new', 'in_production', 'ready'].includes(order.status) && canWrite
        ? 'Pedir cancelamento'
        : null
      : order.status === 'cancel_requested'
        ? canCancel
          ? 'Aprovar cancelamento'
          : null
        : ['completed', 'cancelled', 'awaiting'].includes(order.status)
          ? null
          : canCancel
            ? 'Cancelar pedido'
            : 'Solicitar cancelamento';
  const more: MenuAction[] = order
    ? [
        // Editar itens não entra aqui: o botão Editar fica ao lado de "Itens do pedido".
        // Desconto, acréscimo e fiado moram no Fechar conta (0.321, pedido do David: "jogar tudo
        // direto naquela tela final de fechamento"); aqui só para quem não fecha conta (sem
        // permissão de receber), que não chega àquela tela.
        ...(canAdjust && !canPay
          ? [
              {
                label: 'Desconto ou acréscimo',
                icon: <BadgePercent size={20} />,
                hue: 'green' as const,
                run: () => setMode('adjust'),
              },
            ]
          : []),
        ...(canFiado && !canPay
          ? [
              {
                label: order.fiadoAt ? 'Editar fiado' : 'Vender fiado',
                icon: <NotebookPen size={20} />,
                hue: 'amber' as const,
                run: () => setMode('fiado'),
              },
            ]
          : []),
        ...(canPrint && order.status !== 'cancelled'
          ? [
              {
                label: 'Reimprimir na cozinha',
                icon: <ChefHat size={20} />,
                hue: 'slate' as const,
                run: () => void print('kitchen'),
              },
            ]
          : []),
      ]
    : [];
  const canPrintSlip = !!order && !layoutMode && canPrint && order.status !== 'cancelled';
  const hasBar =
    !!order &&
    !layoutMode &&
    (nextSteps.length > 0 ||
      (canCloseBill && !inlinePay) ||
      (receiveOnDelivery && !inlinePay) ||
      canSend ||
      canReject ||
      canServe ||
      pixLocked);

  const header = order ? (
    <span className="odh" data-hue={CHANNEL_HUE[order.channel]}>
      <span className="odh__icon" aria-hidden>
        <ChannelIcon channel={order.channel} />
      </span>
      <span className="odh__text">
        <span className="odh__title">Pedido #{order.number}</span>
        <span className="odh__chips">
          <span className="odh__chip odh__chip--main">{CHANNEL_LABELS[order.channel]}</span>
          {order.tableLabel && <span className="odh__chip">Mesa {order.tableLabel}</span>}
          {order.tabNumber && <span className="odh__chip">Comanda {order.tabNumber}</span>}
          {order.source === 'online' && <span className="odh__chip">Cardápio online</span>}
          {order.appChannel && (
            <ChannelBadge channel={order.appChannel} code={order.externalCode} />
          )}
        </span>
      </span>
    </span>
  ) : (
    'Pedido'
  );

  // Ações de apoio no rodapé (0.210.2, pedido do David, no jeito da referência dele): uma barra
  // arredondada com botões de ícone num círculo e o nome embaixo, em grupos separados por um traço:
  // Impressão (pedido, via de entrega, cozinha), Cobrança (desconto, fiado, a receber) e, por
  // último, Cancelar em vermelho. Embaixo dela ficam só os passos e o Fechar conta grande.
  const ICON = 20;
  const SHORT: Record<string, string> = {
    'Reimprimir na cozinha': 'Imprimir cozinha',
    'Desconto ou acréscimo': 'Desconto / Acréscimo',
  };
  const printTools: MenuAction[] =
    order && canPrintSlip
      ? [
          {
            label: 'Imprimir pedido',
            icon: <Printer size={ICON} />,
            hue: 'blue' as const,
            run: () => setPreviewKind('receipt'),
          },
          ...(order.channel === 'delivery'
            ? [
                {
                  label: 'Via de entrega',
                  icon: <Bike size={ICON} />,
                  hue: 'violet' as const,
                  run: () => setPreviewKind('delivery'),
                },
              ]
            : []),
        ]
      : [];
  const kitchenTool = more.find((a) => a.label === 'Reimprimir na cozinha');
  const paperGroup = !layoutMode ? [...printTools, ...(kitchenTool ? [kitchenTool] : [])] : [];
  const moneyGroup = !layoutMode ? more.filter((a) => a !== kitchenTool) : [];
  const cancelGroup: MenuAction[] =
    order && !layoutMode && cancelLabel
      ? [
          {
            label: cancelLabel,
            icon: <XCircle size={ICON} />,
            hue: 'danger' as const,
            run: () => setMode('cancel'),
          },
        ]
      : [];
  const toolGroups = [
    { label: 'Impressão', items: paperGroup },
    { label: 'Cobrança', items: moneyGroup },
    { label: 'Cancelamento', items: cancelGroup },
  ].filter((g) => g.items.length > 0);
  const tools =
    order && toolGroups.length > 0 ? (
      // Sem botões que decidem o pedido (fechado, cancelado, sem permissão), a barra ocupa a
      // largura toda com botões maiores, ícone ao lado do nome.
      <div
        // Com a conta à vista a barra é sempre a compacta, numa linha (os cartões grandes da
        // "solo" quebravam o Cancelar para uma segunda linha, 01/12).
        className={hasBar || inlinePay ? 'od-tools' : 'od-tools od-tools--solo'}
        role="toolbar"
        aria-label="Ações do pedido"
      >
        {toolGroups.map((g) => (
          <div
            key={g.label}
            className="od-tools__group"
            role="group"
            aria-label={g.label}
            style={{ '--n': g.items.length } as CSSProperties}
          >
            {g.items.map((a) => (
              <button
                key={a.label}
                type="button"
                className="od-tool"
                data-hue={a.hue}
                title={a.label}
                disabled={printing}
                onClick={a.run}
              >
                <span className="od-tool__icon" aria-hidden>
                  {a.icon}
                </span>
                <span className="od-tool__label">{SHORT[a.label] ?? a.label}</span>
              </button>
            ))}
          </div>
        ))}
      </div>
    ) : null;

  const bar =
    order && hasBar ? (
      <div className="od-bar">
        {canReject && (
          <Button variant="secondary" className="od-bar__cancel" onClick={() => setMode('reject')}>
            <Ban size={18} aria-hidden /> Recusar
          </Button>
        )}
        {!pixLocked &&
          nextSteps.map((a, i) => (
            <Button
              key={a.to}
              variant={
                (leadIsStep || order.status === 'awaiting') && i === 0 && !inlinePay
                  ? 'primary'
                  : 'secondary'
              }
              loading={busy}
              icon={
                order.status === 'cancel_requested' ? (
                  <RotateCcw size={18} />
                ) : order.status === 'dispatched' ? (
                  <PackageCheck size={18} />
                ) : (
                  STEP_ICON[a.to]
                )
              }
              onClick={() => go(a.to)}
            >
              {a.label}
            </Button>
          ))}
        {canSend && (
          <Button
            variant={inlinePay ? 'secondary' : 'primary'}
            icon={<Bike size={18} />}
            onClick={() => setMode('dispatch')}
          >
            Despachar entregador
          </Button>
        )}
        {canServe && !pixLocked && (
          <Button
            variant={canCloseBill ? 'secondary' : 'primary'}
            loading={busy}
            icon={<UtensilsCrossed size={18} />}
            onClick={() => void serve()}
          >
            Entregue na mesa
          </Button>
        )}
        {pixLocked && tabReceipt && (
          <>
            <Button variant="secondary" onClick={() => setReviewTabPix({ reject: true })}>
              Recusar Pix
            </Button>
            <Button
              className="od-bar__close"
              icon={<ReceiptText size={18} />}
              onClick={() => setReviewTabPix({ reject: false })}
            >
              Conferir Pix {brl(tabReceipt.amount)}
              <ChevronRight size={18} aria-hidden className="od-bar__chev" />
            </Button>
          </>
        )}
        {/* Entrega (01/12): o mesmo Fechar conta, adaptado (o entregador também pode receber
            na porta e acertar ao voltar). */}
        {receiveOnDelivery && !inlinePay && (
          <Button variant="secondary" icon={<Wallet size={18} />} onClick={() => setPayOpen(true)}>
            Fechar conta
          </Button>
        )}
        {canCloseBill && !inlinePay && (
          <Button
            variant={order.status === 'awaiting' ? 'secondary' : 'primary'}
            className={order.status === 'awaiting' ? undefined : 'od-bar__close'}
            icon={<Wallet size={18} />}
            onClick={() => setPayOpen(true)}
          >
            Fechar conta
            <ChevronRight size={18} aria-hidden className="od-bar__chev" />
          </Button>
        )}
      </div>
    ) : null;

  // Com a conta à vista, o rodapé repete as colunas: ações do pedido embaixo do pedido e o botão
  // de fechar (com a situação do pagamento) embaixo da conta. Sem o resumo de valores: ele já está
  // no cartão Conta. No celular as ações de apoio descem para o fim do corpo da janela.
  // Editando os itens, o rodapé é o do editor (Subtotal e Pronto), à vista sem rolar.
  const footer = !order ? undefined : mode === 'edit' ? (
    <div className="od-foot od-foot--edit" ref={setEditFoot} />
  ) : (
    <div className="od-foot" data-pay={inlinePay || undefined}>
      {!inlinePay && (
        <dl className="od-sum">
          <dt>Subtotal</dt>
          <dd>{brl(order.subtotal)}</dd>
          {toCents(order.discount) > 0 && (
            <>
              <dt>Desconto</dt>
              <dd className="od-sum__good">− {brl(order.discount)}</dd>
            </>
          )}
          {toCents(order.surcharge) > 0 && (
            <>
              <dt>Acréscimo</dt>
              <dd>{brl(order.surcharge)}</dd>
            </>
          )}
          {toCents(order.deliveryFee) > 0 && (
            <>
              <dt>Taxa de entrega</dt>
              <dd>{brl(order.deliveryFee)}</dd>
            </>
          )}
          <dt className="od-sum__total">Total do pedido</dt>
          <dd className="od-sum__total">{brl(order.total)}</dd>
          {toCents(order.paidAmount) > 0 && toCents(order.balance) > 0 && (
            <>
              <dt>Pago</dt>
              <dd className="od-sum__good">{brl(order.paidAmount)}</dd>
              <dt>Falta pagar</dt>
              <dd className="od-sum__due">
                <strong>{brl(order.balance)}</strong>
              </dd>
            </>
          )}
        </dl>
      )}
      {inlinePay ? (
        <div className="od-foot__order">
          {!phone && tools}
          {bar}
        </div>
      ) : (
        <>
          {tools}
          {bar}
        </>
      )}
      {bill.actions}
      {cancelSheet && (
        <CancelSheet
          number={order.number}
          approve={order.status === 'cancel_requested'}
          busy={busy}
          onClose={() => setMode(null)}
          onConfirm={(r) => go(canCancel ? 'cancelled' : 'cancel_requested', r)}
        />
      )}
    </div>
  );

  // Formulários de ação (fiado, desconto, cancelar, despachar, a receber, estorno): tomam a área
  // toda do pedido no lugar das colunas, para caber sem rolar (0.211.4, pedido do David). Editar
  // itens e cancelar um item continuam dentro da lista de itens.
  const FORM_TITLE: Record<string, string> = {
    cancel: order?.status === 'cancel_requested' ? 'Aprovar cancelamento' : 'Cancelar pedido',
    reject: 'Recusar pedido',
    adjust: 'Desconto ou acréscimo',
    dispatch: 'Despachar entregador',
    fiado: order?.fiadoAt ? 'Editar fiado' : 'Vender fiado',
  };
  const formTitle = !layoutMode
    ? null
    : typeof layoutMode === 'string'
      ? (FORM_TITLE[layoutMode] ?? null)
      : 'refund' in layoutMode
        ? 'Estornar pagamento'
        : null;
  const actionForm =
    order && formTitle ? (
      <div className="od-takeover">
        <div className="od-takeover__head">
          <button type="button" className="od-takeover__back" onClick={() => setMode(null)}>
            <ChevronLeft size={18} aria-hidden /> Voltar ao pedido
          </button>
          <h3 className="od-takeover__title">{formTitle}</h3>
        </div>
        <div className="od-takeover__body">
          {mode === 'cancel' && isApp && (
            <AppCancelForm
              orderId={order.id}
              confirm="Pedir cancelamento ao aplicativo"
              note='O pedido fica "Cancelamento solicitado" até o aplicativo confirmar. Se ele negar, o pedido volta para onde estava.'
              busy={busy}
              onCancel={() => setMode(null)}
              onConfirm={(r, code) => go('cancel_requested', r, undefined, code)}
            />
          )}
          {mode === 'reject' && isApp && (
            <AppCancelForm
              orderId={order.id}
              confirm="Recusar pedido"
              busy={busy}
              onCancel={() => setMode(null)}
              onConfirm={(r, code) => go('cancelled', r, undefined, code)}
            />
          )}
          {mode === 'reject' && !isApp && (
            <ReasonForm
              label="Por que recusar? (o cliente vê este motivo)"
              confirm="Recusar pedido"
              danger
              busy={busy}
              onCancel={() => setMode(null)}
              onConfirm={(r) => go('cancelled', r)}
            />
          )}
          {mode === 'dispatch' && (
            <DispatchForm
              order={order}
              onCancel={() => setMode(null)}
              onDone={() => {
                setMode(null);
                void load();
              }}
            />
          )}
          {mode === 'adjust' && (
            <AdjustForm
              order={order}
              onDone={(o) => {
                setOrder(o);
                setMode(null);
              }}
              onCancel={() => setMode(null)}
            />
          )}
          {mode === 'fiado' && (
            <FiadoForm
              order={order}
              onCancel={() => setMode(null)}
              onDone={(o) => {
                setOrder(o);
                setMode(null);
              }}
            />
          )}
          {mode && typeof mode === 'object' && 'refund' in mode && (
            <RefundForm
              payment={mode.refund}
              onCancel={() => setMode(null)}
              onDone={() => {
                setMode(null);
                void load();
              }}
            />
          )}
        </div>
      </div>
    ) : null;

  // Aba Conta da coluna do dinheiro: pagamentos e nota. Com a conta à vista ela mostra o Fechar
  // conta e, embaixo, o que já foi pago (0.322: histórico e impressões têm abas próprias).
  const paymentsBlock = order ? (
    <section className="od-block od-card">
      <h3 className="od-block__title">Pagamentos</h3>
      {order.payments && order.payments.length > 0 ? (
        <ul className="od-rows">
          {order.payments.map((p) => (
            <li key={p.id}>
              <div>
                <strong>{paymentLabel(p)}</strong>
                <div className="od-item__sub">
                  {dateTime(p.createdAt)}
                  {p.createdByName && ` · ${p.createdByName}`}
                  {p.appBrand && ` · ${p.appBrand}`}
                  {p.method === 'app' && ' · fora do caixa, volta no repasse'}
                  {toCents(p.refundedAmount) > 0 && ` · estornado ${brl(p.refundedAmount)}`}
                </div>
              </div>
              <span className="od-rows__end">
                <strong className="od-rows__paid">{brl(p.amount)}</strong>
                {canRefund &&
                  p.method !== 'app' &&
                  toCents(p.amount) > toCents(p.refundedAmount) && (
                    <Button variant="ghost" size="sm" onClick={() => setMode({ refund: p })}>
                      Estornar
                    </Button>
                  )}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="od-empty">Nenhum pagamento registrado.</p>
      )}
    </section>
  ) : null;
  const fiscalBlock = order ? (
    <div className="od-card">
      <FiscalSection
        orderId={order.id}
        paid={order.paymentStatus === 'paid'}
        cancelled={order.status === 'cancelled' || order.status === 'cancel_requested'}
        taxDocument={order.taxDocument ?? null}
      />
    </div>
  ) : null;
  const changeable =
    !!order && canChangeCustomer && order.status !== 'cancelled' && !order.app && !order.perk;
  const showClient = !!(
    order &&
    (order.customerName || order.customerPhone || order.deliveryAddress || changeable)
  );
  const wa = useWhatsAppInbox(!!order?.customerPhone);
  // "Vai pagar com" acompanha o que está escolhido no Fechar conta (0.323, pedido do David).
  const choice = bill.choice;
  const choiceLabel = !choice
    ? null
    : choice.when === 'fiado'
      ? 'Fiado'
      : choice.when === 'later'
        ? 'A receber depois'
        : choice.methods.map((m) => PAYMENT_METHOD_LABELS[m]).join(' + ') || null;
  const paidWith = [...new Set((order?.payments ?? []).map((p) => p.method))];
  return (
    <Frame
      open={open}
      onClose={onClose}
      title={header}
      // Janela (aberta pelo chat): grande, para ter as mesmas duas colunas da gaveta no computador.
      size={variant === 'panel' ? 'md' : 'lg'}
      footer={footer}
    >
      {error && <Alert tone="danger">{error}</Alert>}
      {!order ? (
        !error && <Skeleton variant="detail" />
      ) : actionForm ? (
        actionForm
      ) : (
        <div
          className="order-detail"
          data-pay={inlinePay || undefined}
          // Conta fechada aqui: a janela segue larga até fechar (não encolhe de repente).
          data-closed={(!!closeNote && !inlinePay) || undefined}
        >
          {/* Gaveta larga (computador): o pedido à esquerda e o dinheiro à direita (ops.css).
              `od-col` é a coluna do pedido: some do layout (display: contents) fora da conta
              à vista; com a conta, no notebook e no tablet, ela rola sozinha e a conta fica
              parada à direita (01/12, pedido do David). */}
          <div className="od-col">
            <div className="od-main">
              <div className="od-card">
                <dl className="od-facts">
                  {showClient && (
                    <Fact
                      icon={<User size={15} />}
                      label="Cliente"
                      hue="blue"
                      action={
                        changeable ? (
                          <button
                            type="button"
                            className="od-fact__act"
                            onClick={() => setPickCustomer(true)}
                          >
                            {order.customerName ? 'Trocar' : 'Escolher'}
                          </button>
                        ) : null
                      }
                    >
                      {order.customerId && canSeeCustomer ? (
                        <button
                          type="button"
                          className="od-fact__name"
                          title="Abrir a ficha do cliente"
                          onClick={() => setProfileId(order.customerId!)}
                        >
                          {order.customerName || 'Cliente'}
                          <UserRound size={13} aria-hidden />
                        </button>
                      ) : (
                        order.customerName || '—'
                      )}
                    </Fact>
                  )}
                  {order.customerPhone && (
                    <Fact icon={<Phone size={15} />} label="Telefone" hue="green">
                      {wa ? (
                        <button
                          type="button"
                          className="od-fact__name od-fact__wa"
                          title="Abrir a conversa no WhatsApp"
                          onClick={() => {
                            navigate(
                              `/whatsapp?tel=${encodeURIComponent(order.customerPhone!.replace(/\D/g, ''))}`,
                            );
                            onClose();
                          }}
                        >
                          {maskPhone(localPhone(order.customerPhone))}
                          <MessageCircle size={13} aria-hidden />
                        </button>
                      ) : (
                        maskPhone(localPhone(order.customerPhone))
                      )}
                    </Fact>
                  )}
                  <Fact icon={<CalendarClock size={15} />} label="Feito em" hue="violet">
                    {dateTime(order.createdAt)}
                    {OPEN_STATUSES.has(order.status) && (
                      <span className="od-fact__muted">
                        {' '}
                        · há {elapsed(minutesSince(order.createdAt))}
                      </span>
                    )}
                  </Fact>
                  {launchedBy && (
                    <Fact icon={<User size={15} />} label="Lançado por" hue="slate">
                      {launchedBy}
                    </Fact>
                  )}
                  {order.scheduledFor && (
                    <Fact icon={<CalendarClock size={15} />} label="Agendado para" hue="amber">
                      {dateTime(order.scheduledFor)}
                    </Fact>
                  )}
                  {order.servedAt && (
                    <Fact icon={<UtensilsCrossed size={15} />} label="Entregue na mesa" hue="green">
                      {time(order.servedAt)}
                    </Fact>
                  )}
                  <Fact
                    icon={<Timer size={15} />}
                    label="Status do pedido"
                    hue={STATUS_TONE[order.status]}
                  >
                    <Badge tone={STATUS_TONE[order.status]}>
                      {ORDER_STATUS_LABELS[order.status]}
                    </Badge>
                  </Fact>
                  {/* Com a conta à vista, ela já diz o que falta pagar (sem repetir aqui). */}
                  {!inlinePay && (
                    <Fact
                      icon={<CreditCard size={15} />}
                      label="Pagamento"
                      hue={PAYMENT_STATUS_TONE[order.paymentStatus]}
                    >
                      <span className="od-pay">
                        <Badge tone={PAYMENT_STATUS_TONE[order.paymentStatus]}>
                          {PAYMENT_STATUS_LABEL[order.paymentStatus]}
                        </Badge>
                      </span>
                    </Fact>
                  )}
                  {choiceLabel ? (
                    <Fact icon={<Wallet size={15} />} label="Vai pagar com" hue="teal">
                      <span key={choiceLabel} className="od-fact__live">
                        {choiceLabel}
                      </span>
                      {order.source === 'online' &&
                        order.paymentHint &&
                        !choice?.methods.includes(order.paymentHint) && (
                          <span className="od-fact__muted">
                            {' '}
                            · pediu {PAYMENT_METHOD_LABELS[order.paymentHint]}
                          </span>
                        )}
                    </Fact>
                  ) : !inlinePay && paidWith.length > 0 ? (
                    <Fact icon={<Wallet size={15} />} label="Pago com" hue="teal">
                      {paidWith
                        .map((m) => (m === 'app' ? 'Aplicativo' : PAYMENT_METHOD_LABELS[m]))
                        .join(' + ')}
                    </Fact>
                  ) : null}
                  {!choiceLabel &&
                    !paidWith.length &&
                    order.source === 'online' &&
                    order.paymentHint && (
                      <Fact icon={<Wallet size={15} />} label="Vai pagar com" hue="teal">
                        {PAYMENT_METHOD_LABELS[order.paymentHint]}
                        {order.changeFor && ` · troco para ${brl(order.changeFor)}`}
                        {/* Quanto separar de troco (pedido do David): já aparece dentro do pedido. */}
                        {changeDue && (
                          <span className="od-change">
                            Levar <strong>{brl(changeDue)}</strong> de troco
                          </span>
                        )}
                      </Fact>
                    )}
                  {order.pixReceipts?.[0] && (
                    <Fact icon={<Receipt size={15} />} label="Comprovante Pix" hue="teal" wide>
                      {dateTime(order.pixReceipts[0].createdAt)}
                      {order.pixReceipts[0].hasFile ? (
                        <>
                          {' · '}
                          <button
                            type="button"
                            className="od-fact__link"
                            onClick={() =>
                              setReceiptView(
                                receiptFile(
                                  order.id,
                                  order.pixReceipts![0],
                                  `Comprovante do Pix · Pedido #${order.number}`,
                                ),
                              )
                            }
                          >
                            Abrir
                          </button>
                        </>
                      ) : (
                        ' · arquivo já apagado'
                      )}
                    </Fact>
                  )}
                  {order.deliveryAddress && (
                    <Fact icon={<MapPin size={15} />} label="Endereço" hue="rose" wide>
                      <span className="od-address">
                        <span>{order.deliveryAddress}</span>
                        <a
                          className="od-address__map"
                          href={mapsPlaceUrl(order)}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label="Abrir endereço do cliente no Google Maps"
                          title="Abrir no Google Maps"
                        >
                          <ArrowUpRight size={16} aria-hidden />
                        </a>
                      </span>
                    </Fact>
                  )}
                </dl>
                {(order.notes || !inlinePay) && (
                  <div className="od-note" data-hue={order.notes ? 'amber' : undefined}>
                    <MessageSquare size={15} aria-hidden />
                    <div>
                      <span>Observação do pedido</span>
                      <strong>{order.notes || 'Sem observação'}</strong>
                    </div>
                  </div>
                )}
                {order.app && <AppOrderNote app={order.app} order={order} />}
                {order.app && canFinance && order.status !== 'awaiting' && (
                  <AppOrderFinance orderId={order.id} />
                )}
                {order.app && ['completed', 'cancelled'].includes(order.status) && (
                  <OrderReviewNote orderId={order.id} />
                )}
                {order.app && order.channel === 'delivery' && (
                  <AppDriverCard orderId={order.id} canManage={canManage} />
                )}
                {order.app?.disputes?.slice(0, 3).map((d) => (
                  <AppDisputeCard
                    key={d.id}
                    dispute={d}
                    canAnswer={canManage}
                    onDone={() => void load()}
                  />
                ))}
                {order.fiadoAt && (
                  <div className="od-note" data-tone="warning">
                    <CalendarClock size={15} aria-hidden />
                    <div>
                      <span>
                        Fiado
                        {order.fiadoDueAt ? ` · paga em ${dateTime(order.fiadoDueAt)}` : ''}
                      </span>
                      <strong>
                        {order.fiadoName}
                        {order.fiadoPhone ? ` · ${localPhone(order.fiadoPhone)}` : ''}
                      </strong>
                    </div>
                  </div>
                )}
                {order.receivableAt && (
                  <div className="od-note" data-tone="danger">
                    <Wallet size={15} aria-hidden />
                    <div>
                      <span>Concluído a receber · {dateTime(order.receivableAt)}</span>
                      <strong>{order.receivableReason || '—'}</strong>
                    </div>
                  </div>
                )}
                {order.cancelReason && (
                  <div className="od-note" data-tone="danger">
                    <XCircle size={15} aria-hidden />
                    <div>
                      <span>Motivo do cancelamento</span>
                      <strong>{order.cancelReason}</strong>
                    </div>
                  </div>
                )}
              </div>

              {(order.payOnline || !!order.onlineCharges?.length) && (
                <OnlineCharges order={order} onDone={(o) => setOrder(o)} />
              )}

              {order.tabId && (
                <section className="od-block od-card">
                  <TabPixHistory tabId={order.tabId} />
                </section>
              )}

              {order.pixStatus && (
                <section className="od-block od-card">
                  <h3 className="od-block__title">
                    Pix pelo cardápio <PixReceiptChip order={order} />
                  </h3>
                  {order.pixReceipts?.[0] ? (
                    <PixReceiptReview
                      key={order.pixReceipts[0].id}
                      order={order}
                      receipt={order.pixReceipts[0]}
                      onDone={(o) => setOrder(o)}
                    />
                  ) : (
                    <p className="od-empty">
                      O cliente escolheu Pix e ainda não mandou o comprovante. Ele pode mandar pelo
                      acompanhamento do pedido.
                    </p>
                  )}
                  {(order.pixReceipts?.length ?? 0) > 1 && (
                    <ul className="pix-history" aria-label="Comprovantes anteriores">
                      {order.pixReceipts!.slice(1).map((r) => (
                        <li key={r.id}>
                          {dateTime(r.createdAt)} ·{' '}
                          {r.status === 'replaced'
                            ? 'trocado pelo cliente'
                            : r.status === 'rejected'
                              ? `recusado${r.rejectReason ? `: ${r.rejectReason}` : ''}`
                              : r.status === 'refunded'
                                ? 'devolvido'
                                : r.status}{' '}
                          {r.hasFile && (
                            <button
                              type="button"
                              className="od-fact__link"
                              onClick={() =>
                                setReceiptView(
                                  receiptFile(
                                    order.id,
                                    r,
                                    `Comprovante anterior · Pedido #${order.number}`,
                                  ),
                                )
                              }
                            >
                              ver
                            </button>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              )}

              {order.channel === 'delivery' && order.status === 'dispatched' && canDispatch && (
                <OrderLiveMap orderId={order.id} />
              )}

              <section className="od-block">
                <h3 className="od-block__title">
                  {mode === 'edit' ? 'Editar itens do pedido' : 'Itens do pedido'}
                  {mode !== 'edit' && (
                    <span className="od-pill">
                      {order.items.length} {order.items.length === 1 ? 'item' : 'itens'}
                    </span>
                  )}
                  {canEdit && !layoutMode && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="od-block__edit"
                      icon={<Pencil size={14} />}
                      onClick={() => setMode('edit')}
                    >
                      Editar
                    </Button>
                  )}
                </h3>
                {mode === 'edit' ? (
                  <OrderEditor
                    order={order}
                    onSaved={setOrder}
                    onClose={() => setMode(null)}
                    footTarget={editFoot}
                  />
                ) : (
                  <ul className="od-items">
                    {order.items.map((i) => (
                      <li
                        key={i.id}
                        className="od-item"
                        data-cancelled={i.status === 'cancelled' || undefined}
                      >
                        <div className="od-item__top">
                          <ItemThumb src={mediaUrl(i.imageId)} name={i.name} size={32} />
                          <div className="od-item__main">
                            <div className="od-item__name">
                              <strong>{i.name}</strong>
                              <span
                                className="od-item__status"
                                data-hue={ITEM_STATUS_HUE[i.status]}
                              >
                                {ITEM_STATUS_LABEL[i.status]}
                              </span>
                              {order.app?.unlinked.includes(i.id) && (
                                <Link
                                  className="od-item__status"
                                  data-hue="amber"
                                  to="/integracoes"
                                >
                                  sem vínculo
                                </Link>
                              )}
                            </div>
                            <ItemExtras item={i} />
                            {i.status !== 'cancelled' && (i.readyAt || i.startedAt) && (
                              <div className="od-item__sub">
                                {i.readyAt
                                  ? `Pronto às ${time(i.readyAt)}`
                                  : `Em preparo desde ${time(i.startedAt!)}`}
                              </div>
                            )}
                            {i.cancelReason && (
                              <div className="od-item__sub">Cancelado: {i.cancelReason}</div>
                            )}
                          </div>
                        </div>
                        <div className="od-item__bottom">
                          <span>
                            {i.unit === 'kg'
                              ? `${qtyLabel(i.quantity, 'kg')} × ${brl(i.unitPrice)}/kg`
                              : `${qty(i.quantity)} UN × ${brl(i.unitPrice)}`}
                          </span>
                          <strong>{brl(i.total)}</strong>
                        </div>
                        {canCancelItem && i.status !== 'cancelled' && (
                          <button
                            type="button"
                            className="od-item__cancel"
                            aria-label={`Cancelar ${i.name}`}
                            onClick={() =>
                              // O último item só sai cancelando o pedido inteiro (regra do servidor).
                              setMode(activeItems > 1 ? { cancelItem: i } : 'cancel')
                            }
                          >
                            <XCircle size={14} aria-hidden /> Cancelar item
                          </button>
                        )}
                        {mode &&
                          typeof mode === 'object' &&
                          'cancelItem' in mode &&
                          mode.cancelItem.id === i.id && (
                            <ReasonForm
                              label={`Motivo do cancelamento de ${i.name} (opcional)`}
                              confirm="Cancelar item"
                              danger
                              optional
                              busy={busy}
                              onCancel={() => setMode(null)}
                              onConfirm={(r) => void cancelItem(i, r)}
                            />
                          )}
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          </div>

          <div className="od-side">
            <OrderSideTabs
              order={order}
              account={
                <>
                  {closeNote && (
                    <p className="od-closed" data-tone={closeNote.tone} role="status">
                      {closeNote.tone === 'success' ? (
                        <CircleCheckBig size={20} aria-hidden />
                      ) : (
                        <Printer size={20} aria-hidden />
                      )}
                      <span>{closeNote.text}</span>
                    </p>
                  )}
                  {inlinePay ? (
                    <>
                      {bill.form}
                      {(order.payments?.length ?? 0) > 0 && paymentsBlock}
                    </>
                  ) : (
                    <>
                      {paymentsBlock}
                      {fiscalBlock}
                    </>
                  )}
                </>
              }
            />
          </div>
          {/* Conta à vista: no celular as ações de apoio vêm depois dela. O histórico e as
              impressões ficam nas abas da coluna do dinheiro (0.322). A nota fiscal só existe
              depois de pago, então sai daqui até lá. */}
          {inlinePay && phone && tools}
          <ReceiptPreview
            target={previewKind ? { kind: 'order', id: order.id, doc: previewKind } : null}
            onClose={() => setPreviewKind(null)}
          />
          <ReceiptFileModal file={receiptView} onClose={() => setReceiptView(null)} />
          {pickCustomer && (
            <OrderCustomerModal
              order={order}
              onClose={() => setPickCustomer(false)}
              onSaved={(o) => {
                setOrder(o);
                setPickCustomer(false);
              }}
            />
          )}
          {profileId && (
            <Suspense fallback={null}>
              <CustomerPanel
                id={profileId}
                onClose={() => setProfileId(null)}
                onChanged={() => void load()}
              />
            </Suspense>
          )}
          {reviewTabPix && tabReceipt && (
            <TabReceiptModal
              receipt={tabReceipt}
              startRejecting={reviewTabPix.reject}
              onClose={() => setReviewTabPix(null)}
              onDone={(closed) => {
                setReviewTabPix(null);
                void tabPix.reload();
                void load();
                // Aprovado e a conta fechou: mostra a conta para imprimir, se quiser.
                if (closed) setTabPrint(tabReceipt.tabId);
              }}
            />
          )}
          <ReceiptPreview
            target={tabPrint ? { kind: 'tab', id: tabPrint } : null}
            onClose={() => setTabPrint(null)}
          />
        </div>
      )}
    </Frame>
  );
}

/** Pedido ainda andando: mostra há quanto tempo foi feito ao lado da hora. */
const OPEN_STATUSES = new Set<Order['status']>([
  'awaiting',
  'new',
  'in_production',
  'ready',
  'dispatched',
]);

const ITEM_STATUS_LABEL: Record<ItemStatus, string> = {
  pending: 'Pendente',
  preparing: 'Em preparo',
  ready: 'Pronto',
  cancelled: 'Cancelado',
};

/**
 * Tons suaves do detalhe do pedido (data-hue → --hue, em ops.css; cores em tokens.css): os de
 * apoio diferenciam ações e dados; os de situação repetem os selos (info, sucesso, aviso, perigo).
 */
const HUES = [
  'blue',
  'violet',
  'teal',
  'green',
  'amber',
  'rose',
  'slate',
  'info',
  'success',
  'warning',
  'danger',
  'brand',
  'neutral',
] as const;
type Hue = (typeof HUES)[number];

const ITEM_STATUS_HUE: Record<ItemStatus, Hue> = {
  pending: 'slate',
  preparing: 'warning',
  ready: 'success',
  cancelled: 'danger',
};

const CHANNEL_HUE: Record<Order['channel'], Hue> = {
  counter: 'blue',
  table: 'teal',
  delivery: 'violet',
  pickup: 'amber',
};

function ChannelIcon({ channel }: { channel: Order['channel'] }) {
  if (channel === 'delivery') return <Bike size={18} />;
  if (channel === 'table') return <UtensilsCrossed size={18} />;
  return <ShoppingBag size={18} />;
}

interface MenuAction {
  label: string;
  icon: ReactNode;
  hue: Hue;
  run(): void;
}

/** Rótulo pequeno em cima, valor embaixo (bloco de informações do pedido). */
function Fact({
  label,
  icon,
  hue,
  wide,
  action,
  children,
}: {
  label: string;
  icon: ReactNode;
  hue?: Hue;
  wide?: boolean;
  /** Botão pequeno ao lado do rótulo (ex.: "Trocar" no cliente, 0.323). */
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="od-fact" data-wide={wide || undefined} data-hue={hue}>
      <span className="od-fact__icon" aria-hidden>
        {icon}
      </span>
      <div>
        <dt>
          {label}
          {action}
        </dt>
        <dd>{children}</dd>
      </div>
    </div>
  );
}

interface Courier {
  id: string;
  name: string;
  phone: string | null;
  active: boolean;
  userId: string | null;
  linkCreatedAt: string | null;
}

/** Entregador sem app (sem PIN/login e sem link): o pedido não chega no celular dele. */
const offApp = (c: Courier) => !c.userId && !c.linkCreatedAt;

/** Escolhe o entregador e despacha sem sair da tela: despachou, vale (sem tela de "Pronto"). */
function DispatchForm({
  order,
  onCancel,
  onDone,
}: {
  order: Order;
  onCancel(): void;
  onDone(): void;
}) {
  const toast = useToast();
  const [couriers, setCouriers] = useState<Courier[] | null>(null);
  const [courierId, setCourierId] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api<Courier[]>('/couriers')
      .then((c) => {
        const active = c.filter((x) => x.active);
        setCouriers(active);
        // Só escolhe sozinho quando há um único entregador: com mais, quem despacha escolhe.
        setCourierId(active.length === 1 ? active[0]!.id : '');
      })
      .catch(() => setCouriers([]));
  }, []);
  async function dispatch() {
    setBusy(true);
    try {
      await api(`/orders/${order.id}/dispatch`, { method: 'POST', json: { courierId } });
      // Despachou, valeu: a corrida já está no app do entregador e a janela volta sozinha.
      const c = couriers?.find((x) => x.id === courierId);
      toast(
        c && offApp(c)
          ? `Pedido #${order.number} saiu com ${c.name.split(' ')[0]} (sem o app: avise pelo WhatsApp)`
          : `Pedido #${order.number} saiu para entrega${c ? ` com ${c.name.split(' ')[0]}` : ''}`,
        'success',
      );
      onDone();
    } catch (e) {
      toast((e as Error).message, 'danger');
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="inline-form">
      <strong>Quem vai levar?</strong>
      {couriers === null ? (
        <Skeleton />
      ) : couriers.length === 0 ? (
        <Alert tone="warning">
          Nenhum entregador ativo. Cadastre em <Link to="/entregas">Entregas</Link>.
        </Alert>
      ) : (
        <label className="cm-field">
          <span className="cm-label">Entregador</span>
          <Select
            className="cm-input"
            value={courierId}
            onChange={(e) => setCourierId(e.target.value)}
          >
            {couriers.length > 1 && <option value="">Escolha o entregador…</option>}
            {couriers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
                {offApp(c) ? ' (sem app)' : ''}
              </option>
            ))}
          </Select>
        </label>
      )}
      <div className="actions-row">
        <Button variant="secondary" onClick={onCancel}>
          Voltar
        </Button>
        <Button loading={busy} disabled={!courierId} onClick={dispatch}>
          Saiu para entrega
        </Button>
      </div>
    </div>
  );
}

/**
 * Cancelar o pedido: painel pequeno que sobe no rodapé do pedido (0.359.6, pedido do David), sem
 * fundo escurecido e sem outra janela por cima. Não é um <dialog>: o resto do pedido segue
 * clicável, e Esc fecha só o painel (não a gaveta).
 */
function CancelSheet({
  number,
  approve,
  busy,
  onClose,
  onConfirm,
}: {
  number: number | string;
  /** Pedido com cancelamento solicitado: o botão aprova. */
  approve: boolean;
  busy?: boolean;
  onClose(): void;
  onConfirm(r: string): void;
}) {
  const [reason, setReason] = useState('');
  const label = approve ? 'Aprovar cancelamento' : 'Cancelar pedido';
  const submit = () => {
    if (!busy) onConfirm(reason.trim());
  };
  return (
    <form
      className="od-cancel-sheet"
      role="group"
      aria-label={label}
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        // Sem isto o Esc chegaria à gaveta e fecharia o pedido inteiro.
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }}
    >
      <p className="od-cancel-sheet__title">
        {approve ? 'Aprovar o cancelamento do pedido' : 'Cancelar o pedido'} #{number}?
      </p>
      <div className="od-cancel-sheet__row">
        <input
          className="cm-input od-cancel-sheet__input"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="Motivo (opcional)"
          aria-label="Motivo do cancelamento (opcional)"
          maxLength={300}
          autoFocus
        />
        <Button type="button" variant="secondary" onClick={onClose}>
          Voltar
        </Button>
        <Button type="submit" variant="danger" loading={busy}>
          {label}
        </Button>
      </div>
    </form>
  );
}

function ReasonForm({
  label,
  confirm,
  danger,
  busy,
  optional,
  onCancel,
  onConfirm,
}: {
  label: string;
  confirm: string;
  danger?: boolean;
  busy?: boolean;
  /** Motivo opcional: confirma mesmo com o campo vazio. */
  optional?: boolean;
  onCancel(): void;
  onConfirm(r: string): void;
}) {
  const [reason, setReason] = useState('');
  return (
    <div className="inline-form">
      <TextField
        label={label}
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        maxLength={300}
        autoFocus
      />
      <div className="actions-row">
        <Button variant="secondary" onClick={onCancel}>
          Voltar
        </Button>
        <Button
          variant={danger ? 'danger' : 'primary'}
          loading={busy}
          disabled={!optional && reason.trim().length < 3}
          onClick={() => onConfirm(reason.trim())}
        >
          {confirm}
        </Button>
      </div>
    </div>
  );
}

function AdjustForm({
  order,
  onDone,
  onCancel,
}: {
  order: Order;
  onDone(o: Order): void;
  onCancel(): void;
}) {
  const canBigDiscount = useCan('orders:discount');
  const [discount, setDiscount] = useState(order.discount.replace('.', ','));
  const [surcharge, setSurcharge] = useState(order.surcharge.replace('.', ','));
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const d = parseBrlInput(discount);
  const s = parseBrlInput(surcharge);
  // Mesmas contas do servidor (OrdersService.adjust), para dizer o motivo antes de tentar.
  const subtotal = toCents(order.subtotal);
  const paid = toCents(order.paidAmount);
  const dc = d ? toCents(d) : 0;
  const total = subtotal - dc + (s ? toCents(s) : 0) + toCents(order.deliveryFee);
  const pct = subtotal > 0 ? (dc * 100) / subtotal : 0;
  const problem = !d
    ? null
    : dc > subtotal
      ? `O desconto passa do valor dos itens (${brl(order.subtotal)}).`
      : total < paid
        ? `Este pedido já tem ${brl(order.paidAmount)} pago. Com esse valor o total ficaria ${brl(fromCents(total))}, menor que o pago: estorne a diferença em Pagamentos antes de dar o desconto.`
        : pct > 10 && !canBigDiscount
          ? 'Desconto acima de 10% só o gerente aplica.'
          : null;
  async function save() {
    setBusy(true);
    setError(null);
    try {
      onDone(
        await api<Order>(`/orders/${order.id}/adjustments`, {
          method: 'PATCH',
          json: { discount: d, surcharge: s, reason },
        }),
      );
    } catch (e) {
      setError(`Não aplicou: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="inline-form">
      {(problem || error) && <Alert tone="danger">{problem ?? error!}</Alert>}
      <div className="two-cols">
        <TextField
          label="Desconto"
          inputMode="decimal"
          value={discount}
          onChange={(e) => {
            setDiscount(e.target.value);
            setError(null);
          }}
          error={!d ? 'Valor inválido' : undefined}
          hint={canBigDiscount ? undefined : 'Acima de 10% exige gerente'}
        />
        <TextField
          label="Acréscimo"
          inputMode="decimal"
          value={surcharge}
          onChange={(e) => {
            setSurcharge(e.target.value);
            setError(null);
          }}
          error={!s ? 'Valor inválido' : undefined}
        />
      </div>
      <TextField
        label="Motivo"
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        maxLength={300}
        hint={reason.trim().length < 3 ? 'Escreva o motivo (pelo menos 3 letras)' : undefined}
      />
      <div className="actions-row">
        {d && s && !problem && <span className="cm-hint">Novo total: {brl(fromCents(total))}</span>}
        <Button variant="secondary" onClick={onCancel}>
          Voltar
        </Button>
        <Button
          loading={busy}
          disabled={!d || !s || !!problem || reason.trim().length < 3}
          onClick={save}
        >
          Aplicar
        </Button>
      </div>
    </div>
  );
}

function RefundForm({
  payment,
  onCancel,
  onDone,
}: {
  payment: Payment;
  onCancel(): void;
  onDone(): void;
}) {
  const toast = useToast();
  const { sessions, sessionId, choose } = useOpenSessions(true);
  const available = toCents(payment.amount) - toCents(payment.refundedAmount);
  const [amount, setAmount] = useState(fromCents(available).replace('.', ','));
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [key] = useState(newIdempotencyKey);
  const a = parseBrlInput(amount);
  async function save() {
    setBusy(true);
    try {
      await api(`/payments/${payment.id}/refunds`, {
        method: 'POST',
        headers: { 'Idempotency-Key': key },
        json: { cashSessionId: sessionId, amount: a, reason },
      });
      toast('Estorno registrado', 'success');
      onDone();
    } catch (e) {
      toast((e as Error).message, 'danger');
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="inline-form">
      <strong>Estornar {paymentLabel(payment)}</strong>
      {sessions?.length === 0 && (
        <Alert tone="warning">Abra um caixa para registrar o estorno.</Alert>
      )}
      <label className="cm-field">
        <span className="cm-label">Caixa</span>
        <Select className="cm-input" value={sessionId} onChange={(e) => choose(e.target.value)}>
          {(sessions ?? []).map((s) => (
            <option key={s.id} value={s.id}>
              {s.registerName} · sessão {s.number}
            </option>
          ))}
        </Select>
      </label>
      <TextField
        label="Valor"
        inputMode="decimal"
        value={amount}
        onChange={(e) => setAmount(e.target.value)}
        error={!a || toCents(a) > available ? `Até ${brl(fromCents(available))}` : undefined}
      />
      <TextField
        label="Motivo"
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        maxLength={300}
      />
      <div className="actions-row">
        <Button variant="secondary" onClick={onCancel}>
          Voltar
        </Button>
        <Button
          variant="danger"
          loading={busy}
          disabled={
            !a ||
            toCents(a) <= 0 ||
            toCents(a) > available ||
            reason.trim().length < 3 ||
            !sessionId
          }
          onClick={save}
        >
          Confirmar estorno
        </Button>
      </div>
    </div>
  );
}

const ACTION_STATUS: Record<AppOrderInfo['actions'][number]['status'], string> = {
  pending: 'na fila',
  sending: 'enviando…',
  sent: 'enviado',
  confirmed: 'confirmado',
  failed: 'falhou',
};

/** Pedido de aplicativo: quem paga, o desconto do aplicativo e o que já foi avisado a ele. */
function AppOrderNote({ app, order }: { app: AppOrderInfo; order: Order }) {
  const failed = app.actions.some((a) => a.status === 'failed');
  const method = app.paymentMethod ? PAYMENT_METHOD_LABELS[app.paymentMethod] : null;
  // Troco calculado (o iFood exige mostrar): "troco para" menos o que o cliente paga na entrega.
  const due = toCents(order.balance);
  const change = changeToBring(order.changeFor, order.balance);
  return (
    <div className="od-note" data-tone={failed || app.unlinkedItems ? 'warning' : undefined}>
      <Smartphone size={15} aria-hidden />
      <div>
        {order.status === 'awaiting' && app.confirmBy && <AcceptDeadline until={app.confirmBy} />}
        <span>
          {app.prepaid
            ? `Pago no aplicativo${method ? ` (${method}${app.paymentBrand ? ` ${app.paymentBrand}` : ''})` : ''}`
            : `Cobrar na entrega${method ? `: ${method}${app.paymentBrand ? ` ${app.paymentBrand}` : ''}` : ''}${
                due > 0 ? ` ${brl(order.balance)}` : ''
              }${change ? `, levar troco de ${brl(change)}` : ''}`}
          {' · '}
          {app.deliveredBy === 'channel' ? 'entrega do aplicativo' : 'entrega da loja'}
          {Number(app.channelDiscount) > 0 &&
            ` · cupom pago pelo aplicativo ${brl(app.channelDiscount)} (volta no repasse)`}
          {Number(app.merchantDiscount) > 0 &&
            ` · cupom pago pela loja ${brl(app.merchantDiscount)}`}
          {app.pickupCode && ` · código de retirada ${app.pickupCode}`}
          {order.taxDocument && ` · CPF/CNPJ na nota ${order.taxDocument}`}
        </span>
        {app.unlinkedItems > 0 && (
          <strong>
            {app.unlinkedItems === 1
              ? '1 item sem vínculo com o cardápio'
              : `${app.unlinkedItems} itens sem vínculo com o cardápio`}
          </strong>
        )}
        {app.actions.length > 0 && (
          <span>
            {app.actions
              .map(
                (a) =>
                  `${CHANNEL_ACTION_LABELS[a.action as ChannelAction] ?? a.action}: ${ACTION_STATUS[a.status]}${
                    a.status === 'failed' && a.lastError ? ` (${a.lastError})` : ''
                  }`,
              )
              .join(' · ')}
          </span>
        )}
      </div>
    </div>
  );
}

/**
 * Complementos do item em tópicos (0.322.1, pedido do David: "muito colorido, por tópicos fica
 * mais minimalista"): as escolhas numa linha, depois uma linha por acréscimo (+ e o valor), uma por
 * retirada (−) e a observação. Texto pequeno e cinza, sem fundo nem cor.
 */
function ItemExtras({ item }: { item: OrderItem }) {
  const { extras, note } = itemExtras(item);
  if (!extras.length && !note) return null;
  const picks = extras.filter((e) => e.kind === 'pick');
  const changes = extras.filter((e) => e.kind !== 'pick');
  return (
    <ul className="od-extras" aria-label={`Detalhes de ${item.name}`}>
      {picks.length > 0 && (
        <li data-kind="pick">
          <span className="od-extras__mark" aria-hidden>
            •
          </span>
          <span>{picks.map((e) => e.label).join(' · ')}</span>
        </li>
      )}
      {changes.map((e) => (
        <li key={e.key} data-kind={e.kind}>
          <span className="od-extras__mark" aria-hidden>
            {e.kind === 'add' ? '+' : '−'}
          </span>
          <span>
            <span className="cm-sr-only">{e.kind === 'add' ? 'Acrescentado: ' : 'Retirado: '}</span>
            {e.label}
          </span>
          {e.price && <span className="od-extras__price cm-num">{brl(e.price)}</span>}
        </li>
      ))}
      {note && (
        <li data-kind="note">
          <span className="od-extras__mark" aria-hidden>
            •
          </span>
          <span>
            <b>Obs.:</b> {note}
          </span>
        </li>
      )}
    </ul>
  );
}
