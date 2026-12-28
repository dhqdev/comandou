import { useSyncExternalStore } from 'react';
import { foodGlyph } from './food-glyph';
import type { Section } from './menu-core';
import { track } from './pixel';

/**
 * Como o cardápio se arruma em cada tela:
 * - phone (até 699px): abas embaixo, carrossel de categorias e uma categoria por vez;
 * - tablet (700–1099px): estilo totem, com barra no topo, categorias numa coluna à esquerda e
 *   todas as seções em sequência (tocar numa categoria rola até ela);
 * - desktop (1100px+): menu lateral fixo com as categorias e, nas telas largas, a sacola ao lado.
 */
export type Layout = 'phone' | 'tablet' | 'desktop';

const TABLET = '(min-width: 700px)';
const DESKTOP = '(min-width: 1100px)';

function match(q: string) {
  return typeof window !== 'undefined' && !!window.matchMedia?.(q).matches;
}
export function currentLayout(): Layout {
  return match(DESKTOP) ? 'desktop' : match(TABLET) ? 'tablet' : 'phone';
}
function subscribeLayout(cb: () => void) {
  if (typeof window === 'undefined' || !window.matchMedia) return () => undefined;
  const lists = [TABLET, DESKTOP].map((q) => window.matchMedia(q));
  lists.forEach((l) => l.addEventListener?.('change', cb));
  return () => lists.forEach((l) => l.removeEventListener?.('change', cb));
}
export function useLayout(): Layout {
  return useSyncExternalStore(subscribeLayout, currentLayout, () => 'phone');
}

export { buildSections, sectionPhoto, type Section } from './menu-core';

/** Desenho da seção sem foto: pelo nome dela, ou o do primeiro produto que tiver desenho. */
export const sectionGlyph = (s: Section) =>
  s.id === '__popular'
    ? '🔥'
    : s.id === '__featured'
      ? '⭐'
      : (foodGlyph(s.name) ?? s.products.map((p) => foodGlyph(p.name)).find(Boolean) ?? null);

/* ------------------------------------------------------------------ seção ativa (rolagem) */
/*
 * A seção que está na tela agora (a rolagem marca) e o pedido de "ir até a seção" que vem do
 * menu lateral. Ficam fora do React: o menu lateral e a tela do início leem o mesmo valor.
 */
let active: string | null = null;
let pending: string | null = null;
const subs = new Set<() => void>();
const JUMP = 'sf:jump';

export function setActiveSection(id: string | null) {
  if (id === active) return;
  active = id;
  subs.forEach((f) => f());
}
function subscribeActive(cb: () => void) {
  subs.add(cb);
  return () => subs.delete(cb);
}
export function useActiveSection() {
  return useSyncExternalStore(
    subscribeActive,
    () => active,
    () => null,
  );
}

/** Pede para o início rolar até a seção (agora, se ele está aberto; senão, ao abrir). */
export function requestJump(id: string) {
  track('click_category', { targetId: id });
  pending = id;
  setActiveSection(id);
  window.dispatchEvent(new CustomEvent(JUMP, { detail: id }));
}
/** Pulo que ficou esperando o início abrir (o cliente tocou numa categoria em outra tela). */
export function takePendingJump() {
  const p = pending;
  pending = null;
  return p;
}
export function onJump(fn: (id: string) => void) {
  const h = (e: Event) => {
    pending = null;
    fn((e as CustomEvent<string>).detail);
  };
  window.addEventListener(JUMP, h);
  return () => window.removeEventListener(JUMP, h);
}
