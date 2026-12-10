import { describe, expect, it } from 'vitest';
import { composeNote, ComposeInput, ComposeItem, paymentLines } from './fiscal-compose';
import type { FiscalRule } from './fiscal-rules.service';

const rule = (o: Partial<FiscalRule> = {}): FiscalRule => ({
  id: 'r1',
  code: 'P1',
  name: 'Comida',
  scope: 'all',
  active: true,
  isDefault: true,
  cfop: '5102',
  cfopInterstate: null,
  icmsCst: '102',
  icmsOrigin: 0,
  icmsRate: null,
  icmsBaseReduction: null,
  pisCst: '49',
  pisRate: null,
  cofinsCst: '49',
  cofinsRate: null,
  ipiCst: null,
  ipiRate: null,
  ibsCbsCst: null,
  ibsCbsClass: null,
  cbsRate: null,
  ibsUfRate: null,
  ibsMunRate: null,
  benefitCode: null,
  approxTaxRate: null,
  notes: null,
  ...o,
});

const item = (r: FiscalRule, o: Partial<ComposeItem> = {}): ComposeItem => ({
  id: 'i1',
  productId: 'p1',
  name: 'X-Burguer',
  quantity: '1',
  totalCents: 10000,
  ncm: '21069090',
  cest: null,
  unit: null,
  legacyCfop: null,
  legacyCode: null,
  origin: 0,
  rule: r,
  source: 'default',
  ...o,
});

const input = (o: Partial<ComposeInput> & { r?: FiscalRule } = {}): ComposeInput => {
  const { r = rule(), ...rest } = o;
  return {
    kind: 'nfce',
    cnpj: '11222333000181',
    issuerUf: 'SP',
    regime: 1,
    order: {
      channel: 'counter',
      source: 'pos',
      subtotalCents: 10000,
      discountCents: 0,
      surchargeCents: 0,
      deliveryFeeCents: 0,
      totalCents: 10000,
    },
    items: [item(r)],
    payments: [{ method: 'cash', net: '100.00' }],
    settings: {
      defaultCfop: '5102',
      defaultCode: '102',
      defaultNcm: null,
      nature: 'VENDA',
      additionalInfo: null,
      strictRules: true,
    },
    recipient: null,
    operation: {},
    ...rest,
  };
};

const titles = (i: ComposeInput) => composeNote(i).issues.map((x) => x.title);

describe('composeNote', () => {
  it('nota simples do Simples Nacional passa sem problemas', () => {
    expect(composeNote(input()).issues).toEqual([]);
  });

  it('NFC-e recusa CFOP e CSOSN que a SEFAZ não aceita no consumidor final', () => {
    const out = composeNote(input({ r: rule({ cfop: '5929', icmsCst: '101' }) }));
    const issue = out.issues.find((x) => x.title === 'Padrão fiscal incompleto');
    expect(issue?.detail).toContain('CFOP 5929');
    expect(issue?.detail).toContain('CSOSN 101');
    // 5949 vale para a gorjeta em SP, não no PR.
    expect(titles(input({ r: rule({ cfop: '5949', icmsCst: '900' }) }))).toEqual([]);
    expect(titles(input({ issuerUf: 'PR', r: rule({ cfop: '5949', icmsCst: '900' }) }))).toContain(
      'Padrão fiscal incompleto',
    );
  });

  it('regime normal sem alíquota do ICMS ou do PIS é barrado antes da SEFAZ', () => {
    const out = composeNote(
      input({ regime: 3, r: rule({ icmsCst: '00', pisCst: '01', cofinsCst: '01' }) }),
    );
    const d = out.issues.find((x) => x.title === 'Padrão fiscal incompleto')!.detail;
    expect(d).toContain('CST 00 do ICMS precisa da alíquota');
    expect(d).toContain('CST 01 do PIS');
    expect(d).toContain('CST 01 da COFINS');
  });

  it('regime normal com o IBS/CBS obrigatório: padrão sem IBS/CBS barra a nota (1115)', () => {
    const normal = rule({
      icmsCst: '00',
      icmsRate: '18',
      pisCst: '01',
      pisRate: '0.65',
      cofinsCst: '01',
      cofinsRate: '3',
    });
    const base = input({ regime: 3, r: normal });
    // Ainda não obrigatório: passa (a tela só avisa).
    expect(titles(base)).toEqual([]);
    const required = { ...base, settings: { ...base.settings, ibsCbsRequired: true } };
    const issue = composeNote(required).issues.find((x) => x.code === '1115')!;
    expect(issue.title).toBe('Falta o IBS/CBS da reforma tributária');
    expect(issue.detail).toContain('o padrão P1 (Comida)');
    expect(issue.fix).toBe('rules');
    // Com o IBS/CBS no padrão, passa.
    const ok = input({
      regime: 3,
      r: { ...normal, ibsCbsCst: '200', ibsCbsClass: '200047', cbsRate: '0.9', ibsUfRate: '0.1' },
    });
    expect(titles({ ...ok, settings: { ...ok.settings, ibsCbsRequired: true } })).toEqual([]);
    // Simples não é afetado.
    expect(titles({ ...input(), settings: { ...input().settings, ibsCbsRequired: true } })).toEqual(
      [],
    );
  });

  it('dinheiro com troco: o pagamento leva o valor entregue e a nota o troco', () => {
    const { payload } = composeNote(
      input({ payments: [{ method: 'cash', net: '100.00', change: '20.00' }] }),
    );
    expect(payload.formas_pagamento).toEqual([
      { forma_pagamento: '01', valor_pagamento: '120.00' },
    ]);
    expect(payload.valor_troco).toBe('20.00');
  });

  it('ICMS-ST sem CEST vira aviso no item', () => {
    expect(titles(input({ r: rule({ cfop: '5405', icmsCst: '500' }) }))).toContain(
      'Item com ICMS-ST sem CEST',
    );
    const ok = input({ r: rule({ cfop: '5405', icmsCst: '500' }) });
    ok.items[0].cest = '0300700';
    expect(titles(ok)).toEqual([]);
  });

  it('NFC-e manda o destinatário sempre como não contribuinte', () => {
    const { payload } = composeNote(
      input({
        recipient: { name: 'Empresa', cnpj: '11222333000181', ie: '123456789', ieIndicator: 1 },
      }),
    );
    expect(payload.indicador_inscricao_estadual_destinatario).toBe('9');
    expect(payload.inscricao_estadual_destinatario).toBeUndefined();
  });

  it('IBS/CBS de bar e restaurante (200047) leva a redução de 40% e a alíquota efetiva', () => {
    const { payload, issues } = composeNote(
      input({
        r: rule({ ibsCbsCst: '200', ibsCbsClass: '200047', cbsRate: '0.9', ibsUfRate: '0.1' }),
      }),
    );
    expect(issues).toEqual([]);
    const it0 = (payload.items as Record<string, unknown>[])[0];
    expect(it0).toMatchObject({
      cbs_aliquota: '0.9',
      cbs_percentual_reducao_aliquota: '40',
      cbs_aliquota_efetiva: '0.54',
      cbs_valor: '0.54',
      ibs_uf_aliquota_efetiva: '0.06',
      ibs_uf_valor: '0.06',
    });
    expect(
      titles(input({ r: rule({ ibsCbsCst: '200', ibsCbsClass: '200030', cbsRate: '0.9' }) })),
    ).toContain('Padrão fiscal incompleto');
  });

  it('NF-e de delivery não usa a presença "entrega a domicílio" (só da NFC-e)', () => {
    const base = input({
      kind: 'nfe',
      recipient: {
        name: 'Cliente',
        cpf: '52998224725',
        street: 'Rua A',
        number: '1',
        district: 'Centro',
        city: 'São Paulo',
        state: 'SP',
        cep: '01001000',
      },
    });
    base.order.channel = 'delivery';
    expect(composeNote({ ...base, operation: { presence: '4' } }).payload.presenca_comprador).toBe(
      '9',
    );
    expect(composeNote(base).payload.presenca_comprador).toBe('9');
  });

  it('endereço e e-mail do destinatário respeitam os 60 caracteres do leiaute', () => {
    const long = (t: string) => `${t} ${'x'.repeat(90)}`;
    const p = composeNote(
      input({
        kind: 'nfe',
        recipient: {
          name: 'Cliente',
          cpf: '52998224725',
          street: long('Avenida'),
          number: '1',
          complement: long('Bloco'),
          district: long('Bairro'),
          city: long('Cidade'),
          state: 'SP',
          cep: '01001000',
          email: `${'a'.repeat(60)}@exemplo.com.br`,
        },
      }),
    ).payload;
    for (const k of [
      'logradouro_destinatario',
      'complemento_destinatario',
      'bairro_destinatario',
      'municipio_destinatario',
    ])
      expect(String(p[k]).length, k).toBeLessThanOrEqual(60);
    expect(String(p.logradouro_destinatario).startsWith('Avenida')).toBe(true);
    // E-mail com mais de 60 caracteres sai da nota (o leiaute não aceita cortar um endereço).
    expect(p.email_destinatario).toBeUndefined();
    const ok = composeNote(
      input({
        kind: 'nfe',
        recipient: {
          name: 'Cliente',
          cpf: '52998224725',
          email: 'cliente@exemplo.com.br',
        },
      }),
    ).payload;
    expect(ok.email_destinatario).toBe('cliente@exemplo.com.br');
  });

  it('NF-e para não contribuinte de outro estado usa 6108; o 5405 vira 6404', () => {
    const rec = {
      name: 'Cliente',
      cpf: '52998224725',
      street: 'Rua A',
      number: '1',
      district: 'Centro',
      city: 'Rio de Janeiro',
      state: 'RJ',
      cep: '20000000',
    };
    const cfop = (r: FiscalRule) =>
      (
        composeNote(input({ kind: 'nfe', recipient: rec, r })).payload.items as { cfop: string }[]
      )[0].cfop;
    expect(cfop(rule())).toBe('6108');
    expect(cfop(rule({ cfop: '5405', icmsCst: '500' }))).toBe('6404');
  });

  it('pedido do iFood leva o intermediador (CNPJ do iFood e o código da loja)', () => {
    const { payload } = composeNote(
      input({ intermediary: { cnpj: '14380200000121', storeId: 'loja-123' } }),
    );
    expect(payload).toMatchObject({
      indicador_intermediario: '1',
      cnpj_intermediario: '14380200000121',
      id_intermediario: 'loja-123',
    });
    expect(composeNote(input()).payload.indicador_intermediario).toBeUndefined();
  });

  it('NF-e de pedido de aplicativo sai como venda pela internet', () => {
    const base = input({
      kind: 'nfe',
      recipient: {
        name: 'Cliente',
        cpf: '52998224725',
        street: 'Rua A',
        number: '1',
        district: 'Centro',
        city: 'São Paulo',
        state: 'SP',
        cep: '01001000',
      },
    });
    base.order.source = 'app';
    base.order.channel = 'delivery';
    expect(composeNote(base).payload.presenca_comprador).toBe('2');
  });
});

describe('pagamentos na nota (0.385)', () => {
  it('cartão da maquininha leva o CNPJ, a bandeira e a autorização (tpIntegra 2)', () => {
    expect(
      paymentLines([
        {
          method: 'credit',
          net: '50.00',
          acquirer: '16501555000157',
          cardBrand: '02',
          cardAuth: 'A1B2C3',
        },
      ]),
    ).toEqual([
      {
        forma_pagamento: '03',
        valor_pagamento: '50.00',
        tipo_integracao: '2',
        cnpj_credenciadora: '16501555000157',
        bandeira_operadora: '02',
        numero_autorizacao: 'A1B2C3',
      },
    ]);
  });

  it('PagBank é integrado (tpIntegra 1) e o Pix dele é dinâmico (17) com o grupo do cartão', () => {
    const [card, pix] = paymentLines([
      {
        method: 'credit',
        net: '30.00',
        integrated: true,
        acquirer: '08561701000101',
        cardBrand: '01',
        cardAuth: 'CHAR_123',
      },
      {
        method: 'pix',
        net: '20.00',
        integrated: true,
        pixKind: 'dynamic',
        acquirer: '08561701000101',
      },
    ]);
    expect(card).toMatchObject({
      forma_pagamento: '03',
      tipo_integracao: '1',
      bandeira_operadora: '01',
    });
    expect(pix).toMatchObject({
      forma_pagamento: '17',
      tipo_integracao: '1',
      cnpj_credenciadora: '08561701000101',
    });
  });

  it('Pix estático (QR Code fixo, comprovante) é 20 e nunca leva o grupo do cartão', () => {
    expect(paymentLines([{ method: 'pix', net: '12.00', pixKind: 'static' }])).toEqual([
      { forma_pagamento: '20', valor_pagamento: '12.00' },
    ]);
    // Sem dizer o tipo, o Pix continua dinâmico (o de antes).
    expect(paymentLines([{ method: 'pix', net: '12.00' }])[0]).toMatchObject({
      forma_pagamento: '17',
      tipo_integracao: '2',
    });
  });

  it('junta só pagamentos iguais: autorizações diferentes ficam em linhas separadas', () => {
    const lines = paymentLines([
      { method: 'cash', net: '10.00' },
      { method: 'cash', net: '5.50' },
      { method: 'debit', net: '20.00', acquirer: '01027058000191', cardAuth: '111' },
      { method: 'debit', net: '15.00', acquirer: '01027058000191', cardAuth: '222' },
      { method: 'debit', net: '5.00', acquirer: '01027058000191' },
      { method: 'debit', net: '5.00', acquirer: '01027058000191' },
    ]);
    expect(lines.map((l) => [l.forma_pagamento, l.valor_pagamento])).toEqual([
      ['01', '15.50'],
      ['04', '20.00'],
      ['04', '15.00'],
      ['04', '10.00'],
    ]);
  });

  it('a nota inteira sai com as linhas de pagamento montadas', () => {
    const out = composeNote(
      input({
        payments: [
          { method: 'credit', net: '60.00', acquirer: '01425787000104', cardBrand: '06' },
          { method: 'pix', net: '40.00', pixKind: 'static' },
        ],
      }),
    );
    expect(out.issues).toEqual([]);
    expect(out.payload.formas_pagamento).toEqual([
      {
        forma_pagamento: '03',
        valor_pagamento: '60.00',
        tipo_integracao: '2',
        cnpj_credenciadora: '01425787000104',
        bandeira_operadora: '06',
      },
      { forma_pagamento: '20', valor_pagamento: '40.00' },
    ]);
  });
});
