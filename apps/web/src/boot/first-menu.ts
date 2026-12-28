import {
  compactCount,
  formatBRL,
  formatGrams,
  multiplyCents,
  optionsTotalCents,
  postAge,
  shortGrams,
  startGrams,
  startOptionIds,
  storeRules,
  toCents,
  weightRules,
} from '@comandou/shared';
import { __iconNode as BADGE } from 'lucide-react/dist/esm/icons/badge-check.js';
import { __iconNode as BELL } from 'lucide-react/dist/esm/icons/bell-ring.js';
import { __iconNode as BIKE } from 'lucide-react/dist/esm/icons/bike.js';
import { __iconNode as BOOKMARK } from 'lucide-react/dist/esm/icons/bookmark.js';
import { __iconNode as CHECK } from 'lucide-react/dist/esm/icons/check.js';
import { __iconNode as DOWN } from 'lucide-react/dist/esm/icons/chevron-down.js';
import { __iconNode as LEFT } from 'lucide-react/dist/esm/icons/chevron-left.js';
import { __iconNode as RIGHT } from 'lucide-react/dist/esm/icons/chevron-right.js';
import { __iconNode as CLOCK } from 'lucide-react/dist/esm/icons/clock.js';
import { __iconNode as DOTS } from 'lucide-react/dist/esm/icons/ellipsis.js';
import { __iconNode as GIFT } from 'lucide-react/dist/esm/icons/gift.js';
import { __iconNode as PLATTER } from 'lucide-react/dist/esm/icons/hand-platter.js';
import { __iconNode as HEART } from 'lucide-react/dist/esm/icons/heart.js';
import { __iconNode as HOUSE } from 'lucide-react/dist/esm/icons/house.js';
import { __iconNode as PINNED } from 'lucide-react/dist/esm/icons/map-pinned.js';
import { __iconNode as PIN } from 'lucide-react/dist/esm/icons/map-pin.js';
import { __iconNode as MESSAGE } from 'lucide-react/dist/esm/icons/message-circle.js';
import { __iconNode as MINUS } from 'lucide-react/dist/esm/icons/minus.js';
import { __iconNode as PLAY } from 'lucide-react/dist/esm/icons/play.js';
import { __iconNode as PLUS } from 'lucide-react/dist/esm/icons/plus.js';
import { __iconNode as QR } from 'lucide-react/dist/esm/icons/qr-code.js';
import { __iconNode as RECEIPT } from 'lucide-react/dist/esm/icons/receipt-text.js';
import { __iconNode as SCALE } from 'lucide-react/dist/esm/icons/scale.js';
import { __iconNode as SEARCH } from 'lucide-react/dist/esm/icons/search.js';
import { __iconNode as SEND } from 'lucide-react/dist/esm/icons/send.js';
import { __iconNode as SHARE } from 'lucide-react/dist/esm/icons/share-2.js';
import { __iconNode as BAG } from 'lucide-react/dist/esm/icons/shopping-bag.js';
import { __iconNode as STAR } from 'lucide-react/dist/esm/icons/star.js';
import { __iconNode as STORE } from 'lucide-react/dist/esm/icons/store.js';
import { __iconNode as BAD } from 'lucide-react/dist/esm/icons/thumbs-down.js';
import { __iconNode as GOOD } from 'lucide-react/dist/esm/icons/thumbs-up.js';
import { __iconNode as USER } from 'lucide-react/dist/esm/icons/user-round.js';
import { __iconNode as UTENSILS } from 'lucide-react/dist/esm/icons/utensils-crossed.js';
import { __iconNode as MUTE } from 'lucide-react/dist/esm/icons/volume-x.js';
import { type MediaWidth, photoSource, sizedMedia } from '../lib/media-size';
import { brl } from '../lib/money';
import type { FeedPage, Post } from '../pages/public/community/api';
import { DAY_LABEL, dayPart, SKY } from '../pages/public/day-part';
import { foodGlyph, productGlyph } from '../pages/public/food-glyph';
import {
  asChips,
  buildSections,
  groupRule,
  hidesTabs,
  itemPrice,
  itemPriceText,
  type MenuPost,
  menuPosts,
  type NavTab,
  navTabs,
  photoOffShape,
  type Section,
  sectionPhoto,
  storyOrder,
} from '../pages/public/menu-core';
import {
  deliveryPlace,
  type OrderMode,
  orderMode,
  orderModes,
  tableFacts,
} from '../pages/public/order-rules';
import { greeting } from '../pages/public/social-home';
import {
  type AccountState,
  type CustomerInfo,
  initials,
  productPoints,
  ptsText,
  type PublicMenu,
  type PublicProduct,
} from '../pages/public/store';
import { h, icon, type IconNode, type Kid } from './dom';

/**
 * A primeira tela do cardápio, pintada sem o app (celular): aparece assim que o cardápio chega do
 * servidor, enquanto os arquivos do app (uns 400 KB) ainda baixam. É a mesma tela que o React
 * desenha em seguida, com as mesmas classes e a mesma estrutura, então a troca não se percebe.
 *
 * O que a tela diz (seções, preço, abas, endereço) vem das regras sem React que as telas também
 * usam (menu-core.ts, order-rules.ts); aqui só está a montagem. **Mudou a estrutura de uma destas
 * telas, mude aqui também**: o teste `first-menu.test.tsx` compara as duas e falha se ficarem
 * diferentes. O estilo não se escreve aqui: `build/first-menu.ts` recorta do CSS do app só o que
 * esta tela usa.
 */

export interface FirstData {
  menu: PublicMenu;
  /** Conta do cliente (`undefined` = ainda não chegou). */
  account?: AccountState | null;
  /** Posts da comunidade (`undefined` = ainda não chegaram; `null` = não vieram). */
  feed?: FeedPage | null;
  /** Dados da sacola guardados no aparelho (jeito de pedir e endereço). */
  customer: CustomerInfo;
  favorites: string[];
  seenStories: string[];
  pathname: string;
  hour: number;
}

/** Quantos posts e quantos cartões a primeira tela traz (passa do fim da tela do celular). */
const POSTS = 3;
const CARDS = 8;

/** A tela inteira do endereço aberto, ou null quando ele fica com o esqueleto. */
export function firstScreen(d: FirstData): HTMLElement | null {
  const body = screenOf(d);
  if (!body) return null;
  const atTable = !!d.menu.table;
  return h(
    'main.sf',
    {
      'data-layout': 'phone',
      'data-mode': atTable ? 'table' : 'online',
      'data-browse': d.pathname === '/pedir/cardapio',
      'data-social': true,
    },
    h('div.sf-main', null, h('div.screen', { 'data-path': d.pathname }, body)),
    tabs(d),
  );
}

function screenOf(d: FirstData): HTMLElement | null {
  if (d.pathname === '/pedir') return d.menu.community?.showFeed ? feedHome(d) : null;
  if (d.pathname === '/pedir/cardapio') return menuScreen(d);
  const id = /^\/pedir\/produto\/([^/]+)$/.exec(d.pathname)?.[1];
  const p = id && products(d.menu).find((x) => x.id === id);
  return p ? productScreen(d, p) : null;
}

const products = (menu: PublicMenu) => menu.categories.flatMap((c) => c.products);
const rulesOf = (menu: PublicMenu) => storeRules(menu.table ? 'table' : 'online', menu.appearance);
const note = (n: number) => n.toLocaleString('pt-BR', { minimumFractionDigits: 1 });
const btn = (cls: string, props: Record<string, string | boolean | undefined>, ...kids: Kid[]) =>
  h(`button.${cls}`, { type: 'button', ...props }, ...kids);

/* ------------------------------------------------------------------ foto */

interface PhotoOptions {
  ratio?: string;
  cls?: string;
  eager?: boolean;
  w?: MediaWidth | 'full';
  glyph?: string | null;
  whole?: boolean;
  sizes?: string;
}

/** O mesmo quadro do `Photo` (pages/public/ui.tsx). */
function photo(original: string | null, alt: string, o: PhotoOptions = {}) {
  const { ratio = '1 / 1', cls, eager, w = 640, glyph } = o;
  const { src, srcSet, sizes } = photoSource(original, { w, eager, sizes: o.sizes });
  const box = h(`div.ph${cls ? `.${cls}` : ''}`, { style: `aspect-ratio: ${ratio}` });
  const missing = () => {
    box.dataset.state = 'error';
    box.replaceChildren(
      h('span.ph__fallback', { 'aria-hidden': true, 'data-glyph': glyph ? '' : undefined }, [
        glyph || initials(alt),
      ]),
    );
  };
  if (!src) {
    missing();
    return box;
  }
  box.dataset.state = 'loading';
  const img = picture(src, alt, { eager, srcSet, sizes }, () => {
    box.dataset.state = 'ok';
    if (!o.whole) return;
    if (!photoOffShape(img.naturalWidth, img.naturalHeight, box.clientWidth, box.clientHeight))
      return;
    box.dataset.fit = 'whole';
    box.prepend(h('img.ph__bg', { src: sizedMedia(original, 320), alt: '', 'aria-hidden': true }));
  });
  img.onerror = missing;
  box.append(img);
  return box;
}

function picture(
  src: string,
  alt: string,
  o: { eager?: boolean; srcSet?: string; sizes?: string },
  loaded: () => void,
) {
  const img = h('img', {
    loading: o.eager ? 'eager' : 'lazy',
    decoding: 'async',
    fetchpriority: o.eager ? 'high' : undefined,
    draggable: 'false',
    alt,
    sizes: o.sizes,
  }) as HTMLImageElement;
  img.onload = loaded;
  const load = () => {
    // O endereço vai por último: antes disso o navegador já baixaria a largura errada.
    if (o.srcSet) img.srcset = o.srcSet;
    img.src = src;
  };
  if (o.eager || !near) load();
  else {
    img.dataset.src = src;
    waiting.set(img, load);
    near.observe(img);
  }
  return img;
}

/**
 * Fotos fora da tela só baixam quando entram nela: nesta hora a rede é do app, que ainda está
 * vindo. (O `loading="lazy"` sozinho já baixaria as de três telas para baixo.) A borda menor para
 * os lados deixa de fora a foto seguinte do carrossel, que só mostra uma pontinha.
 */
const waiting = new WeakMap<Element, () => void>();
const near =
  typeof IntersectionObserver === 'undefined'
    ? null
    : new IntersectionObserver(
        (list) => {
          for (const e of list) {
            if (!e.isIntersecting) continue;
            near!.unobserve(e.target);
            waiting.get(e.target)?.();
          }
        },
        { rootMargin: '0px -20px' },
      );

/* ------------------------------------------------------------------ peças comuns */

const openBadge = (open: boolean) =>
  h(
    'span.hm-open',
    { 'data-open': open, role: 'status' },
    h('i.hm-open__dot', { 'aria-hidden': true }),
    h('span.hm-open__label', null, open ? 'Loja aberta' : 'Loja fechada'),
  );

const TAB_ICON: Record<NavTab['id'], IconNode> = {
  home: HOUSE,
  orders: RECEIPT,
  table: PLATTER,
  menu: UTENSILS,
  points: GIFT,
  waiter: BELL,
  favorites: HEART,
  chat: MESSAGE,
  me: USER,
};

/** Abas de baixo (MagicNav.tsx). */
function tabs({ menu, account, pathname }: FirstData) {
  const name = account?.customer?.name.split(' ')[0];
  return h(
    'nav.mnav',
    { 'data-hidden': hidesTabs(pathname), 'aria-label': 'Navegação do cardápio' },
    h(
      'div.mnav__items',
      null,
      navTabs(menu, rulesOf(menu), { name, fit: true }).map((t) => {
        const on = pathname === t.to;
        return h(
          'a.mnav__item',
          {
            href: t.to,
            'data-on': on,
            'data-center': t.center,
            'aria-current': on ? 'page' : undefined,
          },
          h(
            'span.mnav__icon',
            null,
            t.id === 'me' && account?.customer
              ? // A foto do cliente; o avatar desenhado (um arquivo grande) chega com o app.
                h(
                  'span.cavatar.sf-tab-avatar',
                  { style: 'width: 24px; height: 24px', 'aria-hidden': true },
                  account.customer.photoUrl &&
                    h('img', { src: account.customer.photoUrl, alt: '' }),
                )
              : icon(TAB_ICON[t.id], 21, { stroke: on ? 2.3 : 2 }),
          ),
          h('span.mnav__label', null, t.label),
        );
      }),
    ),
  );
}

const heartButton = (on: boolean, cls: string) =>
  btn(
    `heart.${cls}`,
    {
      'data-on': on || undefined,
      'aria-pressed': String(on),
      'aria-label': on ? 'Tirar dos favoritos' : 'Favoritar',
    },
    icon(HEART, 18),
  );

const sectionGlyph = (s: Section) =>
  s.id === '__popular'
    ? '🔥'
    : s.id === '__featured'
      ? '⭐'
      : (foodGlyph(s.name) ?? s.products.map((p) => foodGlyph(p.name)).find(Boolean) ?? null);

/* ------------------------------------------------------------------ Início (feed) */

function feedHome(d: FirstData) {
  const { menu, account, hour } = d;
  const community = menu.community!;
  const first = account?.customer?.name.trim().split(/\s+/)[0];
  const part = dayPart(hour);
  const [top, middle, low] = SKY[part];
  return h(
    'div.so.so--feed',
    null,
    h(
      'div.sf-wrap',
      null,
      h(
        'header.so-top',
        null,
        // O céu do momento do dia; a cena (sol, lua, nuvens) vem com o app.
        h('span.dg', {
          'data-part': part,
          role: 'img',
          'aria-label': DAY_LABEL[part],
          style: `width: 40px; height: 40px; border-radius: 12px; background: linear-gradient(${top}, ${middle} 55%, ${low})`,
        }),
        h('h1.so-top__hi', null, `${greeting(hour)}${first ? `, ${first}` : ''}`),
        openBadge(menu.store.isOpen),
      ),
      community.showWatch && stories(d),
      menu.table && tableCard(menu),
    ),
    h(
      'div.sf-wrap.so-body',
      null,
      h(
        'section.cy-feed',
        { 'aria-label': 'Posts', 'data-layout': 'phone' },
        h('div.cy-feed__main', null, feedBody(d)),
      ),
    ),
  );
}

/** Bolinhas das categorias (CategoryStories, community/Feed.tsx). */
function stories({ menu, seenStories }: FirstData) {
  const seen = new Set(seenStories);
  const cats = storyOrder(menu, seen);
  if (!cats.length) return null;
  const story = (cls: string, label: string, i: number | null, ...ring: Kid[]) =>
    btn(
      `cy-story${cls}`,
      { style: i === null ? undefined : `--i: ${Math.min(i, 8)}` },
      ...ring,
      h('span.cy-story__label', null, label),
    );
  return h(
    'nav.cy-stories',
    { 'aria-label': 'Categorias em tela cheia' },
    menu.community!.interact &&
      story(
        '.cy-story--me',
        'Seu post',
        null,
        h(
          'span.cy-story__ring',
          { 'data-seen': true },
          h('span.cy-story__plus-bg', { 'aria-hidden': true }),
          h('span.cy-story__plus', { 'aria-hidden': true }, icon(PLUS, 14, { stroke: 3 })),
        ),
      ),
    story(
      '.cy-story--find',
      'Pessoas',
      null,
      h(
        'span.cy-story__ring',
        { 'data-seen': true },
        h('span.cy-story__find', { 'aria-hidden': true }, icon(SEARCH, 26, { stroke: 2.2 })),
      ),
    ),
    cats.map((s, i) =>
      story(
        '',
        s.name,
        i,
        h(
          'span.cy-story__ring',
          { 'data-seen': seen.has(s.id) },
          photo(sectionPhoto(s), '', {
            cls: 'cy-story__photo',
            glyph: sectionGlyph(s),
            w: 320,
            eager: i < 3,
          }),
        ),
      ),
    ),
  );
}

/** Posts: os da comunidade ou, sem nenhum, os itens do cardápio como posts da loja. */
function feedBody(d: FirstData): Kid {
  const { menu, feed } = d;
  if (feed === undefined) return h('div.cy-feed__list', null, postSkeleton(), postSkeleton());
  const posts = feed ? [...feed.pinned, ...feed.posts] : [];
  const items = (n: number, after?: boolean) =>
    h(
      'div.mp-list',
      null,
      after && h('p.mp-list__sep', null, h('span', null, 'Do cardápio')),
      menuPosts(menu)
        .slice(0, n)
        .map((p, i) => menuPostCard(d, p, i, !after && i === 0)),
    );
  if (!posts.length) return items(POSTS);
  return [
    h(
      'div.cy-feed__list',
      null,
      posts.slice(0, POSTS).map((p, i) => postCard(menu, p, i === 0)),
    ),
    // Poucos posts: os itens do cardápio continuam o feed.
    !feed!.next && posts.length < POSTS && items(POSTS - posts.length, true),
  ];
}

const postSkeleton = () =>
  h(
    'div.cy-post.cy-post--sk',
    { 'aria-hidden': true },
    h('div.cy-head', null, h('span.cy-sk.cy-sk--av'), h('span.cy-sk.cy-sk--line')),
    h('div.cy-sk.cy-sk--media'),
    h('span.cy-sk.cy-sk--line'),
    h('span.cy-sk.cy-sk--line.cy-sk--short'),
  );

/** Um item do cardápio como post da loja (MenuPostCard, community/MenuPosts.tsx). */
function menuPostCard(
  { menu, favorites }: FirstData,
  { p, category }: MenuPost,
  i: number,
  eager: boolean,
) {
  const fav = favorites.includes(p.id);
  const reviews = p.rating?.comments ?? p.rating?.count ?? 0;
  const average = p.rating?.average;
  return h(
    'article.cy-post.mp-post',
    {
      'aria-label': `${p.name}, do cardápio de ${menu.restaurant.name}`,
      style: `--i: ${Math.min(i, 6)}`,
    },
    h(
      'header.cy-head',
      null,
      btn(
        'cy-head__who',
        {},
        h(
          'span.mp-logo',
          { 'data-ring': true, style: '--av: 38px', 'aria-hidden': true },
          photo(menu.restaurant.logoUrl, '', { w: 320 }),
        ),
        h(
          'span.cy-head__text',
          null,
          h('span.cy-head__name', null, menu.restaurant.name, storeBadge()),
          h('span.cy-meta', null, icon(UTENSILS, 11), ' ', category),
        ),
      ),
    ),
    h(
      'div.cy-post__media.mp-post__media',
      { 'data-soldout': p.soldOut },
      photo(p.imageUrl, p.name, {
        ratio: '4 / 5',
        w: 1080,
        whole: true,
        sizes: '(max-width: 700px) 100vw, 600px',
        eager,
      }),
      p.badge && h('span.mp-post__badge', null, p.badge),
      p.soldOut && h('span.mp-post__badge.mp-post__badge--out', null, 'Esgotado hoje'),
      h('span.mp-post__price', { 'aria-hidden': true }, itemPriceText(p)),
    ),
    h(
      'div.cy-actions',
      null,
      btn(
        'cy-act',
        {
          'aria-label': fav ? 'Tirar dos favoritos' : 'Favoritar',
          'aria-pressed': String(fav),
        },
        h('span.cy-heart', { 'data-on': fav }, icon(HEART, 24, { fill: fav })),
      ),
      btn(
        'cy-act.mp-cmt',
        { 'aria-label': reviews ? `Comentários (${reviews})` : 'Comentar' },
        icon(MESSAGE, 23),
        reviews > 0 && h('span', null, reviews),
      ),
      btn('cy-act', { 'aria-label': 'Enviar para alguém' }, icon(SEND, 22)),
      h('span.cy-actions__space'),
      btn(
        'mp-add',
        { disabled: p.soldOut },
        icon(PLUS, 17, { stroke: 2.6 }),
        p.soldOut ? 'Esgotado' : 'Adicionar',
      ),
    ),
    h(
      'p.mp-post__title',
      null,
      h('strong', null, p.name),
      !!average && h('span.mp-post__stars', null, icon(STAR, 13, { fill: true }), note(average)),
    ),
    p.description && h('p.cy-caption.mp-post__caption', null, p.description),
    reviews > 0 &&
      h(
        'div.ic-preview',
        null,
        btn(
          'cy-more',
          {},
          reviews === 1 ? 'Ver 1 comentário' : `Ver os ${compactCount(reviews)} comentários`,
        ),
      ),
  );
}

const storeBadge = () =>
  icon(BADGE, 15, { cls: 'cy-badge cy-badge--store', label: 'Perfil oficial da loja' });

const CHANNEL_TEXT: Record<string, string> = {
  delivery: 'pediu no delivery',
  pickup: 'retirou no balcão',
  table: 'pediu no salão',
  counter: 'pediu no balcão',
};

/** Post da comunidade (PostCard, community/parts.tsx): a primeira foto, os números e a legenda. */
function postCard(menu: PublicMenu, post: Post, eager: boolean) {
  const { author } = post;
  const m = post.media[0];
  const ratio = m?.width && m.height ? Math.min(1.6, Math.max(0.8, m.width / m.height)) : 4 / 5;
  const dot = () => h('i', { 'aria-hidden': true }, '·');
  const item = post.items.map((i) => products(menu).find((p) => p.id === i.id)).find((p) => !!p);
  const count = (n: number) => n > 0 && h('span.cy-count', null, compactCount(n));
  return h(
    'article.cy-post',
    { 'aria-label': `Post de ${author.name}` },
    h(
      'header.cy-head',
      null,
      btn(
        'cy-head__who',
        {},
        author.store
          ? h(
              'span.cy-av.cy-av--store',
              { style: '--av: 38px', 'aria-hidden': true },
              photo(menu.restaurant.logoUrl, '', { w: 320 }),
            )
          : // O avatar desenhado vem com o app: aqui, o círculo dele.
            h('span.cy-av', { style: '--av: 38px', 'aria-hidden': true }),
        h(
          'span.cy-head__text',
          null,
          h(
            'span.cy-head__name',
            null,
            author.name,
            author.store
              ? storeBadge()
              : post.ordered && icon(BADGE, 15, { cls: 'cy-badge', label: 'Pediu aqui' }),
          ),
          h(
            'span.cy-meta',
            null,
            post.rating &&
              h(
                'span.cy-meta__stars',
                null,
                icon(STAR, 12, { fill: true }),
                note(post.rating),
                dot(),
              ),
            post.ordered && post.channel && [CHANNEL_TEXT[post.channel] ?? 'pediu aqui', dot()],
            post.order && [h('span.cy-meta__order', null, `pedido #${post.order.number}`), dot()],
            h('time', { datetime: post.createdAt }, postAge(post.createdAt)),
            post.pinned && [dot(), h('span.cy-meta__pin', null, 'Destaque da casa')],
          ),
        ),
      ),
      btn('cy-iconbtn', { 'aria-label': 'Mais opções' }, icon(DOTS, 20)),
    ),
    h(
      'div.cy-post__media',
      { style: `--ratio: ${ratio}` },
      h(
        'div.cy-carousel',
        null,
        post.media.map((m, i) =>
          h('div.cy-carousel__slide', null, postMedia(m, post, eager && i === 0)),
        ),
      ),
      item &&
        btn(
          'cy-itemtag',
          {},
          icon(BAG, 15),
          h('span.cy-itemtag__name', null, item.name),
          h('span.cy-itemtag__price', null, itemPriceText(item)),
        ),
      post.media.length > 1 &&
        h(
          'span.cy-dots',
          { 'aria-hidden': true },
          post.media.map((_, i) => h('i', { 'data-on': i === 0 })),
        ),
    ),
    h(
      'div.cy-actions',
      null,
      btn(
        'cy-act',
        {
          'aria-label': post.likedByMe ? 'Descurtir' : 'Curtir',
          'aria-pressed': String(post.likedByMe),
        },
        h(
          'span.cy-heart',
          { 'data-on': post.likedByMe },
          icon(HEART, 24, { fill: post.likedByMe }),
        ),
        count(post.likes),
      ),
      btn('cy-act', { 'aria-label': 'Comentários' }, icon(MESSAGE, 24), count(post.comments)),
      btn('cy-act', { 'aria-label': 'Enviar para alguém' }, icon(SEND, 22)),
      h('span.cy-actions__space'),
      btn(
        'cy-act.cy-act--save',
        {
          'aria-label': post.savedByMe ? 'Tirar dos salvos' : 'Salvar',
          'aria-pressed': String(post.savedByMe),
          'data-on': post.savedByMe || undefined,
        },
        icon(BOOKMARK, 22, { fill: post.savedByMe }),
      ),
    ),
    post.caption &&
      h('p.cy-caption', null, h('a.cy-caption__who', null, author.name), ' ', post.caption),
    (post.liked.length > 0 || post.disliked.length > 0) &&
      h(
        'div.cy-ops',
        null,
        post.liked.length > 0 &&
          opinion(GOOD, 'cy-ops__good', 'Mais gostou:', post.liked.join(', ').toLowerCase()),
        post.disliked.length > 0 &&
          opinion(BAD, 'cy-ops__bad', 'Menos gostou:', post.disliked.join(', ')),
      ),
    post.comments > 0 &&
      btn(
        'cy-more',
        {},
        post.comments === 1 ? 'Ver o comentário' : `Ver os ${post.comments} comentários`,
      ),
  );
}

const opinion = (node: IconNode, cls: string, label: string, text: string) =>
  h(
    'p',
    null,
    icon(node, 15, { cls }),
    h('span', null, h('span.cy-ops__label', null, label), ` ${text}`),
  );

/** Foto (ou capa do vídeo) do post: `MediaView`, com as mesmas larguras. */
function postMedia(m: Post['media'][number], post: Post, eager: boolean) {
  const thumb = sizedMedia(m.imageUrl, 640);
  const { srcSet } = photoSource(m.imageUrl, { w: 640 });
  const box = h('div.cy-media', { 'data-fit': 'cover' });
  box.append(
    picture(
      thumb,
      post.caption ?? `Foto de ${post.author.name}`,
      { eager, srcSet, sizes: '(max-width: 700px) 100vw, 600px' },
      () => {
        box.dataset.ready = 'true';
      },
    ),
  );
  if (m.videoUrl) {
    box.append(
      h('span.cy-media__play', { 'aria-hidden': true }, icon(PLAY, 22, { fill: true })),
      btn('cy-media__sound', { 'aria-label': 'Ligar o som' }, icon(MUTE, 16)),
    );
    if (m.durationMs)
      box.append(
        h(
          'span.cy-media__time',
          null,
          `0:${String(Math.round(m.durationMs / 1000)).padStart(2, '0')}`,
        ),
      );
  }
  return box;
}

/* ------------------------------------------------------------------ Cardápio */

function menuScreen(d: FirstData) {
  const { menu } = d;
  const sections = buildSections(menu);
  if (!sections.length) return null;
  const watch = !!menu.community?.showWatch;
  let left = CARDS;
  const list: Kid[] = [];
  for (const s of sections) {
    if (left <= 0) break;
    const shown = s.products.slice(0, left + (left % 2));
    left -= s.id === '__popular' ? 2 : shown.length;
    list.push(
      h(
        'section.sec.sf-sec',
        { id: `sec-${s.id}`, 'aria-labelledby': `sec-${s.id}-t` },
        h(
          'div.sec__head',
          null,
          h('h2.sec__title.sec__title--cat', { id: `sec-${s.id}-t` }, s.name),
          watch &&
            !s.id.startsWith('__') &&
            btn('sec__watch', {}, icon(PLAY, 13, { fill: true }), ' Assistir'),
        ),
        h(
          s.id === '__popular' ? 'div.pgrid.pgrid--rail' : 'div.pgrid',
          null,
          shown.map((p, i) => productCard(d, p, i, s.id === '__popular' ? i + 1 : 0)),
        ),
      ),
    );
  }
  return h(
    'div.sf-home',
    { 'data-mode': 'sections' },
    h(
      'div.sf-home__main',
      null,
      h(
        'div.sf-hero',
        null,
        h(
          'div.sf-wrap',
          null,
          h(
            'header.so-mhead',
            null,
            h('h1.so-mhead__title', null, 'Cardápio'),
            openBadge(menu.store.isOpen),
          ),
          menu.table ? tableCard(menu) : orderCard(d),
        ),
      ),
      h('div.searchbar', { 'data-chips': sections.length > 1, 'data-bare': true }),
      sections.length > 1 && categoryTiles(sections),
      h('div.sf-wrap.sf-body', null, list),
    ),
  );
}

/** Categorias em quadrinhos com foto (CategoryTiles, HomeScreen.tsx). */
const categoryTiles = (sections: Section[]) =>
  h(
    'nav.ctiles',
    { 'aria-label': 'Categorias' },
    h(
      'div.ctiles__track',
      null,
      sections.map((s, i) =>
        btn(
          'ctile',
          { style: `--i: ${Math.min(i, 8)}`, 'aria-current': String(i === 0) },
          photo(sectionPhoto(s), s.name, {
            cls: 'ctile__photo',
            eager: i < 5,
            w: 320,
            glyph: sectionGlyph(s),
          }),
          h('span', null, s.name),
        ),
      ),
    ),
    // Os pontinhos das páginas só aparecem quando a fileira passa da tela (4 por vez).
    sections.length > 5 &&
      h('div.ctiles__dots', { 'aria-hidden': true }, h('span', { 'data-on': true }), h('span')),
  );

/** Cartão do produto (ProductCard, HomeScreen.tsx). */
function productCard({ menu, favorites }: FirstData, p: PublicProduct, i: number, rank: number) {
  const pts = rulesOf(menu).loyalty && !p.soldOut ? productPoints(menu.loyalty, p) : null;
  const price = itemPrice(p);
  const says = p.soldOut ? 'esgotado' : `${itemPriceText(p)}${p.soldByWeight ? ' o quilo' : ''}`;
  return h(
    'div.pcard',
    {
      style: `--i: ${Math.min(i, 8)}`,
      'data-soldout': p.soldOut,
      role: 'button',
      tabindex: '0',
      'aria-label': `${p.name}, ${says}`,
    },
    h(
      'div.pcard__media',
      null,
      photo(p.imageUrl, p.name, {
        ratio: '4 / 3',
        cls: 'pcard__photo',
        glyph: productGlyph(menu, p.id, p.name),
      }),
      heartButton(favorites.includes(p.id), 'pcard__heart'),
      (p.soldOut || p.badge) && h('span.pcard__badge', null, p.soldOut ? 'Esgotado' : p.badge),
      rank > 0 && h('span.pcard__rank', { 'aria-hidden': true }, rank),
      pts &&
        h(
          'span.pcard__pts',
          { 'aria-label': `Ganhe ${ptsText(pts)}` },
          icon(GIFT, 12),
          ' Ganhe ',
          h('b', null, ptsText(pts)),
        ),
    ),
    h(
      'div.pcard__body',
      null,
      h('span.pcard__name', null, p.name),
      !!p.rating?.count &&
        p.rating.average != null &&
        h(
          'span.pcard__rating',
          { 'aria-label': `Nota ${p.rating.average} de 5` },
          icon(STAR, 12),
          note(p.rating.average),
          h('small', null, `(${p.rating.count})`),
        ),
      h(
        'span.pcard__foot',
        null,
        h(
          'span.pcard__price',
          null,
          p.soldOut ? '—' : [price.from && h('small.pcard__from', null, 'a partir de'), price.text],
          !p.soldOut && p.soldByWeight && h('small', null, '/kg'),
        ),
        !p.soldOut &&
          btn(
            'addbtn',
            { 'aria-label': `Adicionar ${p.name}` },
            icon(PLUS, 16),
            h('span.addbtn__txt', null, 'Adicionar'),
          ),
      ),
    ),
  );
}

const MODE_ICON: Record<OrderMode, IconNode> = { delivery: BIKE, pickup: BAG, table: UTENSILS };

/** "Como você vai pedir?" (OrderModeCard, OrderMode.tsx). */
function orderCard({ menu, customer, account }: FirstData) {
  const modes = orderModes(menu);
  if (!modes.length) return null;
  const mode = orderMode(menu, customer);
  const s = menu.store;
  const place = deliveryPlace(menu, customer, account ?? null);
  const address = menu.restaurant.address;
  return h(
    'section.om',
    { 'aria-labelledby': 'om-title' },
    h('h2.om__title', { id: 'om-title' }, 'Como você vai pedir?'),
    h(
      'div.om__modes',
      { role: 'radiogroup', 'aria-label': 'Como você vai pedir' },
      modes.map((o) =>
        btn(
          'om__mode',
          { role: 'radio', 'aria-checked': String(mode === o.value), 'data-mode': o.value },
          h('span.om__mode-ic', { 'aria-hidden': true }, icon(MODE_ICON[o.value])),
          h('strong', null, o.label),
          h('small', null, o.hint),
          mode === o.value &&
            h('span.om__check', { 'aria-hidden': true }, icon(CHECK, 12, { stroke: 3 })),
        ),
      ),
    ),
    mode === 'delivery' &&
      btn(
        'om__where',
        { 'data-ok': place.ok || undefined },
        h('span.om__where-ic', { 'aria-hidden': true }, icon(place.ok ? PINNED : PIN, 20)),
        h(
          'span.om__where-text',
          null,
          h('small', null, place.title),
          h('strong', null, place.text),
          h(
            'span.om__where-fee',
            null,
            icon(CLOCK, 13),
            ` ${s.etaMin}–${s.etaMax} min · ${place.fee}`,
          ),
        ),
        place.ok
          ? h('span.om__ok', null, icon(CHECK, 14, { stroke: 3 }), ' Confirmado')
          : h('span.om__go', null, 'Confirmar ', icon(RIGHT, 16)),
      ),
    mode === 'pickup' &&
      h(
        'a.om__where',
        { 'data-ok': true },
        h('span.om__where-ic', { 'aria-hidden': true }, icon(STORE, 20)),
        h(
          'span.om__where-text',
          null,
          h('small', null, `Retire em · fica pronto em ${s.etaMin} min`),
          h('strong', null, address || menu.restaurant.name),
        ),
        address && h('span.om__go', null, 'Mapa ', icon(RIGHT, 16)),
      ),
  );
}

/** Mesa do QR Code (TableCard.tsx). */
function tableCard(menu: PublicMenu) {
  const table = menu.table!;
  const t = tableFacts(menu, table);
  const act = (href: string, node: IconNode, label: string, hint: string) =>
    h(
      'a.om__mode.tc__act',
      { href },
      h('span.om__mode-ic', { 'aria-hidden': true }, icon(node)),
      h('strong', null, label),
      h('small', null, hint),
    );
  return h(
    'section.om.tc',
    { 'aria-labelledby': 'tc-title' },
    h(
      'div.tc__head',
      null,
      h(
        'span.tc__badge',
        { 'aria-hidden': true },
        h('small', null, 'Mesa'),
        h('strong', null, table.label),
      ),
      h(
        'span.tc__text',
        null,
        h('strong', { id: 'tc-title' }, `Você está na Mesa ${table.label}`),
        h('small', null, t.line),
      ),
    ),
    h(
      'nav.om__modes',
      { 'aria-label': `Mesa ${table.label}` },
      act('/pedir/mesa', BELL, 'Garçom', 'Chamar agora'),
      act('/pedir/mesa/conta', t.pix ? QR : RECEIPT, 'Pagar', t.payHint),
      act('/pedir/pedidos', t.pickup ? STORE : PLATTER, 'Pedidos', t.ordersHint),
    ),
    t.sent &&
      h(
        'a.tc__sent',
        { href: '/pedir/pedidos' },
        icon(RECEIPT, 16),
        h('span', null, t.sent),
        h('b', null, 'Acompanhar ', icon(RIGHT, 15)),
      ),
  );
}

/* ------------------------------------------------------------------ Produto */

const GLASS = 'iconbtn.iconbtn--glass';

/** Foto, nome, preço, descrição e a primeira escolha do item (ProductScreen.tsx). */
function productScreen({ menu, favorites }: FirstData, p: PublicProduct) {
  const photos = [p.imageUrl, ...(p.photos ?? [])];
  const many = photos.length > 1;
  const price = itemPrice(p);
  const chosen = startOptionIds(p.optionGroups);
  // Por peso, a quantidade é o peso em kg (o primeiro tamanho ou 500 g), como na tela do app.
  const weight = p.soldByWeight ? weightRules(p.weightRules) : null;
  const qty = weight ? startGrams(weight) / 1000 : 1;
  const unit = toCents(p.price) + optionsTotalCents(p.optionGroups, Object.values(chosen).flat());
  const missing = p.optionGroups.find((g) => (chosen[g.id]?.length ?? 0) < g.minSelect);
  const rating = p.rating?.count && p.rating.average != null ? p.rating : null;
  return h(
    'article.pdp',
    null,
    h(
      'div.pdp__media',
      null,
      h(
        'div.pdp__hero',
        null,
        h(
          'div.pgal',
          { 'data-many': many },
          h(
            'div.pgal__track',
            { 'aria-label': many && `Fotos de ${p.name}` },
            photos.map((src, i) =>
              h(
                'div.pgal__slide',
                { 'aria-label': many && `Foto ${i + 1} de ${photos.length}` },
                btn(
                  'pgal__zoom',
                  {
                    disabled: !src,
                    'aria-label': `Ampliar foto${many ? ` ${i + 1}` : ''} de ${p.name}`,
                  },
                  photo(src, i === 0 ? p.name : `${p.name}, foto ${i + 1}`, {
                    eager: i === 0,
                    w: 'full',
                    whole: true,
                    sizes: '(max-width: 700px) 100vw, (max-width: 1200px) 50vw, 600px',
                  }),
                ),
              ),
            ),
          ),
          many &&
            h(
              'div.pgal__dots',
              { 'aria-hidden': true },
              photos.map((_, i) => h('span.pgal__dot', { 'data-on': i === 0 })),
            ),
        ),
      ),
      h(
        'div.pdp__topbar',
        null,
        btn(
          GLASS,
          { 'aria-label': 'Fechar' },
          icon(DOWN, 22, { cls: 'pdp__ic-sheet' }),
          icon(LEFT, 22, { cls: 'pdp__ic-page' }),
        ),
        h('span.pdp__topbar-space'),
        btn(GLASS, { 'aria-label': 'Compartilhar' }, icon(SHARE, 18)),
        heartButton(favorites.includes(p.id), GLASS),
      ),
    ),
    h(
      'div.pdp__panel',
      null,
      h('span.pdp__grip', { 'aria-hidden': true }),
      p.badge && h('span.badge-chip', null, p.badge),
      h(
        'div.pdp__head',
        null,
        h('h1', null, p.name),
        h(
          'strong',
          null,
          price.from && h('small.pdp__from', null, 'a partir de'),
          price.text,
          p.soldByWeight && h('small.pdp__per', null, '/kg'),
        ),
      ),
      rating &&
        h(
          'a.rchip',
          { href: '#avaliacoes' },
          icon(STAR, 14),
          h('strong', null, note(rating.average!)),
          h('span', null, `(${rating.count} ${rating.count === 1 ? 'avaliação' : 'avaliações'})`),
        ),
      p.description && h('p.pdp__desc', null, p.description),
      weight &&
        !weight.sizes.length &&
        h(
          'p.pdp__weight',
          null,
          icon(SCALE, 16),
          `Vendido por peso: escolha quanto quer embaixo, de ${shortGrams(weight.minG)} a ${shortGrams(weight.maxG)}. O preço é do quilo.`,
        ),
      // Encomenda, tamanhos e dica do peso chegam com o app (e o que vem embaixo deles também).
      !p.minNoticeHours &&
        !weight?.sizes.length &&
        !weight?.hint &&
        p.optionGroups.slice(0, 2).map((g) => optionGroup(g, chosen[g.id] ?? [])),
    ),
    h(
      'div.addbar',
      null,
      h(
        'div.addbar__inner',
        null,
        weight
          ? !weight.sizes.length &&
              stepper(
                formatGrams(startGrams(weight)),
                'Menos peso',
                'Mais peso',
                '.stepper--weight',
              )
          : stepper('1', 'Diminuir', 'Aumentar'),
        h(
          'button.cta.addbar__cta',
          { disabled: p.soldOut, 'data-pending': !!missing },
          p.soldOut
            ? 'Esgotado'
            : missing
              ? `Escolha ${missing.name.toLowerCase()}`
              : [
                  h('span', null, menu.store.isOpen ? 'Adicionar' : 'Adicionar (loja fechada)'),
                  h('span.addbar__price', null, formatBRL(multiplyCents(unit, qty))),
                ],
        ),
      ),
    ),
  );
}

const stepper = (value: string, less: string, more: string, cls = '') =>
  h(
    `div.stepper.stepper--md${cls}`,
    null,
    btn('', { 'aria-label': less }, icon(MINUS, 15)),
    h('span.stepper__n', null, value),
    btn('', { 'aria-label': more }, icon(PLUS, 15)),
  );

type Group = PublicProduct['optionGroups'][number];

function optionGroup(g: Group, chosen: string[]) {
  const single = g.maxSelect === 1;
  const repeat = !single && !!g.allowRepeat;
  const required = g.minSelect > 0;
  const done = required && chosen.length >= g.minSelect;
  const cards = g.options.some((o) => !!o.imageUrl);
  const extra = (o: Group['options'][number]) =>
    Number(o.priceDelta) > 0 && `+ ${brl(o.priceDelta)}`;
  return h(
    'section.og',
    { 'data-missing': required && !done },
    h(
      'div.og__head',
      null,
      h(
        'span.og__title',
        null,
        h('span.og__name-g', null, g.name),
        h('span.og__rule', null, groupRule(g)),
      ),
      required
        ? h(
            `span.og__tag.${done ? 'is-done' : 'is-req'}`,
            null,
            done ? [icon(CHECK, 12, { stroke: 3 }), ' Pronto'] : 'Obrigatório',
          )
        : !single && chosen.length
          ? h('span.og__tag.is-count', null, `${chosen.length}/${g.maxSelect}`)
          : h('span.og__tag.is-opt', null, 'Opcional'),
    ),
    asChips(g)
      ? h(
          'div.og__chips',
          { 'aria-label': g.name },
          g.options.map((o) =>
            btn(
              'og__chip',
              {
                role: 'radio',
                'aria-checked': String(chosen.includes(o.id)),
                disabled: !!o.stockOut,
              },
              o.name,
              o.stockOut ? h('small', null, 'Esgotado') : extra(o) && h('small', null, extra(o)),
            ),
          ),
        )
      : h(
          'div.og__list',
          { 'data-cards': cards },
          g.options.slice(0, 6).map((o) => {
            const count = chosen.filter((x) => x === o.id).length;
            const on = count > 0;
            const full = (!single && !on && chosen.length >= g.maxSelect) || (!!o.stockOut && !on);
            return h(
              repeat ? 'div.og__row.og__row--qty' : 'label.og__row',
              { 'data-on': on, 'data-full': full },
              o.imageUrl
                ? h('img.og__img', { alt: '', src: sizedMedia(o.imageUrl, 320), loading: 'lazy' })
                : cards && h('span.og__img.og__img--none', { 'aria-hidden': true }),
              h(
                'span.og__text',
                null,
                h('span.og__name', null, o.name),
                o.description && h('span.og__desc', null, o.description),
                (o.stockOut || extra(o)) &&
                  h('span.og__price', null, o.stockOut ? 'Esgotado' : extra(o)),
              ),
              repeat
                ? h(
                    'span.og__qty',
                    { 'aria-label': o.name },
                    btn('og__qbtn', { 'aria-label': `Mais ${o.name}` }, icon(PLUS, 18)),
                    h('span.og__qn', null, count),
                    btn(
                      'og__qbtn',
                      { 'aria-label': `Menos ${o.name}`, disabled: !count },
                      icon(MINUS, 18),
                    ),
                  )
                : single
                  ? h('span.og__radio', { 'aria-hidden': true })
                  : h(
                      'span.og__add',
                      { 'aria-hidden': true },
                      on ? icon(CHECK, 16, { stroke: 3 }) : icon(PLUS, 18),
                    ),
            );
          }),
        ),
  );
}
