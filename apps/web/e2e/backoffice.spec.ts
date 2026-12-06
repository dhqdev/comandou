import { expect, Page, test } from '@playwright/test';
import {
  account,
  closeTeamMember,
  nav,
  enterPanel,
  expectNoHorizontalScroll,
  isPhone,
  teamMember,
} from './nav';

/**
 * Fluxo da Etapa 4 no navegador: equipe → estoque com ficha técnica → delivery com
 * entregador e rastreio público → financeiro → impressão → novidades.
 */
const EMAIL = process.env.E2E_EMAIL ?? 'dono@demo.local';
const PASSWORD = process.env.E2E_PASSWORD ?? '';
test.skip(!PASSWORD, 'defina E2E_PASSWORD (senha do administrador do tenant de teste)');

async function login(page: Page) {
  await enterPanel(page, EMAIL, PASSWORD);
}

/** Chamada direta à API com a sessão do navegador (para preparar dados). */
async function apiPost<T>(page: Page, path: string, data: object): Promise<T> {
  const r = await page.request.post(`/api/v1${path}`, {
    data,
    headers: { 'X-Comandou-Request': '1' },
  });
  expect(r.ok(), `${path}: ${await r.text()}`).toBeTruthy();
  return (await r.json()) as T;
}

const shot = (page: Page, project: string, name: string) =>
  page.screenshot({ path: `test-results/screens/${project}-${name}.png`, fullPage: true });

test('retaguarda: equipe, estoque, entrega com rastreio, financeiro e impressão', async ({
  page,
  context,
}, info) => {
  test.setTimeout(120_000);
  const tag = `${info.project.name.slice(0, 1)}${Date.now().toString(36).slice(-5)}`;
  await login(page);

  // Equipe: adiciona um entregador
  await nav(page, 'Equipe');
  await page.getByRole('button', { name: 'Adicionar pessoa' }).click();
  let dialog = page.getByRole('dialog');
  await dialog.getByLabel('Nome').fill(`Moto ${tag}`);
  // Entregador entra só com o PIN: sem e-mail nem senha.
  await dialog.getByLabel('Papel').selectOption('driver');
  await expect(dialog.getByLabel('E-mail')).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Adicionar' }).click();
  // O PIN sorteado aparece uma vez.
  dialog = page.getByRole('dialog', { name: 'Pessoa adicionada' });
  await expect(dialog.getByTestId('staff-pin')).toHaveText(/^\s*[0-9]{6}\s*$/);
  await dialog.getByRole('button', { name: 'Pronto' }).click();
  // Cartões no computador; no celular, a linha abre a ficha numa folha (teamMember).
  const moto = await teamMember(page, `Moto ${tag}`);
  await expect(moto).toBeVisible();
  await expect(moto.getByRole('button', { name: `Novo PIN para Moto ${tag}` })).toBeVisible();
  await expect(moto.getByRole('button', { name: /Nova senha/ })).toHaveCount(0);
  await shot(page, info.project.name, 'equipe');
  await closeTeamMember(page, `Moto ${tag}`);
  // Quem entra com senha (balcão): esqueceu, o administrador define uma nova.
  await page.getByRole('button', { name: 'Adicionar pessoa' }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByLabel('Nome').fill(`Balcão ${tag}`);
  await dialog.getByLabel('Papel').selectOption('attendant');
  // PDV entra com PIN (0.326); e-mail e senha são opcionais, atrás do botão.
  await dialog.getByRole('button', { name: '+ E-mail e senha (opcional)' }).click();
  await dialog.getByLabel('E-mail').fill(`balcao-${tag}@demo.local`);
  await dialog.getByLabel('Senha inicial').fill('senha-do-balcao-1');
  await dialog.getByRole('button', { name: 'Adicionar' }).click();
  // Com e-mail, o PDV também ganha um PIN (entra das duas formas).
  dialog = page.getByRole('dialog', { name: 'Pessoa adicionada' });
  await expect(dialog.getByTestId('staff-pin')).toHaveText(/^\s*[0-9]{6}\s*$/);
  await dialog.getByRole('button', { name: 'Pronto' }).click();
  const desk = await teamMember(page, `Balcão ${tag}`);
  await desk.getByRole('button', { name: `Nova senha para Balcão ${tag}` }).click();
  dialog = page.getByRole('dialog', { name: 'Nova senha' });
  await dialog.getByLabel('Nova senha', { exact: true }).fill('senha-nova-balcao-1');
  await dialog.getByLabel('Repita a nova senha').fill('senha-nova-balcao-1');
  await dialog.getByRole('button', { name: 'Salvar senha' }).click();
  await expect(page.getByText(/Senha nova salva/)).toBeVisible();

  // Dados de apoio: produto e categoria via API
  const cats = await (await page.request.get('/api/v1/categories')).json();
  const product = await apiPost<{ id: string }>(page, '/products', {
    categoryId: cats[0].id,
    name: `Lanche ${tag}`,
    price: '30.00',
  });

  // Estoque: insumo, entrada e ficha técnica (Insumos e Fichas técnicas no submenu)
  await nav(page, 'Insumos');
  await page.getByRole('button', { name: 'Novo insumo' }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByLabel('Nome').fill(`Pão ${tag}`);
  await dialog.getByRole('button', { name: 'Salvar' }).click();
  // Celular: um insumo por linha (sem a tabela de ações); a entrada é feita na tela do insumo.
  const phone = isPhone(page);
  const row = phone
    ? page.locator('.st-row', { hasText: `Pão ${tag}` })
    : page.getByRole('row', { name: new RegExp(`Pão ${tag}`) });
  await expect(row).toBeVisible();
  if (phone) {
    await row.click();
    await page.locator('.st-bar').getByRole('button', { name: 'Entrada' }).click();
  } else await row.getByRole('button', { name: 'Entrada' }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByLabel(/^Quantidade/).fill('10');
  await dialog.getByLabel(/^Custo por/).fill('1,50');
  await dialog.getByRole('button', { name: 'Registrar' }).click();
  await expect(phone ? page.locator('.st-facts') : row).toContainText('10 un');

  await nav(page, 'Fichas técnicas');
  await page.getByRole('searchbox', { name: 'Buscar ficha' }).fill(`Lanche ${tag}`);
  await page.getByRole('button', { name: `Lanche ${tag}` }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Adicionar insumo' }).click();
  await dialog.getByLabel('Insumo', { exact: true }).selectOption({ label: `Pão ${tag} (un)` });
  await dialog.getByLabel(/^Quantidade/).fill('1');
  await dialog.getByRole('button', { name: 'Salvar ficha' }).click();
  await expect(page.getByText('Ficha técnica salva')).toBeVisible();
  await shot(page, info.project.name, 'estoque');

  // Pedido de delivery pronto (via API) → despacho pela tela de Entregas
  const order = await apiPost<{ id: string; number: number }>(page, '/orders', {
    channel: 'delivery',
    customerName: `Cliente ${tag}`,
    deliveryAddress: 'Rua Teste, 10',
    items: [{ productId: product.id, quantity: 1 }],
  });
  await apiPost(page, `/orders/${order.id}/status`, { to: 'ready' });

  await nav(page, 'Entregas');
  // Entregadores ficam numa aba própria; o despacho é a aba inicial.
  await page.getByRole('tab', { name: /Entregadores/ }).click();
  await page.getByLabel('Nome', { exact: true }).fill(`João ${tag}`);
  await page.getByRole('button', { name: 'Cadastrar' }).click();
  await expect(page.locator('strong', { hasText: `João ${tag}` })).toBeVisible();
  await page.getByRole('tab', { name: /Ao vivo/ }).click();
  // O despacho não escolhe ninguém sozinho; quem não tem o app aparece como "(sem app)".
  const picker = page.getByLabel(`Entregador do pedido ${order.number}`);
  // No celular e no tablet quem leva se escolhe tocando na pessoa (redesenho de 30/11).
  if (await picker.isVisible()) await picker.selectOption({ label: `João ${tag} (sem app)` });
  else
    await page
      .getByRole('radiogroup', { name: `Quem leva o pedido ${order.number}` })
      .getByRole('radio', { name: new RegExp(`^João ${tag}`) })
      .click();
  await page
    .locator('.dl-ready__row', { has: picker })
    .getByRole('button', { name: /^Saiu (para entrega|com )/ })
    .click();
  dialog = page.getByRole('dialog');
  const link = await dialog.getByLabel('Link de rastreio').inputValue();
  expect(link).toMatch(/\/rastreio\/[A-Za-z0-9_-]+$/);
  await shot(page, info.project.name, 'entregas-link');
  await dialog.getByRole('button', { name: 'Fechar' }).click();

  // Rastreio público em outra aba, sem login
  const anon = await context.browser()!.newContext();
  const pub = await anon.newPage();
  await pub.goto(link);
  await expect(pub.getByText('Saiu da loja')).toBeVisible();
  await expect(pub.getByText(`Pedido #${order.number}`)).toBeVisible();
  await expect(pub.getByText('Rua Teste')).toHaveCount(0);
  await pub.screenshot({ path: `test-results/screens/${info.project.name}-rastreio.png` });

  const card = page.locator('.dl-run', {
    has: page.locator('.dl-run__num', { hasText: new RegExp(`^#${order.number}$`) }),
  });
  await card.getByRole('button', { name: 'Entregue', exact: true }).click();
  await expect(page.getByText('Entrega concluída')).toBeVisible();
  await pub.reload();
  await expect(pub.getByRole('heading', { name: 'Pedido entregue' })).toBeVisible();
  await anon.close();

  // A venda baixou o insumo
  await nav(page, 'Insumos');
  await expect(
    phone
      ? page.locator('.st-row', { hasText: `Pão ${tag}` })
      : page.getByRole('row', { name: new RegExp(`Pão ${tag}`) }),
  ).toContainText('9 un');

  // Financeiro: conta a pagar e baixa
  await nav(page, 'Financeiro');
  // O Financeiro abre na Visão geral (gráficos); as contas ficam na aba Contas.
  await page.getByRole('tab', { name: 'Contas', exact: true }).click();
  await page.getByRole('button', { name: 'Novo lançamento' }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByLabel('Descrição').fill(`Fornecedor ${tag}`);
  await dialog.getByLabel('Valor (R$)').fill('123,45');
  await dialog.getByRole('button', { name: 'Salvar' }).click();
  // Celular (0.344): uma conta por linha compacta, sem a tabela.
  const billRow = () =>
    phone
      ? page.locator('.cm-row', { hasText: `Fornecedor ${tag}` })
      : page.getByRole('row', { name: new RegExp(`Fornecedor ${tag}`) });
  const bill = billRow();
  await expect(bill).toContainText('R$ 123,45');
  await bill.getByRole('button', { name: 'Pagar' }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /Confirmar/ })
    .click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await page.getByRole('tab', { name: /^Pagos/ }).click();
  await expect(billRow()).toContainText('Pago');
  // Mês financeiro: o gerente escolhe o dia em que o mês começa.
  await page.getByRole('button', { name: 'Dia de início do mês' }).click();
  dialog = page.getByRole('dialog');
  // Os dois navegadores (e uma nova tentativa) usam o mesmo restaurante: troca entre 5 e 10.
  const startDay = dialog.getByLabel('O mês começa no dia');
  const nextDay = (await startDay.inputValue()) === '5' ? '10' : '5';
  await startDay.selectOption(nextDay);
  await expect(dialog).toContainText('Mês de');
  await dialog.getByRole('button', { name: 'Salvar' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(page.getByLabel('Mês financeiro')).toContainText(`começa todo dia ${nextDay}`);
  await page.getByRole('tab', { name: 'Fluxo de caixa' }).click();
  await expect(page.getByRole('cell', { name: 'Total' })).toBeVisible();
  await shot(page, info.project.name, 'financeiro');

  // Impressão: botão de baixar o aplicativo e código de conexão mostrado uma vez
  await nav(page, 'Impressão');
  await expect(page.getByRole('link', { name: /Baixar para/ })).toHaveAttribute(
    'href',
    /releases\/download\/impressora\/Comandou-Impressao/,
  );
  await page.getByRole('button', { name: 'Conectar computador' }).first().click();
  dialog = page.getByRole('dialog', { name: 'Conectar computador' });
  await dialog.getByLabel('Nome do computador').fill(`PC ${tag}`);
  await dialog.getByRole('button', { name: 'Gerar código' }).click();
  dialog = page.getByRole('dialog', { name: `Conectar "PC ${tag}"` });
  // Só o código de conexão (a ajuda da linha de comando também tem exemplos em <code>).
  await expect(dialog.locator('.print-setup__code code')).toContainText(/^CMD1-/);
  await expect(dialog.getByRole('link', { name: 'Abrir no aplicativo' })).toHaveAttribute(
    'href',
    /^comandou-impressao:\/\/conectar\?codigo=CMD1-/,
  );
  await dialog.getByRole('button', { name: 'Fechar' }).click();
  // Desativa para não deixar a fila do tenant de teste ativa.
  await page
    .locator('li', { hasText: `PC ${tag}` })
    .getByRole('button', { name: 'Desativar' })
    .click();
  await expect(page.locator('li', { hasText: `PC ${tag}` })).toContainText(/desativado/i);
  await shot(page, info.project.name, 'impressao');

  // Novidades (no menu do perfil desde a 0.159.0)
  await account(page, 'Novidades');
  await expect(page.getByRole('heading', { name: /0\.3\.0/ })).toBeVisible();
});

test('telas da etapa 4 não geram rolagem horizontal', async ({ page }) => {
  await login(page);
  await expectNoHorizontalScroll(page, [
    '/entregas',
    '/estoque',
    '/estoque/lotes',
    '/estoque/producao',
    '/estoque/recebimento',
    '/estoque/recebimento/novo',
    '/estoque/saida',
    '/estoque/fichas',
    '/estoque/fatores',
    '/financeiro',
    '/equipe',
    '/impressao',
    '/novidades',
  ]);
});
