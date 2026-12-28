import { cleanup, render, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MenuOption } from '../lib/types';
import type { FeedPage, Post } from '../pages/public/community/api';
import {
  type AccountState,
  EMPTY_CUSTOMER,
  type PublicMenu,
  type PublicProduct,
} from '../pages/public/store';
import { firstScreen } from './first-menu';

/*
 * A primeira tela da abertura (first-menu.ts, sem React) tem de ser igual à do app: na troca, nada
 * pode pular nem mudar de nome, preço ou classe. Mudou uma tela do cardápio e o teste falhou? Mude
 * também o first-menu.ts.
 */

const product = (id: string, name: string, more: Partial<PublicProduct> = {}): PublicProduct => ({
  id,
  name,
  description: null,
  price: '20.00',
  soldOut: false,
  imageUrl: null,
  featured: false,
  badge: null,
  optionGroups: [],
  ...more,
});
const option = (id: string, name: string, priceDelta = '0.00'): MenuOption => ({
  id,
  name,
  priceDelta,
});
const photo = (n: number) => `/api/v1/media/00000000-0000-4000-8000-00000000000${n}`;

const MENU: PublicMenu = {
  restaurant: {
    name: 'Casa <b>Teste</b>',
    slug: 'casa',
    about: null,
    address: 'Rua A, 10',
    whatsapp: null,
    coverUrl: null,
    logoUrl: photo(1),
  },
  store: {
    isOpen: true,
    schedule: null,
    acceptsDelivery: true,
    acceptsPickup: true,
    deliveryFee: '7.00',
    minOrder: '0.00',
    etaMin: 30,
    etaMax: 45,
    tables: true,
  },
  table: null,
  pix: null,
  onlinePay: null,
  mode: 'online',
  appearance: {
    theme: 'auto',
    headline: null,
    featuredTitle: null,
    accountsEnabled: true,
    chatEnabled: true,
  },
  loyalty: null,
  coupons: 0,
  notices: [],
  community: {
    whoPosts: 'ordered',
    interact: true,
    allowVideo: true,
    allowComments: true,
    allowFollow: true,
    showFeed: true,
    showOnItem: true,
    showWatch: true,
    postPoints: 0,
    likedTags: [],
    dislikedTags: [],
  },
  banners: [],
  popular: ['burger', 'suco'],
  categories: [
    {
      id: 'cat-1',
      name: 'Burgers',
      imageUrl: null,
      products: [
        product('burger', 'Burger da casa', {
          description: 'Pão, carne e queijo.',
          price: '39.90',
          imageUrl: photo(2),
          photos: [photo(3)],
          badge: 'Mais pedido',
          featured: true,
          rating: { average: 4.5, count: 12, comments: 9 },
          optionGroups: [
            {
              id: 'g1',
              name: 'Ponto da carne',
              minSelect: 1,
              maxSelect: 1,
              options: [option('o1', 'Ao ponto'), option('o2', 'Bem passada')],
            },
            {
              id: 'g2',
              name: 'Adicionais',
              minSelect: 0,
              maxSelect: 3,
              allowRepeat: true,
              options: [option('o3', 'Bacon', '6.00'), option('o4', 'Cheddar', '5.00')],
            },
          ],
        }),
        product('picanha', 'Picanha na brasa', { soldByWeight: true, price: '89.90' }),
        product('acabou', 'Burger esgotado', { soldOut: true, imageUrl: photo(4) }),
      ],
    },
    {
      id: 'cat-2',
      name: 'Bebidas',
      imageUrl: null,
      products: [product('suco', 'Suco de laranja', { price: '12.00', imageUrl: photo(5) })],
    },
  ],
};

const ANA = { handle: 'ana', name: 'Ana', avatar: 'cacheado', mine: false } as const;
const post = (id: string, more: Partial<Post> = {}): Post => ({
  id,
  createdAt: new Date(Date.now() - 2 * 3600_000).toISOString(),
  caption: null,
  rating: null,
  liked: [],
  disliked: [],
  channel: null,
  ordered: false,
  pinned: false,
  hidden: false,
  author: ANA,
  media: [{ imageUrl: photo(6), videoUrl: null, width: 1200, height: 900, durationMs: null }],
  items: [],
  order: null,
  likes: 0,
  comments: 0,
  likedByMe: false,
  savedByMe: false,
  ...more,
});

const FEED: FeedPage = {
  pinned: [
    post('p1', {
      pinned: true,
      caption: 'Hoje tem brasa.',
      author: { ...ANA, handle: '', name: 'Casa', store: true },
    }),
  ],
  posts: [
    post('p2', {
      caption: 'Chegou quente!',
      rating: 5,
      ordered: true,
      channel: 'delivery',
      order: { number: 31, id: null },
      liked: ['Sabor', 'Ponto da carne'],
      disliked: ['Demora na entrega'],
      items: [{ id: 'burger', name: 'Burger da casa' }],
      media: [
        { imageUrl: photo(6), videoUrl: null, width: 1200, height: 900, durationMs: null },
        { imageUrl: photo(7), videoUrl: null, width: 900, height: 1200, durationMs: null },
      ],
      likes: 1200,
      comments: 3,
      likedByMe: true,
      savedByMe: true,
    }),
  ],
  next: null,
};
const NO_FEED: FeedPage = { pinned: [], posts: [], next: null };
const GUEST: AccountState = { customer: null, addresses: [] };
const LOGGED: AccountState = {
  customer: {
    id: 'c1',
    name: 'Ana Souza',
    phone: '16999990000',
    email: null,
    marketingOptIn: false,
    createdAt: '2026-01-01T00:00:00Z',
  },
  addresses: [
    {
      id: 'a1',
      label: 'Casa',
      street: 'Rua das Flores',
      number: '120',
      district: 'Centro',
      complement: null,
      reference: null,
      isDefault: true,
      lat: '-21.1',
      lng: '-47.8',
    },
  ],
};
const TABLE: PublicMenu = {
  ...MENU,
  mode: 'table',
  table: { id: 't1', label: '7', serviceFeePercent: '10.00' },
};
/** Loja fechada, com pontos em cada item. */
const CLOSED: PublicMenu = {
  ...MENU,
  store: {
    ...MENU.store,
    isOpen: false,
    schedule: { closesAt: null, opensAt: { day: 5, time: '18:00', when: 'tomorrow' } },
  },
  loyalty: { mode: 'points', pointsPerReal: '1', showItemPoints: true },
};

/** O que o servidor responde em cada caso; o resto responde vazio. */
function serve(menu: PublicMenu, account: AccountState, feed: FeedPage) {
  const at = (path: string): unknown => {
    if (/^\/store(\?|$)/.test(path)) return menu;
    if (path === '/store/account') return account;
    if (path.startsWith('/store/community/feed')) return feed;
    if (path === '/store/status') return menu.store;
    if (path === '/store/cart') return { lines: [] };
    return null;
  };
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string | URL | Request) => {
      const path = String(url).replace(/^.*\/api\/v1/, '');
      const body = at(path);
      return Promise.resolve(
        body === null
          ? new Response('{"message":"sem isso no teste"}', {
              status: 404,
              headers: { 'Content-Type': 'application/json' },
            })
          : Response.json(body),
      );
    }),
  );
}

/**
 * Partes que só o app tem: não aparecem na abertura (janelas, sacola vazia, setas do mouse, barras
 * que surgem ao rolar) ou ficam mais embaixo na tela do item e chegam com ele.
 */
const APP_ONLY = [
  'dialog, input, [data-screen-loading]',
  '.cartpill[data-hidden], .pgal__arrow, .pdp__bar, .cchips[aria-hidden=true]',
  '.pdp__notes, .prv',
].join();
/** Desenhos que a primeira tela deixa lisos, no mesmo lugar e tamanho. */
const DRAWINGS = 'svg, .dg, .cy-av, .cavatar';
/** Só estes atributos mudam o desenho, o nome que o leitor de tela diz ou o toque repetido. */
const ATTR = /^(data-|aria-(label|hidden|current|checked|pressed)$)/;
/** Estado de foto em uso e marca do roteador: não são desenho. */
const LIVE = /^data-(ready|instant|loaded|src|state|discover)$/;

/** Árvore da tela em linhas: peça, classes, atributos que valem e o texto. */
function tree(el: Element, depth = 0): string[] {
  const pad = '  '.repeat(depth);
  const attrs = [...el.attributes]
    .filter(({ name }) => ATTR.test(name) && !LIVE.test(name))
    .map(({ name, value }) => `${name}=${value}`)
    .sort()
    .join(' ');
  // Nome do ícone (lucide-search) e link ativo do roteador: nenhum estilo do cardápio usa.
  const cls = [...el.classList].filter((c) => !/^(lucide-.*|active)$/.test(c)).sort();
  const line = `${pad}${[el.tagName.toLowerCase(), ...cls].join('.')}${attrs && ` [${attrs}]`}`;
  if (el.matches(DRAWINGS)) return [line];
  const lines = [line];
  let text = '';
  const flush = () => {
    if (text.trim()) lines.push(`${pad}  “${text.replace(/\s+/g, ' ').trim()}”`);
    text = '';
  };
  for (const kid of el.childNodes) {
    if (!(kid instanceof Element)) text += kid.textContent;
    else if (!kid.matches(APP_ONLY)) {
      flush();
      lines.push(...tree(kid, depth + 1));
    }
  }
  flush();
  return lines;
}

/** A tela do app, cortada nos primeiros posts (a primeira tela só traz os que cabem). */
function appTree(app: HTMLElement, posts: number) {
  const main = app.querySelector('main.sf');
  if (!main) return 'sem tela';
  const copy = main.cloneNode(true) as Element;
  [...copy.querySelectorAll('.cy-post')].slice(posts).forEach((el) => el.remove());
  return tree(copy).join('\n');
}

async function openApp(path: string) {
  const { StoreApp } = await import('../pages/public/StoreApp');
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/pedir/*" element={<StoreApp />} />
      </Routes>
    </MemoryRouter>,
  ).container;
}

const first = (menu: PublicMenu, path: string, account: AccountState, feed: FeedPage | null) =>
  firstScreen({
    menu,
    account,
    feed,
    customer: EMPTY_CUSTOMER,
    favorites: [],
    seenStories: [],
    pathname: path,
    hour: new Date().getHours(),
  })!;

beforeEach(() => {
  // O jsdom não tem altura nem rolagem: como ao abrir, com as seções abaixo das categorias.
  Element.prototype.scrollTo = () => undefined;
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    return new DOMRect(0, this.id.startsWith('sec-') ? 2000 : 300, 390, 100);
  });
  localStorage.clear();
  sessionStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('Primeira tela do cardápio (sem React) × app', () => {
  it.each([
    ['cardápio de visitante', '/pedir/cardapio', MENU, GUEST, NO_FEED],
    ['cardápio de quem tem conta', '/pedir/cardapio', MENU, LOGGED, NO_FEED],
    ['Início com posts de clientes', '/pedir', MENU, GUEST, FEED],
    ['Início só com os itens do cardápio', '/pedir', MENU, LOGGED, NO_FEED],
    ['cardápio da mesa', '/pedir/cardapio', TABLE, GUEST, NO_FEED],
    ['Início da mesa', '/pedir', TABLE, GUEST, NO_FEED],
    ['produto', '/pedir/produto/burger', MENU, GUEST, NO_FEED],
    ['produto por peso', '/pedir/produto/picanha', MENU, GUEST, NO_FEED],
    ['produto esgotado', '/pedir/produto/acabou', MENU, GUEST, NO_FEED],
    ['cardápio com a loja fechada e pontos', '/pedir/cardapio', CLOSED, GUEST, NO_FEED],
    ['Início com a loja fechada', '/pedir', CLOSED, GUEST, NO_FEED],
    ['produto com a loja fechada', '/pedir/produto/suco', CLOSED, GUEST, NO_FEED],
  ])('%s', async (_, path, menu, account, feed) => {
    serve(menu, account, feed);
    const mine = first(menu, path, account, feed);
    const app = await openApp(path);
    // O app busca a conta e os posts depois de montar: vale como ele fica.
    await waitFor(
      () =>
        expect(tree(mine).join('\n')).toBe(appTree(app, mine.querySelectorAll('.cy-post').length)),
      { timeout: 2500 },
    );
  });

  it('nome com símbolos entra como texto, nunca como código', () => {
    const screen = first(MENU, '/pedir', GUEST, NO_FEED);
    expect(screen.querySelector('b')).toBeNull();
    expect(screen.textContent).toContain('Casa <b>Teste</b>');
  });

  it('endereço sem tela pronta fica com o esqueleto', () => {
    expect(first(MENU, '/pedir/produto/nao-existe', GUEST, null)).toBeNull();
    expect(first(MENU, '/pedir/sacola', GUEST, null)).toBeNull();
    // Sem o feed, o Início é outra tela (a de banners e atalhos).
    const plain = { ...MENU, community: { ...MENU.community!, showFeed: false } };
    expect(first(plain, '/pedir', GUEST, null)).toBeNull();
  });
});
