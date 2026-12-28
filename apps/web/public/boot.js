/*
 * Abertura do app (roda antes de tudo, fora do React; precisa ser arquivo à parte porque a CSP
 * não deixa script dentro do HTML). O index.html já chega com o esqueleto da tela (#cm-boot), então
 * o celular nunca mostra tela branca enquanto os arquivos do app baixam.
 *
 * Se o app não abrir, esta é a única saída: o React nem chegou a rodar, então nada dele (aviso de
 * "Atualizar", ErrorBoundary, reloadIfStale) existe. Acontecia no app instalado (PWA) do celular:
 * o service worker servia uma cópia guardada do index.html que pedia um arquivo que não existia
 * mais (o iPhone apaga parte do cache de app pouco usado; deploy no meio do download) e a tela
 * ficava branca toda vez que abria, sem botão nenhum.
 *
 * - Arquivo do app (/assets/) que não veio: limpa o que o navegador guarda do app e recarrega uma
 *   vez sozinho; se já tentou, mostra o aviso com o botão "Tentar de novo".
 * - Demorando demais (rede ruim): mostra o mesmo aviso, sem interromper o carregamento.
 */
(function () {
  var TRIED = 'cm.bootRescue';
  var SLOW_MS = 15000;

  // Tema salvo (o mesmo de design-system/theme.tsx) já no esqueleto, sem piscar branco no escuro.
  try {
    var t = localStorage.getItem('cm-theme');
    if (t === 'light' || t === 'dark') {
      document.documentElement.dataset.theme = t;
      document.documentElement.style.colorScheme = t;
    }
  } catch (e) {
    /* navegação privada */
  }

  var UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  // QR Code colado na mesa (/mesa/<id>): no celular do cliente já abre o cardápio da mesa, sem a
  // parada que pergunta se é alguém da equipe (pages/links/TableLinkPage.tsx). Aparelho que já
  // abriu o app da equipe (lib/staff-app.ts) segue passando por ela.
  var qr = /^\/mesa\/([^/]+)\/?$/.exec(location.pathname);
  if (qr && UUID.test(qr[1]))
    try {
      if (!localStorage.getItem('cm.staff.app'))
        history.replaceState(null, '', '/pedir?mesa=' + qr[1]);
    } catch (e) {
      /* sem localStorage: a parada decide */
    }

  // Telas do cliente (cardápio, pedido, rastreio, mesa, entregador) e o site: esqueleto sem a
  // moldura da equipe (menu lateral e abas).
  // Domínio base curto (comandou.com) ou com final de dois nomes (comandou.com.br): mesma regra
  // de site/host.ts (siteCandidate).
  var host = location.hostname;
  var names = host.split('.').length;
  var siteHost =
    !/^[\d.]+$/.test(host) &&
    host.indexOf(':') < 0 &&
    host.indexOf('admin.') !== 0 &&
    (host.indexOf('www.') === 0 ||
      names === 2 ||
      (names === 3 &&
        /\.(com|net|org|co|gov|edu|art|blog|app|dev|eco|ind|inf|adv|eng|med|tur|srv|biz|info|ltd|plc)\.[a-z]{2}$/.test(
          host,
        )));
  if (
    siteHost ||
    /^\/(pedir|pedido|mesa|rastreio|entregador|site|codigo|pre[cç]os)(\/|$)/.test(location.pathname)
  )
    document.documentElement.dataset.boot = 'plain';

  if (/^\/pedir(\/|$)/.test(location.pathname)) openMenu();

  // Cardápio do cliente: esqueleto no formato da loja e o que a primeira tela mostra já começa a
  // vir do servidor junto com os arquivos do app (antes só era pedido depois de todo o código
  // chegar). O app (lib/menu-boot.ts) usa estas respostas em vez de pedir de novo.
  function openMenu() {
    document.documentElement.dataset.boot = 'menu';
    var noFeed = false;
    try {
      // Tema escolhido pela loja (claro/escuro), guardado na última visita: sem piscar de cor.
      var st = localStorage.getItem('cm.storeTheme');
      if (st === 'light' || st === 'dark') {
        document.documentElement.dataset.theme = st;
        document.documentElement.style.colorScheme = st;
      }
      noFeed = localStorage.getItem('cm-first-feed') === 'desligado';
    } catch (e) {
      /* navegação privada */
    }
    // Prévia da Loja online: tudo do jeito normal.
    if (/[?&]previa=1(&|$)/.test(location.search) || !window.fetch) return;

    var mesa = null;
    var q = /[?&]mesa=([^&#]*)/.exec(location.search);
    if (q && UUID.test(q[1])) mesa = q[1];
    else
      try {
        // Mesa lembrada nesta aba (a mesma regra de storedTableId em pages/public/store.ts).
        var t = JSON.parse(sessionStorage.getItem('cm-store-table') || 'null');
        if (t && UUID.test(t.id) && Date.now() - t.at < 6 * 3600000) mesa = t.id;
      } catch (e) {
        /* sem sessionStorage */
      }

    var calls = (window.__cmBootFetch = {});
    // A resposta fica para o app; a cópia lida aqui é da primeira tela (null = não veio, e o app
    // pede de novo do jeito normal).
    function ask(path) {
      var res = fetch('/api/v1' + path, {
        credentials: 'same-origin',
        headers: { Accept: 'application/json' },
      });
      var json = res
        .then(function (r) {
          return r.ok ? r.clone().json() : null;
        })
        .catch(function () {
          return null;
        });
      calls[path] = { at: Date.now(), res: res, json: json };
      return json;
    }
    var page = location.pathname.replace(/\/+$/, '');
    var path = mesa ? '/store?mesa=' + mesa : '/store';
    var first = {
      path: path,
      store: ask(path),
      brand: ask('/store/branding'),
      // Link que entra na conta (?entrar=): quem responde é a entrada, não esta leitura.
      account: /[?&]entrar=/.test(location.search) ? undefined : ask('/store/account'),
      feed: page === '/pedir' && !noFeed ? ask('/store/community/feed?tab=all') : undefined,
    };

    // Celular: a primeira tela aparece assim que o cardápio chega, pintada por um arquivo pequeno
    // (src/boot/start.ts) enquanto o app baixa. Se ele não vier, fica o esqueleto.
    var file = document.querySelector('meta[name="cm-first"]');
    if (
      !file ||
      !/^\/pedir(\/cardapio|\/produto\/[^/]+)?$/.test(page) ||
      !window.matchMedia ||
      matchMedia('(min-width: 700px)').matches
    )
      return;
    window.__cmFirst = first;
    var s = document.createElement('script');
    s.src = file.content;
    s.async = true;
    s.fetchPriority = 'high';
    s.setAttribute('data-extra', '');
    document.head.appendChild(s);
  }

  function boot() {
    return document.getElementById('cm-boot');
  }

  function clearApp() {
    var jobs = [];
    try {
      if (window.caches)
        jobs.push(
          caches.keys().then(function (keys) {
            return Promise.all(
              keys.map(function (k) {
                return caches.delete(k);
              }),
            );
          }),
        );
    } catch (e) {
      /* sem Cache Storage */
    }
    try {
      if (navigator.serviceWorker)
        jobs.push(
          navigator.serviceWorker.getRegistrations().then(function (regs) {
            return Promise.all(
              regs.map(function (r) {
                return r.unregister();
              }),
            );
          }),
        );
    } catch (e) {
      /* sem service worker */
    }
    var all = Promise.all(jobs).catch(function () {});
    var limit = new Promise(function (r) {
      setTimeout(r, 4000);
    });
    return Promise.race([all, limit]);
  }

  function retry() {
    clearApp().then(function () {
      location.reload();
    });
  }

  function show(kind) {
    var el = boot();
    if (!el) return; // o app já abriu
    var box = document.getElementById('cm-boot-msg');
    if (!box || !box.hidden) return;
    var title = document.getElementById('cm-boot-title');
    var text = document.getElementById('cm-boot-text');
    if (kind === 'failed') {
      title.textContent = 'O app não abriu';
      text.textContent =
        'Uma parte do aplicativo não carregou. Toque em Tentar de novo: ele baixa tudo outra vez, sem apagar os seus dados.';
    }
    box.hidden = false;
    var btn = document.getElementById('cm-boot-retry');
    btn.onclick = function () {
      btn.disabled = true;
      btn.textContent = 'Abrindo…';
      retry();
    };
  }

  function rescue() {
    if (!boot()) return;
    var again = false;
    try {
      again = sessionStorage.getItem(TRIED) === '1';
      sessionStorage.setItem(TRIED, '1');
    } catch (e) {
      again = true; // sem sessionStorage não dá para evitar repetir: deixa a pessoa decidir
    }
    if (again || navigator.onLine === false) show('failed');
    else retry();
  }

  // Arquivo do app que não chegou (script ou estilo de /assets/). Erro de recurso não sobe até a
  // janela, por isso a escuta na fase de captura.
  window.addEventListener(
    'error',
    function (e) {
      var t = e.target;
      // data-extra: ajuda que o app dispensa (a primeira tela do cardápio).
      if (!t || t === window || t.hasAttribute('data-extra')) return;
      var url = t.src || t.href || '';
      if (/\/assets\//.test(url) && (t.tagName === 'SCRIPT' || t.tagName === 'LINK')) rescue();
    },
    true,
  );

  setTimeout(function () {
    show('slow');
  }, SLOW_MS);

  // Abriu: a próxima falha volta a poder recarregar sozinha.
  window.addEventListener('load', function () {
    setTimeout(function () {
      if (boot()) return;
      try {
        sessionStorage.removeItem(TRIED);
      } catch (e) {
        /* nada */
      }
    }, 3000);
  });
})();
