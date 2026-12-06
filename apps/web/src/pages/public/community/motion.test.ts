import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { storeMotionFor, straighten } from './motion';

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
  it('entre as abas o lado segue a ordem delas (rápido desde a 0.337)', () => {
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
  it('tela do item fica com a própria animação (0.326.2)', () => {
    expect(storeMotionFor(ch('PUSH', '/pedir/cardapio', '/pedir/produto/abc'), TABS)).toBeNull();
    expect(storeMotionFor(ch('POP', '/pedir/produto/abc', '/pedir/cardapio'), TABS)).toBeNull();
  });
});

describe('troca de tela sem quebrar no iPhone (0.322)', () => {
  const css = readFileSync(resolve(__dirname, '../screen-motion.css'), 'utf8');
  const rule = (sel: string) => css.slice(css.indexOf(sel), css.indexOf('}', css.indexOf(sel)));
  it('abrir e voltar: as duas telas andam 100% lado a lado, sem depender da camada', () => {
    expect(rule(":root[data-cy-motion='push']::view-transition-old(root)")).toContain(
      'cy-vt-to-left',
    );
    expect(rule(":root[data-cy-motion='push']::view-transition-new(root)")).toContain(
      'cy-vt-from-right',
    );
    expect(rule(":root[data-cy-motion='back']::view-transition-old(root)")).toContain(
      'cy-vt-to-right',
    );
    expect(rule(":root[data-cy-motion='back']::view-transition-new(root)")).toContain(
      'cy-vt-from-left',
    );
    // Nada de tela de trás recuando (era ela que aparecia por cima, fora da tela, no Safari).
    expect(css).not.toMatch(/-24%/);
    expect(rule('@keyframes cy-vt-to-left')).toContain('translateX(-100%)');
    expect(rule('@keyframes cy-vt-from-left')).toContain('translateX(-100%)');
  });
  it('a página que ficou de lado volta para a borda', () => {
    const to = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    Object.defineProperty(window, 'scrollX', { configurable: true, value: 48 });
    Object.defineProperty(window, 'scrollY', { configurable: true, value: 300 });
    straighten();
    expect(to).toHaveBeenCalledWith(0, 300);
    to.mockClear();
    Object.defineProperty(window, 'scrollX', { configurable: true, value: 0 });
    straighten();
    expect(to).not.toHaveBeenCalled();
    to.mockRestore();
  });
});
