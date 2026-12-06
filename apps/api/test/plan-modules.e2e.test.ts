import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/bootstrap';
import { PLATFORM_URL, testEnv } from './env';
import { Fixture, ownerQuery, PASSWORD, seedTwoTenants } from './fixtures';

/**
 * Partes do sistema na assinatura (0.339, Super Admin › Preço): o plano de A tira Estoque,
 * Reservas e Fidelidade e cupons. A API recusa as rotas dessas partes (403 `plan_module_off`),
 * inclusive a leitura; o resto do sistema e o restaurante B (plano com tudo) seguem iguais.
 */
const HOST_A = 'pm-a.comandou.test';
const HOST_B = 'pm-b.comandou.test';
const CSRF = { 'X-Comandou-Request': '1' };

let app: INestApplication;
let http: ReturnType<typeof request>;
let fx: Fixture;
let cookieA = '';
let cookieB = '';

async function login(host: string, email: string) {
  const res = await http
    .post('/api/v1/auth/login')
    .set('Host', host)
    .set(CSRF)
    .send({ email, password: PASSWORD })
    .expect(200);
  const raw = res.headers['set-cookie'] as unknown as string[];
  return raw.find((c) => c.startsWith('cm_sid='))!.split(';')[0]!;
}
const get = (host: string, c: string, url: string) =>
  http.get(`/api/v1${url}`).set('Host', host).set('Cookie', c);

beforeAll(async () => {
  fx = await seedTwoTenants('pm');
  const [plan] = await ownerQuery<{ id: string }>(
    `INSERT INTO plans (code, name, price_monthly, modules_off, feature_fiscal, feature_whatsapp,
                        feature_custom_domain)
     VALUES ('pm-partes', 'Partes PM', 200.00, '{stock,reservations,loyalty,nao-existe}', false,
             true, true)
     RETURNING id`,
  );
  await ownerQuery(
    `UPDATE subscriptions SET status = 'cancelled', cancelled_at = now()
      WHERE tenant_id = $1 AND status <> 'cancelled'`,
    [fx.tenantA],
  );
  await ownerQuery(
    `INSERT INTO subscriptions (tenant_id, plan_id, status, current_period_end)
     VALUES ($1, $2, 'active', now() + interval '30 days')`,
    [fx.tenantA, plan!.id],
  );
  app = await createApp(
    testEnv({ AUTH_LOGIN_RATE_LIMIT: '1000', PLATFORM_DATABASE_URL: PLATFORM_URL }),
    { logger: false },
  );
  await app.init();
  http = request(app.getHttpServer());
  cookieA = await login(HOST_A, 'admin@pm-a.test');
  cookieB = await login(HOST_B, 'admin@pm-b.test');
});

afterAll(async () => {
  await app?.close();
});

describe('partes do sistema fora da assinatura', () => {
  it('o /auth/me diz o que está fora (com a coluna antiga da nota fiscal, sem chave inventada)', async () => {
    const me = await get(HOST_A, cookieA, '/auth/me').expect(200);
    expect(me.body.modulesOff).toEqual(['stock', 'reservations', 'loyalty', 'fiscal']);
    const meB = await get(HOST_B, cookieB, '/auth/me').expect(200);
    expect(meB.body.modulesOff ?? []).not.toContain('stock');
  });

  it('a API recusa as rotas da parte desligada, até a leitura', async () => {
    for (const [url, module] of [
      ['/stock/items', 'stock'],
      ['/reservations', 'reservations'],
      ['/coupons', 'loyalty'],
    ] as const) {
      const r = await get(HOST_A, cookieA, url).expect(403);
      expect(r.body.code).toBe('plan_module_off');
      expect(r.body.module).toBe(module);
      expect(r.body.message).toContain('não faz parte da sua assinatura');
    }
    // Gravação também.
    const w = await http
      .post('/api/v1/stock/items')
      .set('Host', HOST_A)
      .set(CSRF)
      .set('Cookie', cookieA)
      .send({ name: 'Farinha', unit: 'kg' })
      .expect(403);
    expect(w.body.code).toBe('plan_module_off');
  });

  it('o resto do sistema e o outro restaurante seguem normais', async () => {
    await get(HOST_A, cookieA, '/orders').expect(200);
    await get(HOST_A, cookieA, '/finance/entries').expect(200);
    await get(HOST_B, cookieB, '/stock/items').expect(200);
    await get(HOST_B, cookieB, '/coupons').expect(200);
  });
});
