import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { APP_BUILD } from '../lib/app-version';
import { CALM_MS, VisitorUpdate } from './VisitorUpdate';

const reload = vi.fn();
let serverBuild = APP_BUILD;
let seen: 'visible' | 'hidden' = 'visible';
let path = '/pedir/cardapio';

beforeEach(() => {
  vi.useFakeTimers();
  serverBuild = APP_BUILD;
  seen = 'visible';
  path = '/pedir/cardapio';
  reload.mockClear();
  sessionStorage.clear();
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify({ build: serverBuild }), { status: 200 })),
  );
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => seen });
  const { href, origin } = window.location;
  Object.defineProperty(window, 'location', {
    configurable: true,
    value: {
      href,
      origin,
      reload,
      get pathname() {
        return path;
      },
    },
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  document.body.innerHTML = '';
});

/** Monta com a versão nova já no servidor e a pessoa mexendo na tela. */
async function open() {
  serverBuild = 'outra';
  render(<VisitorUpdate />);
  await act(async () => vi.advanceTimersByTimeAsync(100));
}
const touch = () => window.dispatchEvent(new Event('pointerdown'));
const leave = async () => {
  seen = 'hidden';
  await act(async () => void document.dispatchEvent(new Event('visibilitychange')));
};

describe('VisitorUpdate (cliente do cardápio)', () => {
  it('não recarrega enquanto a pessoa usa', async () => {
    await open();
    for (let i = 0; i < 10; i++) {
      await act(async () => vi.advanceTimersByTimeAsync(CALM_MS / 2));
      touch();
    }
    expect(reload).not.toHaveBeenCalled();
  });

  it('saiu da página: troca sem ninguém ver, uma vez só', async () => {
    await open();
    await leave();
    expect(reload).toHaveBeenCalledOnce();
    await leave();
    expect(reload).toHaveBeenCalledOnce();
  });

  it('parada há um minuto: troca com a tela à vista', async () => {
    await open();
    await act(async () => vi.advanceTimersByTimeAsync(CALM_MS + 20_000));
    expect(reload).toHaveBeenCalledOnce();
  });

  it.each(['/pedir/sacola', '/pedir/produto/abc', '/pedir/conta', '/pedir/mesa/conta', '/criar'])(
    'em %s nunca: tem coisa pela metade',
    async (where) => {
      path = where;
      await open();
      await leave();
      await act(async () => vi.advanceTimersByTimeAsync(10 * CALM_MS));
      expect(reload).not.toHaveBeenCalled();
    },
  );

  it.each(['/pedir', '/pedir/', '/pedir/pedidos', '/pedido/abc123', '/rastreio/abc', '/'])(
    'em %s pode',
    async (where) => {
      path = where;
      await open();
      await leave();
      expect(reload).toHaveBeenCalledOnce();
    },
  );

  it('com janela aberta espera fechar', async () => {
    document.body.innerHTML = '<dialog open></dialog>';
    await open();
    await leave();
    expect(reload).not.toHaveBeenCalled();
    document.body.innerHTML = '';
    await act(async () => vi.advanceTimersByTimeAsync(20_000));
    expect(reload).toHaveBeenCalledOnce();
  });

  it('mesma versão: nada acontece', async () => {
    render(<VisitorUpdate />);
    await act(async () => vi.advanceTimersByTimeAsync(100));
    await leave();
    expect(reload).not.toHaveBeenCalled();
  });
});
