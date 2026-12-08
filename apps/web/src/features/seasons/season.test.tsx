import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SEASON_KEYS } from '@comandou/shared';
import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  garlandLayout,
  SeasonBadge,
  SeasonChip,
  SeasonGarland,
  SeasonGreeting,
  SeasonProvider,
  SeasonSky,
  skyParticles,
} from './season';
import { SEASON_ART } from './season-art';

const css = readFileSync(join(__dirname, 'seasons.css'), 'utf8');

function setMotion(reduce: boolean) {
  window.matchMedia = ((q: string) => ({
    matches: reduce && q.includes('reduce'),
    media: q,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
    onchange: null,
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}

beforeEach(() => {
  vi.useFakeTimers({
    toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'],
  });
  // 08/12/2026 meio-dia em São Paulo: Natal em 16 dias, Ano Novo depois.
  vi.setSystemTime(new Date('2026-12-08T15:00:00Z'));
  localStorage.clear();
  sessionStorage.clear();
  setMotion(false);
});
afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = '';
});

describe('peças das épocas', () => {
  it('a saudação diz quantos dias faltam e qual vem depois', () => {
    render(
      <SeasonProvider allowed={['natal', 'ano-novo']}>
        <SeasonGreeting />
      </SeasonProvider>,
    );
    expect(screen.getByText('Faltam 16 dias para o Natal')).toBeTruthy();
    expect(screen.getByText(/Depois: Ano Novo em 31\/12/)).toBeTruthy();
  });

  it('sem época liberada, nada aparece', () => {
    const { container } = render(
      <SeasonProvider allowed={[]}>
        <SeasonGreeting />
        <SeasonChip />
        <SeasonBadge />
        <SeasonGarland />
      </SeasonProvider>,
    );
    expect(container.innerHTML).toBe('');
  });

  it('só a época liberada enfeita (Ano Novo sem o Natal)', () => {
    render(
      <SeasonProvider allowed={['ano-novo']}>
        <SeasonChip />
      </SeasonProvider>,
    );
    expect(screen.getByText('23 dias para o Ano Novo')).toBeTruthy();
  });

  it('?epoca= no endereço mostra a época como prévia', () => {
    window.history.replaceState(null, '', '/?epoca=junina');
    render(
      <SeasonProvider allowed={[]}>
        <SeasonBadge />
      </SeasonProvider>,
    );
    expect(document.querySelector('.ssn-badge[data-season="junina"]')).toBeTruthy();
    window.history.replaceState(null, '', '/?epoca=nenhuma');
    document.body.innerHTML = '';
    render(
      <SeasonProvider allowed={[]}>
        <SeasonBadge />
      </SeasonProvider>,
    );
    expect(document.querySelector('.ssn-badge')).toBeNull();
    window.history.replaceState(null, '', '/');
  });

  it('enfeites não são lidos pelo leitor de tela', () => {
    render(
      <SeasonProvider forced="natal">
        <SeasonBadge />
        <SeasonGarland />
      </SeasonProvider>,
    );
    for (const el of document.querySelectorAll('.ssn-badge, .ssn-garland'))
      expect(el.getAttribute('aria-hidden')).toBe('true');
  });
});

describe('chuva da época', () => {
  it('toca uma vez por dia neste aparelho e some sozinha', () => {
    const view = () =>
      render(
        <SeasonProvider allowed={['natal']}>
          <SeasonSky />
        </SeasonProvider>,
      );
    const first = view();
    expect(document.querySelectorAll('.ssn-sky__p').length).toBeGreaterThan(0);
    act(() => void vi.advanceTimersByTime(7_100));
    expect(document.querySelector('.ssn-sky')).toBeNull();
    first.unmount();
    // Abriu de novo no mesmo dia: não chove outra vez.
    view();
    expect(document.querySelector('.ssn-sky')).toBeNull();
  });

  it('não aparece com "reduzir movimento"', () => {
    setMotion(true);
    render(
      <SeasonProvider allowed={['natal']}>
        <SeasonSky />
      </SeasonProvider>,
    );
    expect(document.querySelector('.ssn-sky')).toBeNull();
  });

  it('partículas espalhadas pela largura toda, sem sorteio', () => {
    const p = skyParticles(18);
    expect(p).toEqual(skyParticles(18));
    expect(Math.min(...p.map((x) => x.left))).toBeLessThan(15);
    expect(Math.max(...p.map((x) => x.left))).toBeGreaterThan(85);
    for (const x of p) expect(x.dur + x.delay).toBeLessThan(7);
  });
});

describe('varal', () => {
  it('espalha as peças dentro da largura, em curva', () => {
    for (const key of SEASON_KEYS) {
      const { rope, items } = garlandLayout(390, key);
      expect(rope.startsWith('M0 3')).toBe(true);
      expect(items.length).toBeGreaterThan(3);
      for (const it of items) {
        expect(it.x).toBeGreaterThan(0);
        expect(it.x).toBeLessThan(390);
        expect(it.y).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it('cada época tem desenho, enfeite, peças e cores', () => {
    for (const key of SEASON_KEYS) {
      const art = SEASON_ART[key];
      expect(art.ornaments.length).toBeGreaterThanOrEqual(3);
      expect(art.colors.length).toBeGreaterThanOrEqual(3);
      expect(typeof art.Icon).toBe('function');
      expect(typeof art.Badge).toBe('function');
    }
  });
});

describe('movimento (seasons.css)', () => {
  it('as animações só mexem em transform (nunca opacidade, que piscava a tela no iPhone)', () => {
    const frames = [...css.matchAll(/@keyframes\s+(ssn-[\w-]+)\s*{([\s\S]*?)\n}/g)];
    expect(frames.length).toBeGreaterThan(10);
    for (const [, name, body] of frames) {
      const props = [...body.matchAll(/([a-z-]+)\s*:/g)].map((m) => m[1]);
      expect({ name, props: props.filter((p) => p !== 'transform') }).toEqual({ name, props: [] });
    }
  });

  it('toda animação mora dentro de "reduzir movimento" desligado', () => {
    const start = css.indexOf('@media (prefers-reduced-motion: no-preference)');
    const end = css.indexOf('@keyframes');
    expect(start).toBeGreaterThan(0);
    const outside = css.slice(0, start) + css.slice(end).replace(/@keyframes[\s\S]*?\n}/g, '');
    expect(outside).not.toMatch(/animation(-name)?\s*:/);
  });

  it('nada dos enfeites recebe toque', () => {
    for (const sel of ['.ssn-badge', '.ssn-garland', '.ssn-sky'])
      expect(css).toMatch(new RegExp(`\\${sel} {[^}]*pointer-events: none`));
  });
});
