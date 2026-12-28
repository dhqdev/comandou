import { beforeEach, describe, expect, it } from 'vitest';
import { deliveryPlace, orderMode, orderModes, tableFacts } from './order-rules';
import {
  type AccountState,
  EMPTY_CUSTOMER,
  type PublicMenu,
  type PublicTable,
  type SavedAddress,
} from './store';

const store = (over: Partial<PublicMenu['store']> = {}) =>
  ({
    store: {
      isOpen: true,
      acceptsDelivery: true,
      acceptsPickup: true,
      deliveryFee: '7.00',
      minOrder: '0.00',
      etaMin: 30,
      etaMax: 45,
      tables: true,
      ...over,
    },
    pix: null,
    onlinePay: null,
  }) as unknown as PublicMenu;
const values = (m: PublicMenu) => orderModes(m).map((o) => o.value);

beforeEach(() => localStorage.clear());

describe('orderModes', () => {
  it('mostra só o que a loja aceita agora', () => {
    expect(values(store())).toEqual(['delivery', 'pickup', 'table']);
    expect(values(store({ acceptsDelivery: false }))).toEqual(['pickup', 'table']);
    // Loja fechada: ninguém pede da mesa.
    expect(values(store({ isOpen: false }))).toEqual(['delivery', 'pickup']);
    expect(orderModes(store())[0]!.hint).toBe('30–45 min');
  });
});

describe('orderMode', () => {
  it('segue a última escolha enquanto a loja aceita', () => {
    const pickup = { ...EMPTY_CUSTOMER, channel: 'pickup' as const };
    expect(orderMode(store(), EMPTY_CUSTOMER)).toBe('delivery');
    expect(orderMode(store(), pickup)).toBe('pickup');
    expect(orderMode(store({ acceptsPickup: false }), pickup)).toBe('delivery');
    expect(orderMode(store({ acceptsDelivery: false, acceptsPickup: false }), pickup)).toBe(
      'table',
    );
  });
});

describe('deliveryPlace', () => {
  const address = (id: string, over: Partial<SavedAddress> = {}) =>
    ({
      id,
      street: `Rua ${id}`,
      number: '10',
      district: 'Centro',
      isDefault: false,
      ...over,
    }) as SavedAddress;
  const account = (...addresses: SavedAddress[]) =>
    ({ customer: { id: 'c' }, addresses }) as unknown as AccountState;

  it('sem endereço, pergunta e já diz a taxa', () => {
    expect(deliveryPlace(store(), EMPTY_CUSTOMER, null)).toMatchObject({
      home: null,
      title: 'Onde vamos entregar?',
      fee: 'Entrega R$\u00a07,00',
      ok: false,
    });
    expect(deliveryPlace(store({ deliveryFee: '0.00' }), EMPTY_CUSTOMER, null).fee).toBe(
      'Entrega grátis',
    );
    expect(deliveryPlace(store({ deliveryZones: true }), EMPTY_CUSTOMER, null).fee).toBe(
      'Taxa pelo bairro',
    );
  });

  it('vale o endereço padrão da conta; sem ponto no mapa, pede para confirmar', () => {
    const a = address('A');
    const b = address('B', { isDefault: true, lat: '-21.1', lng: '-47.8' });
    const place = deliveryPlace(store(), EMPTY_CUSTOMER, account(a, b));
    expect(place).toMatchObject({ home: b, ok: true });
    expect(place.title).toContain('local confirmado');
    expect(deliveryPlace(store(), EMPTY_CUSTOMER, account(a))).toMatchObject({
      home: a,
      ok: false,
      title: 'Entregar em · confirme no mapa',
    });
  });
});

describe('tableFacts', () => {
  const table = { id: 't1', label: '7', serviceFeePercent: '10.00' } as PublicTable;
  it('diz como funciona nesta mesa', () => {
    expect(tableFacts(store(), table)).toMatchObject({
      line: 'Peça por aqui e a gente leva até a mesa. Serviço de 10%.',
      payHint: 'Ver o total',
      ordersHint: 'Nada ainda',
      sent: null,
    });
    expect(tableFacts(store({ isOpen: false }), table).line).toContain('Chame o garçom');
    expect(
      tableFacts({ ...store(), onlinePay: {} } as PublicMenu, { ...table, selfPickup: true }),
    ).toMatchObject({ pickup: true, pix: true, payHint: 'Pix ou cartão' });
  });
});
