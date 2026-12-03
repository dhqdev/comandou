import { describe, expect, it } from 'vitest';
import { bannersFor, greeting, homeModes, isMenuPath, menuPathOf, startMode } from './social-home';
import type { PublicBanner, PublicMenu } from './store';

const menu = (table = false) =>
  ({
    table: table ? { id: 't', label: '1' } : null,
  }) as unknown as Pick<PublicMenu, 'table'>;

const store = (s: Partial<PublicMenu['store']>) =>
  ({
    store: { tables: false, acceptsDelivery: false, acceptsPickup: false, ...s },
  }) as unknown as Pick<PublicMenu, 'store'>;

const banner = (id: string, audience?: PublicBanner['audience']) =>
  ({ id, audience }) as unknown as PublicBanner;

describe('Início no estilo de app', () => {
  it('o cardápio mora em /pedir/cardapio, online e na mesa (0.314)', () => {
    expect(menuPathOf(menu())).toBe('/pedir/cardapio');
    expect(menuPathOf(menu(true))).toBe('/pedir/cardapio');
    expect(isMenuPath('/pedir/cardapio')).toBe(true);
    expect(isMenuPath('/pedir')).toBe(false);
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
