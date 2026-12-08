import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { infNFeSupl, qrCodeV2, qrCodeV2Offline, qrCodeV3 } from './qrcode';

const CHAVE = '35261212345678000195650020000000011123456785';
const CHAVE_OFF = '35261212345678000195650020000000019123456781';

describe('QR Code da NFC-e', () => {
  it('versão 3 na emissão normal: chave, 3 e o ambiente, sem CSC', () => {
    expect(qrCodeV3('https://sefaz.sp/qrcode', CHAVE, 2)).toBe(
      `https://sefaz.sp/qrcode?p=${CHAVE}|3|2`,
    );
    // Endereço que já vem com ?p= não ganha outro.
    expect(qrCodeV3('https://sefaz.x/qr?p=', CHAVE, 1)).toBe(`https://sefaz.x/qr?p=${CHAVE}|3|1`);
  });

  it('versão 2 normal: hash SHA-1 com o CSC e id sem zeros', () => {
    const csc = 'CSC-SECRETO';
    const seq = `${CHAVE}|2|1|1`;
    const hash = createHash('sha1')
      .update(seq + csc)
      .digest('hex')
      .toUpperCase();
    expect(qrCodeV2('https://q', CHAVE, 1, '000001', csc)).toBe(`https://q?p=${seq}|${hash}`);
  });

  it('versão 2 da contingência: dia, valor, DigestValue em hexa e o hash', () => {
    const digest = 'n7Vd4f6o2cUvJ3Qx3Cxk2Y5d6uE=';
    const url = qrCodeV2Offline({
      url: 'https://q',
      chave: CHAVE_OFF,
      tpAmb: 2,
      dhEmi: '2026-12-08T12:30:00-03:00',
      vNF: '27.50',
      digest,
      cscId: '000002',
      csc: 'ABC',
    });
    const hex = Buffer.from(digest).toString('hex');
    expect(hex).toHaveLength(56);
    const seq = `${CHAVE_OFF}|2|2|08|27.50|${hex}|2`;
    const hash = createHash('sha1').update(`${seq}ABC`).digest('hex').toUpperCase();
    expect(url).toBe(`https://q?p=${seq}|${hash}`);
  });

  it('grupo infNFeSupl na ordem do leiaute', () => {
    expect(infNFeSupl('https://q?p=1|3|2', 'https://c')).toBe(
      '<infNFeSupl><qrCode>https://q?p=1|3|2</qrCode><urlChave>https://c</urlChave></infNFeSupl>',
    );
  });
});
