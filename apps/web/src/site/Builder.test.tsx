import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { askCompose, Builder } from './Builder';
import { COMPOSE_HASH, type SiteConfig } from './host';

const CONFIG: SiteConfig = {
  site: true,
  signup: true,
  trialDays: 20,
  demoUrl: null,
  salesContact: '',
  ai: true,
};

beforeAll(() => {
  // O jsdom não tem matchMedia; "reduzir movimento" ligado deixa o panda e o campo parados.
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

/** O CSS do site sem comentários, com o corpo de cada @keyframes e o de "reduzir movimento". */
function siteCss() {
  const css = ['site.css', 'landing.css']
    .map((f) => readFileSync(join(__dirname, f), 'utf8'))
    .join('\n')
    .replace(/\/\*[\s\S]*?\*\//g, '');
  const block = (at: number) => {
    const open = css.indexOf('{', at);
    let depth = 0;
    for (let j = open; j < css.length; j++) {
      if (css[j] === '{') depth++;
      else if (css[j] === '}' && --depth === 0) return css.slice(open + 1, j);
    }
    return '';
  };
  const at = (name: string) => css.indexOf(`@keyframes ${name} {`);
  const keyframes = (name: string) => (at(name) < 0 ? '' : block(at(name)));
  const reduce = [...css.matchAll(/@media \(prefers-reduced-motion: reduce\)/g)]
    .map((m) => block(m.index))
    .join('\n');
  return { css, keyframes, reduce };
}

/*
 * Topo do site (0.285.2, pedido do dono): sem o celular ao lado, a barra de criar fica no meio e
 * ganha os efeitos (luz no contorno, brilho no botão e o panda espiando; sem brilho em volta desde a
 * 0.364).
 */
describe('Barra de criar do topo do site', () => {
  afterEach(cleanup);

  it('fica pronta (contorno aceso, brilho no botão) só com algo para mandar', () => {
    const { container } = render(<Builder config={CONFIG} />);
    const bar = container.querySelector('.st-build')!;
    const field = screen.getByLabelText('Conte sobre o seu restaurante');
    expect(bar).not.toHaveAttribute('data-ready');
    expect(screen.getByRole('button', { name: /Criar meu restaurante/ })).toBeInTheDocument();

    fireEvent.change(field, { target: { value: 'Pastel de carne 12' } });
    expect(bar).toHaveAttribute('data-ready');
    expect(screen.getByRole('button', { name: /Criar com IA/ })).toBeInTheDocument();

    fireEvent.change(field, { target: { value: '   ' } });
    expect(bar).not.toHaveAttribute('data-ready');
  });

  it('vazia, o Enter não manda e o botão só chama a atenção para a barra (0.357)', () => {
    const { container } = render(<Builder config={CONFIG} />);
    const bar = container.querySelector('.st-build')!;
    const field = screen.getByLabelText('Conte sobre o seu restaurante');
    const before = window.location.pathname;
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(bar).not.toHaveAttribute('data-call');
    expect(window.location.pathname).toBe(before);
    const button = screen.getByRole('button', { name: /Criar meu restaurante/ });
    expect(button).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(button);
    expect(window.location.pathname).toBe(before);
    expect(bar).toHaveAttribute('data-call');
    expect(document.activeElement).toBe(field);
  });

  it('"Testar grátis" do menu e o /#comecar da página de preços chamam a barra', () => {
    vi.useFakeTimers();
    try {
      const first = render(<Builder config={CONFIG} />);
      const bar = () => first.container.querySelector('.st-build')!;
      act(() => askCompose());
      expect(bar()).toHaveAttribute('data-call');
      act(() => void vi.advanceTimersByTime(1300));
      expect(bar()).not.toHaveAttribute('data-call');
      first.unmount();

      window.history.replaceState(null, '', `/${COMPOSE_HASH}`);
      const again = render(<Builder config={CONFIG} />);
      expect(window.location.hash).toBe('');
      act(() => void vi.advanceTimersByTime(400));
      expect(again.container.querySelector('.st-build')).toHaveAttribute('data-call');
    } finally {
      vi.useRealTimers();
    }
  });

  it('o panda espia atrás da barra, fica feliz com o anexo e dorme com o cadastro fechado', () => {
    const { container, unmount } = render(<Builder config={CONFIG} />);
    const panda = () => container.querySelector('.st-build__peek svg');
    expect(panda()).toHaveAttribute('data-mood', 'idle');
    const input = container.querySelector<HTMLInputElement>('input[type=file]')!;
    fireEvent.change(input, {
      target: { files: [new File(['x'], 'cardapio.png', { type: 'image/png' })] },
    });
    expect(screen.getByRole('button', { name: 'Ver cardapio.png' })).toBeInTheDocument();
    expect(screen.getByText('Foto · PNG')).toBeInTheDocument();
    // Qualquer arquivo entra (0.350.2): Word vira "Documento", com a prévia ao tocar.
    fireEvent.change(input, {
      target: { files: [new File(['x'], 'cardapio.docx', { type: '' })] },
    });
    expect(screen.getByText('Documento · DOCX')).toBeInTheDocument();
    expect(container.querySelector('.st-build')).toHaveAttribute('data-ready');
    expect(panda()).toHaveAttribute('data-mood', 'happy');
    unmount();

    const closed = render(<Builder config={{ ...CONFIG, signup: false }} />);
    expect(closed.container.querySelector('.st-build__peek svg')).toHaveAttribute(
      'data-mood',
      'sleep',
    );
    expect(screen.getByLabelText('Conte sobre o seu restaurante')).toBeDisabled();
  });

  it('a aurora só gira com transform (0.358.1) e para quando precisa', () => {
    const { css, keyframes, reduce } = siteCss();
    // Em laço, nada de opacidade (no iPhone o Safari esmaecia a tela inteira): só transform. A
    // aurora gira a imagem pronta (nada de ângulo registrado redesenhando o degradê a cada quadro).
    expect(keyframes('st-aurora')).toMatch(/transform:\s*rotate\(1turn\)/);
    for (const name of ['st-aurora', 'st-shine', 'st-twinkle']) {
      const props = [...keyframes(name).matchAll(/([a-z-]+)\s*:/g)].map((m) => m[1]);
      expect(props.length, name).toBeGreaterThan(0);
      expect(
        props.every((p) => p === 'transform'),
        name,
      ).toBe(true);
    }
    expect(css).not.toMatch(/@property --st-beam/);
    // O contorno corre no degradê; o brilho desfocado em volta saiu (0.364, pedido do David).
    expect(css).toMatch(/\.st-build__beam::before\s*{[^}]*conic-gradient/);
    expect(css).not.toContain('st-build__halo');
    // Com "reduzir movimento", tudo parado.
    for (const sel of [
      '.st-build__beam::before',
      '.st-hero .st-build__go::after',
      '.st-build__spark',
      '.st-build__spot',
    ])
      expect(reduce, sel).toContain(sel);
    // Fora da tela, pausado.
    expect(css).toMatch(
      /\.st-build\[data-off\] \.st-build__beam::before,[\s\S]*?animation-play-state:\s*paused/,
    );
  });

  it('a barra é maior e a letra do campo também, no computador e no celular (0.358.1)', () => {
    const { css } = siteCss();
    expect(css).toMatch(/\.st-hero \.st-build\s*{[^}]*width:\s*min\(100%,\s*860px\)/);
    // No celular, a letra nunca abaixo de 16px (o iPhone daria zoom no campo).
    const phone = css.slice(css.indexOf('@media (max-width: 620px)', css.indexOf('st-aurora')));
    const size = phone.match(/\.st-hero \.st-compose__text\s*{[^}]*font-size:\s*([\d.]+)rem/);
    expect(Number(size?.[1])).toBeGreaterThanOrEqual(1.0625);
  });

  it('sem o brilho em volta da barra (0.364)', () => {
    const { container } = render(<Builder config={CONFIG} />);
    expect(container.querySelector('.st-build__halo')).toBeNull();
  });

  it('arquivo solto em qualquer lugar da página vai para a barra e o cursor volta ao campo', () => {
    render(
      <>
        <footer data-testid="longe">rodapé</footer>
        <Builder config={CONFIG} />
      </>,
    );
    Element.prototype.scrollIntoView ??= () => undefined;
    const file = new File(['x'], 'cardapio.png', { type: 'image/png' });
    const dataTransfer = { types: ['Files'], files: [file], dropEffect: 'none' };
    const far = screen.getByTestId('longe');
    fireEvent.dragEnter(far, { dataTransfer });
    expect(document.querySelector('.st-page-drop')).not.toBeNull();
    fireEvent.dragOver(far, { dataTransfer });
    fireEvent.drop(far, { dataTransfer });
    expect(document.querySelector('.st-page-drop')).toBeNull();
    expect(screen.getByText('cardapio.png')).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByLabelText('Conte sobre o seu restaurante'));
  });

  it('o aviso some quando o arquivo sai da janela sem soltar', () => {
    render(<Builder config={CONFIG} />);
    const dataTransfer = { types: ['Files'], files: [] };
    fireEvent.dragEnter(document.body, { dataTransfer });
    expect(document.querySelector('.st-page-drop')).not.toBeNull();
    fireEvent.dragLeave(document.body, { dataTransfer });
    expect(document.querySelector('.st-page-drop')).toBeNull();
  });

  it('com o cadastro fechado, soltar arquivo não faz nada', () => {
    render(<Builder config={{ ...CONFIG, signup: false }} />);
    fireEvent.dragEnter(document.body, { dataTransfer: { types: ['Files'], files: [] } });
    expect(document.querySelector('.st-page-drop')).toBeNull();
  });
});
