import { gzipSync } from 'node:zlib';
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
  distDFeInt,
  lerDistribuicao,
  lerDocumento,
  MANIFESTACAO,
  manifestacaoAssinada,
} from './distribuicao';
import { envEvento, EventoInvalido } from './mensagens';
import { envelope } from './soap';

const xmllint = temFerramenta('xmllint');
const xmlsec = temFerramenta('xmlsec1');
const CNPJ = '12345678000195';
const cert = abrirPfx(pfxDeTeste(CNPJ), 'senha-teste');
const NS = 'http://www.portalfiscal.inf.br/nfe';
const chave = montarChave({
  uf: 'SP',
  aamm: '2612',
  cnpj: '11222333000181',
  modelo: '55',
  serie: 1,
  numero: 77,
  tpEmis: 1,
  cNF: '12345678',
});

const zip = (xml: string) => gzipSync(Buffer.from(xml, 'utf8')).toString('base64');
const resposta = (inner: string) =>
  `<?xml version="1.0" encoding="utf-8"?><soap:Envelope xmlns:soap="http://www.w3.org/2003/05/soap-envelope"><soap:Body><nfeDistDFeInteresseResponse xmlns="http://www.portalfiscal.inf.br/nfe/wsdl/NFeDistribuicaoDFe"><nfeDistDFeInteresseResult><retDistDFeInt xmlns="${NS}" versao="1.01">${inner}</retDistDFeInt></nfeDistDFeInteresseResult></nfeDistDFeInteresseResponse></soap:Body></soap:Envelope>`;

describe('Distribuição de DF-e (notas recebidas pela SEFAZ)', () => {
  it('pedido pelo último NSU ou pela chave, no leiaute 1.01', () => {
    const porNsu = distDFeInt({ tpAmb: 2, cUFAutor: '35', cnpj: CNPJ, ultNSU: 42 });
    expect(porNsu).toBe(
      `<distDFeInt xmlns="${NS}" versao="1.01"><tpAmb>2</tpAmb><cUFAutor>35</cUFAutor><CNPJ>${CNPJ}</CNPJ><distNSU><ultNSU>000000000000042</ultNSU></distNSU></distDFeInt>`,
    );
    const porChave = distDFeInt({ tpAmb: 1, cUFAutor: '31', cnpj: CNPJ, chave });
    expect(porChave).toContain(`<consChNFe><chNFe>${chave}</chNFe></consChNFe>`);
    if (xmllint) {
      for (const m of [porNsu, porChave]) {
        const r = validarXsd(m, 'distDFeInt_v1.01.xsd');
        expect(r.ok, r.saida).toBe(true);
      }
    }
  });

  it('envelope do SOAP põe o nfeDadosMsg dentro do nfeDistDFeInteresse', () => {
    const e = envelope({ operation: 'NFeDistribuicaoDFe' }, '<distDFeInt/>');
    expect(e).toContain(
      '<nfeDistDFeInteresse xmlns="http://www.portalfiscal.inf.br/nfe/wsdl/NFeDistribuicaoDFe"><nfeDadosMsg><distDFeInt/></nfeDadosMsg></nfeDistDFeInteresse>',
    );
    // Os serviços 4.00 seguem com o nfeDadosMsg direto no corpo.
    expect(envelope({ operation: 'NFeStatusServico4' }, '<x/>')).toContain(
      '<soap12:Body><nfeDadosMsg xmlns="http://www.portalfiscal.inf.br/nfe/wsdl/NFeStatusServico4"><x/></nfeDadosMsg>',
    );
  });

  it('lê o lote: resumo, nota completa, cancelamento e carta de correção', () => {
    const res = `<resNFe xmlns="${NS}" versao="1.01"><chNFe>${chave}</chNFe><CNPJ>11222333000181</CNPJ><xNome>Distribuidora &amp; Cia</xNome><IE>111</IE><dhEmi>2026-12-09T10:00:00-03:00</dhEmi><tpNF>1</tpNF><vNF>150.00</vNF><digVal>x</digVal><dhRecbto>2026-12-09T10:00:01-03:00</dhRecbto><nProt>135260000000001</nProt><cSitNFe>1</cSitNFe></resNFe>`;
    const proc = `<nfeProc xmlns="${NS}" versao="4.00"><NFe><infNFe Id="NFe${chave}" versao="4.00"><ide><mod>55</mod><dhEmi>2026-12-09T10:00:00-03:00</dhEmi><tpNF>1</tpNF></ide><emit><CNPJ>11222333000181</CNPJ><xNome>Distribuidora</xNome></emit><total><ICMSTot><vNF>150.00</vNF></ICMSTot></total></infNFe></NFe><protNFe versao="4.00"><infProt><cStat>100</cStat></infProt></protNFe></nfeProc>`;
    const canc = `<procEventoNFe xmlns="${NS}" versao="1.00"><evento versao="1.00"><infEvento Id="ID110111${chave}01"><chNFe>${chave}</chNFe><dhEvento>2026-12-09T11:00:00-03:00</dhEvento><tpEvento>110111</tpEvento><detEvento versao="1.00"><descEvento>Cancelamento</descEvento><xJust>Pedido duplicado no sistema</xJust></detEvento></infEvento></evento></procEventoNFe>`;
    const cce = `<resEvento xmlns="${NS}" versao="1.01"><cOrgao>35</cOrgao><CNPJ>11222333000181</CNPJ><chNFe>${chave}</chNFe><dhEvento>2026-12-09T12:00:00-03:00</dhEvento><tpEvento>110110</tpEvento><nSeqEvento>1</nSeqEvento><xEvento>Carta de Correcao</xEvento></resEvento>`;
    const r = lerDistribuicao(
      resposta(
        `<tpAmb>2</tpAmb><verAplic>AN</verAplic><cStat>138</cStat><xMotivo>Documento(s) localizado(s)</xMotivo><dhResp>2026-12-09T12:00:00-03:00</dhResp><ultNSU>000000000000004</ultNSU><maxNSU>000000000000009</maxNSU><loteDistDFeInt>` +
          `<docZip NSU="000000000000001" schema="resNFe_v1.01.xsd">${zip(res)}</docZip>` +
          `<docZip NSU="000000000000002" schema="procNFe_v4.00.xsd">${zip(proc)}</docZip>` +
          `<docZip NSU="000000000000003" schema="procEventoNFe_v1.00.xsd">${zip(canc)}</docZip>` +
          `<docZip NSU="000000000000004" schema="resEvento_1.01.xsd">${zip(cce)}</docZip>` +
          `<docZip NSU="000000000000005" schema="resNFe_v1.01.xsd">não é gzip</docZip>` +
          `</loteDistDFeInt>`,
      ),
    );
    expect(r).toMatchObject({ cStat: '138', ultNSU: '000000000000004', maxNSU: '000000000000009' });
    expect(r.docs.map((d) => [d.nsu, d.tipo])).toEqual([
      ['000000000000001', 'resumo'],
      ['000000000000002', 'nota'],
      ['000000000000003', 'evento'],
      ['000000000000004', 'resumoEvento'],
    ]);
    expect(lerDocumento(r.docs[0])).toEqual({
      nota: {
        chave,
        emitenteDoc: '11222333000181',
        emitenteNome: 'Distribuidora & Cia',
        dhEmi: '2026-12-09T10:00:00-03:00',
        tpNF: '1',
        vNF: '150.00',
        situacao: 'autorizada',
        completa: false,
        xml: null,
      },
    });
    expect(lerDocumento(r.docs[1])).toMatchObject({
      nota: { chave, completa: true, vNF: '150.00', xml: proc },
    });
    expect(lerDocumento(r.docs[2])).toEqual({
      evento: {
        chave,
        tpEvento: '110111',
        dhEvento: '2026-12-09T11:00:00-03:00',
        texto: 'Pedido duplicado no sistema',
      },
    });
    expect(lerDocumento(r.docs[3])).toMatchObject({ evento: { chave, tpEvento: '110110' } });
  });

  it('nenhum documento (137) e consumo indevido (656) vêm sem lote', () => {
    const r = lerDistribuicao(
      resposta(
        '<tpAmb>2</tpAmb><cStat>137</cStat><xMotivo>Nenhum documento localizado</xMotivo><ultNSU>000000000000009</ultNSU><maxNSU>000000000000009</maxNSU>',
      ),
    );
    expect(r).toEqual({
      cStat: '137',
      xMotivo: 'Nenhum documento localizado',
      ultNSU: '000000000000009',
      maxNSU: '000000000000009',
      docs: [],
    });
  });
});

describe('manifestação do destinatário', () => {
  const base = {
    chave,
    tpAmb: 2 as const,
    cnpj: CNPJ,
    dhEvento: '2026-12-09T10:00:00-03:00',
  };

  it.each(Object.keys(MANIFESTACAO) as (keyof typeof MANIFESTACAO)[])(
    '%s: evento do Ambiente Nacional (91), assinado e no XSD',
    (tipo) => {
      const ev = manifestacaoAssinada(
        {
          ...base,
          tipo,
          justificativa: tipo === 'nao_realizada' ? 'Mercadoria devolvida na entrega' : null,
        },
        cert,
      );
      const { tp, desc } = MANIFESTACAO[tipo];
      expect(ev.id).toBe(`ID${tp}${chave}01`);
      expect(ev.xml).toContain('<cOrgao>91</cOrgao>');
      expect(ev.xml).toContain(`<CNPJ>${CNPJ}</CNPJ>`);
      expect(ev.xml).toContain(`<descEvento>${desc}</descEvento>`);
      expect(ev.xml.includes('<xJust>')).toBe(tipo === 'nao_realizada');
      if (xmllint) {
        const r = validarXsd(envEvento(ev.xml, '1'), 'envConfRecebto_v1.00.xsd');
        expect(r.ok, r.saida).toBe(true);
      }
      if (xmlsec) {
        const r = conferirAssinatura(ev.xml, 'infEvento');
        expect(r.ok, r.saida).toBe(true);
      }
    },
  );

  it('operação não realizada sem justificativa e chave inválida são recusadas antes de assinar', () => {
    expect(() =>
      manifestacaoAssinada({ ...base, tipo: 'nao_realizada', justificativa: 'curta' }, cert),
    ).toThrow(EventoInvalido);
    expect(() => manifestacaoAssinada({ ...base, chave: '123', tipo: 'ciencia' }, cert)).toThrow(
      EventoInvalido,
    );
  });
});
