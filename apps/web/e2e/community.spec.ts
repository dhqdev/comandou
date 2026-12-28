import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const EMAIL = process.env.E2E_EMAIL ?? 'dono@demo.local';
const PASSWORD = process.env.E2E_PASSWORD ?? 'senha';
const PHOTO = readFileSync(
  fileURLToPath(new URL('../public/apple-touch-icon.png', import.meta.url)),
);

/** Chamada à API pelo navegador (mesma sessão e o mesmo endereço do restaurante). */
async function call<T = unknown>(
  page: Page,
  method: string,
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
): Promise<T> {
  const r = await page.evaluate(
    async ({ method, path, body, headers }) => {
      const res = await fetch(`/api/v1${path}`, {
        method,
        credentials: 'same-origin',
        headers: {
          Accept: 'application/json',
          'X-Comandou-Request': '1',
          ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
          ...headers,
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      return { status: res.status, text: await res.text() };
    },
    { method, path, body, headers },
  );
  expect(r.status, `${method} ${path} → ${r.status} ${r.text}`).toBeLessThan(400);
  return (r.text ? JSON.parse(r.text) : null) as T;
}

/**
 * Comunidade do cardápio (0.301): a loja liga em Loja online › Comunidade; o cliente que pediu
 * posta a foto do pedido pelo cardápio (nota, o que mais gostou e legenda) e ganha os pontos; o
 * post aparece no Início, recebe curtida (toque duplo na foto) e comentário; a loja vê na lista e
 * esconde.
 */
test('cliente posta a foto do pedido, curte, comenta e a loja modera', async ({
  browser,
  page,
}, info) => {
  test.setTimeout(90_000);
  const base = info.project.use.baseURL ?? 'http://demo.comandou.localhost:5173';
  const shots = (name: string) =>
    `test-results/screens/${info.project.name}-comunidade-${name}.png`;
  const run = Date.now().toString(36);

  // Equipe (pela API, com a sessão do navegador): loja aberta, contas ligadas, um item e a
  // comunidade ligada só para quem já pediu.
  await page.goto('/');
  await call(page, 'POST', '/auth/login', { email: EMAIL, password: PASSWORD });
  await call(page, 'PATCH', '/store/settings', {
    enabled: true,
    isOpen: true,
    accountsEnabled: true,
    acceptsPickup: true,
  });
  const cat = await call<{ id: string }>(page, 'POST', '/categories', {
    name: `Comunidade ${run}`,
  });
  const product = await call<{ id: string }>(page, 'POST', '/products', {
    categoryId: cat.id,
    name: `Smash da comunidade ${run}`,
    price: '32.00',
  });
  await call(page, 'PATCH', '/loyalty', { enabled: true, mode: 'points', pointsPerReal: '1.00' });
  await call(page, 'PUT', '/community/settings', {
    whoPosts: 'ordered',
    allowVideo: true,
    allowComments: true,
    allowFollow: true,
    showFeed: true,
    showOnItem: true,
    showWatch: true,
    postPoints: 20,
    likedTags: ['Sabor', 'Ponto da carne', 'Chegou rápido'],
    dislikedTags: ['Demorou'],
    blockedWords: [],
  });

  // Cliente: conta e um pedido de retirada (pela API, na mesma sessão do navegador dele).
  const customer = await browser.newContext({ ...info.project.use, baseURL: base });
  const c = await customer.newPage();
  const phone = `119${String(Date.now()).slice(-8)}`;
  await c.goto('/pedir');
  await call(c, 'POST', '/store/account/signup', {
    name: `Ana Teste ${run}`,
    phone,
    password: 'segredo123',
  });
  const order = await call<{ number: number }>(
    c,
    'POST',
    '/store/orders',
    {
      channel: 'pickup',
      token: `e2e-comunidade-${run}-${info.project.name}-token-123456`,
      customerName: 'Ana Teste',
      customerPhone: phone,
      paymentMethod: 'pix',
      items: [{ productId: product.id, quantity: 1 }],
    },
    { 'Idempotency-Key': `comu-${run}-${info.project.name}` },
  );

  // Publicar: a foto sobe reduzida, o item do pedido já vem marcado e o botão diz os pontos.
  await c.goto('/pedir/publicar');
  await expect(c.getByRole('heading', { name: /O que aparece no post/ })).toContainText(
    `#${order.number}`,
  );
  await c
    .locator('input[type=file]')
    .setInputFiles({ name: 'prato.png', mimeType: 'image/png', buffer: PHOTO });
  await expect(c.locator('.cy-pick__ok')).toBeVisible({ timeout: 15_000 });
  await c.getByRole('radio', { name: '5 de 5' }).click();
  await c.getByRole('button', { name: 'Sabor' }).click();
  const caption = `Chegou quentinho ${run}`;
  await c.getByPlaceholder('Conte como foi…').fill(caption);
  await c.screenshot({ path: shots('publicar') });
  await c.getByRole('button', { name: 'Publicar e ganhar 20 pts' }).click();
  await expect(c.locator('.cy-done')).toContainText('+20 pts');
  await expect(c).toHaveURL(/\/pedir\/post\//, { timeout: 10_000 });
  await expect(c.locator('.cy-caption--full')).toHaveText(caption);

  // Comentar no próprio post.
  await c.getByLabel('Escreva um comentário').fill('Pedi de novo amanhã!');
  await c.getByRole('button', { name: 'Enviar comentário' }).click();
  await expect(c.locator('.cy-cm').last()).toContainText('Pedi de novo amanhã!');
  await c.screenshot({ path: shots('post') });

  // No Início: o post está no feed e o toque duplo na foto curte.
  await c.goto('/pedir');
  // A primeira tela (src/boot/) mostra o mesmo post até o app assumir: espera só uma na página.
  await expect(c.locator('.cy-post--sk, #cm-first')).toHaveCount(0, { timeout: 15_000 });
  const card = c.locator('.cy-post', { hasText: caption });
  await expect(card).toBeVisible({ timeout: 15_000 });
  await card.locator('.cy-carousel').dblclick();
  await expect(card.getByRole('button', { name: 'Descurtir' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await card.scrollIntoViewIfNeeded();
  await c.screenshot({ path: shots('feed') });

  // A loja vê o post em Loja online › Comunidade e esconde: ele sai do feed.
  const list = await call<{ posts: { id: string; caption: string }[] }>(
    page,
    'GET',
    '/community/posts',
  );
  const mine = list.posts.find((p) => p.caption === caption)!;
  expect(mine).toBeTruthy();
  await call(page, 'POST', `/community/posts/${mine.id}/hide`, { hidden: true });
  const feed = await call<{ posts: { id: string }[] }>(c, 'GET', '/store/community/feed');
  expect(feed.posts.map((p) => p.id)).not.toContain(mine.id);
  await customer.close();

  // O pedido do cliente fica "Em análise" e mudaria a aba que Pedidos abre nos outros testes
  // (no celular a lista abre na aba com pedido esperando): cancela ao terminar.
  const waiting = await call<{ id: string; number: number }[]>(
    page,
    'GET',
    '/orders?status=awaiting',
  );
  const placed = waiting.find((o) => o.number === order.number);
  if (placed)
    await call(page, 'POST', `/orders/${placed.id}/status`, {
      to: 'cancelled',
      reason: 'Pedido de teste da comunidade',
    });
});
