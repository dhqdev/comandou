import { describe, expect, it } from 'vitest';
import { feeLabel, feeNow, totalLabel, totalText } from './checkout-total';

const base = { delivery: true, zones: false, fixedFee: '6.00', zoneFee: null };

describe('taxa de entrega na sacola', () => {
  it('com áreas no mapa e sem o ponto, a taxa não entra escondida no total', () => {
    const fee = feeNow({ ...base, zones: true });
    expect(fee).toEqual({ cents: 0, pending: true });
    expect(feeLabel(fee)).toBe('a calcular');
    expect(totalLabel(fee)).toBe('Total sem a entrega');
    expect(totalText(7090, fee)).toMatch(/^R\$\s70,90 \+ entrega$/);
  });
  it('com o ponto na área, vale a taxa da área (mesmo zero)', () => {
    expect(feeNow({ ...base, zones: true, zoneFee: '8.50' })).toEqual({
      cents: 850,
      pending: false,
    });
    expect(feeLabel(feeNow({ ...base, zones: true, zoneFee: '0.00' }))).toBe('Grátis');
  });
  it('sem áreas vale a taxa da loja; na retirada e na mesa não há taxa', () => {
    const fee = feeNow(base);
    expect(fee).toEqual({ cents: 600, pending: false });
    expect(totalLabel(fee)).toBe('Total');
    expect(totalText(7690, fee)).toMatch(/^R\$\s76,90$/);
    expect(feeNow({ ...base, delivery: false, zones: true })).toEqual({
      cents: 0,
      pending: false,
    });
  });
});
