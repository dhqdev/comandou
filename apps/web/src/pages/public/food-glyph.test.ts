import { describe, expect, it } from 'vitest';
import { foodGlyph } from './food-glyph';

describe('desenho no lugar da foto (0.284)', () => {
  it('pela primeira palavra de comida do nome', () => {
    expect(foodGlyph('X-Bacon')).toBe('🍔');
    expect(foodGlyph('MacMax Burger')).toBe('🍔');
    expect(foodGlyph('Coca-Cola lata 350ml')).toBe('🥤');
    expect(foodGlyph('Porções')).toBe('🍟');
    expect(foodGlyph('Suco de laranja')).toBe('🧃');
    expect(foodGlyph('Combo X-Burger + batata')).toBe('🍱');
    expect(foodGlyph('Açaí 500ml')).toBe('🍧');
    expect(foodGlyph('Hot dog completo')).toBe('🌭');
    expect(foodGlyph('Hot roll')).toBe('🍣');
    expect(foodGlyph('Camarão frutos do mar')).toBe('🍤');
  });

  it('sem palavra de comida, nada (ficam as iniciais)', () => {
    expect(foodGlyph('Especialidade da casa')).toBeNull();
    expect(foodGlyph('Opção 1')).toBeNull();
    expect(foodGlyph('')).toBeNull();
    expect(foodGlyph(null)).toBeNull();
  });
});
