import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/bootstrap';
import { NcmService } from '../src/fiscal/ncm.service';
import { PLATFORM_URL, testEnv } from './env';
import { ownerQuery, PASSWORD, seedTwoTenants } from './fixtures';
import { tabelaDeTeste } from './ncm-apoio';

/**
 * Tabela NCM oficial guardada no Comandou (0.384): o servidor baixa o JSON do Siscomex (aqui um
 * falso local), grava em `platform_ncm` e a busca de NCM da tela usa a tabela sem a Focus.
 */
const HOST = 'ncm-a.comandou.test';
const CSRF = { 'X-Comandou-Request': '1' };

let app: INestApplication;
let http: ReturnType<typeof request>;
let cookie = '';
let server: Server;
let downloads = 0;
let broken = false;

beforeAll(async () => {
  await ownerQuery(`DELETE FROM platform_ncm`);
  await ownerQuery(
    `UPDATE platform_ncm_meta SET version = NULL, act = NULL, rows = 0, loaded_at = NULL,
            tried_at = NULL, last_error = NULL`,
  );
  server = createServer((req, res) => {
    downloads++;
    if (broken) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end('{"erro":"manutencao"}');
    }
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(`﻿${JSON.stringify(tabelaDeTeste())}`);
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  await seedTwoTenants('ncm');
  app = await createApp(
    testEnv({
      AUTH_LOGIN_RATE_LIMIT: '1000',
      PLATFORM_DATABASE_URL: PLATFORM_URL,
      NCM_TABLE_URL: `http://127.0.0.1:${(server.address() as AddressInfo).port}/ncm.json`,
    }),
    { logger: false },
  );
  await app.init();
  http = request(app.getHttpServer());
  const r = await http
    .post('/api/v1/auth/login')
    .set('Host', HOST)
    .set(CSRF)
    .send({ email: 'admin@ncm-a.test', password: PASSWORD })
    .expect(200);
  cookie = (r.headers['set-cookie'] as unknown as string[])
    .find((c) => c.startsWith('cm_sid='))!
    .split(';')[0]!;
});

afterAll(async () => {
  await app?.close();
  await new Promise((r) => server?.close(r));
});

const busca = async (q: string) =>
  (
    await http
      .get(`/api/v1/fiscal/ncm?q=${encodeURIComponent(q)}`)
      .set('Host', HOST)
      .set('Cookie', cookie)
      .expect(200)
  ).body as { code: string; description: string }[];

describe('tabela NCM oficial no Comandou', () => {
  it('primeira busca baixa a tabela; depois acha por palavra (sem acento) e por código', async () => {
    await busca('preparacoes');
    await app.get(NcmService).aguardar();
    expect(downloads).toBe(1);
    const st = await app.get(NcmService).status();
    expect(st).toMatchObject({ version: 'Vigente a partir de 01/04/2025', last_error: null });
    expect(st!.rows).toBeGreaterThan(1000);

    const porPalavra = await busca('preparacoes alimenticias outras');
    expect(porPalavra).toContainEqual({
      code: '21069090',
      description:
        'Preparações alimentícias não especificadas nem compreendidas noutras posições. › Outras',
    });
    const porCodigo = await busca('2202.99');
    expect(porCodigo.map((r) => r.code)).toContain('22029900');
    // Os NCM comuns do cardápio continuam na frente, sem repetir.
    const codes = porCodigo.map((r) => r.code);
    expect(new Set(codes).size).toBe(codes.length);
  });

  it('tabela nova que veio errada não apaga a guardada', async () => {
    broken = true;
    await ownerQuery(
      `UPDATE platform_ncm_meta SET loaded_at = now() - interval '40 days', tried_at = NULL`,
    );
    await app.get(NcmService).aguardar();
    expect(downloads).toBe(2);
    const st = await app.get(NcmService).status();
    expect(st!.last_error).toMatch(/lista de NCM/);
    expect(st!.rows).toBeGreaterThan(1000);
    expect((await busca('2106.90.90')).map((r) => r.code)).toContain('21069090');
    // Falhou há pouco: não tenta de novo na hora.
    await app.get(NcmService).aguardar();
    expect(downloads).toBe(2);
  });
});
