import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { Faq, Squares, squaresOf } from './LandingParts';

beforeAll(() => {
  // O jsdom não tem matchMedia; "reduzir movimento" ligado deixa tudo parado.
  window.matchMedia ??= ((query: string) => ({
    matches: true,
    media: query,
    onchange: null,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
    dispatchEvent: () => false,
  })) as typeof window.matchMedia;
});

/** Corpo de um @keyframes do landing.css (sem comentários). */
function keyframes(name: string) {
  const css = readFileSync(join(__dirname, 'landing.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const at = css.indexOf(`@keyframes ${name} {`);
  if (at < 0) return '';
  let depth = 0;
  for (let j = css.indexOf('{', at); j < css.length; j++) {
    if (css[j] === '{') depth++;
    else if (css[j] === '}' && --depth === 0) return css.slice(css.indexOf('{', at) + 1, j);
  }
  return '';
}

/*
 * Landing nova (0.367, mockup aprovado pelo David no canvas): um efeito por seção, só com CSS.
 */
describe('Landing 0.367', () => {
  afterEach(cleanup);

  it('em laço, nada anima opacidade (o Safari do iPhone esmaecia a tela)', () => {
    // Faixa dos apps, brilho do botão, avisos flutuando, ponto ao vivo e anéis finais.
    for (const name of [
      'st-loop',
      'st-sweep',
      'st-float',
      'st-ring-out',
      'st-magic-ring',
      'st-spin',
      'st-pulse',
    ]) {
      const body = keyframes(name);
      expect(body, name).not.toBe('');
      const props = [...body.matchAll(/([a-z-]+)\s*:/g)].map((m) => m[1]);
      expect(
        props.every((p) => ['transform', 'translate', 'border-color'].includes(p!)),
        `${name}: ${props.join(', ')}`,
      ).toBe(true);
    }
  });

  it('os quadrados mostram só as partes ligadas, com os números na diagonal', () => {
    const all = squaresOf([]);
    // 4 números + PDV, salão, caixa + 6 partes com quadrado próprio.
    expect(all.list.map((q) => q.key)).toEqual([
      'login',
      'pdv',
      'store',
      'salao',
      'kitchen',
      'apps',
      'caixa',
      'finance',
      'ai',
      'stock',
      'telas',
      'fiscal',
      'offline',
    ]);
    expect(all.more).toContain('Reservas');
    expect(all.more).toContain('Impressão');

    const few = squaresOf(['ai', 'reservations', 'store', 'channels']);
    expect(few.list.map((q) => q.key)).not.toContain('ai');
    expect(few.list.map((q) => q.key)).not.toContain('store');
    expect(few.list.map((q) => q.key)).not.toContain('apps');
    expect(few.more).not.toContain('Reservas');
  });

  it('o "E mais" fecha a última linha em 4 e em 3 colunas; ímpar no celular abre com um largo', () => {
    const { container, rerender } = render(<Squares off={[]} />);
    expect(screen.getByRole('heading', { name: 'Cardápio online e QR Code' })).toBeInTheDocument();
    expect(screen.getByText(/iFood, 99Food, Keeta/)).toBeInTheDocument();
    const grid = container.querySelector<HTMLElement>('.st-sq')!;
    // 13 quadrados: sobram 3 lugares na linha de 4 e 2 na de 3.
    expect(grid.style.getPropertyValue('--more4')).toBe('3');
    expect(grid.style.getPropertyValue('--more3')).toBe('2');
    expect(grid).toHaveAttribute('data-odd');

    rerender(<Squares off={['channels']} />);
    expect(screen.queryByText(/iFood, 99Food, Keeta/)).toBeNull();
    // 12 quadrados: o "E mais" fica com a linha inteira.
    expect(grid.style.getPropertyValue('--more4')).toBe('4');
    expect(grid.style.getPropertyValue('--more3')).toBe('3');
    expect(grid).not.toHaveAttribute('data-odd');
  });

  it('as perguntas abrem uma de cada vez', () => {
    render(<Faq />);
    const first = screen.getByRole('button', { name: /O que acontece depois/ });
    const card = screen.getByRole('button', { name: /Preciso de cartão/ });
    expect(first).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(card);
    expect(card).toHaveAttribute('aria-expanded', 'true');
    expect(first).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(card);
    expect(card).toHaveAttribute('aria-expanded', 'false');
  });
});
