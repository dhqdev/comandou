import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthShell, PasswordLine } from './AuthShell';
import {
  CHEFS,
  ChefSim,
  FORE,
  Spring,
  UPPER,
  gaze,
  headPoint,
  moodOf,
  mouthShape,
  reach,
} from './chef-rig';

/** Sorteio fixo: o teste não depende da sorte das piscadas. */
const fixed = () => 0.5;
const leo = CHEFS.find((c) => c.id === 'leo')!;

/** Anda o relógio de um cozinheiro em quadros de 1/60 s. */
function run(sim: ChefSim, from: number, seconds: number) {
  let t = from;
  for (let i = 0; i < seconds * 60; i++) {
    t += 1 / 60;
    sim.step(t, 1 / 60);
  }
  return t;
}

describe('cozinheiros do login: esqueleto e física (0.356)', () => {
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
    expect(gaze(-900, 0)[0]).toBe(-6);
    const [fx, fy] = gaze(3000, 4000);
    expect(Math.hypot(fx, fy)).toBeLessThanOrEqual(6);
    expect(Math.abs(gaze(-40, 0)[0])).toBeLessThan(Math.abs(gaze(-400, 0)[0]));
  });

  it('a mola passa do ponto e volta (sobra de movimento) e para no alvo', () => {
    const s = new Spring(0, 170, 10);
    s.target = 10;
    let max = 0;
    for (let i = 0; i < 240; i++) {
      s.step(1 / 60);
      max = Math.max(max, s.x);
    }
    expect(max).toBeGreaterThan(10.5);
    expect(s.x).toBeCloseTo(10, 1);
  });

  it('braço de dois ossos: cotovelo no tamanho certo e dobrando para o lado pedido', () => {
    const s = { x: 86, y: 116 };
    const h = { x: 40, y: 150 };
    const out = reach(s, h, UPPER, FORE, { x: 1, y: 0.8 });
    expect(Math.hypot(out.x - s.x, out.y - s.y)).toBeCloseTo(UPPER, 3);
    expect(Math.hypot(out.x - h.x, out.y - h.y)).toBeCloseTo(FORE, 3);
    expect(out.x).toBeGreaterThan(s.x); // cotovelo para fora
    const inn = reach(s, h, UPPER, FORE, { x: -1, y: -0.8 });
    expect(inn.x).toBeLessThan(out.x);
  });

  it('a boca muda de forma: risco fechado, "o" aberto e arco triste', () => {
    const closed = mouthShape(0.6, 0.1, 0);
    const open = mouthShape(0, 0.8, -0.5);
    const sad = mouthShape(-0.85, 0.1, 0);
    expect(open.bottom - open.top).toBeGreaterThan((closed.bottom - closed.top) * 2);
    // Triste: os cantos ficam abaixo do meio do lábio.
    expect(-(-0.85) * 5).toBeGreaterThan(sad.top);
  });

  it('na senha as mãos sobem até os olhos e as pálpebras fecham; voltam ao balcão depois', () => {
    const sim = new ChefSim(leo, false, fixed);
    let t = run(sim, 0, 1);
    sim.setMood('hide', t);
    t = run(sim, t, 1.5);
    const eye = headPoint({ x: 26, y: 2 }, sim.frame.head);
    const hand = sim.frame.arms[1].h;
    expect(Math.hypot(hand.x - eye.x, hand.y - eye.y)).toBeLessThan(50);
    expect(sim.frame.lids[1]).toBeGreaterThan(0.9);
    sim.setMood('watch', t);
    t = run(sim, t, 1.5);
    expect(sim.frame.arms[1].h.y).toBeGreaterThan(120);
    expect(sim.frame.lids[1]).toBeLessThan(0.2);
  });

  it('antes de subir as mãos elas descem um pouco (preparo)', () => {
    const sim = new ChefSim(leo, false, fixed);
    let t = run(sim, 0, 1);
    const rest = sim.frame.arms[1].h.y;
    sim.setMood('hide', t);
    let lowest = rest;
    for (let i = 0; i < 9; i++) {
      t += 1 / 60;
      sim.step(t, 1 / 60);
      lowest = Math.max(lowest, sim.frame.arms[1].h.y);
    }
    expect(lowest).toBeGreaterThan(rest + 1);
  });

  it('com movimento reduzido a pose troca de uma vez, sem respirar', () => {
    const sim = new ChefSim(leo, true, fixed);
    sim.setMood('hide', 0);
    sim.step(0.016, 0.016);
    expect(sim.frame.lids[0]).toBe(1);
    const y = sim.frame.body.y;
    run(sim, 0.016, 2);
    expect(sim.frame.body.y).toBe(y);
  });

  it('cenário só com transform e opacity, e parado com movimento reduzido', () => {
    const css = readFileSync(join(__dirname, 'login-chefs.css'), 'utf8');
    const frames = css.match(/@keyframes[^{]+\{[\s\S]*?\n\}/g) ?? [];
    expect(frames.length).toBeGreaterThan(4);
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

  it('três cozinheiros com esqueleto, já desenhados no primeiro quadro', () => {
    const { container } = render(<Screen />);
    expect(container.querySelector('.login-phone')).toBeNull();
    const chefs = container.querySelectorAll('.login__aside [data-chef]');
    expect(chefs).toHaveLength(3);
    expect(container.querySelector('.ck')?.getAttribute('aria-hidden')).toBe('true');
    for (const c of chefs) {
      // Braço do ombro ao punho passando pelo cotovelo, e a mão posicionada.
      expect(c.querySelector('[data-part="arm-r"] [data-a="sleeve"]')?.getAttribute('d')).toMatch(
        /^M[-\d.]+ [-\d.]+L[-\d.]+ [-\d.]+L[-\d.]+ [-\d.]+$/,
      );
      expect(
        c.querySelector('[data-part="arm-l"] [data-a="hand"]')?.getAttribute('transform'),
      ).toMatch(/translate\(.+\) rotate\(.+\) scale\(-1 1\)/);
      expect(c.querySelector('[data-part="head"]')?.getAttribute('transform')).toMatch(/scale/);
    }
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
