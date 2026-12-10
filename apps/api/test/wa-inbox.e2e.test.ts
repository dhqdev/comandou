import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { createServer, Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/bootstrap';
import { WaInboxService } from '../src/messaging/wa-inbox.service';
import {
  WhatsAppInboundService,
  type WhatsAppInbound,
} from '../src/messaging/whatsapp-inbound.service';
import { testEnv } from './env';
import { Fixture, PASSWORD, ownerQuery, seedTwoTenants } from './fixtures';

/**
 * Caixa de conversas do WhatsApp (0.303): o que o cliente manda (texto, áudio, foto), o que a
 * loja responde pelo celular, a IA e os avisos entram na conversa; a equipe responde por texto e
 * áudio, assume e devolve para a IA. Gateway falso no lugar do whatsapp-gateway.
 */
const HOST_A = 'wab-a.comandou.test';
const HOST_B = 'wab-b.comandou.test';
const CSRF = { 'X-Comandou-Request': '1' };
const GW_TOKEN = 'token-interno-gateway-de-teste-456';
const CUSTOMER = '5511987654321';
const LID = '123456789012345@lid';
const OGG = Buffer.concat([Buffer.from('OggS'), Buffer.alloc(200, 7)]);
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 1, 2, 3]);

const gw: { action: string; body: Record<string, unknown> }[] = [];
let app: INestApplication;
let gateway: Server;
let fx: Fixture;
let http: ReturnType<typeof request>;
const cookies: Record<string, string> = {};

const hostOf = (w: string) => (w.endsWith('B') ? HOST_B : HOST_A);
const get = (w: string, url: string) =>
  http
    .get(`/api/v1${url}`)
    .set('Host', hostOf(w))
    .set('Cookie', cookies[w] ?? '');
const post = (w: string, url: string, body: object = {}) =>
  http
    .post(`/api/v1${url}`)
    .set('Host', hostOf(w))
    .set('Cookie', cookies[w] ?? '')
    .set(CSRF)
    .send(body);
const put = (w: string, url: string, body: object) =>
  http
    .put(`/api/v1${url}`)
    .set('Host', hostOf(w))
    .set('Cookie', cookies[w] ?? '')
    .set(CSRF)
    .send(body);
const inbound = (body: object) =>
  http
    .post('/api/v1/internal/whatsapp/inbound')
    .set('Authorization', `Bearer ${GW_TOKEN}`)
    .set('Content-Type', 'application/vnd.comandou.wa+json')
    .send(JSON.stringify(body));
const msg = (id: string, extra: Partial<WhatsAppInbound> & Record<string, unknown> = {}) => ({
  tenantId: fx.tenantA,
  id,
  jid: LID,
  from: CUSTOMER,
  kind: 'text',
  text: 'Oi, ainda tem pizza?',
  pushName: 'Ana Cliente',
  timestamp: new Date(Date.now() - 1000).toISOString(),
  ...extra,
});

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

type Chat = {
  id: string;
  key: string;
  name: string | null;
  unread: number;
  lastPreview: string;
  lastAuthor: string;
  aiPaused: boolean;
};
type Msg = {
  id: string;
  author: string;
  kind: string;
  body: string;
  status: string;
  staffName: string | null;
  media: { url: string; mime: string; seconds: number | null } | null;
  transcript: string | null;
  reactions: Record<string, string>;
};
const chats = async (w = 'adminA', qs = '') =>
  (await get(w, `/messaging/inbox/chats${qs}`).expect(200)).body as Chat[];
const messagesOf = async (id: string) =>
  (
    (await get('adminA', `/messaging/inbox/chats/${id}/messages`).expect(200)).body as {
      messages: Msg[];
    }
  ).messages;

beforeAll(async () => {
  gateway = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      const send = (code: number, b: unknown) => {
        res.writeHead(code, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(b));
      };
      if (req.headers.authorization !== `Bearer ${GW_TOKEN}`) return send(401, {});
      const m = /^\/v1\/sessions\/([0-9a-f-]{36})(?:\/([a-z]+))?$/.exec(req.url!);
      if (!m) return send(404, {});
      const action = m[2] ?? 'status';
      if (action === 'status' || action === 'start')
        return send(200, { status: 'connected', phone: '5511999990000' });
      const body = JSON.parse(raw || '{}') as Record<string, unknown>;
      gw.push({ action, body });
      // Foto do perfil: só o cliente principal tem (os outros escondem ou não têm).
      if (action === 'avatar')
        return send(
          200,
          body.jid === LID || body.to === CUSTOMER ? { data: JPEG.toString('base64') } : {},
        );
      // Agenda do celular da loja.
      if (action === 'contacts')
        return send(200, {
          contacts: [
            { phone: '5521988887777', name: 'Diego Agenda', jid: '5521988887777@s.whatsapp.net' },
            { phone: CUSTOMER, name: 'Ana da Agenda', jid: `${CUSTOMER}@s.whatsapp.net` },
            { phone: 'x', name: 'inválido', jid: 'x' },
          ],
        });
      if (action === 'messages' || action === 'media') {
        const to = (body.jid as string) ?? `${body.to as string}@s.whatsapp.net`;
        return send(200, { id: `GW${gw.length}`, jid: to });
      }
      send(200, { ok: true });
    });
  });
  await new Promise<void>((r) => gateway.listen(0, '127.0.0.1', r));
  fx = await seedTwoTenants('wab');
  app = await createApp(
    testEnv({
      AUTH_LOGIN_RATE_LIMIT: '1000',
      WHATSAPP_GATEWAY_URL: `http://127.0.0.1:${(gateway.address() as AddressInfo).port}`,
      WHATSAPP_GATEWAY_TOKEN: GW_TOKEN,
      // Nota de voz tratada pelo programa falso (o de verdade, em Python, tem o teste dele).
      VOICE_ENHANCE: 'on',
      VOICE_ENHANCE_COMMAND: process.execPath,
      VOICE_ENHANCE_SCRIPT: join(__dirname, 'fake-voice-enhancer.mjs'),
    }),
    { logger: false },
  );
  await app.listen(0, '127.0.0.1');
  http = request(app.getHttpServer());
  cookies.adminA = await login(HOST_A, 'admin@wab-a.test');
  cookies.adminB = await login(HOST_B, 'admin@wab-b.test');
  cookies.waiterA = await login(HOST_A, 'garcom@wab-a.test');
  await put('adminA', '/messaging/settings', { provider: 'baileys', enabled: true }).expect(200);
});
afterAll(async () => {
  await app?.close();
  await new Promise((r) => gateway?.close(r));
});

describe('caixa de conversas do WhatsApp', () => {
  let chatId = '';

  it('o que o cliente manda entra na conversa (texto, áudio e foto), na ordem e uma vez só', async () => {
    const answered: string[] = [];
    const off = app.get(WhatsAppInboundService).onMessage((m) => {
      answered.push(m.id);
    });
    await inbound(msg('IN1')).expect(202);
    await inbound(
      msg('IN2', {
        kind: 'audio',
        text: '',
        media: { mimetype: 'audio/ogg', data: OGG.toString('base64'), seconds: 7, ptt: true },
      }),
    ).expect(202);
    // Um "SVG" disfarçado de foto nunca vira arquivo servido pelo sistema.
    await inbound(
      msg('IN3', {
        kind: 'image',
        text: 'olha',
        media: {
          mimetype: 'image/svg+xml',
          data: Buffer.from('<svg onload="alert(1)"/>').toString('base64'),
        },
      }),
    ).expect(202);
    // A loja respondeu pelo celular: entra como "pelo celular" e a IA não é chamada.
    await inbound(msg('PH1', { fromMe: true, text: 'Tem sim!', pushName: 'Loja' })).expect(202);
    await app.get(WhatsAppInboundService).idle();
    off();
    expect(answered).toEqual(['IN1', 'IN2', 'IN3']);
    // A mesma mensagem gravada de novo (outra réplica, repetição) não duplica.
    await app.get(WaInboxService).recordIn({
      ...msg('IN1'),
      kind: 'text',
      timestamp: new Date(),
    } as WhatsAppInbound);

    const list = await chats();
    expect(list).toHaveLength(1);
    chatId = list[0]!.id;
    expect(list[0]).toMatchObject({
      key: CUSTOMER,
      name: 'Ana Cliente',
      lastAuthor: 'phone',
      lastPreview: 'Tem sim!',
      // Respondeu pelo celular: o contador zera, como no WhatsApp.
      unread: 0,
      aiPaused: false,
    });
    const ms = await messagesOf(chatId);
    expect(ms.map((m) => [m.author, m.kind, m.body])).toEqual([
      ['customer', 'text', 'Oi, ainda tem pizza?'],
      ['customer', 'audio', ''],
      ['customer', 'image', 'olha'],
      ['phone', 'text', 'Tem sim!'],
    ]);
    expect(ms[1]!.media).toMatchObject({ mime: 'audio/ogg', seconds: 7 });
    expect(ms[2]!.media).toBeNull();

    // O áudio toca no navegador (inteiro ou por pedaço, como o Safari pede).
    const url = ms[1]!.media!.url.replace('/api/v1', '');
    const full = await get('adminA', url).buffer(true).expect(200);
    expect(full.headers['content-type']).toBe('audio/ogg');
    expect(full.headers['x-content-type-options']).toBe('nosniff');
    expect(Buffer.compare(full.body as Buffer, OGG)).toBe(0);
    const part = await get('adminA', url).set('Range', 'bytes=0-3').buffer(true).expect(206);
    expect((part.body as Buffer).toString()).toBe('OggS');
  });

  it('abrir zera o contador e marca como lida no celular do cliente', async () => {
    await inbound(msg('IN4', { text: 'e calabresa?' })).expect(202);
    await app.get(WhatsAppInboundService).idle();
    expect((await chats())[0]).toMatchObject({ unread: 1, lastPreview: 'e calabresa?' });
    expect((await chats('adminA', '?filter=unread')).length).toBe(1);
    gw.length = 0;
    await post('adminA', `/messaging/inbox/chats/${chatId}/read`).expect(200);
    expect((await chats())[0]!.unread).toBe(0);
    expect(gw).toEqual([{ action: 'read', body: { jid: LID, id: 'IN4' } }]);
  });

  it('reação do cliente e da loja aparece na mensagem, sem virar mensagem nem chamar a IA', async () => {
    const answered: string[] = [];
    const off = app.get(WhatsAppInboundService).onMessage((m) => {
      answered.push(m.id);
    });
    const before = await chats();
    await inbound(msg('RE1', { kind: 'reaction', text: '👍', reactTo: 'IN1' })).expect(202);
    await inbound(
      msg('RE2', { kind: 'reaction', text: '❤️', reactTo: 'IN1', fromMe: true, pushName: null }),
    ).expect(202);
    // Reação a mensagem que não está na caixa: ignorada.
    await inbound(msg('RE3', { kind: 'reaction', text: '😂', reactTo: 'NAO-EXISTE' })).expect(202);
    await app.get(WhatsAppInboundService).idle();
    let ms = await messagesOf(chatId);
    expect(ms.find((m) => m.body === 'Oi, ainda tem pizza?')!.reactions).toEqual({
      customer: '👍',
      store: '❤️',
    });
    expect(ms.some((m) => m.kind === 'reaction')).toBe(false);
    expect(answered).toEqual([]);
    // A lista não muda (nem prévia, nem contador).
    expect((await chats())[0]).toMatchObject({
      lastPreview: before[0]!.lastPreview,
      unread: before[0]!.unread,
    });
    // Tirou a reação (emoji vazio): sai da mensagem.
    await inbound(msg('RE4', { kind: 'reaction', text: '', reactTo: 'IN1' })).expect(202);
    await app.get(WhatsAppInboundService).idle();
    ms = await messagesOf(chatId);
    expect(ms.find((m) => m.body === 'Oi, ainda tem pizza?')!.reactions).toEqual({ store: '❤️' });
    off();
  });

  it('a equipe responde por texto e áudio; a IA fica quieta e volta pelo botão', async () => {
    await ownerQuery(
      `INSERT INTO ai_agent_settings (tenant_id, whatsapp_enabled, handoff_minutes)
       VALUES ($1, false, 60)
       ON CONFLICT (tenant_id) DO UPDATE SET handoff_minutes = 60`,
      [fx.tenantA],
    );
    gw.length = 0;
    const sent = (
      await post('adminA', `/messaging/inbox/chats/${chatId}/messages`, {
        text: 'Tem sim, R$ 45',
      }).expect(201)
    ).body as Msg;
    expect(sent).toMatchObject({ author: 'staff', status: 'sent', staffName: 'Admin A' });
    expect(gw[0]).toMatchObject({ action: 'messages', body: { jid: LID, text: 'Tem sim, R$ 45' } });
    // Com a IA desligada, responder não mexe nela.
    expect((await chats())[0]!.aiPaused).toBe(false);

    await ownerQuery(`UPDATE ai_agent_settings SET whatsapp_enabled = true WHERE tenant_id = $1`, [
      fx.tenantA,
    ]);
    const up = (
      await http
        .post('/api/v1/messaging/inbox/uploads?seconds=4')
        .set('Host', HOST_A)
        .set('Cookie', cookies.adminA)
        .set(CSRF)
        .set('Content-Type', 'audio/ogg')
        .send(OGG)
        .expect(201)
    ).body as { id: string; kind: string };
    expect(up.kind).toBe('audio');
    const audio = (
      await post('adminA', `/messaging/inbox/chats/${chatId}/messages`, {
        mediaId: up.id,
      }).expect(201)
    ).body as Msg;
    expect(audio).toMatchObject({
      author: 'staff',
      kind: 'audio',
      media: { mime: 'audio/ogg', seconds: 4 },
    });
    // O mesmo arquivo não vai duas vezes.
    await post('adminA', `/messaging/inbox/chats/${chatId}/messages`, { mediaId: up.id }).expect(
      422,
    );
    expect(gw.at(-1)).toMatchObject({ action: 'media', body: { jid: LID, seconds: 4 } });
    expect(
      Buffer.from(gw.at(-1)!.body.data as string, 'base64')
        .subarray(0, 4)
        .toString(),
    ).toBe('OggS');
    // Com a IA ligada, quem respondeu assumiu: ela fica quieta (1 hora, o tempo da tela da IA).
    const c = (await get('adminA', `/messaging/inbox/chats/${chatId}`).expect(200)).body as Chat & {
      aiPausedUntil: string;
    };
    expect(c.aiPaused).toBe(true);
    const mins = (new Date(c.aiPausedUntil).getTime() - Date.now()) / 60_000;
    expect(mins).toBeGreaterThan(55);
    expect(mins).toBeLessThan(61);
    expect((await chats('adminA', '?filter=team')).length).toBe(1);

    expect(
      (await post('adminA', `/messaging/inbox/chats/${chatId}/ai`, { paused: false }).expect(200))
        .body,
    ).toMatchObject({ aiPaused: false });
    expect((await chats('adminA', '?filter=ai')).length).toBe(1);

    // Nota de voz gravada na tela (0.386): vai tratada, com a duração do áudio tratado. O áudio
    // anexado sem o `voice` (acima) segue como veio.
    const voice = (
      await http
        .post('/api/v1/messaging/inbox/uploads?seconds=9&voice=1')
        .set('Host', HOST_A)
        .set('Cookie', cookies.adminA)
        .set(CSRF)
        .set('Content-Type', 'audio/webm')
        .send(Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(60, 3)]))
        .expect(201)
    ).body as { id: string; kind: string };
    expect(voice.kind).toBe('audio');
    const treated = (
      await post('adminA', `/messaging/inbox/chats/${chatId}/messages`, {
        mediaId: voice.id,
      }).expect(201)
    ).body as Msg;
    expect(treated).toMatchObject({ kind: 'audio', media: { mime: 'audio/ogg', seconds: 7 } });
    expect(gw.at(-1)).toMatchObject({ action: 'media', body: { jid: LID, seconds: 7 } });
    expect(Buffer.from(gw.at(-1)!.body.data as string, 'base64').toString('latin1')).toContain(
      'TRATADO:webm',
    );

    // Arquivo que não é áudio nem foto: recusado antes de chegar ao WhatsApp.
    await http
      .post('/api/v1/messaging/inbox/uploads')
      .set('Host', HOST_A)
      .set('Cookie', cookies.adminA)
      .set(CSRF)
      .set('Content-Type', 'audio/ogg')
      .send(Buffer.from('<html>não</html>'))
      .expect(422);
  });

  it('vídeo e qualquer documento: chegam com o arquivo e a equipe manda (0.351)', async () => {
    const MP4 = Buffer.concat([
      Buffer.from([0, 0, 0, 24]),
      Buffer.from('ftypisom'),
      Buffer.alloc(40, 2),
    ]);
    const DOCX = Buffer.concat([Buffer.from('PK\x03\x04'), Buffer.alloc(40, 3)]);
    await inbound(
      msg('VD1', {
        kind: 'video',
        text: 'o lanche',
        media: { mimetype: 'video/mp4', data: MP4.toString('base64') },
      }),
    ).expect(202);
    await inbound(
      msg('DC1', {
        kind: 'document',
        text: 'Pedido da festa.xlsx',
        media: {
          mimetype: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          data: DOCX.toString('base64'),
          fileName: 'Pedido da festa.xlsx',
        },
      }),
    ).expect(202);
    // "Vídeo" que não é vídeo não vira arquivo.
    await inbound(
      msg('VD2', {
        kind: 'video',
        text: '',
        media: { mimetype: 'video/mp4', data: Buffer.from('<html>').toString('base64') },
      }),
    ).expect(202);
    await app.get(WhatsAppInboundService).idle();
    const ms = await messagesOf(chatId);
    const vd = ms.find((m) => m.body === 'o lanche')!;
    expect(vd).toMatchObject({ kind: 'video', media: { mime: 'video/mp4', bytes: MP4.length } });
    const dc = ms.find((m) => m.body === 'Pedido da festa.xlsx')!;
    expect(dc).toMatchObject({
      kind: 'document',
      media: {
        mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        name: 'Pedido da festa.xlsx',
      },
    });
    expect(ms.filter((m) => m.kind === 'video' && !m.media)).toHaveLength(1);
    // O vídeo toca (inline, por pedaço); o documento sempre baixa com o nome.
    const v = await get('adminA', vd.media!.url.replace('/api/v1', ''))
      .set('Range', 'bytes=0-7')
      .buffer(true)
      .expect(206);
    expect(v.headers['content-type']).toBe('video/mp4');
    expect(v.headers['content-disposition']).toBe('inline');
    const d = await get('adminA', dc.media!.url.replace('/api/v1', '')).buffer(true).expect(200);
    expect(d.headers['content-disposition']).toMatch(
      /^attachment; filename="Pedido da festa.xlsx"/,
    );
    expect(d.headers['x-content-type-options']).toBe('nosniff');

    // A equipe manda um documento qualquer (Word) e um vídeo (o gateway falso numera pela lista,
    // então ela não é zerada aqui: o id repetido seria a mesma mensagem).
    const up = (
      await http
        .post(`/api/v1/messaging/inbox/uploads?name=${encodeURIComponent('Cardápio.docx')}`)
        .set('Host', HOST_A)
        .set('Cookie', cookies.adminA)
        .set(CSRF)
        .set('Content-Type', 'application/vnd.comandou.file')
        .send(DOCX)
        .expect(201)
    ).body as { id: string; kind: string };
    expect(up.kind).toBe('document');
    const sentDoc = (
      await post('adminA', `/messaging/inbox/chats/${chatId}/messages`, {
        mediaId: up.id,
        text: 'segue',
      }).expect(201)
    ).body as Msg;
    expect(sentDoc).toMatchObject({ kind: 'document', media: { name: 'Cardápio.docx' } });
    expect(gw.at(-1)).toMatchObject({
      action: 'media',
      body: {
        kind: 'document',
        fileName: 'Cardápio.docx',
        mimetype: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        caption: 'segue',
      },
    });
    const upV = (
      await http
        .post('/api/v1/messaging/inbox/uploads?name=lanche.mp4')
        .set('Host', HOST_A)
        .set('Cookie', cookies.adminA)
        .set(CSRF)
        .set('Content-Type', 'video/mp4')
        .send(MP4)
        .expect(201)
    ).body as { id: string; kind: string };
    expect(upV.kind).toBe('video');
    await post('adminA', `/messaging/inbox/chats/${chatId}/messages`, { mediaId: upV.id }).expect(
      201,
    );
    expect(gw.at(-1)).toMatchObject({ action: 'media', body: { kind: 'video' } });
    // O tipo próprio de documento só vale nessa rota.
    await http
      .post('/api/v1/store/chat/files')
      .set('Host', HOST_A)
      .set('Cookie', cookies.adminA)
      .set(CSRF)
      .set('Content-Type', 'application/vnd.comandou.file')
      .send(DOCX)
      .expect(415);
  });

  it('a IA e os avisos automáticos aparecem na conversa com o autor certo', async () => {
    await app.get(WaInboxService).recordOut(fx.tenantA, {
      to: LID,
      key: CUSTOMER,
      author: 'ai',
      body: 'Oi! Sou a assistente da casa.',
      waId: 'AI1',
      ok: true,
    });
    await app.get(WaInboxService).recordOut(fx.tenantA, {
      to: CUSTOMER,
      jid: `${CUSTOMER}@s.whatsapp.net`,
      author: 'system',
      body: 'Pedido #12 saiu para entrega!',
      waId: 'SYS1',
      ok: true,
    });
    const ms = await messagesOf(chatId);
    expect(ms.slice(-2).map((m) => [m.author, m.body])).toEqual([
      ['ai', 'Oi! Sou a assistente da casa.'],
      ['system', 'Pedido #12 saiu para entrega!'],
    ]);
    // Continua uma conversa só (mesma chave do telefone, mesmo com o JID @lid).
    expect(await chats()).toHaveLength(1);
  });

  it('conversa nova pelo número e respostas rápidas', async () => {
    const r = (
      await post('adminA', '/messaging/inbox/chats', {
        phone: '(11) 91234-5678',
        text: 'Oi, aqui é da loja',
      }).expect(201)
    ).body as { chatId: string };
    expect(gw.at(-1)).toMatchObject({ action: 'messages', body: { to: '5511912345678' } });
    const list = await chats();
    expect(list[0]).toMatchObject({ id: r.chatId, key: '5511912345678', lastAuthor: 'staff' });
    expect((await chats('adminA', '?q=91234')).map((c) => c.id)).toEqual([r.chatId]);
    expect((await chats('adminA', '?q=ana')).map((c) => c.id)).toEqual([chatId]);

    // As respostas prontas do Comandou entram na primeira vez.
    const ready = (await get('adminA', '/messaging/quick-replies').expect(200)).body as {
      shortcut: string;
      title: string;
    }[];
    expect(ready.length).toBeGreaterThanOrEqual(8);
    expect(ready.find((x) => x.shortcut === 'cardapio')?.title).toBe('Cardápio e pedido online');
    const saved = (
      await put('adminA', '/messaging/quick-replies', {
        replies: [
          { shortcut: '/Pix Já', body: 'Nossa chave Pix é o CNPJ.' },
          { shortcut: 'pix-ja', body: 'repetida' },
          { shortcut: 'horario', title: 'Horário', body: 'Abrimos às 18h.' },
        ],
      }).expect(200)
    ).body as { shortcut: string; title: string | null }[];
    expect(saved.map((x) => [x.shortcut, x.title])).toEqual([
      ['pix-ja', null],
      ['horario', 'Horário'],
    ]);
    // Depois de salvar, as prontas não voltam sozinhas (nem apagando todas).
    await put('adminA', '/messaging/quick-replies', { replies: [] }).expect(200);
    expect((await get('adminA', '/messaging/quick-replies').expect(200)).body).toEqual([]);
  });

  it('foto do perfil do cliente, pedido no topo e transcrição do áudio', async () => {
    // A foto chega em segundo plano quando o cliente escreve; o topo pede pelo endereço.
    const img = await get('adminA', `/messaging/inbox/chats/${chatId}/avatar`)
      .buffer(true)
      .expect(200);
    expect(img.headers['content-type']).toBe('image/jpeg');
    expect(Buffer.compare(img.body as Buffer, JPEG)).toBe(0);
    expect((await chats()).find((c) => c.id === chatId)).toMatchObject({ hasAvatar: true });
    const other = (await chats()).find((c) => c.id !== chatId)!;
    await get('adminA', `/messaging/inbox/chats/${other.id}/avatar`).expect(404);
    // Sem foto fica guardado: não pergunta ao WhatsApp de novo a cada vez.
    gw.length = 0;
    await get('adminA', `/messaging/inbox/chats/${other.id}/avatar`).expect(404);
    expect(gw.filter((g) => g.action === 'avatar')).toEqual([]);

    // Pedido do cliente (pelo telefone): o em andamento vem no topo, com os itens.
    const [{ id: productId }] = await ownerQuery<{ id: string }>(
      `SELECT id FROM products WHERE tenant_id = $1 LIMIT 1`,
      [fx.tenantA],
    );
    const [{ id: orderId }] = await ownerQuery<{ id: string }>(
      `INSERT INTO orders (tenant_id, number, channel, status, customer_name, customer_phone,
                           subtotal, total)
       VALUES ($1, 9001, 'delivery', 'in_production', 'Ana', '(11) 98765-4321', 45, 45)
       RETURNING id`,
      [fx.tenantA],
    );
    await ownerQuery(
      `INSERT INTO order_items (tenant_id, order_id, product_id, quantity, unit_price, name, total)
       VALUES ($1, $2, $3, 2, 22.5, 'Pizza de calabresa', 45)`,
      [fx.tenantA, orderId, productId],
    );
    const cust = (await get('adminA', `/messaging/inbox/chats/${chatId}/customer`).expect(200))
      .body as { orders: number; order: Record<string, unknown>; open: unknown[] };
    expect(cust.orders).toBe(1);
    // Fechar conta no topo (0.383): o pedido sem pagar aparece como conta em aberto.
    expect(cust.open).toEqual([
      expect.objectContaining({ kind: 'order', id: orderId, number: 9001, channel: 'delivery' }),
    ]);
    expect(cust.order).toMatchObject({
      id: orderId,
      number: 9001,
      status: 'in_production',
      channel: 'delivery',
      total: '45.00',
      itemCount: 1,
      items: [{ name: 'Pizza de calabresa', quantity: 2 }],
    });
    await get('adminB', `/messaging/inbox/chats/${chatId}/customer`).expect(404);
    // Pedido terminado (a LGPD do fim não apaga cliente com pedido em andamento).
    await ownerQuery(`UPDATE orders SET status = 'completed' WHERE id = $1`, [orderId]);
    const done = (await get('adminA', `/messaging/inbox/chats/${chatId}/customer`).expect(200))
      .body as { open: unknown[] };
    expect(done.open).toEqual([]);

    // A IA ouviu o áudio do cliente: o texto aparece embaixo do áudio.
    await app.get(WaInboxService).setTranscript(fx.tenantA, CUSTOMER, 'IN2', 'Quero uma pizza');
    const audio = (await messagesOf(chatId)).find(
      (m) => m.kind === 'audio' && m.author === 'customer',
    );
    expect(audio).toMatchObject({ transcript: 'Quero uma pizza' });
  });

  it('importa a agenda do celular e lista os contatos com os clientes do Comandou', async () => {
    const r = (await post('adminA', '/messaging/inbox/contacts/import').expect(200)).body as {
      found: number;
      total: number;
    };
    expect(r).toMatchObject({ found: 2, total: 2 });
    expect(gw.at(-1)).toMatchObject({ action: 'contacts' });
    await ownerQuery(
      `INSERT INTO customers (tenant_id, name, phone, password_hash)
       VALUES ($1, 'Bruno Cliente', '31977771111', 'x')`,
      [fx.tenantA],
    );
    const list = (await get('adminA', '/messaging/inbox/contacts').expect(200)).body as {
      contacts: { phone: string; name: string; source: string; chatId: string | null }[];
      imported: number;
    };
    expect(list.imported).toBe(2);
    const by = Object.fromEntries(list.contacts.map((c) => [c.name, c]));
    expect(by['Diego Agenda']).toMatchObject({ source: 'agenda', chatId: null });
    // Quem já tem conversa vem com ela (abre a conversa em vez de começar outra).
    expect(by['Ana da Agenda']).toMatchObject({ chatId });
    expect(by['Bruno Cliente']).toMatchObject({ source: 'cliente', phone: '31977771111' });
    const found = (await get('adminA', '/messaging/inbox/contacts?q=diego').expect(200)).body as {
      contacts: { name: string }[];
    };
    expect(found.contacts.map((c) => c.name)).toEqual(['Diego Agenda']);
    expect(
      ((await get('adminB', '/messaging/inbox/contacts').expect(200)).body as { imported: number })
        .imported,
    ).toBe(0);
  });

  it('só quem gerencia o WhatsApp vê; outro restaurante não enxerga as conversas', async () => {
    await get('waiterA', '/messaging/inbox/chats').expect(403);
    expect(await chats('adminB')).toEqual([]);
    await get('adminB', `/messaging/inbox/chats/${chatId}/messages`).expect(404);
    await post('adminB', `/messaging/inbox/chats/${chatId}/messages`, { text: 'oi' }).expect(404);
    // O corpo grande do gateway não entra em outra rota.
    await http
      .post('/api/v1/auth/login')
      .set('Host', HOST_A)
      .set(CSRF)
      .set('Content-Type', 'application/vnd.comandou.wa+json')
      .send('{}')
      .expect(415);
  });

  it('apagar o cliente pela LGPD leva as conversas dele (mensagens e áudios)', async () => {
    const exp = (await post('adminA', '/privacy/phone/export', { phone: CUSTOMER }).expect(200))
      .body as { caixaDoWhatsApp: { quem: string }[] };
    expect(exp.caixaDoWhatsApp.length).toBeGreaterThan(5);
    await post('adminA', '/privacy/phone/erase', { phone: CUSTOMER, confirm: 'APAGAR' }).expect(
      200,
    );
    expect((await chats()).map((c) => c.key)).toEqual(['5511912345678']);
    const left = await ownerQuery<{ n: number }>(
      `SELECT count(*)::int AS n FROM wa_media WHERE tenant_id = $1`,
      [fx.tenantA],
    );
    expect(left[0]!.n).toBe(0);
    // A foto do perfil e o contato importado saem junto.
    const rest = await ownerQuery<{ a: number; c: number }>(
      `SELECT (SELECT count(*)::int FROM wa_avatars WHERE tenant_id = $1 AND chat_key = $2) AS a,
              (SELECT count(*)::int FROM wa_contacts WHERE tenant_id = $1 AND phone = $2) AS c`,
      [fx.tenantA, CUSTOMER],
    );
    expect(rest[0]).toEqual({ a: 0, c: 0 });
  });
});
