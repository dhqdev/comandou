import { createHash } from 'node:crypto';
import { diaDe } from './formatos';
import { join, tag, val } from './xml';

/**
 * QR Code da NFC-e.
 *
 * - **Emissão normal: versão 3** (NT 2025.001): `<url>?p=<chave>|3|<tpAmb>`, sem CSC.
 * - **Contingência off-line (tpEmis 9): versão 2 com CSC.** A versão 3 da contingência leva uma
 *   assinatura (`…|<dia>|<vNF>|<tpIdDest>|<idDest>|<assinatura>`) cujo cálculo exato está no
 *   Manual do DANFE NFC-e 6.00, que não deu para conferir (os sites da SEFAZ ficam fora do
 *   alcance daqui e até o nfephp marca o cálculo como suposição). A SEFAZ-RS informa que a
 *   versão 2 segue aceita por tempo indeterminado. Pendência escrita em `docs/emissor-fiscal.md`.
 */

/** Põe o `?p=` no fim do endereço, se o estado publicou sem ele. */
function base(url: string): string {
  return url.includes('?p=') ? url : `${url}?p=`;
}

/** Versão 3, emissão normal: só chave, versão e ambiente. */
export function qrCodeV3(url: string, chave: string, tpAmb: 1 | 2): string {
  return `${base(url)}${chave}|3|${tpAmb}`;
}

/** Identificador do CSC sem os zeros da frente ("000001" vira "1"), como o manual pede. */
const idCsc = (id: string) => String(Number(id));

/** Hash do QR Code versão 2: SHA-1 do texto mais o CSC, em hexadecimal maiúsculo. */
const hashV2 = (seq: string, csc: string) =>
  createHash('sha1')
    .update(seq + csc, 'utf8')
    .digest('hex')
    .toUpperCase();

/** Versão 2, emissão normal (para estado que ainda não aceita a 3 em produção). */
export function qrCodeV2(
  url: string,
  chave: string,
  tpAmb: 1 | 2,
  cscId: string,
  csc: string,
): string {
  const seq = `${chave}|2|${tpAmb}|${idCsc(cscId)}`;
  return `${base(url)}${seq}|${hashV2(seq, csc)}`;
}

/**
 * Versão 2 da contingência off-line: dia da emissão, valor da nota, o DigestValue da assinatura
 * em hexadecimal (cada caractere do Base64 vira dois dígitos hexa) e o CSC.
 */
export function qrCodeV2Offline(p: {
  url: string;
  chave: string;
  tpAmb: 1 | 2;
  dhEmi: string;
  /** vNF com 2 casas ("27.50"). */
  vNF: string;
  /** DigestValue (Base64) da assinatura do infNFe. */
  digest: string;
  cscId: string;
  csc: string;
}): string {
  const digHex = Buffer.from(p.digest, 'utf8').toString('hex');
  const seq = `${p.chave}|2|${p.tpAmb}|${diaDe(p.dhEmi)}|${p.vNF}|${digHex}|${idCsc(p.cscId)}`;
  return `${base(p.url)}${seq}|${hashV2(seq, p.csc)}`;
}

/** Grupo `infNFeSupl` (fica fora da parte assinada, entre o infNFe e a assinatura). */
export function infNFeSupl(qrCode: string, urlChave: string): string {
  return tag('infNFeSupl', join(val('qrCode', qrCode), val('urlChave', urlChave)));
}
