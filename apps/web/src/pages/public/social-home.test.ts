import { describe, expect, it } from 'vitest';
import {
  bannersFor,
  greeting,
  homeModes,
  isMenuPath,
  menuPathOf,
  socialHomeOn,
  startMode,
} from './social-home';
import type { PublicBanner, PublicMenu } from './store';

const menu = (socialHome: boolean, table = false) =>
  ({
    appearance: { socialHome },
    table: table ? { id: 't', label: '1' } : null,
  }) as unknown as Pick<PublicMenu, 'appearance' | 'table'>;

const store = (s: Partial<PublicMenu['store']>) =>
  ({
    store: { tables: false, acceptsDelivery: false, acceptsPickup: false, ...s },
  }) as unknown as Pick<PublicMenu, 'store'>;

const banner = (id: string, audience?: PublicBanner['audience']) =>
  ({ id, audience }) as unknown as PublicBanner;

describe('Início no estilo de app', () => {
  it('vale só no cardápio online com a opção ligada', () => {
    expect(socialHomeOn(menu(true))).toBe(true);
    expect(socialHomeOn(menu(false))).toBe(false);
    expect(socialHomeOn(menu(true, true))).toBe(false);
  });

  it('o cardápio muda de endereço só com o Início novo', () => {
    expect(menuPathOf(menu(true))).toBe('/pedir/cardapio');
    expect(menuPathOf(menu(false))).toBe('/pedir');
    expect(menuPathOf(menu(true, true))).toBe('/pedir');
    expect(isMenuPath('/pedir/cardapio', true)).toBe(true);
    expect(isMenuPath('/pedir', true)).toBe(false);
    expect(isMenuPath('/pedir/', false)).toBe(true);
    expect(isMenuPath('/pedir/cardapio', false)).toBe(false);
  });

  it('Salão com mesas ou reservas, Delivery com entrega ou retirada', () => {
    expect(
      homeModes(store({ tables: true, acceptsDelivery: true }), { reservations: false }),
    ).toEqual(['salao', 'delivery']);
    expect(homeModes(store({ acceptsPickup: true }), { reservations: true })).toEqual([
      'salao',
      'delivery',
    ]);
    expect(homeModes(store({ acceptsDelivery: true }), { reservations: false })).toEqual([
      'delivery',
    ]);
    expect(homeModes(store({ tables: true }), { reservations: false })).toEqual(['salao']);
  });

  it('abre no jeito escolhido antes, senão no Delivery', () => {
    expect(startMode(['salao', 'delivery'], 'salao')).toBe('salao');
    expect(startMode(['salao', 'delivery'], null)).toBe('delivery');
    expect(startMode(['salao'], 'delivery')).toBe('salao');
    expect(startMode(['delivery'], 'xyz')).toBe('delivery');
  });

  it('banners de todos aparecem nos dois jeitos', () => {
    const list = [banner('a'), banner('b', 'all'), banner('c', 'salao'), banner('d', 'delivery')];
    expect(bannersFor(list, 'salao').map((b) => b.id)).toEqual(['a', 'b', 'c']);
    expect(bannersFor(list, 'delivery').map((b) => b.id)).toEqual(['a', 'b', 'd']);
  });

  it('saudação pela hora', () => {
    expect(greeting(7)).toBe('Bom dia');
    expect(greeting(12)).toBe('Boa tarde');
    expect(greeting(19)).toBe('Boa noite');
    expect(greeting(2)).toBe('Boa noite');
  });
});
