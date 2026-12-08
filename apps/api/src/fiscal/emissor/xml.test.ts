import { describe, expect, it } from 'vitest';
import {
  attrs,
  clean,
  escAttr,
  escText,
  findAll,
  findEl,
  parseXml,
  tag,
  textIn,
  val,
  XmlReadError,
} from './xml';

describe('montador canônico', () => {
  it('tag vazia não sai e nada vai entre as tags', () => {
    expect(tag('a', '')).toBe('');
    expect(val('a', null)).toBe('');
    expect(val('a', 0)).toBe('<a>0</a>');
    expect(tag('a', val('b', 'x') + val('c', ''))).toBe('<a><b>x</b></a>');
  });

  it('atributos na ordem da C14N (xmlns primeiro) e escapes', () => {
    expect(attrs({ versao: '4.00', Id: 'NFe1', xmlns: 'ns' })).toBe(
      ' xmlns="ns" Id="NFe1" versao="4.00"',
    );
    expect(escText('a & b < c > d\r')).toBe('a &amp; b &lt; c &gt; d&#xD;');
    expect(escAttr('"x"\t\n')).toBe('&quot;x&quot;&#x9;&#xA;');
  });

  it('limpa texto para o leiaute: Latin-1, sem brancos repetidos, cortado', () => {
    expect(clean('  Pão   de queijo\n\tquente  ')).toBe('Pão de queijo quente');
    expect(clean('Açaí 🍓 “top”')).toBe('Açaí "top"');
    expect(clean('Crème brûlée — ő')).toBe('Crème brûlée - o');
    expect(clean('x'.repeat(80), 60)).toHaveLength(60);
    expect(clean(null)).toBe('');
  });
});

describe('leitor das respostas', () => {
  const SOAP = `<?xml version="1.0" encoding="utf-8"?>
<soap:Envelope xmlns:soap="http://www.w3.org/2003/05/soap-envelope"><soap:Body>
<nfeResultMsg xmlns="http://www.portalfiscal.inf.br/nfe/wsdl/NFeAutorizacao4">
<retEnviNFe versao="4.00" xmlns="http://www.portalfiscal.inf.br/nfe"><tpAmb>2</tpAmb><cStat>104</cStat>
<xMotivo>Lote processado</xMotivo><protNFe versao="4.00"><infProt Id="ID135"><cStat>100</cStat>
<xMotivo>Autorizado o uso da NF-e &amp; tudo certo</xMotivo></infProt></protNFe><!-- fim --></retEnviNFe>
</nfeResultMsg></soap:Body></soap:Envelope>`;

  it('acha elementos sem o prefixo, decodifica entidades e guarda a posição original', () => {
    const el = parseXml(SOAP);
    expect(el.name).toBe('Envelope');
    expect(textIn(el, 'cStat')).toBe('104');
    const prot = findEl(el, 'protNFe')!;
    expect(textIn(prot, 'xMotivo')).toBe('Autorizado o uso da NF-e & tudo certo');
    expect(SOAP.slice(prot.start, prot.end)).toMatch(/^<protNFe versao="4.00">.*<\/protNFe>$/s);
    expect(findAll(el, 'cStat')).toHaveLength(2);
    expect(findEl(el, 'infProt')!.attrs.Id).toBe('ID135');
  });

  it('recusa DOCTYPE (nada de entidade externa) e XML quebrado', () => {
    expect(() =>
      parseXml('<!DOCTYPE x [<!ENTITY e SYSTEM "file:///etc/passwd">]><a>&e;</a>'),
    ).toThrow(XmlReadError);
    expect(() => parseXml('<a><b></a>')).toThrow(XmlReadError);
    expect(() => parseXml('<a>')).toThrow(XmlReadError);
  });

  it('CDATA e tag que fecha sozinha', () => {
    const el = parseXml('<a><b/><c><![CDATA[<x>]]></c></a>');
    expect(textIn(el, 'c')).toBe('<x>');
    expect(findEl(el, 'b')).toBeDefined();
  });
});
