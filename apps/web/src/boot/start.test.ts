import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PublicMenu } from '../pages/public/store';
import { h, patch } from './dom';
import { start, twinOf } from './start';

const MENU = {
  restaurant: { name: 'Casa', slug: 'casa', logoUrl: null, coverUrl: null },
  store: {
    isOpen: true,
    schedule: null,
    acceptsDelivery: true,
    acceptsPickup: true,
    deliveryFee: '7.00',
    minOrder: '0.00',
    etaMin: 30,
    etaMax: 45,
  },
  mode: 'online',
  appearance: { theme: 'auto', headline: null, accountsEnabled: true, chatEnabled: true },
  community: null,
  banners: [],
  popular: [],
  categories: [
    {
      id: 'c1',
      name: 'Burgers',
      imageUrl: null,
      products: [
        {
          id: 'p1',
          name: 'Burger da casa',
          description: null,
          price: '39.90',
          soldOut: false,
          imageUrl: null,
          featured: false,
          badge: null,
          optionGroups: [],
        },
      ],
    },
  ],
} as unknown as PublicMenu;

const calls = (store: Promise<PublicMenu | null>) => ({
  path: '/store',
  store,
  brand: Promise.resolve(null),
});
const first = () => document.getElementById('cm-first');
const root = () => document.getElementById('root')!;
/** O app monta a tela dele no lugar do esqueleto. */
const mount = (html: string) => {
  root().innerHTML = html;
};

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  localStorage.clear();
  sessionStorage.clear();
  document.head.innerHTML = '';
  document.body.innerHTML = '<div id="root"><div id="cm-boot"></div></div>';
  history.replaceState(null, '', '/pedir/cardapio');
  Element.prototype.scrollTo = () => undefined;
});
afterEach(() => {
  vi.useRealTimers();
  delete document.documentElement.dataset.first;
});

describe('Abertura do cardápio no celular', () => {
  it('mostra o cardápio que chegou e sai quando o app monta a mesma tela', async () => {
    start(calls(Promise.resolve(MENU)));
    await vi.waitFor(() => expect(first()).toHaveTextContent('R$ 39,90'));
    expect(document.documentElement.dataset.first).toBe('');
    // O app chegou, mas uma parte da tela dele ainda baixa: a primeira tela fica.
    mount('<main class="sf"><div data-screen-loading hidden></div></main>');
    await vi.advanceTimersByTimeAsync(2000);
    expect(first()).not.toBeNull();
    mount('<main class="sf"><h1>Cardápio</h1></main>');
    await vi.advanceTimersByTimeAsync(2000);
    expect(first()).toBeNull();
    expect(document.documentElement.dataset.first).toBeUndefined();
  });

  it('não segura o app para sempre se uma parte dele não chegar', async () => {
    start(calls(Promise.resolve(MENU)));
    await vi.waitFor(() => expect(first()).not.toBeNull());
    mount('<main class="sf"><div data-screen-loading hidden></div></main>');
    await vi.advanceTimersByTimeAsync(10_000);
    expect(first()).toBeNull();
  });

  it('o toque dado antes de o app chegar vale quando ele chega', async () => {
    start(calls(Promise.resolve(MENU)));
    await vi.waitFor(() => expect(first()).not.toBeNull());
    first()!.querySelector<HTMLElement>('[aria-label="Adicionar Burger da casa"]')!.click();
    expect(document.documentElement.dataset.first).toBe('espera');
    const added = vi.fn();
    root().addEventListener('click', (e) => added((e.target as Element).textContent));
    mount(
      '<main class="sf"><button class="addbtn" aria-label="Adicionar Burger da casa">+</button></main>',
    );
    await vi.advanceTimersByTimeAsync(2000);
    expect(first()).toBeNull();
    expect(added).toHaveBeenCalledExactlyOnceWith('+');
  });

  it('toque antigo não é repetido', async () => {
    start(calls(Promise.resolve(MENU)));
    await vi.waitFor(() => expect(first()).not.toBeNull());
    first()!.querySelector<HTMLElement>('.addbtn')!.click();
    await vi.advanceTimersByTimeAsync(12_000);
    const added = vi.fn();
    root().addEventListener('click', added);
    mount(
      '<main class="sf"><button class="addbtn" aria-label="Adicionar Burger da casa">+</button></main>',
    );
    await vi.advanceTimersByTimeAsync(2000);
    expect(first()).toBeNull();
    expect(added).not.toHaveBeenCalled();
  });

  it('sem o cardápio (loja fora do ar) ou com o app já na tela, não aparece', async () => {
    start(calls(Promise.resolve(null)));
    await vi.advanceTimersByTimeAsync(1000);
    expect(first()).toBeNull();
    mount('<main class="sf"></main>');
    start(calls(Promise.resolve(MENU)));
    await vi.advanceTimersByTimeAsync(1000);
    expect(first()).toBeNull();
  });

  it('enquanto a primeira tela está à vista, o app não puxa a página para o alto', async () => {
    const real = window.scrollTo;
    const spy = vi.fn();
    window.scrollTo = spy;
    start(calls(Promise.resolve(MENU)));
    await vi.waitFor(() => expect(first()).not.toBeNull());
    window.scrollTo({ top: 0 });
    expect(spy).not.toHaveBeenCalled();
    mount('<main class="sf"></main>');
    await vi.advanceTimersByTimeAsync(2000);
    window.scrollTo({ top: 5 });
    expect(spy).toHaveBeenLastCalledWith({ top: 5 });
    window.scrollTo = real;
  });
});

describe('twinOf', () => {
  it('acha a mesma peça pelo nome e, entre iguais, pela ordem', () => {
    const list = () =>
      h(
        'div',
        null,
        ['A', 'B', 'A'].map((n) => h('button.addbtn', { 'aria-label': `Adicionar ${n}` }, '+')),
      );
    const from = list();
    const to = list();
    to.prepend(h('button', { 'aria-label': 'Adicionar A' }, '+'));
    expect(twinOf(from.children[2]!, from, to)).toBe(to.children[3]);
    expect(twinOf(from.children[1]!, from, to)).toBe(to.children[2]);
    expect(twinOf(h('button.addbtn', { 'aria-label': 'Adicionar C' }), from, to)).toBeNull();
  });
});

describe('patch', () => {
  it('troca só o que mudou: a foto carregada e o resto da lista ficam', () => {
    const card = (price: string, src: string) =>
      h('article.pcard', null, h('div.ph', null, h('img', { src })), h('strong', null, price));
    const now = h('div', null, card('R$ 10,00', '/a.jpg'), card('R$ 20,00', '/b.jpg'));
    const [one, two] = [...now.children] as [Element, Element];
    const img = one.querySelector('img');
    img!.dataset.ready = 'true';
    patch(now, h('div', null, card('R$ 11,00', '/a.jpg'), card('R$ 20,00', '/c.jpg')));
    expect(now.children[0]).toBe(one);
    expect(one).toHaveTextContent('R$ 11,00');
    expect(one.querySelector('img')).toBe(img);
    expect(two.querySelector('img')).toHaveAttribute('src', '/c.jpg');
  });

  it('acrescenta e tira do fim da lista', () => {
    const list = (...names: string[]) =>
      h(
        'ul',
        null,
        names.map((n) => h('li', null, n)),
      );
    const now = list('a', 'b');
    patch(now, list('a', 'b', 'c'));
    expect(now.textContent).toBe('abc');
    patch(now, list('a'));
    expect(now.textContent).toBe('a');
  });
});
