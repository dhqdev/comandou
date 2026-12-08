import { createHash, createPrivateKey, sign, type KeyObject } from 'node:crypto';
import forge from 'node-forge';
import { normalizeDocument } from '@comandou/shared';
import { tag, val } from './xml';

/**
 * Assinatura XMLDSig do emissor próprio com o certificado A1 do restaurante.
 *
 * - O `.pfx` é aberto pelo node-forge (versão fixa): o Node não lê PKCS#12 com os algoritmos
 *   antigos (RC2) que muitas certificadoras ainda usam. A chave vira um `KeyObject` só na
 *   memória e nunca é gravada, registrada ou devolvida.
 * - C14N 1.0 inclusiva, RSA-SHA1 e SHA-1 no digest, como o leiaute 4.00 pede.
 * - O XML já é montado na forma canônica (veja `xml.ts`): a canonicalização do elemento
 *   assinado é o próprio texto com o `xmlns` herdado do pai, que a C14N coloca no primeiro
 *   elemento do pedaço assinado.
 */

export const DSIG_NS = 'http://www.w3.org/2000/09/xmldsig#';
const C14N = 'http://www.w3.org/TR/2001/REC-xml-c14n-20010315';
const RSA_SHA1 = 'http://www.w3.org/2000/09/xmldsig#rsa-sha1';
const SHA1 = 'http://www.w3.org/2000/09/xmldsig#sha1';
const ENVELOPED = 'http://www.w3.org/2000/09/xmldsig#enveloped-signature';

/** OID do CNPJ no certificado ICP-Brasil (otherName do SubjectAltName). */
const OID_CNPJ = '2.16.76.1.3.3';

export interface Certificado {
  chave: KeyObject;
  /** Certificado em DER base64 (vai no X509Certificate). */
  certBase64: string;
  /** PEM do certificado e da chave, para a conexão com a SEFAZ (só em memória). */
  certPem: string;
  chavePem: string;
  /** CNPJ do titular, quando o certificado traz (e-CNPJ ICP-Brasil). */
  cnpj: string | null;
  titular: string;
  validoDe: Date;
  validoAte: Date;
}

export class CertificadoInvalido extends Error {}

/** CNPJ do certificado: o otherName 2.16.76.1.3.3 ou o fim do nome ("EMPRESA:12345678000195"). */
function cnpjDo(cert: forge.pki.Certificate): string | null {
  const san = cert.getExtension('subjectAltName') as
    { altNames?: { type: number; value: unknown }[] } | undefined;
  for (const alt of san?.altNames ?? []) {
    // type 0 = otherName: o valor é o ASN.1 cru [OID, [0] EXPLICIT valor]
    if (alt.type !== 0 || typeof alt.value !== 'object' || !alt.value) continue;
    try {
      const parts = (
        Array.isArray(alt.value) ? alt.value : (alt.value as forge.asn1.Asn1).value
      ) as forge.asn1.Asn1[];
      const oid = parts.find((p) => p.type === forge.asn1.Type.OID);
      if (!oid || forge.asn1.derToOid(oid.value as string) !== OID_CNPJ) continue;
      const inner = parts.find((p) => p.tagClass === forge.asn1.Class.CONTEXT_SPECIFIC);
      // O valor vem como texto dentro do [0]: pega o trecho imprimível de 14 posições.
      const bytes = inner ? forge.asn1.toDer(inner).getBytes() : '';
      const printable = bytes.replace(/[^\x20-\x7e]/g, ' ').toUpperCase();
      const m = /(?:^|[^0-9A-Z])([0-9A-Z]{12}[0-9]{2})(?:[^0-9A-Z]|$)/.exec(printable);
      if (m) return m[1]!;
    } catch {
      /* segue para o nome */
    }
  }
  const cn = (cert.subject.getField('CN') as { value?: string } | null)?.value ?? '';
  const tail = normalizeDocument(cn.split(':').pop());
  return /^[0-9A-Z]{12}[0-9]{2}$/.test(tail) ? tail : null;
}

/**
 * Abre o `.pfx` com a senha. Erro de senha ou arquivo vira `CertificadoInvalido` com texto
 * simples (a mensagem da biblioteca nunca chega à tela).
 */
export function abrirPfx(pfx: Buffer, senha: string): Certificado {
  let p12: forge.pkcs12.Pkcs12Pfx;
  try {
    const asn = forge.asn1.fromDer(forge.util.createBuffer(pfx.toString('binary')));
    p12 = forge.pkcs12.pkcs12FromAsn1(asn, false, senha);
  } catch {
    throw new CertificadoInvalido(
      'Não foi possível abrir o certificado: confira o arquivo e a senha.',
    );
  }
  const keyBags = [
    ...(p12.getBags({ bagType: forge.pki.oids.pkcs8ShroudedKeyBag })[
      forge.pki.oids.pkcs8ShroudedKeyBag
    ] ?? []),
    ...(p12.getBags({ bagType: forge.pki.oids.keyBag })[forge.pki.oids.keyBag] ?? []),
  ];
  const certBags = p12.getBags({ bagType: forge.pki.oids.certBag })[forge.pki.oids.certBag] ?? [];
  const key = keyBags.find((b) => b.key)?.key as forge.pki.rsa.PrivateKey | undefined;
  if (!key) throw new CertificadoInvalido('O arquivo não tem a chave do certificado.');
  // O certificado do titular é o que tem a mesma chave pública da chave privada.
  const mine =
    certBags
      .map((b) => b.cert)
      .find(
        (c): c is forge.pki.Certificate =>
          !!c && (c.publicKey as forge.pki.rsa.PublicKey).n?.equals(key.n),
      ) ?? null;
  if (!mine) throw new CertificadoInvalido('O arquivo não tem o certificado da chave.');
  const chavePem = forge.pki.privateKeyToPem(key);
  const der = forge.asn1.toDer(forge.pki.certificateToAsn1(mine)).getBytes();
  return {
    chave: createPrivateKey(chavePem),
    certBase64: forge.util.encode64(der),
    certPem: forge.pki.certificateToPem(mine),
    chavePem,
    cnpj: cnpjDo(mine),
    titular: ((mine.subject.getField('CN') as { value?: string } | null)?.value ?? '').slice(
      0,
      120,
    ),
    validoDe: mine.validity.notBefore,
    validoAte: mine.validity.notAfter,
  };
}

/** Coloca o `xmlns` herdado no primeiro elemento (é o que a C14N faz com um pedaço do documento). */
export function comNamespace(elemento: string, ns: string): string {
  const m = /^<([A-Za-z_][\w.-]*)/.exec(elemento);
  if (!m) throw new Error('elemento inválido');
  if (/^<[^>]*\sxmlns="/.test(elemento)) return elemento;
  return `<${m[1]} xmlns="${ns}"${elemento.slice(m[0].length)}`;
}

const sha1b64 = (s: string) => createHash('sha1').update(s, 'utf8').digest('base64');

/** `SignedInfo` (sem o xmlns: ele vem do `Signature`). */
function signedInfo(id: string, digest: string): string {
  return tag(
    'SignedInfo',
    [
      `<CanonicalizationMethod Algorithm="${C14N}"></CanonicalizationMethod>`,
      `<SignatureMethod Algorithm="${RSA_SHA1}"></SignatureMethod>`,
      tag(
        'Reference',
        [
          tag(
            'Transforms',
            `<Transform Algorithm="${ENVELOPED}"></Transform><Transform Algorithm="${C14N}"></Transform>`,
          ),
          `<DigestMethod Algorithm="${SHA1}"></DigestMethod>`,
          val('DigestValue', digest),
        ].join(''),
        { URI: `#${id}` },
      ),
    ].join(''),
  );
}

export interface Assinado {
  /** O `<Signature>` pronto para ir depois do elemento (e do infNFeSupl, na NFC-e). */
  signature: string;
  /** DigestValue em Base64 (o QR Code da contingência usa). */
  digest: string;
}

/**
 * Assina um elemento com atributo `Id` (infNFe, infEvento, infInut).
 * @param elemento o elemento já canônico, sem o `xmlns` (que vem do pai)
 * @param ns o namespace padrão herdado do pai (o da NF-e)
 */
export function assinar(
  elemento: string,
  ns: string,
  cert: Pick<Certificado, 'chave' | 'certBase64'>,
): Assinado {
  const id = /^<[^>]*\sId="([^"]+)"/.exec(elemento)?.[1];
  if (!id) throw new Error('elemento sem Id');
  const digest = sha1b64(comNamespace(elemento, ns));
  const si = signedInfo(id, digest);
  const value = sign('sha1', Buffer.from(comNamespace(si, DSIG_NS), 'utf8'), cert.chave).toString(
    'base64',
  );
  const signature = tag(
    'Signature',
    si +
      val('SignatureValue', value) +
      tag('KeyInfo', tag('X509Data', val('X509Certificate', cert.certBase64))),
    { xmlns: DSIG_NS },
  );
  return { signature, digest };
}
