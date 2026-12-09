import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { randomBytes } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/bootstrap';
import { seal } from '../src/common/secret-box';
import { SEGREDO } from '../src/fiscal/emissor/segredos';
import { PLATFORM_URL, testEnv } from './env';
import { pfxDeTeste } from './emissor-apoio';
import { Fixture, PASSWORD, ownerQuery, seedTwoTenants } from './fixtures';
import { fakeMail } from './mail-fake';
import { FocusSim } from '../../../tools/focus-simulada/sim.mjs';
import { SefazSim } from '../../../tools/focus-simulada/sefaz.mjs';
import { createSimServer } from '../../../tools/focus-simulada/server.mjs';

/**
 * Emissor fiscal do Comandou (direto na SEFAZ) com o sistema inteiro, contra a SEFAZ simulada
 * (tools/focus-simulada/sefaz.mjs) apontada por SEFAZ_SIMULADA_URL: venda → NFC-e série 2 →
 * autorizada → cupom com QR Code → XML → cancelamento; recusa; SEFAZ que não responde (consulta
 * antes de reenviar); SEFAZ parada → contingência off-line → transmitida depois; e a
 * inutilização da série própria. Certificado gerado na hora, CNPJ inventado.
 */
const HOST = 'ep-a.comandou.test';
const CSRF = { 'X-Comandou-Request': '1' };
// CNPJ gerado (dígitos certos, não existe na Receita).
const CNPJ = '11444777000161';
const KEY = randomBytes(32).toString('base64');
const SENHA = 'senha-do-teste';

let app: INestApplication;
let sefaz: SefazSim;
let server: Server;
let simUrl = '';
let fx: Fixture;
let http: ReturnType<typeof request>;
let cookie = '';
let sessionId = '';
let seq = 0;
let mail: Awaited<ReturnType<typeof fakeMail>>;

const get = (url: string) => http.get(`/api/v1${url}`).set('Host', HOST).set('Cookie', cookie);
const send = (method: 'post' | 'put' | 'patch', url: string, body: object = {}) =>
  http[method](`/api/v1${url}`)
    .set('Host', HOST)
    .set('Cookie', cookie)
    .set(CSRF)
    .set('Idempotency-Key', `ep-${Date.now()}-${++seq}`)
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

async function waitDoc(id: string, until: (d: Record<string, unknown>) => boolean, ms = 20_000) {
  const end = Date.now() + ms;
  for (;;) {
    const d = (await get(`/fiscal/documents/${id}`).expect(200)).body;
    if (until(d)) return d;
    if (Date.now() > end) throw new Error(`nota parada em ${d.status}: ${d.sefazMessage ?? ''}`);
    await new Promise((r) => setTimeout(r, 250));
  }
}

async function emit(surcharge?: string) {
  const o = await paidOrder(surcharge);
  const d = (await send('post', `/orders/${o.id}/nfce`).expect(202)).body as { id: string };
  return { order: o, id: d.id };
}

const chave = (d: Record<string, unknown>) => String(d.accessKey).replace(/^NFe/, '');

beforeAll(async () => {
  sefaz = new SefazSim();
  // A SEFAZ "que não responde" segura a conexão mais que o prazo do emissor (1 s).
  server = createSimServer(new FocusSim({ publicUrl: 'http://localhost:4010' }), {
    sefaz,
    hangMs: 3_000,
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  simUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  fx = await seedTwoTenants('ep');
  const redis = process.env.TEST_REDIS_URL;
  app = await createApp(
    testEnv({
      AUTH_LOGIN_RATE_LIMIT: '1000',
      INTEGRATIONS_KEY: KEY,
      PLATFORM_DATABASE_URL: PLATFORM_URL,
      SEFAZ_SIMULADA_URL: simUrl,
      SEFAZ_TIMEOUT_MS: '1000',
      ...(redis ? { REDIS_URL: redis, QUEUE_PREFIX: `ep${Date.now()}` } : {}),
    }),
    { logger: false },
  );
  await app.listen(0, '127.0.0.1');
  http = request(app.getHttpServer());
  const res = await http
    .post('/api/v1/auth/login')
    .set('Host', HOST)
    .set(CSRF)
    .send({ email: 'admin@ep-a.test', password: PASSWORD })
    .expect(200);
  cookie = (res.headers['set-cookie'] as unknown as string[])
    .find((c) => c.startsWith('cm_sid='))!
    .split(';')[0];
  const reg = (await send('post', '/cash-registers', { name: 'Caixa do emissor' }).expect(201))
    .body;
  sessionId = (
    await send('post', '/cash/sessions', { registerId: reg.id, openingAmount: '0.00' }).expect(201)
  ).body.id;
  const cfg = await send('put', '/fiscal/settings', {
    mode: 'own',
    enabled: true,
    cnpj: CNPJ,
    tokenHomolog: 'nao-usado-pelo-emissor-proprio',
  });
  if (cfg.status !== 200)
    throw new Error(`configuração: ${cfg.status} ${JSON.stringify(cfg.body)}`);
  // Certificado, senha e CSC cifrados como o formulário guarda; o provedor só o dono do banco
  // (o Super Admin, pelo painel) troca: o papel da aplicação é barrado pelo gatilho.
  const t = fx.tenantA;
  await ownerQuery(
    `UPDATE tenant_fiscal_settings SET
        company = $2::jsonb, ibge_code = '3550308', contingency_offline = true,
        own_cert_enc = $3, own_cert_password_enc = $4, own_csc_homolog_enc = $5,
        own_cert_valid_until = now() + interval '365 days', provider_nfce = 'comandou'
      WHERE tenant_id = $1`,
    [
      t,
      JSON.stringify({
        nome: 'Restaurante do Emissor Ltda',
        nomeFantasia: 'Emissor Burger',
        inscricaoEstadual: '111.222.333.444',
        regimeTributario: 1,
        logradouro: 'Avenida Paulista',
        numero: '1000',
        bairro: 'Bela Vista',
        municipio: 'São Paulo',
        uf: 'SP',
        cep: '01310-100',
      }),
      seal(KEY, pfxDeTeste(CNPJ, SENHA).toString('base64'), SEGREDO.certificado(t)),
      seal(KEY, SENHA, SEGREDO.senha(t)),
      seal(
        KEY,
        JSON.stringify({ id: '1', csc: 'CSC-DE-TESTE-0123456789' }),
        SEGREDO.csc(t, 'homologacao'),
      ),
    ],
  );
  mail = await fakeMail(app, KEY);
  await send('patch', `/products/${fx.prodA}`, {
    ncm: '21069090',
    fiscalCode: '102',
    fiscalOrigin: 0,
  }).expect(200);
});

afterAll(async () => {
  await mail?.off();
  await app?.close();
  await new Promise((r) => server?.close(r));
});

describe('emissor fiscal do Comandou com a SEFAZ simulada', () => {
  it('o papel da aplicação não troca o provedor sozinho', async () => {
    const s = (await get('/fiscal/settings').expect(200)).body;
    expect(s.provider).toEqual({ nfce: 'comandou', nfe: 'focus' });
    expect(s.own).toMatchObject({
      certificate: true,
      cscHomolog: true,
      missing: [],
      simulated: true,
    });
  });

  it('autoriza a NFC-e na série 2, com QR Code da SEFAZ, XML com protocolo e cancela', async () => {
    const { id } = await emit();
    const d = await waitDoc(id, (x) => x.status === 'authorized');
    expect(d).toMatchObject({ number: '1', series: '2', environment: 'homologacao' });
    expect(d.provider).toBe('comandou');
    expect(d.contingency).toBeFalsy();
    const k = chave(d);
    // 35 = SP, modelo 65, série 002, número 1, tpEmis 1.
    expect(k).toMatch(new RegExp(`^35\\d{4}${CNPJ}650020000000011\\d{9}$`));
    expect(sefaz.notes.get(k)?.cStat).toBe('100');
    expect(d.protocol).toBe(sefaz.notes.get(k)?.nProt);
    expect(d.danfeUrl).toBeNull();
    expect(d.xmlUrl).toBe(`/api/v1/fiscal/documents/${id}/xml`);

    const pv = (await get(`/fiscal/documents/${id}/receipt`).expect(200)).body;
    expect(pv.qrUrl).toMatch(new RegExp(`^${simUrl}/sefaz/consulta\\?p=${k}\\|`));
    expect(pv.lines.join('\n')).toContain('SEM VALOR FISCAL');

    const xml = await get(`/fiscal/documents/${id}/xml`).expect(200);
    expect(xml.headers['content-type']).toContain('application/xml');
    expect(String(xml.headers['content-disposition'])).toContain('attachment');
    expect(xml.text).toContain('<nfeProc');
    expect(xml.text).toContain(`<nProt>${d.protocol}</nProt>`);

    // E-mail pelo Comandou (a Focus mandaria o dela), com o XML anexado.
    await send('post', `/fiscal/documents/${id}/email`, { emails: ['cliente@ep.test'] }).expect(
      200,
    );
    const m = mail.sent.at(-1)!.body;
    expect(m.to).toEqual(['cliente@ep.test']);
    expect(m.from).toContain('Emissor Burger');
    expect(m.subject).toContain('NFC-e 1');
    const att = m.attachments?.find((a) => a.filename.endsWith('.xml'));
    expect(Buffer.from(att!.content, 'base64').toString('utf8')).toContain('<nfeProc');
    expect(m.html).toContain(`${simUrl}/sefaz/consulta`);

    const c = (
      await send('post', `/fiscal/documents/${id}/cancel`, {
        reason: 'Cliente desistiu da compra',
      }).expect(200)
    ).body;
    expect(c.status).toBe('cancelled');
    expect(sefaz.notes.get(k)?.cancelled).toBe(true);
    const ev = await get(`/fiscal/documents/${id}/xml?evento=110111`).expect(200);
    expect(ev.text).toContain('<procEventoNFe');
  });

  it('centavos ,91: a SEFAZ recusa e a tela mostra o motivo; o número volta', async () => {
    // 2 x 25,90 + 0,11 = 51,91
    const { id } = await emit('0.11');
    const d = await waitDoc(id, (x) => x.status === 'rejected');
    expect(String(d.sefazMessage)).toContain('NCM inexistente');
    expect(d.sefazStatus).toBe('778');
  });

  it('delivery: a NFC-e leva o endereço do cliente (sem ele a SEFAZ recusaria, 788)', async () => {
    const o = (
      await send('post', '/orders', {
        channel: 'delivery',
        deliveryAddress: 'Rua Augusta, 500',
        customerName: 'Carla',
        customerPhone: '11999990000',
        items: [{ productId: fx.prodA, quantity: 1 }],
      }).expect(201)
    ).body as { id: string; total: string };
    await send('post', `/orders/${o.id}/payments`, {
      cashSessionId: sessionId,
      method: 'pix',
      amount: o.total,
    }).expect(201);
    const d = (await send('post', `/orders/${o.id}/nfce`).expect(202)).body;
    expect(d.issues[0]).toMatchObject({ code: '787' });
    // Sem CEP: o cliente é da mesma cidade do restaurante, o código do município é o dele.
    await send('patch', `/fiscal/documents/${d.id}`, {
      recipient: {
        ...d.recipient,
        cpf: '52998224725',
        street: 'Rua Augusta',
        number: '500',
        district: 'Consolação',
        city: 'Sao Paulo',
        state: 'sp',
      },
    }).expect(200);
    await send('post', `/fiscal/documents/${d.id}/reissue`).expect(202);
    const ok = await waitDoc(d.id, (x) => x.status === 'authorized' || x.status === 'rejected');
    expect(ok.status, String(ok.sefazMessage)).toBe('authorized');
    const xml = (await get(`/fiscal/documents/${d.id}/xml`).expect(200)).text;
    const dest = /<dest>[\s\S]*?<\/dest>/.exec(xml)?.[0] ?? '';
    expect(dest).toContain('<enderDest>');
    expect(dest).toContain('<cMun>3550308</cMun>');
    expect(xml).toContain('<indPres>4</indPres>');
    // E o restaurante como transportador (sem ele a SEFAZ recusaria, 786).
    const transp = /<transp>[\s\S]*?<\/transp>/.exec(xml)?.[0] ?? '';
    expect(transp).toContain('<modFrete>3</modFrete>');
    expect(transp).toMatch(/<transporta><CNPJ>\d{14}<\/CNPJ><xNome>/);
  });

  it('SEFAZ que não responde: consulta antes de reenviar e fica com a nota já autorizada', async () => {
    sefaz.setMode('demorar');
    const { id } = await emit();
    sefaz.setMode('autorizar');
    const d = await waitDoc(id, (x) => x.status === 'authorized');
    const k = chave(d);
    expect(d.contingency).toBeFalsy();
    expect(sefaz.notes.get(k)?.cStat).toBe('100');
    // Uma nota só na SEFAZ para esse número (nada de duplicidade).
    const same = [...sefaz.notes.values()].filter(
      (n) => n.serie === 2 && n.numero === Number(d.number),
    );
    expect(same).toHaveLength(1);
  });

  it('SEFAZ parada (108): sai em contingência com o mesmo número e é transmitida depois', async () => {
    sefaz.setMode('contingencia');
    const { id } = await emit();
    const d = await waitDoc(id, (x) => x.status === 'authorized');
    expect(d).toMatchObject({ contingency: true, contingencySettledAt: null });
    const k = chave(d);
    expect(k[34]).toBe('9');
    // Cupom da contingência já com QR Code (o cliente leva a via).
    const pv = (await get(`/fiscal/documents/${id}/receipt`).expect(200)).body;
    expect(pv.qrUrl).toContain(k);
    // Ainda sem protocolo: cancelar espera a transmissão.
    await send('post', `/fiscal/documents/${id}/cancel`, {
      reason: 'Cliente desistiu da compra',
    }).expect(409);
    sefaz.settle();
    await send('post', `/fiscal/documents/${id}/sync`).expect(202);
    const ok = await waitDoc(id, (x) => !!x.contingencySettledAt);
    expect(ok.protocol).toBe(sefaz.notes.get(k)?.nProt);
    expect(sefaz.notes.get(k)?.tpEmis).toBe('9');
  });

  it('SEFAZ fora do ar (503): contingência e transmissão quando volta', async () => {
    sefaz.setMode('fora');
    const { id } = await emit();
    const d = await waitDoc(id, (x) => x.status === 'authorized');
    expect(d.contingency).toBe(true);
    sefaz.setMode('autorizar');
    await send('post', `/fiscal/documents/${id}/sync`).expect(202);
    const ok = await waitDoc(id, (x) => !!x.contingencySettledAt);
    expect(sefaz.notes.get(chave(ok))?.cStat).toBe('100');
  });

  it('inutiliza números da série 2 direto na SEFAZ, com o XML guardado', async () => {
    const body = {
      kind: 'nfce',
      series: 2,
      from: 900,
      to: 901,
      reason: 'Numeração pulada no teste do emissor',
    };
    // SP (como AC e BA) não tem mais o serviço: a tela explica e nada é gravado.
    const sp = await send('post', '/fiscal/voids', body).expect(422);
    expect(sp.body.message).toContain('não tem mais o serviço de inutilização');
    await ownerQuery(
      `UPDATE tenant_fiscal_settings
          SET company = company || '{"uf":"PR","municipio":"Curitiba","cep":"80010-000"}'::jsonb,
              ibge_code = '4106902'
        WHERE tenant_id = $1`,
      [fx.tenantA],
    );
    const [none] = await ownerQuery<{ n: string }>(
      `SELECT count(*)::text AS n FROM fiscal_voids WHERE tenant_id = $1`,
      [fx.tenantA],
    );
    expect(Number(none.n)).toBe(0);
    const r = (await send('post', '/fiscal/voids', body).expect(201)).body;
    expect(r.status).toBe('authorized');
    expect(sefaz.voided.at(-1)).toMatchObject({ modelo: '65', serie: 2, de: 900, ate: 901 });
    const [row] = await ownerQuery<{ n: string; protocol: string | null }>(
      `SELECT (SELECT count(*) FROM fiscal_xml x WHERE x.void_id = v.id)::text AS n, v.protocol
         FROM fiscal_voids v WHERE v.id = $1`,
      [r.id],
    );
    expect(row.protocol).toBeTruthy();
    expect(Number(row.n)).toBe(1);
  });

  it('não mexe em quem emite pela Focus: o outro restaurante segue na Focus', async () => {
    const [b] = await ownerQuery<{ provider_nfce: string; provider_nfe: string }>(
      `SELECT provider_nfce, provider_nfe FROM tenant_fiscal_settings WHERE tenant_id = $1`,
      [fx.tenantB],
    );
    expect(b ?? { provider_nfce: 'focus', provider_nfe: 'focus' }).toEqual({
      provider_nfce: 'focus',
      provider_nfe: 'focus',
    });
    const [n] = await ownerQuery<{ n: string }>(
      `SELECT count(*)::text AS n FROM fiscal_documents WHERE tenant_id = $1 AND provider <> 'comandou'`,
      [fx.tenantA],
    );
    expect(Number(n.n)).toBe(0);
  });
});
