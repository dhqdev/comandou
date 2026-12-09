import { createServer, type Server } from 'node:https';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { servidorDeTeste } from '../../../test/emissor-apoio';
import { isPrivateIp, safeFetchDeps } from '../../common/safe-fetch';
import { readOfficialPage } from './source-reader';

/**
 * Página oficial com certificado de uma autoridade que o Node não conhece (como a ICP-Brasil do
 * Portal SVRS): sem a cadeia a leitura diz o motivo; com a cadeia, abre.
 */
describe('leitura das páginas oficiais', () => {
  const tls = servidorDeTeste(['oficial.test']);
  let srv: Server;
  let port = 0;
  const original = { ...safeFetchDeps };

  beforeAll(async () => {
    srv = createServer({ key: tls.key, cert: tls.cert }, (req, res) => {
      if (req.url === '/bloqueado') {
        res.writeHead(403, { 'content-type': 'text/html' });
        res.end('negado');
        return;
      }
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end('<h1>Avisos</h1><p>NT 2026.011 publicada</p>');
    });
    await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
    port = (srv.address() as AddressInfo).port;
    safeFetchDeps.allowPort = (p) => !p || p === String(port);
    safeFetchDeps.isPrivate = (ip) => ip !== '127.0.0.1' && isPrivateIp(ip);
    safeFetchDeps.lookup = async (host: string) => {
      if (host !== 'oficial.test') throw Object.assign(new Error('nope'), { code: 'ENOTFOUND' });
      return [{ address: '127.0.0.1', family: 4 }];
    };
  });
  afterAll(async () => {
    Object.assign(safeFetchDeps, original);
    await new Promise<void>((r) => srv.close(() => r()));
  });

  it('sem a cadeia: diz que o problema é o certificado (com o código)', async () => {
    const r = await readOfficialPage(`https://oficial.test:${port}/`, []);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/certificado de segurança .*\([A-Z_]+\)$/);
  });

  it('com a cadeia somada às autoridades de sempre: abre', async () => {
    const r = await readOfficialPage(`https://oficial.test:${port}/`, [tls.cert]);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.html).toContain('NT 2026.011');
  });

  it('403 vira o aviso de bloqueio, e DNS que não acha vira o motivo de DNS', async () => {
    const blocked = await readOfficialPage(`https://oficial.test:${port}/bloqueado`, [tls.cert]);
    expect(blocked).toEqual({ ok: false, error: expect.stringMatching(/erro 403/) });
    const dns = await readOfficialPage(`https://sumiu.test:${port}/`, [tls.cert]);
    expect(dns).toEqual({ ok: false, error: expect.stringMatching(/não achou o endereço/) });
  });
});
