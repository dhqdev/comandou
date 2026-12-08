/**
 * Refaz o fundo padrão da tela de entrada (0.372): sobe a `cena.html` num Vite só desta pasta, tira
 * a foto deitada e a em pé no Chromium sem tela e passa as duas pelo `pos.py` (foco raso, brilho
 * das luzes, tom quente e grão). Saída em `apps/web/public/login/cena-{larga,alta}.webp`.
 *
 *     node apps/web/tools/login-scene/render.mjs
 *
 * Precisa do Chromium do Playwright (ou `CHROMIUM_PATH`) e do Python com Pillow e numpy. Só
 * ferramenta.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

const here = dirname(fileURLToPath(import.meta.url));
const out = resolve(here, '../../public/login');
const tmp = mkdtempSync(join(tmpdir(), 'cena-'));

const server = await createServer({
  root: here,
  logLevel: 'error',
  server: { port: 0, host: '127.0.0.1' },
});
await server.listen();
const base = server.resolvedUrls.local[0];
// WebGL por software: funciona igual em qualquer máquina, com ou sem placa de vídeo.
// CHROMIUM_PATH: outro Chromium, quando o do Playwright do projeto não está baixado.
const browser = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
});
try {
  for (const [forma, w, h] of [
    ['larga', 1920, 1080],
    ['alta', 1080, 1920],
  ]) {
    const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
    await page.goto(`${base}cena.html?forma=${forma}`);
    await page.waitForFunction(() => window.ready === true, null, { timeout: 60_000 });
    await page.waitForTimeout(500);
    const png = join(tmp, `${forma}.png`);
    await page.screenshot({ path: png });
    await page.close();
    execFileSync('python3', [join(here, 'pos.py'), png, join(out, `cena-${forma}.webp`)], {
      stdio: 'inherit',
    });
    console.log(`cena-${forma}.webp pronta`);
  }
} finally {
  await browser.close();
  await server.close();
  rmSync(tmp, { recursive: true, force: true });
}
