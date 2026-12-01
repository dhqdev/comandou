import { useState, type CSSProperties } from 'react';

/**
 * Divisão entre os produtos e os Itens do pedido na Nova venda (0.285, David: "quero que a gente
 * consiga expandir um ou o outro, igual é na tela principal, e deixe um pouco melhor de ver essa
 * parte"). A alça de arrastar saiu quando os itens foram para o painel da direita no tablet e no
 * notebook (0.288); no celular a tela rola inteira. Fica só a divisão guardada no aparelho, que a
 * grade ainda lê (`splitVars`).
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
