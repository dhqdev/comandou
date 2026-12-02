import { describe, expect, it } from 'vitest';
import { peaksOf } from './AudioNote';

describe('onda de verdade do áudio', () => {
  it('cada barra é o volume do pedaço; a mais alta vira 1 e nenhuma some', () => {
    // Metade em silêncio, metade alta.
    const s = new Float32Array(800);
    for (let i = 400; i < 800; i++) s[i] = i % 2 ? 0.5 : -0.5;
    const w = peaksOf(s, 4)!;
    expect(w).toHaveLength(4);
    expect(w.slice(0, 2)).toEqual([0.12, 0.12]);
    expect(w.slice(2)).toEqual([1, 1]);
  });
  it('áudio vazio ou mudo cai na onda fixa', () => {
    expect(peaksOf(new Float32Array(0), 4)).toBeNull();
    expect(peaksOf(new Float32Array(100), 4)).toBeNull();
  });
});
