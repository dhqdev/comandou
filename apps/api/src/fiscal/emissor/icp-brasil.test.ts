import { X509Certificate } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createSecureContext, rootCertificates } from 'node:tls';
import { describe, expect, it } from 'vitest';
import { ICP_BRASIL_FILE, ICP_BRASIL_SHA256, icpBrasilCa, pinnedBlocks } from './icp-brasil';

describe('cadeia da ICP-Brasil que vai junto com o Comandou', () => {
  const certs = icpBrasilCa().map((pem) => new X509Certificate(pem));
  const cn = (c: X509Certificate) => /CN=([^\n]+)/.exec(c.subject)?.[1];

  it('todos os certificados do arquivo estão na lista, na mesma ordem', () => {
    const blocks = readFileSync(ICP_BRASIL_FILE, 'utf8').match(/BEGIN CERTIFICATE/g) ?? [];
    expect(blocks).toHaveLength(ICP_BRASIL_SHA256.length);
    expect(certs).toHaveLength(ICP_BRASIL_SHA256.length);
    certs.forEach((c, i) => {
      expect(cn(c)).toBe(ICP_BRASIL_SHA256[i]![0]);
      expect(c.fingerprint256.replace(/:/g, '')).toBe(ICP_BRASIL_SHA256[i]![1]);
    });
  });

  it('as raízes são assinadas por elas mesmas e as autoridades SSL pela raiz v10', () => {
    const v10 = certs.find((c) => cn(c) === 'Autoridade Certificadora Raiz Brasileira v10')!;
    for (const c of certs) {
      expect(c.subject).toContain('O=ICP-Brasil');
      if (/Raiz Brasileira/.test(cn(c)!)) expect(c.verify(c.publicKey), cn(c)).toBe(true);
      else {
        expect(c.checkIssued(v10), cn(c)).toBe(true);
        expect(c.verify(v10.publicKey), cn(c)).toBe(true);
      }
      expect(c.ca, cn(c)).toBe(true);
    }
  });

  it('certificado fora da lista é descartado, mesmo dentro do arquivo', () => {
    expect(pinnedBlocks(rootCertificates[0]!)).toEqual([]);
    expect(pinnedBlocks(`${rootCertificates[0]}\n${icpBrasilCa()[1]}`)).toHaveLength(1);
    expect(pinnedBlocks('lixo')).toEqual([]);
  });

  it('o Node aceita a cadeia somada às autoridades de sempre', () => {
    expect(() =>
      createSecureContext({ ca: [...rootCertificates, ...icpBrasilCa()] }),
    ).not.toThrow();
  });
});
