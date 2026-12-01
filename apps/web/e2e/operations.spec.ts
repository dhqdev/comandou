import { expect, Page, test } from '@playwright/test';
import {
  nav,
  settled,
  enterPanel,
  expectNoHorizontalScroll,
  isPhone,
  openBag,
  openNewSale,
  sendSale,
} from './nav';

/**
 * Fluxo da Etapa 3 no navegador: cadastros → adicionais → caixa → venda com variação →
 * pagamento → cozinha → mesa com divisão de conta → fechamento de caixa.
 */
const EMAIL = process.env.E2E_EMAIL ?? 'dono@demo.local';
const PASSWORD = process.env.E2E_PASSWORD ?? '';
test.skip(!PASSWORD, 'defina E2E_PASSWORD (senha do administrador do tenant de teste)');

async function login(page: Page) {
  await enterPanel(page, EMAIL, PASSWORD);
}

async function pickCaixa(dialog: ReturnType<Page['getByRole']>, tag: string) {
  const select = dialog.getByLabel('Caixa');
  // O "Fechar conta" do pedido só mostra o seletor com mais de um caixa aberto.
  if (!(await select.count())) return;
  const value = await select.locator('option', { hasText: `Caixa ${tag}` }).getAttribute('value');
  await select.selectOption(value!);
}

const shot = (page: Page, project: string, name: string) =>
  page.screenshot({ path: `test-results/screens/${project}-${name}.png`, fullPage: true });

/** Escolhe o terminal do teste no seletor do caixa (só aparece com mais de um terminal). */
async function pickTerminal(page: Page, tag: string) {
  // Espera a tela carregar os terminais; antes disso o seletor ainda não existe.
  await expect(page.locator('.cash-head')).toBeVisible();
  const select = page.getByLabel('Terminal');
  if (!(await select.count())) return;
  const value = await select.locator('option', { hasText: `Caixa ${tag}` }).getAttribute('value');
  await select.selectOption(value!);
}

test('operação completa: venda, cozinha, mesa e caixa', async ({ page }, info) => {
  test.setTimeout(120_000);
  const tag = `${info.project.name.slice(0, 1)}${Date.now().toString(36).slice(-5)}`;
  await login(page);
  // Sinal da conexão no topo: tempo real ligado.
  // No celular a tela Hoje tem o próprio topo (o sinal fica no topo das outras telas).
  if (isPhone(page)) await expect(page.locator('.conn-signal[data-live]')).toBeAttached();
  else await expect(page.locator('.conn-signal[data-live]')).toBeVisible();

  // Salão: mesa criada no editor visual
  await nav(page, 'Salão');
  await page.getByRole('button', { name: 'Personalizar mesas' }).click();
  const editor = page.getByRole('dialog', { name: 'Personalizar salão' });
  // No notebook o formulário já fica ao lado do salão; no celular abre pelo rodapé.
  if ((page.viewportSize()?.width ?? 0) <= 900)
    await editor.getByRole('button', { name: 'Adicionar mesas' }).click();
  const bulk = editor.getByRole('complementary', { name: 'Adicionar mesas' });
  await bulk.getByLabel('Quantas mesas', { exact: true }).fill('1');
  await bulk.getByLabel('Nome da mesa (opcional)').fill(`M${tag}`);
  await bulk.getByRole('radio', { name: 'Redonda' }).click();
  await editor.getByRole('button', { name: 'Criar 1 mesa' }).click();
  await expect(editor.getByText(`Mesa M${tag}`)).toBeVisible();
  await shot(page, info.project.name, 'editor-salao');
  await editor.getByRole('button', { name: 'Concluir' }).click();

  // Ajustes: terminal de caixa
  await nav(page, 'Ajustes');
  // Celular: os ajustes em grupos; Terminais de caixa abre por dentro.
  if (isPhone(page)) await page.getByRole('button', { name: /^Terminais de caixa/ }).click();
  await page.getByLabel('Nome do terminal').fill(`Caixa ${tag}`);
  await page.getByLabel('Nome do terminal').press('Enter');
  await expect(page.getByText(`Caixa ${tag}`)).toBeVisible();
  await shot(page, info.project.name, 'ajustes');

  // Cardápio: produto + variação de tamanho
  await nav(page, 'Itens');
  const product = `Burger ${tag}`;
  await page.getByRole('button', { name: 'Adicionar item' }).click();
  await page.getByLabel('Nome do item', { exact: true }).fill(product);
  await page.getByLabel('Preço', { exact: true }).fill('20,00');
  await page.getByRole('button', { name: 'Salvar', exact: true }).click();
  await expect(page.getByText('Item criado')).toBeVisible();

  // Grupo de complementos (tamanho) já aplicado ao item pelo próprio cadastro do grupo.
  await page.goto('/cardapio/complementos');
  await page.getByRole('button', { name: 'Novo grupo' }).click();
  let dialog = page.getByRole('dialog');
  await dialog.getByLabel('Nome do grupo').fill(`Tamanho ${tag}`);
  await dialog.getByLabel('Tipo').selectOption('variation');
  await dialog.getByLabel('Opção 1', { exact: true }).fill('Simples');
  await dialog.getByRole('button', { name: 'Mais uma opção' }).click();
  await dialog.getByLabel('Opção 2', { exact: true }).fill('Duplo');
  await dialog.getByLabel('Preço adicional 2', { exact: true }).fill('8,50');
  await dialog.getByLabel('Buscar item para o grupo').fill(product);
  await dialog.getByRole('checkbox', { name: new RegExp(product) }).check();
  await dialog.getByRole('button', { name: 'Salvar grupo' }).click();
  await expect(page.getByRole('button', { name: `Tamanho ${tag}` })).toBeVisible();

  await page.goto('/cardapio');
  await page.getByLabel('Buscar item').fill(product);
  await expect(page.getByRole('row', { name: new RegExp(product) })).toContainText(
    `Opções: Tamanho ${tag}`,
  );
  await shot(page, info.project.name, 'cardapio-opcoes');

  // Caixa: abrir com fundo de troco
  await nav(page, 'Caixa');
  await pickTerminal(page, tag);
  await page.getByRole('button', { name: 'Abrir caixa' }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByLabel(/Fundo de troco/).fill('100,00');
  await dialog.getByRole('button', { name: 'Abrir caixa' }).click();
  await expect(page.getByText(/^Aberto em /)).toBeVisible();
  // Celular (redesenho de 30/11): a gaveta primeiro; a linha do tempo fica no "Ver todos".
  if (isPhone(page)) await expect(page.locator('.ccx')).toBeVisible();
  else await expect(page.getByRole('heading', { name: 'Linha do tempo do caixa' })).toBeVisible();

  // PDV: venda de balcão com variação, pagamento em dinheiro com troco
  await nav(page, 'PDV');
  await openNewSale(page);
  dialog = page.getByRole('dialog', { name: 'Nova venda' });
  await dialog.getByLabel('Buscar produto').fill(product);
  await dialog.getByRole('button', { name: new RegExp(product) }).click();
  await page
    .getByRole('group', { name: `Opções de ${product}` })
    .getByLabel('Duplo')
    .check();
  await page
    .getByRole('group', { name: `Opções de ${product}` })
    .getByRole('button', { name: /^Adicionar/ })
    .click();
  await expect(dialog.locator('.totals__grand').last()).toHaveText('R$ 28,50');
  await shot(page, info.project.name, 'nova-venda');
  await sendSale(page);
  const created = page.getByText(/Pedido #\d+ criado/);
  await expect(created).toBeVisible();
  const num = (await created.textContent())!.match(/#(\d+)/)![1];
  if (isPhone(page)) {
    // Celular: o pedido da equipe vai direto para a Produção; abre pela lista de Pedidos e o
    // "Mais ações" da folha leva à janela completa do pedido.
    await nav(page, 'Pedidos');
    await page.getByRole('tab', { name: /^Produção/ }).click();
    const row = page.locator('.onow__list .cm-row', { hasText: `#${num}` });
    await expect(row).toContainText('R$ 28,50');
    await shot(page, info.project.name, 'pedidos');
    await row.click();
    await settled(page);
    await page.getByRole('button', { name: 'Mais ações' }).click();
  } else {
    // Cartão compacto: número, valor e cliente (os itens aparecem no modo "Completo").
    const card = page.locator('.hcard', {
      has: page.getByRole('button', { name: `Abrir pedido ${num}`, exact: true }),
    });
    await expect(card).toContainText('R$ 28,50');
    await shot(page, info.project.name, 'pdv-kanban');
    await card.getByRole('button', { name: /Abrir pedido/ }).click();
  }
  dialog = page.getByRole('dialog').filter({ hasText: /Pedido #/ });
  // Fechar conta na própria janela do pedido (01/12): a conta (taxa, frete, desconto) e o
  // pagamento já estão nela, sem outro painel por cima.
  await expect(dialog.getByRole('region', { name: 'Conta', exact: true })).toBeVisible();
  await pickCaixa(dialog, tag);
  await dialog.getByRole('radio', { name: /Dinheiro/ }).click();
  await dialog.getByLabel('Valor recebido').fill('50,00');
  await expect(dialog.locator('.cb-status')).toHaveText('Troco R$ 21,50');
  await shot(page, info.project.name, 'fechar-conta');
  // Fechar conta já conclui: sem o clique a mais em "Concluir"; o resultado fica na janela.
  await dialog.getByRole('button', { name: /^Fechar conta/ }).click();
  await expect(dialog.getByText('Conta fechada. Troco: R$ 21,50')).toBeVisible();
  await expect(dialog.getByRole('region', { name: 'Conta', exact: true })).toBeHidden();
  await expect(dialog.locator('.od-pay', { hasText: /^Pago$/ })).toBeVisible();
  await shot(page, info.project.name, 'pedido-pago');
  await dialog.getByRole('button', { name: 'Fechar' }).click();

  // Cozinha: item avança o pedido
  await nav(page, 'Cozinha');
  const kcard = page.locator('.kds-card', { hasText: product }).first();
  await kcard.getByRole('button', { name: `${product}: iniciar` }).click();
  // No celular a cozinha mostra uma etapa por vez (redesenho de 30/11).
  if (isPhone(page))
    await page
      .getByRole('tablist', { name: 'Etapa da cozinha' })
      .getByRole('tab', { name: /Preparando/ })
      .click();
  await expect(
    page.locator('section[aria-label="Preparando"] .kds-card', { hasText: product }),
  ).toBeVisible();
  await shot(page, info.project.name, 'cozinha');
  await page
    .locator('.kds-card', { hasText: product })
    .first()
    .getByRole('button', { name: `${product}: pronto` })
    .click();
  if (isPhone(page))
    await page
      .getByRole('tablist', { name: 'Etapa da cozinha' })
      .getByRole('tab', { name: /Prontos/ })
      .click();
  await expect(
    page.locator('section[aria-label="Pronto"] .kds-card', { hasText: product }),
  ).toBeVisible();

  // Salão: abre mesa, lança pedido, divide em 2, fecha conta
  await nav(page, 'Salão');
  // Mesa livre já abre o pedido: a comanda nasce com o primeiro pedido enviado.
  await page.getByRole('button', { name: `Mesa M${tag} livre` }).click();
  const sale = page.getByRole('dialog', { name: `Novo pedido — Mesa M${tag}` });
  await expect(sale).toBeVisible();
  await settled(page);
  await sale.getByLabel('Buscar produto').fill(product);
  await sale.getByRole('button', { name: new RegExp(product) }).click();
  await page
    .getByRole('group', { name: `Opções de ${product}` })
    .getByLabel('Simples')
    .check();
  await page
    .getByRole('group', { name: `Opções de ${product}` })
    .getByRole('button', { name: /^Adicionar/ })
    .click();
  // No celular os itens ficam na sacola (folha).
  await openBag(page);
  await sale.getByRole('button', { name: 'Aumentar' }).click();
  await sendSale(page);
  await expect(sale).toBeHidden();
  await page.getByRole('button', { name: `Mesa M${tag} ocupada` }).click();
  dialog = page.getByRole('dialog').filter({ hasText: `Mesa M${tag}` });
  await settled(page);
  await expect(dialog.locator('.tabm-due')).toContainText('R$ 40,00');
  // Cozinha ainda preparando: a conta espera (0.285) e o "Marcar pronto" da janela libera.
  await expect(dialog.getByRole('button', { name: /^Receber R\$ 40,00/ })).toBeDisabled();
  await expect(dialog.locator('.tabm-kitchen')).toContainText('Falta a cozinha terminar');
  await dialog.getByRole('button', { name: 'Marcar pronto' }).click();
  await expect(dialog.locator('.tabm-kitchen')).toBeHidden();
  await dialog.getByRole('button', { name: /^Receber R\$ 40,00/ }).click();
  const tabPay = page.getByRole('dialog').filter({ hasText: 'Receber — comanda' });
  await pickCaixa(tabPay, tag);
  await tabPay.getByRole('button', { name: '2', exact: true }).click();
  await expect(tabPay.getByLabel('Valor')).toHaveValue('20,00');
  await shot(page, info.project.name, 'dividir-conta');
  // Cada pessoa paga a sua parte; a janela passa sozinha para a próxima.
  await tabPay.getByRole('button', { name: /Receber parte 1 · R\$ 20,00/ }).click();
  await expect(tabPay.locator('.pay-balance')).toContainText('Falta');
  await tabPay.getByRole('button', { name: /Receber parte 2 · R\$ 20,00/ }).click();
  await expect(page.getByRole('dialog', { name: /^Receber — comanda/ })).toBeHidden();
  await expect(dialog.getByRole('button', { name: 'Fechar conta' })).toBeEnabled();
  await dialog.getByRole('button', { name: 'Fechar conta' }).click();
  // Fechar a conta pergunta antes (total e pago).
  const confirmClose = page.getByRole('dialog', { name: /^Fechar a conta da comanda/ });
  await confirmClose.getByRole('button', { name: 'Fechar conta' }).click();
  await expect(page.getByText(/Conta da comanda \d+ fechada/)).toBeVisible();
  // Depois de fechar, abre a prévia do comprovante de fechamento.
  const receipt = page.getByRole('dialog', { name: 'Comprovante de fechamento' });
  await expect(receipt).toBeVisible();
  await receipt.getByRole('button', { name: 'Fechar', exact: true }).first().click();
  await expect(receipt).toBeHidden();
  await expect(page.getByRole('button', { name: `Mesa M${tag} livre` })).toBeVisible();
  await shot(page, info.project.name, 'salao');

  // Caixa: sangria e fechamento com diferença (exige observação)
  await nav(page, 'Caixa');
  await pickTerminal(page, tag);
  if (isPhone(page)) await expect(page.locator('.ccx__moves li').first()).toContainText('Venda');
  else await expect(page.locator('.cash-table tr[data-kind="sale"]').first()).toBeVisible();
  await shot(page, info.project.name, 'caixa-linha-do-tempo');
  await page.getByRole('button', { name: 'Sangria' }).click();
  dialog = page.getByRole('dialog').filter({ hasText: 'Sangria' });
  await dialog.getByLabel('Valor').fill('10,00');
  await dialog.getByLabel('Motivo').fill('cofre');
  await dialog.getByRole('button', { name: 'Registrar' }).click();
  // 100 + 28,50 (dinheiro) − 10 = 118,50
  if (isPhone(page)) await expect(page.locator('.ccx__big')).toContainText('R$ 118,50');
  else
    await expect(page.locator('.cash-kpi', { hasText: 'Dinheiro esperado' })).toContainText(
      'R$ 118,50',
    );
  await page.getByRole('button', { name: 'Fechar caixa' }).click();
  dialog = page.getByRole('dialog').filter({ hasText: 'Fechamento conferido' });
  // "Confirmar valores esperados" preenche o contado; depois a pessoa corrige o que não bateu.
  await dialog.getByRole('button', { name: 'Confirmar valores esperados' }).click();
  await expect(dialog.getByLabel('Contado Dinheiro')).toHaveValue('118,50');
  await expect(dialog.getByLabel('Contado PIX')).toHaveValue('40,00');
  await expect(dialog.getByText('Diferença total: R$ 0,00')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Confirmar valores esperados' })).toBeDisabled();
  await dialog.getByLabel('Contado Dinheiro').fill('118,00');
  await expect(dialog.getByText('Diferença total: -R$ 0,50')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Fechar caixa' })).toBeDisabled();
  await dialog.getByLabel(/Observação/).fill('faltaram 50 centavos');
  await shot(page, info.project.name, 'fechamento');
  await dialog.getByRole('button', { name: 'Fechar caixa' }).click();
  await expect(page.getByText(/Fechado em .* Diferença/)).toBeVisible();
  await shot(page, info.project.name, 'caixa-fechado');

  // Relatórios
  await nav(page, 'Relatórios');
  // Cartões no computador; no celular e no tablet, um relatório por linha (.rd-row).
  await page.locator('.rd-card, .rd-row', { hasText: 'Resultado' }).first().click();
  await expect(page.locator('.rp-kpi[data-main]').first()).toBeVisible();
  await shot(page, info.project.name, 'relatorios');
});

test('telas novas não geram rolagem horizontal', async ({ page }) => {
  await login(page);
  await expectNoHorizontalScroll(page, [
    '/',
    '/pedidos',
    '/mesas',
    '/cozinha',
    '/caixa',
    '/relatorios',
    '/reservas',
    '/configuracoes',
    '/cardapio',
  ]);
});
