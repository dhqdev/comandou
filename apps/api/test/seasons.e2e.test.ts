import 'reflect-metadata';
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
 * Épocas do ano (0.368, Super Admin › Épocas do ano): tudo começa desligado; "Liberado para
 * todos" põe a época no `/auth/me` e no cardápio de todos os restaurantes, a escolha própria de
 * um restaurante vence o padrão, "Seguir o padrão" apaga a escolha e "igualar" limpa todas.
 */
const ADMIN_HOST = 'admin.comandou.test';
const HOST_A = 'ep-a.comandou.test';
const HOST_B = 'ep-b.comandou.test';
const CSRF = { 'X-Comandou-Request': '1' };
const KEY = randomBytes(32).toString('base64');
const SECRET = newTotpSecret();

let app: INestApplication;
let http: ReturnType<typeof request>;
let fx: Fixture;
let admin = '';
let cookieA = '';
let cookieB = '';

const pget = (url: string) =>
  http.get(`/api/v1/platform${url}`).set('Host', ADMIN_HOST).set('Cookie', admin);
const pput = (url: string, body: object) =>
  http
    .put(`/api/v1/platform${url}`)
    .set('Host', ADMIN_HOST)
    .set(CSRF)
    .set('Cookie', admin)
    .send(body);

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
const me = async (host: string, c: string) =>
  ((await http.get('/api/v1/auth/me').set('Host', host).set('Cookie', c).expect(200)).body
    .seasons ?? []) as string[];

beforeAll(async () => {
  fx = await seedTwoTenants('ep');
  const [{ id }] = await ownerQuery<{ id: string }>(
    `INSERT INTO platform_admins (email, name, password_hash, totp_secret_enc)
     VALUES ('epocas@plataforma.test', 'David', $1, '\\x00') RETURNING id`,
    [await hashPassword('senha-super-admin-123')],
  );
  await ownerQuery(`UPDATE platform_admins SET totp_secret_enc = $2 WHERE id = $1`, [
    id,
    seal(KEY, SECRET, totpContext(id)),
  ]);
  app = await createApp(
    testEnv({
      AUTH_LOGIN_RATE_LIMIT: '1000',
      PLATFORM_DATABASE_URL: PLATFORM_URL,
      INTEGRATIONS_KEY: KEY,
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
      email: 'epocas@plataforma.test',
      password: 'senha-super-admin-123',
      code: totpCode(SECRET, totpStep()),
    })
    .expect(200);
  admin = (r.headers['set-cookie'] as unknown as string[])
    .find((c) => c.startsWith('cm_admin='))!
    .split(';')[0]!;
  cookieA = await login(HOST_A, 'admin@ep-a.test');
  cookieB = await login(HOST_B, 'admin@ep-b.test');
});

afterAll(async () => {
  // Outros testes usam o mesmo banco: nenhuma época fica ligada para todos.
  await ownerQuery(`DELETE FROM platform_seasons`);
  await app?.close();
});

describe('Épocas do ano', () => {
  it('a tela do painel não abre sem a sessão nem fora do host do painel', async () => {
    await http.get('/api/v1/platform/seasons').set('Host', ADMIN_HOST).expect(401);
    await http
      .get('/api/v1/platform/seasons')
      .set('Host', HOST_A)
      .set('Cookie', cookieA)
      .expect(404);
    await http
      .put('/api/v1/platform/seasons/natal')
      .set('Host', ADMIN_HOST)
      .set(CSRF)
      .send({ on: true })
      .expect(401);
  });

  it('começa tudo desligado: nenhuma época no /auth/me', async () => {
    const r = await pget('/seasons').expect(200);
    expect(r.body.seasons).toHaveLength(10);
    expect(r.body.seasons.every((s: { defaultOn: boolean }) => !s.defaultOn)).toBe(true);
    const a = r.body.tenants.find((t: { id: string }) => t.id === fx.tenantA);
    expect(a).toMatchObject({ slug: 'ep-a', overrides: {}, released: [] });
    expect(await me(HOST_A, cookieA)).toEqual([]);
  });

  it('liberar para todos põe a época nos dois restaurantes', async () => {
    await pput('/seasons/natal', { on: true }).expect(200);
    expect(await me(HOST_A, cookieA)).toEqual(['natal']);
    expect(await me(HOST_B, cookieB)).toEqual(['natal']);
  });

  it('a escolha do restaurante vence o padrão, e "seguir o padrão" a apaga', async () => {
    await pput(`/seasons/natal/tenants/${fx.tenantB}`, { enabled: false }).expect(200);
    await pput(`/seasons/junina/tenants/${fx.tenantB}`, { enabled: true }).expect(200);
    expect(await me(HOST_A, cookieA)).toEqual(['natal']);
    expect(await me(HOST_B, cookieB)).toEqual(['junina']);

    const r = await pget('/seasons').expect(200);
    const b = r.body.tenants.find((t: { id: string }) => t.id === fx.tenantB);
    expect(b.overrides).toEqual({ natal: false, junina: true });

    await pput(`/seasons/natal/tenants/${fx.tenantB}`, { enabled: null }).expect(200);
    expect(await me(HOST_B, cookieB)).toEqual(['junina', 'natal']);
  });

  it('"igualar" tira as escolhas próprias daquela época', async () => {
    await pput(`/seasons/natal/tenants/${fx.tenantA}`, { enabled: false }).expect(200);
    expect(await me(HOST_A, cookieA)).toEqual([]);
    await pput('/seasons/natal/all', { on: true }).expect(200);
    expect(await me(HOST_A, cookieA)).toEqual(['natal']);
    // A escolha de outra época (junina em B) continua.
    expect(await me(HOST_B, cookieB)).toEqual(['junina', 'natal']);
  });

  it('o cardápio do cliente recebe as épocas liberadas', async () => {
    await http
      .patch('/api/v1/store/settings')
      .set('Host', HOST_A)
      .set(CSRF)
      .set('Cookie', cookieA)
      .send({ enabled: true, isOpen: true })
      .expect(200);
    const r = await http.get('/api/v1/store').set('Host', HOST_A).expect(200);
    expect(r.body.seasons).toEqual(['natal']);
  });

  it('recusa época que não existe, restaurante que não existe e corpo errado', async () => {
    await pput('/seasons/halloween', { on: true }).expect(400);
    await pput('/seasons/natal', { on: 'sim' }).expect(400);
    await pput('/seasons/natal', { on: true, extra: 1 }).expect(400);
    await pput('/seasons/natal/tenants/00000000-0000-4000-8000-000000000000', {
      enabled: true,
    }).expect(404);
    await pput('/seasons/natal/tenants/nao-e-uuid', { enabled: true }).expect(400);
  });

  it('cada mudança fica no registro do painel', async () => {
    const rows = await ownerQuery<{ action: string }>(
      `SELECT action FROM platform_audit_log WHERE action LIKE 'platform.season_%'`,
    );
    const actions = new Set(rows.map((r) => r.action));
    expect(actions).toEqual(
      new Set(['platform.season_default', 'platform.season_tenant', 'platform.season_all']),
    );
  });
});
