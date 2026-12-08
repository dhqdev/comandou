import type { PointerEvent as ReactPointerEvent } from 'react';
import './nav-fx.css';

/**
 * Efeito do ícone no menu (0.366, pedido do David): cada ícone do menu lateral, do trilho do
 * tablet e das abas do celular faz um gesto curto e próprio (a lupa balança, o gráfico sobe as
 * barras, a engrenagem gira…). No notebook o gesto roda quando o mouse entra no item; no tablet e
 * no celular, no toque. Os gestos moram em `nav-fx.css`, escolhidos pela classe do ícone
 * (`lucide-<nome>`); ícone sem gesto próprio dá um pulinho.
 *
 * Roda pelo atributo `data-fx` (posto e tirado aqui), nunca por `:hover`: no toque o `:hover`
 * fica preso no item e o gesto repetiria na volta para a tela.
 */
export const NAV_FX_ITEMS = '.cm-rail__item, .cm-trail__item, .cm-trail__sell, .cm-tabbar__item';

/** Tempo do atributo no item: um pouco mais que o gesto mais longo do CSS. */
export const NAV_FX_MS = 520;

const timers = new WeakMap<Element, number>();

/** Roda o gesto do ícone do item (de novo, se já estiver rodando). */
export function playNavFx(el: Element) {
  window.clearTimeout(timers.get(el));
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
    // Só na entrada: andar por dentro do item (ícone → nome) não repete o gesto.
    if (!item || item.contains(e.relatedTarget as Node | null)) return;
    playNavFx(item);
  },
  onPointerDown(e: ReactPointerEvent) {
    if (e.pointerType === 'mouse') return;
    const item = itemOf(e.target);
    if (item) playNavFx(item);
  },
};
