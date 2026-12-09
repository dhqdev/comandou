import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashPassword } from '../src/auth/password';
import { createApp } from '../src/bootstrap';
import { seal } from '../src/common/secret-box';
import { totpContext } from '../src/platform/platform-auth';
import { newTotpSecret, totpCode, totpStep } from '../src/platform/totp';
import { PLATFORM_URL, testEnv } from './env';
import { ownerQuery, PASSWORD, seedTwoTenants } from './fixtures';

/**
 * Consulta de CNPJ pelo CNPJá (0.381): chave em Super Admin › Credenciais (cifrada, Testar e
 * Conferir todas), consulta comercial com Simples e inscrição estadual, consulta aberta sem chave
 * ou quando a comercial cai, rotas do restaurante, do painel e do site (que devolve menos), CNPJ
 * inválido e desconhecido. CNPJá falso (comercial e aberto) num servidor local.
 */
const ADMIN_HOST = 'admin.comandou.test';
const HOST_A = 'cnpj-a.comandou.test';
const SITE_HOST = 'comandou.test';
const CSRF = { 'X-Comandou-Request': '1' };
const KEY = randomBytes(32).toString('base64');
const SECRET = newTotpSecret();
const CNPJA_KEY = 'chave-cnpja-de-teste-1234';
const KNOWN = '11222333000181';
const BB = '00000000000191'; // o Testar consulta este

let app: INestApplication;
let http: ReturnType<typeof request>;
let admin = '';
let owner = '';
let waiter = '';
const servers: Server[] = [];
const hits: { kind: 'paid' | 'open' | 'brasilapi'; path: string; auth: string }[] = [];
let paidDown = false;
let openDown = false;
const RESERVA = '45272839000117'; // só a BrasilAPI conhece (com a aberta parada)

const body = (taxId: string) => ({
  taxId,
  alias: 'Lanches do Teste',
  status: { id: 2, text: 'Ativa' },
  company: {
    name: 'LANCHES DO TESTE LTDA',
    simples: { optant: true },
    simei: { optant: false },
  },
  address: {
    municipality: 4106902,
    street: 'Rua XV de Novembro',
    number: '100',
    district: 'Centro',
    city: 'Curitiba',
    state: 'PR',
    zip: '80020310',
  },
  phones: [{ area: '41', number: '33334444' }],
  emails: [{ address: 'contato@lanches.test' }],
  mainActivity: { id: 5611203, text: 'Lanchonetes' },
  registrations: [{ number: '90.123.456-78', state: 'PR', enabled: true }],
});

function cnpja(kind: 'paid' | 'open') {
  return (req: IncomingMessage, res: ServerResponse) => {
    const url = new URL(req.url!, 'http://x');
    hits.push({ kind, path: url.pathname + url.search, auth: String(req.headers.authorization) });
    const m = /^\/office\/([0-9A-Z]{14})$/.exec(url.pathname);
    const send = (code: number, b: unknown) => {
      res.writeHead(code, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(b));
    };
    if (kind === 'open' && openDown) return send(429, { message: 'limite' });
    if (kind === 'paid') {
      if (paidDown) return send(503, { message: 'fora' });
      if (req.headers.authorization !== CNPJA_KEY) return send(401, { message: 'chave' });
    }
    if (!m) return send(400, { message: 'cnpj' });
    if (m[1] !== KNOWN && m[1] !== BB) return send(404, { message: 'não achou' });
    const b = body(m[1]);
    // A consulta aberta não traz Simples nem inscrições.
    if (kind === 'open') {
      delete (b.company as Record<string, unknown>).simples;
      delete (b.company as Record<string, unknown>).simei;
      (b as Record<string, unknown>).registrations = [];
    }
    send(200, b);
  };
}

/** BrasilAPI falsa (GET /api/cnpj/v1/{cnpj}), no formato dos dados abertos da Receita. */
function brasilApi(req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url!, 'http://x');
  hits.push({ kind: 'brasilapi', path: url.pathname, auth: String(req.headers.authorization) });
  const m = /^\/api\/cnpj\/v1\/(\d{14})$/.exec(url.pathname);
  res.writeHead(m?.[1] === RESERVA ? 200 : 404, { 'Content-Type': 'application/json' });
  res.end(
    JSON.stringify(
      m?.[1] === RESERVA
        ? {
            cnpj: RESERVA,
            razao_social: 'PADARIA RESERVA LTDA',
            nome_fantasia: 'PADARIA RESERVA',
            situacao_cadastral: 2,
            uf: 'MG',
            municipio: 'BELO HORIZONTE',
            codigo_municipio_ibge: 3106200,
            logradouro: 'AFONSO PENA',
            descricao_tipo_de_logradouro: 'AVENIDA',
            numero: '500',
            bairro: 'CENTRO',
            cep: '30130001',
            ddd_telefone_1: '3132221111',
            opcao_pelo_simples: true,
            opcao_pelo_mei: false,
          }
        : { message: 'CNPJ não encontrado.', type: 'not_found' },
    ),
  );
}

async function serve(h: (req: IncomingMessage, res: ServerResponse) => void) {
  const s = createServer(h);
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
  servers.push(s);
  return `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
}

const cookieOf = (r: request.Response, name: string) =>
  (r.headers['set-cookie'] as unknown as string[])
    .find((c) => c.startsWith(`${name}=`))!
    .split(';')[0]!;

async function staff(email: string) {
  const r = await http
    .post('/api/v1/auth/login')
    .set('Host', HOST_A)
    .set(CSRF)
    .send({ email, password: PASSWORD })
    .expect(200);
  return cookieOf(r, 'cm_sid');
}

const tenantGet = (cookie: string, path: string) =>
  http.get(`/api/v1${path}`).set('Host', HOST_A).set('Cookie', cookie);
const panelGet = (path: string) =>
  http.get(`/api/v1/platform${path}`).set('Host', ADMIN_HOST).set('Cookie', admin);
const panelSend = (method: 'put' | 'post', path: string, b: object = {}) =>
  http[method](`/api/v1/platform${path}`)
    .set('Host', ADMIN_HOST)
    .set('Cookie', admin)
    .set(CSRF)
    .send(b);

beforeAll(async () => {
  await ownerQuery(`DELETE FROM platform_credentials WHERE name = 'cnpja'`);
  await seedTwoTenants('cnpj');
  const [row] = await ownerQuery<{ id: string }>(
    `INSERT INTO platform_admins (email, name, password_hash, totp_secret_enc)
     VALUES ('cnpj@plataforma.test', 'David', $1, '\\x00') RETURNING id`,
    [await hashPassword('senha-super-admin-123')],
  );
  await ownerQuery(`UPDATE platform_admins SET totp_secret_enc = $2 WHERE id = $1`, [
    row!.id,
    seal(KEY, SECRET, totpContext(row!.id)),
  ]);
  const paidUrl = await serve(cnpja('paid'));
  const openUrl = await serve(cnpja('open'));
  const brasilUrl = await serve(brasilApi);
  app = await createApp(
    testEnv({
      AUTH_LOGIN_RATE_LIMIT: '1000',
      PLATFORM_DATABASE_URL: PLATFORM_URL,
      INTEGRATIONS_KEY: KEY,
      CNPJA_API_URL: paidUrl,
      CNPJA_OPEN_URL: openUrl,
      BRASILAPI_URL: brasilUrl,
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
      email: 'cnpj@plataforma.test',
      password: 'senha-super-admin-123',
      code: totpCode(SECRET, totpStep()),
    })
    .expect(200);
  admin = cookieOf(r, 'cm_admin');
  owner = await staff('admin@cnpj-a.test');
  waiter = await staff('garcom@cnpj-a.test');
});

afterAll(async () => {
  await ownerQuery(`DELETE FROM platform_credentials WHERE name = 'cnpja'`).catch(() => {});
  await app?.close();
  for (const s of servers) await new Promise((r) => s.close(r));
});

describe('Consulta de CNPJ (CNPJá)', () => {
  it('sem a chave usa a consulta aberta (sem Simples nem inscrição estadual)', async () => {
    const r = (await tenantGet(owner, `/cnpj/${KNOWN}`).expect(200)).body;
    expect(r).toMatchObject({
      razaoSocial: 'LANCHES DO TESTE LTDA',
      nomeFantasia: 'Lanches do Teste',
      fonte: 'cnpja_aberta',
      simples: null,
      inscricaoEstadual: null,
      telefone: '(41) 3333-4444',
    });
    expect(r.endereco).toMatchObject({ municipio: 'Curitiba', uf: 'PR', ibge: '4106902' });
    expect(hits.at(-1)).toMatchObject({ kind: 'open', path: `/office/${KNOWN}` });
  });

  it('aberta parada ou no limite: a BrasilAPI responde no lugar (sem a inscrição estadual)', async () => {
    openDown = true;
    try {
      const r = (await tenantGet(owner, `/cnpj/${RESERVA}`).expect(200)).body;
      expect(r).toMatchObject({
        razaoSocial: 'PADARIA RESERVA LTDA',
        fonte: 'brasilapi',
        simples: true,
        regimeTributario: 1,
        inscricaoEstadual: null,
        telefone: '(31) 3222-1111',
      });
      expect(r.endereco).toMatchObject({
        logradouro: 'Avenida Afonso Pena',
        municipio: 'Belo Horizonte',
        uf: 'MG',
        ibge: '3106200',
      });
      expect(hits.at(-1)).toMatchObject({ kind: 'brasilapi', path: `/api/cnpj/v1/${RESERVA}` });
      // Desconhecido nas duas: 404 (a Receita não conhece).
      await tenantGet(owner, '/cnpj/12345678000195').expect(404);
    } finally {
      openDown = false;
    }
  });

  it('garçom não consulta; CNPJ inválido é 422 e o desconhecido 404', async () => {
    await tenantGet(waiter, `/cnpj/${KNOWN}`).expect(403);
    await tenantGet(owner, '/cnpj/11222333000182').expect(422);
    await tenantGet(owner, '/cnpj/12345678000195').expect(404);
  });

  it('chave em Credenciais: testa, salva cifrada, mostra só o final e confere', async () => {
    const bad = (await panelSend('post', '/credentials/cnpja/test', { token: 'errada-123' })).body;
    expect(bad.ok).toBe(false);
    const good = (await panelSend('post', '/credentials/cnpja/test', { token: CNPJA_KEY })).body;
    expect(good).toMatchObject({ ok: true, name: 'LANCHES DO TESTE LTDA' });
    await panelSend('put', '/credentials/cnpja', { token: 'curta' }).expect(400);
    const st = (await panelSend('put', '/credentials/cnpja', { token: CNPJA_KEY }).expect(200))
      .body;
    const item = st.items.find((i: { id: string }) => i.id === 'cnpja');
    expect(item).toMatchObject({ configured: true, last4: '1234' });
    expect(JSON.stringify(st)).not.toContain(CNPJA_KEY);
    const [row] = await ownerQuery<{ v: Buffer }>(
      `SELECT value_enc AS v FROM platform_credentials WHERE name = 'cnpja'`,
    );
    expect(row!.v.toString('utf8')).not.toContain(CNPJA_KEY);
    const check = (await panelSend('post', '/credentials/check').expect(200)).body;
    expect(check.results.find((x: { id: string }) => x.id === 'cnpja')).toMatchObject({
      ok: true,
    });
  });

  it('com a chave: Simples, MEI e a inscrição estadual do estado; painel e cache', async () => {
    // A resposta da consulta aberta ficou na memória: outro CNPJ para ir à comercial.
    const r = (await panelGet(`/cnpj/${BB}`).expect(200)).body;
    expect(r).toMatchObject({
      fonte: 'cnpja',
      simples: true,
      mei: false,
      regimeTributario: 1,
      inscricaoEstadual: '9012345678',
    });
    const last = hits.at(-1)!;
    expect(last).toMatchObject({ kind: 'paid', auth: CNPJA_KEY });
    expect(last.path).toMatch(/simples=true/);
    expect(last.path).toMatch(/registrations=BR/);
    const n = hits.length;
    await panelGet(`/cnpj/${BB}`).expect(200);
    expect(hits.length).toBe(n); // da memória, sem gastar outra consulta
    // Painel sem a sessão do Super Admin: 401.
    await http.get(`/api/v1/platform/cnpj/${BB}`).set('Host', ADMIN_HOST).expect(401);
  });

  it('a nota fiscal preenche a empresa pelo CNPJá', async () => {
    const r = (await tenantGet(owner, `/fiscal/cnpj/${BB}`).expect(200)).body;
    expect(r).toMatchObject({
      nome: 'LANCHES DO TESTE LTDA',
      nomeFantasia: 'Lanches do Teste',
      inscricaoEstadual: '9012345678',
      municipio: 'Curitiba',
      uf: 'PR',
      cep: '80020310',
      ibge: '4106902',
      telefone: '(41) 3333-4444',
      email: 'contato@lanches.test',
      regimeTributario: 1,
    });
  });

  it('comercial fora do ar: cai na aberta; site devolve só o que a criação usa', async () => {
    paidDown = true;
    try {
      const other = '11444777000161';
      // Desconhecido nos dois: 404 depois de tentar as duas.
      await tenantGet(owner, `/cnpj/${other}`).expect(404);
      expect(hits.slice(-2).map((h) => h.kind)).toEqual(['paid', 'open']);
    } finally {
      paidDown = false;
    }
    const site = (
      await http.get(`/api/v1/public/site/cnpj/${KNOWN}`).set('Host', SITE_HOST).expect(200)
    ).body;
    expect(site).toMatchObject({ razaoSocial: 'LANCHES DO TESTE LTDA', ativa: true });
    expect(site.endereco).toMatchObject({ uf: 'PR' });
    expect(site).not.toHaveProperty('telefone');
    expect(site).not.toHaveProperty('email');
    expect(site).not.toHaveProperty('inscricoes');
  });
});
