import { expect, test } from '@playwright/test';
import { enterPanel, isPhone, skipTour } from './nav';

/**
 * Contador (0.346): o dono cadastra em Equipe com e-mail e senha; o contador entra pelo link
 * /fiscal, cai nas notas, vê só o Fiscal (sem emitir nem configurar) e as outras telas dão o aviso
 * de acesso. Desde a 0.388 ele também mexe nos Padrões fiscais e na reforma tributária.
 */
const EMAIL = process.env.E2E_EMAIL ?? 'dono@demo.local';
const PASSWORD = process.env.E2E_PASSWORD ?? '';
test.skip(!PASSWORD, 'defina E2E_PASSWORD (senha do administrador do tenant de teste)');

test('contador: cadastro em Equipe e acesso só ao Fiscal', async ({
  page,
  browser,
  baseURL,
}, info) => {
  test.setTimeout(90_000);
  const tag = `${info.project.name.slice(0, 1)}${Date.now().toString(36).slice(-5)}`;
  const email = `contador-${tag}@demo.local`;
  const secret = 'contador-forte-123';
  await enterPanel(page, EMAIL, PASSWORD);
  await page.goto('/equipe');
  await page.getByRole('button', { name: 'Adicionar pessoa' }).first().click();
  const add = page.getByRole('dialog', { name: 'Adicionar pessoa' });
  await add.getByLabel('Nome').fill(`Contador ${tag}`);
  await add.getByLabel('Papel').selectOption('accountant');
  await expect(add.getByText(/Só o Fiscal/)).toBeVisible();
  await add.getByLabel('E-mail', { exact: true }).fill(email);
  await add.getByLabel('Senha inicial').fill(secret);
  await add.getByRole('button', { name: 'Adicionar' }).click();
  await expect(add).toBeHidden();
  await expect(page.getByText(`Contador ${tag}`).first()).toBeVisible();

  // Entra pelo link do contador, em outro aparelho.
  const ctx = await browser.newContext({ ...info.project.use, baseURL });
  const p = await ctx.newPage();
  await p.goto('/fiscal');
  await expect(p.getByText('Fiscal', { exact: true }).first()).toBeVisible();
  await p.getByLabel('E-mail').fill(email);
  await p.getByLabel('Senha', { exact: true }).fill(secret);
  await p.getByRole('button', { name: 'Entrar no fiscal' }).click();
  await skipTour(p);
  await expect(p).toHaveURL(/\/fiscal\/nfce$/);
  await expect(p.getByRole('button', { name: /Exportar XMLs/ })).toBeVisible();
  // Sem Configuração; Padrões fiscais sim (0.388).
  if (isPhone(p)) {
    await expect(p.locator('.cm-tabbar')).toContainText('Fiscal');
    await expect(p.locator('.cm-tabbar')).not.toContainText('Pedidos');
  } else {
    const menu = p.locator('.cm-rail');
    await expect(menu.getByRole('link', { name: 'Notas recebidas' })).toBeVisible();
    await expect(menu.getByRole('link', { name: 'Configuração' })).toHaveCount(0);
    await expect(menu.getByRole('link', { name: 'Padrões fiscais' })).toBeVisible();
    await expect(menu.getByRole('link', { name: 'Pedidos' })).toHaveCount(0);
  }
  for (const path of ['/pedidos', '/financeiro', '/clientes', '/fiscal/configuracao']) {
    await p.goto(path);
    if (path === '/fiscal/configuracao') await expect(p).toHaveURL(/\/fiscal\/nfce$/);
    else await expect(p.getByText('Esta tela não faz parte do seu acesso')).toBeVisible();
  }
  await p.goto('/fiscal/padroes');
  await expect(p).toHaveURL(/\/fiscal\/padroes$/);
  // Edita: o botão de criar os padrões aparece para ele.
  await expect(p.getByRole('button', { name: 'Criar padrões sugeridos' })).toBeVisible();
  // A API também barra (não é só a tela que esconde).
  const r = await p.request.get('/api/v1/orders');
  expect(r.status()).toBe(403);
  await ctx.close();
});
