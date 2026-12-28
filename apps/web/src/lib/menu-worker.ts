import { APP_BUILD } from './app-version';
import { lastStaffApp } from './staff-app';

/*
 * O cardápio no aparelho do cliente: abre sem internet, e na hora quando a rede está ruim, com os
 * arquivos que esta visita já baixou. A página guarda; public/sw-cardapio.js lê. Nada do sistema
 * da equipe entra aqui (quem guarda o app inteiro é o /sw.js, só nas telas da equipe).
 */

/** O mesmo nome e os mesmos caminhos de public/sw-cardapio.js. */
export const MENU_CACHE = 'cm-cardapio';
const WORKER = '/sw-cardapio.js';
const SCOPE = '/ped';
const PAGE = '/pedir';
const WITH_PAGE = ['/boot.js', '/app-manifest.js'];
/** Depois de abrir: espera a primeira tela e as outras telas do cardápio terminarem de baixar. */
const FIRST_MS = 5000;
/** Arquivos copiados por vez, para não disputar o celular com quem está usando. */
const AT_ONCE = 6;

let queue: Promise<unknown> = Promise.resolve();

/** Liga enquanto o cardápio está aberto: guarda pouco depois de abrir e ao sair da tela. */
export function keepMenuOnDevice(): () => void {
  const able =
    'serviceWorker' in navigator &&
    typeof caches !== 'undefined' &&
    // Prévia da Loja online e sistema de exemplo do site: molduras, sempre do servidor.
    window.self === window.top &&
    /^\/pedir(\/|$)/.test(window.location.pathname) &&
    !import.meta.env.DEV;
  if (!able) return () => undefined;
  let ready: Promise<unknown> | undefined;
  const run = () => {
    ready ??= dropStaffApp().then(() => navigator.serviceWorker.register(WORKER, { scope: SCOPE }));
    queue = Promise.all([ready, queue])
      .then(saveMenuFiles)
      // Sem espaço no aparelho, navegação privada: fica sem a cópia, e abre do servidor.
      .catch(() => undefined);
  };
  const timer = window.setTimeout(run, FIRST_MS);
  const onHide = () => {
    if (document.visibilityState === 'hidden') run();
  };
  document.addEventListener('visibilitychange', onHide);
  return () => {
    window.clearTimeout(timer);
    document.removeEventListener('visibilitychange', onHide);
  };
}

const buildOf = (html: string) => /name="cm-build"\s+content="([^"]*)"/.exec(html)?.[1];

/** Guarda o que falta. A página vai por último: só vale com tudo que ela pede já guardado. */
export async function saveMenuFiles(): Promise<void> {
  const cache = await caches.open(MENU_CACHE);
  const files = loadedFiles();
  const have = new Set((await cache.keys()).map((r) => new URL(r.url).pathname));
  const missing = files.filter((f) => !have.has(f));
  for (let i = 0; i < missing.length; i += AT_ONCE)
    await Promise.all(missing.slice(i, i + AT_ONCE).map((f) => cache.add(f)));

  const saved = await cache.match(PAGE);
  if (saved && buildOf(await saved.text()) === APP_BUILD) return;
  // A mesma cópia que abriu esta aba (o navegador ainda tem, quase nunca vai ao servidor).
  const again = { cache: 'force-cache' } as const;
  const page = await fetch(openedUrl(), again);
  // O servidor já entrega outra versão: guarda na próxima visita, com os arquivos dela.
  if (!page.ok || buildOf(await page.clone().text()) !== APP_BUILD) return;
  const extras = await Promise.all(WITH_PAGE.map((f) => fetch(f, again)));
  if (extras.some((r) => !r.ok)) return;
  await Promise.all([cache.put(PAGE, page), ...WITH_PAGE.map((f, i) => cache.put(f, extras[i]!))]);
  // Versão nova guardada: sai o que só a anterior usava.
  const keep = new Set([PAGE, ...WITH_PAGE, ...files]);
  for (const r of await cache.keys()) if (!keep.has(new URL(r.url).pathname)) await cache.delete(r);
}

/** Arquivos do app que esta página já baixou (/assets/, com o resumo do conteúdo no nome). */
function loadedFiles(): string[] {
  const found = [...document.querySelectorAll('script[src], link[href]')].map(
    (el) => el.getAttribute('src') ?? el.getAttribute('href')!,
  );
  for (const e of performance.getEntriesByType('resource')) found.push(e.name);
  const { origin } = window.location;
  const paths = found.map((u) => (u.startsWith(origin) ? u.slice(origin.length) : u));
  return [...new Set(paths)].filter((p) => p.startsWith('/assets/'));
}

/** O endereço que abriu a aba (a tela atual pode ser outra, trocada dentro do app). */
const openedUrl = () => performance.getEntriesByType('navigation')[0]?.name ?? PAGE;

/**
 * Até a 0.389 o cardápio guardava também o app da equipe no celular do cliente. Aparelho em que
 * ninguém da equipe entrou: solta aquele service worker e devolve o espaço.
 */
async function dropStaffApp(): Promise<void> {
  if (lastStaffApp()) return;
  const reg = await navigator.serviceWorker.getRegistration('/');
  const worker = reg?.active ?? reg?.waiting ?? reg?.installing;
  if (!reg || !worker?.scriptURL.endsWith('/sw.js')) return;
  await reg.unregister();
  for (const name of await caches.keys())
    if (name.startsWith('workbox-') || name === 'comandou-fotos') await caches.delete(name);
}
