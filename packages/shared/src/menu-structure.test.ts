import { describe, expect, it } from 'vitest';
import {
  fiscalGuess,
  ingredientsOf,
  planMenuStructure,
  type StructureItem,
} from './menu-structure';

/** O cardápio da Dogueria do Chris, como a IA lê (o caso que o David mandou). */
const DOGUERIA: [string, string, string][] = [
  ['Kids', 'Pão, salsicha, maionese, catchup, mostarda, purê e batata palha', '15.00'],
  [
    'Tradicional',
    'Pão, salsicha, maionese, catchup, mostarda, milho, vinagrete, purê e batata palha',
    '19.00',
  ],
  [
    'Da Casa',
    'Pão, salsicha, maionese, catchup, mostarda, milho, vinagrete, purê e cebola paispy',
    '25.00',
  ],
  [
    'Bacon',
    'Pão, salsicha, maionese, catchup, mostarda, milho, vinagrete, bacon, purê e batata palha',
    '23.00',
  ],
  [
    'Bacon com Catupiry',
    'Pão, salsicha, maionese, catchup, mostarda, milho, vinagrete, bacon, catupiry, purê e batata palha',
    '27.00',
  ],
  [
    'Frango',
    'Pão, salsicha, catchup, mostarda, maionese, milho, vinagrete, frango, purê e batata palha',
    '27.00',
  ],
  [
    'Vega Dog',
    'Pão, salsicha vegana, catchup, mostarda, maionese, milho, vinagrete, purê e batata palha',
    '27.00',
  ],
  [
    'Bronco Dog',
    'Pão, salsicha, catchup, mostarda, maionese, milho, vinagrete, carne bovina desfiada levemente apimentada, purê e batata palha',
    '32.00',
  ],
];

const items = (cat: string, list: [string, string, string][]): StructureItem[] =>
  list.map(([name, description, price], i) => ({
    key: `${cat}${i}`,
    category: cat,
    name,
    description,
    price,
  }));

describe('planMenuStructure', () => {
  it('monta família, retirar ingredientes e fiscal da Dogueria', () => {
    const s = planMenuStructure(items('Hot Dogs', DOGUERIA));
    expect(new Set(Object.values(s.families))).toEqual(new Set(['Hot dogs']));
    expect(s.asOptions).toEqual([]);
    const rm = s.groups.find((g) => g.kind === 'remove')!;
    expect(rm.name).toBe('Retirar ingredientes · Hot Dogs');
    const names = rm.options.map((o) => o.name);
    expect(names).toEqual(
      expect.arrayContaining([
        'Sem maionese',
        'Sem catchup',
        'Sem mostarda',
        'Sem purê',
        'Sem milho',
      ]),
    );
    expect(names).not.toContain('Sem pão');
    expect(names).not.toContain('Sem salsicha');
    expect(names).not.toContain('Sem bacon'); // só 2 de 8 itens
    expect(rm.keys).toHaveLength(DOGUERIA.length);
    expect(rm.options.every((o) => o.priceDelta === '0')).toBe(true);
    expect(s.fiscal['Hot Dogs0']).toEqual({ ncm: '21069090', cest: null, kind: 'food' });
  });

  it('cardápio sem categoria tira a família do nome', () => {
    const s = planMenuStructure(items('Cardápio', DOGUERIA.slice(6)));
    expect(Object.values(s.families)).toEqual(['Hot dogs', 'Hot dogs']);
  });

  it('adicionais viram complemento dos lanches, não das bebidas', () => {
    const s = planMenuStructure([
      ...items('Lanches', [
        ['X-Burguer', 'Pão, carne e queijo', '20.00'],
        ['X-Salada', 'Pão, carne, queijo e salada', '22.00'],
      ]),
      ...items('Bebidas', [['Coca-Cola lata 350ml', '', '6.00']]),
      ...items('Adicionais', [
        ['Bacon', '', '4.00'],
        ['Cheddar', '', '3.50'],
      ]),
    ]);
    expect(s.asOptions).toEqual(['Adicionais0', 'Adicionais1']);
    const add = s.groups.find((g) => g.kind === 'additional')!;
    expect(add.name).toBe('Adicionais');
    expect(add.options).toEqual([
      { name: 'Bacon', priceDelta: '4.00' },
      { name: 'Cheddar', priceDelta: '3.50' },
    ]);
    expect(add.keys).toEqual(['Lanches0', 'Lanches1']);
    expect(s.families['Bebidas0']).toBe('Bebidas');
    expect(s.families['Lanches0']).toBe('Lanches');
    expect(s.fiscal['Bebidas0']).toEqual({ ncm: '22021000', cest: '0301100', kind: 'st' });
  });

  it('bordas só nas pizzas', () => {
    const s = planMenuStructure([
      ...items('Pizzas', [['Calabresa G', 'Molho, calabresa e cebola', '50.00']]),
      ...items('Porções', [['Batata frita', '', '25.00']]),
      ...items('Bordas', [['Catupiry', '', '8.00']]),
    ]);
    const b = s.groups.find((g) => g.name === 'Bordas')!;
    expect(b.maxSelect).toBe(1);
    expect(b.keys).toEqual(['Pizzas0']);
    expect(s.fiscal['Pizzas0']!.ncm).toBe('19059090');
    expect(s.fiscal['Porções0']!.ncm).toBe('20052000');
  });

  it('combo é comida, mesmo com refrigerante na descrição', () => {
    const s = planMenuStructure(
      items('Combos', [['Combo Casal', 'Dois lanches, batata e refrigerante 1 litro', '60.00']]),
    );
    expect(s.families['Combos0']).toBe('Combos');
    expect(s.fiscal['Combos0']!.kind).toBe('food');
  });
});

describe('fiscalGuess', () => {
  it('bebidas com e sem substituição', () => {
    expect(fiscalGuess('Heineken long neck')).toMatchObject({ ncm: '22030000', kind: 'st' });
    expect(fiscalGuess('Água sem gás')).toMatchObject({ ncm: '22011000', kind: 'st' });
    expect(fiscalGuess('Suco natural de laranja')).toMatchObject({ ncm: '20098990', kind: 'food' });
    expect(fiscalGuess('Caipirinha de limão')).toMatchObject({ ncm: '22089000', kind: 'food' });
    expect(fiscalGuess('Açaí 500 ml')).toMatchObject({ ncm: '21050010', kind: 'food' });
  });
});

describe('ingredientsOf', () => {
  it('lê a lista e ignora frase solta', () => {
    expect(ingredientsOf('Pão, salsicha, purê e batata palha')).toEqual([
      'Pão',
      'salsicha',
      'purê',
      'batata palha',
    ]);
    expect(ingredientsOf('O mais pedido da casa')).toEqual([]);
  });
});
