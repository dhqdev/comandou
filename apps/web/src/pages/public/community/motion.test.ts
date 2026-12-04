import { describe, expect, it } from 'vitest';
import { storeMotionFor } from './motion';

const TABS = ['/pedir', '/pedir/pedidos', '/pedir/cardapio', '/pedir/fidelidade', '/pedir/conta'];
const ch = (action: 'PUSH' | 'POP' | 'REPLACE', from: string, to: string) => ({
  action,
  from: { pathname: from },
  to: { pathname: to },
});

describe('telas do cardápio deslizando (0.320)', () => {
  it('abrir entra da direita; voltar sai para a direita', () => {
    expect(storeMotionFor(ch('PUSH', '/pedir/conta', '/pedir/conta/enderecos'), TABS)).toBe('push');
    expect(storeMotionFor(ch('POP', '/pedir/conta/enderecos', '/pedir/conta'), TABS)).toBe('back');
  });
  it('entre as abas o lado segue a ordem delas', () => {
    expect(storeMotionFor(ch('PUSH', '/pedir', '/pedir/conta'), TABS)).toBe('push');
    expect(storeMotionFor(ch('PUSH', '/pedir/conta/', '/pedir'), TABS)).toBe('back');
    expect(storeMotionFor(ch('POP', '/pedir', '/pedir/pedidos'), TABS)).toBe('push');
  });
  it('sem animação: trocar no lugar, fora do cardápio e no Assistir', () => {
    expect(storeMotionFor(ch('REPLACE', '/pedir', '/pedir/sacola'), TABS)).toBeNull();
    expect(storeMotionFor(ch('PUSH', '/pdv', '/pedir'), TABS)).toBeNull();
    expect(storeMotionFor(ch('PUSH', '/pedir', '/pedir/assistir/abc'), TABS)).toBeNull();
    expect(storeMotionFor(ch('PUSH', '/pedir/sacola', '/pedir/sacola'), TABS)).toBeNull();
  });
});
