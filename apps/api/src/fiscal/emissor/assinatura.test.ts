import { createHash, createPublicKey, verify } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { conferirAssinatura, pfxDeTeste, temFerramenta } from '../../../test/emissor-apoio';
import { abrirPfx, assinar, CertificadoInvalido, comNamespace, DSIG_NS } from './assinatura';
import { NFE_NS } from './nfe-xml';
import { findEl, parseXml, textOf } from './xml';

const xmlsec = temFerramenta('xmlsec1');

const INF =
  '<infNFe Id="NFe35261212345678000195650020000000011123456789" versao="4.00"><ide><cUF>35</cUF></ide></infNFe>';
const doc = (sig: string, inf = INF) => `<NFe xmlns="${NFE_NS}">${inf}${sig}</NFe>`;

describe('certificado A1 (.pfx)', () => {
  it('abre o arquivo, lê o CNPJ do titular e a validade', () => {
    const c = abrirPfx(pfxDeTeste('12ABC34501DE35', 'abc123'), 'abc123');
    expect(c.cnpj).toBe('12ABC34501DE35');
    expect(c.titular).toContain('EMPRESA TESTE');
    expect(c.validoAte.getTime()).toBeGreaterThan(Date.now());
    expect(c.certPem).toContain('BEGIN CERTIFICATE');
    expect(c.chave.asymmetricKeyType).toBe('rsa');
  });

  it('abre o .pfx no formato antigo (3DES)', () => {
    const c = abrirPfx(pfxDeTeste('12345678000195', 'velho', true), 'velho');
    expect(c.cnpj).toBe('12345678000195');
  });

  it('senha errada ou arquivo quebrado: erro com texto simples, sem detalhe da biblioteca', () => {
    expect(() => abrirPfx(pfxDeTeste(), 'errada')).toThrow(CertificadoInvalido);
    expect(() => abrirPfx(Buffer.from('não é um pfx'), 'x')).toThrow(
      'Não foi possível abrir o certificado: confira o arquivo e a senha.',
    );
  });
});

describe('assinatura XMLDSig', () => {
  const cert = abrirPfx(pfxDeTeste(), 'senha-teste');

  it('digest = SHA-1 do elemento com o xmlns herdado; RSA-SHA1 sobre o SignedInfo canônico', () => {
    const { signature, digest } = assinar(INF, NFE_NS, cert);
    const canon = INF.replace('<infNFe ', `<infNFe xmlns="${NFE_NS}" `);
    expect(digest).toBe(createHash('sha1').update(canon).digest('base64'));
    const el = parseXml(signature);
    expect(el.attrs.xmlns).toBe(DSIG_NS);
    expect(findEl(el, 'Reference')!.attrs.URI).toBe(
      '#NFe35261212345678000195650020000000011123456789',
    );
    // Confere a assinatura com a chave pública do certificado (sem usar o nosso código).
    const si = signature.slice(
      signature.indexOf('<SignedInfo>'),
      signature.indexOf('</SignedInfo>') + 13,
    );
    const ok = verify(
      'sha1',
      Buffer.from(comNamespace(si, DSIG_NS)),
      createPublicKey(cert.certPem),
      Buffer.from(textOf(findEl(el, 'SignatureValue')), 'base64'),
    );
    expect(ok).toBe(true);
  });

  it.runIf(xmlsec)('o xmlsec1 aceita a assinatura e recusa a nota alterada depois', () => {
    const { signature } = assinar(INF, NFE_NS, cert);
    expect(conferirAssinatura(doc(signature), 'infNFe').ok).toBe(true);
    const mexida = doc(signature, INF.replace('<cUF>35</cUF>', '<cUF>41</cUF>'));
    const r = conferirAssinatura(mexida, 'infNFe');
    expect(r.ok).toBe(false);
  });

  it('o xmlns já presente não é repetido', () => {
    const com = `<a xmlns="${NFE_NS}" Id="x"></a>`;
    expect(comNamespace(com, NFE_NS)).toBe(com);
    expect(comNamespace('<a Id="x"></a>', NFE_NS)).toBe(`<a xmlns="${NFE_NS}" Id="x"></a>`);
  });
});
