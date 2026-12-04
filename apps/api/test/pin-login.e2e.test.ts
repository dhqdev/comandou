import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Client } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PinRole } from '@comandou/shared';
import { PIN_LOCK_THRESHOLD, pinHash } from '../src/auth/pin';
import { createApp } from '../src/bootstrap';
import { APP_URL, testEnv } from './env';
import { Fixture, PASSWORD, ownerQuery, seedTwoTenants } from './fixtures';

/**
 * Entrada do garçom e do entregador pelo PIN de 6 números: cadastro só com nome, PIN único no
 * restaurante, só vale no app do papel, não cruza restaurantes, troca derruba as sessões e o
 * restaurante pausa a entrada por PIN depois de muitos erros.
 */
const HOST_A = 'pin-a.comandou.test';
const HOST_B = 'pin-b.comandou.test';
const CSRF = { 'X-Comandou-Request': '1' };

let app: INestApplication;
let fx: Fixture;
let http: ReturnType<typeof request>;
let admin = '';
let adminB = '';

const cookieOf = (res: request.Response) =>
  ((res.headers['set-cookie'] as unknown as string[]) ?? [])
    .find((c) => c.startsWith('cm_sid='))
    ?.split(';')[0] ?? '';

const pinLogin = (pin: string, appName: PinRole, host = HOST_A, device?: string) => {
  const r = http.post('/api/v1/auth/pin').set('Host', host).set(CSRF);
  if (device) r.set('Cookie', device);
  return r.send({ pin, app: appName });
};
const deviceOf = (res: request.Response) =>
  ((res.headers['set-cookie'] as unknown as string[]) ?? [])
    .find((c) => c.startsWith('cm_pdev='))
    ?.split(';')[0] ?? '';
const as = (cookie: string, host = HOST_A) => ({
  get: (url: string) => http.get(`/api/v1${url}`).set('Host', host).set('Cookie', cookie),
  post: (url: string, body: object = {}) =>
    http.post(`/api/v1${url}`).set('Host', host).set('Cookie', cookie).set(CSRF).send(body),
  patch: (url: string, body: object) =>
    http.patch(`/api/v1${url}`).set('Host', host).set('Cookie', cookie).set(CSRF).send(body),
});

beforeAll(async () => {
  fx = await seedTwoTenants('pin');
  app = await createApp(testEnv({ AUTH_LOGIN_RATE_LIMIT: '1000' }), { logger: false });
  await app.init();
  http = request(app.getHttpServer());
  const login = async (host: string, email: string) =>
    cookieOf(
      await http
        .post('/api/v1/auth/login')
        .set('Host', host)
        .set(CSRF)
        .send({ email, password: PASSWORD }),
    );
  admin = await login(HOST_A, 'admin@pin-a.test');
  adminB = await login(HOST_B, 'admin@pin-b.test');
});
afterAll(async () => {
  await app?.close();
});

describe('PIN da equipe', () => {
  let pausedDevice = '';
  let waiter: { id: string; pin: string };
  let driver: { id: string; pin: string };

  it('garçom e entregador são cadastrados só com o nome e já recebem um PIN', async () => {
    const w = await as(admin).post('/users', { name: 'Garçom Pin', role: 'waiter' });
    expect(w.status).toBe(201);
    expect(w.body.pin).toMatch(/^[0-9]{6}$/);
    expect(w.body.hasPin).toBe(true);
    waiter = { id: w.body.id, pin: w.body.pin };

    const d = await as(admin).post('/users', { name: 'Moto Pin', role: 'driver', pin: '407163' });
    expect(d.status).toBe(201);
    expect(d.body.pin).toBe('407163');
    driver = { id: d.body.id, pin: '407163' };
    // Entregador já entra na lista de quem leva o pedido (Entregas).
    const couriers = await as(admin).get('/couriers');
    expect(couriers.body.find((c: { userId: string }) => c.userId === driver.id)).toBeTruthy();

    // Gerente continua pedindo e-mail e senha; PIN fraco ou repetido é recusado.
    expect((await as(admin).post('/users', { name: 'Gerente', role: 'manager' })).status).toBe(400);
    expect(
      (await as(admin).post('/users', { name: 'Xy', role: 'waiter', pin: '123456' })).status,
    ).toBe(409);
    expect(
      (await as(admin).post('/users', { name: 'Xy', role: 'waiter', pin: '407163' })).status,
    ).toBe(409);
    // O PIN nunca vai para a auditoria. Olha só este restaurante e os campos de PIN: o banco de
    // teste é compartilhado e um UUID ou IP de outro teste pode ter "407163" por acaso.
    const [a] = await ownerQuery<{ n: number }>(
      `SELECT count(*)::int AS n FROM audit_log
        WHERE tenant_id = $1
          AND (data->>'pin' = '407163' OR data::text ~ '(^|[^0-9a-f-])407163([^0-9a-f-]|$)')`,
      [fx.tenantA],
    );
    expect(a.n).toBe(0);
  });

  it('o PIN entra só no app do próprio papel', async () => {
    const ok = await pinLogin(driver.pin, 'driver');
    expect(ok.status).toBe(200);
    expect(ok.body.user.role).toBe('driver');
    const me = await as(cookieOf(ok)).get('/auth/me');
    expect(me.body.user.id).toBe(driver.id);

    expect((await pinLogin(driver.pin, 'waiter')).status).toBe(401);
    const w = await pinLogin(waiter.pin, 'waiter');
    expect(w.status).toBe(200);
    expect((await pinLogin('12a456', 'waiter')).status).toBe(400);
  });

  it('caixa entra rápido: só nome e PIN, ou PIN com e-mail opcional (0.326)', async () => {
    const c = await as(admin).post('/users', { name: 'Caixa Rápido', role: 'cashier' });
    expect(c.status).toBe(201);
    expect(c.body.pin).toMatch(/^[0-9]{6}$/);
    const ok = await pinLogin(c.body.pin, 'cashier');
    expect(ok.status).toBe(200);
    expect(ok.body.user.role).toBe('cashier');
    expect((await pinLogin(c.body.pin, 'waiter')).status).toBe(401);
    // Com e-mail: entra pelo PIN no caixa e também com e-mail e senha.
    const k = await as(admin).post('/users', {
      name: 'Balcão Mail',
      role: 'attendant',
      email: 'balcao@pin-a.test',
      password: 'senha-balcao-1',
      pin: '507319',
    });
    expect(k.status).toBe(201);
    expect((await pinLogin('507319', 'attendant')).status).toBe(200);
    const byMail = await http
      .post('/api/v1/auth/login')
      .set('Host', HOST_A)
      .set(CSRF)
      .send({ email: 'balcao@pin-a.test', password: 'senha-balcao-1' });
    expect(byMail.status).toBe(200);
  });

  it('o PIN de um restaurante não entra no outro', async () => {
    expect((await pinLogin(driver.pin, 'driver', HOST_B)).status).toBe(401);
    // E o administrador do B não mexe no PIN de quem é do A.
    expect((await as(adminB, HOST_B).post(`/users/${driver.id}/pin`, {})).status).toBe(404);
  });

  it('trocar o PIN tira a pessoa dos aparelhos e o antigo para de valer', async () => {
    const s = cookieOf(await pinLogin(waiter.pin, 'waiter'));
    expect((await as(s).get('/auth/me')).status).toBe(200);
    const r = await as(admin).post(`/users/${waiter.id}/pin`, { pin: '582031' });
    expect(r.status).toBe(201);
    expect(r.body.pin).toBe('582031');
    expect((await as(s).get('/auth/me')).status).toBe(401);
    expect((await pinLogin(waiter.pin, 'waiter')).status).toBe(401);
    expect((await pinLogin('582031', 'waiter')).status).toBe(200);
    waiter.pin = '582031';
  });

  it('desativado não entra; virar gerente apaga o PIN', async () => {
    await as(admin).patch(`/users/${waiter.id}`, { status: 'revoked' });
    expect((await pinLogin(waiter.pin, 'waiter')).status).toBe(401);
    await as(admin).patch(`/users/${waiter.id}`, { status: 'active', role: 'manager' });
    const list = await as(admin).get('/users');
    expect(list.body.find((m: { id: string }) => m.id === waiter.id).hasPin).toBe(false);
    expect((await as(admin).post(`/users/${waiter.id}/pin`, {})).status).toBe(409);
  });

  it('dono de A não toma a conta que a pessoa usa em B (PIN + trocar senha)', async () => {
    // O administrador de A põe o e-mail do dono de B na equipe como garçom: a conta é a mesma.
    const chosen = await as(admin).post('/users', {
      email: 'admin@pin-b.test',
      name: 'Vítima',
      password: 'senha-qualquer-1',
      role: 'waiter',
      pin: '739204',
    });
    expect(chosen.status).toBe(409);
    expect(chosen.body.message).toMatch(/outro restaurante/);
    const added = await as(admin).post('/users', {
      email: 'admin@pin-b.test',
      name: 'Vítima',
      password: 'senha-qualquer-1',
      role: 'waiter',
    });
    expect(added.status).toBe(201);
    expect(added.body).toMatchObject({ existingAccount: true, pin: null, hasPin: false });
    const victim = added.body.id as string;
    // Nem pelo botão Criar PIN.
    const setPin = await as(admin).post(`/users/${victim}/pin`, { pin: '739204' });
    expect(setPin.status).toBe(409);
    expect(setPin.body.message).toMatch(/outro restaurante/);

    // PIN que já existia antes da correção também não abre a conta.
    await ownerQuery(`UPDATE memberships SET pin_hash = $3 WHERE tenant_id = $1 AND user_id = $2`, [
      fx.tenantA,
      victim,
      pinHash(fx.tenantA, '739204'),
    ]);
    const viaPin = await pinLogin('739204', 'waiter');
    expect(viaPin.status).toBe(403);
    expect(cookieOf(viaPin)).toBe('');

    // Mesmo com uma sessão da pessoa em A, a senha (que vale em B) só muda com a senha atual.
    const inA = cookieOf(
      await http
        .post('/api/v1/auth/login')
        .set('Host', HOST_A)
        .set(CSRF)
        .send({ email: 'admin@pin-b.test', password: PASSWORD }),
    );
    const noCurrent = await as(inA).post('/auth/password', { next: 'tomada-de-conta-1' });
    expect(noCurrent.status).toBe(401);
    expect(noCurrent.body.code).toBe('current_password');
    const wrong = await as(inA).post('/auth/password', {
      next: 'tomada-de-conta-1',
      current: 'chute-errado-1',
    });
    expect(wrong.status).toBe(401);
    const intoB = (password: string) =>
      http
        .post('/api/v1/auth/login')
        .set('Host', HOST_B)
        .set(CSRF)
        .send({ email: 'admin@pin-b.test', password });
    expect((await intoB('tomada-de-conta-1')).status).toBe(401);
    expect((await intoB(PASSWORD)).status).toBe(200);

    // O banco também recusa a troca sem a senha atual (e com hash que não é o atual).
    const c = new Client({ connectionString: APP_URL });
    await c.connect();
    try {
      const call = async (user: string, sql: string) => {
        await c.query('BEGIN');
        try {
          await c.query(`SELECT set_config('app.tenant_id', $1, true)`, [fx.tenantA]);
          await c.query(`SELECT set_config('app.user_id', $1, true)`, [user]);
          return (await c.query(sql)).rows[0] as Record<string, unknown>;
        } finally {
          await c.query('ROLLBACK');
        }
      };
      await expect(call(victim, `SELECT app_set_own_password('x')`)).rejects.toMatchObject({
        code: '42501',
      });
      expect(await call(victim, `SELECT app_set_own_password('x', 'outro') AS ok`)).toEqual({
        ok: false,
      });
      // Conta só deste restaurante continua trocando sem a senha atual.
      const [{ id: own }] = await ownerQuery<{ id: string }>(
        `SELECT id FROM users WHERE email = 'garcom@pin-a.test'`,
      );
      await expect(call(own, `SELECT app_set_own_password('x')`)).resolves.toBeTruthy();
    } finally {
      await c.end();
    }

    // A própria pessoa, sabendo a senha atual, troca normalmente.
    const ok = await as(inA).post('/auth/password', {
      next: 'senha-nova-do-dono-b',
      current: PASSWORD,
    });
    expect(ok.status).toBe(204);
    // A sessão aberta no outro restaurante (com a senha antiga) cai; a de quem trocou continua.
    expect((await as(adminB, HOST_B).get('/auth/me')).status).toBe(401);
    expect((await as(inA).get('/auth/me')).status).toBe(200);
    expect((await intoB('senha-nova-do-dono-b')).status).toBe(200);
    adminB = cookieOf(await intoB('senha-nova-do-dono-b'));
  });

  it('PIN antigo, de 4 números, ainda entra; o aparelho que erra muito trava sozinho', async () => {
    const d = await as(admin).post('/users', { name: 'Moto Antigo', role: 'driver' });
    expect(d.status).toBe(201);
    await ownerQuery(
      `UPDATE memberships SET pin_hash = $3, pin_digits = NULL WHERE tenant_id = $1 AND user_id = $2`,
      [fx.tenantA, d.body.id, pinHash(fx.tenantA, '4815')],
    );
    const list = (await as(admin).get('/users')).body as { id: string; pinDigits: number }[];
    expect(list.find((m) => m.id === d.body.id)!.pinDigits).toBe(4);
    const first = await pinLogin('4815', 'driver');
    expect(first.status).toBe(200);
    // Este aparelho (cookie próprio) erra 5 vezes: só ele trava.
    const dev = deviceOf(first);
    expect(dev).toMatch(/^cm_pdev=/);
    for (let i = 0; i < 5; i++)
      expect((await pinLogin('000001', 'driver', HOST_A, dev)).status).toBe(401);
    const locked = await pinLogin('4815', 'driver', HOST_A, dev);
    expect(locked.status).toBe(429);
    expect(locked.body.message).toMatch(/neste aparelho/);
    // Outro aparelho segue entrando.
    expect((await pinLogin('4815', 'driver')).status).toBe(200);
    // Some os erros deste teste da janela (o próximo conta a pausa do restaurante do zero).
    await ownerQuery(
      `UPDATE audit_log SET created_at = now() - interval '1 hour'
        WHERE tenant_id = $1 AND action = 'auth.pin_failed'`,
      [fx.tenantA],
    );
    pausedDevice = deviceOf(await pinLogin(driver.pin, 'driver'));
  });

  it('muitos PINs errados no restaurante pausam a entrada por PIN (só nele)', async () => {
    let last = 0;
    for (let i = 0; i < 12; i++) last = (await pinLogin('907164', 'driver')).status;
    expect(last).toBe(429);
    // Nem o PIN certo entra durante a pausa, de um aparelho que nunca entrou.
    expect((await pinLogin(driver.pin, 'driver')).status).toBe(429);
    // O aparelho da equipe (já entrou com PIN) segue entrando.
    expect(pausedDevice).toMatch(/^cm_pdev=/);
    expect((await pinLogin(driver.pin, 'driver', HOST_A, pausedDevice)).status).toBe(200);
    // O outro restaurante não é afetado (responde 401 normal, não 429).
    expect((await pinLogin('907164', 'driver', HOST_B)).status).toBe(401);
  });

  it('PINs errados ao mesmo tempo não passam do limite do restaurante', async () => {
    const d = await as(adminB, HOST_B).post('/users', { name: 'Moto B', role: 'driver' });
    expect(d.status).toBe(201);
    const count = async () =>
      (
        await ownerQuery<{ n: number }>(
          `SELECT count(*)::int AS n FROM audit_log
            WHERE tenant_id = $1 AND action = 'auth.pin_failed'`,
          [fx.tenantB],
        )
      )[0].n;
    const before = await count();
    const wrongPin = d.body.pin === '907164' ? '907165' : '907164';
    const res = await Promise.all(
      Array.from({ length: 30 }, () => pinLogin(wrongPin, 'driver', HOST_B)),
    );
    // Cada tentativa conta e confere uma por vez: só as que cabem no limite são avaliadas.
    expect(await count()).toBe(PIN_LOCK_THRESHOLD);
    expect(res.filter((r) => r.status === 401)).toHaveLength(PIN_LOCK_THRESHOLD - before);
    expect(res.filter((r) => r.status === 429)).toHaveLength(30 - (PIN_LOCK_THRESHOLD - before));
    // Pausado: nem o PIN certo entra.
    expect((await pinLogin(d.body.pin, 'driver', HOST_B)).status).toBe(429);
  });
});
