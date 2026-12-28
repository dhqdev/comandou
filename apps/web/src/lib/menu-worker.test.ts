import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { APP_BUILD } from './app-version';
import { keepMenuOnDevice, MENU_CACHE, saveMenuFiles } from './menu-worker';

/** Cache Storage de mentira: nome → caminho → texto. */
let store: Map<string, Map<string, string>>;
let server: Record<string, string>;
let asked: string[];
const html = (build: string) => `<meta name="cm-build" content="${build}">`;
const path = (r: string | { url: string }) =>
  new URL(typeof r === 'string' ? r : r.url, window.location.origin).pathname;

const regs: { scope: string; scriptURL: string; unregister: () => Promise<boolean> }[] = [];
const register = vi.fn(async (scriptURL: string, o: { scope: string }) => {
  regs.push({ scope: o.scope, scriptURL, unregister: async () => true });
});

beforeEach(() => {
  store = new Map();
  asked = [];
  server = {
    '/pedir': html(APP_BUILD),
    '/boot.js': 'boot',
    '/app-manifest.js': 'manifesto',
    '/assets/app-1.js': 'app',
    '/assets/app-1.css': 'css',
  };
  regs.length = 0;
  register.mockClear();
  localStorage.clear();
  document.head.innerHTML =
    '<script src="/assets/app-1.js"></script><link rel="stylesheet" href="/assets/app-1.css">' +
    '<link rel="icon" href="/favicon.svg">';
  const get = async (r: string) => {
    asked.push(path(r));
    const body = server[path(r)];
    return new Response(body ?? 'não achei', { status: body === undefined ? 404 : 200 });
  };
  vi.stubGlobal('fetch', vi.fn(get));
  vi.stubGlobal('caches', {
    keys: async () => [...store.keys()],
    delete: async (name: string) => store.delete(name),
    open: async (name: string) => {
      if (!store.has(name)) store.set(name, new Map());
      const files = store.get(name)!;
      return {
        keys: async () => [...files.keys()].map((p) => ({ url: window.location.origin + p })),
        match: async (r: string) => {
          const body = files.get(path(r));
          return body === undefined ? undefined : new Response(body);
        },
        put: async (r: string, res: Response) => void files.set(path(r), await res.text()),
        delete: async (r: { url: string }) => files.delete(path(r)),
        add: async (r: string) => {
          const res = await get(r);
          if (!res.ok) throw new TypeError('não veio');
          files.set(path(r), await res.text());
        },
      };
    },
  });
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: {
      register,
      getRegistration: async () => {
        const r = regs.find((x) => x.scope === '/');
        return r && { active: { scriptURL: r.scriptURL }, unregister: r.unregister };
      },
    },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.useRealTimers();
  document.head.innerHTML = '';
  window.history.replaceState(null, '', '/');
});

const saved = () => [...(store.get(MENU_CACHE)?.keys() ?? [])].sort();

describe('o cardápio guardado no aparelho', () => {
  it('guarda a página, o boot e só os arquivos do app que esta visita baixou', async () => {
    await saveMenuFiles();
    expect(saved()).toEqual([
      '/app-manifest.js',
      '/assets/app-1.css',
      '/assets/app-1.js',
      '/boot.js',
      '/pedir',
    ]);
  });

  it('na mesma versão só acrescenta o que falta, sem pedir de novo', async () => {
    await saveMenuFiles();
    asked = [];
    server['/assets/sacola-1.js'] = 'sacola';
    document.head.insertAdjacentHTML(
      'beforeend',
      '<link rel="modulepreload" href="/assets/sacola-1.js">',
    );
    await saveMenuFiles();
    expect(asked).toEqual(['/assets/sacola-1.js']);
    expect(saved()).toContain('/assets/app-1.js');
  });

  it('versão nova: troca a página e joga fora o que só a antiga usava', async () => {
    store.set(
      MENU_CACHE,
      new Map([
        ['/pedir', html('versão velha')],
        ['/assets/app-1.js', 'app'],
        ['/assets/velho-1.js', 'velho'],
      ]),
    );
    await saveMenuFiles();
    expect(saved()).not.toContain('/assets/velho-1.js');
    expect(store.get(MENU_CACHE)!.get('/pedir')).toBe(html(APP_BUILD));
  });

  it('o servidor já trocou de versão no meio: não guarda uma página que pede outros arquivos', async () => {
    server['/pedir'] = html('mais nova ainda');
    await saveMenuFiles();
    expect(saved()).not.toContain('/pedir');
  });

  it('faltou um arquivo: a página não é guardada', async () => {
    delete server['/assets/app-1.css'];
    await expect(saveMenuFiles()).rejects.toThrow();
    expect(saved()).not.toContain('/pedir');
  });
});

describe('ligar no cardápio', () => {
  const run = async () => {
    vi.stubEnv('DEV', false);
    vi.useFakeTimers();
    const off = keepMenuOnDevice();
    await vi.advanceTimersByTimeAsync(6000);
    off();
  };

  it('registra o do cardápio e solta o app da equipe que a versão antiga guardava', async () => {
    window.history.replaceState(null, '', '/pedir/cardapio');
    const unregister = vi.fn(async () => true);
    regs.push({ scope: '/', scriptURL: 'https://loja/sw.js', unregister });
    store.set('workbox-precache-v2-https://loja/', new Map());
    store.set('comandou-fotos', new Map());
    await run();
    expect(register).toHaveBeenCalledWith('/sw-cardapio.js', { scope: '/ped' });
    expect(unregister).toHaveBeenCalled();
    expect([...store.keys()]).toEqual([MENU_CACHE]);
  });

  it('no aparelho da equipe os dois convivem', async () => {
    window.history.replaceState(null, '', '/pedir');
    localStorage.setItem('cm.staff.app', 'painel');
    const unregister = vi.fn(async () => true);
    regs.push({ scope: '/', scriptURL: 'https://loja/sw.js', unregister });
    await run();
    expect(unregister).not.toHaveBeenCalled();
    expect(register).toHaveBeenCalledOnce();
  });

  it('fora do cardápio (sistema de exemplo do site) não liga', async () => {
    window.history.replaceState(null, '', '/experimente?tela=loja');
    await run();
    expect(register).not.toHaveBeenCalled();
  });
});
