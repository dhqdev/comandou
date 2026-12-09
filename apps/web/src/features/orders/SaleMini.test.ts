import { describe, expect, it } from 'vitest';
import { clampPos } from './SaleMini';

describe('clampPos (caixinha da venda minimizada)', () => {
  const box = { w: 300, h: 60 };
  const view = { w: 390, h: 844 };

  it('mantém a caixinha inteira dentro da tela, com 12 px de folga', () => {
    expect(clampPos({ x: -50, y: -10 }, box, view)).toEqual({ x: 12, y: 12 });
    expect(clampPos({ x: 500, y: 900 }, box, view)).toEqual({ x: 78, y: 772 });
  });

  it('não mexe no que já está dentro', () => {
    expect(clampPos({ x: 40, y: 300 }, box, view)).toEqual({ x: 40, y: 300 });
  });

  it('tela menor que a caixinha: encosta na folga da esquerda e do topo', () => {
    expect(clampPos({ x: 100, y: 100 }, box, { w: 200, h: 50 })).toEqual({ x: 12, y: 12 });
  });
});
