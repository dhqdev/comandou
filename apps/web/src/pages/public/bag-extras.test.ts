import { describe, expect, it } from 'vitest';
import { bagExtras } from './bag-extras';
import { cardMark } from './menu-core';
import type { PublicMenu, PublicProduct } from './store';

const p = (id: string, name: string, more: Partial<PublicProduct> = {}) =>
  ({ id, name, price: '10.00', soldOut: false, optionGroups: [], ...more }) as PublicProduct;
const cat = (name: string, products: PublicProduct[]) =>
  ({ id: name, name, imageUrl: null, products }) as PublicMenu['categories'][number];

const menu = {
  popular: ['suco'],
  categories: [
    cat('Lanches', [p('x', 'X-Bacon'), p('combo', 'Combo com Coca')]),
    cat('Bebidas', [
      p('coca', 'Coca-Cola lata'),
      p('suco', 'Suco de laranja'),
      p('guarana', 'Guaraná', { soldOut: true }),
      p('chopp', 'Chopp 300 ml'),
    ]),
    cat('Sobremesas', [p('torta', 'Torta de limão'), p('bolo', 'Bolo', { minNoticeHours: 24 })]),
  ],
};

describe('Sugestão da sacola', () => {
  it('sem bebida: as bebidas da casa, a mais pedida na frente, sem álcool nem esgotado', () => {
    expect(bagExtras(menu, ['x'])).toEqual({ kind: 'drink', ids: ['suco', 'coca'] });
  });
  it('com bebida (até alcoólica): sobremesa, menos a que é só por encomenda', () => {
    expect(bagExtras(menu, ['x', 'coca'])).toEqual({ kind: 'dessert', ids: ['torta'] });
    expect(bagExtras(menu, ['x', 'chopp'])?.kind).toBe('dessert');
  });
  it('com as duas, ou sem nada para sugerir: nada', () => {
    expect(bagExtras(menu, ['coca', 'torta'])).toBeNull();
    expect(bagExtras({ popular: [], categories: [menu.categories[0]!] }, ['x'])).toBeNull();
  });
});

describe('Marca do cartão', () => {
  it('uma só: esgotado, senão a posição, senão o selo da loja', () => {
    expect(cardMark(p('a', 'A', { badge: 'Novo' }))).toBe('Novo');
    expect(cardMark(p('a', 'A', { badge: 'Novo' }), 1)).toBeNull();
    expect(cardMark(p('a', 'A', { badge: 'Novo', soldOut: true }), 1)).toBe('Esgotado');
  });
});
