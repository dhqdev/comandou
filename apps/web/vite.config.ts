/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chunkGroups } from './build/chunks';
import { firstMenu } from './build/first-menu';
import { staffFiles } from './build/staff-files';
import { SW_NAVIGATE_DENYLIST } from './src/lib/sw-navigation';

const API_TARGET = process.env.COMANDOU_API_URL ?? 'http://localhost:3000';

/**
 * Identificador desta build. Vai no index.html (`cm-build`, lido por lib/app-version.ts) e em
 * /version.json; quando o servidor passa a responder outro valor, o app aberto sabe que saiu
 * versão nova. Nunca dentro dos arquivos do app: trocaria o nome deles a cada publicação e o
 * celular baixaria tudo de novo sem nada ter mudado.
 */
const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
  version: string;
};
const APP_BUILD = `${pkg.version}+${Date.now().toString(36)}`;
const WEB_ROOT = fileURLToPath(new URL('.', import.meta.url));
/**
 * Versão de Novidades: a do package.json da raiz, que o teste de releases.ts mantém igual à última
 * entrada de Novidades; assim a lista inteira de novidades (pesada) só é baixada quando a tela
 * Novidades abre.
 */
const rootPkg = JSON.parse(
  readFileSync(new URL('../../package.json', import.meta.url), 'utf8'),
) as {
  version: string;
};
/**
 * Versão mostrada no app (topo e login): a tag publicada pelo CI (v0.108.5 → 0.108.5), que é a
 * mesma do Super Admin › Infra. O CI cria correções (0.108.1, 0.108.2...) sem mexer no
 * package.json; fora do CI (dev, testes) vale a versão de Novidades.
 */
const shownVersion = process.env.COMANDOU_VERSION?.trim().replace(/^v/, '') || rootPkg.version;

function versionFile(): Plugin {
  return {
    name: 'comandou-version-file',
    transformIndexHtml: () => [
      {
        tag: 'meta',
        attrs: {
          name: 'cm-build',
          content: APP_BUILD,
          'data-version': shownVersion,
          'data-release': rootPkg.version,
        },
        injectTo: 'head-prepend',
      },
    ],
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'version.json',
        source: JSON.stringify({ version: pkg.version, build: APP_BUILD }),
      });
    },
  };
}

const staff = staffFiles(WEB_ROOT);

export default defineConfig({
  build: {
    rollupOptions: {
      output: {
        manualChunks: chunkGroups(WEB_ROOT),
        onlyExplicitManualChunks: true,
      },
    },
  },
  plugins: [
    react(),
    versionFile(),
    firstMenu(WEB_ROOT),
    staff.plugin,
    // Service worker da equipe (/sw.js): o app inteiro no aparelho, para abrir sem internet. O do
    // cliente é outro, bem menor: public/sw-cardapio.js.
    VitePWA({
      // "prompt": a versão nova fica esperando e o app mostra o botão "Atualizar" (UpdatePrompt).
      // Trocar sozinho no meio de um pedido perderia o que estava na tela.
      registerType: 'prompt',
      // O manifesto não vai fixo no HTML: public/app-manifest.js escolhe o da tela antes de a
      // página abrir (cardápio e link do entregador têm o da loja). O do painel é
      // public/manifest.webmanifest.
      manifest: false,
      includeAssets: [
        'favicon.svg',
        'apple-touch-icon.png',
        'manifest.webmanifest',
        'app-manifest.js',
        'boot.js',
      ],
      workbox: {
        // Somente assets estáticos versionados vão para cache. A API NUNCA é cacheada pelo SW:
        // dados de restaurante, sessão e valores financeiros sempre vêm do servidor.
        clientsClaim: true,
        cleanupOutdatedCaches: true,
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        // O panda dos e-mails (email/) é para o cliente de e-mail, não para o app. A primeira tela
        // e o service worker do cardápio são só do celular do cliente.
        globIgnores: ['email/**', 'sw-cardapio.js', 'assets/first-menu-*'],
        // Sem o que só o cardápio, o site e o Super Admin usam.
        manifestTransforms: [staff.onlyStaff],
        navigateFallback: '/index.html',
        // A prévia da Loja online (/pedir?previa=1) e o sistema de exemplo do site (/experimente)
        // vêm sempre do servidor, que permite a moldura do próprio site (regras e o porquê em
        // src/lib/sw-navigation.ts).
        navigateFallbackDenylist: SW_NAVIGATE_DENYLIST,
        runtimeCaching: [
          // Exceção: as fotos (GET /api/v1/media/<id>) são públicas e nunca mudam (trocar a foto
          // gera outro id). Guardadas no aparelho, o cardápio, o PDV e o garçom mostram as fotos
          // sem internet. Só resposta 200 e com limite de quantidade e idade. A miniatura
          // (?w=320|640) entra com o próprio endereço, separada da original.
          {
            urlPattern: ({ url, request, sameOrigin }) =>
              sameOrigin &&
              request.method === 'GET' &&
              /^\/api\/v1\/media\/[0-9a-f-]{36}$/i.test(url.pathname),
            handler: 'CacheFirst',
            options: {
              cacheName: 'comandou-fotos',
              expiration: {
                maxEntries: 600,
                maxAgeSeconds: 60 * 24 * 3600,
                purgeOnQuotaError: true,
              },
              cacheableResponse: { statuses: [200] },
            },
          },
          // A API nunca sai do cache (a RegExp do Workbox compara com o endereço inteiro).
          { urlPattern: ({ url }) => url.pathname.startsWith('/api/'), handler: 'NetworkOnly' },
        ],
      },
    }),
  ],
  server: {
    host: true,
    port: 5173,
    // Em dev, acesse http://<slug>.comandou.localhost:5173 (*.localhost resolve para 127.0.0.1).
    allowedHosts: ['.comandou.localhost', 'localhost'],
    proxy: {
      // changeOrigin=false preserva o Host do restaurante para a API resolver o tenant.
      '/api': { target: API_TARGET, changeOrigin: false, ws: true },
    },
  },
  test: {
    environment: 'jsdom',
    include: ['{src,build}/**/*.test.{ts,tsx}'],
    setupFiles: ['src/test-setup.ts'],
  },
});
