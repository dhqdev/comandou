import { fireEvent, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NAV_FX_MS, navFx } from './nav-fx';

function bar() {
  return render(
    <nav {...navFx}>
      <a href="#a" className="cm-trail__item">
        <span className="cm-trail__ic">
          <svg className="lucide lucide-store" />
        </span>
        <span>PDV</span>
      </a>
    </nav>,
  ).container.querySelector('a')!;
}

describe('gesto do ícone no menu', () => {
  afterEach(() => vi.useRealTimers());

  it('toque (tablet) roda o gesto e ele sai sozinho', () => {
    vi.useFakeTimers();
    const item = bar();
    fireEvent.pointerDown(item.querySelector('svg')!, { pointerType: 'touch' });
    expect(item).toHaveAttribute('data-fx');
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
