import { expect, test, type Page } from '@playwright/test';
import { openNewSale, sendSale } from './nav';

/**
 * Sistema de exemplo do site (comandou.com/experimente): o app da equipe de verdade com os dados
 * da Fumaça Burger respondidos no navegador. Cada tela abre sem erro e sem chamada que o exemplo
 * não conhece. (A prévia com abas na página inicial saiu na 0.357: o botão "Ver o sistema" do site
 * entra na Fumaça de verdade como visitante; ver `apps/api/test/demo-visitor.e2e.test.ts`.)
 */
const SCREENS: [string, RegExp][] = [
  // No celular o PDV é a tela Hoje (redesenho de 30/11).
  ['pdv', /Nova venda|Precisa de você/],
  ['pedidos', /#18\d{3}/],
  ['mesas', /Varanda/],
  ['cozinha', /Iniciar preparo|Tudo pronto/],
  ['caixa', /Caixa 1/],
  ['cardapio', /Combo Fumaça/],
  ['entregas', /Na rua/],
  ['estoque', /Insumos/],
  ['financeiro', /Lucro líquido|Saldo do mês/],
  ['relatorios', /Resultado/],
];

function siteOrigin(baseURL: string) {
  // http://demo.comandou.localhost:5173 -> http://comandou.localhost:5173
  const site = new URL(baseURL);
  site.hostname = site.hostname.split('.').slice(1).join('.');
  return site.origin;
}

const unknownCalls = (page: Page) =>
  page.evaluate(
    () => (window as unknown as { __cmSandbox?: { unknown: string[] } }).__cmSandbox?.unknown ?? [],
  );

test('exemplo do site: todas as telas abrem com dados', async ({ page, baseURL }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // Nada do exemplo vai para o servidor.
  const api: string[] = [];
  page.on('request', (r) => {
    if (new URL(r.url()).pathname.startsWith('/api/')) api.push(r.url());
  });
  for (const [tela, text] of SCREENS) {
    await page.goto(`${siteOrigin(baseURL!)}/experimente?tela=${tela}`);
    await expect(page.locator('main')).toContainText(text, { timeout: 15_000 });
    expect(await unknownCalls(page), tela).toEqual([]);
  }
  expect(errors).toEqual([]);
  expect(api).toEqual([]);
});

test('exemplo do site: uma venda no PDV vai para a cozinha', async ({ page, baseURL }) => {
  await page.goto(`${siteOrigin(baseURL!)}/experimente?tela=pdv`);
  await openNewSale(page);
  await page.getByText('Batata frita', { exact: true }).first().click();
  await page.getByText('Média (250 g)').click();
  await page.getByRole('button', { name: /^Adicionar/ }).click();
  await sendSale(page);
  await expect(page.getByText(/Pedido #\d+ criado/)).toBeVisible();
  expect(await unknownCalls(page)).toEqual([]);
});
