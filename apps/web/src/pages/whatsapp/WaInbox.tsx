import {
  ArrowLeft,
  Bot,
  Hand,
  MessageCirclePlus,
  MessageSquareText,
  Phone,
  Plus,
  Search,
  Sparkles,
  Trash2,
  UserRound,
} from 'lucide-react';
import { CSSProperties, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useAuth } from '../../app/auth';
import { Alert, Button, Modal, Skeleton, TextField, useToast } from '../../design-system';
import { avatarColors } from '../../features/chat/util';
import {
  ChatMessage,
  ChatPane,
  mergeMessages,
  type QuickReply,
} from '../../features/store-chat/ChatKit';
import { SlideTabs } from '../../features/ui/SlideTabs';
import { api } from '../../lib/api';
import { useRealtime } from '../../lib/realtime';
import { playSound } from '../../lib/sounds';
import { phoneText } from './WhatsAppPage';
import './wa-inbox.css';

/* ------------------------------------------------------------------ tipos da API */

type Author = 'customer' | 'ai' | 'staff' | 'phone' | 'system';
export interface InboxState {
  available: boolean;
  enabled: boolean;
  ai: boolean;
  agentName: string | null;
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
}
interface InboxMessage {
  id: string;
  direction: 'in' | 'out';
  author: Author;
  kind: string;
  body: string;
  status: 'received' | 'sent' | 'failed';
  error: string | null;
  createdAt: string;
  staffName: string | null;
  media: { url: string; mime: string; seconds: number | null } | null;
}

type Filter = 'all' | 'unread' | 'team' | 'ai';

/* ------------------------------------------------------------------ util */

const displayName = (c: InboxChat) =>
  c.customerName || c.name || (c.phone ? phoneText(c.phone) : 'Contato do WhatsApp');

function initials(name: string) {
  const w = name
    .replace(/[^\p{L}\p{N} ]/gu, '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!w.length) return '#';
  return (w[0]![0]! + (w.length > 1 ? w[w.length - 1]![0]! : '')).toUpperCase();
}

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
export function toChat(m: InboxMessage, agentName: string | null): ChatMessage {
  const media = m.media;
  const label = KIND_LABEL[m.kind];
  // Sem o arquivo (vídeo, documento, foto que não baixou, cartão do cardápio da IA): o tipo
  // aparece escrito, com a legenda embaixo.
  const body =
    !media && m.kind !== 'text' && label ? `${label}${m.body ? `\n${m.body}` : ''}` : m.body;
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
          kind: media.mime.startsWith('audio/') ? 'audio' : 'image',
          url: media.url,
          width: null,
          height: null,
          size: 0,
          seconds: media.seconds,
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
}: {
  id: string;
  state: InboxState;
  quick: QuickReply[];
  onEditQuick(): void;
  onBack(): void;
  onChanged(): void;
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
    },
    () => void load(),
  );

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

  if (!chat || !messages)
    return (
      <div className="wab__empty">
        <Skeleton variant="chat" />
      </div>
    );
  const name = displayName(chat);
  const [bg, fg] = avatarColors(chat.key);
  const until = chat.aiPausedUntil ? new Date(chat.aiPausedUntil) : null;
  const soon = until && until.getTime() - Date.now() < 24 * 3_600_000;
  return (
    <div className="wab__conv">
      <header className="wab__head">
        <button type="button" className="wab__back" aria-label="Voltar" onClick={onBack}>
          <ArrowLeft size={20} />
        </button>
        <span
          className="wab__avatar"
          style={{ background: bg, color: fg } as CSSProperties}
          aria-hidden
        >
          {initials(name)}
        </span>
        <div className="wab__who">
          <strong>{name}</strong>
          <small>
            {chat.phone && (
              <a href={`tel:+${chat.phone}`} title="Ligar">
                <Phone size={12} aria-hidden /> {phoneText(chat.phone)}
              </a>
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
        {state.ai && (
          <div className="wab__actions">
            {chat.aiPaused ? (
              <Button
                variant="secondary"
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
        allowVideo={false}
        imageType="image/jpeg"
        quickReplies={quick}
        onEditQuickReplies={onEditQuick}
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
    </div>
  );
}

/* ------------------------------------------------------------------ respostas rápidas */

function QuickRepliesModal({
  open,
  list,
  onClose,
  onSaved,
}: {
  open: boolean;
  list: QuickReply[];
  onClose(): void;
  onSaved(l: QuickReply[]): void;
}) {
  const toast = useToast();
  const [rows, setRows] = useState<{ shortcut: string; body: string }[]>([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open)
      setRows(
        list.length
          ? list.map((q) => ({ shortcut: q.shortcut ?? '', body: q.body }))
          : [
              { shortcut: 'pix', body: 'Nossa chave Pix é ' },
              { shortcut: 'horario', body: 'Abrimos de terça a domingo, das 18h às 23h.' },
            ],
      );
  }, [open, list]);
  async function save() {
    setBusy(true);
    try {
      const saved = await api<{ shortcut: string; body: string }[]>('/messaging/quick-replies', {
        method: 'PUT',
        json: { replies: rows.filter((r) => r.shortcut.trim() && r.body.trim()) },
      });
      onSaved(saved);
      toast('Respostas rápidas salvas', 'success');
      onClose();
    } catch (e) {
      toast((e as Error).message, 'danger');
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Respostas rápidas"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button loading={busy} onClick={() => void save()}>
            Salvar
          </Button>
        </>
      }
    >
      <p className="wab__modal-hint">
        Na conversa, toque no raio ou digite <b>/</b> e o atalho (ex.: <b>/pix</b>) para usar.
      </p>
      <ul className="wab-quick">
        {rows.map((r, i) => (
          <li key={i} className="wab-quick__row">
            <TextField
              label="Atalho"
              value={r.shortcut}
              maxLength={24}
              placeholder="pix"
              onChange={(e) =>
                setRows((x) => x.map((y, k) => (k === i ? { ...y, shortcut: e.target.value } : y)))
              }
            />
            <label className="cm-field wab-quick__body">
              <span className="cm-label">Mensagem</span>
              <textarea
                className="cm-input"
                rows={2}
                maxLength={1000}
                value={r.body}
                onChange={(e) =>
                  setRows((x) => x.map((y, k) => (k === i ? { ...y, body: e.target.value } : y)))
                }
              />
            </label>
            <button
              type="button"
              className="wab-quick__del"
              aria-label="Tirar esta resposta"
              onClick={() => setRows((x) => x.filter((_, k) => k !== i))}
            >
              <Trash2 size={16} />
            </button>
          </li>
        ))}
      </ul>
      {rows.length < 50 && (
        <Button variant="ghost" onClick={() => setRows((x) => [...x, { shortcut: '', body: '' }])}>
          <Plus size={16} /> Nova resposta
        </Button>
      )}
    </Modal>
  );
}

/* ------------------------------------------------------------------ conversa nova */

function NewChatModal({
  open,
  onClose,
  onStarted,
}: {
  open: boolean;
  onClose(): void;
  onStarted(chatId: string): void;
}) {
  const toast = useToast();
  const [phone, setPhone] = useState('');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) {
      setPhone('');
      setText('');
    }
  }, [open]);
  async function start() {
    setBusy(true);
    try {
      const r = await api<{ chatId: string }>('/messaging/inbox/chats', {
        method: 'POST',
        json: { phone, text },
      });
      onStarted(r.chatId);
      onClose();
    } catch (e) {
      toast((e as Error).message, 'danger');
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Nova conversa"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            loading={busy}
            disabled={!phone.trim() || !text.trim()}
            onClick={() => void start()}
          >
            Enviar
          </Button>
        </>
      }
    >
      <div className="wab__new">
        <TextField
          label="WhatsApp do cliente"
          inputMode="tel"
          autoComplete="tel"
          placeholder="(11) 91234-5678"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
        />
        <label className="cm-field">
          <span className="cm-label">Mensagem</span>
          <textarea
            className="cm-input"
            rows={3}
            maxLength={4000}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Oi! Aqui é da loja…"
          />
        </label>
      </div>
    </Modal>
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
export function WaInbox({ state }: { state: InboxState }) {
  const [params, setParams] = useSearchParams();
  const current = params.get('c');
  const [filter, setFilter] = useState<Filter>('all');
  const [q, setQ] = useState('');
  const [list, setList] = useState<InboxChat[] | null>(null);
  const [quick, setQuick] = useState<QuickReply[]>([]);
  const [editQuick, setEditQuick] = useState(false);
  const [newChat, setNewChat] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const seenUnread = useRef<number | null>(null);

  // A caixa ocupa o que sobra da tela (a lista e a conversa rolam por dentro).
  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    // Topo da caixa e o espaço que a página deixa embaixo dela (o respiro do fim da página):
    // a caixa cabe certinho na tela e a página não rola.
    const fit = () => {
      const r = el.getBoundingClientRect();
      const top = r.top + window.scrollY;
      const below = Math.max(
        0,
        document.documentElement.scrollHeight - (r.bottom + window.scrollY),
      );
      el.style.setProperty('--wab-top', `${Math.max(0, top)}px`);
      el.style.setProperty('--wab-below', `${Math.min(below, 64)}px`);
    };

    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, []);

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
  useEffect(() => {
    void api<QuickReply[]>('/messaging/quick-replies')
      .then(setQuick)
      .catch(() => undefined);
  }, []);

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
      ref={root}
      data-open={current ? '' : undefined}
      data-search-id="secao-mensagens"
    >
      <aside className="wab__list" aria-label="Conversas">
        <div className="wab__tools">
          <div className="wab__tools-row">
            <label className="wab__search">
              <Search size={16} aria-hidden />
              <input
                placeholder="Pesquisar nome ou número"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                aria-label="Buscar conversa"
              />
            </label>
            <button
              type="button"
              className="wab__icon-btn"
              aria-label="Nova conversa"
              title="Nova conversa"
              disabled={!state.available || !state.enabled}
              onClick={() => setNewChat(true)}
            >
              <MessageCirclePlus size={20} />
            </button>
            <button
              type="button"
              className="wab__icon-btn"
              aria-label="Respostas rápidas"
              title="Respostas rápidas"
              onClick={() => setEditQuick(true)}
            >
              <MessageSquareText size={19} />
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
        ) : list.length === 0 ? (
          <div className="wab__empty">
            <MessageCirclePlus size={30} aria-hidden />
            <p>
              {q || filter !== 'all'
                ? 'Nenhuma conversa com esse filtro.'
                : 'As conversas do WhatsApp da loja aparecem aqui assim que um cliente escrever.'}
            </p>
          </div>
        ) : (
          <ul>
            {list.map((c) => {
              const name = displayName(c);
              const [bg, fg] = avatarColors(c.key);
              return (
                <li key={c.id}>
                  <button
                    type="button"
                    className="wab__item"
                    aria-current={c.id === current || undefined}
                    data-unread={c.unread > 0 || undefined}
                    onClick={() => open(c.id)}
                  >
                    <span
                      className="wab__avatar"
                      style={{ background: bg, color: fg } as CSSProperties}
                      aria-hidden
                    >
                      {initials(name)}
                    </span>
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
        onClose={() => setEditQuick(false)}
        onSaved={setQuick}
      />
      <NewChatModal open={newChat} onClose={() => setNewChat(false)} onStarted={(id) => open(id)} />
    </div>
  );
}
