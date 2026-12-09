import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/bootstrap';
import { hashPassword } from '../src/auth/password';
import { seal } from '../src/common/secret-box';
import { TelegramClient } from '../src/platform-telegram/telegram.client';
import { TelegramService } from '../src/platform-telegram/telegram.service';
import { totpContext } from '../src/platform/platform-auth';
import { newTotpSecret, totpCode, totpStep } from '../src/platform/totp';
import { PLATFORM_URL, testEnv } from './env';
import { ownerQuery } from './fixtures';

/**
 * Super Admin › Telegram: token em Credenciais, webhook com o pedaço do endereço e o segredo do
 * cabeçalho, conversa ligada só pelo código de uso único, menu por botões e quem recebe.
 * A internet do Telegram é trocada por uma função (TelegramClient.fetcher).
 */
const ADMIN_HOST = 'admin.comandou.test';
const CSRF = { 'X-Comandou-Request': '1' };
const KEY = randomBytes(32).toString('base64');
const SECRET = newTotpSecret();
const TOKEN = `123456789:${'A'.repeat(35)}`;
const HOOK = 'gancho-de-teste-123456';
const HOOK_SECRET = 'segredo-do-cabecalho-do-telegram';
const CHAT = 7_700_001;
const STRANGER = 7_700_999;

let app: INestApplication;
let http: ReturnType<typeof request>;
let admin = '';
const calls: { method: string; body: Record<string, unknown> }[] = [];

const tget = (url: string) =>
  http.get(`/api/v1/platform/telegram${url}`).set('Host', ADMIN_HOST).set('Cookie', admin);
const tsend = (method: 'post' | 'put' | 'patch' | 'delete', url: string, b: object = {}) =>
  http[method](`/api/v1/platform${url}`)
    .set('Host', ADMIN_HOST)
    .set(CSRF)
    .set('Cookie', admin)
    .send(b);

let updateId = 1000;
/** O Telegram chamando o webhook (sem sessão e sem o cabeçalho anti-CSRF). */
const hook = (body: object, secret = HOOK_SECRET, path = HOOK) =>
  http
    .post(`/api/v1/platform/telegram/webhook/${path}`)
    .set('Host', ADMIN_HOST)
    .set('X-Telegram-Bot-Api-Secret-Token', secret)
    .send(body);

const text = (t: string, chat = CHAT, id = ++updateId) => ({
  update_id: id,
  message: {
    message_id: id,
    date: 0,
    chat: { id: chat, type: 'private' },
    from: { id: chat, is_bot: false, first_name: 'Claudio', username: 'claudio_dono' },
    text: t,
  },
});
const button = (data: string, chat = CHAT) => ({
  update_id: ++updateId,
  callback_query: {
    id: `cb${updateId}`,
    from: { id: chat, is_bot: false, first_name: 'Claudio' },
    message: { message_id: 55, date: 0, chat: { id: chat, type: 'private' } },
    data,
  },
});

/** O webhook responde na hora e trata depois: espera as chamadas ao Telegram assentarem. */
async function settle(from: number) {
  let n = -1;
  for (let i = 0; i < 60; i++) {
    await new Promise((r) => setTimeout(r, 50));
    if (calls.length > from && calls.length === n) break;
    n = calls.length;
  }
  return calls.slice(from);
}
const textsOf = (c: { method: string; body: Record<string, unknown> }[]) =>
  c
    .filter((x) => x.method === 'sendMessage' || x.method === 'editMessageText')
    .map((x) => String(x.body.text));

beforeAll(async () => {
  const [{ id }] = await ownerQuery<{ id: string }>(
    `INSERT INTO platform_admins (email, name, password_hash, totp_secret_enc)
     VALUES ('tg@plataforma.test', 'Claudio Dono', $1, '\\x00') RETURNING id`,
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
    }),
    { logger: false },
  );
  await app.init();
  app.get(TelegramClient).fetcher = (async (url: string, init?: RequestInit) => {
    const method = String(url).split('/').pop()!;
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
    calls.push({ method, body });
    const ok = (result: unknown) =>
      new Response(JSON.stringify({ ok: true, result }), {
        headers: { 'Content-Type': 'application/json' },
      });
    if (String(url).includes('ERRADO')) {
      return new Response(
        JSON.stringify({ ok: false, error_code: 401, description: 'Unauthorized' }),
        {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        },
      );
    }
    if (method === 'getMe')
      return ok({ id: 42, is_bot: true, first_name: 'Painel', username: 'painel_teste_bot' });
    if (method === 'sendMessage') return ok({ message_id: calls.length });
    if (method === 'getWebhookInfo')
      return ok({
        url: `${app.get(TelegramService).webhookBase()}${HOOK}`,
        pending_update_count: 0,
      });
    return ok(true);
  }) as typeof fetch;
  http = request(app.getHttpServer());
  const r = await http
    .post('/api/v1/platform/auth/login')
    .set('Host', ADMIN_HOST)
    .set(CSRF)
    .send({
      email: 'tg@plataforma.test',
      password: 'senha-super-admin-123',
      code: totpCode(SECRET, totpStep()),
    })
    .expect(200);
  admin = (r.headers['set-cookie'] as unknown as string[])
    .find((c) => c.startsWith('cm_admin='))!
    .split(';')[0]!;
});

afterAll(async () => {
  await ownerQuery(`DELETE FROM platform_tg_chats`);
  await ownerQuery(`DELETE FROM platform_tg_link_codes`);
  await ownerQuery(`DELETE FROM platform_tg_updates`);
  await ownerQuery(`DELETE FROM platform_tg_log`);
  await ownerQuery(`DELETE FROM platform_credentials WHERE name = 'telegram_bot'`);
  await ownerQuery(
    `UPDATE platform_tg_settings SET enabled = true, summary_hour = 8, bot_id = NULL,
            bot_username = NULL, bot_name = NULL, hook = NULL, secret_hash = NULL,
            webhook_url = NULL, connected_at = NULL, last_update_at = NULL`,
  );
  await ownerQuery(`DELETE FROM platform_admins WHERE email = 'tg@plataforma.test'`).catch(() => 0);
  await app?.close();
});

describe('Bot do Telegram do Super Admin', () => {
  it('só o painel mexe no bot', async () => {
    await http.get('/api/v1/platform/telegram').set('Host', ADMIN_HOST).expect(401);
    await http
      .get('/api/v1/platform/telegram')
      .set('Host', 'tg.comandou.test')
      .set('Cookie', admin)
      .expect(404);
  });

  it('sem token: a tela pede o token e Conectar recusa', async () => {
    const o = (await tget('').expect(200)).body;
    expect(o.token).toEqual({ saved: false });
    expect(o.bot).toBeNull();
    expect(o.chats).toEqual([]);
    expect(o.preview.keyboard.flat().length).toBeGreaterThan(8);
    await tsend('post', '/telegram/connect').expect(422);
  });

  it('Credenciais: formato errado é recusado, token aceito é salvo e cifrado', async () => {
    await tsend('put', '/credentials/telegram', { token: 'abc' }).expect(400);
    const bad = await tsend('put', '/credentials/telegram', { token: `999:${'B'.repeat(40)}` });
    expect(bad.status).toBe(400); // "999" tem menos de 5 dígitos
    const wrong = await tsend('post', '/credentials/telegram/test', {
      token: `12345678:ERRADO${'x'.repeat(30)}`,
    });
    expect(wrong.body).toMatchObject({ ok: false });

    // Colado do celular, com espaço depois dos dois-pontos e no meio: vale o mesmo token.
    const spaced = `${TOKEN.slice(0, 10)} ${TOKEN.slice(10, 20)} \n${TOKEN.slice(20)}`;
    const r = await tsend('put', '/credentials/telegram', { token: spaced }).expect(200);
    // Aqui o painel está em http: salva, mas o Telegram só chama https.
    expect(r.body).toMatchObject({ saved: true, connected: false });
    expect(r.body.error).toMatch(/https/);
    const [row] = await ownerQuery<{ last4: string; v: Buffer }>(
      `SELECT last4, value_enc AS v FROM platform_credentials WHERE name = 'telegram_bot'`,
    );
    expect(row.last4).toBe(TOKEN.slice(-4));
    expect(row.v.toString('utf8')).not.toContain(TOKEN);
    const creds = (
      await http.get('/api/v1/platform/credentials').set('Host', ADMIN_HOST).set('Cookie', admin)
    ).body;
    expect(JSON.stringify(creds)).not.toContain(TOKEN);
    expect(creds.items.find((i: { id: string }) => i.id === 'telegram')).toMatchObject({
      configured: true,
    });

    const o = (await tget('').expect(200)).body;
    expect(o.token).toMatchObject({ saved: true, readable: true, last4: TOKEN.slice(-4) });
    expect(o.webhook).toMatchObject({ connected: false, https: false });
    expect(JSON.stringify(o)).not.toContain(TOKEN);
  });

  it('código de ligar só com o bot conectado', async () => {
    await tsend('post', '/telegram/link').expect(422);
    // Conectado (o que o Conectar grava com https): pedaço do endereço + hash do segredo.
    await ownerQuery(
      `UPDATE platform_tg_settings SET bot_id = 42, bot_username = 'painel_teste_bot',
              bot_name = 'Painel', hook = $1, secret_hash = $2, connected_at = now()`,
      [HOOK, createHash('sha256').update(HOOK_SECRET).digest()],
    );
    const o = (await tget('').expect(200)).body;
    expect(o.webhook.connected).toBe(true);
    expect(o.bot).toMatchObject({ username: 'painel_teste_bot' });
  });

  it('webhook: pedaço errado, segredo errado e repetição não passam', async () => {
    await hook(text('/menu'), HOOK_SECRET, 'outro-gancho-qualquer-123').expect(404);
    await hook(text('/menu'), 'segredo-errado').expect(403);
    await hook(text('/menu'), '').expect(403);
    // Sem sessão e sem o cabeçalho anti-CSRF: o Telegram não manda nenhum dos dois.
    await hook({ nada: true }).expect(200);
  });

  it('quem não foi ligado não vê nada (só o aviso no /start)', async () => {
    let from = calls.length;
    await hook(text('/status', STRANGER)).expect(200);
    expect(textsOf(await settle(from))).toEqual([]);
    from = calls.length;
    await hook(text('/start', STRANGER)).expect(200);
    const [msg] = textsOf(await settle(from));
    expect(msg).toContain('Este bot é do painel do Comandou');
    from = calls.length;
    await hook(button('v:vm', STRANGER)).expect(200);
    const c = await settle(from);
    expect(textsOf(c)).toEqual([]);
    expect(c.find((x) => x.method === 'answerCallbackQuery')?.body.text).toBe('Sem acesso');
  });

  it('liga a conversa pelo código de uso único e abre o menu', async () => {
    const link = (await tsend('post', '/telegram/link').expect(200)).body;
    expect(link.url).toBe(`https://t.me/painel_teste_bot?start=${link.code}`);
    let from = calls.length;
    await hook(text(`/start ${link.code}`)).expect(200);
    const msgs = textsOf(await settle(from));
    expect(msgs[0]).toContain('Telegram ligado');
    expect(msgs[1]).toContain('Olá, Claudio');
    const menu = calls.filter((x) => x.method === 'sendMessage').at(-1)!.body;
    expect(menu.parse_mode).toBe('HTML');
    expect(JSON.stringify(menu.reply_markup)).toContain('Servidor (VM)');

    // O mesmo código não liga outra conversa.
    from = calls.length;
    await hook(text(`/start ${link.code}`, STRANGER)).expect(200);
    expect(textsOf(await settle(from))[0]).toContain('não vale mais');
    const [{ n }] = await ownerQuery<{ n: number }>(
      `SELECT count(*)::int AS n FROM platform_tg_chats`,
    );
    expect(n).toBe(1);
    const [audit] = await ownerQuery<{ action: string }>(
      `SELECT action FROM platform_audit_log WHERE action = 'telegram.chat_linked'`,
    );
    expect(audit).toBeTruthy();
  });

  it('mesma atualização duas vezes é tratada uma vez', async () => {
    const u = text('/ajuda');
    const from = calls.length;
    await hook(u).expect(200);
    await hook(u).expect(200);
    const msgs = textsOf(await settle(from));
    expect(msgs).toHaveLength(1);
    expect(msgs[0]).toContain('Como usar');
  });

  it('botões trocam a tela no mesmo balão', async () => {
    let from = calls.length;
    await hook(button('v:help')).expect(200);
    let c = await settle(from);
    expect(c.find((x) => x.method === 'answerCallbackQuery')).toBeTruthy();
    const edit = c.find((x) => x.method === 'editMessageText')!;
    expect(edit.body).toMatchObject({ chat_id: CHAT, message_id: 55, parse_mode: 'HTML' });
    expect(String(edit.body.text)).toContain('Como usar');

    from = calls.length;
    await hook(button('ask:backup')).expect(200);
    c = await settle(from);
    expect(
      JSON.stringify(c.find((x) => x.method === 'editMessageText')!.body.reply_markup),
    ).toContain('ok:backup');

    // Liga e desliga um assunto dos avisos pelo próprio bot.
    from = calls.length;
    await hook(button('tg:fiscal')).expect(200);
    c = await settle(from);
    expect(c.find((x) => x.method === 'answerCallbackQuery')?.body.text).toBeTruthy();
    const [chat] = await ownerQuery<{ topics: string[] }>(`SELECT topics FROM platform_tg_chats`);
    expect(chat.topics).not.toContain('fiscal');
  });

  it('a tela lista quem recebe e muda os avisos', async () => {
    const o = (await tget('').expect(200)).body;
    expect(o.chats).toHaveLength(1);
    const c = o.chats[0];
    expect(c).toMatchObject({ mine: true, username: 'claudio_dono', alerts: true });
    expect(c.topics).not.toContain('fiscal');
    await tsend('patch', `/telegram/chats/${c.id}`, { topics: ['inventado'] }).expect(400);
    await tsend('patch', `/telegram/chats/${c.id}`, {
      alerts: false,
      topics: ['servidor', 'backups'],
    }).expect(200);
    const [row] = await ownerQuery<{ alerts: boolean; topics: string[] }>(
      `SELECT alerts, topics FROM platform_tg_chats WHERE id = $1`,
      [c.id],
    );
    expect(row).toEqual({ alerts: false, topics: ['servidor', 'backups'] });
    expect(o.log.length).toBeGreaterThan(0);

    const from = calls.length;
    await tsend('post', `/telegram/chats/${c.id}/test`).expect(200);
    expect(textsOf(await settle(from))[0]).toContain('Teste do painel');
  });

  it('bot pausado responde que está pausado', async () => {
    await tsend('put', '/telegram/settings', { enabled: false, summaryHour: null }).expect(200);
    const from = calls.length;
    await hook(text('/vm')).expect(200);
    expect(textsOf(await settle(from))[0]).toContain('pausado');
    await tsend('put', '/telegram/settings', { enabled: true, summaryHour: 25 }).expect(400);
    await tsend('put', '/telegram/settings', { enabled: true, summaryHour: 8 }).expect(200);
  });

  it('desligar a conversa avisa lá e tira da lista', async () => {
    const o = (await tget('').expect(200)).body;
    const from = calls.length;
    await tsend('delete', `/telegram/chats/${o.chats[0].id}`).expect(200);
    expect(textsOf(await settle(from))[0]).toContain('desligado do painel');
    expect((await tget('').expect(200)).body.chats).toEqual([]);
    // Depois de desligada, a conversa volta a não ver nada.
    const f2 = calls.length;
    await hook(text('/status')).expect(200);
    expect(textsOf(await settle(f2))).toEqual([]);
  });

  it('apagar o token desliga o bot', async () => {
    await tsend('post', '/credentials/telegram/remove').expect(200);
    const o = (await tget('').expect(200)).body;
    expect(o.token).toEqual({ saved: false });
    expect(o.bot).toBeNull();
    expect(o.webhook.connected).toBe(false);
    await hook(text('/menu')).expect(404);
  });
});
