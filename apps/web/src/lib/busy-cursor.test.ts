import { afterEach, describe, expect, it, vi } from 'vitest';
import { BUSY_DELAY_MS, beginBusy, resetBusy, trackBusy, userAsked } from './busy-cursor';

const busy = () => document.documentElement.hasAttribute('data-busy');

describe('rodinha no cursor enquanto carrega (0.352)', () => {
  afterEach(() => {
    resetBusy();
    vi.useRealTimers();
  });

  it('só aparece se a espera passar do tempo mínimo, e some quando tudo termina', () => {
    vi.useFakeTimers();
    const a = beginBusy();
    const b = beginBusy();
    expect(busy()).toBe(false);
    vi.advanceTimersByTime(BUSY_DELAY_MS + 10);
    expect(busy()).toBe(true);
    a();
    a();
    expect(busy()).toBe(true);
    b();
    expect(busy()).toBe(false);
  });

  it('resposta rápida não pisca o cursor', () => {
    vi.useFakeTimers();
    const end = beginBusy();
    vi.advanceTimersByTime(BUSY_DELAY_MS - 50);
    end();
    vi.advanceTimersByTime(BUSY_DELAY_MS);
    expect(busy()).toBe(false);
  });

  it('acompanha uma promessa até o fim, mesmo com erro', async () => {
    vi.useFakeTimers();
    let fail!: (e: Error) => void;
    const p = trackBusy(new Promise((_, r) => (fail = r)));
    vi.advanceTimersByTime(BUSY_DELAY_MS + 10);
    expect(busy()).toBe(true);
    fail(new Error('x'));
    await p.catch(() => undefined);
    expect(busy()).toBe(false);
  });

  it('leitura de fundo não conta; depois de um clique, conta', () => {
    expect(userAsked()).toBe(false);
    window.dispatchEvent(new Event('pointerdown'));
    expect(userAsked()).toBe(true);
  });
});
