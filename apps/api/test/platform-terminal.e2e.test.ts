import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { createServer, Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { io, Socket } from 'socket.io-client';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/bootstrap';
import { hashPassword } from '../src/auth/password';
import { seal } from '../src/common/secret-box';
import { totpContext } from '../src/platform/platform-auth';
import { TERMINAL_WS_PATH } from '../src/platform/terminal.gateway';
import { newTotpSecret, totpCode, totpStep } from '../src/platform/totp';
import { PLATFORM_URL, testEnv } from './env';
import { ownerQuery } from './fixtures';

/**
 * Terminal da VM no Super Admin (0.358) com um agente falso: o código do autenticador vira um
 * ticket de uso único; o WebSocket só abre no endereço do painel, com o cookie E o ticket; o que é
 * digitado chega ao shell e a saída volta; abrir, fechar e o código errado vão para a auditoria.
 */
const ADMIN_HOST = 'admin.comandou.test';
const CSRF = { 'X-Comandou-Request': '1' };
const KEY = randomBytes(32).toString('base64');
const SECRET = newTotpSecret();
const AGENT_TOKEN = randomBytes(24).toString('hex');

let app: INestApplication;
let http: ReturnType<typeof request>;
let port = 0;
let cookie = '';
let adminId = '';
let agent: Server;
const resized: { cols: unknown; rows: unknown }[] = [];
let agentAuth = '';

/** Agente falso: o shell devolve em maiúsculas o que recebe. */
function fakeAgent() {
  const s = createServer((req, res) => {
    let raw = '';
    req.on('data', (c: Buffer) => (raw += c));
    req.on('end', () => {
      if (req.url === '/v1/terminal/termfake1/resize') resized.push(JSON.parse(raw || '{}'));
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{}');
    });
  });
  s.on('upgrade', (req, socket) => {
    agentAuth = String(req.headers.authorization);
    socket.write(
      'HTTP/1.1 101 Switching Protocols\r\nUpgrade: comandou-terminal\r\nConnection: Upgrade\r\nX-Terminal-Id: termfake1\r\n\r\n',
    );
    socket.write('root@vm:~# ');
    socket.on('data', (d: Buffer) => socket.write(d.toString('utf8').toUpperCase()));
  });
  return s;
}

async function newCode() {
  // Cada código vale uma vez (totp_last_step): volta o passo para poder pedir de novo no teste.
  await ownerQuery(`UPDATE platform_admins SET totp_last_step = 0 WHERE id = $1`, [adminId]);
  return totpCode(SECRET, totpStep());
}
const ticket = async () =>
  (
    await http
      .post('/api/v1/platform/server/terminal/ticket')
      .set('Host', ADMIN_HOST)
      .set(CSRF)
      .set('Cookie', cookie)
      .send({ code: await newCode() })
      .expect(200)
  ).body.ticket as string;

const connect = (opts: { host?: string; cookie?: string; ticket?: string }) =>
  new Promise<Socket>((resolve, reject) => {
    const s = io(`http://127.0.0.1:${port}`, {
      path: TERMINAL_WS_PATH,
      transports: ['websocket'],
      extraHeaders: {
        Host: opts.host ?? ADMIN_HOST,
        ...(opts.cookie ? { Cookie: opts.cookie } : {}),
      },
      auth: opts.ticket ? { ticket: opts.ticket } : {},
      query: { cols: '100', rows: '30' },
      reconnection: false,
      timeout: 3000,
    });
    s.on('ready', () => resolve(s));
    s.on('connect_error', (e) => reject(e));
  });

beforeAll(async () => {
  const [row] = await ownerQuery<{ id: string }>(
    `INSERT INTO platform_admins (email, name, password_hash, totp_secret_enc)
     VALUES ('terminal@plataforma.test', 'David', $1, '\\x00') RETURNING id`,
    [await hashPassword('senha-super-admin-123')],
  );
  adminId = row!.id;
  await ownerQuery(`UPDATE platform_admins SET totp_secret_enc = $2 WHERE id = $1`, [
    adminId,
    seal(KEY, SECRET, totpContext(adminId)),
  ]);
  agent = fakeAgent();
  await new Promise<void>((r) => agent.listen(0, '127.0.0.1', r));
  app = await createApp(
    testEnv({
      AUTH_LOGIN_RATE_LIMIT: '1000',
      PLATFORM_DATABASE_URL: PLATFORM_URL,
      INTEGRATIONS_KEY: KEY,
      HOST_AGENT_URL: `http://127.0.0.1:${(agent.address() as AddressInfo).port}`,
      HOST_AGENT_TOKEN: AGENT_TOKEN,
    }),
    { logger: false },
  );
  await app.listen(0, '127.0.0.1');
  port = (app.getHttpServer().address() as AddressInfo).port;
  http = request(app.getHttpServer());
  const r = await http
    .post('/api/v1/platform/auth/login')
    .set('Host', ADMIN_HOST)
    .set(CSRF)
    .send({
      email: 'terminal@plataforma.test',
      password: 'senha-super-admin-123',
      code: await newCode(),
    })
    .expect(200);
  cookie = (r.headers['set-cookie'] as unknown as string[])
    .find((c) => c.startsWith('cm_admin='))!
    .split(';')[0]!;
});

afterAll(async () => {
  await app?.close();
  agent?.close();
});

describe('Terminal da VM', () => {
  it('código errado não dá ticket e fica na auditoria', async () => {
    await http
      .post('/api/v1/platform/server/terminal/ticket')
      .set('Host', ADMIN_HOST)
      .set(CSRF)
      .set('Cookie', cookie)
      .send({ code: '000000' })
      .expect(403);
    const [a] = await ownerQuery<{ n: number }>(
      `SELECT count(*)::int AS n FROM platform_audit_log
        WHERE action = 'platform.server.terminal_denied' AND admin_id = $1`,
      [adminId],
    );
    expect(a!.n).toBe(1);
  });

  it('sem cookie, sem ticket, fora do painel ou ticket repetido: recusado', async () => {
    const t = await ticket();
    await expect(connect({ ticket: t })).rejects.toThrow(/unauthorized/);
    await expect(connect({ cookie })).rejects.toThrow(/unauthorized/);
    await expect(connect({ host: 'bl-a.comandou.test', cookie, ticket: t })).rejects.toThrow(
      /unauthorized/,
    );
    const ok = await connect({ cookie, ticket: t });
    ok.disconnect();
    await expect(connect({ cookie, ticket: t })).rejects.toThrow(/unauthorized/);
  });

  it('abre o shell pelo agente: digita, recebe a saída, muda o tamanho e audita', async () => {
    const s = await connect({ cookie, ticket: await ticket() });
    expect(agentAuth).toBe(`Bearer ${AGENT_TOKEN}`);
    const out: string[] = [];
    s.on('out', (b: ArrayBuffer) => out.push(Buffer.from(b).toString('utf8')));
    s.emit('in', 'ls -la\r');
    s.emit('resize', { cols: 120, rows: 40 });
    await new Promise((r) => setTimeout(r, 300));
    expect(out.join('')).toContain('LS -LA');
    expect(resized).toContainEqual({ cols: 120, rows: 40 });
    s.disconnect();
    await new Promise((r) => setTimeout(r, 200));
    const rows = await ownerQuery<{ action: string; data: Record<string, unknown> }>(
      `SELECT action, data FROM platform_audit_log
        WHERE admin_id = $1 AND action LIKE 'platform.server.terminal_%' ORDER BY id`,
      [adminId],
    );
    const closed = rows.filter((x) => x.action === 'platform.server.terminal_closed').at(-1);
    expect(rows.some((x) => x.action === 'platform.server.terminal_opened')).toBe(true);
    expect(closed?.data.typed).toBe(7);
    expect(JSON.stringify(rows)).not.toContain('ls -la');
  });
});
