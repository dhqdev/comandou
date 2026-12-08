import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { Bento, Devices, Facts, Faq } from './LandingParts';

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
    // Faixa dos apps, brilho do selo, avisos flutuando, digitando, ponto ao vivo e anéis finais.
    for (const name of [
      'st-loop',
      'st-sweep',
      'st-float',
      'st-typing',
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

  it('o bento mostra só as partes ligadas; as outras ligadas viram pílula e o "E mais" fecha a linha', () => {
    const { container, rerender } = render(<Bento off={[]} />);
    expect(screen.getByRole('heading', { name: 'Cardápio online e QR Code' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Atendimento com IA' })).toBeInTheDocument();
    expect(screen.getByText('Reservas')).toBeInTheDocument();
    // Base 4+1+1, partes 2+1+2+1+1+1 = 14: sobram 2 lugares na última linha de 4.
    const grid = container.querySelector<HTMLElement>('.st-bento')!;
    expect(grid.style.getPropertyValue('--more')).toBe('2');

    rerender(<Bento off={['ai', 'reservations', 'store']} />);
    expect(screen.queryByRole('heading', { name: 'Atendimento com IA' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Cardápio online e QR Code' })).toBeNull();
    expect(screen.queryByText('Reservas')).toBeNull();
    // 14 - 1 (IA) - 2 (cardápio) = 11: sobra 1 lugar.
    expect(grid.style.getPropertyValue('--more')).toBe('1');
  });

  it('os fatos tiram os aplicativos quando a parte está desligada', () => {
    const { rerender } = render(<Facts off={[]} />);
    expect(screen.getByText(/iFood, 99Food, Keeta/)).toBeInTheDocument();
    rerender(<Facts off={['channels']} />);
    expect(screen.queryByText(/iFood, 99Food, Keeta/)).toBeNull();
    expect(screen.getByText(/Computador, tablet e celular/)).toBeInTheDocument();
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

  it('as telas trocam pelo clique e pelas setas do teclado', () => {
    render(<Devices />);
    expect(screen.getByRole('img', { name: 'Mapa do salão no notebook' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Tablet' }));
    expect(screen.getByRole('tab', { name: 'Tablet' })).toHaveAttribute('aria-selected', 'true');
    expect(
      screen.getByRole('img', { name: 'App do garçom no tablet deitado' }),
    ).toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole('tab', { name: 'Tablet' }), { key: 'ArrowRight' });
    expect(screen.getByRole('tab', { name: 'Celular' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('img', { name: 'Cozinha no celular' })).toBeInTheDocument();
  });
});
