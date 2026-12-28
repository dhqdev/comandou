import { afterEach, describe, expect, it } from 'vitest';
import {
  arrivedAnswer,
  cachedMenu,
  dropBootFetches,
  forgetArrived,
  forgetMenus,
  isMenuPath,
  keepSame,
  readBootAnswers,
  saveMenu,
  takeBootFetch,
} from './menu-boot';

afterEach(() => {
  localStorage.clear();
  window.__cmBootFetch = undefined;
});

const asked = (at = Date.now()) => ({ at, res: Promise.resolve(new Response('{}')) });

describe('leituras pedidas pelo boot.js', () => {
  it('cada resposta vale uma vez só, para o mesmo endereço', () => {
    const [menu, account] = [asked(), asked()];
    window.__cmBootFetch = { '/store': menu, '/store/account': account };
    expect(takeBootFetch('/store?mesa=x')).toBeNull();
    expect(takeBootFetch('/store')).toBe(menu.res);
    expect(takeBootFetch('/store')).toBeNull();
    expect(takeBootFetch('/store/account')).toBe(account.res);
  });

  it('resposta antiga (página aberta há muito tempo) é pedida de novo', () => {
    window.__cmBootFetch = { '/store': asked(Date.now() - 60_000) };
    expect(takeBootFetch('/store')).toBeNull();
    expect(window.__cmBootFetch['/store']).toBeUndefined();
  });

  it('entrou na conta: a resposta de antes ("sem conta") não é mais usada', () => {
    window.__cmBootFetch = { '/store/account': asked() };
    dropBootFetches();
    expect(takeBootFetch('/store/account')).toBeNull();
  });
});

describe('último cardápio guardado no aparelho', () => {
  it('guarda e devolve por endereço (online e cada mesa à parte)', () => {
    saveMenu('/store', { name: 'online' });
    saveMenu('/store?mesa=1', { name: 'mesa' });
    expect(cachedMenu('/store')).toEqual({ name: 'online' });
    expect(cachedMenu('/store?mesa=1')).toEqual({ name: 'mesa' });
    expect(cachedMenu('/store?mesa=2')).toBeNull();
  });

  it('cardápio guardado há mais de duas semanas não aparece', () => {
    const at = Date.now() - 15 * 24 * 3_600_000;
    saveMenu('/store', { name: 'velho' }, at);
    expect(cachedMenu('/store')).toBeNull();
  });

  it('cardápio grande demais não ocupa o aparelho', () => {
    saveMenu('/store', { name: 'antigo' });
    saveMenu('/store', { blob: 'x'.repeat(1_600_000) });
    expect(cachedMenu('/store')).toBeNull();
  });

  it('limpar apaga só os cardápios', () => {
    localStorage.setItem('cm-theme', 'dark');
    saveMenu('/store', { a: 1 });
    saveMenu('/store?mesa=1', { a: 2 });
    forgetMenus();
    expect(cachedMenu('/store')).toBeNull();
    expect(cachedMenu('/store?mesa=1')).toBeNull();
    expect(localStorage.getItem('cm-theme')).toBe('dark');
  });

  it('só o /pedir é o cardápio', () => {
    expect(isMenuPath('/pedir')).toBe(true);
    expect(isMenuPath('/pedir/sacola')).toBe(true);
    expect(isMenuPath('/pedido/abc')).toBe(false);
    expect(isMenuPath('/pedidos')).toBe(false);
  });
});

describe('o que chegou antes de o app montar', () => {
  const answer = (body: unknown) => ({
    at: Date.now(),
    res: Promise.resolve(new Response('{}')),
    json: Promise.resolve(body),
  });
  const never = () => ({ ...answer(null), json: new Promise<unknown>(() => undefined) });
  afterEach(() => forgetArrived());

  it('espera o cardápio e leva junto o que mais já veio', async () => {
    let come: (menu: unknown) => void = () => undefined;
    window.__cmBootFetch = {
      '/store?mesa=1': { ...answer(null), json: new Promise((r) => (come = r)) },
      '/store/account': answer({ customer: null }),
      '/store/community/feed?tab=all': never(),
    };
    let ready = false;
    const wait = readBootAnswers().then(() => (ready = true));
    await new Promise((r) => setTimeout(r, 20));
    expect(ready).toBe(false);
    come({ name: 'mesa' });
    await wait;
    expect(arrivedAnswer('/store?mesa=1')).toEqual({ name: 'mesa' });
    expect(arrivedAnswer('/store/account')).toEqual({ customer: null });
    // O feed ainda não veio: não segura a tela, e o app pede do jeito dele.
    expect(arrivedAnswer('/store/community/feed?tab=all')).toBeNull();
    forgetArrived();
    expect(arrivedAnswer('/store?mesa=1')).toBeNull();
  });

  it('com o cardápio da última visita no aparelho, não espera o novo', async () => {
    saveMenu('/store', { name: 'guardado' });
    window.__cmBootFetch = { '/store': never() };
    await readBootAnswers();
    expect(arrivedAnswer('/store')).toBeNull();
    expect(cachedMenu('/store')).toEqual({ name: 'guardado' });
  });

  it('cardápio que não veio (loja fora do ar) não deixa a tela presa', async () => {
    window.__cmBootFetch = { '/store': answer(null) };
    await readBootAnswers();
    expect(arrivedAnswer('/store')).toBeNull();
  });

  it('gravou alguma coisa: o que tinha chegado antes não vale mais', async () => {
    window.__cmBootFetch = { '/store/account': answer({ customer: null }) };
    await readBootAnswers();
    dropBootFetches();
    expect(arrivedAnswer('/store/account')).toBeNull();
  });

  it('resposta igual à que está na tela não refaz a tela', () => {
    const old = { a: 1, list: [1, 2] };
    expect(keepSame({ a: 1, list: [1, 2] })(old)).toBe(old);
    const next = { a: 2, list: [1, 2] };
    expect(keepSame(next)(old)).toBe(next);
  });
});
