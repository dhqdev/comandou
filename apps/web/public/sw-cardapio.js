/*
 * Service worker do cardápio do cliente (/pedir e /pedido), pequeno de propósito: o celular do
 * cliente não guarda o sistema da equipe (esse é o /sw.js, com as telas que ele nunca abre).
 *
 * Quem guarda os arquivos é a própria página, com o que ela já baixou (src/lib/menu-worker.ts).
 * Aqui só se lê:
 * - abrir a página: a do servidor; se ele demorar ou não responder, a que está guardada;
 * - boot.js e app-manifest.js: os guardados, quando a página aberta é a mesma que está guardada
 *   (uma ida ao servidor a menos antes do primeiro desenho);
 * - arquivos de /assets/ (mudou o conteúdo, muda o nome): o guardado, senão o do servidor.
 * API, fotos e vídeos seguem direto: as fotos já valem um ano no próprio navegador.
 */
const CACHE = 'cm-cardapio';
const PAGE = '/pedir';
const WITH_PAGE = ['/boot.js', '/app-manifest.js'];
/** Quanto espera pelo servidor antes de abrir com a página guardada. */
const SLOW_MS = 1500;

/** Abas que abriram com a página igual à guardada. */
const samePage = new Set();

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => {
  // O pedido da página sai junto com a partida do service worker, sem esperar por ele.
  event.waitUntil(self.registration.navigationPreload?.enable());
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (request.mode === 'navigate') {
    // Prévia da Loja online (moldura do painel): sempre do servidor.
    if (!/[?&]previa=1(&|$)/.test(url.search)) event.respondWith(openPage(event));
  } else if (
    url.pathname.startsWith('/assets/') ||
    (samePage.has(event.clientId) && WITH_PAGE.includes(url.pathname))
  ) {
    event.respondWith(kept(url.pathname).then((res) => res ?? fetch(request)));
  }
});

const kept = (path) => caches.match(path, { cacheName: CACHE, ignoreVary: true });

async function openPage(event) {
  const server = (async () => (await event.preloadResponse) ?? fetch(event.request))();
  const saved = await kept(PAGE);
  if (!saved) return server;
  // Se passar do tempo, a resposta ainda termina de chegar e fica no navegador para a próxima.
  event.waitUntil(server.catch(() => undefined));
  const late = new Promise((resolve) => setTimeout(resolve, SLOW_MS));
  const fresh = await Promise.race([server, late]).catch(() => undefined);
  // Servidor trocando de versão ou fora do ar (5xx, ou 404 da entrada): também vale a guardada.
  const good = fresh && fresh.status < 500 && fresh.status !== 404;
  if ((!good || sameFile(fresh, saved)) && event.resultingClientId)
    samePage.add(event.resultingClientId);
  return good ? fresh : saved;
}

const etag = (res) => (res.headers.get('etag') ?? '').replace(/^W\//, '');
const sameFile = (a, b) => !!etag(a) && etag(a) === etag(b);
