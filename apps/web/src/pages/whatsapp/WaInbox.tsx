import { fillQuickReply } from '@comandou/shared';
import {
  ArrowLeft,
  BookUser,
  Bot,
  ChevronRight,
  Hand,
  MessageCirclePlus,
  MessageSquareText,
  Phone,
  Search,
  ShoppingBag,
  Sparkles,
  UserRound,
  Wallet,
  X,
  Zap,
} from 'lucide-react';
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useSearchParams } from 'react-router';
import { useAuth, useCan } from '../../app/auth';
import { Alert, Button, Modal, Skeleton, TABLET_MQ, useMedia, useToast } from '../../design-system';
import type { OrderCustomer } from '../../features/customers/CustomerPicker';
import { NewSaleModal } from '../../features/orders/NewSaleModal';
import { SaleMini } from '../../features/orders/SaleMini';
import {
  ChatMessage,
  ChatPane,
  mergeMessages,
  type QuickReply,
} from '../../features/store-chat/ChatKit';
import type { ChatFileKind } from '../../features/store-chat/chat-media';
import { SlideTabs } from '../../features/ui/SlideTabs';
import { api } from '../../lib/api';
import { useRealtime } from '../../lib/realtime';
import { playSound } from '../../lib/sounds';
import type { DiningTable } from '../../lib/types';
import { WaAvatar } from './wa-avatar';
import { ContactsModal, NewChatModal } from './wa-contacts';
import { billBalance, billLabel, OrderStrip, type ChatCustomer, type OpenBill } from './wa-order';
import { QuickRepliesModal } from './wa-quick';
import { phoneText } from './wa-util';
import './wa-inbox.css';

const OrderDetailModal = lazy(() =>
  import('../../features/orders/OrderDetailModal').then((m) => ({ default: m.OrderDetailModal })),
);
/** Fechar conta da comanda da mesa (a mesma janela do PDV e do Salão). */
const TabModal = lazy(() =>
  import('../../features/salon/TabModal').then((m) => ({ default: m.TabModal })),
);
/** Ficha do cliente (a mesma da tela Clientes), aberta pelo nome ou pela foto da conversa. */
const CustomerPanel = lazy(() =>
  import('../customers/CustomersPage').then((m) => ({ default: m.CustomerPanel })),
);

/* ------------------------------------------------------------------ tipos da API */

type Author = 'customer' | 'ai' | 'staff' | 'phone' | 'system';
export interface InboxState {
  available: boolean;
  enabled: boolean;
  ai: boolean;
  agentName: string | null;
  /** Nome e link do cardápio da loja: {loja} e {link} das respostas rápidas. */
  storeName?: string | null;
  storeUrl?: string | null;
}
interface InboxChat {
  id: string;
  key: string;
  phone: string | null;
  name: string | null;
  customerName: string | null;
  lastAt: string;
  lastPreview: string;
  lastAuthor: Author | null;
  unread: number;
  aiPaused: boolean;
  aiPausedUntil: string | null;
  handoff: boolean;
  hasAvatar?: boolean | null;
  avatarAt?: string | null;
}
export interface InboxMessage {
  id: string;
  direction: 'in' | 'out';
  author: Author;
  kind: string;
  body: string;
  status: 'received' | 'sent' | 'failed';
  error: string | null;
  createdAt: string;
  staffName: string | null;
  media: {
    url: string;
    mime: string;
    seconds: number | null;
    name?: string | null;
    bytes?: number;
  } | null;
  transcript?: string | null;
  /** Reações do WhatsApp: a do cliente e a da loja (pelo celular). */
  reactions?: { customer?: string; store?: string } | null;
}

type Filter = 'all' | 'unread' | 'team' | 'ai';

/** Venda começada pela conversa (0.383): de quem é e como está, para a caixinha minimizada. */
interface ChatSale {
  chatId: string;
  /** Nova venda = componente novo (o carrinho da anterior não vaza). */
  key: number;
  name: string;
  customer: OrderCustomer;
  open: boolean;
  items: number;
  total: number;
}

/** Só os dígitos do número, sem o 55 do Brasil (como o campo Cliente da venda guarda). */
function localPhone(phone: string | null) {
  let d = (phone ?? '').replace(/\D/g, '');
  if ((d.length === 12 || d.length === 13) && d.startsWith('55')) d = d.slice(2);
  return d;
}

interface FoundContact {
  phone: string;
  name: string | null;
  source: 'agenda' | 'cliente';
  chatId: string | null;
}

/* ------------------------------------------------------------------ util */

const displayName = (c: InboxChat) =>
  c.customerName || c.name || (c.phone ? phoneText(c.phone) : 'Contato do WhatsApp');

/** "14:32", "Ontem", "seg.", "12/11" (lista de conversas, como no WhatsApp). */
function when(iso: string) {
  const d = new Date(iso);
  const now = new Date();
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(now) - day(d)) / 86_400_000);
  if (diff === 0) return d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  if (diff === 1) return 'Ontem';
  if (diff < 7) return d.toLocaleDateString('pt-BR', { weekday: 'short' });
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
}

const hm = (iso: string) =>
  new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

const KIND_LABEL: Record<string, string> = {
  image: '📷 Foto',
  audio: '🎤 Áudio',
  video: '🎥 Vídeo',
  document: '📄 Documento',
  sticker: '🖼️ Figurinha',
  location: '📍 Localização',
  contact: '👤 Contato',
  other: 'Mensagem',
};

/** Mensagem da API no formato do kit de conversa (balões, cores e rótulos). */
/** Como mostrar o arquivo da mensagem: foto, vídeo e áudio tocam; o resto é documento (0.351). */
export function mediaKind(mime: string, name?: string | null): ChatFileKind {
  if (mime.startsWith('audio/')) return 'audio';
  if (mime.startsWith('video/')) return 'video';
  if (/^image\/(jpeg|png|webp|gif)$/.test(mime) && !name) return 'image';
  return 'document';
}

export function toChat(m: InboxMessage, agentName: string | null): ChatMessage {
  const media = m.media;
  const label = KIND_LABEL[m.kind];
  // Sem o arquivo (vídeo, documento, foto que não baixou, cartão do cardápio da IA): o tipo
  // aparece escrito, com a legenda embaixo. Documento sem legenda chega com o nome do arquivo no texto (a IA e a lista leem): no cartão
  // o nome já aparece, então não repete embaixo.
  const body =
    !media && m.kind !== 'text' && label
      ? `${label}${m.body ? `\n${m.body}` : ''}`
      : media?.name && m.body?.trim() === media.name
        ? ''
        : m.body;
  const ai = agentName?.trim() || 'Assistente';
  return {
    id: m.id,
    sender: m.direction === 'in' ? 'customer' : 'staff',
    authorName:
      m.author === 'staff'
        ? m.staffName
        : m.author === 'ai'
          ? `${ai} (IA)`
          : m.author === 'system'
            ? 'Aviso automático'
            : m.author === 'phone'
              ? 'Celular da loja'
              : null,
    body,
    file: media
      ? {
          id: m.id,
          kind: mediaKind(media.mime, media.name),
          url: media.url,
          width: null,
          height: null,
          size: media.bytes ?? 0,
          seconds: media.seconds,
          name: media.name ?? null,
          mime: media.mime,
        }
      : null,
    fileGone: null,
    orderNumber: null,
    orderId: null,
    createdAt: m.createdAt,
    tone:
      m.author === 'ai'
        ? 'ai'
        : m.author === 'system'
          ? 'auto'
          : m.author === 'phone'
            ? 'phone'
            : undefined,
    tag:
      m.author === 'ai'
        ? `✦ ${ai} · IA`
        : m.author === 'system'
          ? 'Aviso automático'
          : m.author === 'phone'
            ? 'Pelo celular da loja'
            : null,
    failed: m.status === 'failed' ? m.error || 'o WhatsApp não confirmou' : null,
    transcript: m.transcript ?? null,
    reactions: [
      ...(m.reactions?.customer ? [{ emoji: m.reactions.customer, mine: false }] : []),
      ...(m.reactions?.store ? [{ emoji: m.reactions.store, mine: true }] : []),
    ],
  };
}

/* ------------------------------------------------------------------ conversa */

function Conversation({
  id,
  state,
  quick,
  onEditQuick,
  onBack,
  onChanged,
  sale,
  onSale,
  dealSlot,
}: {
  id: string;
  state: InboxState;
  quick: QuickReply[];
  onEditQuick(): void;
  onBack(): void;
  onChanged(): void;
  /** Venda desta conversa minimizada: o botão vira "Retomar pedido". */
  sale: 'none' | 'here';
  /** Novo pedido para o cliente da conversa (abre a venda do PDV com ele escolhido). */
  onSale(name: string, customer: OrderCustomer): void;
  /** Notebook: lugar na linha das abas onde ficam o Novo pedido e o Fechar conta. */
  dealSlot?: HTMLElement | null;
}) {
  const toast = useToast();
  const myName = useAuth().me?.user.name ?? null;
  const [chat, setChat] = useState<InboxChat | null>(null);
  const [messages, setMessages] = useState<ChatMessage[] | null>(null);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const changed = useRef(onChanged);
  changed.current = onChanged;
  const loaded = useRef(false);
  const agent = state.agentName;
  const head = useRef<HTMLElement>(null);
  const canOrders = useCan('orders:read');
  const [customer, setCustomer] = useState<ChatCustomer | null>(null);
  const [orderId, setOrderId] = useState<string | null>(null);
  const canCustomers = useCan('customers:read');
  const [profileId, setProfileId] = useState<string | null>(null);
  const canSell = useCan('orders:write');
  const canPay = useCan('payments:create');
  /** Fechar conta com mais de uma conta aberta: a lista para escolher. */
  const [billsOpen, setBillsOpen] = useState(false);
  const [payOrder, setPayOrder] = useState<string | null>(null);
  const [tabId, setTabId] = useState<string | null>(null);
  const [tables, setTables] = useState<DiningTable[]>([]);

  /**
   * Reagir com emoji (0.306): a reação aparece na hora no balão e vai pelo WhatsApp; se o
   * WhatsApp não confirmar, volta como estava. O mesmo emoji de novo tira.
   */
  async function react(m: ChatMessage, emoji: string) {
    const before = m.reactions ?? [];
    const mineNow = before.find((r) => r.mine)?.emoji ?? null;
    const next = mineNow === emoji ? null : emoji;
    const put = (reactions: ChatMessage['reactions']) =>
      setMessages((x) => (x ? x.map((y) => (y.id === m.id ? { ...y, reactions } : y)) : x));
    put([...before.filter((r) => !r.mine), ...(next ? [{ emoji: next, mine: true }] : [])]);
    try {
      await api(`/messaging/inbox/messages/${m.id}/react`, { method: 'POST', json: { emoji } });
    } catch (e) {
      put(before);
      toast((e as Error).message || 'Não deu para reagir agora', 'danger');
    }
  }

  // Cliente e pedido do topo: na abertura, e de novo quando um pedido muda (o cliente acabou de
  // pedir, a cozinha mudou a situação).
  const loadCustomer = useCallback(
    () =>
      void api<ChatCustomer>(`/messaging/inbox/chats/${id}/customer`)
        .then(setCustomer)
        .catch(() => undefined),
    [id],
  );
  useEffect(() => {
    setCustomer(null);
    loadCustomer();
  }, [loadCustomer]);
  const orderTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(orderTimer.current), []);

  const markRead = useCallback(() => {
    if (document.visibilityState !== 'visible') return;
    void api(`/messaging/inbox/chats/${id}/read`, { method: 'POST' })
      .then(() => changed.current())
      .catch(() => undefined);
  }, [id]);

  const loadChat = useCallback(async () => {
    const c = await api<InboxChat>(`/messaging/inbox/chats/${id}`);
    setChat(c);
    if (c.unread > 0) markRead();
    return c;
  }, [id, markRead]);

  const load = useCallback(async () => {
    try {
      const [, r] = await Promise.all([
        loadChat(),
        api<{ messages: InboxMessage[]; more: boolean }>(`/messaging/inbox/chats/${id}/messages`),
      ]);
      const list = r.messages.map((m) => toChat(m, agent));
      // Recarregar (voltou para a aba, reconectou) junta o que chegou sem perder o que já estava.
      if (!loaded.current) setMore(r.more);
      loaded.current = true;
      setMessages((old) => (old ? mergeMessages(old, list) : list));
    } catch (e) {
      toast((e as Error).message, 'danger');
    }
  }, [id, agent, loadChat, toast]);

  useEffect(() => {
    loaded.current = false;
    setChat(null);
    setMessages(null);
  }, [id]);
  useEffect(() => {
    void load();
  }, [load]);

  useRealtime(
    (e) => {
      if (e.type === 'wa.message' && e.chatId === id)
        void api<{ chatId: string; message: InboxMessage }>(
          `/messaging/inbox/messages/${e.messageId}`,
        )
          .then((r) => {
            setMessages((old) => mergeMessages(old ?? [], [toChat(r.message, agent)]));
            if (r.message.direction === 'in') markRead();
          })
          .catch(() => undefined);
      else if (e.type === 'wa.chat' && e.chatId === id) void loadChat().catch(() => undefined);
      else if (e.type === 'order.changed' || e.type === 'tab.changed') {
        window.clearTimeout(orderTimer.current);
        orderTimer.current = window.setTimeout(loadCustomer, 800);
      }
    },
    () => {
      void load();
      loadCustomer();
    },
  );

  // Abriu a conversa: o topo (quem é o cliente e o pedido) fica à vista, mesmo em tela baixa.
  const ready = !!chat && !!messages;
  useEffect(() => {
    if (ready) head.current?.scrollIntoView({ block: 'nearest' });
  }, [ready]);

  useEffect(() => {
    const onVis = () => document.visibilityState === 'visible' && void load();
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [load]);

  async function setAi(paused: boolean) {
    setBusy(true);
    try {
      setChat(
        await api<InboxChat>(`/messaging/inbox/chats/${id}/ai`, {
          method: 'POST',
          json: { paused },
        }),
      );
      toast(
        paused
          ? 'Você assumiu: a IA fica quieta nesta conversa'
          : 'Conversa devolvida: a IA volta a responder na próxima mensagem',
        'success',
      );
      onChanged();
    } catch (e) {
      toast((e as Error).message, 'danger');
    } finally {
      setBusy(false);
    }
  }

  const bills = customer?.open ?? [];
  const actRef = useRef<{ sale(): void; close(): void }>({ sale() {}, close() {} });
  // F2 = Novo pedido e F4 = Fechar conta (no computador), com a conversa aberta e nenhuma janela
  // por cima.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.key !== 'F2' && e.key !== 'F4') || e.repeat) return;
      if (document.querySelector('dialog[open]')) return;
      e.preventDefault();
      if (e.key === 'F2') actRef.current.sale();
      else actRef.current.close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  function closeBill(b: OpenBill) {
    setBillsOpen(false);
    if (b.kind === 'order') {
      setPayOrder(b.id);
      return;
    }
    setTabId(b.id);
    void api<DiningTable[]>('/tables')
      .then(setTables)
      .catch(() => setTables([]));
  }

  if (!chat || !messages)
    return (
      <div className="wab__empty">
        <Skeleton variant="chat" />
      </div>
    );
  const name = displayName(chat);
  /** Cliente da venda: o cadastro ligado ao número, senão o nome do WhatsApp com o número. */
  const saleCustomer: OrderCustomer = {
    id: customer?.customerId ?? null,
    name: (customer?.name || chat.customerName || chat.name || '').trim(),
    phone: localPhone(chat.phone),
  };
  const startSale = () => {
    if (canSell) onSale(name, saleCustomer);
  };
  const closeAccount = () => {
    if (!canPay) return;
    if (!customer) return;
    if (bills.length === 0) {
      toast(`${name} não tem conta em aberto agora.`);
      return;
    }
    if (bills.length === 1) closeBill(bills[0]!);
    else setBillsOpen(true);
  };
  actRef.current = { sale: startSale, close: closeAccount };
  const one = bills.length === 1 ? bills[0]! : null;
  const deal =
    canSell || canPay ? (
      <div className="wab__deal" role="group" aria-label="Pedido e conta do cliente">
        {canSell && (
          <Button
            variant="secondary"
            size="sm"
            className="wab__deal-btn"
            title={
              sale === 'here'
                ? 'Voltar para a venda minimizada (F2)'
                : 'Novo pedido para este cliente (F2)'
            }
            onClick={startSale}
          >
            <ShoppingBag size={16} aria-hidden />
            <span className="wab__deal-text">
              {sale === 'here' ? 'Retomar pedido' : 'Novo pedido'}
            </span>
          </Button>
        )}
        {canPay && (
          <Button
            variant="secondary"
            size="sm"
            className="wab__deal-btn"
            disabled={!customer}
            aria-label={
              one
                ? `Fechar conta, ${billLabel(one)}, ${billBalance(one)}`
                : bills.length > 1
                  ? `Fechar conta, ${bills.length} contas abertas`
                  : 'Fechar conta'
            }
            title={
              bills.length === 0
                ? 'Fechar conta (F4): nenhuma conta aberta deste número'
                : 'Fechar conta deste cliente (F4)'
            }
            onClick={closeAccount}
          >
            <Wallet size={16} aria-hidden />
            <span className="wab__deal-text">Fechar conta</span>
            {one && <span className="wab__deal-sum cm-num">{billBalance(one)}</span>}
            {bills.length > 1 && <span className="wab__deal-count">{bills.length}</span>}
          </Button>
        )}
      </div>
    ) : null;
  const until = chat.aiPausedUntil ? new Date(chat.aiPausedUntil) : null;
  const soon = until && until.getTime() - Date.now() < 24 * 3_600_000;
  const face = (
    <WaAvatar
      chatId={chat.id}
      seed={chat.key}
      name={name}
      hasAvatar={chat.hasAvatar}
      avatarAt={chat.avatarAt}
    />
  );
  const bigFace = (
    <WaAvatar
      chatId={chat.id}
      seed={chat.key}
      name={name}
      hasAvatar={chat.hasAvatar}
      avatarAt={chat.avatarAt}
      size={42}
    />
  );
  // Cliente cadastrado com este número: tocar no nome ou na foto abre a ficha dele ao lado.
  const customerId = customer?.customerId;
  const profile = canCustomers && customerId ? () => setProfileId(customerId) : null;
  return (
    <div className="wab__conv">
      <header className="wab__head" ref={head}>
        <div className="wab__head-row">
          <button type="button" className="wab__back" aria-label="Voltar" onClick={onBack}>
            <ArrowLeft size={20} />
          </button>
          {profile ? (
            <button
              type="button"
              className="wab__face-btn"
              aria-label={`Abrir a ficha de ${name}`}
              title="Ver o perfil do cliente"
              onClick={profile}
            >
              {bigFace}
            </button>
          ) : (
            bigFace
          )}
          <div className="wab__who">
            {profile ? (
              <button
                type="button"
                className="wab__name-btn"
                title="Ver o perfil do cliente"
                onClick={profile}
              >
                <strong>{name}</strong>
              </button>
            ) : (
              <strong>{name}</strong>
            )}
            <small>
              {chat.phone && (
                <a href={`tel:+${chat.phone}`} title="Ligar">
                  <Phone size={12} aria-hidden /> {phoneText(chat.phone)}
                </a>
              )}
              {customer?.customerId && (
                <span className="wab__fact" title="Pedidos deste número">
                  {customer.orders === 0
                    ? 'Cliente sem pedidos'
                    : customer.orders === 1
                      ? '1 pedido'
                      : `${customer.orders} pedidos`}
                </span>
              )}
              {state.ai &&
                (chat.aiPaused ? (
                  <span className="wab__state" data-tone={chat.handoff ? 'alert' : 'team'}>
                    <UserRound size={12} aria-hidden />
                    {chat.handoff ? 'A IA chamou a equipe' : 'Com a equipe'}
                    {until &&
                      ` até ${soon ? hm(until.toISOString()) : until.toLocaleDateString('pt-BR')}`}
                  </span>
                ) : (
                  <span className="wab__state" data-tone="ai">
                    <Sparkles size={12} aria-hidden /> {agent || 'IA'} atendendo
                  </span>
                ))}
            </small>
          </div>
          {dealSlot ? deal && createPortal(deal, dealSlot) : deal}
          {state.ai && (
            <div className="wab__actions">
              {chat.aiPaused ? (
                <Button
                  variant="secondary"
                  size="sm"
                  loading={busy}
                  aria-label="Devolver para a IA"
                  title="Devolver para a IA"
                  onClick={() => void setAi(false)}
                >
                  <Bot size={16} />
                  <span className="wab__btn-text">Devolver para a IA</span>
                </Button>
              ) : (
                <Button
                  variant="secondary"
                  size="sm"
                  loading={busy}
                  aria-label="Assumir conversa"
                  title="Assumir conversa (a IA fica quieta)"
                  onClick={() => void setAi(true)}
                >
                  <Hand size={16} />
                  <span className="wab__btn-text">Assumir conversa</span>
                </Button>
              )}
            </div>
          )}
        </div>
        {customer?.order && (
          <OrderStrip order={customer.order} onOpen={canOrders ? setOrderId : undefined} />
        )}
      </header>
      <ChatPane
        key={id}
        side="staff"
        names={{ customer: name }}
        messages={messages}
        hasMore={more}
        autoFocus
        voice
        whatsappFormat
        allowVideo
        allowFiles
        maxVideoBytes={16 * 1024 * 1024}
        imageType="image/jpeg"
        quickReplies={quick}
        onEditQuickReplies={onEditQuick}
        fillQuick={(b) =>
          fillQuickReply(b, {
            cliente: customer?.name || chat.customerName || chat.name,
            loja: state.storeName,
            link: state.storeUrl,
          })
        }
        audioFace={(m) => (m.sender === 'customer' ? face : undefined)}
        jumpButton={false}
        onReact={state.available && state.enabled ? (m, emoji) => void react(m, emoji) : undefined}
        myName={myName}
        disabled={!state.available || !state.enabled}
        disabledHint={
          <span>
            Conecte o WhatsApp em <strong>Conexão e avisos</strong> para responder por aqui.
          </span>
        }
        onLoadMore={async () => {
          const first = messages[0];
          if (!first) return;
          const r = await api<{ messages: InboxMessage[]; more: boolean }>(
            `/messaging/inbox/chats/${id}/messages?before=${encodeURIComponent(first.createdAt)}`,
          );
          setMessages((x) =>
            mergeMessages(
              r.messages.map((m) => toChat(m, agent)),
              x ?? [],
            ),
          );
          setMore(r.more);
        }}
        uploadPath="/messaging/inbox/uploads"
        send={async (input) =>
          toChat(
            await api<InboxMessage>(`/messaging/inbox/chats/${id}/messages`, {
              method: 'POST',
              json: {
                ...(input.body ? { text: input.body } : {}),
                ...(input.fileId ? { mediaId: input.fileId } : {}),
                ...(input.seconds ? { seconds: input.seconds } : {}),
              },
            }),
            agent,
          )
        }
        onSent={(m) => {
          setMessages((x) => mergeMessages(x ?? [], [m]));
          void loadChat().catch(() => undefined);
          onChanged();
        }}
        onTyping={() =>
          void api(`/messaging/inbox/chats/${id}/typing`, { method: 'POST', json: {} }).catch(
            () => 0,
          )
        }
        onError={(m) => toast(m, 'danger')}
        placeholder="Mensagem"
        empty={<p className="wab__hint">Nenhuma mensagem ainda.</p>}
      />
      {orderId && (
        <Suspense fallback={null}>
          <OrderDetailModal orderId={orderId} onClose={() => setOrderId(null)} />
        </Suspense>
      )}
      {payOrder && (
        <Suspense fallback={null}>
          <OrderDetailModal
            orderId={payOrder}
            openPay
            onClose={() => {
              setPayOrder(null);
              loadCustomer();
            }}
          />
        </Suspense>
      )}
      {tabId && (
        <Suspense fallback={null}>
          <TabModal
            tabId={tabId}
            tables={tables}
            intent="close"
            onClose={() => {
              setTabId(null);
              loadCustomer();
            }}
            onChanged={loadCustomer}
            onBillRequested={() => undefined}
          />
        </Suspense>
      )}
      <Modal open={billsOpen} title={`Fechar conta de ${name}`} onClose={() => setBillsOpen(false)}>
        <p className="wab__modal-hint">
          Este número tem {bills.length} contas em aberto. Escolha qual fechar.
        </p>
        <ul className="wab-bills">
          {bills.map((b) => (
            <li key={`${b.kind}-${b.id}`}>
              <button type="button" className="wab-bills__item" onClick={() => closeBill(b)}>
                <span className="wab-bills__text">
                  <strong>{billLabel(b)}</strong>
                  <small>
                    {b.kind === 'tab' ? 'Comanda da mesa' : 'Pedido'} · aberto{' '}
                    {new Date(b.createdAt).toLocaleString('pt-BR', {
                      day: '2-digit',
                      month: '2-digit',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </small>
                </span>
                <span className="wab-bills__sum cm-num">{billBalance(b)}</span>
                <ChevronRight size={16} aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      </Modal>
      {profileId && (
        <Suspense fallback={null}>
          <CustomerPanel
            id={profileId}
            onClose={() => setProfileId(null)}
            onChanged={loadCustomer}
          />
        </Suspense>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ caixa */

const PREFIX: Partial<Record<Author, string>> = {
  staff: 'Você: ',
  ai: 'IA: ',
  phone: 'Você: ',
  system: 'Aviso: ',
};

/**
 * Caixa de conversas do WhatsApp da loja (0.303): a lista à esquerda e a conversa à direita, no
 * jeito do WhatsApp Web; no celular, uma coisa de cada vez (a conversa ocupa a tela). A conversa
 * aberta fica no endereço (?c=), então o "voltar" do celular volta para a lista.
 */
export function WaInbox({ state, dealSlot }: { state: InboxState; dealSlot?: HTMLElement | null }) {
  const [params, setParams] = useSearchParams();
  const current = params.get('c');
  const [filter, setFilter] = useState<Filter>('all');
  const [q, setQ] = useState('');
  const [list, setList] = useState<InboxChat[] | null>(null);
  const [quick, setQuick] = useState<QuickReply[]>([]);
  const [editQuick, setEditQuick] = useState(false);
  const [newChat, setNewChat] = useState<{ phone: string } | null>(null);
  const [contacts, setContacts] = useState(false);
  const seenUnread = useRef<number | null>(null);
  const connected = state.available && state.enabled;
  const toast = useToast();

  /**
   * Venda aberta pela conversa (0.383, pedido do David): a mesma Nova venda do PDV, já com o
   * cliente da conversa. Minimizar tira a janela da frente e mostra a caixinha que arrasta pela
   * tela; o componente segue montado, então Retomar volta com tudo o que estava escolhido.
   */
  const [sale, setSaleState] = useState<ChatSale | null>(null);
  const saleRef = useRef<ChatSale | null>(null);
  const setSale = (next: ChatSale | null | ((s: ChatSale | null) => ChatSale | null)) => {
    const v = typeof next === 'function' ? next(saleRef.current) : next;
    saleRef.current = v;
    setSaleState(v);
  };
  function startSale(chatId: string, name: string, customer: OrderCustomer) {
    const s = saleRef.current;
    if (s?.chatId === chatId) {
      setSale({ ...s, open: true });
      return;
    }
    if (
      s &&
      s.items > 0 &&
      !window.confirm(
        `O pedido de ${s.name} está minimizado com ${s.items} ${s.items === 1 ? 'item' : 'itens'}. Descartar e começar o de ${name}?`,
      )
    )
      return;
    setSale({ chatId, key: Date.now(), name, customer, open: true, items: 0, total: 0 });
  }
  function resumeSale() {
    const s = saleRef.current;
    if (!s) return;
    if (current !== s.chatId) open(s.chatId);
    setSale({ ...s, open: true });
  }
  function discardSale() {
    const s = saleRef.current;
    if (!s) return;
    if (
      s.items > 0 &&
      !window.confirm(`Descartar o pedido de ${s.name}? Os itens escolhidos saem.`)
    )
      return;
    setSale(null);
  }

  const open = useCallback(
    (id: string | null) => {
      const next = new URLSearchParams(params);
      if (id) next.set('c', id);
      else next.delete('c');
      // Abrir empilha (o voltar do celular fecha a conversa); trocar ou fechar não empilha.
      setParams(next, { replace: !!current });
    },
    [params, setParams, current],
  );

  // Veio do pedido com o telefone do cliente (?tel=, 0.323): abre a conversa dele; se ainda não
  // tem conversa, já abre o "nova conversa" com o número.
  const tel = params.get('tel');
  useEffect(() => {
    if (!tel) return;
    const digits = tel.replace(/\D/g, '');
    const next = new URLSearchParams(params);
    next.delete('tel');
    const key = digits.slice(-8);
    void api<InboxChat[]>(`/messaging/inbox/chats?q=${encodeURIComponent(key)}`)
      .catch(() => [] as InboxChat[])
      .then((l) => {
        const hit = l.find((c) => (c.phone ?? c.key).replace(/\D/g, '').endsWith(key));
        if (hit) next.set('c', hit.id);
        setParams(next, { replace: true });
        if (!hit && connected) setNewChat({ phone: digits });
      });
    // Só ao chegar com o número.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tel]);

  const load = useCallback(() => {
    const qs = new URLSearchParams();
    if (q.trim()) qs.set('q', q.trim());
    if (filter !== 'all') qs.set('filter', filter);
    void api<InboxChat[]>(`/messaging/inbox/chats?${qs}`)
      .then((l) => {
        setList(l);
        // Cliente escreveu e a aba está em outro lugar: um toque curto.
        const total = l.reduce((a, c) => a + c.unread, 0);
        if (seenUnread.current !== null && total > seenUnread.current) playSound('message');
        seenUnread.current = total;
      })
      .catch(() => setList((x) => x ?? []));
  }, [q, filter]);

  useEffect(() => {
    const t = window.setTimeout(load, q ? 250 : 0);
    return () => window.clearTimeout(t);
  }, [load, q]);

  // Buscando: os contatos importados (e clientes) que ainda não têm conversa aparecem embaixo,
  // conforme digita, para começar a conversa com um toque.
  const [found, setFound] = useState<FoundContact[]>([]);
  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) {
      setFound([]);
      return;
    }
    let live = true;
    const t = window.setTimeout(() => {
      void api<{ contacts: FoundContact[] }>(
        `/messaging/inbox/contacts?${new URLSearchParams({ q: term })}`,
      )
        .then((r) => live && setFound(r.contacts.filter((c) => !c.chatId).slice(0, 30)))
        .catch(() => live && setFound([]));
    }, 250);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [q]);
  useEffect(() => {
    void api<QuickReply[]>('/messaging/quick-replies')
      .then(setQuick)
      .catch(() => undefined);
  }, []);

  // Celular e tablet: a lista sozinha e a conversa escolhida na tela inteira (05/12, pedido do
  // David: no iPad ela abria só no canto, ao lado da lista).
  const narrow = useMedia('(max-width: 760px)');
  const tablet = useMedia(TABLET_MQ);
  const stack = narrow || tablet;

  const timer = useRef<number | undefined>(undefined);
  useRealtime((e) => {
    if (e.type !== 'wa.message' && e.type !== 'wa.chat') return;
    // Rajada de mensagens (a IA respondendo em partes): uma recarga só.
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(load, 200);
  }, load);

  return (
    <div
      className="wab"
      data-open={current ? '' : undefined}
      data-stack={stack || undefined}
      data-search-id="secao-mensagens"
    >
      <aside className="wab__list" aria-label="Conversas">
        <div className="wab__tools">
          <div className="wab__tools-row">
            <label className="wab__search">
              <Search size={16} aria-hidden />
              <input
                type="search"
                placeholder="Pesquisar nome ou número"
                value={q}
                enterKeyHint="search"
                onChange={(e) => setQ(e.target.value)}
                aria-label="Buscar conversa ou contato"
              />
              {q && (
                <button
                  type="button"
                  className="wab__search-clear"
                  aria-label="Limpar busca"
                  onClick={() => setQ('')}
                >
                  <X size={14} />
                </button>
              )}
            </label>
            <button
              type="button"
              className="wab__icon-btn"
              aria-label="Nova conversa"
              title="Nova conversa"
              disabled={!connected}
              onClick={() => setNewChat({ phone: '' })}
            >
              <MessageCirclePlus size={20} />
            </button>
            <button
              type="button"
              className="wab__icon-btn"
              aria-label="Contatos"
              title="Contatos (importar a agenda do celular)"
              onClick={() => setContacts(true)}
            >
              <BookUser size={19} />
            </button>
            <button
              type="button"
              className="wab__icon-btn"
              aria-label="Respostas rápidas"
              title="Respostas rápidas"
              onClick={() => setEditQuick(true)}
            >
              <Zap size={19} />
            </button>
          </div>
          <SlideTabs
            size="sm"
            label="Filtrar conversas"
            value={filter}
            onChange={(v) => setFilter(v as Filter)}
            tabs={[
              { value: 'all', label: 'Todas' },
              { value: 'unread', label: 'Não lidas' },
              ...(state.ai
                ? [
                    { value: 'team' as const, label: 'Com a equipe' },
                    { value: 'ai' as const, label: 'Com a IA' },
                  ]
                : []),
            ]}
          />
        </div>
        {!list ? (
          <div className="wab__empty">
            <Skeleton />
          </div>
        ) : list.length === 0 && found.length === 0 ? (
          <div className="wab__empty">
            <MessageCirclePlus size={30} aria-hidden />
            <p>
              {q || filter !== 'all'
                ? 'Nenhuma conversa ou contato com esse nome ou número.'
                : 'As conversas do WhatsApp da loja aparecem aqui assim que um cliente escrever.'}
            </p>
          </div>
        ) : (
          <ul>
            {list.map((c) => {
              const name = displayName(c);
              return (
                <li key={c.id}>
                  <button
                    type="button"
                    className="wab__item"
                    aria-current={c.id === current || undefined}
                    data-unread={c.unread > 0 || undefined}
                    onClick={() => open(c.id)}
                  >
                    <WaAvatar
                      chatId={c.id}
                      seed={c.key}
                      name={name}
                      hasAvatar={c.hasAvatar}
                      avatarAt={c.avatarAt}
                    />
                    <span className="wab__item-text">
                      <span className="wab__item-top">
                        <strong>{name}</strong>
                        <time dateTime={c.lastAt}>{when(c.lastAt)}</time>
                      </span>
                      <span className="wab__item-bottom">
                        <span className="wab__preview">
                          {c.lastAuthor && PREFIX[c.lastAuthor] && (
                            <span className="wab__prefix" data-author={c.lastAuthor}>
                              {PREFIX[c.lastAuthor]}
                            </span>
                          )}
                          {c.lastPreview}
                        </span>
                        {state.ai && c.aiPaused && (
                          <span
                            className="wab__chip"
                            data-tone={c.handoff ? 'alert' : 'team'}
                            title={c.handoff ? 'A IA chamou a equipe' : 'Com a equipe'}
                          >
                            {c.handoff ? 'Chamou' : 'Equipe'}
                          </span>
                        )}
                        {c.unread > 0 && <b className="wab__count">{c.unread}</b>}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
            {found.length > 0 && (
              <li className="wab__section" aria-hidden>
                Contatos
              </li>
            )}
            {found.map((c) => {
              const name = c.name || phoneText(c.phone);
              return (
                <li key={`ct-${c.phone}`}>
                  <button
                    type="button"
                    className="wab__item"
                    disabled={!connected}
                    onClick={() => setNewChat({ phone: c.phone })}
                  >
                    <WaAvatar seed={c.phone} name={name} hasAvatar={false} />
                    <span className="wab__item-text">
                      <span className="wab__item-top">
                        <strong>{name}</strong>
                        <span className="wab__item-new">Conversar</span>
                      </span>
                      <span className="wab__item-bottom">
                        <span className="wab__preview">
                          {c.name ? `${phoneText(c.phone)} · ` : ''}
                          {c.source === 'cliente' ? 'Cliente' : 'Agenda do celular'}
                        </span>
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </aside>
      <section className="wab__main">
        {!state.available && (
          <Alert tone="warning">
            A caixa de conversas funciona com o WhatsApp conectado pelo QR Code.
          </Alert>
        )}
        {current ? (
          <Conversation
            key={current}
            id={current}
            state={state}
            quick={quick}
            onEditQuick={() => setEditQuick(true)}
            onBack={() => open(null)}
            onChanged={load}
            sale={sale && !sale.open && sale.chatId === current ? 'here' : 'none'}
            onSale={(name, customer) => startSale(current, name, customer)}
            dealSlot={stack ? null : dealSlot}
          />
        ) : (
          <div className="wab__empty wab__empty--main">
            <span className="wab__hero" aria-hidden>
              <MessageSquareText size={34} />
            </span>
            <strong>Conversas do WhatsApp da loja</strong>
            <p>
              Escolha uma conversa para responder por texto, foto ou áudio.
              {state.ai && ' Os balões roxos são da IA; responder por aqui deixa a IA quieta.'}
            </p>
          </div>
        )}
      </section>
      <QuickRepliesModal
        open={editQuick}
        list={quick}
        store={{ name: state.storeName ?? null, url: state.storeUrl ?? null }}
        onClose={() => setEditQuick(false)}
        onSaved={setQuick}
      />
      <ContactsModal
        open={contacts}
        canImport={connected}
        onClose={() => setContacts(false)}
        onOpenChat={(id) => {
          setContacts(false);
          open(id);
        }}
        onNewChat={(phone) => {
          setContacts(false);
          if (connected) setNewChat({ phone });
        }}
      />
      <NewChatModal
        open={!!newChat}
        phone={newChat?.phone}
        onClose={() => setNewChat(null)}
        onStarted={(id) => open(id)}
      />
      {sale && (
        <NewSaleModal
          key={sale.key}
          open={sale.open}
          preset={{ customer: sale.customer, label: sale.name }}
          onMinimize={() => setSale((s) => (s ? { ...s, open: false } : s))}
          onDraft={(d) => setSale((s) => (s ? { ...s, ...d } : s))}
          onClose={() => {
            // Esc, Cancelar e o X com itens escolhidos minimizam (nada se perde sem querer);
            // sem itens, a venda some.
            const s = saleRef.current;
            if (!s) return;
            if (s.items > 0) {
              setSale({ ...s, open: false });
              toast('A venda ficou minimizada. Para descartar, use o X da caixinha.');
            } else setSale(null);
          }}
          onCreated={() => setSale(null)}
        />
      )}
      {sale && !sale.open && (
        <SaleMini
          name={sale.name}
          items={sale.items}
          total={sale.total}
          onResume={resumeSale}
          onDiscard={discardSale}
        />
      )}
    </div>
  );
}
