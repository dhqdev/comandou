import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/bootstrap';
import { hashPassword } from '../src/auth/password';
import { testEnv } from './env';
import { Fixture, ownerQuery, PASSWORD, seedTwoTenants } from './fixtures';

/**
 * "Ver o sistema" do site (0.357): entra na demonstração sem senha, como visitante, com as
 * gravações perigosas travadas. Restaurante que não é a demonstração não abre assim.
 */
const DEMO = 'dv-a.comandou.test';
const OTHER = 'dv-b.comandou.test';
const CSRF = { 'X-Comandou-Request': '1' };

let app: INestApplication;
let http: ReturnType<typeof request>;
let fx: Fixture;
let visitor = '';

const cookieOf = (res: request.Response) =>
  (res.headers['set-cookie'] as unknown as string[])
    .find((c) => c.startsWith('cm_sid='))!
    .split(';')[0]!;
const get = (c: string, url: string) =>
  http.get(`/api/v1${url}`).set('Host', DEMO).set('Cookie', c);
const send = (method: 'post' | 'put' | 'patch', c: string, url: string, b: object = {}) =>
  http[method](`/api/v1${url}`).set('Host', DEMO).set(CSRF).set('Cookie', c).send(b);

beforeAll(async () => {
  fx = await seedTwoTenants('dv');
  // A: demonstração (como a subida da stack marca) com um gerente.
  await ownerQuery(
    `INSERT INTO platform_audit_log (action, entity, entity_id, tenant_id, data)
     VALUES ('platform.demo_created', 'tenant', $1, $2, '{"slug":"dv-a"}')`,
    [fx.tenantA, fx.tenantA],
  );
  const [{ id }] = await ownerQuery<{ id: string }>(
    `INSERT INTO users (email, name, password_hash) VALUES ('gerente@dv-a.test', 'Bianca', $1)
     RETURNING id`,
    [await hashPassword(PASSWORD)],
  );
  await ownerQuery(
    `INSERT INTO memberships (tenant_id, user_id, role) VALUES ($1, $2, 'manager')`,
    [fx.tenantA, id],
  );
  // B tem gerente também, mas não é demonstração.
  const [{ id: idB }] = await ownerQuery<{ id: string }>(
    `INSERT INTO users (email, name, password_hash) VALUES ('gerente@dv-b.test', 'Rui', $1)
     RETURNING id`,
    [await hashPassword(PASSWORD)],
  );
  await ownerQuery(
    `INSERT INTO memberships (tenant_id, user_id, role) VALUES ($1, $2, 'manager')`,
    [fx.tenantB, idB],
  );
  app = await createApp(testEnv({ AUTH_LOGIN_RATE_LIMIT: '1000' }), { logger: false });
  await app.init();
  http = request(app.getHttpServer());
});

afterAll(async () => {
  await app?.close();
});

describe('Visitante da demonstração', () => {
  it('restaurante que não é a demonstração não abre sem senha', async () => {
    await http.post('/api/v1/auth/demo').set('Host', OTHER).set(CSRF).expect(404);
  });

  it('entra como o gerente, numa sessão curta marcada como visitante', async () => {
    const res = await http.post('/api/v1/auth/demo').set('Host', DEMO).set(CSRF).expect(200);
    visitor = cookieOf(res);
    const hours = (new Date(res.body.expiresAt).getTime() - Date.now()) / 3_600_000;
    expect(hours).toBeLessThanOrEqual(2.01);
    const me = await get(visitor, '/auth/me').expect(200);
    expect(me.body.user.role).toBe('manager');
    expect(me.body.visitor).toBe(true);
    const [s] = await ownerQuery<{ visitor: boolean; remember: boolean }>(
      `SELECT visitor, remember FROM sessions WHERE tenant_id = $1 ORDER BY created_at DESC LIMIT 1`,
      [fx.tenantA],
    );
    expect(s).toEqual({ visitor: true, remember: false });
  });

  it('vê as telas e mexe na operação', async () => {
    await get(visitor, '/orders').expect(200);
    await get(visitor, '/products').expect(200);
    await get(visitor, '/store/settings').expect(200);
    await send('post', visitor, '/orders', {
      channel: 'counter',
      items: [{ productId: fx.prodA, quantity: 1 }],
    })
      .set('Idempotency-Key', randomUUID())
      .expect(201);
  });

  it('não troca senha, equipe, cardápio público, IA nem WhatsApp', async () => {
    const blocked: [Parameters<typeof send>[0], string, object?][] = [
      ['post', '/auth/password', { current: PASSWORD, password: 'outra-senha-123' }],
      ['patch', '/account/me', { name: 'Hacker' }],
      ['post', '/users', { email: 'x@x.test', name: 'X', role: 'owner' }],
      ['patch', `/products/${fx.prodA}`, { name: 'Palavrão' }],
      ['post', '/chat/ai/messages', { text: 'oi' }],
      ['post', '/messaging/session/connect', {}],
      ['patch', '/store/settings', {}],
      ['post', '/privacy/phone/erase', {}],
    ];
    for (const [m, url, body] of blocked) {
      const r = await send(m, visitor, url, body);
      expect(r.status, `${m} ${url}`).toBe(403);
      expect(r.body.code, `${m} ${url}`).toBe('demo_blocked');
    }
    const [p] = await ownerQuery<{ name: string }>(`SELECT name FROM products WHERE id = $1`, [
      fx.prodA,
    ]);
    expect(p!.name).toBe('X-Burguer A');
  });

  it('sai normalmente', async () => {
    await send('post', visitor, '/auth/logout').expect(204);
    await get(visitor, '/auth/me').expect(401);
  });
});
