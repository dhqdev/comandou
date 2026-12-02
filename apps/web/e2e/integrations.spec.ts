import { expect, Page, test } from '@playwright/test';
import { account, nav, enterPanel, expectNoHorizontalScroll, isPhone } from './nav';

/**
 * Fluxo da Etapa 5 no navegador, sem contas reais de Focus NFe ou WhatsApp:
 * dados fiscais no cardápio → configuração fiscal → NFC-e no pedido pago (bloqueada com a
 * emissão desativada) → tela do WhatsApp (só QR Code, com aviso de risco) → Novidades.
 */
const EMAIL = process.env.E2E_EMAIL ?? 'dono@demo.local';
const PASSWORD = process.env.E2E_PASSWORD ?? '';
test.skip(!PASSWORD, 'defina E2E_PASSWORD (senha do administrador do tenant de teste)');

async function login(page: Page) {
  await enterPanel(page, EMAIL, PASSWORD);
}

async function api<T>(
  page: Page,
  method: 'POST' | 'PUT',
  path: string,
  data: object,
  idem?: string,
) {
  const r = await page.request.fetch(`/api/v1${path}`, {
    method,
    data,
    headers: { 'X-Comandou-Request': '1', ...(idem ? { 'Idempotency-Key': idem } : {}) },
  });
  expect(r.ok(), `${path}: ${await r.text()}`).toBeTruthy();
  return (await r.json()) as T;
}

const shot = (page: Page, project: string, name: string) =>
  page.screenshot({ path: `test-results/screens/${project}-${name}.png`, fullPage: true });

test('integrações: dados fiscais, NFC-e no pedido e WhatsApp', async ({ page }, info) => {
  test.setTimeout(120_000);
  const tag = `${info.project.name.slice(0, 1)}${Date.now().toString(36).slice(-5)}`;
  await login(page);

  // Produto com dados fiscais pelo Cardápio
  const cats = await (await page.request.get('/api/v1/categories')).json();
  const product = await api<{ id: string; name: string }>(page, 'POST', '/products', {
    categoryId: cats[0].id,
    name: `Suco NF ${tag}`,
    price: '9.50',
  });
  await page.goto(`/cardapio/itens/${product.id}`);
  await page.getByLabel('NCM').fill('123');
  await expect(page.getByText('8 dígitos')).toBeVisible();
  await page.getByLabel('NCM').fill('22029900');
  await page.getByLabel('CSOSN / CST do ICMS').fill('102');
  await page.getByRole('button', { name: 'Salvar', exact: true }).click();
  await expect(page.getByText('Item salvo')).toBeVisible();
  const saved = await (await page.request.get(`/api/v1/products/${product.id}`)).json();
  expect(saved).toMatchObject({ ncm: '22029900', fiscalCode: '102' });

  // Configuração fiscal (homologação; sem token, a emissão não ativa)
  await page.goto('/fiscal/configuracao');
  await expect(page.getByText('Notas de teste, sem valor fiscal.')).toBeVisible();
  // Conta própria na Focus (com token master no servidor, aparece a escolha entre os dois jeitos).
  const own = page.getByRole('radio', { name: /Tenho conta na Focus/ });
  if (await own.count()) await own.check();
  await page.getByLabel('CNPJ do emitente').fill('12.345.678/0001-95');
  await page.getByRole('button', { name: 'Salvar', exact: true }).click();
  await expect(page.getByText('Configuração salva').first()).toBeVisible();
  await page.getByRole('tab', { name: 'Geral', exact: true }).click();
  await page.getByLabel('NCM padrão').fill('21069090');
  // O outro projeto (celular/computador) pode já ter salvo o mesmo NCM: aí não há o que salvar.
  const saveNcm = page.getByRole('button', { name: 'Salvar', exact: true });
  if (await saveNcm.isEnabled()) {
    await saveNcm.click();
    await expect(page.getByText('Configuração salva').first()).toBeVisible();
  }
  const fiscal = await (await page.request.get('/api/v1/fiscal/settings')).json();
  expect(fiscal).toMatchObject({ cnpj: '12345678000195', defaultNcm: '21069090' });
  await shot(page, info.project.name, 'nota-fiscal-config');

  // Pedido pago: o detalhe mostra a NFC-e; com a emissão desativada, a API recusa e a tela avisa.
  const reg = await api<{ id: string }>(page, 'POST', '/cash-registers', {
    name: `Caixa NF ${tag}`,
  });
  const sess = await api<{ id: string }>(page, 'POST', '/cash/sessions', {
    registerId: reg.id,
    openingAmount: '0.00',
  });
  const order = await api<{ id: string; number: number }>(page, 'POST', '/orders', {
    channel: 'counter',
    items: [{ productId: product.id, quantity: 1 }],
  });
  await api(
    page,
    'POST',
    `/orders/${order.id}/payments`,
    {
      cashSessionId: sess.id,
      method: 'pix',
      amount: '9.50',
    },
    `e2e-nf-${tag}`,
  );
  await nav(page, 'Pedidos');
  // No celular a lista de pedidos é de cartões (redesenho de 30/11), no computador a tabela.
  await page
    .getByRole(isPhone(page) ? 'button' : 'row', { name: new RegExp(`^#${order.number} `) })
    .first()
    .click();
  // No celular a folha do pedido é curta: a janela completa (com a nota) fica em Mais ações.
  if (isPhone(page))
    await page.getByRole('dialog').getByRole('button', { name: 'Mais ações' }).click();
  const dialog = page.getByRole('dialog').filter({ hasText: /Pedido #/ });
  await expect(dialog.getByRole('heading', { name: 'Nota fiscal' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Emitir NFC-e' }).click();
  await expect(page.getByText(/Emissão fiscal desativada/)).toBeVisible();
  await shot(page, info.project.name, 'pedido-nfce');
  await dialog.getByRole('button', { name: 'Fechar' }).click();
  // Fecha o caixa de teste para não sobrar sessão aberta.
  await api(
    page,
    'POST',
    `/cash/sessions/${sess.id}/close`,
    { counted: { cash: '0.00', pix: '9.50' } },
    `e2e-close-${tag}`,
  );

  // WhatsApp: só QR Code (a API oficial da Meta saiu), com aviso de risco
  await nav(page, 'WhatsApp');
  // 0.303: abre na aba Conversas (caixa do WhatsApp); a conexão e os avisos ficam na outra aba.
  await expect(page.getByRole('tab', { name: 'Conversas' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await page.getByRole('tab', { name: 'Conexão e avisos' }).click();
  // (0.279: cartão "Número conectado" e cada aviso abre o texto em "Editar texto")
  await expect(page.getByRole('heading', { name: 'Número conectado' })).toBeVisible();
  await expect(page.getByText(/pode bloquear o número/)).toBeVisible();
  await page
    .locator('.wa-notice')
    .filter({ has: page.getByRole('checkbox', { name: 'Pronto para retirar', exact: true }) })
    .getByRole('button', { name: 'Editar texto' })
    .click();
  await page
    .getByLabel('Texto: pronto para retirar')
    .fill(`Oi {cliente}, pedido {pedido} pronto! ${tag}`);
  await page.getByRole('button', { name: 'Salvar textos' }).click();
  await expect(page.getByText('Textos salvos')).toBeVisible();
  await shot(page, info.project.name, 'whatsapp-qr');
  await expect(page.getByRole('tab', { name: 'API oficial da Meta' })).toHaveCount(0);

  // Novidades (no menu do perfil desde a 0.159.0)
  await account(page, 'Novidades');
  await expect(page.getByRole('heading', { name: /0\.4\.0/ })).toBeVisible();
});

test('telas da etapa 5 não geram rolagem horizontal', async ({ page }) => {
  await login(page);
  await expectNoHorizontalScroll(page, ['/nota-fiscal', '/whatsapp']);
});

test('WhatsApp › Conversas cabe na tela, sem rolagem de fora', async ({ page }) => {
  await login(page);
  await page.goto('/whatsapp');
  await expect(page.locator('.wab')).toBeVisible();
  // Só a lista e as mensagens rolam por dentro (pedido do David, 0.304).
  await expect
    .poll(() =>
      page.evaluate(() => {
        const p = document.querySelector('.cm-frame__panel')!;
        return p.scrollHeight - p.clientHeight;
      }),
    )
    .toBeLessThanOrEqual(1);
});
