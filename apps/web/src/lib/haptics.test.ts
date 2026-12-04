import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ANDROID_PATTERN, haptic, installHaptics, IOS_TICKS } from './haptics';

const coarse = (on: boolean) =>
  vi.stubGlobal(
    'matchMedia',
    (q: string) => ({ matches: on && q.includes('coarse') }) as MediaQueryList,
  );

describe('vibração no toque', () => {
  let vibrate: ReturnType<typeof vi.fn>;
  let off = () => {};
  beforeEach(() => {
    vibrate = vi.fn();
    Object.defineProperty(navigator, 'vibrate', { value: vibrate, configurable: true });
    coarse(true);
  });
  afterEach(() => {
    off();
    vi.unstubAllGlobals();
    vi.useRealTimers();
    document.body.innerHTML = '';
  });

  it('cada ocasião tem o seu desenho', () => {
    haptic('like');
    haptic('error');
    expect(vibrate.mock.calls).toEqual([[ANDROID_PATTERN.like], [ANDROID_PATTERN.error]]);
    // Os desenhos são diferentes entre si (no Android e no iPhone).
    const a = new Set(Object.values(ANDROID_PATTERN).map((v) => JSON.stringify(v)));
    expect(a.size).toBeGreaterThanOrEqual(7);
    expect(IOS_TICKS.error.length).toBe(3);
  });

  it('todo botão tocado no celular dá o tique leve; desativado não', async () => {
    off = installHaptics();
    document.body.innerHTML =
      '<button id="a">ok</button><button id="b" disabled>não</button><div id="c">texto</div><span role="tab" id="t">aba</span>';
    await new Promise((r) => setTimeout(r, 100));
    document.getElementById('a')!.click();
    expect(vibrate).toHaveBeenLastCalledWith(ANDROID_PATTERN.tap);
    vibrate.mockClear();
    await new Promise((r) => setTimeout(r, 100));
    document.getElementById('c')!.click();
    document.getElementById('b')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(vibrate).not.toHaveBeenCalled();
    document.getElementById('t')!.click();
    expect(vibrate).toHaveBeenLastCalledWith(ANDROID_PATTERN.select);
  });

  it('a ocasião própria do toque não vibra duas vezes', async () => {
    off = installHaptics();
    document.body.innerHTML = '<button id="a">curtir</button>';
    await new Promise((r) => setTimeout(r, 100));
    const btn = document.getElementById('a')!;
    btn.addEventListener('click', () => haptic('like'));
    btn.click();
    expect(vibrate.mock.calls).toEqual([[ANDROID_PATTERN.like]]);
  });

  it('no computador (mouse) o tique geral não vibra', async () => {
    coarse(false);
    off = installHaptics();
    document.body.innerHTML = '<button id="a">ok</button>';
    await new Promise((r) => setTimeout(r, 100));
    document.getElementById('a')!.click();
    expect(vibrate).not.toHaveBeenCalled();
  });

  it('no iPhone (sem vibrate) toca o interruptor escondido uma vez por tique', () => {
    vi.useFakeTimers();
    Object.defineProperty(navigator, 'vibrate', { value: undefined, configurable: true });
    const clicks = vi.fn();
    document.addEventListener('click', (e) => {
      if ((e.target as Element).closest?.('[data-haptic]')) clicks();
    });
    haptic('error');
    vi.advanceTimersByTime(400);
    // O clique no <label> chega também no campo dele: 2 eventos por tique.
    expect(clicks.mock.calls.length).toBe(IOS_TICKS.error.length * 2);
  });
});
