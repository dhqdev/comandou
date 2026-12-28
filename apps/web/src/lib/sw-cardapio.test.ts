import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const code = readFileSync(`${process.cwd()}/public/sw-cardapio.js`, 'utf8');
const HOST = 'https://loja.exemplo.com';

type Handler = (event: unknown) => void;
const page = (body: string, etag = body, status = 200) =>
  new Response(body, { status, headers: { etag: `W/"${etag}"` } });

/** Liga o service worker com um Cache Storage e um servidor de mentira. */
function start(saved: Record<string, Response>, server: (url: string) => Promise<Response>) {
  const on: Record<string, Handler> = {};
  const fetched: string[] = [];
  const self = {
    location: { origin: HOST },
    registration: { navigationPreload: { enable: vi.fn(async () => undefined) } },
    skipWaiting: vi.fn(),
    addEventListener: (name: string, fn: Handler) => (on[name] = fn),
  };
  const caches = {
    match: async (path: string, how: { cacheName: string }) =>
      how.cacheName === 'cm-cardapio' ? saved[path]?.clone() : undefined,
  };
  const fetch = (req: { url: string }) => {
    fetched.push(req.url.replace(HOST, ''));
    return server(req.url.replace(HOST, ''));
  };
  new Function('self', 'caches', 'fetch', code)(self, caches, fetch);
  /** O navegador pede `path`; devolve o texto da resposta ou null (seguiu direto ao servidor). */
  const ask = async (path: string, o: { navigate?: boolean; client?: string } = {}) => {
    let answer: Promise<Response> | null = null;
    on.fetch!({
      request: { url: HOST + path, method: 'GET', mode: o.navigate ? 'navigate' : 'no-cors' },
      clientId: o.navigate ? '' : (o.client ?? 'aba'),
      resultingClientId: o.navigate ? (o.client ?? 'aba') : '',
      preloadResponse: Promise.resolve(undefined),
      waitUntil: () => undefined,
      respondWith: (r: Promise<Response>) => (answer = r),
    });
    return answer ? (await (answer as Promise<Response>)).text() : null;
  };
  return { ask, fetched, on };
}

const SAVED = () => ({
  '/pedir': page('guardada', 'v1'),
  '/boot.js': new Response('boot guardado'),
  '/assets/loja-1.js': new Response('loja guardada'),
});

beforeEach(() => vi.useRealTimers());

describe('service worker do cardápio', () => {
  it('abre com a página do servidor, e só ela', async () => {
    const sw = start(SAVED(), async () => page('nova', 'v2'));
    expect(await sw.ask('/pedir', { navigate: true })).toBe('nova');
    // Página nova: o boot.js dela vem do servidor, não o da guardada.
    expect(await sw.ask('/boot.js')).toBeNull();
  });

  it('a mesma página que está guardada: o boot.js sai do aparelho', async () => {
    const sw = start(SAVED(), async () => page('igual', 'v1'));
    expect(await sw.ask('/pedir/cardapio', { navigate: true })).toBe('igual');
    expect(await sw.ask('/boot.js')).toBe('boot guardado');
    expect(await sw.ask('/boot.js', { client: 'outra aba' })).toBeNull();
  });

  it('sem internet, fora do ar ou trocando de versão: a guardada', async () => {
    for (const server of [
      () => Promise.reject(new TypeError('sem internet')),
      async () => page('erro', 'x', 502),
      async () => page('erro', 'x', 404),
    ]) {
      const sw = start(SAVED(), server);
      expect(await sw.ask('/pedido/abc', { navigate: true })).toBe('guardada');
      expect(await sw.ask('/boot.js')).toBe('boot guardado');
    }
  });

  it('servidor lento: espera um pouco e abre com a guardada', async () => {
    vi.useFakeTimers();
    const sw = start(SAVED(), () => new Promise(() => undefined));
    const opened = sw.ask('/pedir', { navigate: true });
    await vi.advanceTimersByTimeAsync(1500);
    expect(await opened).toBe('guardada');
  });

  it('nada guardado: tudo como sem service worker', async () => {
    const sw = start({}, async () => page('erro', 'x', 502));
    expect(await sw.ask('/pedir', { navigate: true })).toBe('erro');
    const down = start({}, () => Promise.reject(new TypeError('sem internet')));
    await expect(down.ask('/pedir', { navigate: true })).rejects.toThrow('sem internet');
  });

  it('arquivo do app: o guardado; o que falta, do servidor', async () => {
    const sw = start(SAVED(), async (url) => new Response('do servidor ' + url));
    expect(await sw.ask('/assets/loja-1.js')).toBe('loja guardada');
    expect(await sw.ask('/assets/outra.js')).toBe('do servidor /assets/outra.js');
  });

  it('API, fotos, versão e a prévia do painel nunca passam por ele', async () => {
    const sw = start(SAVED(), async () => page('x'));
    expect(await sw.ask('/api/v1/store')).toBeNull();
    expect(await sw.ask('/api/v1/media/3f2b')).toBeNull();
    expect(await sw.ask('/version.json')).toBeNull();
    expect(await sw.ask('/pedir?previa=1', { navigate: true })).toBeNull();
    expect(sw.fetched).toEqual([]);
  });
});
