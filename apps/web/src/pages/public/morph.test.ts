import { describe, expect, it } from 'vitest';
import { closeTarget, photoFrame, photoRest, setMorph, takeMorph } from './morph';

const rect = (left: number, top: number, width: number, height: number) =>
  ({ left, top, width, height, right: left + width, bottom: top + height }) as DOMRect;

/** Onde o recorte da foto grande cai na tela, desfazendo o transform (origem no canto). */
function landed(to: DOMRect, f: ReturnType<typeof photoFrame>) {
  const [, tx, ty, s] = f.transform.match(
    /translate\(([-\d.]+)px, ([-\d.]+)px\) scale\(([\d.]+)\)/,
  )!;
  const [, iy, ix] = f.clipPath.match(/inset\(([\d.]+)px ([\d.]+)px/)!;
  const k = Number(s);
  return {
    left: to.left + Number(tx) + Number(ix) * k,
    top: to.top + Number(ty) + Number(iy) * k,
    width: (to.width - 2 * Number(ix)) * k,
    height: (to.height - 2 * Number(iy)) * k,
  };
}

describe('foto do item que abre e fecha (0.285.1)', () => {
  it('a foto grande começa exatamente na foto do cartão, sem esticar', () => {
    const card = rect(16, 300, 165, 124);
    const hero = rect(0, 0, 375, 420);
    const f = photoFrame(card, hero, 12);
    const at = landed(hero, f);
    expect(at.left).toBeCloseTo(16, 0);
    expect(at.top).toBeCloseTo(300, 0);
    expect(at.width).toBeCloseTo(165, 0);
    expect(at.height).toBeCloseTo(124, 0);
    // Escala por igual (uma só), e o arredondado acompanha a escala.
    expect(f.transform).toMatch(/scale\([\d.]+\)$/);
    expect(photoRest(0)).toEqual({
      transform: 'none',
      clipPath: 'inset(0px 0px 0px 0px round 0px)',
    });
  });

  it('lembra de qual foto o produto abriu, para fechar de volta nela', () => {
    setMorph('a', rect(0, 0, 10, 10), 12);
    expect(takeMorph('a')?.radius).toBe(12);
    // O efeito rodando de novo (sem cartão novo) não esquece a foto.
    expect(takeMorph('a')).toBeNull();
    expect(closeTarget('a')?.photo.width).toBe(10);
    // Outro produto aberto por link: fecha sem voltar para cartão.
    expect(takeMorph('b')).toBeNull();
    expect(closeTarget('b')).toBeNull();
    expect(closeTarget('a')).toBeNull();
  });
});
