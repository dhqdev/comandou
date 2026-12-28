import { describe, expect, it } from 'vitest';
import {
  adjustPriceCents,
  brokenGroups,
  defaultOptionIds,
  groupOptionCharges,
  menuKindOf,
  optionsTotalCents,
  startingPrice,
  startOptionIds,
} from './menu';

describe('cobrança dos complementos', () => {
  it('soma por padrão', () => {
    expect(groupOptionCharges('sum', [300, 500])).toEqual([300, 500]);
    expect(groupOptionCharges(undefined, [300])).toEqual([300]);
  });
  it('maior valor cobra só a mais cara', () => {
    expect(groupOptionCharges('max', [3990, 4590])).toEqual([0, 4590]);
  });
  it('média divide sem perder centavo e arredonda para cima', () => {
    const r = groupOptionCharges('average', [3990, 4591]);
    expect(r.reduce((a, b) => a + b, 0)).toBe(4291);
    const three = groupOptionCharges('average', [1000, 1000, 1001]);
    expect(three.reduce((a, b) => a + b, 0)).toBe(1001);
  });
  it('total por grupo e opções padrão', () => {
    const groups = [
      {
        id: 'g1',
        charge: 'max' as const,
        maxSelect: 2,
        options: [
          { id: 'a', priceDelta: '39.90', isDefault: true },
          { id: 'b', priceDelta: '45.90' },
        ],
      },
      { id: 'g2', maxSelect: 1, options: [{ id: 'c', priceDelta: '2.00', isDefault: true }] },
    ];
    expect(optionsTotalCents(groups, ['a', 'b', 'c'])).toBe(4790);
    expect(defaultOptionIds(groups)).toEqual(['a', 'c']);
  });
  it('opção padrão sem estoque não vem marcada', () => {
    const groups = [
      {
        maxSelect: 1,
        options: [
          { id: 'a', isDefault: true, stockOut: true },
          { id: 'b', isDefault: true },
        ],
      },
    ];
    expect(defaultOptionIds(groups)).toEqual(['b']);
  });
  it('canal → tipo de cardápio', () => {
    expect(menuKindOf('table')).toBe('principal');
    expect(menuKindOf('counter')).toBe('principal');
    expect(menuKindOf('pickup')).toBe('delivery');
  });
});

describe('reajuste de preços em massa', () => {
  it('aplica o percentual sem arredondar', () => {
    expect(adjustPriceCents(3990, 10, 'none')).toBe(4389);
    expect(adjustPriceCents(3990, -10, 'none')).toBe(3591);
    expect(adjustPriceCents(1000, 15.5, 'none')).toBe(1155);
  });
  it('aumento arredonda para cima no final escolhido', () => {
    expect(adjustPriceCents(3990, 5, 'x90')).toBe(4190); // 41,895
    expect(adjustPriceCents(3990, 1, 'x90')).toBe(4090); // 40,30 -> 40,90
    expect(adjustPriceCents(3990, 10, 'x99')).toBe(4399);
    expect(adjustPriceCents(3990, 10, 'x50')).toBe(4400);
    expect(adjustPriceCents(3990, 10, 'x00')).toBe(4400);
  });
  it('redução arredonda para baixo e nunca zera o preço', () => {
    expect(adjustPriceCents(3990, -10, 'x90')).toBe(3590);
    expect(adjustPriceCents(3990, -10, 'x00')).toBe(3500);
    expect(adjustPriceCents(100, -90, 'x90')).toBe(90);
    expect(adjustPriceCents(100, -90, 'x00')).toBe(100);
  });
  it('só arredondar vai para o final mais próximo', () => {
    expect(adjustPriceCents(4212, 0, 'x90')).toBe(3990 + 100 * 2); // 42,12 -> 41,90
    expect(adjustPriceCents(4260, 0, 'x90')).toBe(4290);
    expect(adjustPriceCents(4224, 0, 'x50')).toBe(4200);
  });
  it('sem preço continua sem preço', () => {
    expect(adjustPriceCents(0, 20, 'x90')).toBe(0);
  });
});

describe('escolhas do item no cardápio do cliente', () => {
  const doneness = {
    id: 'ponto',
    minSelect: 1,
    maxSelect: 1,
    options: [
      { id: 'mal', priceDelta: '0.00' },
      { id: 'ao', priceDelta: '0.00' },
    ],
  };
  const drink = {
    id: 'bebida',
    minSelect: 1,
    maxSelect: 1,
    options: [
      { id: 'agua', priceDelta: '0.00', stockOut: true },
      { id: 'refri', priceDelta: '4.00' },
    ],
  };

  it('nada vem marcado quando o cliente precisa decidir', () => {
    expect(startOptionIds([doneness])).toEqual({});
  });
  it('o padrão da loja e o que não tem escolha já vêm marcados', () => {
    const withDefault = {
      ...doneness,
      options: [doneness.options[0]!, { ...doneness.options[1]!, isDefault: true }],
    };
    expect(startOptionIds([withDefault, drink])).toEqual({ ponto: ['ao'], bebida: ['refri'] });
  });
  it('grupo opcional com uma opção só não vem marcado', () => {
    expect(
      startOptionIds([
        { id: 'extra', minSelect: 0, maxSelect: 1, options: [{ id: 'x', priceDelta: '5.00' }] },
      ]),
    ).toEqual({});
  });
  it('diz quais grupos as escolhas não cumprem mais', () => {
    expect(brokenGroups([doneness, drink], ['mal']).map((g) => g.id)).toEqual(['bebida']);
    expect(brokenGroups([doneness], ['mal', 'ao']).map((g) => g.id)).toEqual(['ponto']);
    expect(brokenGroups([doneness], ['ao'])).toEqual([]);
  });

  it('preço só nas opções vira "a partir de" com a escolha mais barata', () => {
    const size = {
      id: 'tamanho',
      minSelect: 1,
      maxSelect: 1,
      options: [
        { id: 'g', priceDelta: '59.90' },
        { id: 'p', priceDelta: '39.90' },
      ],
    };
    expect(startingPrice({ price: '0.00', optionGroups: [size] })).toEqual({
      cents: 3990,
      from: true,
    });
    // Escolha obrigatória que não custa: o preço é o do item, sem "a partir de".
    expect(startingPrice({ price: '45.00', optionGroups: [doneness] })).toEqual({
      cents: 4500,
      from: false,
    });
    // Um preço possível só: valor exato.
    expect(startingPrice({ price: '10.00', optionGroups: [drink] })).toEqual({
      cents: 1400,
      from: false,
    });
    expect(startingPrice({ price: '12.50' })).toEqual({ cents: 1250, from: false });
  });
  it('pizza de dois sabores pela mais cara usa os dois sabores mais baratos', () => {
    const flavors = {
      id: 'sabores',
      charge: 'max' as const,
      minSelect: 2,
      maxSelect: 2,
      options: [
        { id: 'a', priceDelta: '60.00' },
        { id: 'b', priceDelta: '40.00' },
        { id: 'c', priceDelta: '45.00' },
      ],
    };
    expect(startingPrice({ price: '0.00', optionGroups: [flavors] }).cents).toBe(4500);
    // Só um sabor à venda: repete o mesmo para fechar o mínimo.
    expect(
      startingPrice({
        price: '0.00',
        optionGroups: [{ ...flavors, options: [flavors.options[1]!] }],
      }),
    ).toEqual({ cents: 4000, from: false });
  });
});
