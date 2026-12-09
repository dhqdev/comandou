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
    // Faixa dos apps, brilho do botão, avisos flutuando, ponto ao vivo.
    // 0.384: cupom do PDV, linha do QR Code, logos boiando, digitando e equipe do login.
    for (const name of [
      'st-loop',
      'st-sweep',
      'st-float',
      'st-ring-out',
      'st-pulse',
      'st-tk-row',
      'st-tk-go',
      'st-scan',
      'st-sq-bob',
      'st-dots',
      'st-role',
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

  it('mosaico: tamanhos diferentes e o "E mais" fecha a última linha em 4 e em 3 colunas', () => {
    const { container, rerender } = render(<Squares off={[]} />);
    expect(screen.getByRole('heading', { name: 'Cardápio online e QR Code' })).toBeInTheDocument();
    expect(screen.getByText(/iFood, 99Food, Keeta/)).toBeInTheDocument();
    const grid = container.querySelector<HTMLElement>('.st-sq')!;
    const size = (k: string) =>
      [...grid.querySelectorAll<HTMLElement>(':scope > .st-sq__it')]
        .find((li) => li.querySelector('h3')?.textContent?.includes(k))
        ?.getAttribute('data-size');
    // PDV grande, cardápio alto, login/aplicativos/IA largos; o resto 1 × 1.
    expect(size('PDV')).toBe('big');
    expect(size('Cardápio online')).toBe('tall');
    expect(size('Atendimento com IA')).toBe('wide');
    expect(size('Caixa')).toBeNull();
    // 4 + 2 + 2 × 3 + 8 casas = 20 no notebook (5 linhas cheias) e 2 × 5 + 8 = 18 no tablet:
    // o "E mais" fica com a linha inteira.
    expect(grid.style.getPropertyValue('--more4')).toBe('4');
    expect(grid.style.getPropertyValue('--more3')).toBe('3');
    // Celular: 8 quadrados pequenos andam em pares.
    expect(grid.querySelectorAll('[data-solo]')).toHaveLength(0);

    rerender(<Squares off={['channels']} />);
    expect(screen.queryByText(/iFood, 99Food, Keeta/)).toBeNull();
    // Sem aplicativos (largo): 18 casas no notebook e 16 no tablet.
    expect(grid.style.getPropertyValue('--more4')).toBe('2');
    expect(grid.style.getPropertyValue('--more3')).toBe('2');

    // Sem estoque: sobram 7 pequenos e o último ocupa a linha no celular.
    rerender(<Squares off={['stock']} />);
    const solo = grid.querySelectorAll('[data-solo]');
    expect(solo).toHaveLength(1);
    expect(solo[0]).not.toHaveAttribute('data-size');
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
