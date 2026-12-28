import { readFileSync } from 'node:fs';
import { CURRENT_RELEASE } from '@comandou/shared/releases';
import { describe, expect, it } from 'vitest';

describe('versão mostrada no app', () => {
  it('é a mesma da última entrada de Novidades', () => {
    // O vite.config.ts põe a versão do package.json da raiz no index.html (lib/app-version.ts).
    const root = JSON.parse(readFileSync('../../package.json', 'utf8')) as { version: string };
    expect(root.version).toBe(CURRENT_RELEASE.version);
  });
});
