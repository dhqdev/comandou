import { formatBRL, startingPrice, type StoreRules } from '@comandou/shared';
import type { MenuGroup } from '../../lib/types';
import type { PublicMenu, PublicProduct } from './store';

/**
 * O que dá para saber do cardápio sem React: a ordem das seções, a foto de cada uma, quais itens
 * viram post, o preço que aparece e se a foto cabe no quadro. As telas e a primeira tela da
 * abertura (`src/boot/first-menu.ts`, que pinta antes de o app chegar) usam estas mesmas regras,
 * então as duas mostram sempre a mesma coisa. Nada aqui pode importar React nem CSS.
 */

/** Uma seção do cardápio: categoria da loja ou as especiais (Destaques, Mais pedidos). */
export interface Section {
  id: string;
  name: string;
  imageUrl: string | null;
  products: PublicProduct[];
}

/**
 * Seções na ordem do cardápio: Destaques e Mais pedidos primeiro (quando houver), depois as
 * categorias com produto. As especiais usam a foto de um produto delas, uma diferente de cada.
 */
export function buildSections(menu: PublicMenu): Section[] {
  const all = menu.categories.flatMap((c) => c.products);
  const byId = new Map(all.map((p) => [p.id, p]));
  const featured = all.filter((p) => p.featured);
  const popular = menu.popular.map((id) => byId.get(id)).filter(Boolean) as PublicProduct[];
  const used = new Set(
    menu.categories
      .map((c) => c.imageUrl ?? c.products.find((p) => p.imageUrl)?.imageUrl)
      .filter(Boolean) as string[],
  );
  const cover = (list: PublicProduct[]) => {
    const withPhoto = list.filter((p) => p.imageUrl);
    const pick = withPhoto.find((p) => !used.has(p.imageUrl!)) ?? withPhoto[0];
    if (pick) used.add(pick.imageUrl!);
    return pick?.imageUrl ?? null;
  };
  return [
    ...(featured.length
      ? [
          {
            id: '__featured',
            name: menu.appearance.featuredTitle || 'Destaques',
            imageUrl: cover(featured),
            products: featured,
          },
        ]
      : []),
    ...(popular.length > 2
      ? [{ id: '__popular', name: 'Mais pedidos', imageUrl: cover(popular), products: popular }]
      : []),
    ...menu.categories.filter((c) => c.products.length > 0),
  ];
}

/** Foto da seção: a da categoria ou a do primeiro produto com foto. */
export const sectionPhoto = (s: Section) =>
  s.imageUrl ?? s.products.find((p) => p.imageUrl)?.imageUrl ?? null;

/**
 * A marca do cartão, uma só: Esgotado ou o selo que a loja deu ("Novo", "Mais pedido"). Em Mais
 * pedidos a posição já está na foto, então o selo da loja não entra junto.
 */
export const cardMark = (p: Pick<PublicProduct, 'soldOut' | 'badge'>, rank?: number) =>
  p.soldOut ? 'Esgotado' : rank ? null : p.badge;

/* ------------------------------------------------------------------ bolinhas do Início */

const SEEN_KEY = 'cm-sf-stories-seen';
/** Categorias que o cliente já abriu no Assistir (as últimas 60, neste aparelho). */
export function seenStories(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(SEEN_KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string').slice(-60) : [];
  } catch {
    return [];
  }
}
/** Categoria aberta no Assistir: a bolinha fica com o anel cinza (já vista), como nos stories. */
export function markStorySeen(id: string) {
  try {
    const list = seenStories().filter((x) => x !== id);
    localStorage.setItem(SEEN_KEY, JSON.stringify([...list, id].slice(-60)));
  } catch {
    // Sem armazenamento: só não lembra.
  }
}
/** As não vistas primeiro (na ordem do cardápio), as já vistas depois. */
export function storyOrder(menu: PublicMenu, seen: Set<string>): Section[] {
  const all = buildSections(menu).filter((c) => !c.id.startsWith('__'));
  return [...all.filter((x) => !seen.has(x.id)), ...all.filter((x) => seen.has(x.id))];
}

/* ------------------------------------------------------------------ itens como posts */

export interface MenuPost {
  p: PublicProduct;
  category: string;
  categoryId: string;
}

/**
 * Itens com foto, sem repetir: os destaques e os mais pedidos primeiro e depois um de cada
 * categoria por vez (o feed não fica com cinco hambúrgueres seguidos).
 */
export function menuPosts(menu: PublicMenu): MenuPost[] {
  const sections = buildSections(menu);
  const catOf = new Map<string, { id: string; name: string }>();
  for (const c of menu.categories)
    for (const p of c.products) catOf.set(p.id, { id: c.id, name: c.name });
  const used = new Set<string>();
  const out: MenuPost[] = [];
  const push = (p: PublicProduct) => {
    if (used.has(p.id) || !p.imageUrl) return;
    const c = catOf.get(p.id);
    if (!c) return;
    used.add(p.id);
    out.push({ p, category: c.name, categoryId: c.id });
  };
  for (const s of sections.filter((x) => x.id.startsWith('__'))) s.products.forEach(push);
  const queues = sections.filter((x) => !x.id.startsWith('__')).map((s) => [...s.products]);
  while (queues.some((q) => q.length)) for (const q of queues) if (q.length) push(q.shift()!);
  return out;
}

/* ------------------------------------------------------------------ preço e foto */

/** Preço do item no cardápio: o menor possível, com `from` quando depende da escolha. */
export function itemPrice(p: PublicProduct) {
  const { cents, from } = startingPrice(p);
  return { cents, from, text: formatBRL(cents) };
}

/** O mesmo preço numa frase só ("a partir de R$ 39,90"). */
export const itemPriceText = (p: PublicProduct) => {
  const { from, text } = itemPrice(p);
  return from ? `a partir de ${text}` : text;
};

/**
 * A foto foge muito do formato do quadro (lanche deitado num quadro em pé 4:5)? Mais de 1,3× já
 * cortava metade do prato no celular: aí ela aparece inteira, com o fundo desfocado dela mesma.
 */
export function photoOffShape(imgW: number, imgH: number, boxW: number, boxH: number): boolean {
  if (!imgW || !imgH || !boxW || !boxH) return false;
  const r = imgW / imgH / (boxW / boxH);
  return r > 1.3 || r < 1 / 1.3;
}

/* ------------------------------------------------------------------ opções do item */

/** Produto sem escolha obrigatória pode ir direto para a sacola pelo "+" (por peso abre o item). */
export const quickAddable = (p: PublicProduct) =>
  !p.soldOut && !p.soldByWeight && p.optionGroups.every((g) => g.minSelect === 0);

/** Grupo de escolha única e curto vira "pílulas" (Pequeno · Médio · Grande), se não tiver foto. */
export const asChips = (g: MenuGroup) =>
  g.maxSelect === 1 &&
  g.options.length <= 4 &&
  g.options.every((o) => o.name.length <= 16 && !o.imageUrl && !o.description);

/**
 * Linha embaixo do nome do grupo: quantas opções a pessoa pode (ou precisa) escolher, como
 * "Escolha de 1 até 3 opções". Grupo que deixa repetir avisa ("pode repetir").
 */
export function groupRule(g: Pick<MenuGroup, 'minSelect' | 'maxSelect' | 'allowRepeat'>) {
  const { minSelect: min, maxSelect: max } = g;
  const n = (k: number) => `${k} ${k === 1 ? 'opção' : 'opções'}`;
  const repeat = g.allowRepeat && max > 1 ? ' · pode repetir' : '';
  if (max === 1) return 'Escolha 1 opção';
  if (min > 0 && min === max) return `Escolha ${n(min)}${repeat}`;
  if (min > 0) return `Escolha de ${min} até ${n(max)}${repeat}`;
  return `Escolha até ${n(max)}${repeat}`;
}

/* ------------------------------------------------------------------ abas de baixo */

export interface NavTab {
  id: 'home' | 'orders' | 'table' | 'menu' | 'points' | 'waiter' | 'favorites' | 'chat' | 'me';
  to: string;
  label: string;
  badge: number;
  end?: boolean;
  /** Botão redondo do meio (o Cardápio). */
  center?: boolean;
}

/** Quantas abas cabem embaixo (celular) e na barra do topo (tablet). */
const MAX_TABS = 5;

/**
 * Abas do cardápio: embaixo no celular, no topo no tablet e no menu lateral no notebook. Cada
 * cardápio só mostra as que as regras dele deixam (store-rules.ts). São as mesmas na mesa e
 * online (0.314): Início, Pedidos (na mesa, "Minha mesa"), o Cardápio no meio, a quarta (Garçom
 * na mesa; Pontos ou Favoritos online) e Você. Favoritos e Conversa que não couberem (`fit`)
 * moram nos quadrados da conta; sem a aba da conta, entram enquanto couber.
 */
export function navTabs(
  menu: Pick<PublicMenu, 'loyalty'>,
  rules: StoreRules,
  o: { name?: string; unread?: number; fit?: boolean } = {},
): NavTab[] {
  const atTable = rules.mode === 'table';
  // Pontos pedem a conta do cliente (o saldo é de quem entrou).
  const points: NavTab | null =
    rules.loyalty && rules.accountTab && menu.loyalty
      ? {
          id: 'points',
          to: '/pedir/fidelidade',
          label: menu.loyalty.mode === 'stamps' ? 'Carimbos' : 'Pontos',
          badge: 0,
        }
      : null;
  const waiter: NavTab | null = rules.tableService
    ? { id: 'waiter', to: '/pedir/mesa', label: 'Garçom', badge: 0 }
    : null;
  const favorites: NavTab | null = rules.favorites
    ? { id: 'favorites', to: '/pedir/favoritos', label: 'Favoritos', badge: 0 }
    : null;
  const chat: NavTab | null = rules.chat
    ? { id: 'chat', to: '/pedir/conversa', label: 'Conversa', badge: o.unread ?? 0 }
    : null;
  const fourth = waiter ?? points ?? favorites;
  const main: NavTab[] = [
    { id: 'home', to: '/pedir', label: 'Início', end: true, badge: 0 },
    {
      id: atTable ? 'table' : 'orders',
      to: '/pedir/pedidos',
      label: atTable ? 'Minha mesa' : 'Pedidos',
      badge: 0,
    },
    { id: 'menu', to: '/pedir/cardapio', label: 'Cardápio', badge: 0, center: true },
  ];
  if (fourth) main.push(fourth);
  const rest = [points, favorites, chat].filter((t): t is NavTab => !!t && t !== fourth);
  const shown = !o.fit ? rest : rules.accountTab ? [] : rest.slice(0, MAX_TABS - main.length);
  const unread = rest.filter((t) => !shown.includes(t)).reduce((n, t) => n + t.badge, 0);
  return [
    ...main,
    ...shown,
    ...(rules.accountTab
      ? [{ id: 'me' as const, to: '/pedir/conta', label: o.name || 'Você', badge: unread }]
      : []),
  ];
}

/** Telas com barra própria embaixo (adicionar, finalizar…): as abas saem da frente. */
export const hidesTabs = (pathname: string) =>
  /^\/pedir\/(produto|sacola|reservar|conversa|post|assistir|publicar|conta\/enderecos\/)/.test(
    pathname,
  );
