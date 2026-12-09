import type { PointerEvent as ReactPointerEvent } from 'react';
import './nav-fx.css';

/**
 * Ícone que se desenha no menu: o ícone do menu lateral, do trilho do tablet e das abas do celular
 * não sai do lugar. No notebook roda quando o mouse entra no item; no tablet e no celular, no toque.
 *
 * 0.370.1 (David: "começa com eles apagados e depois dá o efeito, quero que dê o efeito direto"):
 * o ícone não some mais, e cada ícone tem a sua animação (`nav-fx.css`, "faça uma animação
 * diferente para cada ícone"). Os ícones sem animação própria ganham uma caneta: cada traço ganha
 * uma cópia por cima (`.cm-fx-ink`, com `pathLength="1"` para o CSS desenhar qualquer forma com o
 * mesmo `stroke-dasharray: 1`) que passa na cor da marca sobre o ícone inteiro e some no fim.
 *
 * Fica quieto (`quiet`) com o menu lateral aberto, com uma janela ou o submenu ao lado aberto e no
 * item que abre uma folha (`data-nofx`): ali o efeito só disputava quadros com a janela abrindo.
 *
 * Roda pelo atributo `data-fx` (posto e tirado aqui), nunca por `:hover`: no toque o `:hover` fica
 * preso no item e o desenho repetiria na volta para a tela.
 *
 * 0.384 (David: "no tablet, quando eu passo de um pro outro, ele dá uma travada"): no toque a tela
 * nova monta logo em seguida, e a animação das partes de dentro do desenho (e a caneta) roda no
 * mesmo processo da página: parava no meio enquanto a tela montava. No toque (`data-fx="tap"`) o
 * ícone inteiro se mexe (só transform no `<svg>`, que o navegador anima à parte, sem esperar a
 * tela) e nada é copiado no toque; as partes e a caneta ficam para o mouse (`data-fx="hover"`).
 */
export type NavFxMode = 'hover' | 'tap';
export const NAV_FX_ITEMS = '.cm-rail__item, .cm-trail__item, .cm-trail__sell, .cm-tabbar__item';

/** Tempo do atributo no item: um pouco mais que a animação mais longa do CSS (~600 ms). */
export const NAV_FX_MS = 720;

const STROKES =
  ':scope > :is(path, line, polyline, polygon, circle, ellipse, rect):not(.cm-fx-ink)';
const ICONS = '.cm-rail__icon, .cm-trail__ic, .cm-tabbar__icon, .cm-tabbar__sell-btn';

/** Põe a cópia de cada traço por cima do ícone (uma vez por desenho de ícone). */
function addInk(el: Element) {
  const boxes = el.matches('.cm-trail__sell') ? [el] : Array.from(el.querySelectorAll(ICONS));
  for (const box of boxes) {
    const svg = box.querySelector(':scope > svg');
    if (!svg) continue;
    const strokes = Array.from(svg.querySelectorAll(STROKES));
    const inks = svg.querySelectorAll(':scope > .cm-fx-ink');
    if (inks.length === strokes.length) continue;
    // O ícone trocou de desenho (o React reaproveitou o <svg>): refaz as cópias.
    inks.forEach((n) => n.remove());
    strokes.forEach((s, i) => {
      const ink = s.cloneNode(false) as Element;
      ink.setAttribute('class', 'cm-fx-ink');
      ink.setAttribute('pathLength', '1');
      ink.setAttribute('aria-hidden', 'true');
      // Escalona pela ordem do traço (até 120 ms): o desenho corre pelo ícone.
      (ink as SVGElement).style.animationDelay = `${Math.min(i, 4) * 30}ms`;
      svg.appendChild(ink);
    });
  }
}

/**
 * O menu fica quieto com uma janela ou o submenu ao lado aberto, e no menu lateral aberto (largo,
 * fixo ou espiando): com os nomes à vista o efeito sobrava (pedido do David, 0.370.1).
 */
function quiet(el: Element) {
  if (el.closest('[data-nofx]')) return true;
  if (el.closest('.cm-rail') && el.closest('.cm-frame[data-rail="wide"]')) return true;
  return !!document.querySelector('dialog[open], .cm-flyout:not([data-closing])');
}

const timers = new WeakMap<Element, number>();

/** Redesenha o ícone do item (de novo, se já estiver desenhando). */
export function playNavFx(el: Element, mode: NavFxMode = 'hover') {
  if (quiet(el)) return;
  window.clearTimeout(timers.get(el));
  if (mode === 'hover') addInk(el);
  if (el.getAttribute('data-fx') === mode) {
    // Já animando: recomeça do zero (sem ler o layout da página inteira).
    for (const a of el.getAnimations?.({ subtree: true }) ?? [])
      if ((a as CSSAnimation).animationName?.startsWith('cm-fx-')) a.currentTime = 0;
  } else el.setAttribute('data-fx', mode);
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
    if (item) playNavFx(item, 'tap');
  },
};
