import {
  AlertCircle,
  ArrowDown,
  Camera,
  Copy,
  Download,
  FileArchive,
  FileSpreadsheet,
  FileText,
  Mic,
  Pencil,
  Trash2,
  Check,
  CheckCheck,
  ChevronRight,
  Clock3,
  LifeBuoy,
  ImageOff,
  Paperclip,
  Play,
  Plus,
  ReceiptText,
  RotateCw,
  SendHorizontal,
  Smile,
  SmilePlus,
  Video,
  X,
  Zap,
} from 'lucide-react';
import {
  ClipboardEvent,
  CSSProperties,
  Fragment,
  KeyboardEvent,
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
  ReactNode,
  TouchEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { runInfo, useFreshKeys } from '../chat/bubbles';
import { glide, glideShift, topOf } from '../chat/glide';
import { avatarColors } from '../chat/util';
import { WaText } from '../chat/wa-text';
import {
  ChatMessage,
  ChatTicket,
  docLabel,
  fileSize,
  MAX_DOCUMENT_BYTES,
  mediaFiles,
  Prepared,
  prepareFile,
  Sender,
  uploadFile,
} from './chat-media';
import { AudioNote, clock } from './AudioNote';
import { EMOJI_GROUPS, emojiCount, recentEmojis, rememberEmoji } from './emoji';
import { canRecord, Recording, startRecording } from './voice-note';
import './store-chat.css';
import { haptic } from '../../lib/haptics';
import { useFileDrag } from '../../lib/file-drag';

/* ------------------------------------------------------------------ util */

const hhmm = (iso: string) =>
  new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

function dayLabel(iso: string) {
  const d = new Date(iso);
  const today = new Date();
  const yest = new Date();
  yest.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return 'Hoje';
  if (d.toDateString() === yest.toDateString()) return 'Ontem';
  return d.toLocaleDateString('pt-BR', {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    ...(d.getFullYear() !== today.getFullYear() ? { year: 'numeric' } : {}),
  });
}

/** Texto com links clicáveis (só http/https). */
function Linkified({ text }: { text: string }) {
  const parts = text.split(/(https?:\/\/[^\s<>"]+)/g);
  return (
    <>
      {parts.map((p, i) =>
        /^https?:\/\//.test(p) ? (
          <a key={i} href={p} target="_blank" rel="noopener noreferrer nofollow">
            {p}
          </a>
        ) : (
          <Fragment key={i}>{p}</Fragment>
        ),
      )}
    </>
  );
}

const coarse = () =>
  typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches;

/* ------------------------------------------------------------------ visualizador */

/**
 * Foto ou vídeo em tela cheia. É um <dialog> aberto com showModal(): fica na camada de cima do
 * navegador, por cima de tudo (barra do topo do tablet, menu lateral, outra janela aberta), e não
 * pode ficar preso dentro da conversa que rola.
 */
export function MediaViewer({
  item,
  onClose,
}: {
  item: { kind: 'image' | 'video'; url: string } | null;
  onClose(): void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d || !item) return;
    if (!d.open) d.showModal?.();
    return () => {
      if (d.open) d.close?.();
    };
  }, [item]);
  if (!item) return null;
  return (
    <dialog
      ref={ref}
      className="scx-viewer"
      aria-label={item.kind === 'image' ? 'Foto' : 'Vídeo'}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={onClose}
    >
      <button type="button" className="scx-viewer__close" aria-label="Fechar" onClick={onClose}>
        <X size={22} />
      </button>
      <a
        className="scx-viewer__save"
        href={item.url}
        download={item.kind === 'image' ? 'foto' : 'video'}
        aria-label={item.kind === 'image' ? 'Baixar a foto' : 'Baixar o vídeo'}
        title="Baixar"
        onClick={(e) => e.stopPropagation()}
      >
        <Download size={20} />
      </a>
      {item.kind === 'image' ? (
        <img src={item.url} alt="" onClick={(e) => e.stopPropagation()} />
      ) : (
        <video src={item.url} controls autoPlay playsInline onClick={(e) => e.stopPropagation()} />
      )}
    </dialog>
  );
}

/* ------------------------------------------------------------------ mensagens */

function Media({
  m,
  mine,
  onOpen,
  face,
}: {
  m: ChatMessage;
  /** Balão de quem está vendo (a cor do áudio e do documento segue o balão). */
  mine: boolean;
  onOpen(item: { kind: 'image' | 'video'; url: string }): void;
  face?: ReactNode;
}) {
  const url = m.localUrl ?? m.file?.url;
  const kind = m.file?.kind ?? (m.localUrl ? (m.fileGone ?? 'image') : null);
  if (m.fileGone && !m.localUrl && m.fileGone !== 'audio')
    return (
      <span className="scx-gone">
        <ImageOff size={16} />{' '}
        {m.fileGone === 'video'
          ? 'Vídeo apagado'
          : m.fileGone === 'document'
            ? 'Arquivo apagado'
            : 'Foto apagada'}{' '}
        para liberar espaço
      </span>
    );
  if (!url || !kind) return null;
  if (kind === 'document')
    return (
      <DocCard
        url={url}
        name={m.file?.name ?? m.localName ?? 'arquivo'}
        size={m.file?.size ?? 0}
        mine={mine}
      />
    );
  if (kind === 'audio')
    return (
      <AudioNote url={url} seconds={m.file?.seconds ?? m.localSeconds} mine={mine} face={face} />
    );
  const ratio =
    m.file?.width && m.file?.height
      ? `${m.file.width} / ${m.file.height}`
      : kind === 'video'
        ? '9 / 16'
        : undefined;
  if (kind === 'image')
    return (
      <button
        type="button"
        className="scx-media"
        style={{ aspectRatio: ratio }}
        onClick={() => onOpen({ kind, url })}
        aria-label="Ampliar foto"
      >
        <img src={url} alt="Foto enviada" loading="lazy" decoding="async" />
      </button>
    );
  return (
    <div className="scx-media scx-media--video">
      {/* #t=0.1: o iPhone mostra o primeiro quadro no lugar de um quadro preto. */}
      <video src={`${url}#t=0.1`} preload="metadata" playsInline muted />
      <button
        type="button"
        className="scx-media__play"
        onClick={() => onOpen({ kind, url })}
        aria-label="Assistir vídeo"
      >
        <Play size={26} fill="currentColor" />
      </button>
    </div>
  );
}

/**
 * Documento na conversa (0.351): ícone pelo tipo, nome, tipo e tamanho. Tocar abre o PDF no
 * leitor do navegador; os outros baixam com o nome.
 */
export function DocCard({
  url,
  name,
  size,
  mine,
}: {
  url: string;
  name: string;
  size: number;
  mine: boolean;
}) {
  const label = docLabel(name);
  const Icon =
    label === 'Excel' || label === 'Planilha'
      ? FileSpreadsheet
      : label === 'ZIP' || label === 'RAR' || label === '7z'
        ? FileArchive
        : FileText;
  const pdf = label === 'PDF';
  return (
    <a
      className="scx-doc"
      data-mine={mine || undefined}
      href={url}
      {...(pdf ? { target: '_blank', rel: 'noopener noreferrer' } : { download: name })}
      title={pdf ? `Abrir ${name}` : `Baixar ${name}`}
    >
      <span className="scx-doc__ic" data-kind={label}>
        <Icon size={22} aria-hidden />
      </span>
      <span className="scx-doc__text">
        <span className="scx-doc__name">{name}</span>
        <span className="scx-doc__meta">
          {label}
          {size ? ` · ${fileSize(size)}` : ''}
        </span>
      </span>
      <Download size={18} className="scx-doc__get" aria-hidden />
    </a>
  );
}

export interface ThreadProps {
  messages: ChatMessage[];
  /** De que lado está quem vê: as mensagens dele ficam à direita. */
  side: 'customer' | 'staff';
  /** Até quando o outro lado leu (risquinhos azuis). */
  otherReadAt?: string | null;
  typing?: string | null;
  hasMore?: boolean;
  onLoadMore?(): Promise<void> | void;
  greeting?: ReactNode;
  /** Nome de cada lado quando a mensagem não traz o autor (ex.: o cliente, a loja). */
  names?: { customer?: string | null; staff?: string | null };
  onOrder?(m: ChatMessage): void;
  onRetry?(m: ChatMessage): void;
  empty?: ReactNode;
  /** Toque no cartão do chamado citado numa mensagem. */
  onTicket?(t: ChatTicket): void;
  /** Mostra a formatação do WhatsApp (*negrito*, _itálico_, ~riscado~), como o cliente vê. */
  whatsappFormat?: boolean;
  /** Foto (ou iniciais) ao lado do áudio, como no WhatsApp. Sem ela, um microfone. */
  audioFace?(m: ChatMessage): ReactNode;
  /**
   * Chave estável de cada mensagem: a enviada agora continua com a chave de quando estava indo
   * (o balão não some e volta quando o servidor responde, e o efeito de envio roda uma vez só).
   */
  keyOf?(m: ChatMessage): string;
  /**
   * Botão redondo "Ir para o fim" quando a conversa não está embaixo. A caixa do WhatsApp não usa
   * (pedido do David, 02/12: ele ficava por cima da última mensagem ao escrever).
   */
  jumpButton?: boolean;
  /**
   * Reagir com emoji (caixa do WhatsApp, 0.306): segurar a mensagem (ou o clique com o botão
   * direito, ou o rostinho ao lado do balão no computador) abre a barra de emojis. O mesmo emoji
   * de novo tira a reação.
   */
  onReact?(m: ChatMessage, emoji: string): void;
}

type Status = 'sending' | 'failed' | 'sent' | 'read';
const STATUS_LABEL: Record<Status, string> = {
  sending: 'Enviando',
  failed: 'Não enviada',
  sent: 'Enviada',
  read: 'Lida',
};

/** Risquinhos da mensagem de quem vê: relógio indo, ✓ enviada, ✓✓ azul lida. */
export function Ticks({ status }: { status: Status }) {
  return (
    <span className="scx-status" data-state={status} data-read={status === 'read' || undefined}>
      {status === 'sending' ? (
        <Clock3 size={12} aria-hidden />
      ) : status === 'failed' ? (
        <AlertCircle size={13} aria-hidden />
      ) : status === 'read' ? (
        <CheckCheck size={15} aria-hidden />
      ) : (
        <Check size={15} aria-hidden />
      )}
      <span className="cm-sr-only">{STATUS_LABEL[status]}</span>
    </span>
  );
}

function Thread({
  messages,
  side,
  otherReadAt,
  typing,
  hasMore,
  onLoadMore,
  greeting,
  names,
  onOrder,
  onRetry,
  empty,
  onTicket,
  whatsappFormat,
  audioFace,
  keyOf = (m) => m.id,
  jumpButton = true,
  onReact,
}: ThreadProps) {
  const box = useRef<HTMLDivElement>(null);
  // Mensagem segurada: a barra de emojis por cima dela (null = fechada).
  const [focus, setFocus] = useState<{ key: string; m: ChatMessage; rect: DOMRect } | null>(null);
  const hold = useRef<{ timer: number; x: number; y: number; el: HTMLElement } | null>(null);
  const holdEnd = () => {
    const h = hold.current;
    if (!h) return;
    window.clearTimeout(h.timer);
    h.el.removeAttribute('data-pressing');
    hold.current = null;
  };
  /** Abre a barra de emojis da mensagem (pelo toque longo, clique direito ou o rostinho). */
  const openReact = (key: string, m: ChatMessage, el: HTMLElement) => {
    if (!onReact || m.pending || m.sender === 'system') return;
    holdEnd();
    try {
      haptic('heavy');
    } catch {
      /* sem vibração */
    }
    setFocus({ key, m, rect: el.getBoundingClientRect() });
  };
  const pressProps = (key: string, m: ChatMessage) =>
    onReact && !m.pending
      ? {
          onPointerDown: (e: ReactPointerEvent<HTMLDivElement>) => {
            if (e.pointerType === 'mouse' || e.button !== 0) return;
            const el = e.currentTarget;
            holdEnd();
            el.setAttribute('data-pressing', '');
            hold.current = {
              el,
              x: e.clientX,
              y: e.clientY,
              timer: window.setTimeout(() => openReact(key, m, el), 420),
            };
          },
          onPointerMove: (e: ReactPointerEvent<HTMLDivElement>) => {
            const h = hold.current;
            if (h && Math.hypot(e.clientX - h.x, e.clientY - h.y) > 8) holdEnd();
          },
          onPointerUp: holdEnd,
          onPointerCancel: holdEnd,
          onContextMenu: (e: ReactMouseEvent<HTMLDivElement>) => {
            e.preventDefault();
            openReact(key, m, e.currentTarget);
          },
        }
      : {};
  const inner = useRef<HTMLDivElement>(null);
  const [atBottom, setAtBottom] = useState(true);
  // Dia das mensagens no topo, só enquanto rola (como no WhatsApp): parado, ele não fica por
  // cima do texto das mensagens.
  const [day, setDay] = useState<{ label: string; on: boolean }>({ label: '', on: false });
  const dayTimer = useRef<number | undefined>(undefined);
  // Rolagem feita pelo código (segurar no fim) ou pelo navegador quando a área mudou de tamanho:
  // não mostra o dia no topo.
  const quiet = useRef(false);
  const seenHeight = useRef(0);
  const scrollBox = (el: HTMLDivElement, top: number) => {
    const t = Math.max(0, Math.min(top, el.scrollHeight - el.clientHeight));
    if (Math.abs(el.scrollTop - t) < 1) return;
    quiet.current = true;
    el.scrollTop = t;
  };
  const [fresh, setFresh] = useState(0);
  const [viewer, setViewer] = useState<{ kind: 'image' | 'video'; url: string } | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const lastId = messages.at(-1)?.id;
  const firstId = messages[0]?.id;
  const prevFirst = useRef<string | undefined>(undefined);
  const prevHeight = useRef(0);
  const atBottomRef = useRef(true);
  const last = messages.at(-1);
  const lastKey = last ? keyOf(last) : undefined;
  // Antes da troca (aqui no render a tela ainda é a de antes): onde a última mensagem estava.
  // Depois da troca, a conversa sobe deslizando dessa diferença (glide.ts).
  const shownLast = useRef<string | undefined>(undefined);
  const before = useRef<{ key: string; top: number } | null>(null);
  if (lastKey !== shownLast.current && !before.current && shownLast.current) {
    const top = topOf(inner.current, shownLast.current);
    if (top !== null) before.current = { key: shownLast.current, top };
  }

  // Mensagem nova: desce se já estava embaixo (ou se foi quem vê que mandou).
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const was = before.current;
    before.current = null;
    shownLast.current = lastKey;
    let stuck = false;
    if (prevFirst.current && firstId !== prevFirst.current && prevHeight.current) {
      // Carregou mensagens antigas no topo: mantém o lugar da leitura.
      scrollBox(el, el.scrollHeight - prevHeight.current + el.scrollTop);
    } else if (atBottom || !last || last.sender === side) {
      scrollBox(el, el.scrollHeight);
      setFresh(0);
      stuck = true;
    } else {
      setFresh((n) => n + 1);
    }
    prevFirst.current = firstId;
    prevHeight.current = el.scrollHeight;
    if (stuck && was)
      glide(inner.current, glideShift(was.top, topOf(inner.current, was.key), el.clientHeight));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastId, lastKey, firstId, messages.length]);

  useLayoutEffect(() => {
    if (typing && atBottom && box.current) scrollBox(box.current, box.current.scrollHeight);
  }, [typing, atBottom]);

  // A conversa fica presa embaixo quando algo muda de tamanho: fotos carregando (o conteúdo
  // cresce) ou a área da conversa encolhendo porque o teclado, os emojis, a prévia da foto ou o
  // campo de várias linhas subiram. Sem isso as últimas mensagens sumiam atrás do que subiu.
  // Lendo mais para cima, o que estava no pé da tela continua no mesmo lugar.
  useEffect(() => {
    const el = box.current;
    const content = inner.current;
    if (!el || !content || typeof ResizeObserver === 'undefined') return;
    let boxH = el.clientHeight;
    const ro = new ResizeObserver(() => {
      const h = el.clientHeight;
      if (atBottomRef.current) scrollBox(el, el.scrollHeight);
      else if (h !== boxH) scrollBox(el, el.scrollTop + boxH - h);
      boxH = h;
      prevHeight.current = el.scrollHeight;
    });
    ro.observe(content);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => () => window.clearTimeout(dayTimer.current), []);

  /** Mostra o dia da mensagem que está no topo e esconde logo depois que a rolagem para. */
  function showDay(el: HTMLDivElement) {
    let label = '';
    for (const d of el.querySelectorAll<HTMLElement>('.scx-thread__inner > .scx-day')) {
      if (d.offsetTop >= el.scrollTop + 4) break;
      label = d.textContent ?? '';
    }
    // Mesmo dia na tela: não redesenha a conversa a cada quadro da rolagem.
    setDay((d) => (d.label === label && d.on === !!label ? d : { label, on: !!label }));
    window.clearTimeout(dayTimer.current);
    dayTimer.current = window.setTimeout(() => setDay((d) => ({ ...d, on: false })), 900);
  }

  async function onScroll() {
    const el = box.current!;
    const bottom = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
    atBottomRef.current = bottom;
    const resized = el.clientHeight !== seenHeight.current;
    seenHeight.current = el.clientHeight;
    if (quiet.current || resized) quiet.current = false;
    else showDay(el);
    if (bottom !== atBottom) setAtBottom(bottom);
    if (bottom) setFresh(0);
    if (el.scrollTop < 80 && hasMore && onLoadMore && !loadingMore) {
      setLoadingMore(true);
      prevHeight.current = el.scrollHeight;
      try {
        await onLoadMore();
      } finally {
        setLoadingMore(false);
      }
    }
  }

  const toBottom = () => {
    box.current?.scrollTo({ top: box.current.scrollHeight, behavior: 'smooth' });
    setFresh(0);
  };

  const keys = messages.map(keyOf);
  // Só a mensagem que acabou de chegar (ou de sair) entra com efeito; as da carga não.
  const arrived = useFreshKeys(keys, true, side);
  const runs = runInfo(
    messages.map((m) => ({
      author: m.sender === 'system' ? null : `${m.sender}:${m.authorName ?? ''}`,
      at: m.createdAt,
      system: m.sender === 'system',
    })),
  );
  // Mais de uma pessoa escrevendo pelo mesmo lado (dois atendentes, dono e gerente): o nome de
  // quem escreveu aparece no balão, como num grupo. Uma pessoa só de cada lado: sem nomes.
  const authors = { customer: new Set<string>(), staff: new Set<string>() };
  for (const m of messages)
    if (m.sender !== 'system' && m.authorName) authors[m.sender].add(m.authorName);
  return (
    <div
      className="scx-thread"
      ref={box}
      onScroll={onScroll}
      aria-live="polite"
      data-react={onReact ? '' : undefined}
      data-reacting={focus ? '' : undefined}
    >
      <div className="scx-float" data-on={day.on || undefined} aria-hidden>
        <span className="scx-day">{day.label}</span>
      </div>
      <div className="scx-thread__inner" ref={inner}>
        {hasMore && (
          <div className="scx-more">{loadingMore ? 'Carregando…' : 'Role para ver mais'}</div>
        )}
        {greeting && !hasMore && <div className="scx-greeting">{greeting}</div>}
        {!messages.length && empty}
        {messages.map((m, i) => {
          const run = runs[i]!;
          const key = keys[i]!;
          const isNew = arrived.has(key);
          if (m.sender === 'system')
            return (
              <Fragment key={key}>
                {run.newDay && <div className="scx-day">{dayLabel(m.createdAt)}</div>}
                <div className="scx-system" data-k={key} data-fresh={isNew || undefined}>
                  {m.body}
                </div>
              </Fragment>
            );
          const mine = m.sender === side;
          const hasMedia = !!(m.file || m.localUrl || m.fileGone);
          // Áudio fica com o espaço de um balão de texto (a foto e o vídeo vão de ponta a ponta).
          const visual = hasMedia && (m.file?.kind ?? m.fileGone) !== 'audio';
          const big = !hasMedia && !m.orderNumber && !m.ticket ? emojiCount(m.body) : 0;
          const status: Status | null = !mine
            ? null
            : m.pending === 'failed' || m.failed
              ? 'failed'
              : m.pending
                ? 'sending'
                : otherReadAt && m.createdAt <= otherReadAt
                  ? 'read'
                  : 'sent';
          const who =
            m.authorName ||
            names?.[m.sender as 'customer' | 'staff'] ||
            (mine ? 'Você' : m.sender === 'customer' ? 'Cliente' : 'Equipe');
          // Com rótulo próprio (IA, aviso, celular da loja), o rótulo já diz quem foi.
          const showName = run.first && authors[m.sender].size > 1 && !m.tag;
          const [nameBg, nameFg] = avatarColors(`${m.sender}:${who}`);
          const meta = (
            <span className="scx-meta">
              <time dateTime={m.createdAt}>{hhmm(m.createdAt)}</time>
              {status && <Ticks status={status} />}
            </span>
          );
          return (
            <Fragment key={key}>
              {run.newDay && <div className="scx-day">{dayLabel(m.createdAt)}</div>}
              <div
                className="scx-msg"
                data-k={key}
                data-mine={mine || undefined}
                data-first={run.first || undefined}
                data-pending={m.pending}
                data-emoji={big || undefined}
                data-fresh={isNew || undefined}
                data-tone={m.tone}
              >
                <div
                  className="scx-bubble"
                  data-media={
                    // Documento sem legenda: a hora vai embaixo do cartão (por cima tampava o baixar).
                    visual && !m.body && (m.file?.kind ?? m.fileGone) !== 'document'
                      ? 'solo'
                      : visual
                        ? 'caption'
                        : undefined
                  }
                  data-audio={(hasMedia && !visual) || undefined}
                  data-focus={focus?.key === key || undefined}
                  {...pressProps(key, m)}
                >
                  {m.tag && run.first && <span className="scx-tag">{m.tag}</span>}
                  {showName && (
                    <span
                      className="scx-who"
                      style={{ '--who-fg': nameFg, '--who-bg': nameBg } as CSSProperties}
                    >
                      {who}
                    </span>
                  )}
                  {hasMedia && <Media m={m} mine={mine} onOpen={setViewer} face={audioFace?.(m)} />}
                  {m.transcript && <Transcript text={m.transcript} />}
                  {m.orderNumber && (
                    <button
                      type="button"
                      className="scx-order"
                      onClick={() => onOrder?.(m)}
                      disabled={!onOrder}
                      title={onOrder ? 'Abrir o pedido' : undefined}
                    >
                      <ReceiptText size={15} /> Pedido #{m.orderNumber}
                      {onOrder && <ChevronRight size={14} className="scx-order__go" aria-hidden />}
                    </button>
                  )}
                  {m.ticket && (
                    <TicketCard
                      t={m.ticket}
                      onOpen={onTicket && !m.pending ? () => onTicket(m.ticket!) : undefined}
                    />
                  )}
                  {m.body ? (
                    <p className="scx-text">
                      {whatsappFormat ? (
                        <WaText text={m.body} plain={(t, k) => <Linkified key={k} text={t} />} />
                      ) : (
                        <Linkified text={m.body} />
                      )}
                      {/* Lugar da hora no fim da última linha (a hora fica por cima dele). */}
                      {!big && <span className="scx-meta-gap" aria-hidden />}
                    </p>
                  ) : null}
                  {meta}
                  {onReact && !m.pending && (
                    <button
                      type="button"
                      className="scx-react-btn"
                      aria-label="Reagir com emoji"
                      title="Reagir"
                      onClick={(e) => {
                        const b = e.currentTarget.parentElement;
                        if (b) openReact(key, m, b);
                      }}
                    >
                      <SmilePlus size={16} />
                    </button>
                  )}
                </div>
                {!!m.reactions?.length && (
                  <Reactions key={m.reactions.map((r) => r.emoji).join('')} list={m.reactions} />
                )}
                {m.pending === 'failed' && (
                  <button type="button" className="scx-retry" onClick={() => onRetry?.(m)}>
                    <RotateCw size={13} /> Não foi. Tentar de novo
                  </button>
                )}
                {m.failed && !m.pending && (
                  <span className="scx-fail">
                    <AlertCircle size={13} aria-hidden /> Não chegou: {m.failed}
                  </span>
                )}
              </div>
            </Fragment>
          );
        })}
        {typing && (
          <div className="scx-msg scx-typing" aria-label={typing} data-first>
            <div className="scx-bubble">
              <span className="scx-typing__dots" aria-hidden>
                <span />
                <span />
                <span />
              </span>
            </div>
            <span className="scx-typing__label">{typing}</span>
          </div>
        )}
      </div>
      {!atBottom && jumpButton && (
        <button type="button" className="scx-down" onClick={toBottom} aria-label="Ir para o fim">
          <ArrowDown size={18} />
          {fresh > 0 && <span className="scx-down__n">{fresh}</span>}
        </button>
      )}
      <MediaViewer item={viewer} onClose={() => setViewer(null)} />
      {focus && onReact && (
        <ReactBar
          rect={focus.rect}
          mine={focus.m.sender === side}
          current={focus.m.reactions?.find((r) => r.mine)?.emoji ?? null}
          text={focus.m.body}
          onPick={(emoji) => {
            const m = focus.m;
            setFocus(null);
            onReact(m, emoji);
          }}
          onClose={() => setFocus(null)}
        />
      )}
    </div>
  );
}

/** Os emojis rápidos da barra (os do WhatsApp). */
const QUICK_REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🙏'];

/**
 * Barra de reação (0.306): a tela escurece, a mensagem segurada fica em destaque e a barra sobe
 * em cima dela (embaixo, se não couber), com os emojis entrando um a um. O "+" abre todos os
 * emojis. "Copiar" copia o texto. Tocar fora, Esc ou o voltar fecham.
 */
function ReactBar({
  rect,
  mine,
  current,
  text,
  onPick,
  onClose,
}: {
  rect: DOMRect;
  mine: boolean;
  current: string | null;
  text: string;
  onPick(emoji: string): void;
  onClose(): void;
}) {
  const [all, setAll] = useState(false);
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const vw = window.innerWidth;
  const vh = window.visualViewport?.height ?? window.innerHeight;
  const barW = Math.min(vw - 16, 330);
  const above = rect.top > 76;
  const top = above ? rect.top - 62 : Math.min(rect.bottom + 10, vh - 64);
  const left = mine
    ? Math.max(8, Math.min(rect.right - barW, vw - barW - 8))
    : Math.max(8, Math.min(rect.left, vw - barW - 8));
  const copyTop = above ? rect.bottom + 10 : top + 62;
  return createPortal(
    <div className="scx-rlayer" role="presentation" onClick={onClose}>
      <div
        className="scx-rbar"
        role="menu"
        aria-label="Reagir com emoji"
        style={{ top, left, width: barW, transformOrigin: mine ? '90% 100%' : '10% 100%' }}
        data-below={!above || undefined}
        onClick={(e) => e.stopPropagation()}
      >
        {QUICK_REACTIONS.map((e, i) => (
          <button
            key={e}
            type="button"
            role="menuitem"
            className="scx-rbar__emoji"
            data-on={current === e || undefined}
            style={{ '--i': i } as CSSProperties}
            aria-label={current === e ? `Tirar a reação ${e}` : `Reagir com ${e}`}
            onClick={() => onPick(e)}
          >
            {e}
          </button>
        ))}
        <button
          type="button"
          role="menuitem"
          className="scx-rbar__more"
          style={{ '--i': QUICK_REACTIONS.length } as CSSProperties}
          aria-label="Mais emojis"
          aria-expanded={all}
          onClick={() => setAll((v) => !v)}
        >
          <Plus size={18} />
        </button>
      </div>
      {all && (
        <div
          className="scx-rbar__all"
          style={{ top: above ? Math.max(8, top - 300) : top + 62, left, width: barW }}
          onClick={(e) => e.stopPropagation()}
        >
          <EmojiPanel onPick={onPick} />
        </div>
      )}
      {!all && text && (
        <div
          className="scx-ractions"
          style={{
            top: Math.min(copyTop, vh - 60),
            ...(mine ? { right: Math.max(8, vw - rect.right) } : { left: Math.max(8, rect.left) }),
          }}
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={() => {
              void navigator.clipboard?.writeText(text).catch(() => undefined);
              onClose();
            }}
          >
            <Copy size={16} /> Copiar
          </button>
        </div>
      )}
    </div>,
    document.body,
  );
}

/** Reações embaixo do balão, como no WhatsApp: os emojis numa pílula pendurada na borda. */
function Reactions({ list }: { list: { emoji: string; mine: boolean }[] }) {
  const label = list.map((r) => `${r.mine ? 'Você' : 'Cliente'} reagiu com ${r.emoji}`).join('; ');
  const same = list.length > 1 && list.every((r) => r.emoji === list[0]!.emoji);
  return (
    <span className="scx-react" role="img" aria-label={label} title={label}>
      {same ? list[0]!.emoji : list.map((r, i) => <span key={i}>{r.emoji}</span>)}
      {same && <small>{list.length}</small>}
    </span>
  );
}

/** O que foi dito no áudio: três linhas, e tocar mostra tudo. */
function Transcript({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const long = text.length > 160;
  return (
    <button
      type="button"
      className="scx-transcript"
      data-open={open || undefined}
      aria-expanded={long ? open : undefined}
      disabled={!long}
      onClick={() => setOpen((o) => !o)}
    >
      <span className="scx-transcript__label">Transcrição</span>
      <span className="scx-transcript__text">{text}</span>
    </button>
  );
}

/** Cartão do chamado dentro da mensagem: número, título e em que pé está. */
function TicketCard({ t, onOpen }: { t: ChatTicket; onOpen?(): void }) {
  const inner = (
    <>
      <LifeBuoy size={18} className="scx-ticket__icon" aria-hidden />
      <span className="scx-ticket__text">
        <small>
          Chamado {t.code}
          {t.statusLabel && (
            <span className="scx-ticket__status" data-done={t.done || undefined}>
              {t.statusLabel}
            </span>
          )}
        </small>
        <strong>{t.title}</strong>
      </span>
      {onOpen && <ChevronRight size={16} className="scx-ticket__go" aria-hidden />}
    </>
  );
  return onOpen ? (
    <button type="button" className="scx-ticket" onClick={onOpen} title="Abrir o chamado">
      {inner}
    </button>
  ) : (
    <div className="scx-ticket">{inner}</div>
  );
}

/* ------------------------------------------------------------------ emojis */

/**
 * Seletor de emojis: recentes primeiro e os grupos em abas. O mesmo do chat da equipe, do
 * suporte, dos clientes e do cardápio.
 */
export function EmojiPanel({ onPick }: { onPick(e: string): void }) {
  const recent = recentEmojis();
  const groups = recent.length
    ? [{ id: 'recentes', label: 'Recentes', icon: '🕘', list: recent }, ...EMOJI_GROUPS]
    : EMOJI_GROUPS;
  const [tab, setTab] = useState(groups[0]!.id);
  const g = groups.find((x) => x.id === tab) ?? groups[0]!;
  return (
    <div className="scx-emoji" role="dialog" aria-label="Emojis">
      <div className="scx-emoji__tabs" role="tablist">
        {groups.map((x) => (
          <button
            key={x.id}
            type="button"
            role="tab"
            aria-selected={x.id === g.id}
            title={x.label}
            aria-label={x.label}
            onClick={() => setTab(x.id)}
          >
            {x.icon}
          </button>
        ))}
      </div>
      <div className="scx-emoji__grid" key={g.id}>
        {g.list.map((e) => (
          <button
            key={e}
            type="button"
            onClick={() => {
              rememberEmoji(e);
              onPick(e);
            }}
          >
            {e}
          </button>
        ))}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ campo de mensagem */

const reducedMotion = () =>
  typeof window !== 'undefined' &&
  !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/**
 * Toque num botão ao lado do campo sem tirar o foco dele: o teclado do celular fica aberto (antes
 * ele fechava a cada envio e a conversa pulava para cima e voltava).
 *
 * No iPhone (principalmente no app instalado) não basta segurar o pointerdown: o primeiro toque
 * fechava o teclado, a tela mudava de tamanho, o botão saía de baixo do dedo e o clique se
 * perdia (era preciso tocar de novo). No toque a ação roda no touchend, que é cancelado: sem
 * clique sintético, sem troca de foco. Mouse e teclado seguem pelo clique.
 */
export function keepFocusTap(action: () => void, disabled?: boolean) {
  return {
    onPointerDown: (e: { preventDefault(): void }) => e.preventDefault(),
    onMouseDown: (e: { preventDefault(): void }) => e.preventDefault(),
    onTouchEnd: (e: TouchEvent<HTMLButtonElement>) => {
      const t = e.changedTouches[0];
      const r = e.currentTarget.getBoundingClientRect();
      // Dedo arrastado para fora do botão: não é toque (o navegador também não clicaria).
      if (
        !t ||
        t.clientX < r.left ||
        t.clientX > r.right ||
        t.clientY < r.top ||
        t.clientY > r.bottom
      )
        return;
      e.preventDefault();
      if (!disabled) action();
    },
    onClick: action,
  };
}

/**
 * Botão redondo de enviar. Tocar nele não tira o foco do campo (o teclado do celular fica
 * aberto). A cada envio (`flights` sobe, pelo botão ou pelo Enter) o aviãozinho sai pelo canto
 * e um novo entra pelo outro, só com transform, e o botão segue na cor da loja até o voo acabar;
 * depois esmaece suave para o cinza do campo vazio. Antes ele ficava cinza no mesmo instante do
 * toque e o ícone sumia e voltava: parecia uma piscada.
 */
export function SendButton({
  flights,
  disabled,
  onSend,
  label = 'Enviar',
  title = 'Enviar (Enter)',
  icon,
}: {
  flights: number;
  disabled: boolean;
  onSend(): void;
  label?: string;
  title?: string;
  /** Ícone fixo no lugar do aviãozinho (ex.: o visto de "Salvar" na edição). */
  icon?: ReactNode;
}) {
  const [landed, setLanded] = useState(flights);
  const flying = !icon && flights > landed && !reducedMotion();
  return (
    <button
      type="button"
      className="scx-send"
      aria-label={label}
      title={title}
      disabled={disabled}
      data-flying={flying || undefined}
      {...keepFocusTap(onSend, disabled)}
    >
      {icon ?? (
        <SendHorizontal
          key={flights}
          size={20}
          className="scx-send__icon"
          data-fly={flights > 0 || undefined}
          onAnimationEnd={() => setLanded(flights)}
          aria-hidden
        />
      )}
    </button>
  );
}

/** Quantas barras a onda da gravação guarda (a barra de envio mais larga que se usa). */
const MAX_REC_BARS = 320;
/** Cada barra da onda da gravação: 3 px de barra + 2 px de espaço. */
const REC_BAR_STEP = 5;

/**
 * Onda ao vivo enquanto grava: ocupa toda a largura que sobra na barra de envio (pedido do
 * David, 02/12), com a voz mais nova entrando pela direita.
 */
function RecWave({ levels }: { levels: number[] }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [count, setCount] = useState(40);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () =>
      setCount(
        Math.max(8, Math.min(MAX_REC_BARS, Math.floor((el.clientWidth + 2) / REC_BAR_STEP))),
      );
    fit();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <span className="scx-rec__wave" ref={ref} aria-hidden>
      {Array.from({ length: count }, (_, i) => {
        const v = levels[levels.length - count + i];
        return (
          <span
            key={i}
            style={{ height: `${Math.round(15 + (v ?? 0) * 85)}%` }}
            data-on={v !== undefined || undefined}
          />
        );
      })}
    </span>
  );
}

export interface VoiceRecorder {
  /** Gravação em andamento (null parado). */
  rec: Recording | null;
  secs: number;
  levels: number[];
  busy: boolean;
  start(): Promise<void>;
  /** Para: `send` manda o áudio pelo `onNote`; sem ele, joga fora. */
  stop(send: boolean): Promise<void>;
}

/**
 * Gravação da nota de voz (do `ChatPane`, 0.305; também no chat da equipe, 0.387): tempo, onda,
 * limite de 5 minutos e o microfone solto ao sair da conversa ou do app (o áudio pela metade não
 * vai sozinho).
 */
export function useVoiceRecorder(o: {
  disabled?: boolean;
  onNote(note: { blob: Blob; seconds: number }): void;
  onStart?(): void;
  onError?(message: string): void;
}): VoiceRecorder {
  const [rec, setRec] = useState<Recording | null>(null);
  const [secs, setSecs] = useState(0);
  const [levels, setLevels] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const opts = useRef(o);
  opts.current = o;
  useEffect(() => {
    if (!rec) return;
    const t = window.setInterval(() => {
      setSecs(Math.floor((Date.now() - rec.startedAt) / 1000));
      setLevels((l) => [...l.slice(-(MAX_REC_BARS - 1)), rec.level()]);
    }, 120);
    return () => window.clearInterval(t);
  }, [rec]);
  // Saiu da conversa gravando: joga fora (e solta o microfone).
  const recRef = useRef<Recording | null>(null);
  recRef.current = rec;
  useEffect(() => () => recRef.current?.cancel(), []);
  // Saiu do app (ou trocou de aba) gravando: para na hora e solta o microfone (no iPhone ele
  // seguia ligado com o app em segundo plano). O áudio pela metade não é enviado sozinho.
  useEffect(() => {
    const stop = () => {
      const r = recRef.current;
      if (!r) return;
      r.cancel();
      recRef.current = null;
      setRec(null);
      opts.current.onError?.('Gravação parada ao sair do app: o áudio não foi enviado');
    };
    const onVis = () => document.visibilityState === 'hidden' && stop();
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('pagehide', stop);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('pagehide', stop);
    };
  }, []);

  async function start() {
    if (rec || busy || opts.current.disabled) return;
    setBusy(true);
    try {
      const r = await startRecording();
      // O app foi para segundo plano enquanto pedia o microfone: não começa a gravar escondido.
      if (document.visibilityState === 'hidden') return r.cancel();
      setSecs(0);
      setLevels([]);
      setRec(r);
      opts.current.onStart?.();
    } catch (e) {
      opts.current.onError?.((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function stop(send: boolean) {
    const r = rec;
    if (!r) return;
    setRec(null);
    if (!send) return r.cancel();
    setBusy(true);
    try {
      const note = await r.stop();
      if (!note) return opts.current.onError?.('Áudio curto demais: segure um pouco mais');
      opts.current.onNote(note);
    } finally {
      setBusy(false);
    }
  }
  // Limite de 5 minutos por áudio (o WhatsApp aceita mais, mas a caixa sobe tudo de uma vez).
  const stopRef = useRef(stop);
  stopRef.current = stop;
  useEffect(() => {
    if (rec && secs >= 300) void stopRef.current(true);
  }, [secs, rec]);

  return { rec, secs, levels, busy, start, stop };
}

/** Barra de envio enquanto grava: apagar, tempo, onda e enviar. */
export function RecordingBar({ recorder, flights }: { recorder: VoiceRecorder; flights: number }) {
  return (
    <div className="scx-compose__row scx-rec" role="group" aria-label="Gravando áudio">
      <button
        type="button"
        className="scx-icon scx-rec__cancel"
        aria-label="Apagar áudio"
        title="Apagar"
        onClick={() => void recorder.stop(false)}
      >
        <Trash2 size={20} />
      </button>
      <span className="scx-rec__dot" aria-hidden />
      <span className="scx-rec__time" aria-live="off">
        {clock(recorder.secs)}
      </span>
      <RecWave levels={recorder.levels} />
      <SendButton
        flights={flights}
        disabled={recorder.busy}
        onSend={() => void recorder.stop(true)}
        label="Enviar áudio"
        title="Enviar áudio"
      />
    </div>
  );
}

/** Microfone no lugar do aviãozinho quando o campo está vazio (como no WhatsApp). */
export function MicButton({ recorder, disabled }: { recorder: VoiceRecorder; disabled?: boolean }) {
  const off = recorder.busy || !!disabled;
  return (
    <button
      type="button"
      className="scx-send scx-mic"
      aria-label="Gravar áudio"
      title="Gravar áudio"
      disabled={off}
      {...keepFocusTap(() => void recorder.start(), off)}
    >
      <Mic size={20} />
    </button>
  );
}

export interface SendInput {
  body: string;
  fileId?: string | null;
  /** Duração da nota de voz (segundos). */
  seconds?: number | null;
  orderNumber?: number | null;
  ticketId?: string | null;
}

export interface ChatPaneProps extends Omit<ThreadProps, 'onRetry'> {
  /** Envia a mensagem (o arquivo já subiu) e devolve a mensagem salva. */
  send(input: SendInput): Promise<ChatMessage>;
  /** Caminho da API para subir foto/vídeo. */
  uploadPath: string;
  onTyping?(): void;
  disabled?: boolean;
  disabledHint?: ReactNode;
  placeholder?: string;
  /**
   * Respostas prontas (equipe). Com atalho, digitar "/atalho" no campo também abre a lista já
   * filtrada (caixa do WhatsApp).
   */
  quickReplies?: (string | QuickReply)[];
  /** Botão "Editar respostas rápidas" no fim da lista. */
  onEditQuickReplies?(): void;
  /** Troca as variáveis da resposta rápida ({cliente}, {loja}, {link}) antes de ir ao campo. */
  fillQuick?(body: string): string;
  /** Botão de gravar áudio (nota de voz) quando o campo está vazio. */
  voice?: boolean;
  /** Foto e vídeo, ou só foto (WhatsApp da loja: só foto). */
  allowVideo?: boolean;
  /** Formato da foto reduzida (o WhatsApp abre JPEG em qualquer celular). */
  imageType?: 'image/webp' | 'image/jpeg';
  /** Qualquer arquivo como documento (caixa do WhatsApp, 0.351; outros chats, 0.353). */
  allowFiles?: boolean;
  /**
   * Caminho da API para subir o documento, quando não é o mesmo da foto/vídeo (chats do sistema,
   * 0.353: `/store/chat/documents`, `/help/chat/documents`...). Sem ele, vai pelo `uploadPath`.
   */
  documentPath?: string;
  /** Teto do vídeo (WhatsApp da loja: 16 MB). */
  maxVideoBytes?: number;
  /** Pedido que vai junto da próxima mensagem. */
  orderNumber?: number | null;
  onClearOrder?(): void;
  /** Tocar no "Sobre o pedido #N" do campo abre o pedido (cardápio do cliente). */
  onOpenOrder?(orderNumber: number): void;
  /**
   * Nome de quem escreve (como o servidor devolve no balão): a mensagem que está indo já entra
   * com ele e o balão não muda de grupo quando o servidor responde.
   */
  myName?: string | null;
  /** Chamados que dá para citar pelo clipe (conversa com a Comandou). */
  tickets?: ChatTicket[];
  /** Chamado que já vem citado na próxima mensagem. */
  initialTicket?: ChatTicket | null;
  /** Texto que já vem no campo. */
  initialText?: string;
  onSent?(m: ChatMessage): void;
  onError?(message: string): void;
  autoFocus?: boolean;
}

export interface QuickReply {
  shortcut: string | null;
  /** Nome curto que aparece na lista (ex.: "Chave Pix"). */
  title?: string | null;
  body: string;
}

let localSeq = 0;

/** Conversa completa: mensagens, emojis, foto/vídeo (arrastar, colar ou câmera) e envio. */
export function ChatPane(props: ChatPaneProps) {
  const {
    send,
    uploadPath,
    onTyping,
    disabled,
    disabledHint,
    placeholder = 'Escreva uma mensagem',
    quickReplies,
    onEditQuickReplies,
    fillQuick,
    voice = false,
    allowVideo = true,
    imageType,
    allowFiles = false,
    documentPath,
    maxVideoBytes,
    orderNumber,
    onClearOrder,
    onOpenOrder,
    myName = null,
    tickets,
    initialTicket = null,
    initialText = '',
    onSent,
    onError,
    autoFocus,
    ...thread
  } = props;
  const [text, setText] = useState(initialText);
  const quick: QuickReply[] = (quickReplies ?? []).map((q) =>
    typeof q === 'string' ? { shortcut: null, body: q } : q,
  );
  // "/pix": a lista de respostas rápidas abre filtrada pelo atalho (como no WhatsApp Business).
  const slash = /^\/[a-z0-9_-]*$/i.test(text) ? text.slice(1).toLowerCase() : null;
  const slashMatches =
    slash === null ? [] : quick.filter((q) => q.shortcut && q.shortcut.startsWith(slash));
  const [file, setFile] = useState<Prepared | null>(null);
  const [ticket, setTicket] = useState<ChatTicket | null>(initialTicket);
  useEffect(() => {
    if (initialTicket) setTicket(initialTicket);
  }, [initialTicket]);
  const [preparing, setPreparing] = useState(false);
  const [pending, setPending] = useState<
    (ChatMessage & { input: SendInput; prepared?: Prepared })[]
  >([]);
  const [progress, setProgress] = useState<Record<string, number>>({});
  const [panel, setPanel] = useState<null | 'emoji' | 'attach' | 'quick' | 'ticket'>(null);
  const box = useRef<HTMLDivElement>(null);
  const drag = useFileDrag(box, !disabled, (e) => {
    void pick(mediaFiles(e.dataTransfer?.files, allowFiles)[0]);
  });
  // Mensagem enviada: a chave da tela continua a de quando ela estava indo (`local-N`), então o
  // balão fica no lugar quando o servidor responde (sem piscar nem repetir o efeito de envio).
  const sentKeys = useRef(new Map<string, string>());
  // Foto ou vídeo que acabou de ir: o balão segue mostrando o arquivo do aparelho (trocar pelo
  // endereço do servidor baixava de novo e a foto sumia e voltava).
  const previews = useRef(new Map<string, string>());
  // Prévias que foram junto de uma mensagem: só são liberadas ao sair da conversa.
  const sentPreviews = useRef(new Set<string>());
  useEffect(() => {
    const sent = sentPreviews.current;
    return () => sent.forEach((url) => URL.revokeObjectURL(url));
  }, []);
  // Nome com que o servidor grava as mensagens de quem escreve: a que está indo já entra com ele.
  const selfName = useRef<string | null>(myName);
  // Cada envio faz o aviãozinho do botão sair e voltar (o ícone nasce de novo).
  const [flights, setFlights] = useState(0);
  // Mensagens mandadas em seguida chegam ao servidor na ordem em que foram escritas: a foto sobe
  // ao mesmo tempo, mas cada mensagem espera a de antes ser salva (ou falhar) para ser gravada.
  const order = useRef<Promise<void>>(Promise.resolve());
  const input = useRef<HTMLTextAreaElement>(null);
  const compose = useRef<HTMLDivElement>(null);
  const gallery = useRef<HTMLInputElement>(null);
  const photo = useRef<HTMLInputElement>(null);
  const video = useRef<HTMLInputElement>(null);
  const docs = useRef<HTMLInputElement>(null);
  const lastTyping = useRef(0);

  // Texto pronto (ex.: "Sobre o meu pedido") só entra com o campo vazio: nunca apaga o que a
  // pessoa já escreveu.
  useEffect(() => {
    if (initialText) setText((t) => (t.trim() ? t : initialText));
  }, [initialText]);

  // Campo cresce com o texto (até ~6 linhas).
  useLayoutEffect(() => {
    const el = input.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 150)}px`;
  }, [text]);

  useEffect(() => {
    if (autoFocus && !coarse()) input.current?.focus();
  }, [autoFocus]);

  /** Item do menu do clipe: fecha o menu e abre a galeria ou a câmera. */
  const choose = (el: { current: HTMLInputElement | null }) => {
    setPanel(null);
    el.current?.click();
  };

  // Menu, emojis ou respostas prontas abertos: tocar na conversa (fora do campo) fecha.
  useEffect(() => {
    if (!panel) return;
    const onDown = (e: PointerEvent) => {
      if (!compose.current?.contains(e.target as Node)) setPanel(null);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [panel]);

  // Libera a prévia que saiu do campo sem ser enviada (a enviada fica com a mensagem).
  useEffect(
    () => () => {
      if (file && !sentPreviews.current.has(file.previewUrl)) URL.revokeObjectURL(file.previewUrl);
    },
    [file],
  );

  const pick = useCallback(
    async (f: File | undefined) => {
      if (!f) return;
      setPanel(null);
      setPreparing(true);
      try {
        const prepared = await prepareFile(f, {
          imageType,
          documents: allowFiles,
          maxVideoBytes,
        });
        if (prepared.kind === 'video' && !allowVideo) {
          URL.revokeObjectURL(prepared.previewUrl);
          throw new Error('Aqui vai só foto (vídeo não sai pelo WhatsApp da loja)');
        }
        setFile(prepared);
      } catch (e) {
        onError?.((e as Error).message);
      } finally {
        setPreparing(false);
      }
    },
    [onError, imageType, allowVideo, allowFiles, maxVideoBytes],
  );

  async function deliver(id: string, inputData: SendInput, prepared?: Prepared) {
    setPending((p) => p.map((m) => (m.id === id ? { ...m, pending: 'sending' } : m)));
    const turn = order.current;
    let done = () => {};
    order.current = new Promise<void>((r) => (done = r));
    try {
      let fileId = inputData.fileId ?? null;
      if (prepared && !fileId) {
        const path = prepared.kind === 'document' && documentPath ? documentPath : uploadPath;
        const up = await uploadFile(path, prepared, (f) => setProgress((p) => ({ ...p, [id]: f })));
        fileId = up.id;
        // Se o envio da mensagem falhar, tenta de novo sem subir o arquivo outra vez.
        setPending((p) =>
          p.map((m) => (m.id === id ? { ...m, input: { ...m.input, fileId } } : m)),
        );
      }
      await turn;
      const saved = await send({ ...inputData, fileId });
      sentKeys.current.set(saved.id, id);
      if (saved.authorName) selfName.current = saved.authorName;
      // A prévia do aparelho fica com a mensagem salva (liberada ao sair da conversa).
      if (prepared) previews.current.set(saved.id, prepared.previewUrl);
      setPending((p) => p.filter((m) => m.id !== id));
      onSent?.(saved);
    } catch (e) {
      setPending((p) => p.map((m) => (m.id === id ? { ...m, pending: 'failed' } : m)));
      onError?.((e as Error).message);
    } finally {
      done();
      setProgress((p) => {
        const n = { ...p };
        delete n[id];
        return n;
      });
    }
  }

  function submit(note?: Prepared) {
    const typingNow = document.activeElement === input.current;
    // A nota de voz vai sozinha: o texto que estiver no campo continua lá.
    const body = note ? '' : text.trim();
    if (disabled || (!note && !body && !file && !orderNumber && !ticket)) return;
    const id = `local-${++localSeq}`;
    const inputData: SendInput = {
      body,
      orderNumber: note ? null : (orderNumber ?? null),
      ticketId: note ? null : (ticket?.id ?? null),
      ...(note?.seconds ? { seconds: note.seconds } : {}),
    };
    const prepared = note ?? file ?? undefined;
    if (prepared) sentPreviews.current.add(prepared.previewUrl);
    setPending((p) => [
      ...p,
      {
        id,
        sender: thread.side,
        authorName: selfName.current,
        body,
        file: null,
        fileGone: prepared ? prepared.kind : null,
        localUrl: prepared?.previewUrl,
        localSeconds: prepared?.seconds,
        localName: prepared?.kind === 'document' ? prepared.name : undefined,
        orderNumber: inputData.orderNumber ?? null,
        orderId: null,
        ticket: note ? null : ticket,
        createdAt: new Date().toISOString(),
        pending: 'sending',
        input: inputData,
        prepared,
      },
    ]);
    if (!note) {
      setText('');
      setFile(null);
      setTicket(null);
      onClearOrder?.();
    }
    setPanel(null);
    setFlights((n) => n + 1);
    void deliver(id, inputData, prepared);
    // Quem estava digitando continua digitando (no celular, o teclado não fecha).
    if (!coarse() || typingNow) input.current?.focus({ preventScroll: true });
  }

  function applyQuick(q: QuickReply) {
    const body = (fillQuick ? fillQuick(q.body) : q.body).slice(0, 2000);
    setText(body);
    setPanel(null);
    requestAnimationFrame(() => {
      const el = input.current;
      if (!el) return;
      el.focus();
      el.selectionStart = el.selectionEnd = body.length;
    });
  }

  // ---------------------------------------------------------------- nota de voz
  const voiceRec = useVoiceRecorder({
    disabled,
    onStart: onTyping,
    onError,
    onNote: (note) =>
      submit({
        kind: 'audio',
        blob: note.blob,
        previewUrl: URL.createObjectURL(note.blob),
        seconds: note.seconds,
        name: 'audio.ogg',
      }),
  });
  const rec = voiceRec.rec;

  function onKey(e: KeyboardEvent<HTMLTextAreaElement>) {
    // "/atalho" + Enter (ou Tab): usa a primeira resposta rápida da lista.
    if ((e.key === 'Enter' || e.key === 'Tab') && slashMatches.length && !e.shiftKey) {
      e.preventDefault();
      applyQuick(slashMatches[0]!);
      return;
    }
    // Computador: Enter envia, Shift+Enter quebra a linha. Celular: Enter quebra a linha.
    if (e.key === 'Enter' && !e.shiftKey && !coarse() && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit();
    }
  }

  function changed(v: string) {
    setText(v);
    const now = Date.now();
    if (v && onTyping && now - lastTyping.current > 2500) {
      lastTyping.current = now;
      onTyping();
    }
  }

  function insert(s: string) {
    const el = input.current;
    if (!el) return setText((t) => t + s);
    const start = el.selectionStart ?? text.length;
    const end = el.selectionEnd ?? text.length;
    const next = text.slice(0, start) + s + text.slice(end);
    setText(next);
    requestAnimationFrame(() => {
      el.selectionStart = el.selectionEnd = start + s.length;
      if (!coarse()) el.focus();
    });
  }

  function onPaste(e: ClipboardEvent) {
    const files = mediaFiles(e.clipboardData?.items, allowFiles);
    if (files.length) {
      e.preventDefault();
      void pick(files[0]);
    }
  }

  const shown: ChatMessage[] = [
    ...thread.messages.map((m) => {
      const local = previews.current.get(m.id);
      return local && !m.localUrl ? { ...m, localUrl: local } : m;
    }),
    ...pending.map((p) => ({ ...p, body: p.body })),
  ];
  const canSend = !disabled && !preparing && (!!text.trim() || !!file || !!orderNumber || !!ticket);
  // Campo vazio e gravação ligada: no lugar do aviãozinho vem o microfone (como no WhatsApp).
  const showMic = voice && !canSend && !preparing && canRecord();
  const quickList = slash !== null ? slashMatches : quick;

  return (
    <div ref={box} className="scx" data-drag={drag || undefined}>
      <Thread
        {...thread}
        messages={shown}
        keyOf={(m) => sentKeys.current.get(m.id) ?? m.id}
        onRetry={(m) => {
          const p = pending.find((x) => x.id === m.id);
          if (p) void deliver(p.id, p.input, p.prepared);
        }}
      />
      {Object.keys(progress).length > 0 && (
        <div className="scx-progress" role="progressbar" aria-label="Enviando arquivo">
          <span
            style={{
              width: `${Math.round(
                (Object.values(progress).reduce((a, b) => a + b, 0) /
                  Object.values(progress).length) *
                  100,
              )}%`,
            }}
          />
        </div>
      )}
      {drag && (
        <div className="scx-drop">
          {allowFiles
            ? 'Solte o arquivo para enviar'
            : allowVideo
              ? 'Solte a foto ou o vídeo para enviar'
              : 'Solte a foto para enviar'}
        </div>
      )}

      <div className="scx-compose" ref={compose}>
        {disabled && disabledHint ? (
          <div className="scx-compose__off">{disabledHint}</div>
        ) : (
          <>
            {(file || preparing || orderNumber || ticket) && (
              <div className="scx-attach">
                {preparing && <span className="scx-attach__busy">Preparando arquivo…</span>}
                {file && (
                  <div className="scx-attach__file">
                    {file.kind === 'image' ? (
                      <img src={file.previewUrl} alt="Prévia" />
                    ) : file.kind === 'document' ? (
                      <span className="scx-attach__doc" aria-hidden>
                        <FileText size={22} />
                      </span>
                    ) : (
                      <video src={file.previewUrl} muted playsInline preload="metadata" />
                    )}
                    <span>
                      {file.kind === 'document' ? (
                        <b className="scx-attach__name">{file.name}</b>
                      ) : null}
                      {file.kind === 'image'
                        ? 'Foto'
                        : file.kind === 'document'
                          ? docLabel(file.name)
                          : 'Vídeo'}{' '}
                      · {fileSize(file.blob.size)}
                      <small>Escreva uma legenda, se quiser</small>
                    </span>
                    <button type="button" aria-label="Tirar arquivo" onClick={() => setFile(null)}>
                      <X size={16} />
                    </button>
                  </div>
                )}
                {orderNumber && (
                  <div className="scx-attach__order">
                    <ReceiptText size={15} />
                    {onOpenOrder ? (
                      <button
                        type="button"
                        className="scx-attach__open"
                        title="Abrir o pedido"
                        onClick={() => onOpenOrder(orderNumber)}
                      >
                        Sobre o pedido #{orderNumber}
                      </button>
                    ) : (
                      <span className="scx-attach__label">Sobre o pedido #{orderNumber}</span>
                    )}
                    {onClearOrder && (
                      <button type="button" aria-label="Não citar o pedido" onClick={onClearOrder}>
                        <X size={14} />
                      </button>
                    )}
                  </div>
                )}
                {ticket && (
                  <div className="scx-attach__order">
                    <LifeBuoy size={15} />
                    <span className="scx-attach__label">Sobre o chamado {ticket.code}</span>
                    <span className="scx-attach__title">{ticket.title}</span>
                    <button
                      type="button"
                      aria-label="Não citar o chamado"
                      onClick={() => setTicket(null)}
                    >
                      <X size={14} />
                    </button>
                  </div>
                )}
              </div>
            )}
            {panel === 'emoji' && <EmojiPanel onPick={insert} />}
            {(panel === 'quick' || slashMatches.length > 0) && !rec && (
              <div className="scx-quick" role="menu" aria-label="Respostas rápidas">
                {quickList.length === 0 && (
                  <p className="scx-quick__empty">
                    Nenhuma resposta rápida ainda. Crie as mais usadas (Pix, horário, endereço).
                  </p>
                )}
                {quickList.map((q, i) => (
                  <button
                    key={`${q.shortcut ?? ''}:${i}`}
                    type="button"
                    role="menuitem"
                    data-slash={q.shortcut ? '' : undefined}
                    onClick={() => applyQuick(q)}
                  >
                    <span className="scx-quick__head">
                      {q.title && <strong className="scx-quick__title">{q.title}</strong>}
                      {q.shortcut && <b className="scx-quick__key">/{q.shortcut}</b>}
                    </span>
                    <span className="scx-quick__body">
                      {fillQuick ? fillQuick(q.body) : q.body}
                    </span>
                  </button>
                ))}
                {onEditQuickReplies && (
                  <button
                    type="button"
                    className="scx-quick__edit"
                    onClick={() => {
                      setPanel(null);
                      onEditQuickReplies();
                    }}
                  >
                    <Pencil size={14} /> Editar respostas rápidas
                  </button>
                )}
              </div>
            )}
            {rec ? (
              <RecordingBar recorder={voiceRec} flights={flights} />
            ) : (
              <div className="scx-compose__row">
                {/* O menu do clipe flutua acima dele, sem empurrar a conversa para cima. */}
                <div className="scx-anchor">
                  <button
                    type="button"
                    className="scx-icon"
                    data-on={panel === 'attach' || undefined}
                    aria-label={
                      allowFiles
                        ? 'Enviar foto, vídeo ou arquivo'
                        : allowVideo
                          ? 'Enviar foto ou vídeo'
                          : 'Enviar foto'
                    }
                    aria-haspopup="menu"
                    aria-expanded={panel === 'attach'}
                    title={allowFiles ? 'Anexar' : allowVideo ? 'Foto ou vídeo' : 'Foto'}
                    onClick={() => setPanel((p) => (p === 'attach' ? null : 'attach'))}
                  >
                    <Paperclip size={20} />
                  </button>
                  {panel === 'attach' && (
                    <div className="scx-menu" role="menu">
                      <button type="button" role="menuitem" onClick={() => choose(gallery)}>
                        <Paperclip size={18} />{' '}
                        {allowVideo ? 'Foto ou vídeo da galeria' : 'Foto da galeria'}
                      </button>
                      <button type="button" role="menuitem" onClick={() => choose(photo)}>
                        <Camera size={18} /> Tirar foto
                      </button>
                      {allowVideo && (
                        <button type="button" role="menuitem" onClick={() => choose(video)}>
                          <Video size={18} /> Gravar vídeo
                        </button>
                      )}
                      {allowFiles && (
                        <button type="button" role="menuitem" onClick={() => choose(docs)}>
                          <FileText size={18} /> Documento ou arquivo
                        </button>
                      )}
                      {(quick.length > 0 || onEditQuickReplies) && (
                        <button type="button" role="menuitem" onClick={() => setPanel('quick')}>
                          <Zap size={18} /> Resposta rápida
                        </button>
                      )}
                      {tickets && (
                        <button type="button" role="menuitem" onClick={() => setPanel('ticket')}>
                          <LifeBuoy size={18} /> Um chamado
                        </button>
                      )}
                    </div>
                  )}
                  {panel === 'ticket' && tickets && (
                    <div className="scx-menu scx-menu--tickets" role="menu" aria-label="Chamados">
                      {tickets.length === 0 ? (
                        <p className="scx-menu__empty">
                          Nenhum chamado ainda. Abra um em Sistema › Chamados.
                        </p>
                      ) : (
                        tickets.map((t) => (
                          <button
                            key={t.id}
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setTicket(t);
                              setPanel(null);
                              requestAnimationFrame(() => input.current?.focus());
                            }}
                          >
                            <LifeBuoy size={18} />
                            <span className="scx-menu__ticket">
                              <strong>{t.title}</strong>
                              <small>
                                {t.code}
                                {t.statusLabel ? ` · ${t.statusLabel}` : ''}
                              </small>
                            </span>
                          </button>
                        ))
                      )}
                    </div>
                  )}
                </div>
                {(quick.length > 0 || onEditQuickReplies) && (
                  <button
                    type="button"
                    className="scx-icon"
                    data-on={panel === 'quick' || undefined}
                    aria-label="Respostas rápidas"
                    title="Respostas rápidas (ou digite /)"
                    onClick={() => setPanel((p) => (p === 'quick' ? null : 'quick'))}
                  >
                    <Zap size={19} />
                  </button>
                )}
                <div className="scx-field">
                  <textarea
                    data-format="wa"
                    ref={input}
                    rows={1}
                    value={text}
                    maxLength={2000}
                    placeholder={placeholder}
                    aria-label="Mensagem"
                    enterKeyHint={coarse() ? 'enter' : 'send'}
                    onChange={(e) => changed(e.target.value)}
                    onKeyDown={onKey}
                    onPaste={onPaste}
                    onFocus={() => panel === 'emoji' && coarse() && setPanel(null)}
                  />
                  <button
                    type="button"
                    className="scx-icon scx-icon--in"
                    data-on={panel === 'emoji' || undefined}
                    aria-label="Emojis"
                    title="Emojis"
                    onClick={() => {
                      setPanel((p) => (p === 'emoji' ? null : 'emoji'));
                      if (coarse()) input.current?.blur();
                    }}
                  >
                    <Smile size={20} />
                  </button>
                </div>
                {showMic ? (
                  <MicButton recorder={voiceRec} disabled={disabled} />
                ) : (
                  <SendButton flights={flights} disabled={!canSend} onSend={() => submit()} />
                )}
              </div>
            )}
            <input
              ref={gallery}
              type="file"
              hidden
              accept={
                allowVideo ? 'image/*,video/mp4,video/quicktime,video/webm,.mov,.mp4' : 'image/*'
              }
              onChange={(e) => {
                void pick(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
            <input
              ref={docs}
              type="file"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f && f.size > MAX_DOCUMENT_BYTES) {
                  onError?.(`Arquivo de ${fileSize(f.size)}: o máximo é 16 MB.`);
                  return;
                }
                void pick(f);
              }}
            />
            <input
              ref={photo}
              type="file"
              hidden
              accept="image/*"
              capture="environment"
              onChange={(e) => {
                void pick(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
            <input
              ref={video}
              type="file"
              hidden
              accept="video/*"
              capture="environment"
              onChange={(e) => {
                void pick(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
          </>
        )}
      </div>
    </div>
  );
}

/** Junta mensagens novas às que já estão na tela (sem repetir) e mantém a ordem. */
export function mergeMessages(list: ChatMessage[], add: ChatMessage[]): ChatMessage[] {
  const map = new Map(list.map((m) => [m.id, m]));
  for (const m of add) map.set(m.id, m);
  return [...map.values()].sort((a, b) =>
    a.createdAt === b.createdAt ? a.id.localeCompare(b.id) : a.createdAt.localeCompare(b.createdAt),
  );
}

export type { ChatMessage, Sender };
