import type { PointerEvent as ReactPointerEvent } from 'react';
import './nav-fx.css';

/**
 * Ícone que se desenha no menu (0.366.1, pedido do David: "como se fosse desenhado… não é pra
 * movimentar"): o ícone do menu lateral, do trilho do tablet e das abas do celular não sai do
 * lugar; some e é redesenhado traço por traço (`nav-fx.css`). No notebook roda quando o mouse
 * entra no item; no tablet e no celular, no toque.
 *
 * Cada traço ganha `pathLength="1"` aqui, para o CSS desenhar qualquer forma com o mesmo
 * `stroke-dasharray: 1` (sem isso cada traço precisaria do comprimento medido). Roda pelo
 * atributo `data-fx` (posto e tirado aqui), nunca por `:hover`: no toque o `:hover` fica preso
 * no item e o desenho repetiria na volta para a tela.
 */
export const NAV_FX_ITEMS = '.cm-rail__item, .cm-trail__item, .cm-trail__sell, .cm-tabbar__item';

/** Tempo do atributo no item: um pouco mais que o desenho mais longo do CSS (420 + 170 ms). */
export const NAV_FX_MS = 640;

const STROKES = ':scope > svg > :is(path, line, polyline, polygon, circle, ellipse, rect)';
const ICONS = '.cm-rail__icon, .cm-trail__ic, .cm-tabbar__icon';

/** Marca os traços do ícone do item com `pathLength="1"` (uma vez; não muda o desenho parado). */
function markStrokes(el: Element) {
  const boxes = el.matches('.cm-trail__sell') ? [el] : Array.from(el.querySelectorAll(ICONS));
  for (const box of boxes)
    for (const s of Array.from(box.querySelectorAll(STROKES)))
      if (!s.hasAttribute('pathLength')) s.setAttribute('pathLength', '1');
}

const timers = new WeakMap<Element, number>();

/** Redesenha o ícone do item (de novo, se já estiver desenhando). */
export function playNavFx(el: Element) {
  window.clearTimeout(timers.get(el));
  markStrokes(el);
  el.removeAttribute('data-fx');
  // Lê o tamanho para o navegador ver o atributo saindo e entrando: a animação recomeça.
  void (el as HTMLElement).offsetWidth;
  el.setAttribute('data-fx', '');
  timers.set(
    el,
    window.setTimeout(() => el.removeAttribute('data-fx'), NAV_FX_MS),
  );
}

function itemOf(target: EventTarget | null): Element | null {
  return target instanceof Element ? target.closest(NAV_FX_ITEMS) : null;
}

/** Para pôr no contêiner do menu: mouse que entra num item e toque (dedo ou caneta). */
export const navFx = {
  onPointerOver(e: ReactPointerEvent) {
    if (e.pointerType !== 'mouse') return;
    const item = itemOf(e.target);
    // Só na entrada: andar por dentro do item (ícone → nome) não redesenha.
    if (!item || item.contains(e.relatedTarget as Node | null)) return;
    playNavFx(item);
  },
  onPointerDown(e: ReactPointerEvent) {
    if (e.pointerType === 'mouse') return;
    const item = itemOf(e.target);
    if (item) playNavFx(item);
  },
};
