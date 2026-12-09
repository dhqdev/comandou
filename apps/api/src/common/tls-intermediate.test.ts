import { generateKeyPairSync } from 'node:crypto';
import { createServer as createHttp, type Server as HttpServer } from 'node:http';
import { createServer, type Server } from 'node:https';
import type { AddressInfo } from 'node:net';
import forge from 'node-forge';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readOfficialPage } from '../platform/fiscal-ai/source-reader';
import { isPrivateIp, safeFetchDeps } from './safe-fetch';
import { chooseIntermediate } from './tls-intermediate';

type Par = { key: forge.pki.rsa.PrivateKey; pem: string; cert: forge.pki.Certificate };

/** Certificado de teste assinado por `por` (ou por ele mesmo), com o AIA quando pedido. */
function certificado(
  nome: string,
  o: { ca: boolean; por?: Par; aia?: string; serial: string; alt?: string },
): Par & { keyPem: string } {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const keyPem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
  const key = forge.pki.privateKeyFromPem(
    privateKey.export({ type: 'pkcs1', format: 'pem' }).toString(),
  );
  const cert = forge.pki.createCertificate();
  cert.publicKey = forge.pki.publicKeyFromPem(
    publicKey.export({ type: 'spki', format: 'pem' }).toString(),
  );
  cert.serialNumber = o.serial;
  cert.validity.notBefore = new Date(Date.now() - 86_400_000);
  cert.validity.notAfter = new Date(Date.now() + 86_400_000);
  cert.setSubject([{ name: 'commonName', value: nome }]);
  cert.setIssuer(o.por ? o.por.cert.subject.attributes : [{ name: 'commonName', value: nome }]);
  const ext: Record<string, unknown>[] = [{ name: 'basicConstraints', cA: o.ca }];
  if (o.alt)
    ext.push({
      name: 'subjectAltName',
      altNames: [
        { type: 2, value: o.alt },
        { type: 7, ip: '127.0.0.1' },
      ],
    });
  if (o.aia) {
    // authorityInfoAccess: SEQUENCE { SEQUENCE { caIssuers, [6] URI } }
    const a = forge.asn1;
    const value = a.create(a.Class.UNIVERSAL, a.Type.SEQUENCE, true, [
      a.create(a.Class.UNIVERSAL, a.Type.SEQUENCE, true, [
        a.create(a.Class.UNIVERSAL, a.Type.OID, false, a.oidToDer('1.3.6.1.5.5.7.48.2').getBytes()),
        a.create(a.Class.CONTEXT_SPECIFIC, 6, false, o.aia),
      ]),
    ]);
    ext.push({ id: '1.3.6.1.5.5.7.1.1', critical: false, value: a.toDer(value).getBytes() });
  }
  cert.setExtensions(ext);
  cert.sign(o.por?.key ?? key, forge.md.sha256.create());
  return { key, keyPem, cert, pem: forge.pki.certificateToPem(cert) };
}

const der = (p: Par) =>
  Buffer.from(forge.asn1.toDer(forge.pki.certificateToAsn1(p.cert)).getBytes(), 'binary');

describe('intermediária que o site não manda (AIA)', () => {
  const raiz = certificado('Raiz de Teste', { ca: true, serial: '01' });
  const inter = certificado('Intermediaria de Teste', { ca: true, por: raiz, serial: '02' });
  const outraRaiz = certificado('Outra Raiz', { ca: true, serial: '03' });
  const intruso = certificado('Intermediaria Intrusa', { ca: true, por: outraRaiz, serial: '04' });
  let aia: HttpServer;
  let site: Server;
  let aiaPort = 0;
  let port = 0;
  let folha: ReturnType<typeof certificado>;
  let servir: Buffer = Buffer.alloc(0);
  const original = { ...safeFetchDeps };

  beforeAll(async () => {
    aia = createHttp((_req, res) => {
      res.writeHead(200, { 'content-type': 'application/pkix-cert' });
      res.end(servir);
    });
    await new Promise<void>((r) => aia.listen(0, '127.0.0.1', r));
    aiaPort = (aia.address() as AddressInfo).port;
    folha = certificado('portal.test', {
      ca: false,
      por: inter,
      serial: '05',
      alt: 'portal.test',
      aia: `http://aia.test:${aiaPort}/inter.cer`,
    });
    // O site manda só a própria folha, sem a intermediária.
    site = createServer({ key: folha.keyPem, cert: folha.pem }, (_req, res) => {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end('<h1>Informes</h1>');
    });
    await new Promise<void>((r) => site.listen(0, '127.0.0.1', r));
    port = (site.address() as AddressInfo).port;
    safeFetchDeps.allowPort = (p) => !p || p === String(port) || p === String(aiaPort);
    safeFetchDeps.isPrivate = (ip) => ip !== '127.0.0.1' && isPrivateIp(ip);
    safeFetchDeps.lookup = async (host: string) => {
      if (host !== 'portal.test' && host !== 'aia.test')
        throw Object.assign(new Error('nope'), { code: 'ENOTFOUND' });
      return [{ address: '127.0.0.1', family: 4 }];
    };
  });
  afterAll(async () => {
    Object.assign(safeFetchDeps, original);
    await new Promise<void>((r) => site.close(() => r()));
    await new Promise<void>((r) => aia.close(() => r()));
  });

  it('só aceita a intermediária que assinou o site e foi assinada por quem já confiamos', () => {
    expect(chooseIntermediate(der(folha), der(inter), [raiz.pem])).toContain('BEGIN CERTIFICATE');
    // Assinada por uma raiz que não está na lista: não completa nada.
    expect(chooseIntermediate(der(folha), der(inter), [outraRaiz.pem])).toBeNull();
    // Uma autoridade confiável, mas que não assinou o site.
    expect(chooseIntermediate(der(folha), der(intruso), [outraRaiz.pem])).toBeNull();
    // Certificado comum (não é autoridade) e lixo.
    expect(chooseIntermediate(der(folha), der(folha), [raiz.pem])).toBeNull();
    expect(chooseIntermediate(der(folha), Buffer.from('lixo'), [raiz.pem])).toBeNull();
  });

  it('baixa a intermediária pelo AIA e abre a página; intrusa no AIA continua recusada', async () => {
    servir = der(intruso);
    const recusa = await readOfficialPage(`https://portal.test:${port}/`, [raiz.pem]);
    expect(recusa).toEqual({ ok: false, error: expect.stringMatching(/certificado de segurança/) });
    servir = der(inter);
    const r = await readOfficialPage(`https://portal.test:${port}/`, [raiz.pem]);
    expect(r).toEqual({ ok: true, html: expect.stringContaining('Informes') });
    // Sem a cadeia oficial (link qualquer), nunca busca intermediária.
    const semCa = await readOfficialPage(`https://portal.test:${port}/`, []);
    expect(semCa.ok).toBe(false);
  });
});
