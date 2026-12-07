import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { createServer, Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/bootstrap';
import { BillingService } from '../src/billing/billing.service';
import { PLATFORM_URL, testEnv } from './env';
import { ownerQuery, runQueuedDbJobs } from './fixtures';
import { fakeMail } from './mail-fake';

/**
 * Criação pelo site, 0.349 (pedidos do David): o QR do WhatsApp aparece na hora, ainda na
 * conversa (o id do restaurante fica reservado e ele nasce com esse id), o Cancelar apaga tudo
 * (antes do cadastro: os rascunhos e o WhatsApp; depois: o restaurante inteiro, sem backup) e a
 * mensalidade de cada restaurante pode ser própria (vazia = a do plano).
 */
const SITE_HOST = 'comandou.test';
const CSRF = { 'X-Comandou-Request': '1' };
const GW_TOKEN = 'gw-test-token-1234567890abcdef';
const sessions = new Map<string, string>();
const loggedOut: string[] = [];

let app: INestApplication;
let gateway: Server;
let http: ReturnType<typeof request>;
let before: { signup: boolean; limit: number; ai: Buffer | null; billing: boolean };
let plan: { id: string } | undefined;
let mail: Awaited<ReturnType<typeof fakeMail>>;
/** Restaurante criado de verdade (segue no ar): serve para o preço próprio. */
let liveTenant = '';
const KEY = randomBytes(32).toString('base64');

const post = (path: string, body: object) =>
  http.post(`/api/v1/public/site/${path}`).set('Host', SITE_HOST).set(CSRF).send(body);

beforeAll(async () => {
  // Gateway falso: liga a sessão (QR), lê a situação e desconecta.
  gateway = createServer((req, res) => {
    const send = (code: number, b: unknown) => {
      res.writeHead(code, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(b));
    };
    if (req.headers.authorization !== `Bearer ${GW_TOKEN}`) return send(401, {});
    const m = /^\/v1\/sessions\/([0-9a-f-]{36})(?:\/(start|logout))?$/.exec(req.url!);
    if (!m) return send(404, {});
    const id = m[1]!;
    if (m[2] === 'start') sessions.set(id, 'qr');
    if (m[2] === 'logout') {
      sessions.set(id, 'logged_out');
      loggedOut.push(id);
    }
    const status = sessions.get(id) ?? 'disconnected';
    send(200, { status, ...(status === 'qr' ? { qr: `2@qr-${id}` } : {}) });
  });
  await new Promise<void>((r) => gateway.listen(0, '127.0.0.1', r));
  const [s] = await ownerQuery<{ signup_enabled: boolean; daily_limit: number }>(
    `SELECT signup_enabled, daily_limit FROM platform_site_settings`,
  );
  const [ai] = await ownerQuery<{ key: Buffer | null }>(
    `SELECT api_key_enc AS key FROM platform_ai_settings`,
  );
  const [bill] = await ownerQuery<{ enabled: boolean }>(
    `SELECT enabled FROM platform_billing_settings`,
  );
  before = {
    signup: !!s?.signup_enabled,
    limit: s?.daily_limit ?? 20,
    ai: ai?.key ?? null,
    billing: !!bill?.enabled,
  };
  await ownerQuery(`UPDATE platform_ai_settings SET api_key_enc = NULL`);
  await ownerQuery(`UPDATE platform_billing_settings SET enabled = false`);
  await ownerQuery(`UPDATE plans SET is_default = false WHERE is_default`);
  [plan] = await ownerQuery<{ id: string }>(
    `INSERT INTO plans (code, name, price_monthly, trial_days, is_default, active)
     VALUES ($1, 'Site', 400, 5, true, true) RETURNING id`,
    [`sitecx-${randomBytes(3).toString('hex')}`],
  );
  await ownerQuery(`UPDATE platform_site_settings SET signup_enabled = true, daily_limit = 1000`);
  await ownerQuery(`DELETE FROM site_wa_reservations WHERE ip IS NULL OR ip = '::ffff:127.0.0.1'`);
  app = await createApp(
    testEnv({
      PLATFORM_DATABASE_URL: PLATFORM_URL,
      INTEGRATIONS_KEY: KEY,
      TENANT_DATABASE_MODE: 'shared',
      WHATSAPP_GATEWAY_URL: `http://127.0.0.1:${(gateway.address() as AddressInfo).port}`,
      WHATSAPP_GATEWAY_TOKEN: GW_TOKEN,
    }),
    { logger: false },
  );
  await app.init();
  http = request(app.getHttpServer());
  mail = await fakeMail(app, KEY);
});

afterAll(async () => {
  await mail?.off();
  if (plan)
    await ownerQuery(`UPDATE plans SET is_default = false, active = false WHERE id = $1`, [
      plan.id,
    ]);
  if (before) {
    await ownerQuery(`UPDATE platform_site_settings SET signup_enabled = $1, daily_limit = $2`, [
      before.signup,
      before.limit,
    ]);
    await ownerQuery(`UPDATE platform_ai_settings SET api_key_enc = $1`, [before.ai]);
    await ownerQuery(`UPDATE platform_billing_settings SET enabled = $1`, [before.billing]);
  }
  await app?.close();
  await new Promise<void>((r) => gateway?.close(() => r()));
});

describe('WhatsApp na hora, na conversa da criação', () => {
  let token = '';
  let reserved = '';

  it('reserva o id do restaurante e mostra o QR antes de o restaurante existir', async () => {
    const r = await post('whatsapp', {}).expect(200);
    expect(r.body).toMatchObject({ status: 'qr' });
    expect(r.body.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    token = r.body.token;
    const [row] = await ownerQuery<{ id: string; token_hash: Buffer }>(
      `SELECT id, token_hash FROM site_wa_reservations ORDER BY created_at DESC LIMIT 1`,
    );
    reserved = row!.id;
    // Só o hash do token fica no banco.
    expect(row!.token_hash.equals(createHash('sha256').update(token).digest())).toBe(true);
    expect(r.body.qr).toBe(`2@qr-${reserved}`);
    // A leitura só com o token; token inventado não acha nada.
    const g = await http
      .get(`/api/v1/public/site/whatsapp/${token}`)
      .set('Host', SITE_HOST)
      .expect(200);
    expect(g.body).toEqual({ status: 'qr', qr: `2@qr-${reserved}`, phone: null });
    await http
      .get(`/api/v1/public/site/whatsapp/${'x'.repeat(43)}`)
      .set('Host', SITE_HOST)
      .expect(404);
  });

  it('o restaurante nasce com o id em que o WhatsApp conectou', async () => {
    const email = `wa-${randomBytes(4).toString('hex')}@site.test`;
    const r = await post('trials', {
      restaurant: 'Cantina do QR',
      name: 'Dona QR',
      email,
      whatsapp: token,
    }).expect(201);
    const [t] = await ownerQuery<{ id: string }>(`SELECT id FROM tenants WHERE slug = $1`, [
      r.body.slug,
    ]);
    expect(t!.id).toBe(reserved);
    const [res] = await ownerQuery<{ restaurant_id: string }>(
      `SELECT restaurant_id FROM site_wa_reservations WHERE id = $1`,
      [reserved],
    );
    expect(res!.restaurant_id).toBe(reserved);
    // A tela do fim lê pelo token da criação: a mesma sessão.
    const w = await http
      .get(`/api/v1/public/site/trials/${r.body.token}/whatsapp`)
      .set('Host', SITE_HOST)
      .expect(200);
    expect(w.body.status).toBe('qr');

    // Cancelar depois do cadastro: exclui o restaurante inteiro, sem backup, e desliga o WhatsApp.
    const c = await post(`trials/${r.body.token}/cancel`, {}).expect(200);
    expect(c.body).toEqual({ state: 'deleting' });
    expect(loggedOut).toContain(reserved);
    const [job] = await ownerQuery<{ kind: string; payload: { finalBackup: boolean } }>(
      `SELECT kind, payload FROM tenant_db_jobs WHERE tenant_id = $1 ORDER BY created_at DESC LIMIT 1`,
      [reserved],
    );
    expect(job).toMatchObject({ kind: 'delete', payload: { finalBackup: false } });
    const [st] = await ownerQuery<{ status: string }>(`SELECT status FROM tenants WHERE id = $1`, [
      reserved,
    ]);
    expect(st!.status).toBe('deleting');
    // Cancelar de novo não quebra; token de outra criação não acha nada.
    await post(`trials/${r.body.token}/cancel`, {}).expect(200);
    await post(`trials/${'y'.repeat(43)}/cancel`, {}).expect(404);
    // O serviço de backup faz a exclusão (sem a cópia final) e não sobra nada na fila.
    expect(await runQueuedDbJobs()).toEqual(['done']);
    expect(await ownerQuery(`SELECT 1 FROM tenants WHERE id = $1`, [reserved])).toHaveLength(0);
  });

  it('reserva usada não serve para um segundo restaurante', async () => {
    const r = await post('trials', {
      restaurant: 'Cantina Copia',
      name: 'Dona Copia',
      email: `wa2-${randomBytes(4).toString('hex')}@site.test`,
      whatsapp: token,
    }).expect(201);
    const [t] = await ownerQuery<{ id: string }>(`SELECT id FROM tenants WHERE slug = $1`, [
      r.body.slug,
    ]);
    expect(t!.id).not.toBe(reserved);
    liveTenant = t!.id;
  });
});

describe('Cancelar antes do cadastro', () => {
  it('apaga o rascunho da IA (com as fotos) e desliga o WhatsApp reservado', async () => {
    const claim = randomBytes(24).toString('base64url');
    const [g] = await ownerQuery<{ id: string }>(
      `INSERT INTO site_ai_generations (source_kind, source_value, from_panel, model, status, claim_hash)
       VALUES ('compose', 'Pastel 12', false, 'teste', 'ok', $1) RETURNING id`,
      [createHash('sha256').update(claim).digest()],
    );
    await ownerQuery(
      `INSERT INTO site_creation_photos (generation_id, kind, mime, data) VALUES ($1, 'item', 'image/png', '\\x89')`,
      [g!.id],
    );
    // Rascunho de outra pessoa (outro token) e um que já virou restaurante não são tocados.
    const other = randomBytes(24).toString('base64url');
    const [o] = await ownerQuery<{ id: string }>(
      `INSERT INTO site_ai_generations (source_kind, source_value, from_panel, model, status, claim_hash)
       VALUES ('compose', 'Outro', false, 'teste', 'ok', $1) RETURNING id`,
      [createHash('sha256').update(other).digest()],
    );
    const wa = await post('whatsapp', {}).expect(200);
    const [res] = await ownerQuery<{ id: string }>(
      `SELECT id FROM site_wa_reservations ORDER BY created_at DESC LIMIT 1`,
    );

    const r = await post('cancel', { claims: [claim], whatsapp: wa.body.token }).expect(200);
    expect(r.body).toEqual({ drafts: 1, whatsapp: true });
    expect(
      await ownerQuery(`SELECT 1 FROM site_ai_generations WHERE id = $1`, [g!.id]),
    ).toHaveLength(0);
    expect(
      await ownerQuery(`SELECT 1 FROM site_creation_photos WHERE generation_id = $1`, [g!.id]),
    ).toHaveLength(0);
    expect(
      await ownerQuery(`SELECT 1 FROM site_ai_generations WHERE id = $1`, [o!.id]),
    ).toHaveLength(1);
    expect(loggedOut).toContain(res!.id);
    // O QR desligado não volta pelo token.
    await http
      .get(`/api/v1/public/site/whatsapp/${wa.body.token}`)
      .set('Host', SITE_HOST)
      .expect(404);
    // Formato errado é recusado antes de qualquer coisa.
    await post('cancel', { claims: ['curto'] }).expect(400);
    await ownerQuery(`DELETE FROM site_ai_generations WHERE id = $1`, [o!.id]);
  });

  it('limita as reservas de WhatsApp por IP', async () => {
    // Já foram 2 neste arquivo; a 3ª passa e a 4ª é recusada.
    await post('whatsapp', {}).expect(200);
    await post('whatsapp', {}).expect(429);
  });
});

describe('Mensalidade própria do restaurante', () => {
  it('vale no lugar da do plano e volta ao padrão', async () => {
    const [t] = await ownerQuery<{ tenant_id: string; price: string }>(
      `SELECT s.tenant_id, p.price_monthly::text AS price
         FROM subscriptions s JOIN plans p ON p.id = s.plan_id WHERE s.tenant_id = $1`,
      [liveTenant],
    );
    const billing = app.get(BillingService);
    const actor = { admin: { id: null } } as never;
    const v = await billing.setPrice(t!.tenant_id, '350.00', actor);
    expect(v!.subscription).toMatchObject({
      priceMonthly: '350.00',
      planPrice: t!.price,
      customPrice: true,
    });
    const back = await billing.setPrice(t!.tenant_id, null, actor);
    expect(back!.subscription).toMatchObject({ priceMonthly: t!.price, customPrice: false });
  });
});
