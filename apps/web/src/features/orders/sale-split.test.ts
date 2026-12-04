import { describe, expect, it } from 'vitest';
import { SPLIT_MAX, SPLIT_MIN, snapShare } from './sale-split';

describe('snapShare (alça da Nova venda de fileira em fileira)', () => {
  // Grade + itens = 900 px; cada fileira de cartões ocupa 200 px (cartão + espaço).
  const total = 900;
  const step = 200;
  const pad = -8; // padding da grade menos o último espaço

  it('arredonda para a fileira inteira mais perto', () => {
    const r = snapShare(410, total, step, pad);
    expect(r.rows).toBe(2);
    expect(1 - r.share).toBeCloseTo((2 * step + pad) / total, 5);
  });

  it('nunca some com a grade inteira: pelo menos uma fileira', () => {
    expect(snapShare(10, total, step, pad).rows).toBe(1);
  });

  it('respeita o mínimo dos itens embaixo', () => {
    const r = snapShare(total, total, step, pad);
    expect(r.share).toBeGreaterThanOrEqual(SPLIT_MIN);
    expect(r.share).toBeLessThanOrEqual(SPLIT_MAX);
    expect(r.rows * step + pad).toBeLessThanOrEqual(total * (1 - SPLIT_MIN));
  });
});
