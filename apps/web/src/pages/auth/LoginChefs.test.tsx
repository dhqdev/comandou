import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthShell, PasswordLine } from './AuthShell';
import { gaze, headTurn, moodOf } from './LoginChefs';

describe('cozinheiros do login: regras puras (0.355)', () => {
  it('pose pelo que está acontecendo na tela', () => {
    expect(moodOf({ field: null, pin: false, oops: false })).toBe('idle');
    expect(moodOf({ field: 'text', pin: false, oops: false })).toBe('watch');
    expect(moodOf({ field: 'password', pin: false, oops: false })).toBe('hide');
    expect(moodOf({ field: 'shown', pin: false, oops: false })).toBe('peek');
    // PIN sendo digitado também é segredo; o erro vence tudo.
    expect(moodOf({ field: null, pin: true, oops: false })).toBe('hide');
    expect(moodOf({ field: 'password', pin: true, oops: true })).toBe('oops');
  });

  it('a pupila vai na direção do ponto, sem sair do olho', () => {
    expect(gaze(0, 0)).toEqual([0, 0]);
    const [x, y] = gaze(-900, 0);
    expect(x).toBe(-6);
    expect(Math.abs(y)).toBe(0);
    const [fx, fy] = gaze(3000, 4000);
    expect(Math.hypot(fx, fy)).toBeLessThanOrEqual(6);
    // Ponto perto anda menos que ponto longe.
    expect(Math.abs(gaze(-40, 0)[0])).toBeLessThan(Math.abs(gaze(-400, 0)[0]));
  });

  it('a cabeça vira pouco, mesmo com o ponto bem longe', () => {
    expect(headTurn(-5000, 5000)).toEqual({ x: -7, y: 4, r: -6 });
    expect(headTurn(0, 0)).toEqual({ x: 0, y: 0, r: 0 });
  });

  it('animações só com transform e opacity, e nada em laço com movimento reduzido', () => {
    const css = readFileSync(join(__dirname, 'login-chefs.css'), 'utf8');
    const frames = css.match(/@keyframes[^{]+\{[\s\S]*?\n\}/g) ?? [];
    expect(frames.length).toBeGreaterThan(5);
    for (const f of frames) {
      const props = [...f.matchAll(/\n\s+([a-z-]+):/g)].map((m) => m[1]);
      for (const p of props) expect(['transform', 'opacity']).toContain(p);
    }
    expect(css).toMatch(
      /prefers-reduced-motion: reduce\)\s*\{\s*\.ck \*,\s*\.ck\s*\{\s*animation: none/,
    );
  });
});

describe('cozinheiros do login na tela', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn((q: string) => ({
        matches: !q.includes('reduced-motion'),
        media: q,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    );
    // jsdom não desenha em canvas: a medida do texto cai na conta aproximada.
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  function Screen({ error }: { error?: boolean }) {
    return (
      <AuthShell title="Entrar">
        <form className="login__form">
          <input type="email" aria-label="E-mail" />
          <PasswordLine aria-label="Senha" />
          {error && (
            <div className="cm-alert cm-alert--danger" role="alert">
              Senha errada
            </div>
          )}
          <button type="submit">Entrar</button>
        </form>
      </AuthShell>
    );
  }

  it('no lugar do celular desenhado ficam os três cozinheiros', () => {
    const { container } = render(<Screen />);
    expect(container.querySelector('.login-phone')).toBeNull();
    expect(container.querySelectorAll('.login__aside [data-chef]')).toHaveLength(3);
    expect(container.querySelector('.ck')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('olham o e-mail, tampam os olhos na senha, espiam com ela à mostra e ficam tristes no erro', async () => {
    const { container, getByLabelText, getByRole, rerender } = render(<Screen />);
    const ck = container.querySelector('.ck') as SVGSVGElement;
    const mood = () => ck.dataset.mood;
    const settle = () => act(() => new Promise((r) => setTimeout(r, 5)));

    act(() => (getByLabelText('E-mail') as HTMLInputElement).focus());
    await settle();
    expect(mood()).toBe('watch');

    act(() => (getByLabelText('Senha') as HTMLInputElement).focus());
    await settle();
    expect(mood()).toBe('hide');

    fireEvent.click(getByRole('button', { name: 'Mostrar senha' }));
    await settle();
    expect(mood()).toBe('peek');

    act(() => (document.activeElement as HTMLElement).blur());
    await settle();
    expect(mood()).toBe('idle');

    rerender(<Screen error />);
    await settle();
    expect(mood()).toBe('oops');
  });

  it('Entrar toca o sino do balcão', () => {
    const { container, getByRole } = render(<Screen />);
    fireEvent.submit(getByRole('button', { name: 'Entrar' }).closest('form')!);
    expect(container.querySelector('.ck')?.hasAttribute('data-ring')).toBe(true);
  });
});
