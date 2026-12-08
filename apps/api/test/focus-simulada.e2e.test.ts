import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { randomBytes } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/bootstrap';
import { testEnv } from './env';
import { Fixture, PASSWORD, ownerQuery, seedTwoTenants } from './fixtures';
import { FocusSim } from '../../../tools/focus-simulada/sim.mjs';
import { createSimServer } from '../../../tools/focus-simulada/server.mjs';

/**
 * A Focus NFe simulada (tools/focus-simulada) no lugar da Focus de verdade, com o Comandou
 * inteiro: configuração no modo "conta própria" com um CNPJ inventado, emissão pela fila,
 * cupom com QR Code, recusa pelos centavos, contingência e cancelamento. Se a simulação deixar
 * de responder como o Comandou espera, este teste falha antes de alguém testar na mão.
 */
const HOST = 'fs-a.comandou.test';
const CSRF = { 'X-Comandou-Request': '1' };
// CNPJ gerado (como os do 4devs): dígitos certos, mas não existe na Receita.
const CNPJ = '11444777000161';

let app: INestApplication;
let sim: FocusSim;
let server: Server;
let fx: Fixture;
let http: ReturnType<typeof request>;
let cookie = '';
let sessionId = '';
let seq = 0;

const get = (url: string) => http.get(`/api/v1${url}`).set('Host', HOST).set('Cookie', cookie);
const send = (method: 'post' | 'put' | 'patch', url: string, body: object = {}) =>
  http[method](`/api/v1${url}`)
    .set('Host', HOST)
    .set('Cookie', cookie)
    .set(CSRF)
    .set('Idempotency-Key', `fs-${Date.now()}-${++seq}`)
    .send(body);

async function paidOrder(surcharge = '0.00') {
  const o = (
    await send('post', '/orders', {
      channel: 'counter',
      items: [{ productId: fx.prodA, quantity: 2 }],
      surcharge,
    }).expect(201)
  ).body as { id: string; total: string };
  await send('post', `/orders/${o.id}/payments`, {
    cashSessionId: sessionId,
    method: 'pix',
    amount: o.total,
  }).expect(201);
  return o;
}

async function waitDoc(id: string, until: (d: Record<string, unknown>) => boolean, ms = 15_000) {
  const end = Date.now() + ms;
  for (;;) {
    const d = (await get(`/fiscal/documents/${id}`).expect(200)).body;
    if (until(d)) return d;
    if (Date.now() > end) throw new Error(`nota parada em ${d.status}`);
    await new Promise((r) => setTimeout(r, 300));
  }
}

async function emit(surcharge?: string) {
  const o = await paidOrder(surcharge);
  const d = (await send('post', `/orders/${o.id}/nfce`).expect(202)).body as { id: string };
  return { order: o, id: d.id };
}

beforeAll(async () => {
  sim = new FocusSim({ publicUrl: 'http://localhost:4010', delayMs: 300 });
  server = createSimServer(sim);
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  fx = await seedTwoTenants('fs');
  const redis = process.env.TEST_REDIS_URL;
  app = await createApp(
    testEnv({
      AUTH_LOGIN_RATE_LIMIT: '1000',
      INTEGRATIONS_KEY: randomBytes(32).toString('base64'),
      FOCUS_NFE_URL_HOMOLOGACAO: url,
      FOCUS_NFE_URL_PRODUCAO: url,
      ...(redis ? { REDIS_URL: redis, QUEUE_PREFIX: `fs${Date.now()}` } : {}),
    }),
    { logger: false },
  );
  await app.listen(0, '127.0.0.1');
  http = request(app.getHttpServer());
  const res = await http
    .post('/api/v1/auth/login')
    .set('Host', HOST)
    .set(CSRF)
    .send({ email: 'admin@fs-a.test', password: PASSWORD })
    .expect(200);
  cookie = (res.headers['set-cookie'] as unknown as string[])
    .find((c) => c.startsWith('cm_sid='))!
    .split(';')[0];
  const reg = (await send('post', '/cash-registers', { name: 'Caixa simulado' }).expect(201)).body;
  sessionId = (
    await send('post', '/cash/sessions', { registerId: reg.id, openingAmount: '0.00' }).expect(201)
  ).body.id;
  // Como o David configuraria: conta própria, CNPJ inventado e um token qualquer.
  const cfg = await send('put', '/fiscal/settings', {
    mode: 'own',
    enabled: true,
    cnpj: CNPJ,
    tokenHomolog: 'simulado-homologacao',
  });
  if (cfg.status !== 200)
    throw new Error(`configuração: ${cfg.status} ${JSON.stringify(cfg.body)}`);
  await send('patch', `/products/${fx.prodA}`, {
    ncm: '21069090',
    fiscalCode: '102',
    fiscalOrigin: 0,
  }).expect(200);
});

afterAll(async () => {
  await app?.close();
  await new Promise((r) => server?.close(r));
});

describe('Focus NFe simulada com o Comandou', () => {
  it('autoriza a NFC-e com chave, número, QR Code da simulação e cupom de homologação', async () => {
    const { id } = await emit();
    const d = await waitDoc(id, (x) => x.status === 'authorized');
    expect(d).toMatchObject({ number: '1', series: '1', environment: 'homologacao' });
    expect(String(d.accessKey)).toMatch(new RegExp(`^NFe\\d{6}${CNPJ}65`));
    expect(d.danfeUrl).toMatch(/^http:\/\/localhost:4010\/danfe\//);
    expect(d.xmlUrl).toBeTruthy();
    const note = [...sim.notes.values()].find((n) => n.status === 'autorizado')!;
    expect(note.payload.cnpj_emitente).toBe(CNPJ);
    const pv = (await get(`/fiscal/documents/${id}/receipt`).expect(200)).body;
    const text = pv.lines.join('\n');
    expect(text).toContain('SEM VALOR FISCAL');
    expect(text).toContain('Protocolo de autorização');
    expect(pv.qrUrl).toMatch(/^http:\/\/localhost:4010\/consulta\?p=\d{44}\|/);
  });

  it('centavos ,91: a SEFAZ simulada recusa e a tela mostra o motivo', async () => {
    // 2 x 25,90 + 0,11 = 51,91
    const { id } = await emit('0.11');
    const d = await waitDoc(id, (x) => x.status === 'rejected');
    expect(String(d.sefazMessage)).toContain('NCM inexistente');
  });

  it('modo demorar: fica processando e depois autoriza', async () => {
    sim.setMode('demorar');
    const { id } = await emit();
    const d = await waitDoc(id, (x) => x.status === 'authorized', 20_000);
    expect(d.number).toBeTruthy();
    sim.setMode('autorizar');
  });

  it('contingência: pendente até a SEFAZ voltar, depois confirma e cancela', async () => {
    sim.setMode('contingencia');
    const { id } = await emit();
    const d = await waitDoc(id, (x) => x.status === 'authorized');
    expect(d).toMatchObject({ contingency: true, contingencySettledAt: null });
    await send('post', `/fiscal/documents/${id}/cancel`, {
      reason: 'Cliente desistiu da compra',
    }).expect(409);
    sim.settleContingency();
    await send('post', `/fiscal/documents/${id}/sync`).expect(202);
    const ok = await waitDoc(id, (x) => !!x.contingencySettledAt);
    expect(ok.protocol).toBeTruthy();
    sim.setMode('autorizar');
    const c = (
      await send('post', `/fiscal/documents/${id}/cancel`, {
        reason: 'Cliente desistiu da compra',
      }).expect(200)
    ).body;
    expect(c.status).toBe('cancelled');
  });

  it('o painel da simulação registra o que o Comandou pediu', async () => {
    expect(sim.log.some((l) => l.method === 'POST' && l.path.startsWith('/v2/nfce?ref='))).toBe(
      true,
    );
    const [row] = await ownerQuery<{ n: string }>(
      `SELECT count(*)::text AS n FROM fiscal_documents WHERE tenant_id = $1`,
      [fx.tenantA],
    );
    expect(Number(row.n)).toBe(4);
  });
});
