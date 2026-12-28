import { describe, expect, it } from 'vitest';
import {
  chatOrderPath,
  isTableId,
  itemPriceText,
  lineChoices,
  mergeCarts,
  rememberPresence,
  rememberTable,
  storedPresence,
  storedTableId,
  syncCart,
  tableIdFromQr,
  tableServiceFee,
  type CartLine,
  type PublicProduct,
} from './store';

const burger: PublicProduct = {
  id: 'p1',
  name: 'X-Burger',
  description: null,
  price: '30.00',
  soldOut: false,
  imageUrl: '/api/v1/media/a',
  featured: false,
  badge: null,
  optionGroups: [
    {
      id: 'g1',
      name: 'Adicionais',
      minSelect: 0,
      maxSelect: 2,
      options: [{ id: 'o1', name: 'Bacon', priceDelta: '5.00' }],
    },
  ],
};

const line = (over: Partial<CartLine> = {}): CartLine => ({
  key: 'p1:o1',
  productId: 'p1',
  name: 'X-Burger',
  imageUrl: '/api/v1/media/a',
  unit: '35.00',
  optionIds: ['o1'],
  optionNames: ['Bacon'],
  quantity: 2,
  notes: '',
  ...over,
});

const find = (list: PublicProduct[]) => (id: string) => list.find((p) => p.id === id);

describe('syncCart', () => {
  it('devolve a mesma lista quando nada mudou', () => {
    const cart = [line()];
    expect(syncCart(cart, find([burger]))).toBe(cart);
  });

  it('atualiza preço, nome e foto com o cardápio atual', () => {
    const next = syncCart(
      [line()],
      find([{ ...burger, name: 'X-Bacon', price: '32.50', imageUrl: '/api/v1/media/b' }]),
    );
    expect(next[0]).toMatchObject({
      unit: '37.50',
      name: 'X-Bacon',
      imageUrl: '/api/v1/media/b',
      quantity: 2,
    });
  });

  it('tira o que saiu do cardápio ou cuja opção sumiu', () => {
    expect(syncCart([line()], find([]))).toEqual([]);
    expect(syncCart([line()], find([{ ...burger, optionGroups: [] }]))).toEqual([]);
  });
});

describe('escolha obrigatória que mudou depois', () => {
  const doneness = {
    id: 'g2',
    name: 'Ponto da carne',
    minSelect: 1,
    maxSelect: 1,
    options: [
      { id: 'o2', name: 'Mal passado', priceDelta: '0.00' },
      { id: 'o3', name: 'Ao ponto', priceDelta: '0.00' },
    ],
  };
  const changed = { ...burger, optionGroups: [...burger.optionGroups, doneness] };

  it('o item fica na sacola e diz o que falta escolher', () => {
    const cart = [line()];
    expect(syncCart(cart, find([changed]))).toBe(cart);
    expect(lineChoices(cart[0]!, changed).map((g) => g.name)).toEqual(['Ponto da carne']);
  });
  it('com a escolha feita não falta nada; item que saiu do cardápio também não acusa', () => {
    expect(lineChoices(line({ optionIds: ['o1', 'o3'] }), changed)).toEqual([]);
    expect(lineChoices(line(), undefined)).toEqual([]);
  });
});

describe('preço nos cartões', () => {
  it('item com preço só nas opções diz "a partir de" em vez de R$ 0,00', () => {
    const pizza: PublicProduct = {
      ...burger,
      price: '0.00',
      optionGroups: [
        {
          id: 't',
          name: 'Tamanho',
          minSelect: 1,
          maxSelect: 1,
          options: [
            { id: 'p', name: 'Pequena', priceDelta: '39.90' },
            { id: 'g', name: 'Grande', priceDelta: '59.90' },
          ],
        },
      ],
    };
    expect(itemPriceText(pizza)).toMatch(/^a partir de R\$\s39,90$/);
    expect(itemPriceText(burger)).toMatch(/^R\$\s30,00$/);
  });
});

describe('mergeCarts', () => {
  it('junta a sacola do aparelho com a da conta sem perder nada', () => {
    // O mesmo item salvo deste aparelho antes não dobra: fica a maior quantidade.
    const local = [line({ quantity: 1 }), line({ key: 'p1:', optionIds: [], quantity: 3 })];
    const saved = [
      line({ quantity: 2 }),
      line({ key: 'p2:', productId: 'p2', optionIds: [], quantity: 1 }),
    ];
    expect(mergeCarts(local, saved).map((l) => [l.key, l.quantity])).toEqual([
      ['p1:o1', 2],
      ['p2:', 1],
      ['p1:', 3],
    ]);
  });

  it('ignora linhas estranhas vindas da conta', () => {
    expect(mergeCarts([line()], [null, { key: 'x' }, 'a'])).toEqual([line()]);
  });
});

describe('Mesa do QR Code no cardápio', () => {
  const ID = '0b6c1d2e-3f40-4a51-8b62-7c83d94e05f6';

  it('fica lembrada na aba por algumas horas e some depois', () => {
    const now = Date.parse('2026-11-09T12:00:00Z');
    rememberTable(ID, now);
    expect(storedTableId(now + 60_000)).toBe(ID);
    expect(storedTableId(now + 7 * 3_600_000)).toBeNull();
    rememberTable(null);
    expect(storedTableId(now)).toBeNull();
  });

  it('só aceita id de mesa de verdade', () => {
    expect(isTableId(ID)).toBe(true);
    expect(isTableId('mesa-5')).toBe(false);
    expect(isTableId(null)).toBe(false);
    sessionStorage.setItem('cm-store-table', JSON.stringify({ id: 'x', at: Date.now() }));
    expect(storedTableId()).toBeNull();
  });

  it('taxa de serviço igual à da comanda (arredonda no centavo)', () => {
    expect(tableServiceFee(5180, '10.00')).toBe(518);
    expect(tableServiceFee(2590, '10.00')).toBe(259);
    expect(tableServiceFee(999, '12.50')).toBe(125);
    expect(tableServiceFee(5180, null)).toBe(0);
    expect(tableServiceFee(0, '10.00')).toBe(0);
  });
});

describe('localização confirmada na mesa', () => {
  const ID = '0b6f8c2e-5d7a-4b8e-9f1a-2c3d4e5f6a7b';
  const OTHER = '1c7a9d3f-6e8b-4c9f-8a2b-3d4e5f6a7b8c';
  it('vale para a mesma mesa por 4 horas', () => {
    const now = Date.now();
    rememberPresence(ID, { lat: -23.55, lng: -46.63, accuracy: 20 }, now);
    expect(storedPresence(ID, now + 60_000)).toEqual({ lat: -23.55, lng: -46.63, accuracy: 20 });
    expect(storedPresence(OTHER, now)).toBeNull();
    expect(storedPresence(ID, now + 5 * 3_600_000)).toBeNull();
    rememberPresence(ID, null);
    expect(storedPresence(ID, now)).toBeNull();
  });
});

describe('QR Code da mesa lido pela câmera do cardápio', () => {
  const id = '3f0c2a5e-8b1d-4c6e-9a7f-0123456789ab';
  it('aceita o link da mesa deste restaurante', () => {
    expect(tableIdFromQr(`https://loja.comandou.app/mesa/${id}`, 'loja.comandou.app')).toBe(id);
    expect(tableIdFromQr(`https://loja.comandou.app/pedir?mesa=${id}`, 'loja.comandou.app')).toBe(
      id,
    );
    expect(tableIdFromQr(`/mesa/${id.toUpperCase()}`, 'loja.comandou.app')).toBe(id);
  });
  it('recusa outro restaurante e texto que não é mesa', () => {
    expect(tableIdFromQr(`https://outra.comandou.app/mesa/${id}`, 'loja.comandou.app')).toBeNull();
    expect(tableIdFromQr('https://loja.comandou.app/pedir', 'loja.comandou.app')).toBeNull();
    expect(tableIdFromQr('Mesa 4', 'loja.comandou.app')).toBeNull();
    expect(tableIdFromQr(`/mesa/${id}x`, 'loja.comandou.app')).toBeNull();
  });
});

describe('Pedido citado na conversa com a loja', () => {
  const mine = [
    { id: 'aaaaaaaa-0000-4000-8000-000000000001', number: 41 },
    { id: 'aaaaaaaa-0000-4000-8000-000000000002', number: 52 },
  ];
  const here = [{ number: 77, token: 'tk_abc' }];
  it('abre o pedido da conta pelo número', () => {
    expect(chatOrderPath(52, mine, here)).toBe(
      '/pedir/pedidos/aaaaaaaa-0000-4000-8000-000000000002',
    );
  });
  it('sem o pedido na conta, usa o link guardado no aparelho', () => {
    expect(chatOrderPath(77, mine, here)).toBe('/pedido/tk_abc');
    expect(chatOrderPath(77, null, here)).toBe('/pedido/tk_abc');
  });
  it('pedido que não está em nenhum dos dois leva à aba Pedidos', () => {
    expect(chatOrderPath(99, mine, here)).toBe('/pedir/pedidos');
    expect(chatOrderPath(99, null, [])).toBe('/pedir/pedidos');
  });
});
