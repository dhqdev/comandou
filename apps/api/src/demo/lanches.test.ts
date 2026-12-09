import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FUMACA } from './fumaca';
import { BENDITO, LANDING_DEMO_SLUG } from './lanches';

const manifest = JSON.parse(
  readFileSync(join(BENDITO.imagesDir, 'manifest.json'), 'utf8'),
) as Record<string, unknown>;

describe('Bendito Lanche (demonstração da landing)', () => {
  it('tem foto para cada item, categoria, banner, galeria, opção e post', () => {
    const used = new Set<string>(['logo', 'capa']);
    for (const p of BENDITO.products) used.add(p.image);
    for (const c of BENDITO.categories) used.add(c.image);
    for (const b of BENDITO.banners) used.add(b.image);
    for (const g of BENDITO.optionGroups)
      for (const i of Object.values(g.images ?? {})) used.add(i);
    for (const list of Object.values(BENDITO.extras!.gallery ?? {}))
      for (const i of list) used.add(i);
    for (const post of BENDITO.extras!.chat.posts) if (post[4]) used.add(post[4]);
    for (const name of used) expect(manifest, name).toHaveProperty(name);
  });

  it('cada ficha técnica e opção usa um insumo que existe', () => {
    const stock = new Set(Object.keys(BENDITO.stockItems));
    for (const p of BENDITO.products)
      for (const k of Object.keys(p.recipe ?? {}))
        expect(stock.has(k), `${p.key}: ${k}`).toBe(true);
    for (const g of BENDITO.optionGroups)
      for (const [, , item] of g.options) if (item) expect(stock.has(item), item).toBe(true);
    for (const k of Object.keys(BENDITO.stockCategory)) expect(stock.has(k), k).toBe(true);
    for (const k of BENDITO.lowStock) expect(stock.has(k), k).toBe(true);
  });

  it('chaves que o resto do catálogo cita existem', () => {
    const products = new Set(BENDITO.products.map((p) => p.key));
    const categories = new Set(BENDITO.categories.map((c) => c.key));
    expect(products.size).toBe(BENDITO.products.length);
    for (const p of BENDITO.products) expect(categories.has(p.category), p.key).toBe(true);
    for (const b of BENDITO.banners) {
      if ('product' in b) expect(products.has(b.product as string)).toBe(true);
      if ('category' in b) expect(categories.has(b.category as string)).toBe(true);
    }
    for (const k of Object.keys(BENDITO.extras!.gallery ?? {}))
      expect(products.has(k), k).toBe(true);
    for (const k of BENDITO.extras!.deliveryMenu.exclude) expect(products.has(k), k).toBe(true);
    for (const [, , what] of BENDITO.extras!.loyalty.rewards)
      if (!/^\d+$/.test(what)) expect(products.has(what), what).toBe(true);
  });

  it('não fala da Fumaça e não usa o endereço dela', () => {
    expect(LANDING_DEMO_SLUG).not.toBe('fumaca');
    expect(JSON.stringify(BENDITO)).not.toMatch(/fuma[cç]a/i);
    expect(BENDITO.imagesDir).not.toBe(FUMACA.imagesDir);
    expect(BENDITO.platform!.document).not.toBe(FUMACA.platform!.document);
  });
});
