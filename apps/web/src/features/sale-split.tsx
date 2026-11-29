import { ChevronsDown, ChevronsUp } from 'lucide-react';
import {
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from 'react';

/**
 * Divisão entre os produtos e os Itens do pedido na Nova venda (0.285, David: "quero que a gente
 * consiga expandir um ou o outro, igual é na tela principal, e deixe um pouco melhor de ver essa
 * parte"). Como a alça entre o Salão e os Pedidos do PDV: segurar e arrastar muda a altura, e os
 * botões levam direto a mais produtos ou mais itens (tocar de novo volta ao meio-termo). O
 * tamanho fica guardado no aparelho. No celular a tela rola inteira e a alça some.
 */

const KEY = 'cm-nsale-split';
export const SPLIT_DEFAULT = 1 / 3;
export const SPLIT_MIN = 0.18;
export const SPLIT_MAX = 0.72;

export const clampShare = (n: number) =>
  Math.min(SPLIT_MAX, Math.max(SPLIT_MIN, Number.isFinite(n) ? n : SPLIT_DEFAULT));

function readShare() {
  try {
    const v = localStorage.getItem(KEY);
    return v === null ? SPLIT_DEFAULT : clampShare(Number(v));
  } catch {
    return SPLIT_DEFAULT;
  }
}

/** As frações da grade (produtos : itens) para a parte dos itens ter `share` da altura. */
export function splitVars(share: number): CSSProperties {
  const s = clampShare(share);
  return {
    '--nsale-grid-fr': `${((1 - s) * 3).toFixed(3)}fr`,
    '--nsale-items-fr': `${(s * 3).toFixed(3)}fr`,
  } as CSSProperties;
}

export function useSaleSplit() {
  const [share, setShareState] = useState(readShare);
  const setShare = (n: number) => {
    const v = clampShare(n);
    setShareState(v);
    try {
      localStorage.setItem(KEY, v.toFixed(3));
    } catch {
      /* sem armazenamento: vale só nesta visita */
    }
  };
  return { share, setShare };
}

/** A alça com os dois botões. `main` é a coluna da Nova venda (as variáveis vão nela). */
export function SaleSplit({
  main,
  share,
  setShare,
}: {
  main: React.RefObject<HTMLElement | null>;
  share: number;
  setShare: (n: number) => void;
}) {
  const drag = useRef<{ y: number; share: number; total: number; id: number; now: number } | null>(
    null,
  );
  const total = () => {
    const m = main.current;
    const grid = m?.querySelector<HTMLElement>('.nsale__grid');
    const items = m?.querySelector<HTMLElement>('.nsale__items');
    return (grid?.offsetHeight ?? 0) + (items?.offsetHeight ?? 0) || 1;
  };
  const paint = (n: number) => {
    const m = main.current;
    if (!m) return;
    for (const [k, v] of Object.entries(splitVars(n))) m.style.setProperty(k, String(v));
  };

  function down(e: ReactPointerEvent<HTMLDivElement>) {
    if (e.button !== 0 || (e.target as HTMLElement).closest('button')) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const items = main.current?.querySelector<HTMLElement>('.nsale__items');
    const t = total();
    const start = items ? items.offsetHeight / t : share;
    drag.current = { y: e.clientY, share: start, total: t, id: e.pointerId, now: start };
  }
  function move(e: ReactPointerEvent<HTMLDivElement>) {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    // Arrastar para cima aumenta os itens; para baixo, os produtos. Pinta direto na coluna (sem
    // redesenhar a grade de produtos a cada movimento) e grava ao soltar.
    d.now = clampShare(d.share - (e.clientY - d.y) / d.total);
    paint(d.now);
  }
  function up(e: ReactPointerEvent<HTMLDivElement>) {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    if (Math.abs(e.clientY - d.y) >= 4) setShare(d.now);
    else paint(share);
  }
  const moreProducts = share <= SPLIT_MIN + 0.01;
  const moreItems = share >= SPLIT_MAX - 0.01;

  return (
    <div
      className="nsale__split"
      role="separator"
      aria-orientation="horizontal"
      aria-label="Altura dos produtos e dos itens do pedido (setas para cima e para baixo)"
      aria-valuemin={Math.round(SPLIT_MIN * 100)}
      aria-valuemax={Math.round(SPLIT_MAX * 100)}
      aria-valuenow={Math.round(share * 100)}
      tabIndex={0}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onDoubleClick={(e) => {
        if (!(e.target as HTMLElement).closest('button')) setShare(SPLIT_DEFAULT);
      }}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return;
        if (e.key === 'ArrowUp') setShare(share + 0.05);
        else if (e.key === 'ArrowDown') setShare(share - 0.05);
        else return;
        e.preventDefault();
      }}
    >
      <button
        type="button"
        className="nsale__split-btn"
        aria-pressed={moreProducts}
        onClick={() => setShare(moreProducts ? SPLIT_DEFAULT : SPLIT_MIN)}
      >
        <ChevronsDown size={14} aria-hidden /> Mais produtos
      </button>
      <span className="nsale__split-grip" aria-hidden />
      <button
        type="button"
        className="nsale__split-btn"
        aria-pressed={moreItems}
        onClick={() => setShare(moreItems ? SPLIT_DEFAULT : SPLIT_MAX)}
      >
        <ChevronsUp size={14} aria-hidden /> Mais itens
      </button>
    </div>
  );
}
