import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/bootstrap';
import { testEnv } from './env';
import { ownerQuery, PASSWORD, seedTwoTenants } from './fixtures';

/**
 * CNPJ com letras (NT conjunta 2025.001, valendo desde 07/2026): o banco, a API e a busca
 * aceitam 12.ABC.345/01DE-35 e guardam sem pontuação, em maiúsculas. O CNPJ antigo segue igual.
 */
const HOST = 'cnpj-letras-a.comandou.test';
const CSRF = { 'X-Comandou-Request': '1' };
const NEW_CNPJ = '12ABC34501DE35';

let app: INestApplication;
let http: ReturnType<typeof request>;
let cookie = '';
let tenantId = '';

const get = (url: string) => http.get(`/api/v1${url}`).set('Host', HOST).set('Cookie', cookie);
const send = (method: 'post' | 'patch' | 'put', url: string, body: object) =>
  http[method](`/api/v1${url}`).set('Host', HOST).set('Cookie', cookie).set(CSRF).send(body);

beforeAll(async () => {
  const fx = await seedTwoTenants('cnpj-letras');
  tenantId = fx.tenantA;
  app = await createApp(testEnv({ AUTH_LOGIN_RATE_LIMIT: '1000' }), { logger: false });
  await app.init();
  http = request(app.getHttpServer());
  const res = await http
    .post('/api/v1/auth/login')
    .set('Host', HOST)
    .set(CSRF)
    .send({ email: 'admin@cnpj-letras-a.test', password: PASSWORD });
  expect(res.status).toBe(200);
  cookie = ((res.headers['set-cookie'] as unknown as string[]) ?? [])
    .find((c) => c.startsWith('cm_sid='))!
    .split(';')[0];
});
afterAll(async () => {
  await app?.close();
});

describe('CNPJ com letras', () => {
  it('configuração fiscal guarda o CNPJ novo sem pontuação e em maiúsculas', async () => {
    const s = (await send('put', '/fiscal/settings', { cnpj: '12.abc.345/01de-35' }).expect(200))
      .body;
    expect(s.cnpj).toBe(NEW_CNPJ);
    expect((await get('/fiscal/settings').expect(200)).body.cnpj).toBe(NEW_CNPJ);
    // Os dois últimos são sempre números.
    await send('put', '/fiscal/settings', { cnpj: '12ABC34501DE3A' }).expect(400);
    // O antigo, só com números, segue valendo.
    expect(
      (await send('put', '/fiscal/settings', { cnpj: '11.444.777/0001-61' }).expect(200)).body.cnpj,
    ).toBe('11444777000161');
  });

  it('cliente com CNPJ novo: grava, confere o dígito e acha pela busca com ou sem pontos', async () => {
    const created = (
      await send('post', '/customers', { name: 'Empresa Letras', phone: '11977776666' }).expect(201)
    ).body;
    const id = (created.customer ?? created).id as string;
    await send('patch', `/customers/${id}`, { document: '12.abc.345/01de-35' }).expect(200);
    const [row] = await ownerQuery<{ document: string }>(
      `SELECT document FROM customers WHERE id = $1 AND tenant_id = $2`,
      [id, tenantId],
    );
    expect(row.document).toBe(NEW_CNPJ);
    for (const q of ['12.ABC.345', '12abc345', '01DE-35']) {
      const list = (await get(`/customers?search=${encodeURIComponent(q)}`).expect(200)).body
        .customers as { id: string }[];
      expect(list.map((c) => c.id)).toContain(id);
    }
  });

  it('o banco recusa CNPJ fora do formato, mesmo vindo de fora da API', async () => {
    await expect(
      ownerQuery(`UPDATE tenant_fiscal_settings SET cnpj = '12abc34501de35' WHERE tenant_id = $1`, [
        tenantId,
      ]),
    ).rejects.toThrow(/tenant_fiscal_settings_cnpj_check/);
    await ownerQuery(`UPDATE tenant_fiscal_settings SET cnpj = $2 WHERE tenant_id = $1`, [
      tenantId,
      NEW_CNPJ,
    ]);
  });
});
