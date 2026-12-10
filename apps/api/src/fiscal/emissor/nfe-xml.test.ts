import { describe, expect, it } from 'vitest';
import {
  c14n,
  conferirAssinatura,
  pfxDeTeste,
  temFerramenta,
  validarXsd,
} from '../../../test/emissor-apoio';
import { compose, emitente, item, nota, QR, rule } from '../../../test/emissor-notas';
import { composeNote } from '../fiscal-compose';
import { abrirPfx } from './assinatura';
import { chaveValida } from './chave';
import { enviNFe, notaAssinada, type QrConfig } from './nfe';
import {
  HOMOLOG_DEST,
  HOMOLOG_ITEM,
  hashCsrt,
  montarInfNFe,
  NotaInvalida,
  type NotaXmlInput,
} from './nfe-xml';
import { findEl, parseXml, textIn, textOf } from './xml';

const xsd = temFerramenta('xmllint');
const xmlsec = temFerramenta('xmlsec1');

const cert = abrirPfx(pfxDeTeste(), 'senha-teste');

/** Monta, assina e confere: XSD do lote, assinatura e forma canônica. */
function emitida(n: NotaXmlInput, qr: QrConfig | null = n.modelo === '65' ? QR : null) {
  const r = notaAssinada(n, cert, qr);
  const doc = `<?xml version="1.0" encoding="UTF-8"?>${enviNFe(r.xml, '1')}`;
  if (xsd) {
    const v = validarXsd(doc, 'enviNFe_v4.00.xsd');
    expect(v.saida).toContain('validates');
    expect(v.ok).toBe(true);
    // O XML já sai canônico: a C14N do xmllint devolve o mesmo texto (sem a declaração).
    expect(c14n(r.xml)).toBe(r.xml);
  }
  if (xmlsec) {
    const s = conferirAssinatura(r.xml, 'infNFe');
    expect(s.saida).toMatch(/OK/);
    expect(s.ok).toBe(true);
  }
  return { ...r, el: parseXml(r.xml) };
}

describe('XML 4.00 da NFC-e e da NF-e', () => {
  it('balcão (Simples, CSOSN 102): chave, homologação e QR Code v3', () => {
    const r = emitida(nota(compose()));
    expect(chaveValida(r.chave)).toBe(true);
    expect(r.chave).toMatch(/^3526121234567800019565002000000001112345678\d$/);
    expect(textIn(r.el, 'xProd')).toBe(HOMOLOG_ITEM);
    expect(textIn(r.el, 'CSOSN')).toBe('102');
    expect(textIn(r.el, 'vNF')).toBe('30.00');
    expect(r.qrCode).toBe(`${QR.url}?p=${r.chave}|3|2`);
    expect(textIn(r.el, 'urlChave')).toBe(QR.urlChave);
    // Ordem do leiaute: infNFe, infNFeSupl, Signature.
    expect(r.xml.indexOf('<infNFeSupl>')).toBeLessThan(r.xml.indexOf('<Signature'));
    expect(r.xml).not.toMatch(/\/>/);
    expect(r.xml).not.toMatch(/>\s+</);
  });

  it('mesa com taxa de serviço e desconto: vOutro e vDesc por item, total igual ao pedido', () => {
    const items = [
      item(rule(), { id: 'a', productId: 'pa', name: 'Prato feito', totalCents: 4590 }),
      item(rule(), { id: 'b', productId: 'pb', name: 'Suco de laranja', totalCents: 1200 }),
    ];
    const r = emitida(
      nota(
        compose({
          items,
          order: { channel: 'table', discountCents: 590, surchargeCents: 520, totalCents: 5720 },
        }),
      ),
    );
    expect(textIn(r.el, 'vDesc')).toBe('4.68');
    expect(textOf(findEl(findEl(r.el, 'ICMSTot')!, 'vOutro'))).toBe('5.20');
    expect(textOf(findEl(findEl(r.el, 'ICMSTot')!, 'vDesc'))).toBe('5.90');
    expect(textOf(findEl(findEl(r.el, 'ICMSTot')!, 'vNF'))).toBe('57.20');
    expect(r.totais.vNF).toBe(5720);
  });

  it('delivery com CPF e endereço (cMun pelo CEP), vários pagamentos e cartão', () => {
    const payload = compose({
      order: { channel: 'delivery', deliveryFeeCents: 700, totalCents: 3700 },
      recipient: {
        name: 'Maria da Silva',
        cpf: '529.982.247-25',
        street: 'Av. Paulista',
        number: '1000',
        complement: 'Apto 12',
        district: 'Bela Vista',
        city: 'São Paulo',
        state: 'SP',
        cep: '01310-100',
      },
    });
    payload.formas_pagamento = [
      { forma_pagamento: '01', valor_pagamento: '7.00' },
      { forma_pagamento: '17', valor_pagamento: '30.00', tipo_integracao: '2' },
    ];
    const r = emitida(nota(payload, { destCMun: '3550308' }));
    const dest = findEl(r.el, 'dest')!;
    expect(textIn(dest, 'CPF')).toBe('52998224725');
    expect(textIn(dest, 'xNome')).toBe(HOMOLOG_DEST);
    expect(textIn(dest, 'cMun')).toBe('3550308');
    expect(textIn(dest, 'indIEDest')).toBe('9');
    expect(textIn(r.el, 'indPres')).toBe('4');
    expect(textIn(r.el, 'indIntermed')).toBe('0');
    expect(textIn(r.el, 'tpIntegra')).toBe('2');
    expect(textIn(findEl(r.el, 'ICMSTot'), 'vOutro')).toBe('7.00');
  });

  it('cartão da maquininha e PagBank: grupo card na ordem do leiaute; Pix estático sem card', () => {
    const payload = compose({
      order: { totalCents: 3000 },
      payments: [
        {
          method: 'credit',
          net: '10.00',
          acquirer: '16501555000157',
          cardBrand: '02',
          cardAuth: 'AUT-123456',
        },
        {
          method: 'debit',
          net: '8.00',
          integrated: true,
          acquirer: '08561701000101',
          cardBrand: '06',
          cardAuth: 'CHAR_4F2A9C1B-11AA-4C3D-9E8F-0123456789AB',
        },
        { method: 'pix', net: '12.00', pixKind: 'static' },
      ],
    });
    const r = emitida(nota(payload));
    const det = r.xml.match(/<detPag>.*?<\/detPag>/g)!;
    expect(det).toHaveLength(3);
    expect(det[0]).toBe(
      '<detPag><tPag>03</tPag><vPag>10.00</vPag><card><tpIntegra>2</tpIntegra>' +
        '<CNPJ>16501555000157</CNPJ><tBand>02</tBand><cAut>AUT-123456</cAut></card></detPag>',
    );
    expect(det[1]).toContain(
      '<tpIntegra>1</tpIntegra><CNPJ>08561701000101</CNPJ><tBand>06</tBand>',
    );
    expect(det[1]).toContain('<cAut>CHAR_4F2A9C1B-11AA-4C3D-9E8F-0123456789AB</cAut>');
    expect(det[2]).toBe('<detPag><tPag>20</tPag><vPag>12.00</vPag></detPag>');
  });

  it('delivery sem o código do município: para antes de enviar (a SEFAZ recusaria, 788)', () => {
    const payload = compose({
      order: { channel: 'delivery' },
      recipient: {
        cpf: '52998224725',
        street: 'Rua A',
        number: '1',
        district: 'Centro',
        city: 'São Paulo',
        state: 'SP',
      },
    });
    expect(payload.presenca_comprador).toBe('4');
    expect(() => montarInfNFe(nota(payload))).toThrow(NotaInvalida);
    expect(() => montarInfNFe(nota(payload))).toThrow(/código do município/);
  });

  it('delivery sem endereço ou sem CPF: para com a rejeição que a SEFAZ daria', () => {
    const semEndereco = { ...compose({ order: { channel: 'delivery' } }, false) };
    semEndereco.cpf_destinatario = '52998224725';
    expect(() => montarInfNFe(nota(semEndereco, { destCMun: '3550308' }))).toThrow(/788/);
    const semCpf = { ...compose({ order: { channel: 'delivery' } }, false) };
    expect(() => montarInfNFe(nota(semCpf, { destCMun: '3550308' }))).toThrow(/787/);
  });

  it('delivery sem número na casa: o endereço vai com "S/N"', () => {
    const payload = {
      ...compose({ order: { channel: 'delivery' } }, false),
      cpf_destinatario: '52998224725',
      logradouro_destinatario: 'Estrada do Sítio',
      numero_destinatario: '',
      bairro_destinatario: 'Zona Rural',
      municipio_destinatario: 'São Paulo',
      uf_destinatario: 'SP',
    };
    const r = emitida(nota(payload, { destCMun: '3550308' }));
    const end = findEl(r.el, 'enderDest')!;
    expect(textIn(end, 'nro')).toBe('S/N');
    expect(textIn(end, 'cMun')).toBe('3550308');
  });

  it('balcão com CPF e endereço sem código do município: sai sem o endereço (é opcional)', () => {
    const payload = compose({
      recipient: {
        cpf: '52998224725',
        street: 'Rua A',
        number: '1',
        district: 'Centro',
        city: 'São Paulo',
        state: 'SP',
      },
    });
    expect(payload.presenca_comprador).toBe('1');
    const r = emitida(nota(payload));
    expect(findEl(r.el, 'enderDest')).toBeFalsy();
    expect(textIn(findEl(r.el, 'dest')!, 'CPF')).toBe('52998224725');
  });

  it('pedido do iFood: grupo do intermediador', () => {
    const payload = compose({
      order: { channel: 'delivery', source: 'app' },
      recipient: {
        cpf: '52998224725',
        street: 'Rua A',
        number: '1',
        district: 'Centro',
        city: 'São Paulo',
        state: 'SP',
      },
      intermediary: { cnpj: '14380200000121', storeId: 'loja-123' },
    });
    const r = emitida(nota(payload, { destCMun: '3550308' }));
    expect(textIn(r.el, 'indIntermed')).toBe('1');
    const i = findEl(r.el, 'infIntermed')!;
    expect(textIn(i, 'CNPJ')).toBe('14380200000121');
    expect(textIn(i, 'idCadIntTran')).toBe('loja-123');
  });

  it('regime normal com ICMS 00, PIS/COFINS 01 e IBS/CBS 200047 (redução de 40%)', () => {
    const r00 = rule({
      icmsCst: '00',
      icmsRate: '18',
      pisCst: '01',
      pisRate: '1.65',
      cofinsCst: '01',
      cofinsRate: '7.6',
      ibsCbsCst: '200',
      ibsCbsClass: '200047',
      cbsRate: '0.9',
      ibsUfRate: '0.1',
      ibsMunRate: '0',
      approxTaxRate: '13.45',
    });
    const r = emitida(
      nota(compose({ regime: 3, items: [item(r00, { totalCents: 10000 })] }), {
        emitente: emitente({ crt: 3 }),
      }),
    );
    expect(textIn(findEl(r.el, 'ICMS00'), 'pICMS')).toBe('18.00');
    expect(textIn(findEl(r.el, 'ICMS00'), 'vICMS')).toBe('18.00');
    expect(textIn(findEl(r.el, 'PISAliq'), 'pPIS')).toBe('1.65');
    expect(textIn(findEl(r.el, 'COFINSAliq'), 'pCOFINS')).toBe('7.60');
    const ibs = findEl(r.el, 'IBSCBS')!;
    expect(textIn(ibs, 'CST')).toBe('200');
    expect(textIn(ibs, 'cClassTrib')).toBe('200047');
    expect(textIn(findEl(ibs, 'gCBS'), 'pRedAliq')).toBe('40.00');
    expect(textIn(findEl(ibs, 'gCBS'), 'pAliqEfet')).toBe('0.54');
    expect(textIn(findEl(ibs, 'gCBS'), 'vCBS')).toBe('0.54');
    expect(textIn(findEl(r.el, 'IBSCBSTot'), 'vBCIBSCBS')).toBe('100.00');
    expect(textIn(findEl(r.el, 'ICMSTot'), 'vTotTrib')).toBe('13.45');
  });

  it('gorjeta sai da base do IBS/CBS, mas fica em vOutro e no total', () => {
    const rr = rule({
      icmsCst: '00',
      icmsRate: '18',
      ibsCbsCst: '000',
      ibsCbsClass: '000001',
      cbsRate: '0.9',
      ibsUfRate: '0.1',
      ibsMunRate: '0',
    });
    const payload = compose({
      regime: 3,
      items: [item(rr, { totalCents: 10000 })],
      order: { channel: 'table', surchargeCents: 1000, totalCents: 11000 },
    });
    expect(payload.comandou_gorjeta_itens).toEqual(['10.00']);
    const r = emitida(nota(payload, { emitente: emitente({ crt: 3 }) }));
    expect(textIn(findEl(r.el, 'gIBSCBS'), 'vBC')).toBe('100.00');
    expect(textIn(findEl(r.el, 'ICMS00'), 'vBC')).toBe('110.00');
    expect(textIn(findEl(r.el, 'ICMSTot'), 'vNF')).toBe('110.00');
  });

  it('CNPJ com letras na chave e no emitente', () => {
    const r = emitida(
      nota(compose({ cnpj: '12ABC34501DE35' }), { emitente: emitente({ cnpj: '12ABC34501DE35' }) }),
    );
    expect(r.chave.slice(6, 20)).toBe('12ABC34501DE35');
    expect(textIn(findEl(r.el, 'emit'), 'CNPJ')).toBe('12ABC34501DE35');
  });

  it('Simples (CRT 1) pela NT 2026.005: cAtivSN, gTribSN com IBS e CBS e sem o gIBSCBS', () => {
    const rr = rule({ ibsCbsCst: '000', ibsCbsClass: '000001', cbsRate: '0.9', ibsUfRate: '0.1' });
    const r = emitida(
      nota(compose({ items: [item(rr)] }), {
        emitente: emitente({ cAtivSN: '01' }),
        simplesRtc: { pIBSSN: '0.1', pCBSSN: '0.9' },
      }),
    );
    expect(textIn(r.el, 'cAtivSN')).toBe('01');
    expect(r.xml).not.toContain('tpRegimeIBSCBS');
    // Sem regime regular: o IBS e a CBS vão só pelo grupo do Simples.
    expect(findEl(findEl(r.el, 'det')!, 'gIBSCBS')).toBeUndefined();
    expect(textIn(findEl(r.el, 'gIBSSN'), 'vIBSSN')).toBe('0.03');
    expect(textIn(findEl(r.el, 'gCBSSN'), 'vCBSSN')).toBe('0.27');
    expect(textIn(findEl(findEl(r.el, 'IBSCBSTot')!, 'gTribSN'), 'vCBSSN')).toBe('0.27');
    // Produção antes de 14/12/2026: os campos novos não vão.
    const antes = montarInfNFe(
      nota(compose({ items: [item(rr)] }), { tpAmb: 1, simplesRtc: { pCBSSN: '0.9' } }),
    );
    expect(antes.infNFe).not.toContain('cAtivSN');
    expect(antes.infNFe).not.toContain('gTribSN');
    // Em produção a partir da data do calendário, sim.
    const depois = montarInfNFe(
      nota(compose({ items: [item(rr)] }), {
        tpAmb: 1,
        dhEmi: '2026-12-14T10:00:00-03:00',
        simplesRtc: { pCBSSN: '0.9' },
      }),
    );
    expect(depois.infNFe).toContain('<cAtivSN>01</cAtivSN>');
    expect(depois.infNFe).toContain('<gCBSSN>');
    expect(depois.infNFe).not.toContain('<gIBSSN>');
  });

  it('Simples sem a alíquota do contador: cAtivSN vai, gTribSN não', () => {
    const rr = rule({ ibsCbsCst: '000', ibsCbsClass: '000001', cbsRate: '0.9', ibsUfRate: '0.1' });
    const r = emitida(
      nota(compose({ items: [item(rr)] }), { emitente: emitente({ cAtivSN: '90' }) }),
    );
    expect(textIn(r.el, 'cAtivSN')).toBe('90');
    expect(r.xml).not.toContain('gTribSN');
  });

  it('Simples com regime regular (tpRegimeIBSCBS 1): gIBSCBS normal e sem gTribSN', () => {
    const rr = rule({ ibsCbsCst: '000', ibsCbsClass: '000001', cbsRate: '0.9', ibsUfRate: '0.1' });
    const r = emitida(
      nota(compose({ items: [item(rr)] }), {
        emitente: emitente({ tpRegimeIBSCBS: '1' }),
        simplesRtc: { pIBSSN: '0.1', pCBSSN: '0.9' },
      }),
    );
    expect(textIn(r.el, 'tpRegimeIBSCBS')).toBe('1');
    expect(textIn(r.el, 'cAtivSN')).toBe('01');
    expect(textIn(findEl(r.el, 'gCBS'), 'vCBS')).toBe('0.27');
    expect(r.xml).not.toContain('gTribSN');
  });

  it('excesso de sublimite (CRT 2): gIBSCBS zerado e gTribSN só com a CBS', () => {
    const rr = rule({ ibsCbsCst: '000', ibsCbsClass: '000001', cbsRate: '0.9', ibsUfRate: '0.1' });
    const r = emitida(
      nota(compose({ items: [item(rr)] }), {
        emitente: emitente({ crt: 2 }),
        simplesRtc: { pIBSSN: '0.1', pCBSSN: '0.9' },
      }),
    );
    expect(Number(textIn(findEl(r.el, 'gIBSUF'), 'pIBSUF'))).toBe(0);
    expect(textIn(findEl(r.el, 'gCBS'), 'vCBS')).toBe('0.00');
    expect(r.xml).not.toContain('gIBSSN');
    expect(textIn(findEl(r.el, 'gCBSSN'), 'vCBSSN')).toBe('0.27');
  });

  it('regime normal com a opção pelo Simples pendente (2) e MEI sem IBS/CBS', () => {
    const rr = rule({
      icmsCst: '00',
      icmsRate: '18',
      pisCst: '01',
      pisRate: '0.65',
      cofinsCst: '01',
      cofinsRate: '3',
      ibsCbsCst: '000',
      ibsCbsClass: '000001',
      cbsRate: '0.9',
      ibsUfRate: '0.1',
    });
    const r = emitida(
      nota(compose({ regime: 3, items: [item(rr)] }), {
        emitente: emitente({ crt: 3, tpRegimeIBSCBS: '2' }),
        simplesRtc: { pIBSSN: '0.1', pCBSSN: '0.9' },
      }),
    );
    expect(textIn(r.el, 'tpRegimeIBSCBS')).toBe('2');
    expect(textIn(r.el, 'cAtivSN')).toBe('01');
    expect(textIn(findEl(r.el, 'gCBS'), 'vCBS')).toBe('0.27');
    expect(textIn(findEl(r.el, 'gIBSSN'), 'vIBSSN')).toBe('0.03');
    // Regime normal comum: nada do Simples.
    const normal = montarInfNFe(
      nota(compose({ regime: 3, items: [item(rr)] }), {
        emitente: emitente({ crt: 3 }),
        simplesRtc: { pCBSSN: '0.9' },
      }),
    );
    expect(normal.infNFe).not.toMatch(/cAtivSN|tpRegimeIBSCBS|gTribSN/);
    // MEI não informa o IBS/CBS.
    const mei = montarInfNFe(
      nota(
        compose({ regime: 4, items: [item(rule({ ibsCbsCst: '000', ibsCbsClass: '000001' }))] }),
        {
          emitente: emitente({ crt: 4 }),
        },
      ),
    );
    expect(mei.infNFe).not.toMatch(/IBSCBS|cAtivSN/);
    // Combinação fora da tabela da NT: recusa com texto simples.
    expect(() =>
      montarInfNFe(nota(compose(), { emitente: emitente({ crt: 3, tpRegimeIBSCBS: '1' }) })),
    ).toThrow(NotaInvalida);
    expect(() =>
      montarInfNFe(nota(compose(), { emitente: emitente({ crt: 1, tpRegimeIBSCBS: '2' }) })),
    ).toThrow(/regime normal/);
  });

  it('troco do dinheiro: vPag com o valor entregue e vTroco', () => {
    const payload = compose({
      order: { totalCents: 3000 },
      payments: [{ method: 'cash', net: '30.00', change: '20.00' }],
    });
    expect(payload.valor_troco).toBe('20.00');
    const r = emitida(nota(payload));
    expect(textIn(r.el, 'vPag')).toBe('50.00');
    expect(textIn(r.el, 'vTroco')).toBe('20.00');
    expect(textIn(r.el, 'vNF')).toBe('30.00');
  });

  it('NF-e para empresa com IPI e responsável técnico com CSRT', () => {
    const payload = composeNote({
      kind: 'nfe',
      cnpj: '12345678000195',
      issuerUf: 'SP',
      regime: 3,
      order: {
        channel: 'counter',
        source: 'pos',
        subtotalCents: 20000,
        discountCents: 0,
        surchargeCents: 0,
        deliveryFeeCents: 0,
        totalCents: 20000,
      },
      items: [
        item(rule({ icmsCst: '00', icmsRate: '18', ipiCst: '50', ipiRate: '5' }), {
          totalCents: 20000,
        }),
      ],
      payments: [{ method: 'pix', net: '210.00' }],
      settings: {
        defaultCfop: '5102',
        defaultCode: '00',
        defaultNcm: null,
        nature: 'VENDA',
        additionalInfo: 'Pedido 123',
        strictRules: true,
      },
      recipient: {
        name: 'Empresa Cliente Ltda',
        cnpj: '11222333000181',
        ieIndicator: 9,
        street: 'Rua B',
        number: '20',
        district: 'Centro',
        city: 'São Paulo',
        state: 'SP',
        cep: '01002000',
      },
      operation: {},
    }).payload;
    payload.formas_pagamento = [
      { forma_pagamento: '17', valor_pagamento: '210.00', tipo_integracao: '2' },
    ];
    const csrt = { id: '1', codigo: 'G8063VRTNDMO886SFNK5LDUDEI24XJ22YIPO' };
    const r = emitida(
      nota(payload, {
        modelo: '55',
        destCMun: '3550308',
        emitente: emitente({ crt: 3 }),
        respTec: {
          cnpj: '11222333000181',
          contato: 'Suporte',
          email: 'a@b.com',
          fone: '1133334444',
          csrt,
        },
      }),
    );
    expect(textIn(r.el, 'mod')).toBe('55');
    expect(textIn(r.el, 'tpImp')).toBe('1');
    expect(textIn(findEl(r.el, 'IPITrib'), 'vIPI')).toBe('10.00');
    expect(textIn(findEl(r.el, 'ICMSTot'), 'vNF')).toBe('210.00');
    expect(textIn(r.el, 'infCpl')).toBe('Pedido 123');
    expect(textIn(r.el, 'idCSRT')).toBe('01');
    expect(textIn(r.el, 'hashCSRT')).toBe(hashCsrt(csrt.codigo, r.chave));
    expect(r.qrCode).toBeNull();
    expect(r.xml).not.toContain('infNFeSupl');
  });

  it('textos fora do leiaute viram texto aceito (emoji, aspas, quebras)', () => {
    const payload = compose({ items: [item(rule(), { name: '“Combo” 🍔 do\nchef — grande' })] });
    const r = montarInfNFe(nota(payload, { tpAmb: 1 }));
    expect(r.infNFe).toContain('<xProd>"Combo" do chef - grande</xProd>');
  });

  it('recusa o que o emissor próprio não sabe montar, com texto simples', () => {
    const payload = compose(
      { regime: 3, items: [item(rule({ icmsCst: '10', icmsRate: '18' }))] },
      false,
    );
    expect(() => montarInfNFe(nota(payload, { emitente: emitente({ crt: 3 }) }))).toThrow(
      NotaInvalida,
    );
    expect(() =>
      montarInfNFe(
        nota(compose(), { emitente: emitente({ endereco: { ...emitente().endereco, cMun: '' } }) }),
      ),
    ).toThrow(/IBGE/);
  });
});
