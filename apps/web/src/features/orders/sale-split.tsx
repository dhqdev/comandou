import { useEffect, useRef, useState, type CSSProperties, type RefObject } from 'react';
import { haptic } from '../../lib/haptics';

/**
 * Divisão entre os produtos e os Itens do pedido na Nova venda (0.285, David: "quero que a gente
 * consiga expandir um ou o outro, igual é na tela principal"). Na 0.288 os itens foram para o
 * painel da direita e a alça saiu; na 0.318 (03/12, pedido do David) os itens voltam para baixo da
 * grade, numa tabela larga, com a alça no meio: segurar e arrastar aumenta um e diminui o outro.
 * No celular a tela rola inteira e os itens ficam na Sacola. A divisão fica guardada no aparelho.
 */

const KEY = 'cm-nsale-split';
export const SPLIT_DEFAULT = 0.4;
export const SPLIT_MIN = 0.15;
export const SPLIT_MAX = 0.8;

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

/**
 * Passo de uma fileira da grade (altura do cartão + espaço), medido pelos cartões na tela. Null
 * sem cartão (busca vazia, carregando).
 */
function rowStep(grid: HTMLElement): { step: number; pad: number } | null {
  const tiles = grid.querySelectorAll<HTMLElement>('.nsale__tile');
  if (!tiles.length) return null;
  const first = tiles[0]!;
  const gap = parseFloat(getComputedStyle(grid).rowGap) || 0;
  let step = first.offsetHeight + gap;
  for (const t of Array.from(tiles))
    if (t.offsetTop > first.offsetTop + 1) {
      step = t.offsetTop - first.offsetTop;
      break;
    }
  const cs = getComputedStyle(grid);
  return {
    step,
    pad: (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0) - gap,
  };
}

/**
 * Altura da grade com fileiras inteiras (0.326.1, pedido do David: "quando eu arrastar quero que
 * acompanhe a quantidade de itens que aparecem"): a alça anda de fileira em fileira, então nunca
 * fica um cartão cortado no meio. Devolve a parte dos itens e quantas fileiras aparecem.
 */
export function snapShare(
  wantedGrid: number,
  total: number,
  step: number,
  pad: number,
): { share: number; rows: number } {
  const maxRows = Math.max(1, Math.floor((total * (1 - SPLIT_MIN) - pad) / step));
  const minRows = Math.max(1, Math.ceil((total * (1 - SPLIT_MAX) - pad) / step));
  const rows = Math.min(maxRows, Math.max(minRows, Math.round((wantedGrid - pad) / step)));
  return { share: clampShare(1 - (rows * step + pad) / total), rows };
}

/**
 * A alça entre a grade e os itens: segurar e arrastar (mouse, dedo ou caneta), setas do teclado
 * ou dois cliques para voltar ao meio-termo. A parte de cada um sai da altura real das duas
 * fileiras no início do arraste, então segue o dedo mesmo com os mínimos da grade.
 */
export function SaleSplitter({
  share,
  setShare,
  gridRef,
  itemsRef,
}: {
  share: number;
  setShare(n: number): void;
  gridRef: RefObject<HTMLElement | null>;
  itemsRef: RefObject<HTMLElement | null>;
}) {
  const drag = useRef<{
    y: number;
    grid: number;
    items: number;
    step: number;
    pad: number;
    rows: number;
  } | null>(null);
  const [active, setActive] = useState(false);
  const el = useRef<HTMLDivElement>(null);
  // Safari do iPad: o touch-action nem sempre segura a rolagem do modal quando o dedo começa
  // na alça; com o touchmove não passivo o arraste é sempre da alça (05/12).
  useEffect(() => {
    const node = el.current;
    if (!node) return;
    const stop = (e: TouchEvent) => {
      if (e.cancelable) e.preventDefault();
    };
    node.addEventListener('touchmove', stop, { passive: false });
    return () => node.removeEventListener('touchmove', stop);
  }, []);
  /** Parte dos itens com fileiras inteiras para a grade de altura `wanted` (sem cartões: livre). */
  const snapTo = (wanted: number, total: number) => {
    const m = gridRef.current && rowStep(gridRef.current);
    if (!m) return { share: 1 - wanted / total, rows: 0 };
    return snapShare(wanted, total, m.step, m.pad);
  };
  // Ao abrir (e ao girar o iPad), a divisão guardada vira fileiras inteiras.
  useEffect(() => {
    let raf = 0;
    const fit = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        if (drag.current) return;
        const g = gridRef.current?.getBoundingClientRect().height ?? 0;
        const i = itemsRef.current?.getBoundingClientRect().height ?? 0;
        if (!g || !i || !gridRef.current || !rowStep(gridRef.current)) return;
        const next = snapTo(g, g + i).share;
        if (Math.abs(next - share) > 0.005) setShare(next);
      });
    };
    fit();
    const t = window.setTimeout(fit, 400);
    window.addEventListener('resize', fit);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(t);
      window.removeEventListener('resize', fit);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div
      ref={el}
      className="nsale__split"
      role="separator"
      aria-orientation="horizontal"
      aria-label="Arraste para aumentar os produtos ou os itens do pedido"
      aria-valuemin={Math.round((1 - SPLIT_MAX) * 100)}
      aria-valuemax={Math.round((1 - SPLIT_MIN) * 100)}
      aria-valuenow={Math.round((1 - share) * 100)}
      title="Segure e arraste para ajustar (dois cliques voltam ao padrão)"
      tabIndex={0}
      data-active={active || undefined}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        const g = gridRef.current?.getBoundingClientRect().height ?? 0;
        const i = itemsRef.current?.getBoundingClientRect().height ?? 0;
        if (!g || !i) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        const m = gridRef.current ? rowStep(gridRef.current) : null;
        drag.current = {
          y: e.clientY,
          grid: g,
          items: i,
          step: m?.step ?? 0,
          pad: m?.pad ?? 0,
          rows: m ? Math.round((g - m.pad) / m.step) : 0,
        };
        setActive(true);
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d) return;
        const wanted = d.grid + (e.clientY - d.y);
        const total = d.grid + d.items;
        if (!d.step) return setShare(1 - wanted / total);
        // De fileira em fileira: a grade cresce ou encolhe um cartão inteiro por vez.
        const r = snapShare(wanted, total, d.step, d.pad);
        if (r.rows !== d.rows) {
          d.rows = r.rows;
          haptic('select');
        }
        setShare(r.share);
      }}
      onPointerUp={() => {
        drag.current = null;
        setActive(false);
      }}
      onPointerCancel={() => {
        drag.current = null;
        setActive(false);
      }}
      onDoubleClick={() => {
        const g = gridRef.current?.getBoundingClientRect().height ?? 0;
        const i = itemsRef.current?.getBoundingClientRect().height ?? 0;
        setShare(g && i ? snapTo((g + i) * (1 - SPLIT_DEFAULT), g + i).share : SPLIT_DEFAULT);
      }}
      onKeyDown={(e) => {
        const g = gridRef.current?.getBoundingClientRect().height ?? 0;
        const i = itemsRef.current?.getBoundingClientRect().height ?? 0;
        const m = gridRef.current ? rowStep(gridRef.current) : null;
        // Com cartões, cada seta é uma fileira; sem eles, um pedacinho.
        const one = m && g + i ? m.step : (g + i) * (e.shiftKey ? 0.1 : 0.04);
        const wanted =
          e.key === 'ArrowUp'
            ? g - one
            : e.key === 'ArrowDown'
              ? g + one
              : e.key === 'Home'
                ? 0
                : e.key === 'End'
                  ? g + i
                  : null;
        if (wanted === null || !(g + i)) return;
        e.preventDefault();
        setShare(snapTo(wanted, g + i).share);
      }}
    >
      <span className="nsale__split-grip" aria-hidden />
    </div>
  );
}
