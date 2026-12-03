import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashToken } from '../src/auth/session.service';
import { createApp } from '../src/bootstrap';
import { testEnv } from './env';
import { type Fixture, ownerQuery, seedTwoTenants } from './fixtures';

/**
 * Entrar no cardápio só com o celular (0.306): com o WhatsApp do restaurante conectado, o código
 * de 6 números chega no WhatsApp do número; na primeira vez a pessoa diz o nome e a conta nasce
 * com o celular confirmado. Sem o WhatsApp, a tela pede telefone e senha (aqui nos testes não há
 * WhatsApp: o código é plantado direto no banco, como o envio faria).
 */
const HOST = 'codigo-a.comandou.test';
const OTHER = 'codigo-b.comandou.test';
const CSRF = { 'X-Comandou-Request': '1' };

let app: INestApplication;
let http: ReturnType<typeof request>;
let fx: Fixture;

const cookieFrom = (res: request.Response, name: string) =>
  ((res.headers['set-cookie'] as unknown as string[]) ?? [])
    .find((c) => c.startsWith(`${name}=`))
    ?.split(';')[0];
const post = (url: string, body: object, host = HOST) =>
  http.post(`/api/v1${url}`).set('Host', host).set(CSRF).send(body);

/** O código que o WhatsApp teria levado (só o hash fica no banco). */
async function plant(tenantId: string, phone: string, code: string) {
  await ownerQuery(
    `INSERT INTO customer_phone_codes (tenant_id, phone, code_hash, expires_at)
     VALUES ($1, $2, $3, now() + interval '15 minutes')`,
    [tenantId, phone, hashToken(`phone:${tenantId}:${phone}:${code}`)],
  );
}

beforeAll(async () => {
  fx = await seedTwoTenants('codigo');
  app = await createApp(testEnv(), { logger: false });
  await app.init();
  http = request(app.getHttpServer());
});
afterAll(async () => {
  await app?.close();
});

describe('entrar com o código do WhatsApp', () => {
  it('sem WhatsApp conectado: a tela fica com a senha e o código não sai', async () => {
    const o = await http.get('/api/v1/store/account/login-options').set('Host', HOST).expect(200);
    expect(o.body).toEqual({ code: false });
    const r = await post('/store/account/code', { phone: '(11) 97777-1111' }).expect(200);
    expect(r.body).toEqual({ channel: 'none' });
    await post('/store/account/code', { phone: '123' }).expect(422);
  });

  it('primeira vez pede o nome sem gastar o código; depois o código vale uma vez só', async () => {
    const phone = '11977771111';
    await plant(fx.tenantA, phone, '246810');
    await post('/store/account/code/login', { phone, code: '000000' }).expect(401);
    const ask = await post('/store/account/code/login', { phone, code: '246810' }).expect(422);
    expect(ask.body.code).toBe('name_required');
    const ok = await post('/store/account/code/login', {
      phone: '(11) 97777-1111',
      code: '246810',
      name: 'Joana Código',
    }).expect(200);
    expect(ok.body.customer).toMatchObject({ name: 'Joana Código', phone });
    const cookie = cookieFrom(ok, 'cm_cid');
    expect(cookie).toBeTruthy();
    const me = await http
      .get('/api/v1/store/account')
      .set('Host', HOST)
      .set('Cookie', cookie!)
      .expect(200);
    expect(me.body.customer.name).toBe('Joana Código');
    // Gasto: não entra de novo com o mesmo código.
    await post('/store/account/code/login', { phone, code: '246810' }).expect(401);
    // Conta que já existe: entra direto, sem pedir o nome.
    await plant(fx.tenantA, phone, '135790');
    const again = await post('/store/account/code/login', { phone, code: '135790' }).expect(200);
    expect(again.body.customer.name).toBe('Joana Código');
    const rows = await ownerQuery<{ n: number }>(
      `SELECT count(*)::int AS n FROM customers WHERE tenant_id = $1 AND phone = $2
          AND phone_verified_at IS NOT NULL`,
      [fx.tenantA, phone],
    );
    expect(rows[0]!.n).toBe(1);
  });

  it('o código de um restaurante não abre conta no outro', async () => {
    const phone = '11977772222';
    await plant(fx.tenantA, phone, '112233');
    await post('/store/account/code/login', { phone, code: '112233', name: 'Rui' }, OTHER).expect(
      401,
    );
  });

  it('cinco erros invalidam o código', async () => {
    // Os erros contam no código (attempts); a quinta tentativa errada o invalida. Aqui o contador
    // já chega em 5 (as chamadas seguidas bateriam antes no limite por minuto da rota).
    const phone = '11977773333';
    await plant(fx.tenantA, phone, '998877');
    await ownerQuery(`UPDATE customer_phone_codes SET attempts = 5 WHERE phone = $1`, [phone]);
    await post('/store/account/code/login', { phone, code: '998877', name: 'Lia' }).expect(401);
  });
});
