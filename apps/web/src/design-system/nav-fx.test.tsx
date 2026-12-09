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

  it('toque (tablet): o ícone inteiro se mexe, sem copiar traços, e o atributo sai sozinho', () => {
    vi.useFakeTimers();
    const item = bar();
    fireEvent.pointerDown(item.querySelector('svg')!, { pointerType: 'touch' });
    // No toque a tela nova monta em seguida: nada de caneta (cópias) nem partes animadas, que
    // paravam no meio enquanto a tela montava (0.384).
    expect(item).toHaveAttribute('data-fx', 'tap');
    expect(item.querySelectorAll('.cm-fx-ink')).toHaveLength(0);
    fireEvent.pointerDown(item.querySelector('svg')!, { pointerType: 'touch' });
    expect(item).toHaveAttribute('data-fx', 'tap');
    vi.advanceTimersByTime(NAV_FX_MS + 10);
    expect(item).not.toHaveAttribute('data-fx');
  });

  it('mouse: a caneta é uma cópia de cada traço, sem duplicar', () => {
    const item = bar();
    fireEvent.pointerOver(item, { pointerType: 'mouse' });
    expect(item).toHaveAttribute('data-fx', 'hover');
    // O ícone fica inteiro: os traços de verdade não mudam e a caneta é uma cópia de cada um,
    // com comprimento 1 (o CSS desenha qualquer forma do mesmo jeito).
    const svg = item.querySelector('svg')!;
    expect(svg.querySelectorAll(':scope > :not(.cm-fx-ink)')).toHaveLength(2);
    for (const s of svg.querySelectorAll(':scope > :not(.cm-fx-ink)'))
      expect(s).not.toHaveAttribute('pathLength');
    const inks = svg.querySelectorAll('.cm-fx-ink');
    expect(inks).toHaveLength(2);
    for (const s of inks) expect(s).toHaveAttribute('pathLength', '1');
    fireEvent.pointerOut(item, { pointerType: 'mouse' });
    fireEvent.pointerOver(item, { pointerType: 'mouse' });
    expect(svg.querySelectorAll('.cm-fx-ink')).toHaveLength(2);
  });

  it('mouse: roda ao entrar no item, não no clique', () => {
    const item = bar();
    fireEvent.pointerDown(item, { pointerType: 'mouse' });
    expect(item).not.toHaveAttribute('data-fx');
    fireEvent.pointerOver(item, { pointerType: 'mouse' });
    expect(item).toHaveAttribute('data-fx');
  });

  it('fica quieto com uma janela aberta e no item que abre uma folha', () => {
    const item = bar();
    const d = document.createElement('dialog');
    d.setAttribute('open', '');
    document.body.appendChild(d);
    fireEvent.pointerDown(item, { pointerType: 'touch' });
    expect(item).not.toHaveAttribute('data-fx');
    d.remove();
    item.setAttribute('data-nofx', '');
    fireEvent.pointerDown(item, { pointerType: 'touch' });
    expect(item).not.toHaveAttribute('data-fx');
  });

  it('menu lateral aberto (largo): sem efeito; recolhido: com efeito', () => {
    const { container } = render(
      <div className="cm-frame" data-rail="wide">
        <nav className="cm-rail" {...navFx}>
          <a href="#a" className="cm-rail__item">
            <span className="cm-rail__icon">
              <svg>
                <path d="M1 1h4" />
              </svg>
            </span>
            PDV
          </a>
        </nav>
      </div>,
    );
    const item = container.querySelector('a')!;
    fireEvent.pointerOver(item, { pointerType: 'mouse' });
    expect(item).not.toHaveAttribute('data-fx');
    container.querySelector('.cm-frame')!.setAttribute('data-rail', 'narrow');
    fireEvent.pointerOver(item, { pointerType: 'mouse' });
    expect(item).toHaveAttribute('data-fx');
  });
});
