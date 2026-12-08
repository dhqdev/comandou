import 'reflect-metadata';
import { crc16 } from '@comandou/shared';
import type { INestApplication } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/bootstrap';
import { hashPassword } from '../src/auth/password';
import { seal } from '../src/common/secret-box';
import { totpContext } from '../src/platform/platform-auth';
import { newTotpSecret, totpCode, totpStep } from '../src/platform/totp';
import { PLATFORM_URL, testEnv } from './env';
import { Fixture, ownerQuery, PASSWORD, seedTwoTenants } from './fixtures';

/**
 * Pix direto da assinatura (0.358): sem o Asaas, o restaurante paga pela chave do Comandou
 * (QR Code com o valor da mensalidade), avisa "Já paguei" e o Super Admin confere e dá baixa
 * (libera mais 30 dias). Funciona com o restaurante bloqueado.
 */
const ADMIN_HOST = 'admin.comandou.test';
const HOST_A = 'bp-a.comandou.test';
const HOST_B = 'bp-b.comandou.test';
const CSRF = { 'X-Comandou-Request': '1' };
const KEY = randomBytes(32).toString('base64');
const SECRET = newTotpSecret();

let app: INestApplication;
let http: ReturnType<typeof request>;
let fx: Fixture;
let cookie = '';
let ownerA = '';
let ownerB = '';

const pget = (url: string) =>
  http.get(`/api/v1/platform${url}`).set('Host', ADMIN_HOST).set('Cookie', cookie);
const psend = (method: 'post' | 'put', url: string, body: object = {}) =>
  http[method](`/api/v1/platform${url}`)
    .set('Host', ADMIN_HOST)
    .set(CSRF)
    .set('Cookie', cookie)
    .send(body);
async function tenantLogin(host: string, email: string) {
  const res = await http
    .post('/api/v1/auth/login')
    .set('Host', host)
    .set(CSRF)
    .send({ email, password: PASSWORD })
    .expect(200);
  const raw = res.headers['set-cookie'] as unknown as string[];
  return raw.find((c) => c.startsWith('cm_sid='))!.split(';')[0]!;
}
const tget = (host: string, c: string, url: string) =>
  http.get(`/api/v1${url}`).set('Host', host).set('Cookie', c);
const tpost = (host: string, c: string, url: string) =>
  http.post(`/api/v1${url}`).set('Host', host).set(CSRF).set('Cookie', c).send({});
const periodEnd = async (tenantId: string) =>
  (
    await ownerQuery<{ end: Date }>(
      `SELECT current_period_end AS end FROM subscriptions
        WHERE tenant_id = $1 AND status <> 'cancelled'`,
      [tenantId],
    )
  )[0]!.end;

beforeAll(async () => {
  fx = await seedTwoTenants('bp');
  const [{ id }] = await ownerQuery<{ id: string }>(
    `INSERT INTO platform_admins (email, name, password_hash, totp_secret_enc)
     VALUES ('pix@plataforma.test', 'David', $1, '\\x00') RETURNING id`,
    [await hashPassword('senha-super-admin-123')],
  );
  await ownerQuery(`UPDATE platform_admins SET totp_secret_enc = $2 WHERE id = $1`, [
    id,
    seal(KEY, SECRET, totpContext(id)),
  ]);
  const [plan] = await ownerQuery<{ id: string }>(
    `INSERT INTO plans (code, name, price_monthly, trial_days)
     VALUES ('bp-plano', 'Plano BP', 90.00, 7) RETURNING id`,
  );
  await ownerQuery(
    `UPDATE subscriptions SET status = 'cancelled', cancelled_at = now()
      WHERE tenant_id = ANY($1) AND status <> 'cancelled'`,
    [[fx.tenantA, fx.tenantB]],
  );
  for (const t of [fx.tenantA, fx.tenantB])
    await ownerQuery(
      `INSERT INTO subscriptions (tenant_id, plan_id, status, current_period_end)
       VALUES ($1, $2, 'active', now() + interval '2 days')`,
      [t, plan!.id],
    );

  app = await createApp(
    testEnv({
      AUTH_LOGIN_RATE_LIMIT: '1000',
      PLATFORM_DATABASE_URL: PLATFORM_URL,
      INTEGRATIONS_KEY: KEY,
      BILLING_INTERVAL_MINUTES: '0',
    }),
    { logger: false },
  );
  await app.init();
  http = request(app.getHttpServer());
  const r = await http
    .post('/api/v1/platform/auth/login')
    .set('Host', ADMIN_HOST)
    .set(CSRF)
    .send({
      email: 'pix@plataforma.test',
      password: 'senha-super-admin-123',
      code: totpCode(SECRET, totpStep()),
    })
    .expect(200);
  cookie = (r.headers['set-cookie'] as unknown as string[])
    .find((c) => c.startsWith('cm_admin='))!
    .split(';')[0]!;
  ownerA = await tenantLogin(HOST_A, 'admin@bp-a.test');
  ownerB = await tenantLogin(HOST_B, 'admin@bp-b.test');
});

afterAll(async () => {
  await app?.close();
});

describe('Pix direto da assinatura', () => {
  it('desligado: o restaurante não vê o Pix e não consegue avisar', async () => {
    const r = await tget(HOST_A, ownerA, '/subscription/pix').expect(200);
    expect(r.body).toEqual({ enabled: false });
    await tpost(HOST_A, ownerA, '/subscription/pix/report').expect(409);
  });

  it('o painel recusa chave inválida e grava a válida', async () => {
    await psend('put', '/billing/pix', {
      enabled: true,
      keyType: 'cnpj',
      key: '123',
      name: 'Comandou',
      city: 'São Paulo',
    }).expect(400);
    const r = await psend('put', '/billing/pix', {
      enabled: true,
      keyType: 'cnpj',
      key: '11.222.333/0001-81',
      name: 'Comandou Tecnologia',
      city: 'São Paulo',
    }).expect(200);
    expect(r.body).toMatchObject({ enabled: true, ready: true, key: '11222333000181' });
    const [audit] = await ownerQuery<{ n: number }>(
      `SELECT count(*)::int AS n FROM platform_audit_log WHERE action = 'platform.billing_pix_updated'`,
    );
    expect(audit!.n).toBe(1);
  });

  it('a rota do painel não abre no endereço do restaurante', async () => {
    await http
      .get('/api/v1/platform/billing/pix')
      .set('Host', HOST_A)
      .set('Cookie', ownerA)
      .expect(404);
  });

  it('o restaurante vê o QR com o valor da mensalidade e o identificador', async () => {
    const r = await tget(HOST_A, ownerA, '/subscription/pix').expect(200);
    expect(r.body).toMatchObject({ enabled: true, amount: '90.00', invoiceId: null });
    const code: string = r.body.code;
    expect(code).toContain('br.gov.bcb.pix');
    expect(code).toContain('11222333000181');
    expect(code).toContain('540590.00');
    expect(code).toContain(r.body.txid);
    expect(code.slice(-4)).toBe(crc16(code.slice(0, -4)));
  });

  it('"Já paguei" vira um aviso só, que o painel confere e dá baixa de 30 dias', async () => {
    await tpost(HOST_A, ownerA, '/subscription/pix/report').expect(200);
    const again = await tpost(HOST_A, ownerA, '/subscription/pix/report').expect(200);
    expect(again.body.reported).toMatchObject({ amount: '90.00' });
    const list = await pget('/billing/pix').expect(200);
    expect(list.body.reports).toHaveLength(1);
    expect(list.body.reports[0]).toMatchObject({ tenantId: fx.tenantA, amount: '90.00' });

    const before = await periodEnd(fx.tenantA);
    await psend('post', `/billing/pix/reports/${list.body.reports[0].id}/confirm`).expect(200);
    const after = await periodEnd(fx.tenantA);
    expect(Math.round((after.getTime() - before.getTime()) / 86_400_000)).toBe(30);
    await psend('post', `/billing/pix/reports/${list.body.reports[0].id}/confirm`).expect(409);
    const r = await tget(HOST_A, ownerA, '/subscription/pix').expect(200);
    expect(r.body.reported).toBeNull();
    expect((await pget('/billing/pix').expect(200)).body.reports).toHaveLength(0);
  });

  it('"Não chegou" descarta sem mexer no prazo', async () => {
    await tpost(HOST_B, ownerB, '/subscription/pix/report').expect(200);
    const list = await pget('/billing/pix').expect(200);
    const before = await periodEnd(fx.tenantB);
    await psend('post', `/billing/pix/reports/${list.body.reports[0].id}/reject`).expect(200);
    expect((await periodEnd(fx.tenantB)).getTime()).toBe(before.getTime());
    const [row] = await ownerQuery<{ status: string }>(
      `SELECT status FROM billing_pix_reports WHERE id = $1`,
      [list.body.reports[0].id],
    );
    expect(row!.status).toBe('rejected');
  });

  it('com o restaurante bloqueado, o Pix continua à vista', async () => {
    await ownerQuery(
      `UPDATE subscriptions SET blocked_at = now(), block_reason = 'payment'
        WHERE tenant_id = $1 AND status <> 'cancelled'`,
      [fx.tenantB],
    );
    const r = await tget(HOST_B, ownerB, '/subscription/pix').expect(200);
    expect(r.body.enabled).toBe(true);
    await tpost(HOST_B, ownerB, '/subscription/pix/report').expect(200);
  });
});
