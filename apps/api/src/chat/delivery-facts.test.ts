import { describe, expect, it } from 'vitest';
import { areasText, deliveryFacts, etaText, feeText, minOrderText } from './delivery-facts';

const money = (c: number) => `R$ ${(c / 100).toFixed(2).replace('.', ',')}`;
const base = {
  deliveryFee: '6.90',
  minOrder: '30.00',
  etaMin: 35,
  etaMax: 50,
  acceptsPickup: true,
};

describe('taxa, mínimo e tempo do WhatsApp', () => {
  it('sem áreas: a taxa fixa da loja, sem "a partir de"', () => {
    const d = deliveryFacts(base, []);
    expect(feeText(d, money)).toBe('R$ 6,90');
    expect(minOrderText(d, money)).toBe('R$ 30,00');
    expect(etaText(d)).toBe('35 a 50 min');
    expect(areasText(d)).toBeNull();
    expect(feeText(deliveryFacts({ ...base, deliveryFee: '0' }, []), money)).toBe('grátis');
    expect(minOrderText(deliveryFacts({ ...base, minOrder: null }, []), money)).toBeNull();
  });

  it('com áreas: a faixa de verdade, os nomes e o mínimo de cada área', () => {
    const d = deliveryFacts(base, [
      { name: 'Vila Mariana', fee: '5.00', minOrder: null, etaMin: 30, etaMax: 40 },
      { name: 'Moema', fee: '9.00', minOrder: '50.00', etaMin: null, etaMax: null },
    ]);
    expect(feeText(d, money)).toBe('de R$ 5,00 a R$ 9,00, conforme o bairro');
    expect(areasText(d)).toBe('Vila Mariana e Moema');
    expect(minOrderText(d, money)).toBe('de R$ 30,00 a R$ 50,00, conforme o bairro');
    expect(etaText(d)).toBe('30 a 50 min');
  });

  it('áreas com a mesma taxa e uma grátis', () => {
    const same = deliveryFacts(base, [
      { name: 'A', fee: '7.00', minOrder: null, etaMin: null, etaMax: null },
      { name: 'B', fee: '7.00', minOrder: null, etaMin: null, etaMax: null },
    ]);
    expect(feeText(same, money)).toBe('R$ 7,00');
    const free = deliveryFacts(base, [
      { name: 'Perto', fee: '0.00', minOrder: null, etaMin: null, etaMax: null },
      { name: 'Longe', fee: '8.00', minOrder: null, etaMin: null, etaMax: null },
    ]);
    expect(feeText(free, money)).toBe('grátis até R$ 8,00, conforme o bairro');
  });
});
