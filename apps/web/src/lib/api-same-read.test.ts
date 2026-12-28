import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from './api';

/** Servidor de mentira: responde a lista e conta quantos pedidos chegaram. */
let calls: string[];

beforeEach(() => {
  calls = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      calls.push(`${init?.method ?? 'GET'} ${url}`);
      return Promise.resolve(
        new Response(JSON.stringify([{ id: 'a', n: calls.length }]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

const tick = () => new Promise((r) => setTimeout(r, 1));

describe('leituras iguais no mesmo instante', () => {
  it('três peças da tela pedindo a mesma lista viram um pedido, cada uma com a sua cópia', async () => {
    const [a, b, c] = await Promise.all([
      api<{ id: string }[]>('/table-service/calls'),
      api<{ id: string }[]>('/table-service/calls'),
      api<{ id: string }[]>('/table-service/calls'),
    ]);
    expect(calls).toHaveLength(1);
    expect(b).toEqual(a);
    // Uma tela que mexe na própria lista não muda a da outra.
    b.pop();
    expect(a).toHaveLength(1);
    expect(c).toHaveLength(1);
  });

  it('quem pede depois vai ao servidor, mesmo com a primeira ainda no caminho', async () => {
    const first = api('/tables');
    await tick();
    const second = api('/tables');
    await Promise.all([first, second]);
    expect(calls).toHaveLength(2);
  });

  it('gravação nunca é juntada', async () => {
    await Promise.all([
      api('/orders', { method: 'POST', json: { n: 1 } }),
      api('/orders', { method: 'POST', json: { n: 1 } }),
    ]);
    expect(calls).toHaveLength(2);
  });

  it('erro chega para todas', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(new Response(JSON.stringify({ message: 'Não achei' }), { status: 404 })),
      ),
    );
    const r = await Promise.allSettled([api('/x'), api('/x')]);
    expect(r.map((x) => x.status)).toEqual(['rejected', 'rejected']);
  });
});
