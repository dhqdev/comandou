import { fireEvent, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NAV_FX_MS, navFx } from './nav-fx';

function bar() {
  return render(
    <nav {...navFx}>
      <a href="#a" className="cm-trail__item">
        <span className="cm-trail__ic">
          <svg className="lucide lucide-store">
            <path d="M1 1h4" />
            <circle cx="9" cy="7" r="4" />
          </svg>
        </span>
        <span>PDV</span>
      </a>
    </nav>,
  ).container.querySelector('a')!;
}

describe('ícone que se desenha no menu', () => {
  afterEach(() => vi.useRealTimers());

  it('toque (tablet) redesenha o ícone e o atributo sai sozinho', () => {
    vi.useFakeTimers();
    const item = bar();
    fireEvent.pointerDown(item.querySelector('svg')!, { pointerType: 'touch' });
    expect(item).toHaveAttribute('data-fx');
    // Cada traço com comprimento 1: o CSS desenha qualquer forma do mesmo jeito.
    for (const s of item.querySelectorAll('path, circle'))
      expect(s).toHaveAttribute('pathLength', '1');
    vi.advanceTimersByTime(NAV_FX_MS + 10);
    expect(item).not.toHaveAttribute('data-fx');
  });

  it('mouse: roda ao entrar no item, não no clique', () => {
    const item = bar();
    fireEvent.pointerDown(item, { pointerType: 'mouse' });
    expect(item).not.toHaveAttribute('data-fx');
    fireEvent.pointerOver(item, { pointerType: 'mouse' });
    expect(item).toHaveAttribute('data-fx');
  });
});
