import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PublicScheduling } from '@comandou/shared';
import { createApp } from '../src/bootstrap';
import { testEnv } from './env';
import { Fixture, PASSWORD, seedTwoTenants } from './fixtures';

/**
 * Encomenda pelo cardápio online (0.325): a loja liga a encomenda, o cardápio recebe os dias e
 * horários (hora local, dentro do horário, com a antecedência da loja) e o pedido só entra num
 * deles. Item com antecedência (bolo de festa) só sai por encomenda; com a loja fechada, só
 * encomenda. A encomenda espera a loja aceitar e leva a data na observação.
 */
const HOST = 'enc-a.comandou.test';
const CSRF = { 'X-Comandou-Request': '1' };

let app: INestApplication;
let fx: Fixture;
let http: ReturnType<typeof request>;
let cookie = '';

const staff = (method: 'post' | 'patch' | 'get', url: string, body?: object) => {
  const r = http[method](`/api/v1${url}`).set('Host', HOST).set('Cookie', cookie).set(CSRF);
  return body ? r.send(body) : r;
};
const settings = (body: object) => staff('patch', '/store/settings', body).expect(200);
const scheduling = async () =>
  (await http.get('/api/v1/store').set('Host', HOST).expect(200)).body.store
    .scheduling as PublicScheduling | null;
const order = (productId: string, scheduledFor?: string, notes?: string) =>
  http
    .post('/api/v1/store/orders')
    .set('Host', HOST)
    .set(CSRF)
    .set('Idempotency-Key', crypto.randomUUID())
    .send({
      channel: 'pickup',
      token: crypto.randomUUID().replace(/-/g, ''),
      customerName: 'Cliente',
      customerPhone: '(11) 95555-0000',
      paymentMethod: 'pix',
      notes,
      scheduledFor,
      items: [{ productId, quantity: 1 }],
    });
const slotsOf = (s: PublicScheduling) => s.days.flatMap((d) => d.slots);

beforeAll(async () => {
  fx = await seedTwoTenants('enc');
  app = await createApp(testEnv({ AUTH_LOGIN_RATE_LIMIT: '1000' }), { logger: false });
  await app.listen(0, '127.0.0.1');
  http = request(app.getHttpServer());
  const res = await http
    .post('/api/v1/auth/login')
    .set('Host', HOST)
    .set(CSRF)
    .send({ email: 'admin@enc-a.test', password: PASSWORD });
  expect(res.status).toBe(200);
  const raw = res.headers['set-cookie'] as unknown as string[];
  cookie = raw.find((c) => c.startsWith('cm_sid='))!.split(';')[0]!;
});
afterAll(async () => {
  await app?.close();
});

describe('Encomenda pelo cardápio online', () => {
  let bolo: string;

  it('o cardápio recebe os horários: 30 em 30 min, das 8h às 20h sem horário, com a antecedência', async () => {
    await settings({ enabled: true, isOpen: true, acceptsPickup: true, hoursEnabled: false });
    expect(await scheduling()).toBeNull();
    await settings({ scheduleEnabled: true, scheduleDays: 3, scheduleLeadMin: 120 });
    await staff('patch', '/store/settings', { scheduleDays: 31 }).expect(400);
    await staff('patch', '/store/settings', { scheduleLeadMin: -1 }).expect(400);
    const s = (await scheduling())!;
    expect(s.leadMin).toBe(120);
    expect(s.days.length).toBeGreaterThanOrEqual(3);
    expect(s.days.length).toBeLessThanOrEqual(4);
    const earliest = Date.now() + 115 * 60_000;
    for (const x of slotsOf(s)) {
      expect(Date.parse(x.at)).toBeGreaterThanOrEqual(earliest);
      expect(x.time >= '08:00' && x.time < '20:00').toBe(true);
      expect(['00', '30']).toContain(x.time.slice(3));
    }
  });

  it('item com antecedência só sai por encomenda e respeita a antecedência dele', async () => {
    const r = await staff('post', '/products', {
      categoryId: fx.catA,
      name: 'Bolo de festa',
      price: '120.00',
      minNoticeHours: 24,
    }).expect(201);
    bolo = r.body.id;
    expect(r.body.minNoticeHours).toBe(24);
    await staff('post', '/products', {
      categoryId: fx.catA,
      name: 'Bolo errado',
      price: '1.00',
      minNoticeHours: 0,
    }).expect(400);
    const menu = (await http.get('/api/v1/store').set('Host', HOST).expect(200)).body as {
      categories: { products: { id: string; minNoticeHours: number | null }[] }[];
    };
    const item = menu.categories.flatMap((c) => c.products).find((p) => p.id === bolo)!;
    expect(item.minNoticeHours).toBe(24);

    // Para agora: recusa e pede o dia e a hora.
    const now = await order(bolo).expect(422);
    expect(now.body.message).toMatch(/por encomenda/);
    const slots = slotsOf((await scheduling())!);
    // Antes de 24 h: recusa com a antecedência do item.
    const soon = slots.find((x) => Date.parse(x.at) < Date.now() + 23 * 3_600_000);
    if (soon) {
      const early = await order(bolo, soon.at).expect(422);
      expect(early.body.message).toMatch(/1 dia de antecedência/);
    }
    const later = slots.find((x) => Date.parse(x.at) > Date.now() + 25 * 3_600_000)!;
    const ok = await order(bolo, later.at, 'Escrever Parabéns').expect(201);
    // Encomenda espera a loja aceitar (a cozinha só recebe depois).
    expect(ok.body.status).toBe('awaiting');
    const list = (await staff('get', '/orders?status=awaiting').expect(200)).body as {
      id: string;
      number: number;
    }[];
    const id = (Array.isArray(list) ? list : (list as { items: typeof list }).items).find(
      (o) => o.number === ok.body.number,
    )!.id;
    const o = (await staff('get', `/orders/${id}`).expect(200)).body;
    expect(Date.parse(o.scheduledFor)).toBe(Date.parse(later.at));
    expect(o.notes).toMatch(
      /^Encomenda para (dom|seg|ter|qua|qui|sex|sáb) \d\d\/\d\d às \d\d:\d\d — Escrever Parabéns$/,
    );
  });

  it('horário fora da lista é recusado', async () => {
    const s = (await scheduling())!;
    const first = Date.parse(slotsOf(s)[0]!.at);
    // 10 minutos depois de um horário: não é um dos de 30 em 30.
    const r = await order(fx.prodA, new Date(first + 10 * 60_000).toISOString()).expect(422);
    expect(r.body.message).toMatch(/não está mais disponível/);
  });

  it('loja fechada: só encomenda', async () => {
    await settings({ isOpen: false });
    const closed = await order(fx.prodA).expect(409);
    expect(closed.body.message).toMatch(/Agende o pedido/);
    const at = slotsOf((await scheduling())!)[0]!.at;
    await order(fx.prodA, at).expect(201);
    await settings({ isOpen: true });
  });

  it('encomenda desligada: recusa o horário e o item volta a sair na hora', async () => {
    const at = slotsOf((await scheduling())!)[0]!.at;
    await settings({ scheduleEnabled: false });
    expect(await scheduling()).toBeNull();
    const r = await order(fx.prodA, at).expect(422);
    expect(r.body.message).toMatch(/não está aceitando encomendas/);
    await order(bolo).expect(201);
  });
});
