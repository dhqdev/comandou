// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { chunkGroups, importedNames } from './chunks';

describe('importedNames', () => {
  it('lê os nomes de cada import, com apelido e em várias linhas', () => {
    expect(
      importedNames(`import { a, b as c } from 'x';
import React, { useState } from "react";
import {
  Search,
  Star as Estrela,
} from 'lucide-react';
import * as tudo from 'y';
import { type T, z } from 'z';`),
    ).toEqual([
      ['x', 'a'],
      ['x', 'b'],
      ['lucide-react', 'Search'],
      ['lucide-react', 'Star'],
      ['z', 'T'],
      ['z', 'z'],
    ]);
  });
});

/** Um app pequeno: o que cada arquivo puxa ao abrir e o código com os nomes importados. */
const FILES: Record<
  string,
  { imports?: string[]; opens?: string[]; code?: string; exports?: string[] }
> = {
  '/app/src/main.tsx': { imports: ['/app/src/app/App.tsx', '/app/src/app/store-app.ts'] },
  '/app/src/app/App.tsx': {
    imports: [
      '/app/src/lib/api.ts',
      '/app/src/lib/viewer.ts',
      '/app/src/app/store-app.ts',
      '/app/src/design-system/button.tsx',
    ],
  },
  '/app/src/app/store-app.ts': { opens: ['/app/src/pages/public/StoreApp.tsx'] },
  '/app/src/lib/viewer.ts': { opens: ['/app/src/pages/pdv/Pdv.tsx'] },
  '/app/src/lib/api.ts': { code: `import { money } from '@comandou/shared';` },
  '/app/src/design-system/button.tsx': { code: `import { Loader } from 'lucide-react';` },
  '/app/src/app/StaffApp.tsx': {
    imports: [
      '/app/src/pages/pdv/Pdv.tsx',
      '/app/src/lib/viewer.ts',
      '/app/src/design-system/button.tsx',
    ],
  },
  '/app/src/pages/pdv/Pdv.tsx': {
    code: `import { Printer, Search } from 'lucide-react';\nimport { stock } from '@comandou/shared';`,
  },
  '/app/src/pages/public/StoreApp.tsx': {
    code: `import { Heart, Search } from 'lucide-react';`,
  },
  '/x/packages/shared/dist/esm/money.js': { exports: ['money'] },
  '/x/packages/shared/dist/esm/stock.js': { exports: ['stock'] },
  '/x/lucide-react/dist/esm/lucide-react.js': {
    code: ['Loader', 'Printer', 'Search', 'Heart']
      .map((n) => `export { default as ${n} } from './icons/${n.toLowerCase()}.js';`)
      .join('\n'),
  },
  '/x/lucide-react/dist/esm/Icon.js': {},
  '/x/lucide-react/dist/esm/icons/loader.js': {},
  '/x/lucide-react/dist/esm/icons/printer.js': {},
  '/x/lucide-react/dist/esm/icons/search.js': {},
  '/x/lucide-react/dist/esm/icons/heart.js': {},
};

describe('chunkGroups', () => {
  const group = chunkGroups('/app');
  const meta = {
    getModuleIds: () => Object.keys(FILES)[Symbol.iterator](),
    getModuleInfo: (id: string) => {
      const f = FILES[id];
      return (
        f && {
          importedIds: f.imports ?? [],
          importers: Object.keys(FILES).filter((k) => FILES[k]!.imports?.includes(id)),
          dynamicallyImportedIds: f.opens ?? [],
          code: f.code ?? '',
          exports: f.exports ?? [],
        }
      );
    },
  } as unknown as Parameters<typeof group>[1];
  const of = (id: string) => group(id, meta);

  it('a entrada fica sozinha: ninguém puxa nada dela', () => {
    expect(of('/app/src/main.tsx')).toBeUndefined();
    expect(of('/app/src/app/App.tsx')).toBeUndefined();
    expect(of('/app/src/lib/api.ts')).toBe('base');
    expect(of('/app/src/design-system/button.tsx')).toBe('base');
  });

  it('quem abre telas fica na entrada (o nome do arquivo da tela troca a cada mudança)', () => {
    expect(of('/app/src/app/store-app.ts')).toBeUndefined();
    // Usado também por uma tela: tem de ficar na base, senão a tela puxaria a entrada.
    expect(of('/app/src/lib/viewer.ts')).toBe('base');
  });

  it('do pacote compartilhado, só vai para a base o que ela usa', () => {
    expect(of('/x/packages/shared/dist/esm/money.js')).toBe('base');
    expect(of('/x/packages/shared/dist/esm/stock.js')).toBeUndefined();
  });

  it('ícones: os da base, os do cardápio e os da equipe', () => {
    expect(of('/x/lucide-react/dist/esm/Icon.js')).toBe('base');
    expect(of('/x/lucide-react/dist/esm/icons/loader.js')).toBe('base');
    expect(of('/x/lucide-react/dist/esm/icons/heart.js')).toBe('icones-loja');
    // Os dois usam: fica com o cardápio, que é quem abre no celular do cliente.
    expect(of('/x/lucide-react/dist/esm/icons/search.js')).toBe('icones-loja');
    expect(of('/x/lucide-react/dist/esm/icons/printer.js')).toBe('icones-equipe');
  });

  it('React e roteador num arquivo só deles; as telas, cada uma no seu', () => {
    expect(of('/x/node_modules/react-dom/client.js')).toBe('react');
    expect(of('/x/node_modules/react-router/dist/index.js')).toBe('react');
    expect(of('/app/src/pages/pdv/Pdv.tsx')).toBeUndefined();
    expect(of('/app/src/pages/public/StoreApp.tsx')).toBeUndefined();
  });
});
