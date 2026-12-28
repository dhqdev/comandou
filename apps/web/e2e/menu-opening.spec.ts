import { expect, test, type Page } from '@playwright/test';

const EMAIL = process.env.E2E_EMAIL ?? 'dono@demo.local';
const PASSWORD = process.env.E2E_PASSWORD ?? '';

/** Chamada à API pelo navegador (mesma sessão e o mesmo endereço do restaurante). */
async function call<T = unknown>(page: Page, method: string, path: string, body: unknown) {
  const r = await page.evaluate(
    async ({ method, path, body }) => {
      const res = await fetch(`/api/v1${path}`, {
        method,
        credentials: 'same-origin',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          'X-Comandou-Request': '1',
        },
        body: JSON.stringify(body),
      });
      return { status: res.status, text: await res.text() };
    },
    { method, path, body },
  );
  expect(r.status, `${method} ${path} → ${r.status} ${r.text}`).toBeLessThan(400);
  return (r.text ? JSON.parse(r.text) : null) as T;
}

/**
 * Abertura do cardápio no celular (0.390): os itens aparecem assim que o servidor responde, antes
 * de o app chegar, e o toque dado nessa hora vai para o app quando ele assume (src/boot/).
 */
test('no celular, o cardápio aparece antes do app e o toque dado nele vale', async ({
  browser,
  page,
}, info) => {
  test.skip(!PASSWORD, 'defina E2E_PASSWORD (senha do administrador do tenant de teste)');
  test.skip(!info.project.use.isMobile, 'a primeira tela é só do celular');
  const base = info.project.use.baseURL!;

  await page.goto('/');
  await call(page, 'POST', '/auth/login', { email: EMAIL, password: PASSWORD });
  await call(page, 'PATCH', '/store/settings', { enabled: true, isOpen: true });
  const run = Date.now().toString(36);
  const category = await call<{ id: string }>(page, 'POST', '/categories', {
    name: `Abertura ${run}`,
  });
  await call(page, 'POST', '/products', {
    categoryId: category.id,
    name: `Lanche da abertura ${run}`,
    price: '21.90',
  });

  const customer = await browser.newContext({
    ...info.project.use,
    baseURL: base,
    serviceWorkers: 'block',
  });
  const store = await customer.newPage();
  // Rede ruim: os arquivos do app só chegam quando o teste solta.
  let arrive = () => {};
  const app = new Promise<void>((r) => (arrive = r));
  await store.route(/\/assets\/(?!first-menu).*\.js/, async (route) => {
    await app;
    await route.continue();
  });
  await store.goto('/pedir/cardapio', { waitUntil: 'commit' });
  await store.locator('#cm-boot').waitFor({ state: 'attached' });
  test.skip(!(await store.locator('meta[name="cm-first"]').count()), 'só no app montado (build)');

  // O item com foto, nome e preço já está na tela; o app ainda não.
  const card = store.locator('#cm-first .pcard').first();
  await expect(card).toBeVisible();
  await expect(card.locator('.pcard__price')).toContainText('R$');
  await expect(store.locator('#root .pcard')).toHaveCount(0);
  const name = await card.locator('.pcard__name').innerText();

  // Tocou antes da hora: a tela mostra que valeu e, quando o app chega, o produto abre.
  await card.locator('.pcard__name').click();
  await expect(store.locator('html')).toHaveAttribute('data-first', 'espera');
  arrive();
  await expect(store).toHaveURL(/\/pedir\/produto\//);
  await expect(store.getByRole('heading', { name, level: 1 })).toBeVisible();
  await expect(store.locator('#cm-first')).toHaveCount(0);
  await customer.close();
});
