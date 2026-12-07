import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/bootstrap';
import { PLATFORM_URL, testEnv } from './env';
import { ownerQuery, seedTwoTenants } from './fixtures';
import { fakeMail } from './mail-fake';

/**
 * Esqueci minha senha do cliente pelo e-mail (envio do próprio Comandou, Super Admin › E-mail), na
 * loja sem WhatsApp conectado: vai um código, não uma senha nova, com o nome do restaurante. O
 * código sai cifrado da fila e não fica guardado depois de enviado.
 */
const HOST = 'mail-a.comandou.test';
const CSRF = { 'X-Comandou-Request': '1' };
const KEY = randomBytes(32).toString('base64');

let app: INestApplication;
let http: ReturnType<typeof request>;
let mail: Awaited<ReturnType<typeof fakeMail>> | null = null;

const post = (url: string, body: object) =>
  http.post(`/api/v1${url}`).set('Host', HOST).set(CSRF).send(body);

beforeAll(async () => {
  await seedTwoTenants('mail');
  await ownerQuery(`UPDATE mail_settings SET provider = 'none', from_address = ''`);
  app = await createApp(
    testEnv({
      AUTH_LOGIN_RATE_LIMIT: '1000',
      PLATFORM_DATABASE_URL: PLATFORM_URL,
      INTEGRATIONS_KEY: KEY,
      // O último teste vem de outro IP (X-Forwarded-For): o limite por minuto é por IP.
      TRUST_PROXY: 'true',
    }),
    { logger: false },
  );
  await app.init();
  http = request(app.getHttpServer());
});
afterAll(async () => {
  await mail?.off();
  await app?.close();
});

describe('Esqueci minha senha por e-mail', () => {
  it('sem e-mail configurado, manda falar com o restaurante (nunca pelo WhatsApp)', async () => {
    await post('/store/account/signup', {
      name: 'Joana Lima',
      phone: '11977776666',
      email: 'joana@cliente.test',
      password: 'segredo1',
    }).expect(201);
    await post('/store/account/signup', {
      name: 'Sem Email',
      phone: '11966665555',
      password: 'segredo1',
    }).expect(201);
    const r = await post('/store/account/password/forgot', { phone: '11977776666' }).expect(200);
    expect(r.body).toEqual({ channel: 'restaurant' });
  });

  it('com o envio configurado, o código vai para o e-mail da conta com o nome do restaurante', async () => {
    mail = await fakeMail(app, KEY);
    const r = await post('/store/account/password/forgot', { phone: '11977776666' }).expect(200);
    expect(r.body).toEqual({ channel: 'email' });
    expect(mail.sent).toHaveLength(1);
    const m = mail.sent[0]!.body;
    expect(m.to).toEqual(['joana@cliente.test']);
    // Remetente: o nome do restaurante com o endereço do Comandou.
    const [t] = await ownerQuery<{ name: string }>(
      `SELECT name FROM tenants WHERE slug = 'mail-a'`,
    );
    expect(m.from).toBe(`"${t!.name}" <nao-responda@comandou.test>`);
    expect(m.subject).toContain(t!.name);
    const code = /(\d{6}) é o seu código/.exec(m.subject)![1]!;
    expect(m.html).toContain(`>${code}</div>`);
    // Saiu: na fila não fica nada do código.
    const [o] = await ownerQuery<{
      status: string;
      html: string | null;
      enc: boolean;
      sensitive: boolean;
    }>(
      `SELECT status, html, body_enc IS NOT NULL AS enc, sensitive FROM mail_outbox
        WHERE kind = 'customer.password_reset' ORDER BY created_at DESC LIMIT 1`,
    );
    expect(o).toEqual({ status: 'sent', html: null, enc: false, sensitive: true });

    // A senha antiga continua valendo até usar o código.
    await post('/store/account/login', { phone: '11977776666', password: 'segredo1' }).expect(200);
    await post('/store/account/password/reset', {
      phone: '11977776666',
      code,
      password: 'novasenha9',
    }).expect(200);
    await post('/store/account/login', { phone: '11977776666', password: 'novasenha9' }).expect(
      200,
    );
    // Código usado não vale de novo.
    await post('/store/account/password/reset', {
      phone: '11977776666',
      code,
      password: 'outrasenha9',
    }).expect(401);
  });

  it('com a logo da loja, ela vai embutida no topo do e-mail (PNG, cid:)', async () => {
    const [t] = await ownerQuery<{ id: string }>(`SELECT id FROM tenants WHERE slug = 'mail-a'`);
    const webp = readFileSync(
      join(__dirname, '..', '..', 'web', 'public', 'site', 'food', 'logo.webp'),
    );
    const [m] = await ownerQuery<{ id: string }>(
      `INSERT INTO media (tenant_id, content_type, bytes, size) VALUES ($1, 'image/webp', $2, $3)
       RETURNING id`,
      [t!.id, webp, webp.length],
    );
    await ownerQuery(
      `INSERT INTO tenant_store_settings (tenant_id, logo_image_id) VALUES ($1, $2)
       ON CONFLICT (tenant_id) DO UPDATE SET logo_image_id = EXCLUDED.logo_image_id`,
      [t!.id, m!.id],
    );
    const before = mail!.sent.length;
    await post('/store/account/password/forgot', { phone: '11977776666' }).expect(200);
    expect(mail!.sent.length).toBe(before + 1);
    const body = mail!.sent.at(-1)!.body;
    expect(body.html).toContain('src="cid:logo@restaurante"');
    const logo = body.attachments?.find((a) => a.content_id === 'logo@restaurante');
    expect(logo?.content_type).toBe('image/png');
    expect(Buffer.from(logo!.content, 'base64').subarray(1, 4).toString()).toBe('PNG');
  });

  it('conta sem e-mail ou celular sem conta: mesma resposta e nada é enviado', async () => {
    const before = mail!.sent.length;
    for (const phone of ['11966665555', '11900001111'])
      expect((await post('/store/account/password/forgot', { phone }).expect(200)).body).toEqual({
        channel: 'email',
      });
    expect(mail!.sent.length).toBe(before);
  });

  it('pelo e-mail da conta (0.350): pede e troca a senha digitando o e-mail', async () => {
    // Outro aparelho (IP): os testes acima já gastaram o limite por minuto do "esqueci".
    const viaEmail = (path: string, body: object) =>
      post(path, body).set('X-Forwarded-For', '203.0.113.50');
    await viaEmail('/store/account/signup', {
      name: 'Rita Souza',
      phone: '11955554444',
      email: 'rita@cliente.test',
      password: 'segredo1',
    }).expect(201);
    const before = mail!.sent.length;
    const r = await viaEmail('/store/account/password/forgot', {
      email: 'RITA@cliente.test',
    }).expect(200);
    expect(r.body).toEqual({ channel: 'email' });
    expect(mail!.sent.length).toBe(before + 1);
    const m = mail!.sent.at(-1)!.body;
    expect(m.to).toEqual(['rita@cliente.test']);
    const code = /(\d{6}) é o seu código/.exec(m.subject)![1]!;
    // Código errado conta tentativa; o certo troca a senha e já entra.
    await viaEmail('/store/account/password/reset', {
      email: 'rita@cliente.test',
      code: code === '000000' ? '111111' : '000000',
      password: 'pelomail77',
    }).expect(401);
    await viaEmail('/store/account/password/reset', {
      email: 'rita@cliente.test',
      code,
      password: 'pelomail77',
    }).expect(200);
    await viaEmail('/store/account/login', { phone: '11955554444', password: 'pelomail77' }).expect(
      200,
    );
    // Entrar com o e-mail no lugar do celular (0.352), sem diferença de maiúsculas.
    await viaEmail('/store/account/login', {
      phone: ' Rita@Cliente.test ',
      password: 'pelomail77',
    }).expect(200);
    const wrong = await viaEmail('/store/account/login', {
      phone: 'rita@cliente.test',
      password: 'errada123',
    }).expect(401);
    expect(wrong.body.message).toBe('E-mail ou senha inválidos');
    // E-mail sem conta: mesma resposta, nada enviado. Sem e-mail nem celular: recusado.
    const n = mail!.sent.length;
    expect(
      (
        await viaEmail('/store/account/password/forgot', { email: 'ninguem@cliente.test' }).expect(
          200,
        )
      ).body,
    ).toEqual({ channel: 'email' });
    expect(mail!.sent.length).toBe(n);
    await viaEmail('/store/account/password/forgot', {}).expect(400);
  });
});
