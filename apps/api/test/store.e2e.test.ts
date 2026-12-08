import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/bootstrap';
import { hashPassword } from '../src/auth/password';
import { withinHours } from '../src/store/store.service';
import { testEnv } from './env';
import { Fixture, PASSWORD, ownerQuery, seedTwoTenants } from './fixtures';

/**
 * Cardápio online: loja pública, fotos, pedido do cliente com análise/aceite, acompanhamento e
 * cancelamento pelo cliente. Sempre pela API HTTP real, com dois restaurantes.
 */
const HOST_A = 'loja-a.comandou.test';
const HOST_B = 'loja-b.comandou.test';
const CSRF = { 'X-Comandou-Request': '1' };

let app: INestApplication;
let fx: Fixture;
let http: ReturnType<typeof request>;
const cookies: Record<string, string> = {};
let seq = 0;
const key = () => `store-key-${Date.now()}-${++seq}`;
const token = () => randomBytes(24).toString('base64url');

async function login(host: string, email: string) {
  const res = await http
    .post('/api/v1/auth/login')
    .set('Host', host)
    .set(CSRF)
    .send({ email, password: PASSWORD });
  expect(res.status).toBe(200);
  const raw = res.headers['set-cookie'] as unknown as string[];
  return raw.find((c) => c.startsWith('cm_sid='))!.split(';')[0];
}

type Who = 'adminA' | 'adminB' | 'waiterA' | 'cashierA';
const hostOf = (w: Who) => (w === 'adminB' ? HOST_B : HOST_A);
const get = (w: Who, url: string) =>
  http.get(`/api/v1${url}`).set('Host', hostOf(w)).set('Cookie', cookies[w]);
const post = (w: Who, url: string, body: object = {}) =>
  http.post(`/api/v1${url}`).set('Host', hostOf(w)).set('Cookie', cookies[w]).set(CSRF).send(body);
const patch = (w: Who, url: string, body: object) =>
  http.patch(`/api/v1${url}`).set('Host', hostOf(w)).set('Cookie', cookies[w]).set(CSRF).send(body);

/** Cliente final: sem cookie. */
const pub = {
  get: (url: string, host = HOST_A) => http.get(`/api/v1${url}`).set('Host', host),
  post: (url: string, body: object, idem?: string, host = HOST_A) => {
    const r = http.post(`/api/v1${url}`).set('Host', host).set(CSRF);
    if (idem) r.set('Idempotency-Key', idem);
    return r.send(body);
  },
};

const customer = {
  customerName: 'Maria Cliente',
  customerPhone: '(11) 98888-7777',
  paymentMethod: 'pix',
};
const address = { street: 'Rua das Flores', number: '120', district: 'Centro' };

/** WebP mínimo válido o suficiente para a checagem de assinatura. */
const FAKE_WEBP = Buffer.concat([
  Buffer.from('RIFF'),
  Buffer.from([0x1a, 0, 0, 0]),
  Buffer.from('WEBPVP8 '),
  Buffer.alloc(14, 1),
]);

beforeAll(async () => {
  fx = await seedTwoTenants('loja');
  const [cx] = await ownerQuery<{ id: string }>(
    `INSERT INTO users (email, name, password_hash) VALUES ('caixa@loja-a.test', 'Caixa', $1) RETURNING id`,
    [await hashPassword(PASSWORD)],
  );
  await ownerQuery(`INSERT INTO memberships (tenant_id, user_id, role) VALUES ($1,$2,'cashier')`, [
    fx.tenantA,
    cx!.id,
  ]);
  app = await createApp(testEnv({ AUTH_LOGIN_RATE_LIMIT: '1000' }), { logger: false });
  await app.init();
  http = request(app.getHttpServer());
  cookies.adminA = await login(HOST_A, 'admin@loja-a.test');
  cookies.adminB = await login(HOST_B, 'admin@loja-b.test');
  cookies.waiterA = await login(HOST_A, 'garcom@loja-a.test');
  cookies.cashierA = await login(HOST_A, 'caixa@loja-a.test');
});
afterAll(async () => {
  await app?.close();
});

describe('Loja online: configurações e fotos', () => {
  it('começa com padrões; caixa só abre/fecha e liga o aceite automático; garçom não mexe', async () => {
    const s = (await get('adminA', '/store/settings').expect(200)).body;
    expect(s).toMatchObject({ enabled: true, isOpen: true, autoAccept: false });
    await patch('cashierA', '/store/settings', { deliveryFee: '7.00' }).expect(403);
    await patch('waiterA', '/store/settings', { isOpen: false }).expect(403);
    await patch('cashierA', '/store/settings', { isOpen: false }).expect(200);
    const s2 = (
      await patch('adminA', '/store/settings', {
        isOpen: true,
        deliveryFee: '7.00',
        minOrder: '20.00',
        etaMin: 25,
        etaMax: 40,
      }).expect(200)
    ).body;
    expect(s2).toMatchObject({ deliveryFee: '7.00', minOrder: '20.00', etaMin: 25 });
    await patch('adminA', '/store/settings', { etaMin: 60, etaMax: 30 }).expect(422);
  });

  it('a página do restaurante (/site) saiu (0.365): o restaurante fica só com o cardápio', async () => {
    expect((await get('adminA', '/store/settings').expect(200)).body).not.toHaveProperty('hasSite');
    await pub.get('/store/site').expect(404);
  });

  it('identidade visual: cores validadas, públicas e separadas por restaurante', async () => {
    const before = (await pub.get('/store/branding').expect(200)).body;
    expect(before).toMatchObject({ brandColor: null, fontStyle: 'padrao', staffApp: true });
    await patch('adminA', '/store/settings', { brandColor: 'vermelho' }).expect(400);
    await patch('adminA', '/store/settings', { fontStyle: 'comic' }).expect(400);
    await patch('waiterA', '/store/settings', { brandColor: '#d62828' }).expect(403);
    const s = (
      await patch('adminA', '/store/settings', {
        brandColor: '#D62828',
        accentColor: '#ffd23f',
        fontStyle: 'classica',
        cornerStyle: 'arredondado',
        brandStaffApp: false,
      }).expect(200)
    ).body;
    expect(s).toMatchObject({ brandColor: '#d62828', accentColor: '#ffd23f' });
    const b = (await pub.get('/store/branding').expect(200)).body;
    expect(b).toMatchObject({
      brandColor: '#d62828',
      accentColor: '#ffd23f',
      fontStyle: 'classica',
      cornerStyle: 'arredondado',
      staffApp: false,
    });
    // Outro restaurante continua com as cores do Comandou.
    expect((await pub.get('/store/branding', HOST_B).expect(200)).body.brandColor).toBeNull();
    // Vale mesmo com a loja online desligada (login e sistema da equipe usam).
    await patch('adminA', '/store/settings', { enabled: false }).expect(200);
    await pub.get('/store/branding').expect(200);
    await patch('adminA', '/store/settings', {
      enabled: true,
      brandColor: null,
      accentColor: null,
      fontStyle: 'padrao',
      cornerStyle: 'padrao',
      brandStaffApp: true,
    }).expect(200);
  });

  it('app instalado: o do cardápio abre no cardápio, separado do sistema da equipe', async () => {
    const staff = (await pub.get('/store/manifest').expect(200)).body;
    expect(staff).toMatchObject({ start_url: '/', scope: '/', display: 'standalone' });
    expect(staff.id).toBeUndefined();
    const menu = (await pub.get('/store/manifest?start=%2Fpedir').expect(200)).body;
    expect(menu).toMatchObject({ start_url: '/pedir', id: '/pedir', scope: '/' });
    // Qualquer outro endereço volta para o padrão (nada de abrir onde o link mandar).
    const other = (await pub.get('/store/manifest?start=%2Fconfiguracoes').expect(200)).body;
    expect(other.start_url).toBe('/');
  });

  it('envia foto, liga ao produto e serve com cache; outro restaurante não vê', async () => {
    const bad = await http
      .post('/api/v1/media')
      .set('Host', HOST_A)
      .set('Cookie', cookies.adminA)
      .set(CSRF)
      .set('Content-Type', 'image/webp')
      .send(Buffer.from('não é imagem'));
    expect(bad.status).toBe(422);
    const up = await http
      .post('/api/v1/media?w=800&h=600')
      .set('Host', HOST_A)
      .set('Cookie', cookies.adminA)
      .set(CSRF)
      .set('Content-Type', 'image/webp')
      .send(FAKE_WEBP);
    expect(up.status).toBe(201);
    const media = up.body as { id: string; url: string };
    expect(media.url).toBe(`/api/v1/media/${media.id}`);
    const img = await pub.get(`/media/${media.id}`).expect(200);
    expect(img.headers['content-type']).toBe('image/webp');
    expect(img.headers['cache-control']).toContain('immutable');
    await pub.get(`/media/${media.id}`, HOST_B).expect(404);
    await patch('adminA', `/products/${fx.prodA}`, { imageId: media.id }).expect(200);
    // Foto de outro restaurante não pode ser ligada (FK por restaurante).
    const res = await patch('adminB', `/products/${fx.prodB}`, { imageId: media.id });
    expect(res.status).toBeGreaterThanOrEqual(400);
    await patch('adminA', `/categories/${fx.catA}`, { imageId: media.id }).expect(200);

    // Link compartilhado no WhatsApp: nome, texto e logo da loja (e não os do Comandou).
    await patch('adminA', '/store/settings', {
      logoImageId: media.id,
      about: 'Pães  e cafés <feitos> na hora',
    }).expect(200);
    const page = await pub.get('/store/preview?p=%2Fpedir').expect(200);
    expect(page.headers['content-type']).toContain('text/html');
    expect(page.text).toMatch(/<meta property="og:title" content="Restaurante A [^"]*"/);
    expect(page.text).toContain('content="Pães e cafés &lt;feitos&gt; na hora"');
    expect(page.text).toContain(
      `<meta property="og:image" content="http://${HOST_A}/api/v1/media/${media.id}"`,
    );
    expect(page.text).not.toContain('gestão completa');
    expect(page.text).toMatch(/<title>Restaurante A [^<]*<\/title>/);
    // Link de um produto: nome e foto dele, e quem abrir cai no próprio produto.
    const prod = await pub.get(`/store/preview?p=%2Fpedir%2Fproduto%2F${fx.prodA}`).expect(200);
    expect(prod.text).toContain(`location.replace("/pedir/produto/${fx.prodA}")`);
    // Caminho estranho volta para o cardápio; outro restaurante não mostra esta logo.
    const odd = await pub.get('/store/preview?p=https%3A%2F%2Fmal.com').expect(200);
    expect(odd.text).toContain('location.replace("/pedir")');
    const other = await pub.get('/store/preview?p=%2Fpedir', HOST_B).expect(200);
    expect(other.text).not.toContain(media.id);
  });

  it('tela de entrada (0.372): fundo, personagens e frases por restaurante, públicos no branding', async () => {
    const before = (await pub.get('/store/branding').expect(200)).body;
    expect(before.loginScene).toEqual({
      wideUrl: null,
      tallUrl: null,
      mascots: true,
      title: null,
      text: null,
      menuTitle: null,
      menuText: null,
    });
    await patch('adminA', '/store/settings', { loginTitle: 'x'.repeat(61) }).expect(400);
    await patch('adminA', '/store/settings', { menuLoginText: 'x'.repeat(141) }).expect(400);
    await patch('waiterA', '/store/settings', { loginMascots: false }).expect(403);
    const up = await http
      .post('/api/v1/media?w=1920&h=1080')
      .set('Host', HOST_A)
      .set('Cookie', cookies.adminA)
      .set(CSRF)
      .set('Content-Type', 'image/webp')
      .send(FAKE_WEBP);
    expect(up.status).toBe(201);
    const bg = (up.body as { id: string }).id;
    // Foto de outro restaurante não vira fundo (FK por restaurante).
    const foreign = await patch('adminB', '/store/settings', { loginBgImageId: bg });
    expect(foreign.status).toBeGreaterThanOrEqual(400);
    await patch('adminA', '/store/settings', {
      loginBgImageId: bg,
      loginMascots: false,
      loginTitle: '  Mesas e pedidos na palma da mão ',
      loginText: 'Tudo do salão no celular.',
      menuLoginTitle: 'Bateu a fome?',
      menuLoginText: '',
    }).expect(200);
    const b = (await pub.get('/store/branding').expect(200)).body;
    expect(b.loginScene).toMatchObject({
      wideUrl: `/api/v1/media/${bg}`,
      tallUrl: null,
      mascots: false,
      title: 'Mesas e pedidos na palma da mão',
      text: 'Tudo do salão no celular.',
      menuTitle: 'Bateu a fome?',
      menuText: null,
    });
    // Outro restaurante segue com a cena padrão.
    expect(
      (await pub.get('/store/branding', HOST_B).expect(200)).body.loginScene.wideUrl,
    ).toBeNull();
    await patch('adminA', '/store/settings', {
      loginBgImageId: null,
      loginMascots: true,
      loginTitle: null,
      loginText: null,
      menuLoginTitle: null,
    }).expect(200);
  });

  it('miniatura da foto: menor, guardada uma vez e só do mesmo restaurante', async () => {
    const real = readFileSync(join(__dirname, '..', 'db', 'demo', 'fumaca', 'porcao-rustica.webp'));
    const up = await http
      .post('/api/v1/media?w=1080&h=810')
      .set('Host', HOST_A)
      .set('Cookie', cookies.adminA)
      .set(CSRF)
      .set('Content-Type', 'image/webp')
      .send(real);
    expect(up.status).toBe(201);
    const id = (up.body as { id: string }).id;
    const small = await pub.get(`/media/${id}?w=320`).buffer(true).expect(200);
    expect(small.headers['content-type']).toBe('image/webp');
    expect(small.headers['cache-control']).toContain('immutable');
    expect(Number(small.headers['content-length'])).toBeLessThan(real.length / 3);
    const rows = await ownerQuery<{ width: number; size: number }>(
      `SELECT width, size FROM media_thumbs WHERE media_id = $1`,
      [id],
    );
    expect(rows).toEqual([{ width: 320, size: Number(small.headers['content-length']) }]);
    // Segunda vez: a mesma miniatura (da memória ou do banco), sem montar de novo.
    const again = await pub.get(`/media/${id}?w=320`).expect(200);
    expect(again.headers['content-length']).toBe(small.headers['content-length']);
    // Sem w continua a original; tamanho fora da lista é recusado; outro restaurante não vê.
    const full = await pub.get(`/media/${id}`).expect(200);
    expect(Number(full.headers['content-length'])).toBe(real.length);
    await pub.get(`/media/${id}?w=1000`).expect(400);
    await pub.get(`/media/${id}?w=320`, HOST_B).expect(404);
    // Imagem que não abre: segue a original, sem cache longo.
    const fake = await http
      .post('/api/v1/media')
      .set('Host', HOST_A)
      .set('Cookie', cookies.adminA)
      .set(CSRF)
      .set('Content-Type', 'image/webp')
      .send(FAKE_WEBP);
    const odd = await pub.get(`/media/${(fake.body as { id: string }).id}?w=640`).expect(200);
    expect(odd.headers['cache-control']).toBe('public, max-age=300');
  });
});

describe('Cardápio público e pedido do cliente', () => {
  it('cidade do restaurante para achar o CEP pela rua: Loja online, senão a nota fiscal', async () => {
    await ownerQuery(
      `INSERT INTO tenant_fiscal_settings (tenant_id, company)
       VALUES ($1, '{"municipio":"Campinas","uf":"SP"}'::jsonb)
       ON CONFLICT (tenant_id) DO UPDATE SET company = EXCLUDED.company`,
      [fx.tenantA],
    );
    const before = await pub.get('/store/region').expect(200);
    expect(before.body).toEqual({ city: 'Campinas', state: 'SP' });
    await patch('adminA', '/store/settings', { city: 'Santos', state: 'SP' }).expect(200);
    expect((await pub.get('/store/region').expect(200)).body).toEqual({
      city: 'Santos',
      state: 'SP',
    });
    // O outro restaurante não herda nada.
    expect((await pub.get('/store/region', HOST_B).expect(200)).body).toEqual({
      city: null,
      state: null,
    });
    await patch('adminA', '/store/settings', { city: null, state: null }).expect(200);
  });

  it('mostra o cardápio sem login, com foto, sem dados internos', async () => {
    const m = (await pub.get('/store').expect(200)).body;
    expect(m.restaurant.name).toContain('Restaurante A');
    expect(m.store).toMatchObject({ isOpen: true, deliveryFee: '7.00', minOrder: '20.00' });
    const p = m.categories.flatMap((c: { products: { id: string }[] }) => c.products)[0];
    expect(p).toMatchObject({ id: fx.prodA, name: 'X-Burguer A', price: '25.90' });
    expect(p.imageUrl).toMatch(/^\/api\/v1\/media\//);
    expect(JSON.stringify(m)).not.toMatch(/ncm|sectorId|cfop/);
  });

  let tk: string;
  let number: number;
  it('cria o pedido em análise com taxa e preços do servidor; reenvio não duplica', async () => {
    tk = token();
    const body = {
      ...customer,
      channel: 'delivery',
      token: tk,
      address,
      items: [{ productId: fx.prodA, quantity: 2 }],
    };
    await pub.post('/store/orders', body).expect(422); // sem Idempotency-Key
    const k = key();
    const r1 = await pub.post('/store/orders', body, k).expect(201);
    expect(r1.body.status).toBe('awaiting');
    number = r1.body.number;
    const r2 = await pub.post('/store/orders', body, k).expect(201);
    expect(r2.body.number).toBe(number);

    const st = (await pub.get(`/store/orders/${tk}`).expect(200)).body;
    expect(st).toMatchObject({
      number,
      step: 'awaiting',
      canCancel: true,
      subtotal: '51.80',
      deliveryFee: '7.00',
      total: '58.80',
      paymentHint: 'pix',
    });
    expect(st.deliveryAddress).toContain('Rua das Flores, 120');
    await pub.get(`/store/orders/${tk}`, HOST_B).expect(404);
  });

  it('pedido em análise não vai para a cozinha; aceitar leva para "novo"', async () => {
    const orders = (await get('adminA', '/orders?active=true').expect(200)).body as {
      id: string;
      number: number;
      status: string;
      source: string;
    }[];
    const o = orders.find((x) => x.number === number)!;
    expect(o).toMatchObject({ status: 'awaiting', source: 'online' });
    const kds = (await get('adminA', '/kitchen?sectorId=none').expect(200)).body;
    expect(kds.orders.some((x: { number: number }) => x.number === number)).toBe(false);

    await post('waiterA', `/orders/${o.id}/status`, { to: 'new' }).expect(403);
    await post('cashierA', `/orders/${o.id}/status`, { to: 'new' }).expect(201);
    const st = (await pub.get(`/store/orders/${tk}`).expect(200)).body;
    expect(st).toMatchObject({ step: 'accepted', canCancel: false });
    expect(st.timeline.accepted).toBeTruthy();
    // Depois de aceito o cliente não cancela sozinho.
    await pub.post(`/store/orders/${tk}/cancel`, {}).expect(409);
  });

  it('cliente cancela enquanto está em análise; restaurante recusa com motivo', async () => {
    const t1 = token();
    await pub
      .post(
        '/store/orders',
        {
          ...customer,
          channel: 'pickup',
          token: t1,
          items: [{ productId: fx.prodA, quantity: 1 }],
        },
        key(),
      )
      .expect(201);
    await pub.post(`/store/orders/${t1}/cancel`, {}).expect(200);
    expect((await pub.get(`/store/orders/${t1}`).expect(200)).body.step).toBe('cancelled');

    const t2 = token();
    const r = await pub
      .post(
        '/store/orders',
        {
          ...customer,
          channel: 'pickup',
          token: t2,
          items: [{ productId: fx.prodA, quantity: 1 }],
        },
        key(),
      )
      .expect(201);
    const list = (await get('adminA', '/orders?status=awaiting').expect(200)).body as {
      id: string;
      number: number;
    }[];
    const o = list.find((x) => x.number === r.body.number)!;
    await post('cashierA', `/orders/${o.id}/status`, { to: 'cancelled' }).expect(422);
    await post('cashierA', `/orders/${o.id}/status`, {
      to: 'cancelled',
      reason: 'Sem entregador agora',
    }).expect(201);
    const st = (await pub.get(`/store/orders/${t2}`).expect(200)).body;
    expect(st).toMatchObject({ step: 'cancelled', cancelReason: 'Sem entregador agora' });
  });

  it('respeita pedido mínimo, loja fechada e aceite automático', async () => {
    await pub
      .post(
        '/store/orders',
        {
          ...customer,
          channel: 'delivery',
          token: token(),
          address,
          items: [{ productId: fx.prodA, quantity: 0.5 }],
        },
        key(),
      )
      .expect(422);
    await patch('adminA', '/store/settings', { minOrder: '30.00' }).expect(200);
    await pub
      .post(
        '/store/orders',
        {
          ...customer,
          channel: 'pickup',
          token: token(),
          items: [{ productId: fx.prodA, quantity: 1 }],
        },
        key(),
      )
      .expect(422);
    await patch('adminA', '/store/settings', { minOrder: '0.00', isOpen: false }).expect(200);
    await pub
      .post(
        '/store/orders',
        {
          ...customer,
          channel: 'pickup',
          token: token(),
          items: [{ productId: fx.prodA, quantity: 1 }],
        },
        key(),
      )
      .expect(409);
    expect((await pub.get('/store/status').expect(200)).body).toMatchObject({ isOpen: false });
    expect((await pub.get('/store').expect(200)).body.store.isOpen).toBe(false);
    await patch('adminA', '/store/settings', { isOpen: true, autoAccept: true }).expect(200);
    expect((await pub.get('/store/status').expect(200)).body.isOpen).toBe(true);
    const r = await pub
      .post(
        '/store/orders',
        {
          ...customer,
          channel: 'pickup',
          token: token(),
          items: [{ productId: fx.prodA, quantity: 1 }],
        },
        key(),
      )
      .expect(201);
    expect(r.body.status).toBe('new');
  });

  it('aceite automático: o mesmo telefone com 2 pedidos em aberto cai em análise', async () => {
    await patch('adminA', '/store/settings', { isOpen: true, autoAccept: true }).expect(200);
    const order = () =>
      pub
        .post(
          '/store/orders',
          {
            ...customer,
            customerPhone: '(11) 97777-1234',
            channel: 'pickup',
            token: token(),
            items: [{ productId: fx.prodA, quantity: 1 }],
          },
          key(),
        )
        .expect(201);
    expect((await order()).body.status).toBe('new');
    expect((await order()).body.status).toBe('new');
    // Terceiro em aberto do mesmo número: uma pessoa aceita antes de ir para a cozinha.
    expect((await order()).body.status).toBe('awaiting');
    await patch('adminA', '/store/settings', { autoAccept: false }).expect(200);
  });

  it('ligar o aceite automático aceita quem já estava em análise', async () => {
    await patch('adminA', '/store/settings', { isOpen: true, autoAccept: false }).expect(200);
    const r = await pub
      .post(
        '/store/orders',
        {
          ...customer,
          channel: 'pickup',
          token: token(),
          items: [{ productId: fx.prodA, quantity: 1 }],
        },
        key(),
      )
      .expect(201);
    expect(r.body.status).toBe('awaiting');
    const before = (await get('adminA', '/orders?status=awaiting').expect(200)).body as {
      id: string;
      number: number;
    }[];
    const mine = before.find((o) => o.number === r.body.number)!;
    expect(mine).toBeTruthy();
    await patch('adminA', '/store/settings', { autoAccept: true }).expect(200);
    const after = (await get('adminA', `/orders/${mine.id}`).expect(200)).body;
    expect(after.status).toBe('new');
    expect(after.acceptedAt).toBeTruthy();
    expect((await get('adminA', '/orders?status=awaiting').expect(200)).body).toHaveLength(0);
    await patch('adminA', '/store/settings', { autoAccept: false }).expect(200);
  });

  it('horário de funcionamento: fora dele a loja fecha sozinha e recusa pedido', async () => {
    const all = [0, 1, 2, 3, 4, 5, 6];
    await patch('adminA', '/store/settings', {
      hoursEnabled: true,
      hours: [{ day: 9, open: '10:00', close: '11:00' }],
    }).expect(400);
    await patch('adminA', '/store/settings', {
      hoursEnabled: true,
      hours: [{ day: 1, open: '25:00', close: '11:00' }],
    }).expect(400);
    // Ligado e sem nenhum turno: fechada o tempo todo.
    await patch('cashierA', '/store/settings', { hoursEnabled: true, hours: [] }).expect(403);
    const closed = (
      await patch('adminA', '/store/settings', { isOpen: true, hoursEnabled: true, hours: [] })
    ).body;
    expect(closed).toMatchObject({ isOpen: true, hoursEnabled: true, openNow: false });
    expect((await pub.get('/store/status').expect(200)).body.isOpen).toBe(false);
    expect((await pub.get('/store').expect(200)).body.store.isOpen).toBe(false);
    const body = {
      ...customer,
      channel: 'pickup',
      token: token(),
      items: [{ productId: fx.prodA, quantity: 1 }],
    };
    await pub.post('/store/orders', body, key()).expect(409);
    // Turno de 24h todos os dias (abre e fecha no mesmo horário): aberta.
    const open = (
      await patch('adminA', '/store/settings', {
        hours: all.map((day) => ({ day, open: '00:00', close: '00:00' })),
      }).expect(200)
    ).body;
    expect(open.openNow).toBe(true);
    expect(open.hours).toHaveLength(7);
    expect((await pub.get('/store/status').expect(200)).body.isOpen).toBe(true);
    await patch('adminA', '/store/settings', { hoursEnabled: false }).expect(200);
  });

  it('loja desativada some do público', async () => {
    await patch('adminA', '/store/settings', { enabled: false }).expect(200);
    await pub.get('/store').expect(404);
    await pub.get('/store/status').expect(404);
    await patch('adminA', '/store/settings', { enabled: true }).expect(200);
  });
});

describe('Horário da loja (regra pura)', () => {
  const h = [
    { day: 1, open: '11:00', close: '15:00' },
    { day: 5, open: '18:00', close: '02:00' },
  ];
  it('dentro, fora e turno que vira a meia-noite', () => {
    expect(withinHours(h, 1, '11:00')).toBe(true);
    expect(withinHours(h, 1, '14:59')).toBe(true);
    expect(withinHours(h, 1, '15:00')).toBe(false);
    expect(withinHours(h, 2, '12:00')).toBe(false);
    expect(withinHours(h, 5, '23:30')).toBe(true);
    // Madrugada de sábado ainda é o turno de sexta.
    expect(withinHours(h, 6, '01:59')).toBe(true);
    expect(withinHours(h, 6, '02:00')).toBe(false);
    expect(withinHours(h, 5, '01:00')).toBe(false);
    expect(withinHours([], 3, '12:00')).toBe(false);
  });
});
