import { RefObject, useEffect, useLayoutEffect, useRef } from 'react';
import { onBeforeScreenChange, type ScreenChange } from './transition';

/**
 * Pilha de telas de dentro do app da equipe (redesenho de 30/11, aprovado pelo David):
 *
 * - abrir uma tela de dentro (ex.: Menu › Caixa): a nova entra da direita
 *   (`translateX(100%) → 0`, 280 ms) e a de trás recua até `translateX(-24%)`;
 * - voltar (botão ‹, voltar do Android ou puxar da borda esquerda): a de cima sai pela direita e a
 *   de trás volta do -24% (200 ms);
 * - trocar de aba (08/12, David: "o efeito de jogar pra direita ou pra esquerda de acordo aonde
 *   eu clicar"): tocou numa aba à direita da atual, a tela nova entra da direita e a de antes sai
 *   pela esquerda; à esquerda, o contrário (`tabSlide`, 260 ms). As telas abertas pelo Menu
 *   contam como a aba do Menu (a última);
 * - cada tela guarda a própria rolagem: voltar põe a de trás onde estava.
 *
 * Quem manda continua sendo a URL (o roteador): a tela de trás não fica montada, ela é uma foto
 * (cópia do DOM) tirada um instante antes de o React trocar a tela (`onBeforeScreenChange`).
 *
 * Regras de movimento (comandou-design): só `transform`, nunca `opacity` na tela; nada passa de
 * 300 ms; `will-change` só durante a animação; "reduzir movimento" e navegador de teste trocam na
 * hora. O teste `screen-stack.test.ts` confere que não entra opacidade aqui nem no CSS da pilha.
 */

/** Curva das telas e folhas (--cm-spring-smooth). */
export const STACK_EASE = 'cubic-bezier(0.32, 0.72, 0, 1)';
export const STACK_IN_MS = 280;
export const STACK_BACK_MS = 200;
/** Quanto a tela de trás recua enquanto a de cima entra. */
export const STACK_BEHIND = '-24%';

/** Largura da borda esquerda onde o dedo começa o "puxar para voltar". */
const EDGE = 22;

export const STACK_TAB_MS = 260;

export type StackKind = 'push' | 'pop' | 'tab' | 'none';

/**
 * Para que lado a troca de aba joga a tela: 1 = a nova entra da direita (aba à direita da
 * atual), -1 = da esquerda, 0 = não anima (mesma aba ou tela fora das abas).
 */
export function tabSlide(from: number | null, to: number | null): 1 | -1 | 0 {
  if (from === null || to === null || from === to) return 0;
  return to > from ? 1 : -1;
}

/**
 * Que animação a troca leva: entra por cima quando vai (PUSH) para uma tela de dentro; sai pela
 * direita quando volta (POP) de uma tela de dentro. O resto (aba, REPLACE, filtro) troca na hora.
 */
export function stackKind(
  c: Pick<ScreenChange, 'action' | 'from' | 'to'>,
  isInner: (p: string) => boolean,
): StackKind {
  if (c.from.pathname === c.to.pathname) return 'none';
  if (c.action === 'PUSH' && isInner(c.to.pathname)) return 'push';
  if (c.action === 'POP' && isInner(c.from.pathname)) return 'pop';
  return 'none';
}

const calm = () =>
  typeof matchMedia !== 'function' ||
  matchMedia('(prefers-reduced-motion: reduce)').matches ||
  (typeof navigator !== 'undefined' && navigator.webdriver);

/** Foto da tela atual (cópia do DOM, sem receber toque) no lugar exato em que ela está. */
function snapshot(panel: HTMLElement, main: HTMLElement): { box: HTMLElement; face: HTMLElement } {
  const p = panel.getBoundingClientRect();
  const m = main.getBoundingClientRect();
  const box = document.createElement('div');
  box.className = 'cm-stack-shot';
  box.setAttribute('aria-hidden', 'true');
  box.inert = true;
  Object.assign(box.style, {
    left: `${p.left}px`,
    top: `${p.top}px`,
    width: `${p.width}px`,
    height: `${p.height}px`,
  });
  const face = main.cloneNode(true) as HTMLElement;
  face.classList.add('cm-stack-shot__face');
  face.removeAttribute('id');
  Object.assign(face.style, {
    left: `${m.left - p.left}px`,
    top: `${m.top - p.top}px`,
    width: `${m.width}px`,
    minHeight: `${Math.max(m.height, p.height)}px`,
  });
  box.append(face);
  return { box, face };
}

interface Pending {
  kind: StackKind;
  /** Troca de aba: de que lado a tela nova entra. */
  dir: 1 | -1;
  /** Rolagem a pôr na tela nova (a guardada, na volta; senão o topo). */
  scroll: number;
  shot: { box: HTMLElement; face: HTMLElement } | null;
}

export function useScreenStack({
  frame,
  panel,
  enabled,
  isInner,
  tabSlot,
  pathname,
  onBack,
}: {
  frame: RefObject<HTMLElement | null>;
  panel: RefObject<HTMLElement | null>;
  /** Liga a animação (celular). Desligada, só guarda e devolve a rolagem. */
  enabled: boolean;
  /** A tela deste caminho é de dentro (não é aba nem o Menu). */
  isInner: (pathname: string) => boolean;
  /** Posição (da esquerda para a direita) da aba que fica acesa neste caminho; null = nenhuma. */
  tabSlot?: (pathname: string) => number | null;
  pathname: string;
  /** Voltar uma tela (o mesmo do botão ‹). */
  onBack: () => void;
}) {
  const scrolls = useRef(new Map<string, number>());
  const pending = useRef<Pending | null>(null);
  const live = useRef({ enabled, isInner, tabSlot, onBack });
  live.current = { enabled, isInner, tabSlot, onBack };
  /** Já saiu puxando da borda: a troca que vem não anima de novo. */
  const swiped = useRef(false);
  const running = useRef<Animation[]>([]);

  const main = () =>
    panel.current?.querySelector<HTMLElement>(':scope > .cm-frame__content') ?? null;

  const finish = () => {
    running.current.forEach((a) => a.cancel());
    running.current = [];
    frame.current?.removeAttribute('data-stack');
    document.querySelectorAll('.cm-stack-shot').forEach((n) => n.remove());
    const m = main();
    if (m) m.style.willChange = '';
  };

  useEffect(() => {
    return onBeforeScreenChange((c) => {
      const p = panel.current;
      if (p) scrolls.current.set(c.from.key, p.scrollTop);
      const scroll = c.action === 'POP' ? (scrolls.current.get(c.to.key) ?? 0) : 0;
      finish();
      let kind: StackKind =
        swiped.current || !live.current.enabled || calm()
          ? 'none'
          : stackKind(c, live.current.isInner);
      let dir: 1 | -1 = 1;
      // Troca de aba (ou de uma tela do Menu para uma aba): joga para o lado do toque.
      const slot = live.current.tabSlot;
      if (kind === 'none' && slot && live.current.enabled && !swiped.current && !calm()) {
        const d =
          c.from.pathname === c.to.pathname
            ? 0
            : tabSlide(slot(c.from.pathname), slot(c.to.pathname));
        if (d) {
          kind = 'tab';
          dir = d;
        }
      }
      swiped.current = false;
      const m = main();
      pending.current = {
        kind,
        dir,
        scroll,
        shot: kind !== 'none' && p && m ? snapshot(p, m) : null,
      };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Tela nova no DOM (antes de pintar): põe a rolagem no lugar e anima a pilha.
  useLayoutEffect(() => {
    const p = panel.current;
    const job = pending.current;
    pending.current = null;
    if (p) p.scrollTo({ top: job?.scroll ?? 0 });
    const m = main();
    const f = frame.current;
    if (!job || job.kind === 'none' || !job.shot || !m || !f || typeof m.animate !== 'function') {
      return;
    }
    const { box, face } = job.shot;
    f.setAttribute('data-stack', job.kind);
    f.append(box);
    m.style.willChange = 'transform';
    face.style.willChange = 'transform';
    const push = job.kind === 'push';
    const tab = job.kind === 'tab';
    const opts: KeyframeAnimationOptions = {
      duration: tab ? STACK_TAB_MS : push ? STACK_IN_MS : STACK_BACK_MS,
      easing: STACK_EASE,
      fill: 'both',
    };
    // Aba: a nova entra do lado tocado e a foto sai pelo outro, juntas. Ida: a nova entra por
    // cima e a foto recua. Volta: a foto (a de dentro) sai pela direita por cima e a nova (a de
    // trás) volta do recuo.
    const anims = tab
      ? [
          m.animate([{ transform: `translateX(${job.dir * 100}%)` }, { transform: 'none' }], opts),
          face.animate(
            [{ transform: 'none' }, { transform: `translateX(${-job.dir * 100}%)` }],
            opts,
          ),
        ]
      : push
        ? [
            m.animate([{ transform: 'translateX(100%)' }, { transform: 'none' }], opts),
            face.animate(
              [{ transform: 'none' }, { transform: `translateX(${STACK_BEHIND})` }],
              opts,
            ),
          ]
        : [
            face.animate([{ transform: 'none' }, { transform: 'translateX(100%)' }], opts),
            m.animate([{ transform: `translateX(${STACK_BEHIND})` }, { transform: 'none' }], opts),
          ];
    running.current = anims;
    let done = false;
    const end = () => {
      if (done) return;
      done = true;
      finish();
    };
    anims[0]!.onfinish = end;
    const t = window.setTimeout(end, (opts.duration as number) + 120);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  // Puxar da borda esquerda para voltar (celular, tela de dentro): a tela acompanha o dedo; soltou
  // depois de um terço da largura (ou num gesto rápido), ela sai pela direita e volta uma tela.
  useEffect(() => {
    const p = panel.current;
    if (!p || !enabled) return;
    // Eventos de toque (não de ponteiro): com o ponteiro o painel precisava de
    // `touch-action: pan-y`, senão o navegador cancelava o gesto de lado, e esse pan-y tirava o
    // elástico das pontas no iPhone nas telas de dentro (06/12, Super Admin). Aqui o touchmove
    // segura o gesto com preventDefault assim que ele vira de lado.
    let start: { x: number; y: number; t: number; id: number } | null = null;
    let dx = 0;
    let dragging = false;
    const reset = (m: HTMLElement | null) => {
      if (!m) return;
      m.style.transform = '';
      m.style.willChange = '';
      m.style.transition = '';
    };
    const touchOf = (e: TouchEvent, id: number) => {
      for (const t of e.changedTouches) if (t.identifier === id) return t;
      return null;
    };
    const down = (e: TouchEvent) => {
      start = null;
      if (e.touches.length !== 1 || !live.current.isInner(window.location.pathname)) return;
      const t = e.touches[0]!;
      const left = p.getBoundingClientRect().left;
      if (t.clientX - left > EDGE) return;
      start = { x: t.clientX, y: t.clientY, t: performance.now(), id: t.identifier };
      dx = 0;
      dragging = false;
    };
    const move = (e: TouchEvent) => {
      if (!start) return;
      const t = touchOf(e, start.id);
      if (!t) return;
      const ddx = t.clientX - start.x;
      const ddy = t.clientY - start.y;
      if (!dragging) {
        if (Math.abs(ddy) > 12 && Math.abs(ddy) > Math.abs(ddx)) {
          start = null;
          return;
        }
        // Indo de lado: o gesto é nosso (o navegador não rola nem cancela o toque).
        if (ddx > 0 && ddx >= Math.abs(ddy) && e.cancelable) e.preventDefault();
        if (ddx < 10) return;
        dragging = true;
        const m = main();
        if (m) m.style.willChange = 'transform';
      }
      if (e.cancelable) e.preventDefault();
      dx = Math.max(0, ddx);
      const m = main();
      if (m) m.style.transform = `translateX(${dx}px)`;
    };
    const up = (e: TouchEvent) => {
      if (!start || !touchOf(e, start.id)) return;
      const s = start;
      start = null;
      if (!dragging) return;
      const m = main();
      const w = p.clientWidth;
      const speed = dx / Math.max(1, performance.now() - s.t);
      const go = e.type === 'touchend' && (dx > w / 3 || speed > 0.6);
      if (!m) return;
      if (calm()) {
        reset(m);
        if (go) live.current.onBack();
        return;
      }
      m.style.transition = `transform ${go ? 160 : STACK_BACK_MS}ms ${STACK_EASE}`;
      m.style.transform = go ? 'translateX(100%)' : '';
      window.setTimeout(
        () => {
          if (go) {
            swiped.current = true;
            live.current.onBack();
          } else reset(m);
        },
        go ? 150 : STACK_BACK_MS,
      );
    };
    p.addEventListener('touchstart', down, { passive: true });
    p.addEventListener('touchmove', move, { passive: false });
    p.addEventListener('touchend', up, { passive: true });
    p.addEventListener('touchcancel', up, { passive: true });
    return () => {
      p.removeEventListener('touchstart', down);
      p.removeEventListener('touchmove', move);
      p.removeEventListener('touchend', up);
      p.removeEventListener('touchcancel', up);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled]);

  useEffect(() => finish, []);
}
