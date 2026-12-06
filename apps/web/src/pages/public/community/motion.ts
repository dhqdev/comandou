import { haptic, type HapticKind } from '../../../lib/haptics';
import { flushSync } from 'react-dom';
import type { NavigateFunction, NavigateOptions, To } from 'react-router';
import { setScreenMotion } from '../../../design-system/transition';

/**
 * Transições da comunidade (0.301, pedido do David: "bastante animação entre as transações do
 * cardápio"). Usam a View Transitions do navegador: ele tira uma foto da tela antiga e da nova e
 * anima as fotos (`::view-transition-*` em community.css), nunca a tela de verdade. Por isso não
 * volta o defeito do iPhone que fez o cardápio parar de animar a troca de tela (0.230.1: a
 * entrada da `.screen` repetia e piscava). Só transform; nada passa de 300 ms.
 *
 * - `push`: a tela nova entra da direita empurrando a atual para a esquerda (as duas lado a lado);
 * - `back`: o contrário;
 * - `up`: sobe de baixo como uma folha (post aberto, publicar);
 * - `zoom`: cresce de onde foi tocado (bolinha da categoria → Assistir).
 *
 * O elemento tocado pode ganhar um nome (`morph`) e a tela nova usa o mesmo nome no lugar dele
 * (a foto do post vira a foto grande do post aberto). Sem suporte, com "reduzir movimento" ou no
 * navegador de teste, a troca é na hora, como sempre foi.
 */
export type Motion = 'push' | 'back' | 'up' | 'zoom';

type VT = { finished: Promise<void>; ready: Promise<void> };
type Doc = Document & { startViewTransition?: (cb: () => void | Promise<void>) => VT };

export const motionOff = () =>
  typeof document === 'undefined' ||
  !(document as Doc).startViewTransition ||
  navigator.webdriver ||
  (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches) ||
  // Janela aberta por cima (dialog): a troca acontece por trás dela, sem foto.
  !!document.querySelector('dialog[open]');

let running: VT | null = null;

type VTs = VT & { skipTransition?: () => void };

/**
 * Toque durante a troca de tela (03/12, David: "às vezes preciso clicar duas vezes"). Enquanto a
 * View Transition roda, o navegador mostra as fotos das telas e os toques não chegam aos botões:
 * o toque se perdia e era preciso tocar de novo. Agora o toque encerra a animação na hora e é
 * entregue ao que está embaixo do dedo na tela nova.
 */
let pendingTap: { x: number; y: number; at: number } | null = null;
let tapGuard = false;

function skipRunning() {
  try {
    (running as VTs | null)?.skipTransition?.();
  } catch {
    /* já terminou */
  }
}

function replayTap(x: number, y: number) {
  const el = document.elementFromPoint(x, y);
  if (!el || el === document.documentElement || el === document.body) return;
  const field = (el as HTMLElement).closest?.('input, textarea, select');
  if (field instanceof HTMLElement) {
    field.focus();
    return;
  }
  el.dispatchEvent(
    new MouseEvent('click', {
      bubbles: true,
      cancelable: true,
      clientX: x,
      clientY: y,
      view: window,
    }),
  );
}

function watchTaps() {
  if (tapGuard || typeof window === 'undefined') return;
  tapGuard = true;
  window.addEventListener(
    'pointerdown',
    (e) => {
      if (!running) return void (pendingTap = null);
      pendingTap = { x: e.clientX, y: e.clientY, at: Date.now() };
      skipRunning();
    },
    true,
  );
  window.addEventListener(
    'click',
    (e) => {
      const t = pendingTap;
      pendingTap = null;
      if (!t || Date.now() - t.at > 800) return;
      // O toque já achou um botão de verdade: segue normal.
      if (e.target !== document.documentElement && e.target !== document.body) return;
      if (Math.abs(e.clientX - t.x) > 12 || Math.abs(e.clientY - t.y) > 12) return;
      e.preventDefault();
      e.stopPropagation();
      const go = () => replayTap(t.x, t.y);
      if (running) running.finished.then(go, go);
      else window.setTimeout(go, 0);
    },
    true,
  );
}

/**
 * Navega com a transição. `from` + `name`: o elemento tocado ganha o nome da peça que continua na
 * tela nova (a foto do post, a bolinha da categoria).
 */
export function go(
  navigate: NavigateFunction,
  to: To | number,
  motion: Motion,
  opts: { from?: HTMLElement | null; name?: string; nav?: NavigateOptions } = {},
) {
  const doc = document as Doc;
  if (motionOff() || running) {
    if (typeof to === 'number') navigate(to);
    else navigate(to, opts.nav);
    return;
  }
  watchTaps();
  const root = document.documentElement;
  root.dataset.cyMotion = motion;
  if (opts.from && opts.name) opts.from.style.setProperty('view-transition-name', opts.name);
  const t = doc.startViewTransition!(() =>
    typeof to === 'number'
      ? waitRoute(() => navigate(to))
      : flushSync(() => navigate(to, opts.nav)),
  );
  running = t;
  let done = false;
  const clean = () => {
    if (done) return;
    done = true;
    window.clearTimeout(guard);
    running = null;
    delete root.dataset.cyMotion;
    opts.from?.style.removeProperty('view-transition-name');
  };
  // Trava de segurança (02/12, David: "trava quando clico no X"): se a transição não terminar
  // em 1,2 s, ela é pulada e a tela nova aparece. Enquanto a transição roda, a página não recebe
  // toques; uma transição presa deixava a tela congelada.
  const guard = window.setTimeout(() => {
    try {
      (t as VTs).skipTransition?.();
    } catch {
      /* já terminou */
    }
    clean();
  }, 1200);
  t.finished.then(clean, clean);
}

/**
 * Voltar (`navigate(-1)`) troca a tela depois do `popstate`: espera ela trocar antes da foto.
 * Com timers, não com quadros: durante a transição o Safari do iPhone pode não rodar os quadros
 * (requestAnimationFrame) e a espera nunca acabava.
 */
function waitRoute(run: () => void) {
  const start = window.location.href;
  return new Promise<void>((resolve) => {
    let n = 0;
    const tick = () => {
      if (window.location.href !== start || ++n > 25) {
        // Um instante a mais para o React desenhar a tela de destino.
        window.setTimeout(resolve, 34);
        return;
      }
      window.setTimeout(tick, 16);
    };
    run();
    window.setTimeout(tick, 16);
  });
}

/** Voltar com a transição; sem histórico (abriu pelo link), vai para `fallback`. */
export function back(navigate: NavigateFunction, fallback: string) {
  const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
  if (idx > 0) go(navigate, -1, 'back');
  else go(navigate, fallback, 'back', { nav: { replace: true } });
}

/** Nome da foto de um post na transição (a mesma no cartão e no post aberto). */
export const mediaName = (postId: string) => `cy-media-${postId.replace(/[^a-z0-9]/gi, '')}`;

/** Vibração no toque (curtir, seguir, enviar), no Android e no iPhone (lib/haptics.ts). */
export function tap(kind: HapticKind = 'like') {
  haptic(kind);
}

/* ------------------------------------------------------------------ todas as telas (0.320) */

/**
 * O Safari do iPhone já anima o "arrastar da borda para voltar": aí a troca vai sem a nossa.
 * `hasUAVisualTransition` chega no `popstate` antes de o roteador trocar a tela.
 */
let uaSwipe = false;
if (typeof window !== 'undefined') {
  window.addEventListener(
    'popstate',
    (e) => {
      uaSwipe = !!(e as PopStateEvent & { hasUAVisualTransition?: boolean }).hasUAVisualTransition;
    },
    true,
  );
}

const STORE = '/pedir';
const PRODUCT = '/pedir/produto/';
const trim = (p: string) => (p.length > 1 ? p.replace(/\/+$/, '') : p);

/**
 * Tela nova ainda baixando (esqueleto na tela): espera um pouco por ela, para a foto da tela
 * nova já sair pronta. Com timers (o Safari pode parar os quadros durante a transição).
 */
function settle(path: string, maxMs = 90) {
  return new Promise<void>((resolve) => {
    const start = Date.now();
    const ready = () => {
      const screen = document.querySelector<HTMLElement>('.screen[data-path]');
      if (
        !screen ||
        screen.dataset.path !== path ||
        screen.querySelector('[data-screen-loading]') ||
        screen.childElementCount === 0
      )
        return false;
      // Fotos à vista já baixadas (0.326.2): sem isso a foto da tela nova saía com os quadros
      // vazios e as fotos "pipocavam" no fim, o que no iPad parecia a tela piscando.
      const h = window.innerHeight;
      for (const img of screen.querySelectorAll('img')) {
        if (img.complete) continue;
        const r = img.getBoundingClientRect();
        if (r.bottom > 0 && r.top < h && r.width > 0) return false;
      }
      return true;
    };
    const tick = () => {
      if (ready() || Date.now() - start > maxMs) resolve();
      else window.setTimeout(tick, 25);
    };
    tick();
  });
}

/**
 * Para que lado a troca desliza (null: sem animação). Abrir uma tela: `push`; voltar: `back`;
 * entre as abas de baixo, pela ordem delas (rápido desde a 0.337). Fora do cardápio e no Assistir (tem a própria): null.
 */
export function storeMotionFor(
  change: {
    action: 'PUSH' | 'POP' | 'REPLACE';
    from: { pathname: string };
    to: { pathname: string };
  },
  tabs: string[],
): Motion | null {
  const from = trim(change.from.pathname);
  const to = trim(change.to.pathname);
  if (change.action === 'REPLACE' || from === to) return null;
  if (!from.startsWith(STORE) || !to.startsWith(STORE)) return null;
  if (from.startsWith('/pedir/assistir') || to.startsWith('/pedir/assistir')) return null;
  // Tela do item (0.326.2, David: "no iPad trava quando seleciono um item e jogo ele"): ela tem a
  // própria animação (a foto sai do cartão e volta, ou voa para a sacola). O deslizar da tela
  // inteira por cima congelava a tela até a trava de 1,2 s e piscava a folha já apagada.
  if (from.startsWith(PRODUCT) || to.startsWith(PRODUCT)) return null;
  const order = tabs.map(trim);
  const a = order.indexOf(from);
  const b = order.indexOf(to);
  // Entre as abas de baixo o lado segue a ordem delas (0.337, David: "quero o efeito de scroll
  // lateral, mas tem que ser rápido"; na 0.331 ele tinha saído por estar lento). Agora o deslize é
  // de 170 ms, a espera pela tela nova é curta e um toque no meio pula a animação.
  if (a >= 0 && b >= 0) return b > a ? 'push' : 'back';
  return change.action === 'POP' ? 'back' : 'push';
}

/**
 * Liga o deslizar em todas as telas do cardápio do cliente (0.320, pedido do David: "quero que as
 * telas deslizem para o lado quando eu selecionar; hoje elas estão piscando"). Abrir uma tela: a
 * nova entra da direita e a de trás recua; voltar: o contrário. Entre as abas de baixo, o lado
 * segue a ordem das abas. As abas, a barra do topo e o menu lateral ficam parados
 * (`view-transition-name` em community.css). Assistir tem a própria (cresce da bolinha).
 * `tabs()` devolve os caminhos das abas na ordem. Devolve o "desligar".
 */
/**
 * A página do cardápio nunca fica de lado (0.322, David: "quando ele desliza pro lado ele
 * quebra... conserte de vez"). A largura já é presa (overflow-x: clip no html/body), mas se algo
 * deixar a página andar na horizontal (uma troca de tela, um gesto do Safari), ela volta para a
 * borda na hora. Com a tela ampliada (pinça no mapa) não mexe.
 */
export function straighten() {
  if (typeof window === 'undefined' || window.scrollX === 0) return;
  const scale = window.visualViewport?.scale ?? 1;
  if (scale > 1.01) return;
  window.scrollTo(0, window.scrollY);
}

function keepStraight() {
  window.addEventListener('scroll', straighten, { passive: true });
  window.addEventListener('resize', straighten);
  return () => {
    window.removeEventListener('scroll', straighten);
    window.removeEventListener('resize', straighten);
  };
}

export function installStoreMotion(tabs: () => string[]) {
  const unstraight = keepStraight();
  const off = setScreenMotion((change, apply) => {
    if (motionOff() || running) return false;
    if (change.action === 'POP' && uaSwipe) return false;
    const motion = storeMotionFor(change, tabs());
    if (!motion) return false;
    const doc = document as Doc;
    watchTaps();
    const root = document.documentElement;
    root.dataset.cyMotion = motion;
    const t = doc.startViewTransition!(async () => {
      flushSync(apply);
      await settle(change.to.pathname);
    });
    running = t;
    let done = false;
    const clean = () => {
      if (done) return;
      done = true;
      window.clearTimeout(guard);
      if (running === t) running = null;
      if (!running) delete root.dataset.cyMotion;
      straighten();
    };
    // Mesma trava do `go`: transição presa é pulada e a tela nova aparece.
    const guard = window.setTimeout(() => {
      try {
        (t as VTs).skipTransition?.();
      } catch {
        /* já terminou */
      }
      clean();
    }, 1200);
    t.finished.then(clean, clean);
    return true;
  });
  return () => {
    off();
    unstraight();
  };
}
