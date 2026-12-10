import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/bootstrap';
import { hashPassword } from '../src/auth/password';
import { seal } from '../src/common/secret-box';
import { totpContext } from '../src/platform/platform-auth';
import { newTotpSecret, totpCode, totpStep } from '../src/platform/totp';
import { PLATFORM_URL, testEnv } from './env';
import { Fixture, ownerQuery, PASSWORD, seedTwoTenants } from './fixtures';

/**
 * Conversa do restaurante com a Comandou: o dono escreve pela aba Suporte, o Super Admin vê em
 * Conversas, responde, e cada lado só enxerga o que é dele.
 */
const ADMIN_HOST = 'admin.comandou.test';
const HOST_A = 'sd-a.comandou.test';
const HOST_B = 'sd-b.comandou.test';
const CSRF = { 'X-Comandou-Request': '1' };
const KEY = randomBytes(32).toString('base64');
const SECRET = newTotpSecret();
// Menor PNG válido (1x1).
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

let app: INestApplication;
let http: ReturnType<typeof request>;
let fx: Fixture;
let admin = '';
let ownerA = '';
let ownerB = '';
let waiterA = '';

async function login(host: string, email: string) {
  const res = await http
    .post('/api/v1/auth/login')
    .set('Host', host)
    .set(CSRF)
    .send({ email, password: PASSWORD })
    .expect(200);
  const raw = res.headers['set-cookie'] as unknown as string[];
  return raw.find((c) => c.startsWith('cm_sid='))!.split(';')[0]!;
}
const tget = (host: string, c: string, url: string) =>
  http.get(`/api/v1${url}`).set('Host', host).set('Cookie', c);
const tpost = (host: string, c: string, url: string, b: object = {}) =>
  http.post(`/api/v1${url}`).set('Host', host).set(CSRF).set('Cookie', c).send(b);
const pget = (url: string) =>
  http.get(`/api/v1/platform/support${url}`).set('Host', ADMIN_HOST).set('Cookie', admin);
const ppost = (url: string, b: object = {}) =>
  http
    .post(`/api/v1/platform/support${url}`)
    .set('Host', ADMIN_HOST)
    .set(CSRF)
    .set('Cookie', admin)
    .send(b);

beforeAll(async () => {
  fx = await seedTwoTenants('sd');
  const [{ id }] = await ownerQuery<{ id: string }>(
    `INSERT INTO platform_admins (email, name, password_hash, totp_secret_enc)
     VALUES ('suporte@plataforma.test', 'David', $1, '\\x00') RETURNING id`,
    [await hashPassword('senha-super-admin-123')],
  );
  await ownerQuery(`UPDATE platform_admins SET totp_secret_enc = $2 WHERE id = $1`, [
    id,
    seal(KEY, SECRET, totpContext(id)),
  ]);
  app = await createApp(
    testEnv({
      AUTH_LOGIN_RATE_LIMIT: '1000',
      PLATFORM_DATABASE_URL: PLATFORM_URL,
      INTEGRATIONS_KEY: KEY,
      // Tratamento do áudio com o programa falso (o de verdade, em Python, tem o teste dele).
      VOICE_ENHANCE: 'on',
      VOICE_ENHANCE_COMMAND: process.execPath,
      VOICE_ENHANCE_SCRIPT: join(__dirname, 'fake-voice-enhancer.mjs'),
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
      email: 'suporte@plataforma.test',
      password: 'senha-super-admin-123',
      code: totpCode(SECRET, totpStep()),
    })
    .expect(200);
  admin = (r.headers['set-cookie'] as unknown as string[])
    .find((c) => c.startsWith('cm_admin='))!
    .split(';')[0]!;
  ownerA = await login(HOST_A, 'admin@sd-a.test');
  ownerB = await login(HOST_B, 'admin@sd-b.test');
  waiterA = await login(HOST_A, 'garcom@sd-a.test');
});

afterAll(async () => {
  await app?.close();
});

describe('Conversa do restaurante com a Comandou', () => {
  it('começa vazia e só dono/gerente entram', async () => {
    const s = await tget(HOST_A, ownerA, '/help/chat').expect(200);
    expect(s.body.messages).toEqual([]);
    expect(s.body.unread).toBe(0);
    await tget(HOST_A, waiterA, '/help/chat').expect(403);
  });

  it('o dono manda texto e foto; o painel vê com o nome de quem escreveu', async () => {
    await tpost(HOST_A, ownerA, '/help/chat/messages', { body: 'Oi, a impressora parou' }).expect(
      201,
    );
    const up = await http
      .post('/api/v1/help/chat/files?w=1&h=1')
      .set('Host', HOST_A)
      .set(CSRF)
      .set('Cookie', ownerA)
      .set('Content-Type', 'image/png')
      .send(PNG)
      .expect(201);
    const m = await tpost(HOST_A, ownerA, '/help/chat/messages', { fileId: up.body.id }).expect(
      201,
    );
    expect(m.body.file.url).toBe(`/api/v1/help/chat/files/${up.body.id}`);
    // O mesmo arquivo não vai em duas mensagens.
    await tpost(HOST_A, ownerA, '/help/chat/messages', { fileId: up.body.id }).expect(422);
    await tget(HOST_A, ownerA, `/help/chat/files/${up.body.id}`).expect(200);
    // Outro restaurante não abre a foto.
    await tget(HOST_B, ownerB, `/help/chat/files/${up.body.id}`).expect(404);

    const unread = await pget('/unread').expect(200);
    expect(unread.body).toEqual({ chats: 1, messages: 2 });
    const list = await pget('').expect(200);
    const row = list.body.find((c: { tenantId: string }) => c.tenantId === fx.tenantA);
    expect(row).toMatchObject({ name: expect.any(String), unread: 2, lastPreview: 'Foto' });
    expect(list.body.some((c: { tenantId: string }) => c.tenantId === fx.tenantB)).toBe(false);

    const d = await pget(`/${fx.tenantA}`).expect(200);
    expect(d.body.tenant.id).toBe(fx.tenantA);
    expect(d.body.messages).toHaveLength(2);
    expect(d.body.messages[0]).toMatchObject({ sender: 'tenant', body: 'Oi, a impressora parou' });
    expect(d.body.messages[0].authorName).toBeTruthy();
    expect(d.body.messages[1].file.url).toBe(`/api/v1/platform/support/files/${up.body.id}`);
    await pget(`/files/${up.body.id}`).expect(200);
  });

  it('o painel responde, marca como lida e o restaurante vê a resposta', async () => {
    await ppost(`/${fx.tenantA}/read`).expect(200);
    expect((await pget('/unread')).body.chats).toBe(0);
    const r = await ppost(`/${fx.tenantA}/messages`, { body: 'Já vamos ver!' }).expect(201);
    expect(r.body).toMatchObject({ sender: 'admin', authorName: 'David' });

    const u = await tget(HOST_A, ownerA, '/help/chat/unread').expect(200);
    expect(u.body).toMatchObject({ available: true, unread: 1 });
    const s = await tget(HOST_A, ownerA, '/help/chat').expect(200);
    expect(s.body.messages.at(-1)).toMatchObject({ sender: 'admin', body: 'Já vamos ver!' });
    expect(s.body.otherReadAt).toBeTruthy();
    await tpost(HOST_A, ownerA, '/help/chat/read').expect(200);
    expect((await tget(HOST_A, ownerA, '/help/chat/unread')).body.unread).toBe(0);
    // O outro restaurante continua sem nada.
    expect((await tget(HOST_B, ownerB, '/help/chat')).body.messages).toEqual([]);
  });

  it('o painel começa conversa com qualquer restaurante e encerra; nova mensagem reabre', async () => {
    await ppost(`/${fx.tenantB}/messages`, { body: 'Bem-vindo à Comandou' }).expect(201);
    expect((await tget(HOST_B, ownerB, '/help/chat/unread')).body.unread).toBe(1);
    await http
      .patch(`/api/v1/platform/support/${fx.tenantA}`)
      .set('Host', ADMIN_HOST)
      .set(CSRF)
      .set('Cookie', admin)
      .send({ status: 'closed' })
      .expect(200);
    let closed = await pget('?status=closed').expect(200);
    expect(closed.body.map((c: { tenantId: string }) => c.tenantId)).toContain(fx.tenantA);
    await tpost(HOST_A, ownerA, '/help/chat/messages', { body: 'Voltou a parar' }).expect(201);
    closed = await pget('?status=closed').expect(200);
    expect(closed.body.map((c: { tenantId: string }) => c.tenantId)).not.toContain(fx.tenantA);
  });

  it('a mensagem leva o chamado junto; chamado de outro restaurante não entra', async () => {
    const tk = await tpost(HOST_A, ownerA, '/support/tickets', {
      title: 'Impressora não imprime',
      description: 'Desde ontem a impressora da cozinha não sai nada.',
      kind: 'bug',
      urgency: 'high',
    }).expect(201);
    const other = await tpost(HOST_B, ownerB, '/support/tickets', {
      title: 'Outro restaurante',
      description: 'Chamado que não é do restaurante A.',
      kind: 'question',
      urgency: 'low',
    }).expect(201);
    // Sem texto: a mensagem diz de qual chamado é.
    const m = await tpost(HOST_A, ownerA, '/help/chat/messages', { ticketId: tk.body.id }).expect(
      201,
    );
    expect(m.body.body).toMatch(/^Sobre o chamado #CH-\d{4}$/);
    expect(m.body.ticket).toMatchObject({ id: tk.body.id, title: 'Impressora não imprime' });
    const d = await pget(`/${fx.tenantA}`).expect(200);
    expect(d.body.messages.at(-1).ticket.id).toBe(tk.body.id);
    expect(d.body.tenant).toHaveProperty('planName');
    await tpost(HOST_A, ownerA, '/help/chat/messages', {
      body: 'olha esse',
      ticketId: other.body.id,
    }).expect(422);
    // O painel também cita o chamado na resposta.
    const r = await ppost(`/${fx.tenantA}/messages`, {
      body: 'Já estamos vendo',
      ticketId: tk.body.id,
    }).expect(201);
    expect(r.body.ticket.code).toMatch(/^#CH-/);
  });

  it('documento (0.353): os dois lados mandam qualquer arquivo, baixado como anexo', async () => {
    const DOC = 'application/vnd.comandou.file';
    const PDF = Buffer.from('%PDF-1.4\n%%EOF');
    const ZIP = Buffer.concat([Buffer.from('PK\x03\x04', 'latin1'), Buffer.alloc(100, 2)]);
    const up = (host: string, cookie: string, url: string, body: Buffer, type = DOC) =>
      http
        .post(`/api/v1${url}`)
        .set('Host', host)
        .set(CSRF)
        .set('Cookie', cookie)
        .set('Content-Type', type)
        .send(body);
    await up(HOST_A, waiterA, '/help/chat/documents?name=a.pdf', PDF).expect(403);
    await up(HOST_A, ownerA, '/help/chat/files', PDF).expect(415);
    const mine = await up(HOST_A, ownerA, '/help/chat/documents?name=Relat%C3%B3rio.pdf', PDF);
    expect(mine.status).toBe(201);
    expect(mine.body.kind).toBe('document');
    const m = await tpost(HOST_A, ownerA, '/help/chat/messages', { fileId: mine.body.id }).expect(
      201,
    );
    expect(m.body.file).toMatchObject({ kind: 'document', name: 'Relatório.pdf' });
    const got = await tget(HOST_A, ownerA, `/help/chat/files/${mine.body.id}`).expect(200);
    expect(got.headers['content-disposition']).toMatch(/^inline; /);
    await tget(HOST_B, ownerB, `/help/chat/files/${mine.body.id}`).expect(404);
    const p = await pget(`/files/${mine.body.id}`).expect(200);
    expect(p.headers['content-type']).toMatch(/^application\/pdf/);
    expect(
      (await pget('')).body.find((c: { tenantId: string }) => c.tenantId === fx.tenantA),
    ).toMatchObject({ lastPreview: 'Arquivo' });

    // O painel manda um ZIP; o restaurante baixa como anexo, com o nome.
    const sent = await up(
      ADMIN_HOST,
      admin,
      `/platform/support/${fx.tenantA}/documents?name=logs.zip`,
      ZIP,
    );
    expect(sent.status).toBe(201);
    const r = await ppost(`/${fx.tenantA}/messages`, { fileId: sent.body.id }).expect(201);
    expect(r.body.file).toMatchObject({
      kind: 'document',
      name: 'logs.zip',
      mime: 'application/zip',
    });
    const z = await tget(HOST_A, ownerA, `/help/chat/files/${sent.body.id}`).expect(200);
    expect(z.headers['content-disposition']).toMatch(/^attachment; filename="logs.zip"/);
    // Sem o login do painel, o mesmo caminho não sobe nada.
    await http
      .post(`/api/v1/platform/support/${fx.tenantA}/documents?name=x.zip`)
      .set('Host', ADMIN_HOST)
      .set(CSRF)
      .set('Content-Type', DOC)
      .send(ZIP)
      .expect(401);
    await up(
      ADMIN_HOST,
      admin,
      '/platform/support/00000000-0000-4000-8000-000000000000/documents',
      ZIP,
    ).expect(404);
  });

  it('nota de voz (0.386): os dois lados gravam e o áudio chega tratado, com a duração', async () => {
    const up = (host: string, cookie: string, url: string, body: Buffer, type: string) =>
      http
        .post(`/api/v1${url}`)
        .set('Host', host)
        .set(CSRF)
        .set('Cookie', cookie)
        .set('Content-Type', type)
        .send(body);
    const OGG = Buffer.concat([Buffer.from('OggS'), Buffer.alloc(60, 1)]);
    const WEBM = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(60, 2)]);

    // O garçom não entra; o que não é áudio de verdade é recusado.
    await up(HOST_A, waiterA, '/help/chat/files?seconds=5', OGG, 'audio/ogg').expect(403);
    await up(HOST_A, ownerA, '/help/chat/files', Buffer.from('<html>'), 'audio/ogg').expect(422);

    const mine = await up(HOST_A, ownerA, '/help/chat/files?seconds=9', OGG, 'audio/ogg');
    expect(mine.status).toBe(201);
    expect(mine.body.kind).toBe('audio');
    const m = await tpost(HOST_A, ownerA, '/help/chat/messages', { fileId: mine.body.id }).expect(
      201,
    );
    // A duração é a do áudio tratado (o silêncio do começo e do fim sai).
    expect(m.body.file).toMatchObject({ kind: 'audio', seconds: 7 });
    const got = await tget(HOST_A, ownerA, `/help/chat/files/${mine.body.id}`).expect(200);
    expect(got.headers['content-type']).toMatch(/^audio\/ogg/);
    expect(got.headers['content-disposition']).toBeUndefined();
    expect(Buffer.from(got.body as Buffer).toString('latin1')).toContain('TRATADO:ogg');
    await tget(HOST_B, ownerB, `/help/chat/files/${mine.body.id}`).expect(404);
    expect(
      (await pget('')).body.find((c: { tenantId: string }) => c.tenantId === fx.tenantA),
    ).toMatchObject({ lastPreview: 'Áudio' });

    // O painel grava do Chrome (WebM): sai tratado do mesmo jeito.
    const sent = await up(
      ADMIN_HOST,
      admin,
      `/platform/support/${fx.tenantA}/files?seconds=3`,
      WEBM,
      'audio/webm',
    );
    expect(sent.status).toBe(201);
    const r = await ppost(`/${fx.tenantA}/messages`, { fileId: sent.body.id }).expect(201);
    expect(r.body.file).toMatchObject({ kind: 'audio', seconds: 7 });
    const p = await pget(`/files/${sent.body.id}`).expect(200);
    expect(p.headers['content-type']).toMatch(/^audio\/ogg/);

    // O tratamento falhou: vai o áudio como gravou, com a duração que a tela mandou.
    const raw = Buffer.concat([OGG, Buffer.from('FALHA')]);
    const plain = await up(HOST_A, ownerA, '/help/chat/files?seconds=4', raw, 'audio/ogg');
    expect(plain.status).toBe(201);
    const pm = await tpost(HOST_A, ownerA, '/help/chat/messages', { fileId: plain.body.id }).expect(
      201,
    );
    expect(pm.body.file).toMatchObject({ kind: 'audio', seconds: 4 });
    const back = await tget(HOST_A, ownerA, `/help/chat/files/${plain.body.id}`).expect(200);
    expect(Buffer.compare(Buffer.from(back.body as Buffer), raw)).toBe(0);
  });

  it('sem login do painel não entra; restaurante inexistente dá 404', async () => {
    await http.get('/api/v1/platform/support').set('Host', ADMIN_HOST).expect(401);
    await ppost('/00000000-0000-4000-8000-000000000000/messages', { body: 'x' }).expect(404);
  });
});
