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
    // Entrega a domicílio leva o transportador (786): o próprio restaurante, transporte próprio.
    const transp = findEl(r.el, 'transp')!;
    expect(textIn(transp, 'modFrete')).toBe('3');
    const transporta = findEl(transp, 'transporta')!;
    expect(textIn(transporta, 'CNPJ')).toBe('12345678000195');
    expect(textIn(transporta, 'xNome')).toBe('Lanchonete Teste Ltda');
    expect(textIn(transporta, 'IE')).toBe('123456789012');
    expect(textIn(transporta, 'xEnder')).toBe('Rua das Flores, 100');
    expect(textIn(transporta, 'xMun')).toBe('São Paulo');
    expect(textIn(transporta, 'UF')).toBe('SP');
  });

  it('balcão e mesa: sem transportador e frete "sem ocorrência" (754 e 753)', () => {
    const r = emitida(nota(compose({ order: { channel: 'table' } })));
    const transp = findEl(r.el, 'transp')!;
    expect(textIn(transp, 'modFrete')).toBe('9');
    expect(findEl(transp, 'transporta')).toBeFalsy();
  });

  it('entrega de restaurante isento de IE: transportador sem IE (559)', () => {
    const payload = compose({
      order: { channel: 'delivery', totalCents: 3000 },
      recipient: {
        cpf: '52998224725',
        street: 'Rua A',
        number: '1',
        district: 'Centro',
        city: 'São Paulo',
        state: 'SP',
        cep: '01001-000',
      },
    });
    const r = emitida(nota(payload, { destCMun: '3550308', emitente: emitente({ ie: '' }) }));
    const transporta = findEl(findEl(r.el, 'transp')!, 'transporta')!;
    expect(textIn(transporta, 'CNPJ')).toBe('12345678000195');
    expect(findEl(transporta, 'IE')).toBeFalsy();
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

  it('Simples com os campos da NT 2026.005 (cAtivSN, tpRegimeIBSCBS e gTribSN)', () => {
    const rr = rule({ ibsCbsCst: '000', ibsCbsClass: '000001', cbsRate: '0.9', ibsUfRate: '0.1' });
    const r = emitida(
      nota(compose({ items: [item(rr)] }), {
        emitente: emitente({ tpRegimeIBSCBS: '1', cAtivSN: '01' }),
        simplesRtc: { pIBSSN: '0.1', pCBSSN: '0.9' },
      }),
    );
    expect(textIn(r.el, 'cAtivSN')).toBe('01');
    expect(textIn(r.el, 'tpRegimeIBSCBS')).toBe('1');
    expect(textIn(findEl(r.el, 'gCBSSN'), 'vCBSSN')).toBe('0.27');
    // Produção antes de 14/12/2026: os campos novos não vão.
    const antes = montarInfNFe(
      nota(compose({ items: [item(rr)] }), {
        tpAmb: 1,
        emitente: emitente({ tpRegimeIBSCBS: '1' }),
        simplesRtc: { pCBSSN: '0.9' },
      }),
    );
    expect(antes.infNFe).not.toContain('cAtivSN');
    expect(antes.infNFe).not.toContain('gTribSN');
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

  it('NF-e de devolução: entrada, nota referenciada e "90 - Sem pagamento" (871)', () => {
    const original = '35261212345678000195650020000000011123456789';
    const payload = composeNote({
      kind: 'nfe',
      cnpj: '12345678000195',
      issuerUf: 'SP',
      regime: 1,
      order: {
        channel: 'counter',
        source: 'pos',
        subtotalCents: 3000,
        discountCents: 0,
        surchargeCents: 0,
        deliveryFeeCents: 0,
        totalCents: 3000,
      },
      items: [item(rule())],
      payments: [{ method: 'cash', net: '30.00' }],
      settings: {
        defaultCfop: '5102',
        defaultCode: '102',
        defaultNcm: null,
        nature: 'VENDA',
        additionalInfo: null,
        strictRules: true,
      },
      recipient: {
        name: 'Maria da Silva',
        cpf: '52998224725',
        street: 'Rua B',
        number: '20',
        district: 'Centro',
        city: 'São Paulo',
        state: 'SP',
        cep: '01002000',
      },
      operation: {
        nature: 'DEVOLUCAO DE VENDA',
        purpose: '4',
        presence: '0',
        freight: '9',
        referencedKey: original,
        entry: true,
      },
    }).payload;
    const r = emitida(nota(payload, { modelo: '55', destCMun: '3550308' }));
    expect(textIn(r.el, 'finNFe')).toBe('4');
    expect(textIn(r.el, 'tpNF')).toBe('0');
    expect(textIn(r.el, 'refNFe')).toBe(original);
    expect(textIn(r.el, 'CFOP')).toBe('1202');
    const pag = findEl(r.el, 'pag')!;
    expect(textIn(pag, 'tPag')).toBe('90');
    expect(textIn(pag, 'vPag')).toBe('0.00');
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
