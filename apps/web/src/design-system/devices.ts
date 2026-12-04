import { useSyncExternalStore } from 'react';

/**
 * Os três aparelhos do app da equipe (redesenho de 30/11, BRIEF seção 4). Os cortes são os que o
 * app já usava (640 px aparece em mais de 60 regras): celular até 640 px, tablet de 641 a 1099 px
 * (deitado e em pé) e notebook de 1100 px. Mudou aqui, mude também os `@media` de app-frame.css.
 *
 * - celular: barra de abas embaixo (Hoje, 2 abas da pessoa, Vender no meio e Menu);
 * - tablet: trilho de ícones de 88 px à esquerda, detalhe num painel ao lado da lista;
 * - notebook: o menu lateral de sempre (não muda).
 */
export const PHONE_MQ = '(max-width: 640px)';
/**
 * Tablet: de 641 a 1099 px, ou tela de toque até 1400 px (o tablet deitado de 1180 × 820 passa
 * dos 1100 px, mas é tablet: dedo, não mouse).
 */
export const TABLET_MQ =
  '(min-width: 641px) and (max-width: 1099px), (min-width: 641px) and (max-width: 1400px) and (pointer: coarse)';

/**
 * Mouse de verdade (0.326.1): só aí o app põe o cursor num campo sozinho. No iPad e no celular,
 * focar um campo sem o toque da pessoa abre o teclado e cobre a tela.
 */
export const MOUSE_MQ = '(hover: hover) and (pointer: fine)';

export type Device = 'phone' | 'tablet' | 'desktop';

const mq = (q: string) =>
  typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia(q)
    : null;

/** Verdadeiro enquanto a consulta de mídia vale; acompanha a janela mudando de tamanho. */
export function useMedia(query: string, fallback = false): boolean {
  return useSyncExternalStore(
    (cb) => {
      const m = mq(query);
      m?.addEventListener?.('change', cb);
      return () => m?.removeEventListener?.('change', cb);
    },
    () => mq(query)?.matches ?? fallback,
    () => fallback,
  );
}

export function deviceNow(): Device {
  if (mq(PHONE_MQ)?.matches) return 'phone';
  if (mq(TABLET_MQ)?.matches) return 'tablet';
  return 'desktop';
}

/** Aparelho atual (celular, tablet ou notebook), pela largura da janela. */
export function useDevice(): Device {
  const phone = useMedia(PHONE_MQ);
  const tablet = useMedia(TABLET_MQ);
  return phone ? 'phone' : tablet ? 'tablet' : 'desktop';
}
