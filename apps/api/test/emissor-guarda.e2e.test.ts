import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { Client } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/bootstrap';
import { DatabaseService } from '../src/database/database.service';
import {
  devolverNumero,
  guardarAte,
  guardarXml,
  lerEventos,
  lerXml,
  numeroFicaLivre,
  proximoNumero,
  SERIE_PROPRIA,
  type Serie,
} from '../src/fiscal/emissor/guarda';
import { APP_URL, testEnv } from './env';
import { Fixture, PASSWORD, ownerQuery, seedTwoTenants } from './fixtures';

/**
 * Banco do emissor próprio: numeração sem número repetido (vendas ao mesmo tempo), números
 * recusados voltando, guarda do XML (compactado, separado por restaurante, sem alteração) e a
 * exportação dos XMLs servindo as notas do emissor próprio.
 */
const HOST = 'eg-a.comandou.test';
const CSRF = { 'X-Comandou-Request': '1' };

let app: INestApplication;
let db: DatabaseService;
let fx: Fixture;
let cookie = '';
let seq = 0;

const serie = (o: Partial<Serie> = {}): Serie => ({
  tenantId: fx.tenantA,
  kind: 'nfce',
  environment: 'homologacao',
  series: SERIE_PROPRIA,
  ...o,
});
const numero = (s: Serie) => db.withTenant({ tenantId: s.tenantId }, (tx) => proximoNumero(tx, s));

beforeAll(async () => {
  fx = await seedTwoTenants('eg');
  app = await createApp(
    testEnv({
      AUTH_LOGIN_RATE_LIMIT: '1000',
      INTEGRATIONS_KEY: randomBytes(32).toString('base64'),
    }),
    { logger: false },
  );
  await app.init();
  db = app.get(DatabaseService);
  const res = await request(app.getHttpServer())
    .post('/api/v1/auth/login')
    .set('Host', HOST)
    .set(CSRF)
    .send({ email: 'admin@eg-a.test', password: PASSWORD })
    .expect(200);
  cookie = (res.headers['set-cookie'] as unknown as string[])
    .find((c) => c.startsWith('cm_sid='))!
    .split(';')[0]!;
});

afterAll(async () => {
  await app?.close();
});

describe('numeração própria', () => {
  it('vendas ao mesmo tempo nunca levam o mesmo número', async () => {
    const nums = await Promise.all(Array.from({ length: 25 }, () => numero(serie())));
    expect([...nums].sort((a, b) => a - b)).toEqual(Array.from({ length: 25 }, (_, i) => i + 1));
  });

  it('cada restaurante, modelo, ambiente e série tem a sua sequência', async () => {
    expect(await numero(serie({ tenantId: fx.tenantB }))).toBe(1);
    expect(await numero(serie({ kind: 'nfe' }))).toBe(1);
    expect(await numero(serie({ environment: 'producao' }))).toBe(1);
    expect(await numero(serie({ series: 3 }))).toBe(1);
    expect(await numero(serie())).toBe(26);
  });

  it('número recusado sem registro volta para a próxima nota; a transação desfeita devolve o número', async () => {
    const s = serie({ series: 7 });
    expect(await numero(s)).toBe(1);
    expect(await numero(s)).toBe(2);
    await db.withTenant({ tenantId: fx.tenantA }, (tx) => devolverNumero(tx, s, 1));
    expect(await numero(s)).toBe(1);
    expect(await numero(s)).toBe(3);
    await expect(
      db.withTenant({ tenantId: fx.tenantA }, async (tx) => {
        expect(await proximoNumero(tx, s)).toBe(4);
        throw new Error('a nota não foi gravada');
      }),
    ).rejects.toThrow('não foi gravada');
    expect(await numero(s)).toBe(4);
  });

  it('só a recusa sem registro libera o número', () => {
    expect(numeroFicaLivre('225')).toBe(true);
    expect(numeroFicaLivre('656')).toBe(true);
    expect(numeroFicaLivre('1115')).toBe(true);
    for (const c of ['100', '150', '110', '301', '302', '204', '539', '108', '109', '999', '', 'x'])
      expect(numeroFicaLivre(c)).toBe(false);
  });
});

describe('guarda do XML', () => {
  let docId = '';
  const chave = '35261212345678000195650020000000011123456789';

  beforeAll(async () => {
    const reg = (await send('post', '/cash-registers', { name: 'Caixa guarda' }).expect(201))
      .body as { id: string };
    const sessionId = (
      await send('post', '/cash/sessions', { registerId: reg.id, openingAmount: '0.00' }).expect(
        201,
      )
    ).body.id as string;
    const o = (
      await send('post', '/orders', {
        channel: 'counter',
        items: [{ productId: fx.prodA, quantity: 1 }],
      }).expect(201)
    ).body as { id: string; total: string };
    await send('post', `/orders/${o.id}/payments`, {
      cashSessionId: sessionId,
      method: 'pix',
      amount: o.total,
    }).expect(201);
    [{ id: docId }] = await ownerQuery<{ id: string }>(
      `INSERT INTO fiscal_documents (tenant_id, order_id, kind, ref, environment, status, total, request_payload,
                                     access_key, number, series, authorized_at)
       VALUES ($1, $2, 'nfce', $3, 'homologacao', 'authorized', $4, '{}', $5, '1', '2', now()) RETURNING id`,
      [fx.tenantA, o.id, `eg${Date.now()}`, o.total, chave],
    );
  });

  it('guarda compactado, uma vez só, e devolve igual', async () => {
    const xml = `<nfeProc xmlns="http://www.portalfiscal.inf.br/nfe" versao="4.00"><NFe>${'<x>açaí</x>'.repeat(200)}</NFe></nfeProc>`;
    const put = () =>
      db.withTenant({ tenantId: fx.tenantA }, (tx) =>
        guardarXml(tx, {
          tenantId: fx.tenantA,
          kind: 'proc',
          documentId: docId,
          accessKey: chave,
          xml,
          emitidaEm: new Date('2026-12-08T12:00:00-03:00'),
        }),
      );
    const id1 = await put();
    expect(await put()).toBe(id1);
    expect(await db.withTenant({ tenantId: fx.tenantA }, (tx) => lerXml(tx, docId))).toBe(xml);
    const [row] = await ownerQuery<{ size: number; gz: number; keep: string; n: string }>(
      `SELECT size, length(xml_gz) AS gz, keep_until::text AS keep,
              (SELECT count(*) FROM fiscal_xml WHERE document_id = $1)::text AS n
         FROM fiscal_xml WHERE id = $2`,
      [docId, id1],
    );
    expect(row!.n).toBe('1');
    expect(row!.size).toBe(Buffer.byteLength(xml));
    expect(row!.gz).toBeLessThan(row!.size / 5);
    expect(row!.keep).toBe('2031-12-31');
    expect(guardarAte(new Date('2027-01-01T02:00:00Z'))).toBe('2031-12-31');

    await db.withTenant({ tenantId: fx.tenantA }, (tx) =>
      guardarXml(tx, {
        tenantId: fx.tenantA,
        kind: 'event',
        documentId: docId,
        accessKey: chave,
        eventType: '110111',
        sequence: 1,
        xml: '<procEventoNFe/>',
        emitidaEm: new Date(),
      }),
    );
    const ev = await db.withTenant({ tenantId: fx.tenantA }, (tx) => lerEventos(tx, docId));
    expect(ev).toEqual([{ eventType: '110111', sequence: 1, xml: '<procEventoNFe/>' }]);
  });

  it('outro restaurante não lê; ninguém altera nem apaga o XML guardado', async () => {
    expect(await db.withTenant({ tenantId: fx.tenantB }, (tx) => lerXml(tx, docId))).toBeNull();
    const c = new Client({ connectionString: APP_URL });
    await c.connect();
    try {
      await c.query('BEGIN');
      await c.query("SELECT set_config('app.tenant_id', $1, true)", [fx.tenantA]);
      await expect(
        c.query(`UPDATE fiscal_xml SET size = 1 WHERE document_id = $1`, [docId]),
      ).rejects.toThrow(/permission denied/);
      await c.query('ROLLBACK');
      await c.query('BEGIN');
      await c.query("SELECT set_config('app.tenant_id', $1, true)", [fx.tenantA]);
      await expect(
        c.query(`DELETE FROM fiscal_xml WHERE document_id = $1`, [docId]),
      ).rejects.toThrow(/permission denied/);
      await c.query('ROLLBACK');
    } finally {
      await c.end();
    }
  });

  it('Exportar XMLs entrega o nfeProc e os eventos da nota do emissor próprio', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/fiscal/xml-export?kind=nfce')
      .set('Host', HOST)
      .set('Cookie', cookie)
      .buffer(true)
      .parse((r, cb) => {
        const parts: Buffer[] = [];
        r.on('data', (c: Buffer) => parts.push(c));
        r.on('end', () => cb(null, Buffer.concat(parts)));
      })
      .expect(200);
    const zipped = (res.body as Buffer).toString('latin1');
    expect(zipped).toContain(`nfce-2-1-${chave}.xml`);
    expect(zipped).toContain(`nfce-2-1-${chave}-evento-110111-1.xml`);
    expect(res.headers['x-xml-missing']).toBe('0');
  });
});

function send(method: 'post' | 'put' | 'patch', url: string, body: object = {}) {
  return request(app.getHttpServer())
    [method](`/api/v1${url}`)
    .set('Host', HOST)
    .set('Cookie', cookie)
    .set(CSRF)
    .set('Idempotency-Key', `eg-${Date.now()}-${++seq}`)
    .send(body);
}
