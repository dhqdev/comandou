import { describe, expect, it } from 'vitest';
import { pfxDeTeste, temFerramenta, validarXsd } from '../../../test/emissor-apoio';
import { compose, nota, QR } from '../../../test/emissor-notas';
import { abrirPfx } from './assinatura';
import { notaAssinada, nfeProc } from './nfe';
import { NFE_NS } from './nfe-xml';
import {
  digestDaNota,
  lerAutorizacao,
  lerConsulta,
  lerEvento,
  lerInutilizacao,
  lerStatus,
  pedaco,
  versaoAutorizada,
} from './retorno';
import { abrirEnvelope, envelope, soapContentType, SoapFault } from './soap';
import { parseXml } from './xml';

const xmllint = temFerramenta('xmllint');
const cert = abrirPfx(pfxDeTeste(), 'senha-teste');

const AUT = { operation: 'NFeAutorizacao4', method: 'nfeAutorizacaoLote' };
const resposta = (corpo: string, op = 'NFeAutorizacao4') =>
  `<?xml version="1.0" encoding="utf-8"?><soap:Envelope xmlns:soap="http://www.w3.org/2003/05/soap-envelope"><soap:Body><nfeResultMsg xmlns="http://www.portalfiscal.inf.br/nfe/wsdl/${op}">${corpo}</nfeResultMsg></soap:Body></soap:Envelope>`;

const protNFe = (
  chave: string,
  digVal: string,
  cStat = '100',
  xMotivo = 'Autorizado o uso da NF-e',
) =>
  `<protNFe versao="4.00"><infProt Id="ID135260000000001"><tpAmb>2</tpAmb><verAplic>SP_NFCE_PL_009_V400</verAplic><chNFe>${chave}</chNFe><dhRecbto>2026-12-08T12:30:02-03:00</dhRecbto><nProt>135260000000001</nProt><digVal>${digVal}</digVal><cStat>${cStat}</cStat><xMotivo>${xMotivo}</xMotivo></infProt></protNFe>`;

describe('SOAP 1.2', () => {
  it('envelope e Content-Type com a ação do serviço', () => {
    const env = envelope(AUT, '<enviNFe/>');
    expect(env).toContain(
      '<nfeDadosMsg xmlns="http://www.portalfiscal.inf.br/nfe/wsdl/NFeAutorizacao4"><enviNFe/></nfeDadosMsg>',
    );
    expect(soapContentType(AUT)).toBe(
      'application/soap+xml; charset=utf-8; action="http://www.portalfiscal.inf.br/nfe/wsdl/NFeAutorizacao4/nfeAutorizacaoLote"',
    );
    expect(parseXml(env).name).toBe('Envelope');
  });

  it('abre a resposta com e sem nfeResultMsg; Fault vira erro', () => {
    expect(abrirEnvelope(resposta('<retEnviNFe/>')).el.name).toBe('retEnviNFe');
    const semResult =
      '<env:Envelope xmlns:env="http://www.w3.org/2003/05/soap-envelope"><env:Body><retConsStatServ/></env:Body></env:Envelope>';
    expect(abrirEnvelope(semResult).el.name).toBe('retConsStatServ');
    const fault =
      '<soap:Envelope xmlns:soap="http://www.w3.org/2003/05/soap-envelope"><soap:Body><soap:Fault><soap:Code><soap:Value>soap:Receiver</soap:Value></soap:Code><soap:Reason><soap:Text xml:lang="pt">Servidor ocupado</soap:Text></soap:Reason></soap:Fault></soap:Body></soap:Envelope>';
    expect(() => abrirEnvelope(fault)).toThrow(SoapFault);
    expect(() => abrirEnvelope(fault)).toThrow('Servidor ocupado');
    expect(() =>
      abrirEnvelope('<soap:Envelope xmlns:soap="x"><soap:Body></soap:Body></soap:Envelope>'),
    ).toThrow('vazia');
  });
});

describe('autorização', () => {
  it.runIf(xmllint)('100: lê o protocolo e monta o nfeProc que segue o XSD', () => {
    const n = notaAssinada(nota(compose()), cert, QR);
    const raw = resposta(
      `<retEnviNFe xmlns="${NFE_NS}" versao="4.00"><tpAmb>2</tpAmb><verAplic>SP_NFCE</verAplic><cStat>104</cStat><xMotivo>Lote processado</xMotivo><cUF>35</cUF><dhRecbto>2026-12-08T12:30:02-03:00</dhRecbto>${protNFe(n.chave, n.digest)}</retEnviNFe>`,
    );
    const r = lerAutorizacao(raw);
    expect(r).toMatchObject({ tpAmb: '2', cStat: '104', xMotivo: 'Lote processado' });
    expect(r.prot).toMatchObject({
      chave: n.chave,
      cStat: '100',
      nProt: '135260000000001',
      digVal: n.digest,
    });
    const proc = nfeProc(n.xml, r.prot!.xml);
    const v = validarXsd(proc, 'procNFe_v4.00.xsd');
    expect(v.saida).toContain('validates');
    expect(v.ok).toBe(true);
  });

  it('lote recusado (656) vem sem protocolo; o cStat do lote não se mistura com o da nota', () => {
    const r = lerAutorizacao(
      resposta(
        `<retEnviNFe xmlns="${NFE_NS}" versao="4.00"><tpAmb>2</tpAmb><cStat>656</cStat><xMotivo>Rejeicao: Consumo Indevido</xMotivo></retEnviNFe>`,
      ),
    );
    expect(r).toMatchObject({ cStat: '656', prot: null, dhRecbto: null });
  });

  it('protocolo com prefixo de namespace sai reescrito com o nome local', () => {
    const raw = `<soap:Envelope xmlns:soap="http://www.w3.org/2003/05/soap-envelope"><soap:Body><ns2:nfeResultMsg xmlns:ns2="http://www.portalfiscal.inf.br/nfe/wsdl/NFeAutorizacao4"><ns3:retEnviNFe xmlns:ns3="${NFE_NS}" versao="4.00"><ns3:tpAmb>2</ns3:tpAmb><ns3:cStat>104</ns3:cStat><ns3:xMotivo>Lote processado</ns3:xMotivo><ns3:protNFe versao="4.00"><ns3:infProt><ns3:chNFe>CH</ns3:chNFe><ns3:cStat>100</ns3:cStat><ns3:xMotivo>Autorizado &amp; ok</ns3:xMotivo></ns3:infProt></ns3:protNFe></ns3:retEnviNFe></ns2:nfeResultMsg></soap:Body></soap:Envelope>`;
    const r = lerAutorizacao(raw);
    expect(r.cStat).toBe('104');
    expect(r.prot!.cStat).toBe('100');
    expect(r.prot!.xml).toBe(
      '<protNFe versao="4.00"><infProt><chNFe>CH</chNFe><cStat>100</cStat><xMotivo>Autorizado &amp; ok</xMotivo></infProt></protNFe>',
    );
  });

  it('pedaço sem prefixo é recortado exatamente como veio', () => {
    const raw = '<a><protNFe versao="4.00"><x>1</x></protNFe></a>';
    const el = parseXml(raw).children[0];
    if (typeof el === 'string') throw new Error('esperava elemento');
    expect(pedaco(raw, el)).toBe('<protNFe versao="4.00"><x>1</x></protNFe>');
  });
});

describe('versão autorizada (resumo do protocolo)', () => {
  it('reenvio com a mesma chave: fica a versão que a SEFAZ autorizou, não a mais nova', () => {
    // A primeira tentativa ficou sem resposta; a segunda saiu com outra hora e outra assinatura.
    const primeira = notaAssinada(nota(compose()), cert, QR);
    const segunda = notaAssinada(nota(compose(), { dhEmi: '2026-12-08T12:31:10-03:00' }), cert, QR);
    expect(segunda.chave).toBe(primeira.chave);
    expect(segunda.digest).not.toBe(primeira.digest);
    expect(digestDaNota(primeira.xml)).toBe(primeira.digest);
    const versoes = [segunda.xml, primeira.xml];
    expect(versaoAutorizada(versoes, primeira.digest)).toEqual({
      xml: primeira.xml,
      confere: true,
    });
    expect(versaoAutorizada(versoes, segunda.digest)).toEqual({ xml: segunda.xml, confere: true });
    // Resumo que não bate com nenhuma: fica a mais nova, avisando.
    expect(versaoAutorizada(versoes, 'outro=')).toEqual({ xml: segunda.xml, confere: false });
    // Sem resumo no protocolo (ou sem versão guardada).
    expect(versaoAutorizada(versoes, null)).toEqual({ xml: segunda.xml, confere: true });
    expect(versaoAutorizada([], primeira.digest)).toBeNull();
  });
});

describe('consulta, evento, inutilização e situação', () => {
  it('consulta pela chave: nota autorizada com cancelamento registrado', () => {
    const raw = resposta(
      `<retConsSitNFe xmlns="${NFE_NS}" versao="4.00"><tpAmb>2</tpAmb><verAplic>SP</verAplic><cStat>101</cStat><xMotivo>Cancelamento de NF-e homologado</xMotivo><cUF>35</cUF><dhRecbto>2026-12-08T12:40:00-03:00</dhRecbto><chNFe>CHAVE</chNFe>${protNFe('CHAVE', 'abc=')}<procEventoNFe versao="1.00"><evento versao="1.00"/><retEvento versao="1.00"><infEvento><tpAmb>2</tpAmb><cStat>135</cStat><xMotivo>Evento registrado</xMotivo><chNFe>CHAVE</chNFe><tpEvento>110111</tpEvento><nSeqEvento>1</nSeqEvento><dhRegEvento>2026-12-08T12:40:00-03:00</dhRegEvento><nProt>135260000000002</nProt></infEvento></retEvento></procEventoNFe></retConsSitNFe>`,
      'NFeConsultaProtocolo4',
    );
    const r = lerConsulta(raw);
    expect(r).toMatchObject({ cStat: '101', chave: 'CHAVE' });
    expect(r.prot!.cStat).toBe('100');
    expect(r.eventos).toHaveLength(1);
    expect(r.eventos[0]).toMatchObject({
      tpEvento: '110111',
      nSeq: 1,
      cStat: '135',
      nProt: '135260000000002',
    });
    expect(r.eventos[0]!.procXml.startsWith('<procEventoNFe')).toBe(true);
  });

  it('consulta de nota que não existe (217)', () => {
    const r = lerConsulta(
      resposta(
        `<retConsSitNFe xmlns="${NFE_NS}" versao="4.00"><tpAmb>2</tpAmb><cStat>217</cStat><xMotivo>Rejeicao: NF-e nao consta na base de dados da SEFAZ</xMotivo><chNFe>X</chNFe></retConsSitNFe>`,
      ),
    );
    expect(r).toMatchObject({ cStat: '217', prot: null, eventos: [] });
  });

  it('evento: lote 128 e o evento 135 com o protocolo', () => {
    const r = lerEvento(
      resposta(
        `<retEnvEvento xmlns="${NFE_NS}" versao="1.00"><idLote>1</idLote><tpAmb>2</tpAmb><verAplic>SP</verAplic><cOrgao>35</cOrgao><cStat>128</cStat><xMotivo>Lote de Evento Processado</xMotivo><retEvento versao="1.00"><infEvento><tpAmb>2</tpAmb><verAplic>SP</verAplic><cOrgao>35</cOrgao><cStat>135</cStat><xMotivo>Evento registrado e vinculado a NF-e</xMotivo><chNFe>CH</chNFe><tpEvento>110111</tpEvento><nSeqEvento>1</nSeqEvento><dhRegEvento>2026-12-08T12:40:00-03:00</dhRegEvento><nProt>135260000000003</nProt></infEvento></retEvento></retEnvEvento>`,
        'NFeRecepcaoEvento4',
      ),
    );
    expect(r).toMatchObject({
      cStatLote: '128',
      evento: { cStat: '135', nProt: '135260000000003', tpEvento: '110111' },
    });
    expect(r.evento!.xml.startsWith('<retEvento versao="1.00">')).toBe(true);
  });

  it('inutilização homologada (102) e situação do serviço (107)', () => {
    const inut = lerInutilizacao(
      resposta(
        `<retInutNFe xmlns="${NFE_NS}" versao="4.00"><infInut><tpAmb>2</tpAmb><verAplic>MG</verAplic><cStat>102</cStat><xMotivo>Inutilizacao de numero homologado</xMotivo><cUF>31</cUF><dhRecbto>2026-12-08T13:00:00-03:00</dhRecbto><nProt>131260000000004</nProt></infInut></retInutNFe>`,
        'NFeInutilizacao4',
      ),
    );
    expect(inut).toMatchObject({ cStat: '102', nProt: '131260000000004' });
    const st = lerStatus(
      resposta(
        `<retConsStatServ xmlns="${NFE_NS}" versao="4.00"><tpAmb>2</tpAmb><verAplic>SP</verAplic><cStat>107</cStat><xMotivo>Servico em Operacao</xMotivo><cUF>35</cUF><dhRecbto>2026-12-08T13:00:00-03:00</dhRecbto><tMed>1</tMed></retConsStatServ>`,
        'NFeStatusServico4',
      ),
    );
    expect(st).toMatchObject({ cStat: '107', tMed: 1, xObs: null });
  });

  it('resposta de outro serviço no lugar errado é recusada', () => {
    expect(() => lerAutorizacao(resposta('<retConsStatServ/>'))).toThrow('retEnviNFe');
  });
});
