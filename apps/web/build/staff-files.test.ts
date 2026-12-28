// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { outsideStaff } from './staff-files';

const chunk = (
  fileName: string,
  o: Partial<Parameters<typeof outsideStaff>[0][number]> & { css?: string[] } = {},
) => ({
  fileName,
  isEntry: false,
  imports: [],
  dynamicImports: [],
  moduleIds: [],
  ...o,
  viteMetadata: {
    importedCss: new Set(o.css ?? []),
    importedAssets: new Set<string>(),
  } as never,
});

describe('outsideStaff', () => {
  const files = outsideStaff(
    [
      chunk('entrada.js', {
        isEntry: true,
        imports: ['base.js'],
        dynamicImports: ['equipe.js', 'loja.js', 'site.js'],
      }),
      chunk('base.js'),
      chunk('equipe.js', { imports: ['icones.js'], dynamicImports: ['pdv.js'], css: ['e.css'] }),
      chunk('pdv.js', { imports: ['foto.js'] }),
      chunk('loja.js', {
        moduleIds: ['/app/src/pages/public/StoreApp.tsx'],
        imports: ['icones.js', 'foto.js'],
        dynamicImports: ['sacola.js'],
        css: ['loja.css', 'e.css'],
      }),
      chunk('sacola.js'),
      chunk('site.js', { moduleIds: ['/app/src/site/SiteApp.tsx'] }),
      chunk('icones.js'),
      chunk('foto.js'),
    ],
    '/app/src/',
  );

  it('fica de fora só o que nenhuma tela da equipe usa', () => {
    expect([...files].sort()).toEqual(['loja.css', 'loja.js', 'sacola.js', 'site.js']);
  });
});
