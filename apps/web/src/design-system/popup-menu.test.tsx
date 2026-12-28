import { createRef } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PopupMenu } from './popup-menu';

afterEach(cleanup);

function open() {
  const anchor = createRef<HTMLButtonElement>();
  const onPick = vi.fn();
  const onClose = vi.fn();
  render(
    <>
      <button ref={anchor}>Mais</button>
      <PopupMenu
        anchor={anchor}
        label="Ajustes"
        items={[
          { key: 'a', icon: null, text: 'Primeiro' },
          false,
          { key: 'b', icon: null, text: 'Segundo' },
          { key: 'c', icon: null, text: 'Receber', pay: true },
        ]}
        onPick={onPick}
        onClose={onClose}
      />
    </>,
  );
  return { onPick, onClose };
}

describe('menu preso a um botão', () => {
  it('abre com o foco na primeira opção e anda com as setas, dando a volta', () => {
    open();
    const focused = () => document.activeElement?.textContent;
    expect(focused()).toBe('Primeiro');
    fireEvent.keyDown(document, { key: 'ArrowDown' });
    expect(focused()).toBe('Segundo');
    fireEvent.keyDown(document, { key: 'ArrowDown' });
    fireEvent.keyDown(document, { key: 'ArrowDown' });
    expect(focused()).toBe('Primeiro');
    fireEvent.keyDown(document, { key: 'ArrowUp' });
    expect(focused()).toBe('Receber');
  });

  it('avisa a opção tocada e fecha no Esc e no toque fora', () => {
    const { onPick, onClose } = open();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Segundo' }));
    expect(onPick).toHaveBeenCalledWith('b');
    fireEvent.pointerDown(screen.getByRole('menu'));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.pointerDown(document.body);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
