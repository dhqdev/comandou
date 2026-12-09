import { execFileSync, spawnSync } from 'node:child_process';
import { generateKeyPairSync } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import forge from 'node-forge';

/**
 * Apoio dos testes do emissor próprio: certificado A1 de mentira (gerado na hora, nunca um
 * certificado de verdade), validação pelo XSD oficial com o `xmllint` e conferência da
 * assinatura com o `xmlsec1`.
 */

export const XSD_DIR = join(__dirname, 'fixtures', 'nfe-xsd', 'PL_010h');

/** A ferramenta existe nesta máquina? No CI as duas são obrigatórias (o passo instala). */
export function temFerramenta(nome: 'xmllint' | 'xmlsec1'): boolean {
  if (process.env.CI) return true;
  return spawnSync(nome, ['--version'], { stdio: 'ignore' }).status === 0;
}

const cache = new Map<string, Buffer>();

/**
 * `.pfx` de teste (RSA 2048, autoassinado) com o CNPJ no nome, como os e-CNPJ ("EMPRESA:CNPJ").
 * `legado` gera com RC2/3DES como os arquivos antigos das certificadoras.
 */
export function pfxDeTeste(cnpj = '12345678000195', senha = 'senha-teste', legado = false): Buffer {
  const k = `${cnpj}:${senha}:${legado}`;
  const hit = cache.get(k);
  if (hit) return hit;
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const key = forge.pki.privateKeyFromPem(
    privateKey.export({ type: 'pkcs1', format: 'pem' }).toString(),
  );
  const pub = forge.pki.publicKeyFromPem(
    publicKey.export({ type: 'spki', format: 'pem' }).toString(),
  );
  const cert = forge.pki.createCertificate();
  cert.publicKey = pub;
  cert.serialNumber = '01';
  cert.validity.notBefore = new Date(Date.now() - 86_400_000);
  cert.validity.notAfter = new Date(Date.now() + 365 * 86_400_000);
  const attrs = [
    { name: 'commonName', value: `EMPRESA TESTE LTDA:${cnpj}` },
    { name: 'countryName', value: 'BR' },
    { shortName: 'O', value: 'ICP-Brasil' },
  ];
  cert.setSubject(attrs);
  cert.setIssuer(attrs);
  cert.sign(key, forge.md.sha256.create());
  const p12 = forge.pkcs12.toPkcs12Asn1(key, [cert], senha, {
    algorithm: legado ? '3des' : 'aes256',
  });
  const out = Buffer.from(forge.asn1.toDer(p12).getBytes(), 'binary');
  cache.set(k, out);
  return out;
}

/** Valida um XML contra um XSD do pacote. Devolve a saída do xmllint quando não passa. */
export function validarXsd(xml: string, xsd: string): { ok: boolean; saida: string } {
  const dir = mkdtempSync(join(tmpdir(), 'nfe-xsd-'));
  try {
    const f = join(dir, 'doc.xml');
    writeFileSync(f, xml, 'utf8');
    const r = spawnSync('xmllint', ['--noout', '--schema', join(XSD_DIR, xsd), f], {
      encoding: 'utf8',
    });
    return { ok: r.status === 0, saida: `${r.stdout}${r.stderr}`.trim() };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Canonicaliza o documento inteiro com o xmllint (C14N 1.0). */
export function c14n(xml: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'nfe-c14n-'));
  try {
    const f = join(dir, 'doc.xml');
    writeFileSync(f, xml, 'utf8');
    return execFileSync('xmllint', ['--c14n', f], { encoding: 'utf8' });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Confere a assinatura com o xmlsec1 (independente do nosso código): o `Id` é declarado como
 * atributo de identificação do elemento assinado, e o certificado vem do próprio XML.
 */
export function conferirAssinatura(xml: string, elemento: string): { ok: boolean; saida: string } {
  const dir = mkdtempSync(join(tmpdir(), 'nfe-sig-'));
  try {
    const f = join(dir, 'doc.xml');
    writeFileSync(f, xml, 'utf8');
    const r = spawnSync(
      'xmlsec1',
      [
        '--verify',
        '--insecure',
        '--enabled-key-data',
        'x509',
        '--id-attr:Id',
        `http://www.portalfiscal.inf.br/nfe:${elemento}`,
        f,
      ],
      { encoding: 'utf8' },
    );
    return { ok: r.status === 0, saida: `${r.stdout}${r.stderr}`.trim() };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Certificado de servidor para `localhost` (autoassinado), para a SEFAZ de mentira com TLS. */
export function servidorDeTeste(nomes: string[] = ['localhost']): { key: string; cert: string } {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const key = forge.pki.privateKeyFromPem(
    privateKey.export({ type: 'pkcs1', format: 'pem' }).toString(),
  );
  const cert = forge.pki.createCertificate();
  cert.publicKey = forge.pki.publicKeyFromPem(
    publicKey.export({ type: 'spki', format: 'pem' }).toString(),
  );
  cert.serialNumber = '02';
  cert.validity.notBefore = new Date(Date.now() - 86_400_000);
  cert.validity.notAfter = new Date(Date.now() + 86_400_000);
  const attrs = [{ name: 'commonName', value: nomes[0]! }];
  cert.setSubject(attrs);
  cert.setIssuer(attrs);
  cert.setExtensions([
    { name: 'basicConstraints', cA: true },
    {
      name: 'subjectAltName',
      altNames: [...nomes.map((value) => ({ type: 2, value })), { type: 7, ip: '127.0.0.1' }],
    },
  ]);
  cert.sign(key, forge.md.sha256.create());
  return {
    key: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
    cert: forge.pki.certificateToPem(cert),
  };
}
