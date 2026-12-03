import { useRef, useState, type CSSProperties, type RefObject } from 'react';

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
  const drag = useRef<{ y: number; grid: number; items: number } | null>(null);
  const [active, setActive] = useState(false);
  return (
    <div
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
        drag.current = { y: e.clientY, grid: g, items: i };
        setActive(true);
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d) return;
        const items = d.items - (e.clientY - d.y);
        setShare(items / (d.grid + d.items));
      }}
      onPointerUp={() => {
        drag.current = null;
        setActive(false);
      }}
      onPointerCancel={() => {
        drag.current = null;
        setActive(false);
      }}
      onDoubleClick={() => setShare(SPLIT_DEFAULT)}
      onKeyDown={(e) => {
        const step = e.shiftKey ? 0.1 : 0.04;
        const next =
          e.key === 'ArrowUp'
            ? share + step
            : e.key === 'ArrowDown'
              ? share - step
              : e.key === 'Home'
                ? SPLIT_MAX
                : e.key === 'End'
                  ? SPLIT_MIN
                  : null;
        if (next === null) return;
        e.preventDefault();
        setShare(next);
      }}
    >
      <span className="nsale__split-grip" aria-hidden />
    </div>
  );
}
