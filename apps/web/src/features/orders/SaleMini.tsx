import { GripVertical, Maximize2, MessageCircle, ReceiptText, X } from 'lucide-react';
import {
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { formatBRL } from '@comandou/shared';
import './sale-mini.css';

/** Onde a caixinha ficou da última vez (canto mais perto e a distância dele), neste aparelho. */
const POS_KEY = 'cm.saleMini.pos';
const MARGIN = 12;

interface Pos {
  x: number;
  y: number;
}

function readPos(): Pos | null {
  try {
    const p = JSON.parse(localStorage.getItem(POS_KEY) ?? 'null') as Pos | null;
    return p && Number.isFinite(p.x) && Number.isFinite(p.y) ? p : null;
  } catch {
    return null;
  }
}

/** Mantém a caixinha inteira dentro da tela (girou o tablet, a janela encolheu). */
export function clampPos(
  p: Pos,
  box: { w: number; h: number },
  view: { w: number; h: number },
): Pos {
  return {
    x: Math.min(Math.max(MARGIN, p.x), Math.max(MARGIN, view.w - box.w - MARGIN)),
    y: Math.min(Math.max(MARGIN, p.y), Math.max(MARGIN, view.h - box.h - MARGIN)),
  };
}

/**
 * Venda minimizada (0.383, pedido do David): a caixinha que flutua por cima da conversa do
 * WhatsApp enquanto a venda espera. Arrasta pela tela inteira (mouse e dedo), lembra o lugar, e
 * Retomar abre a venda de novo exatamente como estava. Só `transform` no movimento.
 */
export function SaleMini({
  name,
  items,
  total,
  onResume,
  onDiscard,
  onOpenChat,
}: {
  name: string;
  items: number;
  /** Em centavos. */
  total: number;
  onResume(): void;
  onDiscard(): void;
  /** Fora da conversa do cliente: volta para ela (a venda segue minimizada). */
  onOpenChat?(): void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<Pos | null>(null);
  const drag = useRef<{ id: number; dx: number; dy: number; moved: boolean } | null>(null);
  const [dragging, setDragging] = useState(false);

  const view = () => ({
    w: window.visualViewport?.width ?? window.innerWidth,
    h: window.visualViewport?.height ?? window.innerHeight,
  });
  const boxOf = () => {
    const r = ref.current?.getBoundingClientRect();
    return { w: r?.width ?? 300, h: r?.height ?? 64 };
  };

  // Primeira vez: canto de baixo à direita, acima do campo de escrever da conversa.
  useLayoutEffect(() => {
    const v = view();
    const b = boxOf();
    setPos(clampPos(readPos() ?? { x: v.w - b.w - 16, y: v.h - b.h - 96 }, b, v));
  }, []);

  useEffect(() => {
    const fit = () => setPos((p) => (p ? clampPos(p, boxOf(), view()) : p));
    window.addEventListener('resize', fit);
    window.visualViewport?.addEventListener('resize', fit);
    // A caixinha mudou de largura (apareceu o botão da conversa, o total cresceu): segue na tela.
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(fit);
    if (ref.current) ro?.observe(ref.current);
    return () => {
      window.removeEventListener('resize', fit);
      window.visualViewport?.removeEventListener('resize', fit);
      ro?.disconnect();
    };
  }, []);

  function down(e: ReactPointerEvent<HTMLElement>) {
    if (e.button !== 0 || !pos) return;
    // Os botões da caixinha são toques, não o começo de um arrasto.
    if ((e.target as HTMLElement).closest('button:not(.cm-salemini__grip)')) return;
    drag.current = { id: e.pointerId, dx: e.clientX - pos.x, dy: e.clientY - pos.y, moved: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  function move(e: ReactPointerEvent<HTMLElement>) {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const next = { x: e.clientX - d.dx, y: e.clientY - d.dy };
    if (!d.moved && pos && Math.hypot(next.x - pos.x, next.y - pos.y) < 4) return;
    if (!d.moved) setDragging(true);
    d.moved = true;
    setPos(clampPos(next, boxOf(), view()));
  }
  function up(e: ReactPointerEvent<HTMLElement>) {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    setDragging(false);
    if (d.moved && pos) {
      try {
        localStorage.setItem(POS_KEY, JSON.stringify(pos));
      } catch {
        /* aba anônima: só não lembra */
      }
    } else if (!(e.target as HTMLElement).closest('button')) onResume();
  }

  /** Setas do teclado na alça movem a caixinha (quem não usa mouse também arruma o lugar). */
  function key(e: React.KeyboardEvent) {
    const step = e.shiftKey ? 48 : 16;
    const d = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    }[e.key];
    if (!d || !pos) return;
    e.preventDefault();
    const next = clampPos({ x: pos.x + d[0]!, y: pos.y + d[1]! }, boxOf(), view());
    setPos(next);
    try {
      localStorage.setItem(POS_KEY, JSON.stringify(next));
    } catch {
      /* sem guardar */
    }
  }

  return (
    <div
      ref={ref}
      className="cm-salemini"
      role="region"
      aria-label={`Venda minimizada de ${name}`}
      data-dragging={dragging || undefined}
      style={{
        transform: pos ? `translate3d(${pos.x}px, ${pos.y}px, 0)` : undefined,
        visibility: pos ? undefined : 'hidden',
      }}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
    >
      <button
        type="button"
        className="cm-salemini__grip"
        aria-label="Mover a caixinha (use as setas)"
        title="Arraste para mudar de lugar"
        onKeyDown={key}
      >
        <GripVertical size={16} aria-hidden />
      </button>
      <span className="cm-salemini__icon" aria-hidden>
        <ReceiptText size={18} />
      </span>
      <span className="cm-salemini__text">
        <strong>{name}</strong>
        <small>
          {items === 0 ? 'Pedido sem itens' : `Pedido · ${items} ${items === 1 ? 'item' : 'itens'}`}
          {' · '}
          <span className="cm-num">{formatBRL(Math.max(0, total))}</span>
        </small>
      </span>
      {onOpenChat && (
        <button
          type="button"
          className="cm-salemini__x"
          aria-label={`Abrir a conversa de ${name}`}
          title="Abrir a conversa do WhatsApp"
          onClick={onOpenChat}
        >
          <MessageCircle size={17} />
        </button>
      )}
      <button
        type="button"
        className="cm-salemini__resume"
        onClick={onResume}
        title="Voltar para a venda como estava"
      >
        <Maximize2 size={15} aria-hidden />
        <span>Retomar</span>
      </button>
      <button
        type="button"
        className="cm-salemini__x"
        aria-label="Descartar a venda"
        title="Descartar a venda"
        onClick={onDiscard}
      >
        <X size={16} />
      </button>
    </div>
  );
}
