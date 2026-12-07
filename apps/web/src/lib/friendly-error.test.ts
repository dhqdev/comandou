import { describe, expect, it } from 'vitest';
import { friendlyError, friendlyText, GENERIC_ERROR, NETWORK_ERROR } from './friendly-error';

describe('erro técnico nunca chega na tela (0.352)', () => {
  it('troca erro do navegador e de programação por frase clara', () => {
    expect(friendlyError(new TypeError('Failed to fetch'))).toBe(NETWORK_ERROR);
    expect(friendlyText('Load failed')).toBe(NETWORK_ERROR);
    expect(
      friendlyError(new TypeError("Cannot read properties of undefined (reading 'map')")),
    ).toBe(GENERIC_ERROR);
    expect(friendlyText('Unexpected token < in JSON at position 0')).toBe(GENERIC_ERROR);
    expect(friendlyText('x is not a function')).toBe(GENERIC_ERROR);
    expect(friendlyText('Erro 429')).toMatch(/Muitas tentativas/);
    expect(friendlyText('')).toBe(GENERIC_ERROR);
    expect(friendlyError({})).toBe(GENERIC_ERROR);
  });

  it('mensagem escrita pelo sistema passa como está', () => {
    expect(friendlyText('Caixa fechado. Abra o caixa para receber.')).toBe(
      'Caixa fechado. Abra o caixa para receber.',
    );
    expect(friendlyError(new Error('PIN incorreto'))).toBe('PIN incorreto');
  });
});
