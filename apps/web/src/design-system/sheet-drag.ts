import { scrollableAncestor } from './modal-scroll-lock';

/**
 * Arrastar para baixo fecha qualquer folha que sobe de baixo (pedido do David, 02/12: "todos os
 * modais que sobem na tela eu quero conseguir jogar eles pra baixo").
 *
 * Vale para todo `<dialog>` modal desenhado como folha no celular (largura da tela, preso
 * embaixo: Modal, Sheet, painéis e janelas próprias) e para as folhas feitas à mão (CUSTOM: a
 * Sacola e a escolha de opções da Nova venda).
 *
 * - O dedo só puxa a folha quando a lista de dentro já está no topo (senão é rolagem normal).
 * - A folha segue o dedo; soltar depois de ~30% da altura (ou com um puxão rápido) fecha pelo
 *   mesmo caminho do X (o `cancel` do dialog), e a folha desce de onde está (liquid.ts).
 *   Menos que isso, volta com mola.
 * - O fundo escuro clareia enquanto a folha desce (--sheet-drag, liquid.css).
 * Janela centralizada (tablet, computador) e tela cheia não arrastam.
 */

const NO_DRAG =
  'input, textarea, select, [contenteditable=""], [contenteditable="true"], [data-no-drag], .leaflet-container, canvas';
/** Curva das folhas do iOS (a mesma de liquid.ts). */
const EASE = 'cubic-bezier(.32, .72, 0, 1)';

type Drag = {
  el: HTMLElement;
  box: HTMLElement | null;
  x: number;
  y: number;
  lastY: number;
  lastT: number;
  v: number;
  dy: number;
  decided: boolean;
  active: boolean;
};

function isModal(d: HTMLDialogElement) {
  try {
    return d.matches(':modal');
  } catch {
    return true;
  }
}

/** Folha de baixo: ocupa a largura da tela e não é tela cheia (começa abaixo do topo). */
export function isBottomSheet(r: Pick<DOMRect, 'width' | 'top'>, viewportWidth: number) {
  return r.width >= viewportWidth - 2 && r.top >= 4;
}

/**
 * Folhas feitas à mão: as marcadas com `data-sheet` (recebem `cm-sheet-close`) e a escolha de
 * opções e de peso da Nova venda e da edição do pedido (`.picker__panel`, que fecha como o toque
 * no fundo escurecido).
 */
const CUSTOM = '[data-sheet], .picker__panel';

/** A folha que contém o toque (a de cima, se houver várias). */
function sheetOf(t: Element): HTMLElement | null {
  const custom = t.closest<HTMLElement>(CUSTOM);
  if (custom)
    return isBottomSheet(custom.getBoundingClientRect(), window.innerWidth) ? custom : null;
  const open = document.querySelectorAll<HTMLDialogElement>('dialog[open]');
  const top = open[open.length - 1];
  if (!top || !top.contains(t) || !isModal(top) || top.hasAttribute('data-no-drag')) return null;
  return isBottomSheet(top.getBoundingClientRect(), window.innerWidth) ? top : null;
}

/** Fecha pelo caminho do próprio componente (X / Esc), com a animação de descer. */
function requestClose(el: HTMLElement) {
  if (!(el instanceof HTMLDialogElement)) {
    // A escolha de opções fecha pelo toque no fundo (o pai, fora do painel).
    if (el.matches('.picker__panel')) el.parentElement?.click();
    else el.dispatchEvent(new CustomEvent('cm-sheet-close'));
    return;
  }
  const ev = new Event('cancel', { cancelable: true });
  el.dispatchEvent(ev);
  // Quem não trata o Esc (sem onCancel): fecha o dialog direto; o onClose avisa o React.
  if (!ev.defaultPrevented && el.open) el.close();
}

function snapBack(el: HTMLElement, from: number) {
  el.style.removeProperty('transform');
  el.style.removeProperty('--sheet-drag');
  if (from > 0 && typeof el.animate === 'function')
    el.animate([{ transform: `translateY(${from}px)` }, { transform: 'none' }], {
      duration: 280,
      easing: EASE,
    });
}

let installed = false;

export function installSheetDrag() {
  if (installed || typeof document === 'undefined') return;
  installed = true;
  let d: Drag | null = null;

  document.addEventListener(
    'touchstart',
    (e) => {
      d = null;
      if (e.touches.length !== 1) return;
      const t = e.target instanceof Element ? e.target : null;
      if (!t || t.closest(NO_DRAG)) return;
      const el = sheetOf(t);
      if (!el) return;
      const p = e.touches[0]!;
      d = {
        el,
        box: scrollableAncestor(t, el),
        x: p.clientX,
        y: p.clientY,
        lastY: p.clientY,
        lastT: e.timeStamp,
        v: 0,
        dy: 0,
        decided: false,
        active: false,
      };
    },
    { passive: true, capture: true },
  );

  document.addEventListener(
    'touchmove',
    (e) => {
      const g = d;
      if (!g) return;
      const p = e.touches[0];
      if (!p || e.touches.length !== 1) {
        d = null;
        return;
      }
      if (!g.decided) {
        const dx = p.clientX - g.x;
        const dy = p.clientY - g.y;
        if (Math.abs(dx) < 3 && Math.abs(dy) < 3) return;
        g.decided = true;
        // Só puxar para baixo, mais na vertical que de lado, com a lista de dentro no topo.
        if (dy <= 0 || Math.abs(dx) > Math.abs(dy) || (g.box && g.box.scrollTop > 0)) {
          d = null;
          return;
        }
        g.active = true;
        g.y = p.clientY;
        g.el.setAttribute('data-dragging', '');
        // A entrada (CSS ou da mola) presa no fim seguraria o transform: sai do caminho.
        g.el.getAnimations?.().forEach((a) => a.cancel());
      }
      if (!g.active) return;
      if (e.cancelable) e.preventDefault();
      const y = Math.max(0, p.clientY - g.y);
      const dt = e.timeStamp - g.lastT;
      if (dt > 0) g.v = 0.7 * ((p.clientY - g.lastY) / dt) + 0.3 * g.v;
      g.lastY = p.clientY;
      g.lastT = e.timeStamp;
      g.dy = y;
      g.el.style.transform = `translateY(${y}px)`;
      const h = g.el.offsetHeight || 1;
      g.el.style.setProperty('--sheet-drag', String(Math.min(1, y / h).toFixed(3)));
    },
    { passive: false, capture: true },
  );

  const end = () => {
    const g = d;
    d = null;
    if (!g?.active) return;
    g.el.removeAttribute('data-dragging');
    const h = g.el.offsetHeight || 1;
    const fling = g.v > 0.55 && g.dy > 24;
    if (!(fling || g.dy > Math.min(160, h * 0.3))) return snapBack(g.el, g.dy);
    const el = g.el;
    const from = g.dy;
    // Fechou: o transform sai quando a folha some (senão ela abriria deslocada da próxima vez).
    const clear = () => {
      el.style.removeProperty('transform');
      el.style.removeProperty('--sheet-drag');
    };
    if (el instanceof HTMLDialogElement) {
      el.addEventListener('close', clear, { once: true });
      requestClose(el);
      // Quem não deixou fechar (ex.: salvando): a folha volta.
      window.setTimeout(() => {
        if (el.open && el.style.transform) {
          el.removeEventListener('close', clear);
          snapBack(el, from);
        }
      }, 700);
      return;
    }
    // Folha feita à mão: desce dali mesmo e o componente fecha.
    const anim =
      typeof el.animate === 'function'
        ? el.animate(
            [{ transform: `translateY(${from}px)` }, { transform: `translateY(${h + 24}px)` }],
            { duration: 200, easing: EASE, fill: 'forwards' },
          )
        : null;
    let finished = false;
    const done = () => {
      if (finished) return;
      finished = true;
      requestClose(el);
      // Dois quadros depois de o componente tirar o data-open: o CSS já está em "fechado".
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          clear();
          anim?.cancel();
        }),
      );
    };
    // Fecha no fim da descida ou, se a animação atrasar (aba em segundo plano), pelo relógio.
    if (anim) anim.onfinish = done;
    window.setTimeout(done, anim ? 230 : 0);
  };
  document.addEventListener('touchend', end, { capture: true });
  document.addEventListener('touchcancel', end, { capture: true });
}
