import { describe, expect, it } from 'vitest';
import {
  conferirAssinatura,
  pfxDeTeste,
  temFerramenta,
  validarXsd,
} from '../../../test/emissor-apoio';
import { abrirPfx } from './assinatura';
import { montarChave } from './chave';
import {
  CCE_COND_USO,
  consSitNFe,
  consStatServ,
  envEvento,
  EventoInvalido,
  eventoAssinado,
  idEvento,
  idInutilizacao,
  inutNFe,
  procEventoNFe,
  procInutNFe,
} from './mensagens';
import { findEl, parseXml, textOf } from './xml';

const xmllint = temFerramenta('xmllint');
const xmlsec = temFerramenta('xmlsec1');
const cert = abrirPfx(pfxDeTeste(), 'senha-teste');

const CNPJ = '12345678000195';
const chave = (modelo: '55' | '65', numero = 1) =>
  montarChave({
    uf: 'SP',
    aamm: '2612',
    cnpj: CNPJ,
    modelo,
    serie: 2,
    numero,
    tpEmis: 1,
    cNF: '12345678',
  });
const DH = '2026-12-08T10:15:00-03:00';
const PROT = '135260000000001';

const ok = (xml: string, xsd: string) => {
  const r = validarXsd(xml, xsd);
  expect(r.saida).toContain('validates');
  expect(r.ok).toBe(true);
};

describe('consultas', () => {
  it.runIf(xmllint)('situação do serviço e consulta pela chave seguem o XSD', () => {
    const st = consStatServ('PR', 2);
    expect(st).toBe(
      '<consStatServ xmlns="http://www.portalfiscal.inf.br/nfe" versao="4.00"><tpAmb>2</tpAmb><cUF>41</cUF><xServ>STATUS</xServ></consStatServ>',
    );
    ok(st, 'consStatServ_v4.00.xsd');
    ok(consSitNFe(chave('65'), 2), 'consSitNFe_v4.00.xsd');
  });
});

describe('eventos', () => {
  it.runIf(xmllint)('cancelamento: XSD, assinatura e Id', () => {
    const k = chave('65');
    const ev = eventoAssinado(
      {
        tipo: 'cancelamento',
        chave: k,
        tpAmb: 2,
        cnpj: CNPJ,
        dhEvento: DH,
        nSeq: 1,
        nProt: PROT,
        texto: 'Cliente desistiu da compra no balcão',
      },
      cert,
    );
    expect(ev.id).toBe(`ID110111${k}01`);
    const lote = envEvento(ev.xml, '1');
    ok(lote, 'envEventoCancNFe_v1.00.xsd');
    const el = parseXml(ev.xml);
    expect(textOf(findEl(el, 'cOrgao'))).toBe('35');
    // Acento sai limpo no padrão do leiaute (só Latin-1, sem espaços duplos).
    expect(textOf(findEl(el, 'xJust'))).toBe('Cliente desistiu da compra no balcão');
    if (xmlsec) expect(conferirAssinatura(ev.xml, 'infEvento').ok).toBe(true);
  });

  it.runIf(xmllint)('cancelamento por substituição: leva o órgão autor e a chave nova', () => {
    const k = chave('65');
    const nova = chave('65', 2);
    const ev = eventoAssinado(
      {
        tipo: 'substituicao',
        chave: k,
        tpAmb: 2,
        cnpj: CNPJ,
        dhEvento: DH,
        nSeq: 1,
        nProt: PROT,
        texto: 'Nota emitida em duplicidade no caixa',
        chaveSubstituta: nova,
        verAplic: 'Comandou 0.364.0',
      },
      cert,
    );
    ok(envEvento(ev.xml, '2'), 'envEventoCancSubst_v1.00.xsd');
    expect(textOf(findEl(parseXml(ev.xml), 'chNFeRef'))).toBe(nova);
    if (xmlsec) expect(conferirAssinatura(ev.xml, 'infEvento').ok).toBe(true);
  });

  it.runIf(xmllint)('carta de correção: só NF-e, texto fixo e até 20', () => {
    const k = chave('55');
    const ev = eventoAssinado(
      {
        tipo: 'correcao',
        chave: k,
        tpAmb: 2,
        cnpj: CNPJ,
        dhEvento: DH,
        nSeq: 3,
        texto: 'Endereço de entrega: Rua das Flores, 120, fundos',
      },
      cert,
    );
    expect(ev.id).toBe(idEvento('110110', k, 3));
    ok(envEvento(ev.xml, '3'), 'envCCe_v1.00.xsd');
    expect(textOf(findEl(parseXml(ev.xml), 'xCondUso'))).toBe(CCE_COND_USO);
    if (xmlsec) expect(conferirAssinatura(ev.xml, 'infEvento').ok).toBe(true);

    const base = {
      tipo: 'correcao' as const,
      tpAmb: 2 as const,
      cnpj: CNPJ,
      dhEvento: DH,
      texto: 'Texto de correção comprido',
    };
    expect(() => eventoAssinado({ ...base, chave: chave('65'), nSeq: 1 }, cert)).toThrow(
      'só existe para NF-e',
    );
    expect(() => eventoAssinado({ ...base, chave: k, nSeq: 21 }, cert)).toThrow('20 cartas');
    expect(() => eventoAssinado({ ...base, chave: k, nSeq: 1, texto: 'curto' }, cert)).toThrow(
      EventoInvalido,
    );
  });

  it('cancelamento sem protocolo ou motivo curto é recusado antes de ir', () => {
    const base = {
      tipo: 'cancelamento' as const,
      chave: chave('65'),
      tpAmb: 2 as const,
      cnpj: CNPJ,
      dhEvento: DH,
      nSeq: 1,
    };
    expect(() => eventoAssinado({ ...base, texto: 'Motivo comprido o bastante' }, cert)).toThrow(
      'protocolo',
    );
    expect(() => eventoAssinado({ ...base, nProt: PROT, texto: 'curto' }, cert)).toThrow(
      '15 letras',
    );
    expect(() =>
      eventoAssinado(
        { ...base, tipo: 'substituicao', nProt: PROT, texto: 'Motivo comprido o bastante' },
        cert,
      ),
    ).toThrow('chave da nota que substitui');
  });

  it('procEventoNFe junta o evento e o retorno', () => {
    const p = procEventoNFe('<evento/>', '<retEvento/>');
    expect(p).toBe(
      '<procEventoNFe xmlns="http://www.portalfiscal.inf.br/nfe" versao="1.00"><evento/><retEvento/></procEventoNFe>',
    );
  });
});

describe('inutilização', () => {
  const pedido = {
    uf: 'MG' as const,
    tpAmb: 2 as const,
    cnpj: CNPJ,
    ano: '26',
    modelo: '65' as const,
    serie: 2,
    inicio: 10,
    fim: 12,
    justificativa: 'Números pulados por falha no sistema',
  };

  it.runIf(xmllint)('segue o XSD e a assinatura confere', () => {
    const r = inutNFe(pedido, cert);
    expect(r.id).toBe(`ID3126${CNPJ}65002000000010000000012`);
    expect(r.id).toBe(idInutilizacao(pedido));
    ok(r.xml, 'inutNFe_v4.00.xsd');
    if (xmlsec) expect(conferirAssinatura(r.xml, 'infInut').ok).toBe(true);
    expect(procInutNFe('<inutNFe/>', '<retInutNFe/>')).toContain('<procInutNFe');
  });

  it('recusa faixa, ano e motivo inválidos', () => {
    expect(() => inutNFe({ ...pedido, fim: 9 }, cert)).toThrow('Faixa');
    expect(() => inutNFe({ ...pedido, inicio: 0 }, cert)).toThrow('Faixa');
    expect(() => inutNFe({ ...pedido, ano: '2026' }, cert)).toThrow('Ano');
    expect(() => inutNFe({ ...pedido, justificativa: 'pouco' }, cert)).toThrow('15 letras');
  });
});
