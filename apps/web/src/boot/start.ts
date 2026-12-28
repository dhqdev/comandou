import {
  applyBrandCss,
  type Branding,
  brandCss,
  cacheBranding,
  cachedBranding,
} from '../design-system/brand';
import { cachedMenu } from '../lib/menu-boot';
import type { FeedPage } from '../pages/public/community/api';
import { seenStories } from '../pages/public/menu-core';
import {
  type AccountState,
  type CustomerInfo,
  EMPTY_CUSTOMER,
  type PublicMenu,
} from '../pages/public/store';
import { h, patch } from './dom';
import { firstScreen } from './first-menu';
import './first-menu.css';

/**
 * Abertura do cardápio no celular: pinta a primeira tela (first-menu.ts) com o que o boot.js já
 * pediu ao servidor e sai da frente quando o app termina de montar a mesma tela por baixo.
 *
 * O arquivo é montado à parte (build/first-menu.ts) e chamado pelo boot.js. Sem ele, nada muda:
 * o esqueleto fica até o app chegar.
 */
interface FirstCalls {
  /** `/store` ou `/store?mesa=…`. */
  path: string;
  store: Promise<PublicMenu | null>;
  brand: Promise<Branding | null>;
  account?: Promise<AccountState | null>;
  feed?: Promise<FeedPage | null>;
}
declare global {
  interface Window {
    __cmFirst?: FirstCalls;
  }
}

/** O estilo desta tela: a montagem troca este texto pelo CSS recortado do app. */
const CSS = '__CM_FIRST_CSS__';
/** Arquivos que o app vai pedir para montar o cardápio, separados por espaço (idem). */
const APP_FILES = '__CM_APP_FILES__';

/** O que o app mostra enquanto uma parte da tela ainda baixa. */
const LOADING =
  '#cm-boot, .cm-boot--react, [data-screen-loading], .cy-stories--wait, .cy-post--sk, .cm-page-loading';
/** O app montou mas uma parte não chega: depois disso, fica a tela dele como estiver. */
const LIMIT_MS = 8000;
/** Cor da loja que ainda não chegou: espera um pouco para não abrir laranja e trocar. */
const BRAND_WAIT_MS = 400;
/**
 * Como estava o feed na última vez: `vazio` (na volta, os itens do cardápio já aparecem no lugar
 * dos posts) ou `desligado` (o boot.js nem pede).
 */
const FEED_KEY = 'cm-first-feed';

const html = document.documentElement;
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const frame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

function rememberFeed(state: '' | 'vazio' | 'desligado') {
  try {
    localStorage.setItem(FEED_KEY, state);
  } catch {
    /* navegação privada */
  }
}

function lastFeed() {
  try {
    return localStorage.getItem(FEED_KEY);
  } catch {
    return null;
  }
}

function stored<T>(key: string, fallback: T): T {
  try {
    return (JSON.parse(localStorage.getItem(key) ?? 'null') as T | null) ?? fallback;
  } catch {
    return fallback;
  }
}

export function start(calls: FirstCalls) {
  let menu = cachedMenu<PublicMenu>(calls.path);
  let account: AccountState | null | undefined;
  let feed: FeedPage | null | undefined = lastFeed() === 'vazio' ? null : undefined;
  let box: HTMLElement | null = null;
  let done = false;

  const draw = () => {
    if (done || !menu) return;
    const next = firstScreen({
      menu,
      account,
      feed,
      customer: { ...EMPTY_CUSTOMER, ...stored<Partial<CustomerInfo>>('cm-customer', {}) },
      favorites: stored<string[]>('cm-favs', []),
      seenStories: seenStories(),
      pathname: location.pathname.replace(/\/+$/, ''),
      hour: new Date().getHours(),
    });
    if (!next) return;
    if (box) return patch(box.firstElementChild!, next);
    const root = document.getElementById('root');
    // A página ainda está chegando.
    if (!root) return void requestAnimationFrame(draw);
    // O app já desenhou: não há o que adiantar.
    if (!document.getElementById('cm-boot')) return void (done = true);
    const style = h('style', null, CSS);
    // Antes de tudo no <head>: quando o CSS do app chega, ele é que vale.
    document.head.prepend(style);
    html.classList.add('sf-root');
    // Os cartões já estão na tela: o app não refaz a entrada deles.
    html.setAttribute('data-sf-seen', '');
    html.dataset.first = '';
    const { theme } = menu.appearance;
    if (theme === 'light' || theme === 'dark') {
      html.dataset.theme = theme;
      html.style.colorScheme = theme;
    }
    box = h('div', { id: 'cm-first' }, next);
    root.before(box);
    fetchApp();
    handOver(root, box, style, () => {
      done = true;
    });
  };

  const paint = (b: Branding | null) => {
    if (b && !done) applyBrandCss(brandCss(b, { colors: true, shape: true }));
  };
  const brand = cachedBranding();
  paint(brand);
  void calls.brand.then((b) => {
    paint(b);
    // O app abre já com ela: sem isto, voltaria ao laranja padrão até perguntar de novo.
    if (b) cacheBranding(b);
  });
  // O último cardápio deste aparelho aparece na hora; o do servidor chega e corrige.
  draw();
  void calls.store.then(async (fresh) => {
    if (!fresh) return;
    if (!brand) await Promise.race([calls.brand, wait(BRAND_WAIT_MS)]);
    menu = fresh;
    if (!fresh.community?.showFeed) rememberFeed('desligado');
    else if (!calls.feed) rememberFeed('');
    draw();
  });
  void calls.account?.then((a) => {
    account = a;
    if (a?.customer) draw();
  });
  void calls.feed?.then((f) => {
    feed = f;
    if (f) rememberFeed(f.pinned.length || f.posts.length ? '' : 'vazio');
    draw();
  });
}

/**
 * A tela já está à vista: a rede agora é do app. Todos os arquivos do cardápio de uma vez, sem
 * esperar a entrada descobrir um e só então pedir o seguinte.
 */
function fetchApp() {
  for (const file of APP_FILES.split(' ')) {
    const css = file.endsWith('.css');
    document.head.append(
      h('link', {
        rel: css ? 'preload' : 'modulepreload',
        as: css ? 'style' : undefined,
        crossorigin: '',
        href: `/assets/${file}`,
        // Se não vier, o app pede de novo (e é ele quem trata a falta): boot.js não recarrega.
        'data-extra': true,
      }),
    );
  }
}

/* ------------------------------------------------------------------ a troca pelo app */

/** Partes que correm de lado: ficam onde a pessoa deixou. */
const RAILS = '.cy-stories, .ctiles__track, .pgrid--rail, .pgal__track, .cy-carousel';
/** Partes da lista: a que está à vista segura a posição da página na troca. */
const PIECES = '.cy-post, .sec__head, .pcard, .pdp__head, .og';
const inSight = (el: Element) => el.getBoundingClientRect().bottom > 0;
/** O que responde ao toque nesta tela. */
const TAPS = 'a, button, [role=button], label, .mp-post__media, .cy-carousel';
/** Toque dado há mais tempo que isso não é repetido (a pessoa já desistiu dele). */
const TAP_MS = 10_000;

/**
 * Espera o app montar a mesma tela por baixo e troca as duas num quadro só: mesma rolagem, fotos já
 * prontas, sem repetir as animações de entrada, e o toque dado antes da hora vai para o app.
 */
function handOver(root: HTMLElement, box: HTMLElement, style: HTMLElement, over: () => void) {
  let tapped: { el: Element; at: number } | null = null;
  let touching = false;
  let scrolledAt = 0;
  let mountedAt = 0;
  let leaving = false;

  const onTap = (e: Event) => {
    const el = (e.target as Element).closest(TAPS);
    e.preventDefault();
    if (!el) return;
    tapped = { el, at: Date.now() };
    html.dataset.first = 'espera';
    // A aba tocada acende na hora, como no app.
    if (!el.matches('.mnav__item')) return;
    box.querySelector('.mnav__item[data-on]')?.removeAttribute('data-on');
    el.setAttribute('data-on', 'true');
  };
  const onTouch = (e: Event) => {
    touching = e.type === 'touchstart';
  };
  const onScroll = () => {
    scrolledAt = Date.now();
  };
  // O app, ao montar, leva a página para o alto; aqui quem manda na rolagem é a pessoa.
  const { scrollTo } = window;
  window.scrollTo = () => undefined;
  box.addEventListener('click', onTap);
  const touches = ['touchstart', 'touchend', 'touchcancel'];
  for (const t of touches) addEventListener(t, onTouch, { passive: true });
  addEventListener('scroll', onScroll, { passive: true });

  const check = () => {
    if (leaving || !root.firstElementChild || document.getElementById('cm-boot')) return;
    mountedAt ||= Date.now();
    if (root.querySelector(LOADING) && Date.now() - mountedAt < LIMIT_MS) return;
    leaving = true;
    observer.disconnect();
    clearInterval(timer);
    void leave();
  };
  const observer = new MutationObserver(check);
  observer.observe(root, { childList: true, subtree: true });
  const timer = setInterval(check, 500);

  /** Fotos que vão estar à vista: prontas antes da troca (com limite: rede ruim não segura). */
  const photosReady = async () => {
    // As de baixo só baixam perto da tela: a altura escondida acompanha a rolagem.
    root.style.height = `${window.scrollY + window.innerHeight}px`;
    await frame();
    const shown = [...root.querySelectorAll('img')].filter((img) => {
      const r = img.getBoundingClientRect();
      return r.width && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;
    });
    await Promise.race([Promise.all(shown.map((i) => i.decode?.().catch(() => null))), wait(400)]);
    // O app marca a foto como pronta e desenha.
    await frame();
    await frame();
  };

  const leave = async () => {
    // Medir as fotos nunca pode segurar a troca.
    await photosReady().catch(() => null);
    // Com o dedo na tela (ou a rolagem correndo), trocar daria um tranco: espera soltar.
    for (let i = 0; i < 30 && (touching || Date.now() - scrolledAt < 120); i++) await wait(60);
    swap();
  };

  const swap = () => {
    over();
    window.scrollTo = scrollTo;
    const top = window.scrollY;
    // O que está no alto da tela fica no lugar, mesmo que o app tenha algo a mais acima dele.
    const held = top > 0 && [...box.querySelectorAll(PIECES)].find(inSight);
    const heldTop = held ? held.getBoundingClientRect().top : 0;
    const heldTwin = held ? twinOf(held, box, root) : null;
    const rails = [...box.querySelectorAll(RAILS)].map((el) => el.scrollLeft);
    const twin = tapped && Date.now() - tapped.at < TAP_MS ? twinOf(tapped.el, box, root) : null;
    // As entradas já aconteceram aqui (as que seguem a rolagem e os laços continuam).
    for (const a of root.getAnimations?.({ subtree: true }) ?? [])
      if (a.timeline === document.timeline && a.effect?.getComputedTiming().endTime !== Infinity)
        a.finish();
    delete html.dataset.first;
    root.style.height = '';
    box.remove();
    style.remove();
    const moved = heldTwin ? heldTwin.getBoundingClientRect().top + window.scrollY - heldTop : top;
    window.scrollTo({ top: moved, behavior: 'instant' });
    [...root.querySelectorAll(RAILS)].forEach((el, i) => {
      if (rails[i]) el.scrollLeft = rails[i];
    });
    for (const t of touches) removeEventListener(t, onTouch);
    removeEventListener('scroll', onScroll);
    // Quem mede a página pela rolagem (faixa das categorias, seção ativa) confere de novo.
    dispatchEvent(new Event('scroll'));
    dispatchEvent(new Event('resize'));
    twin?.click();
  };
}

/** O elemento do app igual a este da primeira tela (mesma peça, mesmo nome, mesma posição). */
export function twinOf(el: Element, from: Element, to: Element): HTMLElement | null {
  const kind = el.tagName.toLowerCase() + (el.classList[0] ? `.${el.classList[0]}` : '');
  const name = (x: Element) => x.getAttribute('aria-label') ?? x.textContent;
  const alike = (scope: Element) =>
    [...scope.querySelectorAll<HTMLElement>(kind)].filter((x) => name(x) === name(el));
  return alike(to)[alike(from).indexOf(el as HTMLElement)] ?? null;
}

if (window.__cmFirst) start(window.__cmFirst);
