import { describe, expect, it } from 'vitest';
import { closeTarget, flipFrom, insetFor, setMorph, takeMorph } from './morph';

const rect = (left: number, top: number, width: number, height: number) =>
  ({ left, top, width, height, right: left + width, bottom: top + height }) as DOMRect;

describe('item que abre e fecha no cartão (0.285)', () => {
  it('recorta a tela no formato do cartão e leva a foto até a do cartão', () => {
    const page = rect(0, 0, 375, 1400);
    const card = rect(16, 300, 165, 240);
    expect(insetFor(page, card, 18)).toBe('inset(300px 194px 860px 16px round 18px)');
    // Tela rolada para baixo ao fechar: o recorte continua no lugar do cartão na tela.
    expect(insetFor(rect(0, -500, 375, 1400), card, 18)).toBe(
      'inset(800px 194px 360px 16px round 18px)',
    );
    expect(flipFrom(rect(16, 300, 165, 124), rect(0, 0, 375, 280))).toBe(
      `translate(16px, 300px) scale(${165 / 375}, ${124 / 280})`,
    );
  });

  it('lembra de qual cartão o produto abriu, para fechar de volta nele', () => {
    setMorph('a', rect(0, 0, 10, 10), rect(0, 0, 20, 30), 12);
    expect(takeMorph('a')?.radius).toBe(12);
    // O efeito rodando de novo (sem cartão novo) não esquece o cartão.
    expect(takeMorph('a')).toBeNull();
    expect(closeTarget('a')?.card?.height).toBe(30);
    // Outro produto aberto por link: fecha sem cartão (só some).
    expect(takeMorph('b')).toBeNull();
    expect(closeTarget('b')).toBeNull();
    expect(closeTarget('a')).toBeNull();
  });
});
