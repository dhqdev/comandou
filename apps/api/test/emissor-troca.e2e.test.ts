import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { Client } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/bootstrap';
import { hashPassword } from '../src/auth/password';
import { seal } from '../src/common/secret-box';
import { totpContext } from '../src/platform/platform-auth';
import { newTotpSecret, totpCode, totpStep } from '../src/platform/totp';
import { pfxDeTeste } from './emissor-apoio';
import { APP_URL, PLATFORM_URL, testEnv } from './env';
import { Fixture, ownerQuery, PASSWORD, seedTwoTenants } from './fixtures';

/**
 * Emissor do Comandou por restaurante (0.375): o restaurante deixa tudo pronto (empresa,
 * município, certificado e CSC, que entram cifrados e nunca voltam), o Super Admin configura a
 * plataforma (série, responsável técnico, CSRT) e troca o emissor de cada nota com os bloqueios
 * (nota em envio, série igual à da Focus, estado que exige CSRT), a prévia, o histórico e o
 * desfazer. Restaurante novo nasce no emissor padrão; quem já emitia nunca muda sozinho.
 */
const ADMIN_HOST = 'admin.comandou.test';
const HOST_A = 'et-a.comandou.test';
const HOST_B = 'et-b.comandou.test';
const CSRF = { 'X-Comandou-Request': '1' };
const KEY = randomBytes(32).toString('base64');
const SECRET = newTotpSecret();
// CNPJs gerados (dígitos certos, não existem na Receita).
const CNPJ = '11444777000161';
const OUTRO_CNPJ = '11222333000181';
const SENHA_CERT = 'senha-do-certificado';
const CSC = 'CSCDETESTE0123456789';
const CSRT = 'CSRTDETESTE0123456789ABC';

let app: INestApplication;
let http: ReturnType<typeof request>;
let fx: Fixture;
let admin = '';
let adminId = '';
const cookies: Record<string, string> = {};

async function login(host: string, email: string) {
  const r = await http
    .post('/api/v1/auth/login')
    .set('Host', host)
    .set(CSRF)
    .send({ email, password: PASSWORD })
    .expect(200);
  cookies[host] = (r.headers['set-cookie'] as unknown as string[])
    .find((c) => c.startsWith('cm_sid='))!
    .split(';')[0]!;
}

const rest = (host: string) => ({
  get: (url: string) => http.get(`/api/v1${url}`).set('Host', host).set('Cookie', cookies[host]!),
  send: (method: 'post' | 'put', url: string, body: object = {}) =>
    http[method](`/api/v1${url}`)
      .set('Host', host)
      .set('Cookie', cookies[host]!)
      .set(CSRF)
      .send(body),
});
const a = () => rest(HOST_A);
const b = () => rest(HOST_B);

const panel = {
  get: (url: string) =>
    http.get(`/api/v1/platform/fiscal-emitter${url}`).set('Host', ADMIN_HOST).set('Cookie', admin),
  send: (method: 'post' | 'put', url: string, body: object = {}) =>
    http[method](`/api/v1/platform/fiscal-emitter${url}`)
      .set('Host', ADMIN_HOST)
      .set('Cookie', admin)
      .set(CSRF)
      .send(body),
};

const COMPANY = {
  nome: 'Restaurante da Troca Ltda',
  nomeFantasia: 'Troca Burger',
  inscricaoEstadual: '9012345678',
  regimeTributario: 1,
  logradouro: 'Rua XV de Novembro',
  numero: '100',
  bairro: 'Centro',
  municipio: 'Curitiba',
  uf: 'PR',
  cep: '80020-310',
};

/** Como o painel tenta mudar pelo papel da aplicação (o gatilho barra). */
async function asApp(tenantId: string, sql: string) {
  const c = new Client({ connectionString: APP_URL });
  await c.connect();
  try {
    await c.query('BEGIN');
    await c.query(`SELECT set_config('app.tenant_id', $1, true)`, [tenantId]);
    await c.query(sql);
    await c.query('COMMIT');
  } catch (err) {
    await c.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    await c.end();
  }
}

beforeAll(async () => {
  fx = await seedTwoTenants('et');
  const [row] = await ownerQuery<{ id: string }>(
    `INSERT INTO platform_admins (email, name, password_hash, totp_secret_enc)
     VALUES ('emissor@plataforma.test', 'David', $1, '\\x00') RETURNING id`,
    [await hashPassword('senha-super-admin-123')],
  );
  adminId = row!.id;
  await ownerQuery(`UPDATE platform_admins SET totp_secret_enc = $2 WHERE id = $1`, [
    adminId,
    seal(KEY, SECRET, totpContext(adminId)),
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
      email: 'emissor@plataforma.test',
      password: 'senha-super-admin-123',
      code: totpCode(SECRET, totpStep()),
    })
    .expect(200);
  admin = (r.headers['set-cookie'] as unknown as string[])
    .find((c) => c.startsWith('cm_admin='))!
    .split(';')[0]!;
  await login(HOST_A, 'admin@et-a.test');
  await login(HOST_B, 'admin@et-b.test');
  // O restaurante A já emite pela Focus (conta própria, série 1).
  await a()
    .send('put', '/fiscal/settings', {
      mode: 'own',
      enabled: true,
      cnpj: CNPJ,
      tokenHomolog: 'token-da-focus-de-teste',
    })
    .expect(200);
});

afterAll(async () => {
  // A configuração da plataforma é uma linha só: volta ao padrão para os outros arquivos.
  await ownerQuery(
    `UPDATE platform_fiscal_emitter SET enabled = false, default_provider = 'focus', series = 2,
            resp_cnpj = NULL, resp_contact = NULL, resp_email = NULL, resp_phone = NULL`,
  );
  await ownerQuery(`DELETE FROM platform_fiscal_csrt`);
  await app?.close();
});

describe('emissor do Comandou por restaurante', () => {
  it('Super Admin: configuração, responsável técnico e CSRT (que nunca volta)', async () => {
    const c0 = (await panel.get('/config').expect(200)).body;
    expect(c0).toMatchObject({ enabled: false, defaultProvider: 'focus', series: 2 });
    expect(c0.csrtRequired).toContain('PR');
    expect(c0.respTecRequired).toContain('PR');

    const bad = await panel.send('put', '/config', {
      enabled: true,
      defaultProvider: 'focus',
      series: 900,
      respTec: null,
    });
    expect(bad.status).toBeGreaterThanOrEqual(400);
    expect(bad.status).toBeLessThan(500);

    const c1 = (
      await panel
        .send('put', '/config', {
          enabled: true,
          defaultProvider: 'focus',
          series: 3,
          respTec: {
            cnpj: '11.444.777/0001-61',
            contact: 'Suporte Comandou',
            email: 'fiscal@comandou.test',
            phone: '(11) 99999-0000',
          },
        })
        .expect(200)
    ).body;
    expect(c1).toMatchObject({ enabled: true, series: 3, respTecComplete: true });
    expect(c1.respTec).toMatchObject({ cnpj: CNPJ, phone: '11999990000' });

    const c2 = (await panel.send('put', '/csrt/pr', { id: '01', code: CSRT }).expect(200)).body;
    expect(c2.csrt).toEqual([expect.objectContaining({ uf: 'PR', id: '01' })]);
    expect(JSON.stringify(c2)).not.toContain(CSRT);
    const [stored] = await ownerQuery<{ enc: Buffer }>(
      `SELECT csrt_enc AS enc FROM platform_fiscal_csrt WHERE uf = 'PR'`,
    );
    expect(stored!.enc.toString('latin1')).not.toContain(CSRT);

    const audit = await ownerQuery<{ action: string; data: unknown }>(
      `SELECT action, data FROM platform_audit_log
        WHERE admin_id = $1 AND action LIKE 'fiscal_emitter.%' ORDER BY created_at`,
      [adminId],
    );
    expect(audit.map((x) => x.action)).toEqual([
      'fiscal_emitter.config_saved',
      'fiscal_emitter.csrt_saved',
    ]);
    expect(JSON.stringify(audit)).not.toContain(CSRT);

    // As rotas do painel não existem no endereço do restaurante.
    await http
      .get('/api/v1/platform/fiscal-emitter/config')
      .set('Host', HOST_A)
      .set('Cookie', cookies[HOST_A]!)
      .expect(404);
  });

  it('restaurante: empresa, município, certificado e CSC, sem nunca devolver o segredo', async () => {
    const s0 = (await a().get('/fiscal/settings').expect(200)).body;
    expect(s0.provider).toEqual({ nfce: 'focus', nfe: 'focus' });
    expect(s0.own).toMatchObject({ available: true, series: 2, certificate: false });
    expect(s0.own.missing).toContain('o certificado digital A1');
    // Cada pendência leva ao campo que resolve no sistema do restaurante.
    expect(s0.own.missingItems).toContainEqual({
      key: 'certificado',
      text: 'o certificado digital A1',
      focus: 'campo-certificado-proprio',
    });

    const s1 = (
      await a().send('put', '/fiscal/own/company', { cnpj: CNPJ, company: COMPANY }).expect(200)
    ).body;
    expect(s1.company).toMatchObject({ nome: COMPANY.nome, uf: 'PR' });

    // Código de outro estado não passa; o de Curitiba sim.
    await a().send('put', '/fiscal/own/ibge', { code: '3550308' }).expect(422);
    const s2 = (await a().send('put', '/fiscal/own/ibge', { code: '4106902' }).expect(200)).body;
    expect(s2.own.ibgeCode).toBe('4106902');

    const pfx = pfxDeTeste(CNPJ, SENHA_CERT).toString('base64');
    const wrong = await a()
      .send('put', '/fiscal/own/certificate', { base64: pfx, password: 'senha-errada' })
      .expect(422);
    expect(wrong.body.message).toMatch(/senha/);
    const other = pfxDeTeste(OUTRO_CNPJ, SENHA_CERT).toString('base64');
    const otherRes = await a()
      .send('put', '/fiscal/own/certificate', { base64: other, password: SENHA_CERT })
      .expect(422);
    expect(otherRes.body.message).toMatch(/outro CNPJ/);

    const s3 = (
      await a()
        .send('put', '/fiscal/own/certificate', { base64: pfx, password: SENHA_CERT })
        .expect(200)
    ).body;
    expect(s3.own.certificate).toBe(true);
    expect(s3.own.certificateValidUntil).toBeTruthy();
    const s4 = (
      await a()
        .send('put', '/fiscal/own/csc', { environment: 'homologacao', id: '1', code: CSC })
        .expect(200)
    ).body;
    expect(s4.own).toMatchObject({ cscHomolog: true, cscProd: false, missing: [] });

    const body = JSON.stringify(s4);
    expect(body).not.toContain(SENHA_CERT);
    expect(body).not.toContain(CSC);
    expect(body).not.toContain(pfx.slice(0, 40));
    const [row] = await ownerQuery<{ cert: Buffer; pass: Buffer }>(
      `SELECT own_cert_enc AS cert, own_cert_password_enc AS pass
         FROM tenant_fiscal_settings WHERE tenant_id = $1`,
      [fx.tenantA],
    );
    expect(row!.pass.toString('latin1')).not.toContain(SENHA_CERT);
    expect(row!.cert.toString('latin1')).not.toContain(pfx.slice(0, 40));
    const logs = await ownerQuery<{ action: string; data: unknown }>(
      `SELECT action, data FROM audit_log WHERE tenant_id = $1 AND action LIKE 'fiscal.own_%'`,
      [fx.tenantA],
    );
    expect(logs.map((x) => x.action)).toEqual(
      expect.arrayContaining([
        'fiscal.own_company_saved',
        'fiscal.own_ibge_saved',
        'fiscal.own_certificate_saved',
        'fiscal.own_csc_saved',
      ]),
    );
    const logText = JSON.stringify(logs);
    expect(logText).not.toContain(SENHA_CERT);
    expect(logText).not.toContain(CSC);
  });

  it('troca de emissor: bloqueios, prévia, histórico e desfazer', async () => {
    // A Focus deste restaurante usa a série 3: igual à do emissor do Comandou, recusa.
    await ownerQuery(
      `UPDATE tenant_fiscal_settings
          SET company = company || '{"numeracao": {"nfceSerie": 3, "nfeSerie": 1}}'::jsonb
        WHERE tenant_id = $1`,
      [fx.tenantA],
    );
    let st = (await panel.get(`/tenants/${fx.tenantA}`).expect(200)).body;
    expect(st.kinds.nfce.blockers.join(' ')).toMatch(/série 3 já é usada pela Focus/);
    const refused = await panel
      .send('post', `/tenants/${fx.tenantA}/provider`, { kind: 'nfce', provider: 'comandou' })
      .expect(409);
    expect(refused.body.message).toMatch(/série 3/);
    await ownerQuery(
      `UPDATE tenant_fiscal_settings
          SET company = company || '{"numeracao": {"nfceSerie": 1, "nfeSerie": 1}}'::jsonb
        WHERE tenant_id = $1`,
      [fx.tenantA],
    );

    // Nota sendo enviada pela Focus: a troca espera.
    const order = (
      await a()
        .send('post', '/orders', {
          channel: 'counter',
          items: [{ productId: fx.prodA, quantity: 1 }],
        })
        .expect(201)
    ).body as { id: string };
    const [doc] = await ownerQuery<{ id: string }>(
      `INSERT INTO fiscal_documents (tenant_id, order_id, kind, ref, environment, status, total,
                                     request_payload, provider)
       VALUES ($1, $2, 'nfce', $3, 'homologacao', 'processing', 25.90, '{}', 'focus') RETURNING id`,
      [fx.tenantA, order.id, `et${Date.now()}`],
    );
    st = (await panel.get(`/tenants/${fx.tenantA}`).expect(200)).body;
    expect(st.kinds.nfce.inFlight).toBe(1);
    await panel
      .send('post', `/tenants/${fx.tenantA}/provider`, { kind: 'nfce', provider: 'comandou' })
      .expect(409);
    await ownerQuery(`UPDATE fiscal_documents SET status = 'authorized' WHERE id = $1`, [doc!.id]);

    // O Paraná exige o CSRT: sem ele, recusa.
    await panel.send('post', '/csrt/PR/remove').expect(200);
    st = (await panel.get(`/tenants/${fx.tenantA}`).expect(200)).body;
    expect(st.kinds.nfce.blockers.join(' ')).toMatch(/PR exige o CSRT/);
    await panel.send('put', '/csrt/PR', { id: '01', code: CSRT }).expect(200);

    st = (await panel.get(`/tenants/${fx.tenantA}`).expect(200)).body;
    expect(st.kinds.nfce).toMatchObject({
      provider: 'focus',
      blockers: [],
      ownSeries: 3,
      ownNext: 1,
    });
    expect(st.kinds.nfce.preview).toBe(
      'As próximas NFC-e saem pelo emissor do Comandou, série 3, começando no número 1.',
    );

    const done = (
      await panel
        .send('post', `/tenants/${fx.tenantA}/provider`, { kind: 'nfce', provider: 'comandou' })
        .expect(200)
    ).body;
    expect(done).toMatchObject({ changed: true, undo: { kind: 'nfce', provider: 'focus' } });
    expect(done.kinds.nfce.provider).toBe('comandou');
    expect(done.kinds.nfe.provider).toBe('focus');
    const [cfg] = await ownerQuery<{ provider_nfce: string; own_series: number }>(
      `SELECT provider_nfce, own_series FROM tenant_fiscal_settings WHERE tenant_id = $1`,
      [fx.tenantA],
    );
    expect(cfg).toEqual({ provider_nfce: 'comandou', own_series: 3 });
    const [hist] = await ownerQuery<{ data: Record<string, unknown> }>(
      `SELECT data FROM platform_audit_log
        WHERE action = 'fiscal_emitter.provider_changed' AND tenant_id = $1
        ORDER BY created_at DESC LIMIT 1`,
      [fx.tenantA],
    );
    expect(hist!.data).toMatchObject({ kind: 'nfce', from: 'focus', to: 'comandou', series: 3 });

    // O restaurante vê; não muda o emissor nem a série, e não tira o certificado em uso.
    const s = (await a().get('/fiscal/settings').expect(200)).body;
    expect(s.provider).toEqual({ nfce: 'comandou', nfe: 'focus' });
    expect(s.own.series).toBe(3);
    await expect(
      asApp(fx.tenantA, `UPDATE tenant_fiscal_settings SET provider_nfce = 'focus'`),
    ).rejects.toThrow(/Super Admin/);
    await expect(
      asApp(fx.tenantA, `UPDATE tenant_fiscal_settings SET own_series = 7`),
    ).rejects.toThrow(/Super Admin/);
    await a().send('post', '/fiscal/own/certificate/remove').expect(409);

    // Desfazer: volta para a Focus pelo mesmo caminho.
    const back = (
      await panel
        .send('post', `/tenants/${fx.tenantA}/provider`, { kind: 'nfce', provider: 'focus' })
        .expect(200)
    ).body;
    expect(back.kinds.nfce.provider).toBe('focus');
    expect((await a().get('/fiscal/settings').expect(200)).body.provider.nfce).toBe('focus');
  });

  it('restaurante novo nasce no emissor padrão; quem já emitia não muda', async () => {
    await panel.get(`/tenants/${fx.tenantB}`).expect(200);
    await panel
      .send('post', `/tenants/${fx.tenantB}/provider`, { kind: 'nfce', provider: 'comandou' })
      .expect(409);
    await panel
      .send('put', '/config', {
        enabled: true,
        defaultProvider: 'comandou',
        series: 4,
        respTec: null,
      })
      .expect(200);
    const s = (await b().send('put', '/fiscal/settings', { cnpj: OUTRO_CNPJ }).expect(200)).body;
    expect(s.provider).toEqual({ nfce: 'comandou', nfe: 'comandou' });
    expect(s.own.series).toBe(4);
    const [hist] = await ownerQuery<{ n: number }>(
      `SELECT count(*)::int AS n FROM platform_audit_log
        WHERE action = 'fiscal_emitter.default_applied' AND tenant_id = $1`,
      [fx.tenantB],
    );
    expect(hist!.n).toBe(1);
    // Ligar a emissão pelo Comandou pede o que falta (não o token da Focus).
    const off = await b().send('put', '/fiscal/settings', { enabled: true }).expect(422);
    expect(off.body.message).toMatch(/emissor do Comandou falta/);

    // O restaurante A, que já tinha configuração, segue na Focus.
    await a().send('put', '/fiscal/settings', { autoEmitNfce: false }).expect(200);
    const sa = (await a().get('/fiscal/settings').expect(200)).body;
    expect(sa.provider).toEqual({ nfce: 'focus', nfe: 'focus' });
  });
});
