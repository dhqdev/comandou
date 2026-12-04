import { useLayoutEffect } from 'react';
import { UNSAFE_createBrowserHistory, useLocation } from 'react-router';

/**
 * Troca de tela com View Transitions (estilos em liquid.css), como no Planejai.
 *
 * O roteador recebe este histórico: quando o caminho muda (link, navigate ou voltar do navegador), o
 * aviso ao React roda dentro de document.startViewTransition. O navegador fotografa a tela antiga, o
 * React desenha a nova e as duas animam juntas: a antiga sai enquanto a nova entra, sem quadro vazio.
 *
 * Fica de fora: só mudar ?/# (filtros), replace (redirecionar), "reduzir movimento", navegador sem a
 * API e navegador controlado por teste (Playwright), em que a foto por cima atrasaria os cliques.
 */
export const appHistory = UNSAFE_createBrowserHistory({ v5Compat: true });

type Vt = { finished: Promise<void> };
const doc = (typeof document !== 'undefined' ? document : null) as
  (Document & { startViewTransition?: (cb: () => Promise<void>) => Vt }) | null;

let running = false;
let turn = 0;
let drawn: (() => void) | null = null;

/** Esta troca de tela está acontecendo dentro de uma View Transition. */
export const inViewTransition = () => running;

/** A tela nova foi desenhada: libera a foto dela. */
function screenDrawn() {
  drawn?.();
  drawn = null;
}

/** Fica dentro do roteador: avisa quando a tela do caminho novo já está no DOM. */
export function ScreenDrawn() {
  const { pathname } = useLocation();
  useLayoutEffect(screenDrawn, [pathname]);
  return null;
}

// Troca de tela sem animação (pedido do David: o sistema tem que ser rápido). A estrutura fica
// para religar no futuro mudando esta linha.
const ENABLED = false;
const skip = () =>
  !ENABLED ||
  !doc?.startViewTransition ||
  navigator.webdriver ||
  (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches) ||
  // janela aberta por cima: a troca acontece por trás dela, sem foto
  !!document.querySelector('dialog[open]');

/** Troca de tela que vai acontecer: o React ainda não desenhou a nova (a antiga está no DOM). */
export interface ScreenChange {
  action: 'PUSH' | 'POP' | 'REPLACE';
  from: { pathname: string; key: string };
  to: { pathname: string; key: string };
}
const before = new Set<(c: ScreenChange) => void>();
/**
 * Avisa antes de o React trocar a tela (pilha de telas de dentro, screen-stack.ts): é a última hora
 * em que a tela antiga ainda está no DOM para ser fotografada. Devolve o "desligar".
 */
export function onBeforeScreenChange(fn: (c: ScreenChange) => void): () => void {
  before.add(fn);
  return () => before.delete(fn);
}

/**
 * Quem anima a troca por conta própria (o cardápio do cliente, 0.320: as telas deslizam para o
 * lado). Recebe a troca e `apply` (desenha a tela nova); devolve true quando cuidou dela.
 */
type ScreenMotion = (change: ScreenChange, apply: () => void) => boolean;
let screenMotion: ScreenMotion | null = null;
export function setScreenMotion(fn: ScreenMotion | null): () => void {
  screenMotion = fn;
  return () => {
    if (screenMotion === fn) screenMotion = null;
  };
}

const listen = appHistory.listen.bind(appHistory);
appHistory.listen = (fn) => {
  let last = appHistory.location.pathname;
  let lastKey = appHistory.location.key;
  return listen((update) => {
    const moved = update.location.pathname !== last;
    if (moved && before.size) {
      const change: ScreenChange = {
        action: update.action as ScreenChange['action'],
        from: { pathname: last, key: lastKey },
        to: { pathname: update.location.pathname, key: update.location.key },
      };
      for (const b of before) {
        try {
          b(change);
        } catch {
          /* quem escuta não pode travar a navegação */
        }
      }
    }
    const from = { pathname: last, key: lastKey };
    last = update.location.pathname;
    lastKey = update.location.key;
    if (moved && update.action !== 'REPLACE' && screenMotion) {
      const change: ScreenChange = {
        action: update.action as ScreenChange['action'],
        from,
        to: { pathname: update.location.pathname, key: update.location.key },
      };
      if (screenMotion(change, () => fn(update))) return;
    }
    if (!moved || update.action === 'REPLACE' || skip()) return fn(update);
    const root = document.documentElement;
    root.dataset.nav = update.action === 'POP' ? 'pop' : 'push';
    // Os nomes da foto só existem enquanto roda: nome fixo prenderia as janelas de dentro do painel.
    root.classList.add('cm-vt');
    const mine = ++turn;
    const t = doc!.startViewTransition!(
      () =>
        new Promise<void>((done) => {
          running = true;
          drawn?.();
          drawn = done;
          fn(update);
          // tela que demora para carregar não segura a troca
          setTimeout(done, 800);
        }),
    );
    t.finished.finally(() => {
      // trocas seguidas: só a última desliga
      if (mine !== turn) return;
      running = false;
      root.classList.remove('cm-vt');
      delete root.dataset.nav;
    });
  });
};
