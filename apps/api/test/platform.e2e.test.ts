import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { randomBytes, randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Client } from 'pg';
import request from 'supertest';
import { io, Socket } from 'socket.io-client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/bootstrap';
import { hashPassword } from '../src/auth/password';
import { seal } from '../src/common/secret-box';
import { DomainVerifier } from '../src/domains/domains.controller';
import { ReleaseFeed } from '../src/platform/server-agent.service';
import { PlatformSitesService } from '../src/platform/platform-sites.service';
import type { CleanupTarget, HostAgent } from '../src/host-agent/agent';
import { agentServer } from '../src/host-agent/server';
import { totpContext } from '../src/platform/platform-auth';
import { newTotpSecret, totpCode, totpStep } from '../src/platform/totp';
import { APP_URL, PLATFORM_URL, testEnv } from './env';
import { FakeS3, startFakeS3 } from './fake-s3';
import { fakeMail } from './mail-fake';
import { Fixture, PASSWORD, ownerQuery, runQueuedDbJobs, seedTwoTenants } from './fixtures';

/**
 * Etapa 6: painel Super Admin (admin.<base>) com papel de banco próprio, login com código do
 * autenticador, planos/assinaturas/limites, suspensão, domínios por DNS TXT, provider do Traefik
 * e métricas. Inclui as barreiras: rota do painel some fora de admin.<base>, cookie do
 * restaurante não abre o painel, papéis de banco sem acesso cruzado.
 */
const ADMIN_HOST = 'admin.comandou.test';
const HOST_A = 'pf-a.comandou.test';
const HOST_B = 'pf-b.comandou.test';
const CSRF = { 'X-Comandou-Request': '1' };
const KEY = randomBytes(32).toString('base64');
const METRICS_TOKEN = 'metrics-token-0123456789abcdef';
const TRAEFIK_TOKEN = 'traefik-token-0123456789abcdef';
const AGENT_TOKEN = 'agent-token-0123456789abcdef';
const ADMIN_EMAIL = 'root@plataforma.test';
const ADMIN_PASSWORD = 'senha-super-admin-123';
const SECRET = newTotpSecret();

let app: INestApplication;
let http: ReturnType<typeof request>;
let fx: Fixture;
let adminCookie = '';
let trustedLogin: () => request.Test = () => {
  throw new Error('sem navegador confiável');
};
const txt = new Map<string, string[]>();

// Agente do servidor falso (o HTTP e a autenticação são os reais; só as leituras são fixas).
const agentCalls: string[] = [];
const fakeAgent = {
  status: async () => ({ host: { hostname: 'vm-teste' }, history: [], docker: { services: [] } }),
  diskUsage: async () => ({ images: { count: 3 } }),
  cleanup: async (targets: CleanupTarget[]) => {
    agentCalls.push(`cleanup:${targets.join(',')}`);
    return targets.map((target) => ({ target, reclaimed: 100, removed: 1 }));
  },
  restartService: async (name: string) => {
    agentCalls.push(`restart:${name}`);
    return { service: name };
  },
  serviceLogs: async (name: string, tail: number) => ({ service: name, text: `linhas ${tail}` }),
  vm: {
    info: async () => ({
      installed: true,
      stuck: false,
      info: { os: { name: 'Ubuntu 24.04' } },
      jobs: [],
    }),
    request: async (action: string, targets: string[]) => {
      agentCalls.push(`vm:${action}:${targets.join(',')}`);
      return { id: 'm1abcdef-00', action, targets };
    },
    job: async (id: string) => ({ job: { id, status: 'done' }, log: 'ok' }),
  },
  components: {
    list: async (fresh: boolean) => ({ components: [], fresh }),
    update: async (name: string) => {
      agentCalls.push(`component:${name}`);
      return { service: name, image: 'postgres:16-alpine', to: 'sha256:n' };
    },
  },
  updater: {
    current: () => null,
    start: async (version: string) => {
      if (version === 'v9.9.9') throw new Error('o sistema já está nesta versão');
      agentCalls.push(`update:${version}`);
      return {
        id: 'j1',
        version,
        status: 'running',
        steps: [{ service: 'comandou_api', from: 'v0.10.0' }],
      };
    },
  },
} as unknown as HostAgent;
let agentSrv: Server;

async function createAdmin() {
  const [{ id }] = await ownerQuery<{ id: string }>(
    `INSERT INTO platform_admins (email, name, password_hash, totp_secret_enc)
     VALUES ($1, 'Raiz', $2, '\\x00') RETURNING id`,
    [ADMIN_EMAIL, await hashPassword(ADMIN_PASSWORD)],
  );
  await ownerQuery(`UPDATE platform_admins SET totp_secret_enc = $2 WHERE id = $1`, [
    id,
    seal(KEY, SECRET, totpContext(id)),
  ]);
  return id;
}

const adminLogin = (
  code: string,
  password = ADMIN_PASSWORD,
  host = ADMIN_HOST,
  extra: { remember?: boolean } = {},
) =>
  http
    .post('/api/v1/platform/auth/login')
    .set('Host', host)
    .set(CSRF)
    .send({ email: ADMIN_EMAIL, password, code, ...extra });

const pget = (url: string, cookie = adminCookie) =>
  http.get(`/api/v1/platform${url}`).set('Host', ADMIN_HOST).set('Cookie', cookie);
const psend = (method: 'post' | 'put', url: string, body: object, cookie = adminCookie) =>
  http[method](`/api/v1/platform${url}`)
    .set('Host', ADMIN_HOST)
    .set(CSRF)
    .set('Cookie', cookie)
    .send(body);

async function tenantLogin(host: string, email: string, password = PASSWORD) {
  const res = await http
    .post('/api/v1/auth/login')
    .set('Host', host)
    .set(CSRF)
    .send({ email, password });
  const raw = (res.headers['set-cookie'] as unknown as string[] | undefined) ?? [];
  return { res, cookie: raw.find((c) => c.startsWith('cm_sid='))?.split(';')[0] ?? '' };
}
const tget = (host: string, cookie: string, url: string) =>
  http.get(`/api/v1${url}`).set('Host', host).set('Cookie', cookie);
const tsend = (
  host: string,
  cookie: string,
  method: 'post' | 'put' | 'patch',
  url: string,
  b: object,
) => http[method](`/api/v1${url}`).set('Host', host).set(CSRF).set('Cookie', cookie).send(b);

const plan = (code: string, extra: object = {}) => ({
  code,
  name: `Plano ${code}`,
  priceMonthly: '99.90',
  maxUsers: null,
  maxProducts: null,
  maxOrdersMonth: null,
  featureFiscal: false,
  featureWhatsapp: false,
  featureCustomDomain: false,
  trialDays: 0,
  isDefault: false,
  active: true,
  ...extra,
});

beforeAll(async () => {
  fx = await seedTwoTenants('pf');
  await createAdmin();
  agentSrv = agentServer(fakeAgent, AGENT_TOKEN);
  await new Promise<void>((r) => agentSrv.listen(0, '127.0.0.1', r));
  const agentPort = (agentSrv.address() as AddressInfo).port;
  app = await createApp(
    testEnv({
      AUTH_LOGIN_RATE_LIMIT: '1000',
      PLATFORM_DATABASE_URL: PLATFORM_URL,
      INTEGRATIONS_KEY: KEY,
      METRICS_TOKEN,
      TRAEFIK_PROVIDER_TOKEN: TRAEFIK_TOKEN,
      HOST_AGENT_URL: `http://127.0.0.1:${agentPort}`,
      HOST_AGENT_TOKEN: AGENT_TOKEN,
    }),
    { logger: false },
  );
  await app.init();
  app.get(ReleaseFeed).fetchLatest = async () => ({
    version: 'v0.11.0',
    url: 'https://example.test/r',
    publishedAt: null,
  });
  app.get(DomainVerifier).resolveTxt = async (name: string) => {
    const v = txt.get(name);
    if (!v) throw Object.assign(new Error('not found'), { code: 'ENOTFOUND' });
    return v.map((s) => [s.slice(0, 10), s.slice(10)]); // TXT em pedaços, como no DNS real
  };
  http = request(app.getHttpServer());
});

afterAll(async () => {
  // Não deixa plano padrão para os outros arquivos de teste (o provisionamento usaria).
  await ownerQuery(`UPDATE plans SET is_default = false WHERE is_default`);
  await app?.close();
  agentSrv?.close();
});

describe('Barreiras do painel', () => {
  it('rotas do painel não existem fora de admin.<base>', async () => {
    for (const host of [HOST_A, 'comandou.test', 'www.comandou.test', 'admin.outro.com']) {
      await http.get('/api/v1/platform/auth/me').set('Host', host).expect(404);
      await adminLogin(totpCode(SECRET, totpStep()), ADMIN_PASSWORD, host).expect(404);
    }
  });

  it('admin.<base> não resolve restaurante nenhum', async () => {
    await http.get('/api/v1/tenant').set('Host', ADMIN_HOST).expect(404);
  });

  it('sem sessão do painel: 401; cookie de restaurante não abre o painel', async () => {
    await pget('/overview', '').expect(401);
    const { cookie } = await tenantLogin(HOST_A, 'admin@pf-a.test');
    expect(cookie).toBeTruthy();
    await pget('/overview', cookie.replace('cm_sid=', 'cm_admin=')).expect(401);
    await pget('/overview', cookie).expect(401);
  });

  it('papéis do banco: a app não lê a plataforma; a plataforma não lê hash de senha', async () => {
    const appDb = new Client({ connectionString: APP_URL });
    const pfDb = new Client({ connectionString: PLATFORM_URL });
    await appDb.connect();
    await pfDb.connect();
    try {
      for (const t of ['platform_admins', 'platform_sessions', 'platform_audit_log', 'backup_runs'])
        await expect(appDb.query(`SELECT 1 FROM ${t}`)).rejects.toThrow(/permission denied/);
      await expect(pfDb.query(`SELECT password_hash FROM users`)).rejects.toThrow(
        /permission denied/,
      );
      await expect(pfDb.query(`SELECT * FROM orders`)).rejects.toThrow(/permission denied/);
      await expect(pfDb.query(`DELETE FROM platform_audit_log`)).rejects.toThrow(
        /permission denied/,
      );
      await expect(
        pfDb.query(
          `INSERT INTO platform_admins (email, name, password_hash, totp_secret_enc) VALUES ('x@y.z','x','x','\\x00')`,
        ),
      ).rejects.toThrow(/permission denied/);
    } finally {
      await appDb.end();
      await pfDb.end();
    }
  });
});

describe('Login do Super Admin', () => {
  it('senha certa com código errado é recusada e auditada', async () => {
    await adminLogin('000000').expect(401);
    await adminLogin(totpCode(SECRET, totpStep()), 'senha-errada-000').expect(401);
    const rows = await ownerQuery<{ n: number }>(
      `SELECT count(*)::int AS n FROM platform_audit_log WHERE action = 'platform.login_failed'`,
    );
    expect(rows[0].n).toBeGreaterThanOrEqual(2);
  });

  it('muitas tentativas recusadas bloqueiam a conta por um tempo (429)', async () => {
    const email = 'alvo@plataforma.test';
    const statuses: number[] = [];
    for (let i = 0; i < 11; i++) {
      const r = await http
        .post('/api/v1/platform/auth/login')
        .set('Host', ADMIN_HOST)
        .set(CSRF)
        .send({ email, password: 'senha-errada-' + i, code: '123456' });
      statuses.push(r.status);
    }
    expect(statuses.slice(0, 10).every((s) => s === 401)).toBe(true);
    expect(statuses[10]).toBe(429);
  });

  it('senha + código: cookie restrito ao painel; o mesmo código não serve de novo', async () => {
    const code = totpCode(SECRET, totpStep());
    const r = await adminLogin(code).expect(200);
    const raw = r.headers['set-cookie'] as unknown as string[];
    const c = raw.find((x) => x.startsWith('cm_admin='))!;
    // Sem marcar "lembrar este aparelho", o navegador não fica confiável.
    expect(raw.some((x) => x.startsWith('cm_admin_device='))).toBe(false);
    expect(c).toMatch(/Path=\/api\/v1\/platform/);
    expect(c).toMatch(/HttpOnly/);
    expect(c).toMatch(/SameSite=Strict/);
    adminCookie = c.split(';')[0];
    await adminLogin(code).expect(401); // replay
    const me = await pget('/auth/me').expect(200);
    expect(me.body.admin.email).toBe(ADMIN_EMAIL);
    // O cookie do painel não abre rotas do restaurante.
    await tget(HOST_A, adminCookie, '/auth/me').expect(401);
  });

  it('navegador confiável: só com "lembrar", por 30 dias; depois entra só com a senha', async () => {
    const r = await adminLogin(totpCode(SECRET, totpStep() + 1), ADMIN_PASSWORD, ADMIN_HOST, {
      remember: true,
    }).expect(200);
    const raw = r.headers['set-cookie'] as unknown as string[];
    const d = raw.find((x) => x.startsWith('cm_admin_device='))!;
    expect(d).toMatch(/Path=\/api\/v1\/platform/);
    expect(d).toMatch(/HttpOnly/);
    const expires = new Date(/Expires=([^;]+)/.exec(d)![1]!).getTime();
    expect(expires - Date.now()).toBeLessThanOrEqual(30 * 86400_000 + 60_000);
    expect(expires - Date.now()).toBeGreaterThan(29 * 86400_000);
    const device = d.split(';')[0];
    const noCode = (cookie?: string, password = ADMIN_PASSWORD) => {
      const req = http.post('/api/v1/platform/auth/login').set('Host', ADMIN_HOST).set(CSRF);
      if (cookie) req.set('Cookie', cookie);
      return req.send({ email: ADMIN_EMAIL, password, code: '' });
    };
    const info = await http
      .get('/api/v1/platform/auth/device')
      .set('Host', ADMIN_HOST)
      .set('Cookie', device)
      .expect(200);
    expect(info.body).toEqual({ trusted: true, email: ADMIN_EMAIL });
    await noCode(device).expect(200);
    await noCode(device, 'senha-errada-000').expect(401);
    await noCode().expect(401);
    await noCode('cm_admin_device=inventado').expect(401);
    trustedLogin = () => noCode(device);
  });

  it('aparelho lembrado: a sessão fica aberta, sem limite de inatividade, e se renova com o uso', async () => {
    const r = await trustedLogin().expect(200);
    const c = (r.headers['set-cookie'] as unknown as string[]).find((x) =>
      x.startsWith('cm_admin='),
    )!;
    const days = (cookie: string) =>
      (new Date(/Expires=([^;]+)/.exec(cookie)![1]!).getTime() - Date.now()) / 86400_000;
    expect(days(c)).toBeGreaterThan(29);
    const cookie = c.split(';')[0];
    // Horas sem abrir o painel: a sessão comum já teria caído; a lembrada continua.
    await ownerQuery(
      `UPDATE platform_sessions SET last_seen_at = now() - interval '6 hours',
              expires_at = now() + interval '3 days'
        WHERE remember AND revoked_at IS NULL`,
    );
    const me = await pget('/auth/me', cookie).expect(200);
    const renewed = (me.headers['set-cookie'] as unknown as string[]).find((x) =>
      x.startsWith('cm_admin='),
    )!;
    expect(renewed).toMatch(/Path=\/api\/v1\/platform/);
    expect(days(renewed)).toBeGreaterThan(29);
    // Sessão comum (sem lembrar) cai depois do tempo sem uso.
    await ownerQuery(
      `UPDATE platform_sessions SET last_seen_at = now() - interval '6 hours' WHERE NOT remember`,
    );
    await pget('/auth/me').expect(401);
    adminCookie = cookie;
  });

  it('logout revoga a sessão no servidor (o navegador continua confiável)', async () => {
    const r = await trustedLogin().expect(200);
    const cookie = (r.headers['set-cookie'] as unknown as string[])
      .find((x) => x.startsWith('cm_admin='))!
      .split(';')[0];
    await http
      .post('/api/v1/platform/auth/logout')
      .set('Host', ADMIN_HOST)
      .set(CSRF)
      .set('Cookie', cookie)
      .expect(204);
    await pget('/auth/me', cookie).expect(401);
  });

  it('confiança do navegador pode ser revogada (ex.: reset do 2º fator)', async () => {
    await ownerQuery(`UPDATE platform_trusted_devices SET revoked_at = now()`);
    await trustedLogin().expect(401);
  });
});

describe('Planos, assinaturas e limites', () => {
  let small: string;
  let full: string;

  it('cria planos (código único) e só um padrão', async () => {
    const a = await psend(
      'post',
      '/plans',
      plan('pf-pequeno', { maxProducts: 2, maxUsers: 3, maxOrdersMonth: 1 }),
    ).expect(201);
    small = a.body.id;
    expect(a.body.priceMonthly).toBe('99.90');
    const b = await psend(
      'post',
      '/plans',
      plan('pf-completo', {
        featureFiscal: true,
        featureWhatsapp: true,
        featureCustomDomain: true,
        trialDays: 14,
        isDefault: true,
      }),
    ).expect(201);
    full = b.body.id;
    await psend('post', '/plans', plan('pf-pequeno')).expect(409);
    await psend('post', '/plans', plan('pf-x', { priceMonthly: '9.999' })).expect(400);
    await psend('post', '/plans', plan('pf-y', { isDefault: true, active: false })).expect(422);
    const list = await pget('/plans').expect(200);
    expect(list.body.filter((p: { isDefault: boolean }) => p.isDefault)).toHaveLength(1);
  });

  it('cria restaurante pelo painel com o plano padrão em teste (sem auditar a senha)', async () => {
    const mail = await fakeMail(app, KEY);
    const created = await psend('post', '/tenants', {
      slug: 'tst-pf-novo',
      name: 'Restaurante Novo',
      adminEmail: 'dona@pf-novo.test',
      adminName: 'Dona',
      adminPassword: 'senha-inicial-123',
      timezone: 'America/Manaus',
      profile: {
        legalName: 'Novo Restaurante Ltda',
        document: '12.345.678/0001-95',
        contactName: 'Dona',
        phone: '(92) 98765-4321',
        billingEmail: 'Financeiro@PF-novo.test',
        city: 'Manaus',
        state: 'am',
        notes: 'indicado por um cliente',
      },
    }).expect(201);
    expect(created.body.timezone).toBe('America/Manaus');
    // O login e a senha vão para o e-mail da dona (e a tela avisa para onde foi).
    expect(created.body.accessEmail).toEqual({ to: 'dona@pf-novo.test', sent: true });
    expect(mail.sent).toHaveLength(1);
    expect(mail.sent[0]!.body.to).toEqual(['dona@pf-novo.test']);
    expect(mail.sent[0]!.body.subject).toBe('Seu acesso ao Restaurante Novo no Comandou');
    expect(mail.sent[0]!.body.text).toContain('Senha: senha-inicial-123');
    expect(mail.sent[0]!.body.text).toContain('tst-pf-novo.comandou.test');
    await mail.off();
    expect(created.body.profile).toMatchObject({
      document: '12345678000195',
      phone: '92987654321',
      billingEmail: 'financeiro@pf-novo.test',
      state: 'AM',
    });
    // Banco próprio: volta "em criação" e o serviço de backup cria o banco.
    expect(created.body.status).toBe('provisioning');
    expect(created.body.database).toMatchObject({
      kind: 'dedicated',
      name: 'comandou_tst_pf_novo',
      status: 'creating',
    });
    expect(await runQueuedDbJobs()).toEqual(['done']);
    const r = await pget(`/tenants/${created.body.id}`).expect(200);
    expect(r.body.status).toBe('provisioned');
    expect(r.body.database).toMatchObject({ kind: 'dedicated', status: 'ready' });
    expect(r.body.subscription).toMatchObject({ status: 'trialing', planId: full });
    expect(r.body.owners).toEqual([{ name: 'Dona', email: 'dona@pf-novo.test' }]);
    // A conta da dona existe só no banco do restaurante, não no central.
    expect(await ownerQuery(`SELECT 1 FROM users WHERE email = 'dona@pf-novo.test'`)).toHaveLength(
      0,
    );
    const { res } = await tenantLogin(
      'tst-pf-novo.comandou.test',
      'dona@pf-novo.test',
      'senha-inicial-123',
    );
    expect(res.status).toBe(200);
    // O telefone do cadastro já vira o WhatsApp da loja online.
    const store = await http.get('/api/v1/store').set('Host', 'tst-pf-novo.comandou.test');
    expect(store.body.restaurant.whatsapp).toBe('92987654321');
    // Cadastro editável depois (vazio apaga, ausente mantém); só o painel vê.
    const up = await psend('put', `/tenants/${created.body.id}/profile`, {
      notes: '',
      city: 'Parintins',
    }).expect(200);
    expect(up.body.profile).toMatchObject({ notes: null, city: 'Parintins', state: 'AM' });
    await psend('put', `/tenants/${created.body.id}/profile`, { document: '123' }).expect(400);
    const list = await pget('/tenants?search=12345678000195').expect(200);
    expect(list.body.map((t: { slug: string }) => t.slug)).toEqual(['tst-pf-novo']);
    const audit = await ownerQuery<{ data: string }>(
      `SELECT data::text FROM platform_audit_log WHERE action = 'platform.tenant_created'`,
    );
    expect(audit.map((a) => a.data).join()).not.toContain('senha-inicial-123');
    await psend('post', '/tenants', {
      slug: 'tst-pf-novo',
      name: 'X',
      adminEmail: 'x@x.test',
      adminName: 'X',
      adminPassword: 'senha-inicial-123',
    }).expect(409);
    await psend('post', '/tenants', {
      slug: 'admin',
      name: 'X',
      adminEmail: 'x@x.test',
      adminName: 'X',
      adminPassword: 'senha-inicial-123',
    }).expect(400);
    await psend('post', '/tenants', {
      slug: 'pf-sem-plano',
      name: 'X',
      adminEmail: 'x@x.test',
      adminName: 'X',
      adminPassword: 'senha-inicial-123',
      planCode: 'nao-existe',
    }).expect(422);
    expect(await ownerQuery(`SELECT 1 FROM tenants WHERE slug = 'pf-sem-plano'`)).toHaveLength(0);
  });

  it('aplica limites de produtos, equipe e pedidos do plano, sem apagar nada', async () => {
    await psend('put', `/tenants/${fx.tenantA}/subscription`, {
      planId: small,
      status: 'active',
    }).expect(200);
    const { cookie } = await tenantLogin(HOST_A, 'admin@pf-a.test');
    const sub = await tget(HOST_A, cookie, '/subscription').expect(200);
    expect(sub.body.current.plan.limits).toEqual({ users: 3, products: 2, orders_month: 1 });
    expect(sub.body.usage).toEqual({ users: 2, products: 1, orders_month: 0 });

    // Produtos: tinha 1; cabe mais 1.
    await tsend(HOST_A, cookie, 'post', '/products', {
      categoryId: fx.catA,
      name: 'P2',
      price: '1.00',
    }).expect(201);
    const over = await tsend(HOST_A, cookie, 'post', '/products', {
      categoryId: fx.catA,
      name: 'P3',
      price: '1.00',
    }).expect(403);
    expect(over.body.message).toMatch(/Limite do plano/);
    // Desativar libera vaga; reativar conta de novo.
    await tsend(HOST_A, cookie, 'patch', `/products/${fx.prodA}`, { active: false }).expect(200);
    await tsend(HOST_A, cookie, 'post', '/products', {
      categoryId: fx.catA,
      name: 'P3',
      price: '1.00',
    }).expect(201);
    await tsend(HOST_A, cookie, 'patch', `/products/${fx.prodA}`, { active: true }).expect(403);

    // Equipe: 2 ativos, limite 3.
    await tsend(HOST_A, cookie, 'post', '/users', {
      email: 'caixa@pf-a.test',
      name: 'Caixa',
      role: 'cashier',
      password: 'senha-caixa-123',
    }).expect(201);
    await tsend(HOST_A, cookie, 'post', '/users', {
      email: 'caixa2@pf-a.test',
      name: 'Caixa 2',
      role: 'cashier',
      password: 'senha-caixa-123',
    }).expect(403);

    // Pedidos no mês: limite 1.
    const [p] = await ownerQuery<{ id: string }>(
      `SELECT id FROM products WHERE tenant_id = $1 AND active LIMIT 1`,
      [fx.tenantA],
    );
    await tsend(HOST_A, cookie, 'post', '/orders', {
      channel: 'counter',
      items: [{ productId: p.id, quantity: 1 }],
    }).expect(201);
    await tsend(HOST_A, cookie, 'post', '/orders', {
      channel: 'counter',
      items: [{ productId: p.id, quantity: 1 }],
    }).expect(403);

    // Recursos fora do plano.
    const [o] = await ownerQuery<{ id: string }>(
      `SELECT id FROM orders WHERE tenant_id = $1 LIMIT 1`,
      [fx.tenantA],
    );
    const nf = await tsend(HOST_A, cookie, 'post', `/orders/${o.id}/nfce`, {}).expect(403);
    expect(nf.body.message).toMatch(/Nota fiscal/);
    await tsend(HOST_A, cookie, 'put', '/messaging/settings', { enabled: true }).expect(403);
    await tsend(HOST_A, cookie, 'post', '/domains', { hostname: 'pedidos.pf-a.com.br' }).expect(
      403,
    );

    // Outro restaurante (sem assinatura) não é afetado.
    const b = await tenantLogin(HOST_B, 'admin@pf-b.test');
    await tsend(HOST_B, b.cookie, 'post', '/products', {
      categoryId: fx.catB,
      name: 'B2',
      price: '1.00',
    }).expect(201);
    await tsend(HOST_B, b.cookie, 'post', '/products', {
      categoryId: fx.catB,
      name: 'B3',
      price: '1.00',
    }).expect(201);
  });

  it('garçom não vê o plano; cancelar a assinatura tira os limites', async () => {
    const w = await tenantLogin(HOST_A, 'garcom@pf-a.test');
    await tget(HOST_A, w.cookie, '/subscription').expect(403);
    await psend('put', `/tenants/${fx.tenantA}/subscription`, {
      status: 'cancelled',
      notes: 'teste',
    }).expect(200);
    const { cookie } = await tenantLogin(HOST_A, 'admin@pf-a.test');
    expect((await tget(HOST_A, cookie, '/subscription').expect(200)).body.current).toBeNull();
    await tsend(HOST_A, cookie, 'post', '/products', {
      categoryId: fx.catA,
      name: 'P4',
      price: '1.00',
    }).expect(201);
    await psend('put', `/tenants/${fx.tenantA}/subscription`, { status: 'cancelled' }).expect(404);
    const audit = await pget(`/audit?tenantId=${fx.tenantA}`).expect(200);
    expect(audit.body.map((a: { action: string }) => a.action)).toEqual(
      expect.arrayContaining(['platform.subscription_changed']),
    );
  });

  it('período de teste exige data ou dias de teste no plano', async () => {
    await psend('put', `/tenants/${fx.tenantB}/subscription`, {
      planId: small,
      status: 'trialing',
    }).expect(422);
    const r = await psend('put', `/tenants/${fx.tenantB}/subscription`, {
      planId: full,
      status: 'trialing',
    }).expect(200);
    expect(r.body.subscription.trialEndsAt).toBeTruthy();
  });
});

describe('Suspensão', () => {
  it('suspende (restaurante fica indisponível) e reativa, com motivo auditado', async () => {
    // Sessão aberta ANTES da suspensão: tem que parar de funcionar também.
    const open = await tenantLogin(HOST_B, 'admin@pf-b.test');
    await tget(HOST_B, open.cookie, '/auth/me').expect(200);
    await psend('post', `/tenants/${fx.tenantB}/status`, {
      status: 'suspended',
      reason: 'x',
    }).expect(400);
    await psend('post', `/tenants/${fx.tenantB}/status`, {
      status: 'suspended',
      reason: 'Pagamento atrasado',
    }).expect(200);
    const { res } = await tenantLogin(HOST_B, 'admin@pf-b.test');
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('tenant_suspended');
    for (const url of ['/auth/me', '/orders', '/products']) {
      const r = await tget(HOST_B, open.cookie, url);
      expect(r.status, url).toBe(403);
      expect(r.body.code).toBe('tenant_suspended');
    }
    await tsend(HOST_B, open.cookie, 'post', '/orders', { channel: 'counter', items: [] }).expect(
      403,
    );
    // Cardápio online e pedidos de clientes também param.
    const store = await http.get('/api/v1/store').set('Host', HOST_B);
    expect(store.status).toBe(403);
    // O outro restaurante segue normal.
    expect((await tenantLogin(HOST_A, 'admin@pf-a.test')).res.status).toBe(200);
    // O endereço continua no Traefik (quem abre vê o aviso de suspenso, não "página não existe").
    const slugs = await ownerQuery<{ slug: string }>(`SELECT slug FROM app_tenant_slugs()`);
    expect(slugs.map((r) => r.slug)).toContain('pf-b');
    await psend('post', `/tenants/${fx.tenantB}/status`, {
      status: 'suspended',
      reason: 'de novo',
    }).expect(409);
    await psend('post', `/tenants/${fx.tenantB}/status`, {
      status: 'provisioned',
      reason: 'Pago',
    }).expect(200);
    expect((await tenantLogin(HOST_B, 'admin@pf-b.test')).res.status).toBe(200);
    // Reativado: a mesma sessão volta a valer (nada foi apagado).
    await tget(HOST_B, open.cookie, '/auth/me').expect(200);
    const t = await ownerQuery<{ action: string }>(
      `SELECT action FROM audit_log WHERE tenant_id = $1 AND action LIKE 'tenant.%' ORDER BY id`,
      [fx.tenantB],
    );
    expect(t.map((r) => r.action)).toEqual(
      expect.arrayContaining(['tenant.suspended', 'tenant.reactivated']),
    );
  });
});

describe('Trocar o endereço do restaurante', () => {
  it('troca o subdomínio, o antigo leva ao novo, e dá para voltar', async () => {
    const put = (slug: string) => psend('put', `/tenants/${fx.tenantB}/address`, { slug });
    await put('A').expect(400);
    await put('pf-a').expect(409); // de outro restaurante
    await put('pf-b-novo').expect(200);
    const d = await pget(`/tenants/${fx.tenantB}`).expect(200);
    expect(d.body.slug).toBe('pf-b-novo');
    expect(d.body.oldSlugs).toEqual(['pf-b']);
    // Endereço antigo: 410 com o endereço novo (o site redireciona para a mesma página).
    const old = await http.get('/api/v1/store').set('Host', HOST_B);
    expect(old.status).toBe(410);
    expect(old.body).toMatchObject({
      code: 'tenant_moved',
      movedTo: expect.stringMatching(/^https?:\/\/pf-b-novo\.comandou\.test$/),
    });
    expect((await tenantLogin('pf-b-novo.comandou.test', 'admin@pf-b.test')).res.status).toBe(200);
    // O antigo continua no Traefik e não pode ser usado por outro restaurante.
    const slugs = (await ownerQuery<{ slug: string }>(`SELECT slug FROM app_tenant_slugs()`)).map(
      (r) => r.slug,
    );
    expect(slugs).toEqual(expect.arrayContaining(['pf-b', 'pf-b-novo']));
    await psend('put', `/tenants/${fx.tenantA}/address`, { slug: 'pf-b' }).expect(409);
    const audit = await ownerQuery<{ n: string }>(
      `SELECT count(*) n FROM platform_audit_log WHERE action = 'platform.tenant.address_changed'`,
    );
    expect(Number(audit[0].n)).toBeGreaterThan(0);
    // Volta ao endereço de antes (o resto do arquivo usa pf-b).
    await put('pf-b').expect(200);
    expect((await pget(`/tenants/${fx.tenantB}`)).body.oldSlugs).toEqual(['pf-b-novo']);
    expect((await tenantLogin(HOST_B, 'admin@pf-b.test')).res.status).toBe(200);
  });
});

describe('Domínio próprio', () => {
  let domainId = '';

  it('valida o endereço, cadastra e mostra o registro TXT', async () => {
    const { cookie } = await tenantLogin(HOST_B, 'admin@pf-b.test');
    for (const bad of [
      'pf-b.comandou.test',
      'x.comandou.test',
      '10.0.0.1',
      'localhost',
      'a..b.com',
      '-a.com',
    ])
      await tsend(HOST_B, cookie, 'post', '/domains', { hostname: bad }).expect(422);
    const r = await tsend(HOST_B, cookie, 'post', '/domains', {
      hostname: 'Pedidos.PF-B.com.br.',
    }).expect(201);
    expect(r.body).toMatchObject({
      hostname: 'pedidos.pf-b.com.br',
      verified: false,
      dns: { txtName: '_comandou.pedidos.pf-b.com.br', cnameTarget: 'pf-b.comandou.test' },
    });
    expect(r.body.dns.txtValue).toMatch(/^comandou-verify=[A-Za-z0-9_-]{32}$/);
    domainId = r.body.id;
    await tsend(HOST_B, cookie, 'post', '/domains', { hostname: 'pedidos.pf-b.com.br' }).expect(
      409,
    );

    // Sem TXT: não verifica e explica.
    const v1 = await tsend(HOST_B, cookie, 'post', `/domains/${domainId}/verify`, {}).expect(201);
    expect(v1.body.verified).toBe(false);
    expect(v1.body.lastError).toMatch(/Nenhum registro TXT/);
    await http.get('/api/v1/tenant').set('Host', 'pedidos.pf-b.com.br').expect(404);

    txt.set('_comandou.pedidos.pf-b.com.br', ['outra-coisa', r.body.dns.txtValue]);
    const v2 = await tsend(HOST_B, cookie, 'post', `/domains/${domainId}/verify`, {}).expect(201);
    expect(v2.body.verified).toBe(true);
    const t = await http.get('/api/v1/tenant').set('Host', 'pedidos.pf-b.com.br').expect(200);
    expect(t.body.slug).toBe('pf-b');
  });

  it('outro restaurante pode pedir o mesmo domínio, mas não verificá-lo', async () => {
    await psend('put', `/tenants/${fx.tenantA}/subscription`, {
      planId: (await pget('/plans')).body.find((p: { code: string }) => p.code === 'pf-completo')
        .id,
      status: 'active',
    }).expect(200);
    const { cookie } = await tenantLogin(HOST_A, 'admin@pf-a.test');
    const r = await tsend(HOST_A, cookie, 'post', '/domains', {
      hostname: 'pedidos.pf-b.com.br',
    }).expect(201);
    txt.set('_comandou.pedidos.pf-b.com.br', [r.body.dns.txtValue]);
    await tsend(HOST_A, cookie, 'post', `/domains/${r.body.id}/verify`, {}).expect(409);
    // A lista de A não vê os domínios de B.
    const list = await tget(HOST_A, cookie, '/domains').expect(200);
    expect(list.body).toHaveLength(1);
    expect(list.body[0].verified).toBe(false);
  });

  it('Traefik recebe só domínios verificados, com token', async () => {
    await http.get('/api/v1/internal/traefik').expect(404);
    await http
      .get('/api/v1/internal/traefik')
      .set('Authorization', 'Bearer errado-errado-errado-errado')
      .expect(404);
    // Traefik 2.x não envia cabeçalhos ao provider HTTP: o token também vale na URL.
    await http.get('/api/v1/internal/traefik?token=errado-errado-errado-errado').expect(404);
    await http.get(`/api/v1/internal/traefik?token=${TRAEFIK_TOKEN}`).expect(200);
    const r = await http
      .get('/api/v1/internal/traefik')
      .set('Authorization', `Bearer ${TRAEFIK_TOKEN}`)
      .expect(200);
    // Só os domínios deste arquivo: outro arquivo de teste pode ter deixado um verificado no banco.
    const routers = (
      Object.values(r.body.http.routers) as { rule: string; service: string; tls: object }[]
    ).filter((x) => x.rule.includes('.pf-'));
    expect(routers).toHaveLength(2);
    expect(routers.map((x) => x.rule)).toEqual([
      'Host(`pedidos.pf-b.com.br`) && PathPrefix(`/api`)',
      'Host(`pedidos.pf-b.com.br`)',
    ]);
    expect(routers[0]).toMatchObject({
      service: 'comandou-api@swarm',
      tls: { certResolver: 'letsencrypt-http' },
    });
  });

  it('remover tira o domínio do ar; o painel também remove', async () => {
    const { cookie } = await tenantLogin(HOST_B, 'admin@pf-b.test');
    await tsend(HOST_B, cookie, 'post', `/domains/${domainId}/remove`, {}).expect(201);
    await http.get('/api/v1/tenant').set('Host', 'pedidos.pf-b.com.br').expect(404);
    const r = await http
      .get('/api/v1/internal/traefik')
      .set('Authorization', `Bearer ${TRAEFIK_TOKEN}`)
      .expect(200);
    const left = Object.values(r.body.http.routers) as { rule: string }[];
    expect(left.filter((x) => x.rule.includes('.pf-'))).toHaveLength(0);

    const a = await tenantLogin(HOST_A, 'admin@pf-a.test');
    const [d] = (await tget(HOST_A, a.cookie, '/domains').expect(200)).body;
    await psend('post', `/tenants/${fx.tenantA}/domains/${d.id}/remove`, {}).expect(200);
    expect((await tget(HOST_A, a.cookie, '/domains').expect(200)).body).toHaveLength(0);
  });
});

describe('Monitoramento e visão geral', () => {
  it('métricas Prometheus só com token, sem restaurante nos rótulos', async () => {
    await http.get('/api/v1/metrics').expect(404);
    const r = await http
      .get('/api/v1/metrics')
      .set('Authorization', `Bearer ${METRICS_TOKEN}`)
      .expect(200);
    expect(r.text).toContain('comandou_http_request_duration_seconds');
    expect(r.text).toContain('comandou_db_pool_connections');
    expect(r.text).toContain('route="/api/v1/products"');
    expect(r.text).not.toContain('pf-a');
  });

  it('métrica do último backup bom (alertas de backup atrasado)', async () => {
    await ownerQuery(
      `INSERT INTO backup_runs (kind, status, finished_at) VALUES ('backup', 'ok', '2026-01-02T03:04:05Z')`,
    );
    const r = await http
      .get('/api/v1/metrics')
      .set('Authorization', `Bearer ${METRICS_TOKEN}`)
      .expect(200);
    const line = (kind: string) =>
      r.text
        .split('\n')
        .find((l) =>
          l.startsWith(`comandou_backup_last_success_timestamp_seconds{kind="${kind}"}`),
        );
    expect(Number(line('backup')?.split(' ')[1])).toBeGreaterThanOrEqual(
      Date.parse('2026-01-02T03:04:05Z') / 1000,
    );
    expect(line('restore_test')).toBeDefined();
  });

  it('readiness mostra banco e Redis', async () => {
    const r = await http.get('/api/v1/health/ready').expect(200);
    expect(r.body.checks.database).toBe('ok');
    expect(['ok', 'disabled']).toContain(r.body.checks.redis);
  });

  it('visão geral, lista de restaurantes, backups e auditoria', async () => {
    // Testes de restauração de outros arquivos (rodam fora do root) não contam aqui.
    await ownerQuery(`DELETE FROM backup_runs WHERE kind = 'restore_test'`);
    await ownerQuery(
      `INSERT INTO backup_runs (kind, status, finished_at, object_key, size_bytes)
       VALUES ('backup', 'ok', now(), 'comandou/2026/10/x.dump.age', 1234)`,
    );
    const o = await pget('/overview').expect(200);
    expect(o.body.health.database).toBe('ok');
    expect(o.body.tenants.provisioned).toBeGreaterThanOrEqual(3);
    expect(o.body.backups.backup.lastOkAt).toBeTruthy();
    expect(o.body.backups.restoreTest.last).toBeNull();
    // Negócio, atendimento e uso: o pedido do pf-a conta, valores em texto decimal.
    expect(o.body.business).toMatchObject({ mrr: expect.stringMatching(/^\d+\.\d{2}$/) });
    expect(o.body.business.paying).toBeGreaterThanOrEqual(1);
    expect(o.body.support).toMatchObject({ chatsWaiting: expect.any(Number) });
    expect(o.body.usage.ordersMonth).toBeGreaterThanOrEqual(1);
    expect(o.body.usage.unreadable).toEqual([]);
    // A demonstração (assinatura "Demonstração: …") não é cliente: sai da receita e do uso.
    const [pfA] = await ownerQuery<{ id: string }>(`SELECT id FROM tenants WHERE slug = 'pf-a'`);
    await ownerQuery(
      `UPDATE subscriptions SET notes = 'Demonstração: teste' WHERE tenant_id = $1
                       AND status <> 'cancelled'`,
      [pfA!.id],
    );
    try {
      const d = (await pget('/overview').expect(200)).body;
      expect(d.business.demo).toBe(1);
      expect(d.business.paying).toBe(o.body.business.paying - 1);
      expect(Number(d.business.mrr)).toBeCloseTo(Number(o.body.business.mrr) - 99.9, 2);
      expect(d.usage.ordersMonth).toBe(o.body.usage.ordersMonth - 1);
      expect(d.subscriptions.active ?? 0).toBe((o.body.subscriptions.active ?? 0) - 1);
    } finally {
      await ownerQuery(
        `UPDATE subscriptions SET notes = NULL WHERE tenant_id = $1
                         AND status <> 'cancelled'`,
        [pfA!.id],
      );
    }
    const l = await pget('/tenants?search=pf-').expect(200);
    const a = l.body.find((t: { slug: string }) => t.slug === 'pf-a');
    expect(a).toMatchObject({ planName: 'Plano pf-completo', subscriptionStatus: 'active' });
    expect(a.ordersMonth).toBe(1);
    expect((await pget('/backups').expect(200)).body[0].objectKey).toContain('.dump.age');
    const audit = (await pget('/audit').expect(200)).body as { action: string }[];
    expect(audit.map((x) => x.action)).toEqual(
      expect.arrayContaining([
        'platform.login',
        'platform.plan_created',
        'platform.tenant_created',
      ]),
    );
  });
});

describe('Status dos sites', () => {
  it('cada restaurante: site pelo endereço público, banco e backup; suspenso não é testado', async () => {
    // A rede é trocada por uma chamada direta à API com o Host do restaurante (mesmo caminho).
    const probed: string[] = [];
    app.get(PlatformSitesService).probeSite = async (host: string) => {
      probed.push(host);
      const t0 = Date.now();
      const r = await http.get('/api/v1/health/site').set('Host', host);
      return r.status === 200
        ? { ok: true, http: 200, ms: Date.now() - t0 }
        : { ok: false, http: r.status, ms: Date.now() - t0, error: `respondeu ${r.status}` };
    };
    // A rota pública de teste do site: só no host de um restaurante, sem detalhes.
    expect((await http.get('/api/v1/health/site').set('Host', HOST_A).expect(200)).body).toEqual({
      status: 'ok',
    });
    await http.get('/api/v1/health/site').set('Host', 'nada.comandou.test').expect(404);
    await http.get('/api/v1/platform/sites').set('Host', HOST_A).expect(404);
    await http.get('/api/v1/platform/sites').set('Host', ADMIN_HOST).expect(401);

    await psend('post', `/tenants/${fx.tenantB}/status`, {
      status: 'suspended',
      reason: 'Teste do status',
    }).expect(200);
    try {
      const r = (await pget('/sites?fresh=1').expect(200)).body;
      expect(r.baseDomain).toBe('comandou.test');
      const a = r.sites.find((x: { slug: string }) => x.slug === 'pf-a');
      const b = r.sites.find((x: { slug: string }) => x.slug === 'pf-b');
      expect(a).toMatchObject({
        host: HOST_A,
        state: expect.stringMatching(/^(online|attention)$/),
        web: { ok: true, http: 200 },
        database: { check: { ok: true } },
      });
      expect(a.issues.filter((i: string) => /^(Site|Banco):/.test(i))).toEqual([]);
      expect(b).toMatchObject({ state: 'suspended', web: null });
      expect(probed).toContain(HOST_A);
      expect(probed).not.toContain(HOST_B);
    } finally {
      await psend('post', `/tenants/${fx.tenantB}/status`, {
        status: 'provisioned',
        reason: 'Fim do teste',
      }).expect(200);
    }
    // Sem "fresh", a rodada recente é reaproveitada (várias abas não refazem tudo).
    const before = probed.length;
    await pget('/sites').expect(200);
    expect(probed.length).toBe(before);
  });

  it('um restaurante só (aba Servidor e backups): site, banco, servidor e versão; sem destino, nada de backup', async () => {
    await http.get(`/api/v1/platform/sites/${fx.tenantA}`).set('Host', HOST_A).expect(404);
    await http.get(`/api/v1/platform/sites/${fx.tenantA}`).set('Host', ADMIN_HOST).expect(401);
    await pget('/sites/nao-e-uuid').expect(400);
    const one = (await pget(`/sites/${fx.tenantA}`).expect(200)).body;
    expect(one).toMatchObject({
      id: fx.tenantA,
      host: HOST_A,
      web: { ok: true },
      database: { check: { ok: true }, server: expect.any(String) },
      version: { behind: false, upgradable: false },
      backup: expect.objectContaining({ testStatus: null }),
    });
    expect(one).not.toHaveProperty('sites');

    // Antes de configurar o Backblaze: lista vazia e o pedido é recusado com o motivo.
    await http
      .get(`/api/v1/platform/tenants/${fx.tenantA}/backups`)
      .set('Host', HOST_A)
      .expect(404);
    const b = (await pget(`/tenants/${fx.tenantA}/backups`).expect(200)).body;
    expect(b).toMatchObject({
      dedicated: false,
      destination: null,
      pending: { backup: null, restoreTest: null },
    });
    const no = await psend('post', `/tenants/${fx.tenantA}/backups/run`, { kind: 'backup' }).expect(
      422,
    );
    expect(no.body.message).toMatch(/Sem destino/);
  });
});

describe('Controle do restaurante e acesso de suporte', () => {
  const exchange = (host: string, token: string) =>
    http.post('/api/v1/auth/support').set('Host', host).set(CSRF).send({ token });

  it('equipe com último uso e restaurantes extras de cada pessoa', async () => {
    const team = (await pget(`/tenants/${fx.tenantA}/team`).expect(200)).body as {
      email: string;
      role: string;
      otherTenants: number;
    }[];
    expect(team.map((m) => m.email)).toEqual(
      expect.arrayContaining(['admin@pf-a.test', 'garcom@pf-a.test']),
    );
    expect(team[0]!.role).toBe('owner');
    expect(team[0]).toHaveProperty('lastSeenAt');
  });

  it('ícone do restaurante: o favicon (senão o logo) da Loja online, só o atual e com sessão', async () => {
    const png = (n: number) =>
      Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(n, n)]);
    const media = async (bytes: Buffer) =>
      (
        await ownerQuery<{ id: string }>(
          `INSERT INTO media (tenant_id, content_type, bytes, size) VALUES ($1, 'image/png', $2, $3)
           RETURNING id`,
          [fx.tenantA, bytes, bytes.length],
        )
      )[0]!.id;
    const logo = await media(png(10));
    const favicon = await media(png(20));
    const other = await media(png(30));
    const set = (cols: { logo: string | null; favicon: string | null }) =>
      ownerQuery(
        `INSERT INTO tenant_store_settings (tenant_id, logo_image_id, favicon_image_id)
         VALUES ($1, $2, $3)
         ON CONFLICT (tenant_id) DO UPDATE
           SET logo_image_id = EXCLUDED.logo_image_id, favicon_image_id = EXCLUDED.favicon_image_id`,
        [fx.tenantA, cols.logo, cols.favicon],
      );
    const listed = async () =>
      ((await pget('/tenants?search=pf-').expect(200)).body as { id: string; iconUrl: string }[])
        .filter((t) => t.id === fx.tenantA || t.id === fx.tenantB)
        .map((t) => [t.id, t.iconUrl]);

    await set({ logo, favicon: null });
    const url = (id: string) => `/api/v1/platform/tenants/${fx.tenantA}/icon/${id}`;
    expect((await pget(`/tenants/${fx.tenantA}`).expect(200)).body.iconUrl).toBe(url(logo));
    expect((await pget(`/tenants/${fx.tenantB}`).expect(200)).body.iconUrl).toBeNull();

    // Trocou o ícone: o endereço muda (o detalhe lê na hora).
    await set({ logo, favicon });
    expect((await pget(`/tenants/${fx.tenantA}`).expect(200)).body.iconUrl).toBe(url(favicon));
    expect(await listed()).toEqual(
      expect.arrayContaining([
        [fx.tenantA, expect.stringMatching(/\/icon\//)],
        [fx.tenantB, null],
      ]),
    );

    const img = await http.get(url(favicon)).set('Host', ADMIN_HOST).set('Cookie', adminCookie);
    expect(img.status).toBe(200);
    expect(img.headers['content-type']).toBe('image/png');
    expect(img.headers['cache-control']).toContain('immutable');
    expect(Buffer.compare(img.body as Buffer, png(20))).toBe(0);
    // O logo também vale; outra foto do restaurante, nem a do outro restaurante, não.
    await http.get(url(logo)).set('Host', ADMIN_HOST).set('Cookie', adminCookie).expect(200);
    await http.get(url(other)).set('Host', ADMIN_HOST).set('Cookie', adminCookie).expect(404);
    await http
      .get(`/api/v1/platform/tenants/${fx.tenantB}/icon/${favicon}`)
      .set('Host', ADMIN_HOST)
      .set('Cookie', adminCookie)
      .expect(404);
    // Sem sessão do painel, nem fora de admin.<base>.
    await http.get(url(favicon)).set('Host', ADMIN_HOST).expect(401);
    expect((await http.get(url(favicon)).set('Host', HOST_A)).status).not.toBe(200);
    await set({ logo: null, favicon: null });
  });

  it('consumo e operação: números agregados de cada restaurante, sem misturar com o outro', async () => {
    const a = (await pget(`/tenants/${fx.tenantA}/insights`).expect(200)).body;
    const b = (await pget(`/tenants/${fx.tenantB}/insights`).expect(200)).body;
    expect(a.footprint.rows).toBeGreaterThan(0);
    expect(a.footprint.bytes).toBeGreaterThan(0);
    expect(a.footprint.tables.some((t: { table: string }) => t.table === 'orders')).toBe(true);
    expect(a.operation.orders.allTime).toBeGreaterThanOrEqual(1);
    expect(a.operation.byChannel[0].key).toBe('counter');
    expect(b.operation.orders.allTime).toBe(0);
    expect(b.footprint.tables.some((t: { table: string }) => t.table === 'orders')).toBe(false);
    // Nenhum dado de cliente final volta.
    expect(JSON.stringify(a)).not.toMatch(/customer|phone|address/i);

    const c = (await pget('/consumption').expect(200)).body as {
      databaseBytes: number;
      tenants: { id: string; bytes: number }[];
    };
    expect(c.databaseBytes).toBeGreaterThan(0);
    const bytes = c.tenants.map((t) => t.bytes);
    expect(bytes).toEqual([...bytes].sort((x, y) => y - x));
    // O ranking e o detalhe medem a mesma coisa (pode variar um pouco: a auditoria cresce entre as chamadas).
    expect(c.tenants.find((t) => t.id === fx.tenantA)!.bytes).toBeGreaterThanOrEqual(
      a.footprint.bytes,
    );
    await pget(`/tenants/${crypto.randomUUID()}/insights`).expect(404);
  });

  it('link de suporte: uso único, só no restaurante dele, sessão marcada e auditada', async () => {
    const r = await psend('post', `/tenants/${fx.tenantA}/access`, {}).expect(200);
    expect(r.body).toMatchObject({ slug: 'pf-a', user: { email: 'admin@pf-a.test' } });
    const token = r.body.token as string;

    // Em outro restaurante o token não vale (e não é gasto).
    await exchange(HOST_B, token).expect(401);
    const ok = await exchange(HOST_A, token).expect(200);
    const raw = (ok.headers['set-cookie'] as unknown as string[]).find((c) =>
      c.startsWith('cm_sid='),
    )!;
    const me = await tget(HOST_A, raw.split(';')[0]!, '/auth/me').expect(200);
    expect(me.body.user.email).toBe('admin@pf-a.test');
    expect(me.body.support).toEqual({ adminName: 'Raiz', adminHost: 'admin.comandou.test' });
    // Sessão de suporte dura no máximo 2 horas.
    expect(new Date(ok.body.expiresAt).getTime() - Date.now()).toBeLessThanOrEqual(2 * 3600_000);
    // Nada que dure depois do suporte: senha, PIN, e-mail de entrada, gente nova, administrador.
    const sup = raw.split(';')[0]!;
    const blocked = async (r: Promise<{ status: number; body: { code?: string } }>) => {
      const res = await r;
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('support_blocked');
    };
    await blocked(tsend(HOST_A, sup, 'post', '/auth/password', { next: 'senha-do-suporte-1' }));
    await blocked(
      tsend(HOST_A, sup, 'post', '/users', {
        email: 'novo-dono@pf-a.test',
        name: 'Dono Novo',
        password: 'senha-do-suporte-1',
        role: 'owner',
      }),
    );
    await blocked(tsend(HOST_A, sup, 'post', '/users', { name: 'Garçom Novo', role: 'waiter' }));
    await blocked(
      tsend(HOST_A, sup, 'patch', '/account/me', {
        name: 'Admin',
        email: 'outro@pf-a.test',
        currentPassword: PASSWORD,
      }),
    );

    await exchange(HOST_A, token).expect(401); // uso único
    const [log] = await ownerQuery<{ n: number }>(
      `SELECT count(*)::int n FROM audit_log WHERE tenant_id = $1 AND action = 'auth.support_login'`,
      [fx.tenantA],
    );
    expect(log!.n).toBe(1);
    const audit = (await pget(`/audit?tenantId=${fx.tenantA}`).expect(200)).body as {
      action: string;
    }[];
    expect(audit.map((x) => x.action)).toContain('platform.tenant.support_access');
  });

  it('link vencido não abre; membro escolhido precisa ser do restaurante', async () => {
    const r = await psend('post', `/tenants/${fx.tenantA}/access`, {}).expect(200);
    await ownerQuery(
      `UPDATE support_access_tokens SET expires_at = now() - interval '1 second' WHERE used_at IS NULL`,
    );
    await exchange(HOST_A, r.body.token).expect(401);
    const [b] = await ownerQuery<{ id: string }>(`SELECT id FROM users WHERE email = $1`, [
      'admin@pf-b.test',
    ]);
    await psend('post', `/tenants/${fx.tenantA}/access`, { userId: b!.id }).expect(422);
    // Sem sessão do painel, nada.
    await psend('post', `/tenants/${fx.tenantA}/access`, {}, '').expect(401);
  });

  it('encerrar sessões derruba quem está logado', async () => {
    const { cookie } = await tenantLogin(HOST_A, 'garcom@pf-a.test');
    await tget(HOST_A, cookie, '/auth/me').expect(200);
    const r = await psend('post', `/tenants/${fx.tenantA}/sessions/revoke`, {}).expect(200);
    expect(r.body.revoked).toBeGreaterThanOrEqual(1);
    await tget(HOST_A, cookie, '/auth/me').expect(401);
  });

  it('redefinir senha: a nova vale, a antiga não, sessões encerradas', async () => {
    const { cookie } = await tenantLogin(HOST_A, 'garcom@pf-a.test');
    const [w] = await ownerQuery<{ id: string }>(`SELECT id FROM users WHERE email = $1`, [
      'garcom@pf-a.test',
    ]);
    await psend('post', `/tenants/${fx.tenantA}/password`, {
      userId: w!.id,
      password: 'curta',
    }).expect(400);
    await psend('post', `/tenants/${fx.tenantB}/password`, {
      userId: w!.id,
      password: 'nova-senha-123',
    }).expect(404); // não é membro do B
    await psend('post', `/tenants/${fx.tenantA}/password`, {
      userId: w!.id,
      password: 'nova-senha-123',
    }).expect(200);
    await tget(HOST_A, cookie, '/auth/me').expect(401);
    expect((await tenantLogin(HOST_A, 'garcom@pf-a.test')).res.status).toBe(401);
    expect((await tenantLogin(HOST_A, 'garcom@pf-a.test', 'nova-senha-123')).res.status).toBe(200);
    const audit = await ownerQuery<{ data: object }>(
      `SELECT data FROM platform_audit_log WHERE action = 'platform.user.password_reset'`,
    );
    expect(JSON.stringify(audit)).not.toContain('nova-senha-123');
  });

  it('renomeia o restaurante com auditoria', async () => {
    const r = await psend('put', `/tenants/${fx.tenantB}/name`, { name: 'Cantina B' }).expect(200);
    expect(r.body.name).toBe('Cantina B');
    const [log] = await ownerQuery<{ data: { to: string } }>(
      `SELECT data FROM platform_audit_log WHERE action = 'platform.tenant.renamed' ORDER BY id DESC LIMIT 1`,
    );
    expect(log!.data.to).toBe('Cantina B');
  });
});

describe('Limpar cache do restaurante', () => {
  const connect = async (host: string, cookie: string) => {
    const srv = app.getHttpServer() as Server;
    if (!srv.listening) await new Promise<void>((r) => srv.listen(0, '127.0.0.1', () => r()));
    const { port } = srv.address() as AddressInfo;
    return new Promise<{ s: Socket; ready: { cacheEpoch?: string | null } }>((resolve, reject) => {
      const s = io(`http://127.0.0.1:${port}`, {
        path: '/api/ws',
        transports: ['websocket'],
        extraHeaders: { Host: host, Cookie: cookie },
        reconnection: false,
        timeout: 3000,
      });
      s.on('ready', (ready) => resolve({ s, ready }));
      s.on('connect_error', (e) => reject(e));
    });
  };

  it('manda toda tela aberta limpar e recarregar, guarda a data e fica no Histórico', async () => {
    const { cookie } = await tenantLogin(HOST_A, 'admin@pf-a.test');
    const first = await connect(HOST_A, cookie);
    const got: { type: string; at?: string }[] = [];
    first.s.on('event', (e) => got.push(e));
    try {
      // Sem sessão do painel, nada; restaurante que não existe, 404.
      await psend('post', `/tenants/${fx.tenantA}/cache/clear`, {}, '').expect(401);
      await psend('post', `/tenants/${randomUUID()}/cache/clear`, {}).expect(404);
      const r = await psend('post', `/tenants/${fx.tenantA}/cache/clear`, {}).expect(200);
      expect(r.body.screens).toBeGreaterThanOrEqual(1);
      await expect.poll(() => got.find((e) => e.type === 'cache.clear')?.at).toBe(r.body.clearedAt);
      // O aparelho que conectar depois fica sabendo da limpeza (estava fechado na hora).
      const later = await connect(HOST_A, cookie);
      expect(later.ready.cacheEpoch).toBe(r.body.clearedAt);
      later.s.close();
      const [log] = await ownerQuery<{ n: number }>(
        `SELECT count(*)::int AS n FROM platform_audit_log
          WHERE action = 'platform.tenant.cache_cleared' AND tenant_id = $1`,
        [fx.tenantA],
      );
      expect(log!.n).toBe(1);
      // Nada de cache no outro restaurante.
      const [b] = await ownerQuery<{ at: Date | null }>(
        `SELECT cache_cleared_at AS at FROM tenants WHERE id = $1`,
        [fx.tenantB],
      );
      expect(b!.at).toBeNull();
    } finally {
      first.s.close();
    }
  });
});

describe('Cozinha pelo Super Admin', () => {
  it('cadastra cozinhas com cor e tipos de pedido e decide o que a tela mostra', async () => {
    const base = (await pget(`/tenants/${fx.tenantA}/kitchen`).expect(200)).body;
    expect(base.display.timer).toBe(true);
    const body = {
      name: 'Chapa',
      channels: ['delivery', 'counter'],
      warnAfterMin: 8,
      lateAfterMin: 15,
      color: '#2563eb',
      active: true,
      position: 0,
    };
    await psend('post', `/tenants/${fx.tenantA}/kitchen/sectors`, {
      ...body,
      color: 'azul',
    }).expect(400);
    const created = (
      await psend('post', `/tenants/${fx.tenantA}/kitchen/sectors`, body).expect(201)
    ).body;
    const chapa = created.kitchens.find((k: { name: string }) => k.name === 'Chapa');
    expect(chapa).toMatchObject({ color: '#2563eb', channels: ['delivery', 'counter'] });
    await psend('post', `/tenants/${fx.tenantA}/kitchen/sectors`, {
      ...body,
      name: 'chapa',
    }).expect(409);
    await psend('put', `/tenants/${fx.tenantA}/kitchen/sectors/${chapa.id}`, {
      ...body,
      name: 'Chapa quente',
    }).expect(200);
    await psend('put', `/tenants/${fx.tenantA}/kitchen/display`, { photos: false }).expect(200);
    await psend('put', `/tenants/${fx.tenantA}/kitchen/display`, { hack: true }).expect(400);
    const after = (await pget(`/tenants/${fx.tenantA}/kitchen`).expect(200)).body;
    expect(after.display).toMatchObject({ photos: false, timer: true });

    // A tela da cozinha do restaurante lê o que o Super Admin decidiu; o B não vê nada do A.
    const { cookie } = await tenantLogin(HOST_A, 'admin@pf-a.test');
    const cfg = (await tget(HOST_A, cookie, '/kitchen/config').expect(200)).body;
    expect(cfg.display.photos).toBe(false);
    expect(cfg.kitchens.map((k: { name: string }) => k.name)).toContain('Chapa quente');
    expect(cfg.hasPrinter).toBe(false);
    const b = (await pget(`/tenants/${fx.tenantB}/kitchen`).expect(200)).body;
    expect(b.kitchens.some((k: { name: string }) => k.name === 'Chapa quente')).toBe(false);
    expect(b.display.photos).toBe(true);
    const [log] = await ownerQuery<{ action: string }>(
      `SELECT action FROM platform_audit_log WHERE action LIKE 'platform.tenant.kitchen%' ORDER BY id DESC LIMIT 1`,
    );
    expect(log!.action).toBe('platform.tenant.kitchen_display');
  });
});

describe('Servidor (agente)', () => {
  it('situação e espaço do Docker pelo agente; sem sessão do painel, 401', async () => {
    await pget('/server', '').expect(401);
    const r = await pget('/server').expect(200);
    expect(r.body).toMatchObject({ enabled: true, host: { hostname: 'vm-teste' } });
    expect((await pget('/server/disk').expect(200)).body.images.count).toBe(3);
  });

  it('limpeza só com alvos conhecidos, auditada', async () => {
    await psend('post', '/server/cleanup', { targets: ['volumes'] }).expect(400);
    await psend('post', '/server/cleanup', { targets: [] }).expect(400);
    const r = await psend('post', '/server/cleanup', {
      targets: ['containers', 'build-cache'],
    }).expect(200);
    expect(r.body.results).toHaveLength(2);
    expect(agentCalls).toContain('cleanup:containers,build-cache');
    const audit = (await pget('/audit').expect(200)).body as { action: string }[];
    expect(audit.map((a) => a.action)).toContain('platform.server.cleanup');
  });

  it('reinicia serviço e lê logs; nome inválido é recusado', async () => {
    await psend('post', '/server/services/comandou_api/restart', {}).expect(200);
    expect(agentCalls).toContain('restart:comandou_api');
    await psend('post', `/server/services/${encodeURIComponent('../x')}/restart`, {}).expect(400);
    const l = await pget('/server/services/comandou_api/logs?tail=50').expect(200);
    expect(l.body.text).toBe('linhas 50');
  });

  it('atualizar o sistema: mostra a última versão, só aceita vX.Y.Z e fica na auditoria', async () => {
    const info = (await pget('/server/update').expect(200)).body;
    expect(info.latest).toMatchObject({ version: 'v0.11.0' });
    for (const version of ['latest', 'v1.2.3-x', '../../x'])
      await psend('post', '/server/update', { version }).expect(400);
    await psend('post', '/server/update', { version: 'v9.9.9' }).expect(502);
    const r = await psend('post', '/server/update', { version: 'v0.11.0' }).expect(202);
    expect(r.body.job.status).toBe('running');
    expect(agentCalls).toContain('update:v0.11.0');
    const audit = (await pget('/audit').expect(200)).body as { action: string }[];
    expect(audit.map((a) => a.action)).toContain('platform.server.system_update_started');
  });

  it('VM: ações da lista, reiniciar só digitando REINICIAR, tudo auditado', async () => {
    const vm = (await pget('/server/vm').expect(200)).body;
    expect(vm).toMatchObject({
      enabled: true,
      installed: true,
      info: { os: { name: 'Ubuntu 24.04' } },
    });
    await psend('post', '/server/vm/actions', { action: 'rm -rf /' }).expect(400);
    await psend('post', '/server/vm/actions', { action: 'clean' }).expect(400);
    await psend('post', '/server/vm/actions', { action: 'clean', targets: ['tudo'] }).expect(400);
    await psend('post', '/server/vm/actions', { action: 'reboot' }).expect(400);
    await psend('post', '/server/vm/actions', { action: 'reboot', confirm: 'sim' }).expect(400);
    await psend('post', '/server/vm/actions', { action: 'clean', targets: ['apt', 'ram'] }).expect(
      202,
    );
    expect(agentCalls).toContain('vm:clean:apt,ram');
    await psend('post', '/server/vm/actions', { action: 'reboot', confirm: 'REINICIAR' }).expect(
      202,
    );
    expect(agentCalls).toContain('vm:reboot:');
    expect((await pget('/server/vm/jobs/m1abcdef-00').expect(200)).body.log).toBe('ok');
    await pget('/server/vm/jobs/..%2Fx').expect(400);
    expect((await pget('/server/components?fresh=1').expect(200)).body.fresh).toBe(true);
    await psend('post', '/server/components/comandou_postgres/update', {}).expect(202);
    expect(agentCalls).toContain('component:comandou_postgres');
    const audit = (await pget('/audit').expect(200)).body as { action: string }[];
    const actions = audit.map((a) => a.action);
    expect(actions).toEqual(
      expect.arrayContaining([
        'platform.server.vm_clean',
        'platform.server.vm_reboot',
        'platform.server.component_updated',
      ]),
    );
  });

  it('agente recusa token errado', async () => {
    const port = (agentSrv.address() as AddressInfo).port;
    const res = await fetch(`http://127.0.0.1:${port}/v1/status`, {
      headers: { Authorization: 'Bearer token-errado-0123456789abcdef' },
    });
    expect(res.status).toBe(401);
    expect((await fetch(`http://127.0.0.1:${port}/healthz`)).status).toBe(200);
  });
});

describe('Backup no Backblaze B2 (painel)', () => {
  const B2 = {
    keyId: '004a1b2c3d4e5f0000000001',
    secret: 'K004segredoDaApplicationKey',
    bucket: 'comandou-bk',
  };
  let s3: FakeS3;
  const form = (over: Record<string, unknown> = {}) => ({
    enabled: true,
    endpoint: s3.url,
    region: 'us-west-004',
    bucket: B2.bucket,
    prefix: 'comandou',
    keyId: B2.keyId,
    applicationKey: B2.secret,
    runAt: '03:00',
    retentionDays: 30,
    restoreTestWeekday: 7,
    ...over,
  });
  beforeAll(async () => {
    s3 = await startFakeS3({ keyId: B2.keyId, secret: B2.secret, bucket: B2.bucket });
  });
  afterAll(() => s3?.close());

  it('começa desligado; ligar sem chave é recusado', async () => {
    const r = await pget('/backups/settings').expect(200);
    expect(r.body).toMatchObject({ enabled: false, configured: false, hasApplicationKey: false });
    expect(r.body.worker.alive).toBe(false);
    await psend('put', '/backups/settings', form({ applicationKey: '' })).expect(422);
    await psend('put', '/backups/settings', form({ runAt: '25:00' })).expect(400);
  });

  it('testa o bucket com os dados do formulário (chave errada explica o motivo)', async () => {
    const ok = await psend('post', '/backups/test', form()).expect(200);
    expect(ok.body.ok).toBe(true);
    expect(ok.body.canDelete).toBe(true);
    expect(s3.objects.size).toBe(0); // o arquivo de teste foi apagado
    const bad = await psend('post', '/backups/test', form({ applicationKey: 'errada' })).expect(
      200,
    );
    expect(bad.body.ok).toBe(false);
    expect(JSON.stringify(bad.body)).toMatch(/Chave recusada/);
  });

  it('salva com a applicationKey cifrada; nunca devolve nem audita a chave', async () => {
    const r = await psend('put', '/backups/settings', form()).expect(200);
    expect(r.body).toMatchObject({ enabled: true, configured: true, hasApplicationKey: true });
    expect(JSON.stringify(r.body)).not.toContain(B2.secret);
    const [row] = await ownerQuery<{ secret_enc: Buffer }>(
      `SELECT secret_enc FROM platform_backup_settings`,
    );
    expect(row.secret_enc.includes(Buffer.from(B2.secret))).toBe(false);
    const audit = await ownerQuery<{ data: unknown }>(
      `SELECT data FROM platform_audit_log WHERE action = 'platform.backup_settings_updated'`,
    );
    expect(audit).toHaveLength(1);
    expect(JSON.stringify(audit)).not.toContain(B2.secret);

    // Campo da chave vazio = mantém a salva (o teste usa a salva).
    const keep = await psend(
      'put',
      '/backups/settings',
      form({ applicationKey: '', retentionDays: 60 }),
    );
    expect(keep.status).toBe(200);
    expect(keep.body).toMatchObject({ hasApplicationKey: true, retentionDays: 60 });
    expect((await psend('post', '/backups/test', form({ applicationKey: '' }))).body.ok).toBe(true);
  });

  it('"fazer agora" fica pedido para o serviço de backup, com auditoria', async () => {
    const r = await psend('post', '/backups/run', { kind: 'backup' }).expect(202);
    expect(r.body.backupRequestedAt).toBeTruthy();
    await psend('post', '/backups/run', { kind: 'restore_test' }).expect(202);
    await psend('post', '/backups/run', { kind: 'apagar' }).expect(400);
    await ownerQuery(`UPDATE platform_backup_settings SET worker_seen_at = now()`);
    expect((await pget('/backups/settings').expect(200)).body.worker.alive).toBe(true);
  });

  it('backup e teste só de um restaurante: pedido único por tipo, auditado, e o teste aparece no arquivo', async () => {
    // Restaurante no banco central: os backups dele são os do banco central.
    const [run] = await ownerQuery<{ id: string }>(
      `INSERT INTO backup_runs (kind, status, started_at, finished_at, object_key, size_bytes, details)
       VALUES ('backup', 'ok', now() - interval '2 hours', now() - interval '2 hours',
               'plataforma/teste-0350.dump.enc', 4096, '{"trigger":"agendado","destination":"b2"}')
       RETURNING id::text AS id`,
    );
    await ownerQuery(
      `INSERT INTO backup_runs (kind, status, started_at, finished_at, object_key)
       VALUES ('restore_test', 'ok', now() - interval '1 hour', now() - interval '1 hour',
               'plataforma/teste-0350.dump.enc')`,
    );
    try {
      const before = (await pget(`/tenants/${fx.tenantA}/backups`).expect(200)).body;
      expect(before.destination).toBe('b2');
      const mine = before.runs.find((r: { id: string }) => r.id === run!.id);
      expect(mine).toMatchObject({
        status: 'ok',
        sizeBytes: '4096',
        trigger: 'agendado',
        final: false,
        reason: null,
        test: { status: 'ok' },
      });
      // Backup de segurança de antes de atualizar aparece com o motivo (0.354).
      const [up] = await ownerQuery<{ id: string }>(
        `INSERT INTO backup_runs (kind, status, started_at, finished_at, object_key, size_bytes, details)
         VALUES ('backup', 'ok', now() - interval '1 hour', now() - interval '1 hour',
                 'plataforma/teste-0350-up.dump.enc', 2048,
                 '{"trigger":"painel","beforeUpgrade":true,"destination":"b2"}')
         RETURNING id::text AS id`,
      );
      const after = (await pget(`/tenants/${fx.tenantA}/backups`).expect(200)).body;
      expect(after.runs.find((r: { id: string }) => r.id === up!.id)).toMatchObject({
        trigger: 'painel',
        reason: 'upgrade',
      });

      for (let i = 0; i < 2; i++)
        await psend('post', `/tenants/${fx.tenantA}/backups/run`, { kind: 'backup' }).expect(202);
      const r = await psend('post', `/tenants/${fx.tenantA}/backups/run`, {
        kind: 'restore_test',
      }).expect(202);
      expect(r.body.pending.backup).toBeTruthy();
      expect(r.body.pending.restoreTest).toBeTruthy();
      const reqs = await ownerQuery<{ kind: string }>(
        `SELECT kind FROM tenant_backup_requests WHERE restaurant_id = $1 ORDER BY kind`,
        [fx.tenantA],
      );
      expect(reqs.map((x) => x.kind)).toEqual(['backup', 'restore_test']);
      // O outro restaurante não ganhou pedido nenhum.
      expect((await pget(`/tenants/${fx.tenantB}/backups`).expect(200)).body.pending).toEqual({
        backup: null,
        restoreTest: null,
      });
      const audit = await ownerQuery<{ action: string }>(
        `SELECT action FROM platform_audit_log WHERE tenant_id = $1
            AND action IN ('tenant.backup_requested', 'tenant.restore_test_requested')`,
        [fx.tenantA],
      );
      expect(audit.map((a) => a.action).sort()).toEqual([
        'tenant.backup_requested',
        'tenant.backup_requested',
        'tenant.restore_test_requested',
      ]);
      await psend('post', `/tenants/${fx.tenantA}/backups/run`, { kind: 'apagar' }).expect(400);
      await psend('post', `/tenants/${randomUUID()}/backups/run`, { kind: 'backup' }).expect(404);
      await pget(`/tenants/${randomUUID()}/backups`).expect(404);
    } finally {
      await ownerQuery(`DELETE FROM tenant_backup_requests`);
      await ownerQuery(`DELETE FROM backup_runs WHERE object_key LIKE 'plataforma/teste-0350%'`);
    }
  });

  it('papel do painel não marca o serviço como vivo nem muda o agendamento', async () => {
    const c = new Client({ connectionString: PLATFORM_URL });
    await c.connect();
    try {
      await expect(
        c.query(`UPDATE platform_backup_settings SET worker_seen_at = now()`),
      ).rejects.toThrow(/permission denied/);
      await expect(
        c.query(`UPDATE platform_backup_settings SET last_scheduled_backup = now()`),
      ).rejects.toThrow(/permission denied/);
    } finally {
      await c.end();
    }
    const app = new Client({ connectionString: APP_URL });
    await app.connect();
    try {
      await expect(app.query(`SELECT * FROM platform_backup_settings`)).rejects.toThrow(
        /permission denied/,
      );
    } finally {
      await app.end();
    }
  });
});

describe('Credenciais (painel)', () => {
  it('mostra a situação de todas as chaves sem nenhum valor', async () => {
    const o = (await pget('/credentials').expect(200)).body;
    const ids = o.items.map((i: { id: string }) => i.id);
    expect(ids).toEqual(
      expect.arrayContaining([
        'integrations_key',
        'openrouter_clients',
        'asaas',
        'resend',
        'focus_master',
        'backblaze',
      ]),
    );
    expect(o.items.find((i: { id: string }) => i.id === 'integrations_key').configured).toBe(true);
    expect(JSON.stringify(o)).not.toContain(KEY);
    expect(JSON.stringify(o)).not.toContain(METRICS_TOKEN);
  });

  it('token master da Focus: salva cifrado, mostra só o final e pode ser apagado', async () => {
    await psend('put', '/credentials/focus-master', { token: 'curto' }).expect(400);
    const o = (
      await psend('put', '/credentials/focus-master', { token: 'focus-master-teste-9876' }).expect(
        200,
      )
    ).body;
    expect(o.focus).toMatchObject({ saved: true, last4: '9876' });
    expect(o.items.find((i: { id: string }) => i.id === 'focus_master').configured).toBe(true);
    expect(JSON.stringify(o)).not.toContain('focus-master-teste');
    const [row] = await ownerQuery<{ v: Buffer }>(
      `SELECT value_enc AS v FROM platform_credentials WHERE name = 'focus_master'`,
    );
    expect(row.v.toString()).not.toContain('focus-master-teste');
    const app = new Client({ connectionString: APP_URL });
    await app.connect();
    try {
      await expect(app.query(`SELECT * FROM platform_credentials`)).rejects.toThrow(
        /permission denied/,
      );
    } finally {
      await app.end();
    }
    const r = (await psend('post', '/credentials/focus-master/remove', {}).expect(200)).body;
    expect(r.focus.saved).toBe(false);
  });

  it('diz qual chave está em uso pelos 4 últimos caracteres, sem mostrar a chave', async () => {
    const base = {
      enabled: false,
      model: 'google/gemini-2.5-flash-lite',
      assistantName: 'Comandinho',
      defaultMonthlyTokens: 1000,
      lowBalanceUsd: 2,
    };
    await psend('put', '/ai/settings', { ...base, ownerApiKey: 'sk-or-v1-segredo-ab12' }).expect(
      200,
    );
    const o = (await pget('/credentials').expect(200)).body;
    const owner = o.items.find((i: { id: string }) => i.id === 'openrouter_owner');
    expect(owner).toMatchObject({ configured: true, last4: 'ab12' });
    expect(JSON.stringify(o)).not.toContain('segredo');
    await psend('put', '/ai/settings', { ...base, clearOwnerKey: true }).expect(200);
    const after = (await pget('/credentials').expect(200)).body;
    expect(after.items.find((i: { id: string }) => i.id === 'openrouter_owner')).toMatchObject({
      configured: false,
    });
  });
});

describe('Credenciais › Conferir todas', () => {
  it('usa cada chave salva no fornecedor e diz o que foi recusado, sem mostrar a chave', async () => {
    const base = {
      enabled: false,
      model: 'google/gemini-2.5-flash-lite',
      assistantName: 'Comandinho',
      defaultMonthlyTokens: 1000,
      lowBalanceUsd: 2,
    };
    await psend('put', '/ai/settings', { ...base, ownerApiKey: 'sk-or-v1-recusada-zz99' }).expect(
      200,
    );
    await psend('put', '/credentials/focus-master', { token: 'focus-master-conferir-1234' }).expect(
      200,
    );
    const { PlatformCredentialsService } =
      await import('../src/platform/platform-credentials.service');
    const { PlatformAiService } = await import('../src/platform/platform-ai.service');
    const { FocusClient } = await import('../src/fiscal/focus.client');
    const ai = app.get(PlatformAiService);
    const focus = app.get(FocusClient);
    const origKey = ai.checkKey.bind(ai);
    const origFocus = focus.testMaster.bind(focus);
    // A internet fica de fora: OpenRouter recusa a chave e a Focus aceita o token.
    ai.checkKey = async (kind) =>
      kind === 'owner' ? { ok: false, detail: 'OpenRouter recusou a chave (401)' } : origKey(kind);
    focus.testMaster = async () => ({ ok: true as const, companies: 2 });
    try {
      await http
        .post('/api/v1/platform/credentials/check')
        .set('Host', ADMIN_HOST)
        .set(CSRF)
        .expect(401);
      const r = (await psend('post', '/credentials/check', {}).expect(200)).body;
      const by = Object.fromEntries(
        r.results.map((x: { id: string; ok: boolean | null; detail: string }) => [x.id, x]),
      );
      expect(by.focus_master).toMatchObject({
        ok: true,
        detail: expect.stringContaining('2 empresa'),
      });
      expect(by.openrouter_owner).toMatchObject({ ok: false });
      // Só as salvas são conferidas (o Resend não tem chave neste teste).
      expect(by.resend).toBeUndefined();
      expect(JSON.stringify(r)).not.toContain('recusada-zz99');
      expect(JSON.stringify(r)).not.toContain('focus-master-conferir');
      const audit = (await pget('/audit?scope=platform').expect(200)).body as {
        action: string;
        data: { failed?: string[] };
      }[];
      const row = audit.find((x) => x.action === 'credentials.checked');
      expect(row?.data.failed).toContain('openrouter_owner');
      void PlatformCredentialsService;
    } finally {
      ai.checkKey = origKey;
      focus.testMaster = origFocus;
      await psend('put', '/ai/settings', { ...base, clearOwnerKey: true }).expect(200);
      await psend('post', '/credentials/focus-master/remove', {}).expect(200);
    }
  });

  it('aplicativo de delivery: salvar sem redigitar o segredo do webhook mantém o salvo', async () => {
    await psend('put', '/credentials/channels/rappi', {
      clientId: 'rappi-cliente',
      clientSecret: 'segredo-do-cliente-1111',
      webhookSecret: 'segredo-do-webhook-abcd',
    }).expect(200);
    // Troca só o Client Secret (o formulário não manda o segredo do webhook em branco).
    await psend('put', '/credentials/channels/rappi', {
      clientId: 'rappi-cliente',
      clientSecret: 'segredo-do-cliente-2222',
    }).expect(200);
    const { ChannelCredentials } =
      await import('../src/integrations/channels/channel-credentials.service');
    const cred = app.get(ChannelCredentials);
    cred.forget('rappi');
    expect(await cred.get('rappi')).toMatchObject({
      clientSecret: 'segredo-do-cliente-2222',
      webhookSecret: 'segredo-do-webhook-abcd',
      last4: '2222',
    });
    await psend('post', '/credentials/channels/rappi/remove', {}).expect(200);
  });

  it('Resend: chave só de envio vale; domínio do remetente não verificado é recusado', async () => {
    const { PlatformCredentialsService } =
      await import('../src/platform/platform-credentials.service');
    const svc = app.get(PlatformCredentialsService);
    const resend = (
      svc as unknown as { checkResend: () => Promise<{ ok: boolean | null; detail: string }> }
    ).checkResend.bind(svc);
    const { MailService } = await import('../src/mail/mail.service');
    const mail = app.get(MailService);
    const origRow = mail.settingsRow.bind(mail);
    const origProvider = mail.providerOf.bind(mail);
    const origFetch = svc.fetcher;
    mail.settingsRow = async () =>
      ({ provider: 'resend', from_address: 'contato@comandou.test' }) as Awaited<
        ReturnType<typeof origRow>
      >;
    mail.providerOf = () => ({ provider: 'resend', apiKey: 're_teste' });
    const reply = (status: number, body: unknown) => async () =>
      new Response(JSON.stringify(body), { status });
    try {
      svc.fetcher = reply(401, { name: 'restricted_api_key', message: 'only send' });
      expect(await resend()).toMatchObject({ ok: true });
      svc.fetcher = reply(200, { data: [{ name: 'comandou.test', status: 'verified' }] });
      expect(await resend()).toMatchObject({
        ok: true,
        detail: expect.stringContaining('verificado'),
      });
      svc.fetcher = reply(200, { data: [{ name: 'comandou.test', status: 'pending' }] });
      expect(await resend()).toMatchObject({ ok: false });
      svc.fetcher = reply(200, { data: [] });
      expect((await resend()).detail).toContain('não está cadastrado');
      svc.fetcher = reply(400, { name: 'validation_error', message: 'API key is invalid' });
      expect(await resend()).toMatchObject({
        ok: false,
        detail: expect.stringContaining('invalid'),
      });
    } finally {
      mail.settingsRow = origRow;
      mail.providerOf = origProvider;
      svc.fetcher = origFetch;
    }
  });
});

describe('Excluir restaurante pede o código do autenticador', () => {
  it('vai para a fila sem pedir o código do autenticador (0.285)', async () => {
    const { provisionTenant } = await import('../src/provisioning/provision');
    const { OWNER_URL } = await import('./env');
    const t = await provisionTenant(OWNER_URL, {
      slug: 'pf-apagar',
      name: 'Restaurante para apagar',
      adminEmail: 'admin@pf-apagar.test',
      adminName: 'Admin',
      adminPassword: PASSWORD,
    });
    const del = (b: object) => psend('post', `/tenants/${t.tenantId}/delete`, b);

    await del({ backup: false }).expect(202);
    const [gone] = await ownerQuery<{ status: string }>(
      `SELECT status FROM tenants WHERE id = $1`,
      [t.tenantId],
    );
    expect(gone!.status).toBe('deleting');
    // Roda a exclusão da fila (não deixa trabalho pendente para os outros testes).
    expect(await runQueuedDbJobs()).toEqual(['done']);
  });
});
