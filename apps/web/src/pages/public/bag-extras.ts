import { foodGlyph } from './food-glyph';
import type { PublicMenu, PublicProduct } from './store';

/**
 * O que falta na sacola (0.390): sem bebida, sugere as bebidas da casa; com bebida e sem
 * sobremesa, as sobremesas. Vem do nome do item ou da categoria (food-glyph.ts), então vale para
 * qualquer cardápio sem o restaurante cadastrar nada. Bebida alcoólica não é sugerida.
 */
const DRINK = new Set(['🥤', '🧃', '🧋', '☕']);
const ALCOHOL = new Set(['🍺', '🍷', '🍹', '🥃']);
const DESSERT = new Set(['🍰', '🍫', '🍧', '🍦']);

export interface BagExtras {
  kind: 'drink' | 'dessert';
  ids: string[];
}

type Kind = 'drink' | 'alcohol' | 'dessert' | null;
const kindOf = (glyph: string | null): Kind =>
  !glyph
    ? null
    : DRINK.has(glyph)
      ? 'drink'
      : ALCOHOL.has(glyph)
        ? 'alcohol'
        : DESSERT.has(glyph)
          ? 'dessert'
          : null;

const MAX = 8;

export function bagExtras(
  menu: Pick<PublicMenu, 'categories' | 'popular'>,
  inBag: readonly string[],
): BagExtras | null {
  const list: { p: PublicProduct; kind: Kind }[] = [];
  const seen = new Set<string>();
  for (const c of menu.categories) {
    const cat = kindOf(foodGlyph(c.name));
    for (const p of c.products) {
      if (seen.has(p.id)) continue;
      seen.add(p.id);
      const own = kindOf(foodGlyph(p.name));
      // Categoria de bebida ou sobremesa manda ("Torta de limão" em Sobremesas, "Long neck" em
      // Cervejas); fora delas vale o nome, que em "Combo com Coca" já diz combo.
      list.push({ p, kind: own === 'alcohol' ? own : (cat ?? own) });
    }
  }
  const bag = new Set(inBag);
  const has = (kinds: Kind[]) => list.some((x) => bag.has(x.p.id) && kinds.includes(x.kind));
  const rank = new Map(menu.popular.map((id, i) => [id, i]));
  const pick = (kind: Kind) =>
    list
      .filter((x) => x.kind === kind && !x.p.soldOut && !bag.has(x.p.id) && !x.p.minNoticeHours)
      .map((x, i) => ({ id: x.p.id, order: rank.get(x.p.id) ?? 1000 + i }))
      .sort((a, b) => a.order - b.order)
      .slice(0, MAX)
      .map((x) => x.id);
  if (!has(['drink', 'alcohol'])) {
    const ids = pick('drink');
    if (ids.length) return { kind: 'drink', ids };
  }
  if (!has(['dessert'])) {
    const ids = pick('dessert');
    if (ids.length) return { kind: 'dessert', ids };
  }
  return null;
}
