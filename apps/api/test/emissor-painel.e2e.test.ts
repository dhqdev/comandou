import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { randomBytes } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/bootstrap';
import { hashPassword } from '../src/auth/password';
import { seal } from '../src/common/secret-box';
import { EmissorDaPlataforma } from '../src/fiscal/emissor/plataforma';
import { SefazStatusService } from '../src/fiscal/emissor/sefaz-status.service';
import { SEGREDO } from '../src/fiscal/emissor/segredos';
import { totpContext } from '../src/platform/platform-auth';
import { startOfDayBrt } from '../src/platform/fiscal-panel';
import { PlatformFiscalPanelService } from '../src/platform/platform-fiscal-panel.service';
import { newTotpSecret, totpCode, totpStep } from '../src/platform/totp';
import { PlatformWaChecks } from '../src/platform-whatsapp/admin-checks.service';
import { pfxDeTeste } from './emissor-apoio';
import { PLATFORM_URL, testEnv } from './env';
import { Fixture, ownerQuery, PASSWORD, seedTwoTenants } from './fixtures';
import { fakeMail } from './mail-fake';
import { FocusSim } from '../../../tools/focus-simulada/sim.mjs';
import { SefazSim } from '../../../tools/focus-simulada/sefaz.mjs';
import { createSimServer } from '../../../tools/focus-simulada/server.mjs';

/**
 * Super Admin › Emissor fiscal (0.376): o retrato de todos os restaurantes (notas de hoje,
 * recusas, contingência, certificados), as recusas agrupadas pelo código, a consulta da SEFAZ de
 * cada estado contra a SEFAZ simulada, o aviso de certificado (e-mail e Suporte), tirar a pausa
 * do 656 e o calendário das notas técnicas (que o emissor lê). Nada cifrado sai do servidor.
 */
const ADMIN_HOST = 'admin.comandou.test';
const HOST_A = 'epn-a.comandou.test';
const HOST_B = 'epn-b.comandou.test';
const CSRF = { 'X-Comandou-Request': '1' };
const KEY = randomBytes(32).toString('base64');
const SECRET = newTotpSecret();
const CNPJ = '11444777000161';
const SENHA_CERT = 'senha-do-certificado-painel';
const CSC = 'CSC-DO-PAINEL-0123456789';
const CPF = '52998224725';

let app: INestApplication;
let http: ReturnType<typeof request>;
let fx: Fixture;
let sefaz: SefazSim;
let server: Server;
let admin = '';
let adminId = '';
let seq = 0;
let mail: Awaited<ReturnType<typeof fakeMail>>;
const cookies: Record<string, string> = {};
/** A nota em contingência (21 h atrás) cai em "hoje" só se ainda é o mesmo dia em Brasília. */
let contingencyToday = false;

interface Group {
  code: string;
  total: number;
  providers: { focus: number; comandou: number };
  tenants: { tenantId: string; n: number }[];
}
/**
 * O painel soma todos os restaurantes do banco, e outros arquivos de teste deixam notas: os
 * números daqui são medidos contra o que já havia antes das notas deste arquivo.
 */
let base: {
  comandou: { total: number; ok: number; bad: number };
  focus: { total: number; ok: number; bad: number };
  last24h: number;
  contingency: { pending: number; tenants: number };
  groups: Map<string, Group>;
  today: number;
};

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
  send: (method: 'post' | 'put' | 'patch', url: string, body: object = {}) =>
    http[method](`/api/v1${url}`)
      .set('Host', host)
      .set('Cookie', cookies[host]!)
      .set(CSRF)
      .set('Idempotency-Key', `epn-${Date.now()}-${++seq}`)
      .send(body),
});

const panel = {
  get: (url: string) =>
    http.get(`/api/v1/platform/fiscal-emitter${url}`).set('Host', ADMIN_HOST).set('Cookie', admin),
  send: (method: 'post' | 'patch', url: string, body: object = {}) =>
    http[method](`/api/v1/platform/fiscal-emitter${url}`)
      .set('Host', ADMIN_HOST)
      .set('Cookie', admin)
      .set(CSRF)
      .send(body),
};

/** Uma nota de mentira direto no banco (o painel só lê o que já aconteceu). */
async function doc(tenantId: string, orderId: string, v: Record<string, unknown>) {
  await ownerQuery(
    `INSERT INTO fiscal_documents (tenant_id, order_id, kind, ref, environment, status, total,
        request_payload, provider, sefaz_status, sefaz_message, created_at, authorized_at,
        contingency, issued_at)
     VALUES ($1, $2, 'nfce', $3, 'homologacao', $4, '10.00', '{}'::jsonb, $5, $6, $7,
             coalesce($8::timestamptz, now()), $9, $10, $11)`,
    [
      tenantId,
      orderId,
      `painel${randomBytes(6).toString('hex')}`,
      v.status,
      v.provider ?? 'comandou',
      v.code ?? null,
      v.message ?? null,
      v.createdAt ?? null,
      v.authorizedAt ?? null,
      v.contingency ?? false,
      v.issuedAt ?? null,
    ],
  );
}

beforeAll(async () => {
  sefaz = new SefazSim();
  server = createSimServer(new FocusSim({ publicUrl: 'http://localhost:4010' }), {
    sefaz,
    hangMs: 3_000,
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const simUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  fx = await seedTwoTenants('epn');
  const [row] = await ownerQuery<{ id: string }>(
    `INSERT INTO platform_admins (email, name, password_hash, totp_secret_enc)
     VALUES ('painel-fiscal@plataforma.test', 'David', $1, '\\x00') RETURNING id`,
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
      SEFAZ_SIMULADA_URL: simUrl,
      SEFAZ_TIMEOUT_MS: '1000',
      SEFAZ_STATUS_INTERVAL_SECONDS: '0',
      FISCAL_SWEEP_INTERVAL_SECONDS: '0',
    }),
    { logger: false },
  );
  await app.listen(0, '127.0.0.1');
  http = request(app.getHttpServer());
  const r = await http
    .post('/api/v1/platform/auth/login')
    .set('Host', ADMIN_HOST)
    .set(CSRF)
    .send({
      email: 'painel-fiscal@plataforma.test',
      password: 'senha-super-admin-123',
      code: totpCode(SECRET, totpStep()),
    })
    .expect(200);
  admin = (r.headers['set-cookie'] as unknown as string[])
    .find((c) => c.startsWith('cm_admin='))!
    .split(';')[0]!;
  await login(HOST_A, 'admin@epn-a.test');
  await login(HOST_B, 'admin@epn-b.test');
  for (const host of [HOST_A, HOST_B])
    await rest(host)
      .send('put', '/fiscal/settings', {
        mode: 'own',
        enabled: true,
        cnpj: CNPJ,
        tokenHomolog: 'token-da-focus-de-teste',
      })
      .expect(200);
  // A emite a NFC-e pelo emissor do Comandou em SP, com o certificado vencendo em 10 dias.
  const t = fx.tenantA;
  await ownerQuery(
    `UPDATE tenant_fiscal_settings SET
        company = $2::jsonb, ibge_code = '3550308',
        own_cert_enc = $3, own_cert_password_enc = $4, own_csc_homolog_enc = $5,
        own_cert_valid_until = now() + interval '10 days 2 hours', provider_nfce = 'comandou'
      WHERE tenant_id = $1`,
    [
      t,
      JSON.stringify({
        nome: 'Restaurante do Painel Ltda',
        nomeFantasia: 'Painel Burger',
        inscricaoEstadual: '111.222.333.444',
        regimeTributario: 1,
        logradouro: 'Avenida Paulista',
        numero: '1000',
        bairro: 'Bela Vista',
        municipio: 'São Paulo',
        uf: 'SP',
        cep: '01310-100',
      }),
      seal(KEY, pfxDeTeste(CNPJ, SENHA_CERT).toString('base64'), SEGREDO.certificado(t)),
      seal(KEY, SENHA_CERT, SEGREDO.senha(t)),
      seal(KEY, JSON.stringify({ id: '1', csc: CSC }), SEGREDO.csc(t, 'homologacao')),
    ],
  );
  // B segue na Focus, no Rio, com o certificado dela vencendo em 40 dias.
  await ownerQuery(
    `UPDATE tenant_fiscal_settings SET certificate_valid_until = now() + interval '40 days',
            company = '{"nome": "Cantina B Ltda", "uf": "RJ"}'::jsonb
      WHERE tenant_id = $1`,
    [fx.tenantB],
  );

  const order = async (host: string, prod: string) =>
    (
      await rest(host)
        .send('post', '/orders', { channel: 'counter', items: [{ productId: prod, quantity: 1 }] })
        .expect(201)
    ).body.id as string;
  const [oa1, oa2, oa3, ob1] = [
    await order(HOST_A, fx.prodA),
    await order(HOST_A, fx.prodA),
    await order(HOST_A, fx.prodA),
    await order(HOST_B, fx.prodB),
  ];
  const before = (await panel.get('/panel').expect(200)).body;
  const r30 = (await panel.get('/rejections?period=30d').expect(200)).body;
  base = {
    comandou: before.today.comandou,
    focus: before.today.focus,
    last24h: before.rejections.last24h,
    contingency: before.contingency,
    groups: new Map((r30.groups as Group[]).map((g) => [g.code, g])),
    today: (await panel.get('/rejections?period=hoje').expect(200)).body.total,
  };
  // Recusas: um código conhecido, um que o Comandou ainda não explica, um erro antes da SEFAZ
  // e, na Focus, uma recusa com CPF no texto (o painel esconde).
  for (let i = 0; i < 3; i++)
    await doc(t, oa1, { status: 'rejected', code: '778', message: 'Rejeição: NCM inexistente' });
  for (let i = 0; i < 2; i++)
    await doc(t, oa1, { status: 'rejected', code: '9876', message: 'Rejeição: código novo' });
  await doc(t, oa1, { status: 'error', message: 'ECONNRESET ao falar com a SEFAZ' });
  await doc(fx.tenantB, ob1, {
    status: 'rejected',
    provider: 'focus',
    code: '539',
    message: `Rejeição: duplicidade para o CPF ${CPF}`,
  });
  // Uma autorizada em 2 segundos e uma em contingência há 21 horas, sem transmitir.
  await doc(t, oa2, {
    status: 'authorized',
    createdAt: new Date(Date.now() - 60_000).toISOString(),
    authorizedAt: new Date(Date.now() - 58_000).toISOString(),
  });
  const old = new Date(Date.now() - 21 * 3_600_000).toISOString();
  contingencyToday = old >= startOfDayBrt(Date.now()).iso;
  await doc(t, oa3, {
    status: 'authorized',
    contingency: true,
    createdAt: old,
    issuedAt: old,
    authorizedAt: old,
  });
  app.get(PlatformFiscalPanelService).forget();
  mail = await fakeMail(app, KEY);
});

afterAll(async () => {
  // Nada fica para os outros arquivos: notas de mentira, situação da SEFAZ e calendário.
  await ownerQuery(`DELETE FROM fiscal_documents WHERE tenant_id = ANY($1::uuid[])`, [
    [fx?.tenantA, fx?.tenantB].filter(Boolean),
  ]).catch(() => undefined);
  await ownerQuery(
    `UPDATE tenant_fiscal_settings SET enabled = false WHERE tenant_id = ANY($1::uuid[])`,
    [[fx?.tenantA, fx?.tenantB].filter(Boolean)],
  ).catch(() => undefined);
  await ownerQuery(`DELETE FROM platform_sefaz_status`);
  await ownerQuery(
    `UPDATE platform_fiscal_calendar SET production_at = '2026-12-14', status = 'pronto',
            ticket_id = NULL, updated_by = 'inicial' WHERE code = 'NT 2026.005'`,
  );
  await mail?.off();
  await app?.close();
  await new Promise((r) => server?.close(r));
});

describe('Super Admin › Emissor fiscal', () => {
  it('Visão geral: notas de hoje por emissor, contingência, certificados e alertas', async () => {
    const p = (await panel.get('/panel').expect(200)).body;
    const extra = contingencyToday ? 1 : 0;
    const diff = (now: Record<string, number>, was: Record<string, number>) =>
      Object.fromEntries(Object.keys(was).map((k) => [k, now[k]! - was[k]!]));
    expect(diff(p.today.comandou, base.comandou)).toMatchObject({
      total: 7 + extra,
      ok: 1 + extra,
      bad: 6,
    });
    expect(p.today.comandou.avgSecs).toBeGreaterThan(0);
    expect(diff(p.today.focus, base.focus)).toMatchObject({ total: 1, bad: 1 });
    expect(p.rejections.last24h - base.last24h).toBe(7);
    expect(diff(p.contingency, base.contingency)).toMatchObject({ pending: 1, tenants: 1 });

    const a = p.tenants.find((x: { tenantId: string }) => x.tenantId === fx.tenantA);
    expect(a.docs).toMatchObject({
      today: 7 + extra,
      okToday: 1 + extra,
      badToday: 6,
      contingencyPending: 1,
    });
    expect(a).toMatchObject({
      uf: 'SP',
      providers: { nfce: 'comandou', nfe: 'focus' },
      own: { certificate: true, cscHomolog: true, missing: [] },
      lastError: { provider: 'comandou' },
    });
    const keys = p.alerts.map((x: { key: string }) => x.key);
    expect(keys).toEqual(
      expect.arrayContaining([
        expect.stringMatching(new RegExp(`^fiscalcont:${fx.tenantA}:`)),
        expect.stringMatching(new RegExp(`^fiscalcert:${fx.tenantA}:comandou:15:`)),
        expect.stringMatching(/^fiscalrej:/),
      ]),
    );
    const certs = p.certificates.map((c: { tenantId: string; where: string; inUse: boolean }) => [
      c.tenantId === fx.tenantA ? 'A' : c.tenantId === fx.tenantB ? 'B' : '-',
      c.where,
      c.inUse,
    ]);
    expect(certs).toEqual(
      expect.arrayContaining([
        ['A', 'comandou', true],
        ['B', 'focus', true],
      ]),
    );
    // Nada cifrado nem segredo do formulário sai na resposta.
    const raw = JSON.stringify(p);
    expect(raw).not.toContain(CSC);
    expect(raw).not.toContain(SENHA_CERT);
    expect(raw).not.toContain(CPF);

    // Os urgentes também saem no WhatsApp do Super Admin, com a mesma chave.
    const issues = await app.get(PlatformWaChecks).issues();
    const wa = issues.filter((i) => i.text.startsWith('Nota fiscal:')).map((i) => i.key);
    expect(wa).toEqual(
      expect.arrayContaining([
        expect.stringMatching(new RegExp(`^fiscalcont:${fx.tenantA}:`)),
        expect.stringMatching(new RegExp(`^fiscalcert:${fx.tenantA}:`)),
      ]),
    );
    expect(issues.filter((i) => i.text.startsWith('Nota fiscal:')).every((i) => i.alert)).toBe(
      true,
    );
  });

  it('Recusas: agrupadas pelo código, com o que não tem explicação e sem documento no texto', async () => {
    const r = (await panel.get('/rejections?period=30d').expect(200)).body;
    const by = new Map(r.groups.map((g: { code: string }) => [g.code, g] as const)) as Map<
      string,
      Group & Record<string, unknown>
    >;
    /** Quantas notas do grupo são deste restaurante (os outros arquivos deixam as deles). */
    const of = (code: string, tenantId: string) =>
      by.get(code)?.tenants.find((t) => t.tenantId === tenantId)?.n ?? 0;
    const added = (code: string) => by.get(code)!.total - (base.groups.get(code)?.total ?? 0);
    expect(by.get('778')).toMatchObject({ known: true });
    expect(of('778', fx.tenantA)).toBe(3);
    expect(added('778')).toBe(3);
    expect(String(by.get('778')!.fixWhere)).toContain('cardápio');
    expect(by.get('9876')).toMatchObject({ known: false, title: 'Sem explicação ainda' });
    expect(of('9876', fx.tenantA)).toBe(2);
    expect(of('', fx.tenantA)).toBe(1);
    expect(of('539', fx.tenantB)).toBe(1);
    expect(by.get('539')!.providers.focus - (base.groups.get('539')?.providers.focus ?? 0)).toBe(1);
    expect(String(by.get('539')!.example)).not.toContain(CPF);
    expect(r.unknown).toBeGreaterThanOrEqual(1);
    // Período inválido cai nos 7 dias; hoje também acha as de hoje.
    expect((await panel.get('/rejections?period=xyz').expect(200)).body.period).toBe('7d');
    const today = (await panel.get('/rejections?period=hoje').expect(200)).body.total;
    expect(today - base.today).toBe(7);
  });

  it('Estados: consulta a SEFAZ (simulada) só onde há restaurante no emissor do Comandou', async () => {
    const c = (await panel.send('post', '/states/check').expect(200)).body;
    expect(c).toEqual({ checked: 1, down: 0 });
    // Logo de novo: espera meio minuto.
    await panel.send('post', '/states/check').expect(409);
    const s = (await panel.get('/states').expect(200)).body;
    expect(s.states).toHaveLength(27);
    expect(s.simulated).toBe(true);
    const sp = s.states.find((x: { uf: string }) => x.uf === 'SP');
    expect(sp.tenants).toEqual({ own: 1, focus: 0 });
    expect(sp.status).toEqual([
      expect.objectContaining({
        model: '65',
        environment: 'homologacao',
        state: 'ok',
        cStat: '107',
        simulated: true,
      }),
    ]);
    expect(sp.regras.csrt.valor).toBe('nao_exigido');
    const rj = s.states.find((x: { uf: string }) => x.uf === 'RJ');
    expect(rj.tenants).toEqual({ own: 0, focus: 1 });
    expect(rj.status).toEqual([]);

    // A SEFAZ cai: o painel e o WhatsApp avisam; voltando, o aviso some.
    sefaz.setMode('fora');
    expect(await app.get(SefazStatusService).checkAll()).toEqual({ checked: 1, down: 1 });
    app.get(PlatformFiscalPanelService).forget();
    const down = (await panel.get('/panel').expect(200)).body.alerts.find((x: { key: string }) =>
      x.key.startsWith('sefaz:SP:65:homologacao:'),
    );
    expect(down).toMatchObject({ level: 'bad', whatsapp: true, action: { kind: 'check' } });
    const [st] = await ownerQuery<{ down_since: Date | null; last_ok_at: Date | null }>(
      `SELECT down_since, last_ok_at FROM platform_sefaz_status WHERE uf = 'SP'`,
    );
    expect(st!.down_since).toBeTruthy();
    expect(st!.last_ok_at).toBeTruthy();
    sefaz.setMode('autorizar');
    await app.get(SefazStatusService).checkAll();
    app.get(PlatformFiscalPanelService).forget();
    const again = (await panel.get('/panel').expect(200)).body.alerts;
    expect(again.some((x: { key: string }) => x.key.startsWith('sefaz:SP:'))).toBe(false);
    const [back] = await ownerQuery<{ down_since: Date | null }>(
      `SELECT down_since FROM platform_sefaz_status WHERE uf = 'SP'`,
    );
    expect(back!.down_since).toBeNull();
  });

  it('Certificados: avisar o restaurante por e-mail e no Suporte, uma vez a cada 6 horas', async () => {
    const before = mail.sent.length;
    const r = (
      await panel
        .send('post', `/certificates/${fx.tenantA}/notify`, { where: 'comandou' })
        .expect(200)
    ).body;
    expect(r).toMatchObject({ emailed: true, support: true });
    expect(r.to).toMatch(/^ad\*\*\*@/);
    const sent = mail.sent.slice(before);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.body.to).toEqual(['admin@epn-a.test']);
    expect(sent[0]!.body.subject).toMatch(/certificado digital .* vence em 10 dias/);
    expect(sent[0]!.body.text).toContain('/fiscal/configuracao');
    expect(JSON.stringify(sent[0])).not.toContain(SENHA_CERT);

    const [msg] = await ownerQuery<{ body: string }>(
      `SELECT body FROM platform_support_messages WHERE tenant_id = $1 ORDER BY created_at DESC LIMIT 1`,
      [fx.tenantA],
    );
    expect(msg!.body).toContain('certificado digital A1');
    const [notice] = await ownerQuery<{ days_left: number; emailed: boolean; sent_by: string }>(
      `SELECT days_left, emailed, sent_by FROM platform_fiscal_cert_notices WHERE tenant_id = $1`,
      [fx.tenantA],
    );
    expect(notice).toMatchObject({ days_left: 10, emailed: true, sent_by: adminId });

    // Clique de novo: espera.
    await panel
      .send('post', `/certificates/${fx.tenantA}/notify`, { where: 'comandou' })
      .expect(409);
    // B não tem certificado no emissor do Comandou.
    await panel
      .send('post', `/certificates/${fx.tenantB}/notify`, { where: 'comandou' })
      .expect(422);
    await panel.send('post', `/certificates/${fx.tenantB}/notify`, { where: 'x' }).expect(400);

    const p = (await panel.get('/panel').expect(200)).body;
    const c = p.certificates.find(
      (x: { tenantId: string; where: string }) =>
        x.tenantId === fx.tenantA && x.where === 'comandou',
    );
    expect(c.lastNotice).toMatchObject({ emailed: true, by: 'David' });

    const audit = await ownerQuery<{ action: string; data: unknown }>(
      `SELECT action, data FROM platform_audit_log WHERE admin_id = $1 AND action = 'fiscal.cert_notified'`,
      [adminId],
    );
    expect(audit).toHaveLength(1);
    expect(JSON.stringify(audit)).not.toContain('admin@epn-a.test');
  });

  it('Pausa da SEFAZ (656): o Super Admin tira a pausa', async () => {
    await ownerQuery(
      `UPDATE tenant_fiscal_settings SET own_paused_until = now() + interval '1 hour' WHERE tenant_id = $1`,
      [fx.tenantA],
    );
    app.get(PlatformFiscalPanelService).forget();
    const p = (await panel.get('/panel').expect(200)).body;
    const pause = p.alerts.find((x: { key: string }) =>
      x.key.startsWith(`fiscalpause:${fx.tenantA}:`),
    );
    expect(pause.action).toEqual({ kind: 'unpause', tenantId: fx.tenantA, label: 'Tirar a pausa' });

    await panel.send('post', `/tenants/${fx.tenantA}/unpause`).expect(200);
    const [s] = await ownerQuery<{ own_paused_until: Date | null }>(
      `SELECT own_paused_until FROM tenant_fiscal_settings WHERE tenant_id = $1`,
      [fx.tenantA],
    );
    expect(s!.own_paused_until).toBeNull();
    await panel.send('post', `/tenants/${fx.tenantA}/unpause`).expect(409);
    await panel.send('post', `/tenants/not-a-uuid/unpause`).expect(400);
    const after = (await panel.get('/panel').expect(200)).body.alerts;
    expect(after.some((x: { key: string }) => x.key.startsWith('fiscalpause:'))).toBe(false);
    const [audit] = await ownerQuery<{ n: number }>(
      `SELECT count(*)::int AS n FROM platform_audit_log
        WHERE admin_id = $1 AND action = 'fiscal.pause_lifted' AND tenant_id = $2`,
      [adminId, fx.tenantA],
    );
    expect(audit!.n).toBe(1);
  });

  it('Atualizações: o calendário que o emissor lê, com a data corrigida pelo Super Admin', async () => {
    const cal = (await panel.get('/calendar').expect(200)).body;
    const nt = cal.items.find((x: { code: string }) => x.code === 'NT 2026.005');
    expect(nt).toMatchObject({
      emitterKey: 'simples_rtc',
      productionAt: '2026-12-14',
      status: 'pronto',
      ticket: null,
    });
    const plataforma = app.get(EmissorDaPlataforma);
    expect(await plataforma.dataDeProducao('simples_rtc', '2000-01-01')).toBe('2026-12-14');

    await panel.send('patch', `/calendar/${nt.id}`, { productionAt: '2027-01-04' }).expect(200);
    expect(await plataforma.dataDeProducao('simples_rtc', '2000-01-01')).toBe('2027-01-04');
    const [row] = await ownerQuery<{ updated_by: string }>(
      `SELECT updated_by FROM platform_fiscal_calendar WHERE id = $1`,
      [nt.id],
    );
    expect(row!.updated_by).toBe('admin');

    await panel.send('patch', `/calendar/${nt.id}`, { ticketNumber: 99_999_999 }).expect(422);
    await panel.send('patch', `/calendar/${nt.id}`, {}).expect(400);
    await panel.send('patch', `/calendar/${nt.id}`, { productionAt: '2027-02-31x' }).expect(400);
    await panel
      .send('patch', `/calendar/00000000-0000-4000-8000-000000000000`, { status: 'pronto' })
      .expect(404);
  });

  it('as rotas do painel não existem no endereço do restaurante', async () => {
    await rest(HOST_A).get('/platform/fiscal-emitter/panel').expect(404);
    await http.get('/api/v1/platform/fiscal-emitter/panel').set('Host', ADMIN_HOST).expect(401);
  });
});
