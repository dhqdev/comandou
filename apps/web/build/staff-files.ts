import { resolve } from 'node:path';
import type { Plugin, Rollup } from 'vite';

/**
 * Telas que não são do app da equipe. O aparelho do restaurante guarda o app para abrir sem
 * internet (service worker, `/sw.js`); o que só estas usam fica de fora: o cardápio do cliente, o
 * site, o Super Admin e o sistema de exemplo eram quase metade do que cada computador baixava.
 */
const OTHER_APPS = [
  'pages/public/StoreApp.tsx',
  'pages/public/PublicOrderPage.tsx',
  'pages/links/TrackingPage.tsx',
  'pages/pricing/PricingPage.tsx',
  'site/SiteApp.tsx',
  'platform/PlatformApp.tsx',
  'sandbox/boot.tsx',
  'sandbox/store-preview.tsx',
];

type Chunk = Pick<
  Rollup.OutputChunk,
  'fileName' | 'isEntry' | 'imports' | 'dynamicImports' | 'moduleIds' | 'viteMetadata'
>;

/** Arquivos que o app da equipe nunca pede, a partir dos arquivos da montagem. */
export function outsideStaff(chunks: Chunk[], src: string): Set<string> {
  const byName = new Map(chunks.map((c) => [c.fileName, c]));
  const other = new Set(OTHER_APPS.map((f) => src + f));
  const isOther = (name: string) => !!byName.get(name)?.moduleIds.some((id) => other.has(id));
  const filesOf = (c: Chunk) => [
    c.fileName,
    ...(c.viteMetadata?.importedCss ?? []),
    ...(c.viteMetadata?.importedAssets ?? []),
  ];
  const staff = new Set<string>();
  const seen = new Set<string>();
  const queue = chunks.filter((c) => c.isEntry).map((c) => c.fileName);
  for (let name = queue.pop(); name; name = queue.pop()) {
    const chunk = byName.get(name);
    if (!chunk || seen.has(name)) continue;
    seen.add(name);
    for (const f of filesOf(chunk)) staff.add(f);
    queue.push(...chunk.imports, ...chunk.dynamicImports.filter((d) => !isOther(d)));
  }
  return new Set(chunks.flatMap(filesOf).filter((f) => !staff.has(f)));
}

/** O plugin que olha a montagem e o filtro da lista do service worker da equipe. */
export function staffFiles(webRoot: string) {
  let outside = new Set<string>();
  const plugin: Plugin = {
    name: 'comandou-staff-files',
    apply: 'build',
    generateBundle(_options, bundle) {
      const chunks = Object.values(bundle).filter((f) => f.type === 'chunk');
      outside = outsideStaff(chunks, resolve(webRoot, 'src') + '/');
    },
  };
  const onlyStaff = <T extends { url: string }>(entries: T[]) => ({
    manifest: entries.filter((e) => !outside.has(e.url)),
    warnings: [],
  });
  return { plugin, onlyStaff };
}
