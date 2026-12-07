import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, existsSync, cpSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { generateRegistrationNode, initAuthCreds, proto, type SocketConfig } from 'baileys';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { tenantDir, useEncryptedAuthState } from './auth-store.js';
import { MemoryCache } from './cache.js';
import { DEVICE_BROWSER } from './device.js';
import { InboundForwarder } from './forwarder.js';
import { createGatewayServer } from './server.js';
import {
  brazilVariants,
  SessionManager,
  TooManyMessagesError,
  type InboundMessage,
  type ConnectionUpdate,
  type SocketLike,
  type SocketOptions,
} from './sessions.js';

const key = randomBytes(32);
const TOKEN = 'token-interno-de-teste-1234567890';

/** Socket falso: os testes disparam os eventos que o WhatsApp mandaria. */
class FakeSocket implements SocketLike {
  handlers: Record<string, ((u: ConnectionUpdate) => void)[]> = {};
  user: { id: string } | null = null;
  sent: { jid: string; text: string }[] = [];
  presences: string[] = [];
  reads: unknown[] = [];
  reacts: unknown[] = [];
  docs: { jid: string; fileName: string; caption?: string; size: number; mimetype?: string }[] = [];
  audios: { jid: string; mimetype: string; ptt: boolean; size: number }[] = [];
  ws = { isOpen: true, on: () => undefined };
  /** Falha o próximo envio como se o socket tivesse morrido por baixo. */
  failNext = false;
  /** O próximo envio sai, mas o WhatsApp nunca confirma (promessa que não termina). */
  hangNext = false;
  query?: SocketLike['query'];
  generateMessageTag?: () => string;
  ended = false;
  loggedOut = false;
  /** Números que "têm WhatsApp" (JID devolvido pela consulta). */
  accounts = new Set(['5511987654321', '551187654321', '5511999990000']);
  opts?: SocketOptions;
  ev = {
    on: (event: string, fn: (u: ConnectionUpdate) => void) => {
      (this.handlers[event] ??= []).push(fn);
    },
  } as SocketLike['ev'];
  emit(u: ConnectionUpdate) {
    for (const h of this.handlers['connection.update'] ?? []) h(u);
  }
  emitUpsert(messages: unknown[], type = 'notify') {
    for (const h of this.handlers['messages.upsert'] ?? [])
      (h as unknown as (u: unknown) => void)({ messages, type });
  }
  async sendMessage(
    jid: string,
    c:
      | { text: string }
      | { react: unknown }
      | { document: Buffer; fileName: string; mimetype?: string; caption?: string }
      | { image: Buffer; caption?: string }
      | { video: Buffer; mimetype: string; caption?: string }
      | { audio: Buffer; mimetype: string; ptt: boolean; seconds?: number },
  ) {
    if (this.failNext) {
      this.failNext = false;
      throw Object.assign(new Error('Connection Closed'), { output: { statusCode: 428 } });
    }
    if (this.hangNext) {
      this.hangNext = false;
      if ('text' in c) this.sent.push({ jid, text: c.text });
      return new Promise<never>(() => undefined);
    }
    if ('document' in c) {
      this.docs.push({
        jid,
        fileName: c.fileName,
        caption: c.caption,
        size: c.document.length,
        ...(c.mimetype ? { mimetype: c.mimetype } : {}),
      });
      return { key: { id: `DOC${this.docs.length}` } };
    }
    if ('video' in c) {
      this.docs.push({ jid, fileName: 'video', caption: c.caption, size: c.video.length });
      return { key: { id: `VID${this.docs.length}` } };
    }
    if ('image' in c) {
      this.docs.push({ jid, fileName: 'imagem', caption: c.caption, size: c.image.length });
      return { key: { id: `IMG${this.docs.length}` } };
    }
    if ('react' in c) {
      this.reacts.push({ jid, ...c });
      return { key: { id: 'R' } };
    }
    if ('audio' in c) {
      this.audios.push({ jid, mimetype: c.mimetype, ptt: c.ptt, size: c.audio.length });
      return { key: { id: `AUD${this.audios.length}` } };
    }
    this.sent.push({ jid, text: c.text });
    return { key: { id: `MSG${this.sent.length}` } };
  }
  async onWhatsApp(...jids: string[]) {
    return jids
      .map((j) => j.split('@')[0])
      .filter((n) => this.accounts.has(n))
      .map((n) => ({ jid: `${n}@s.whatsapp.net`, exists: true }));
  }
  async sendPresenceUpdate(type: string, jid?: string) {
    this.presences.push(jid ? `${type}:${jid}` : type);
  }
  async readMessages(keys: unknown[]) {
    this.reads.push(...keys);
  }
  async logout() {
    this.loggedOut = true;
  }
  end() {
    this.ended = true;
  }
}

describe('como o Comandou aparece no celular', () => {
  it('pareia como "Mac OS", aparelho de computador (Aparelhos conectados)', () => {
    // O mesmo pedido de pareamento que o Baileys manda ao ler o QR Code.
    const node = generateRegistrationNode(initAuthCreds(), {
      version: [2, 3000, 1],
      browser: DEVICE_BROWSER,
      syncFullHistory: false,
      countryCode: 'BR',
    } as unknown as SocketConfig);
    const props = proto.DeviceProps.decode(node.devicePairingData!.deviceProps!);
    expect(props.os).toBe('Mac OS');
    expect(props.platformType).toBe(proto.DeviceProps.PlatformType.DESKTOP);
    // Sem histórico completo: o login continua o de navegador (nada muda nas sessões já pareadas).
    expect(node.webInfo?.webSubPlatform).toBe(
      proto.ClientPayload.WebInfo.WebSubPlatform.WEB_BROWSER,
    );
  });
});

describe('sessão cifrada em disco', () => {
  it('guarda credenciais cifradas, sem nomes legíveis, e não abre em outro restaurante', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'wa-'));
    const t1 = randomUUID();
    const a = await useEncryptedAuthState(dir, t1, key);
    await a.saveCreds();
    await a.state.keys.set({
      'pre-key': { '1': { public: Buffer.from('pub'), private: Buffer.from('priv') } },
    });
    const files = readdirSync(tenantDir(dir, t1));
    expect(files.length).toBe(2);
    for (const f of files) {
      expect(f).toMatch(/^[0-9a-f]{64}\.bin$/);
      expect(readFileSync(join(tenantDir(dir, t1), f)).toString('latin1')).not.toMatch(
        /noiseKey|priv/,
      );
    }
    const b = await useEncryptedAuthState(dir, t1, key);
    expect(b.state.creds.registrationId).toBe(a.state.creds.registrationId);
    const k = await b.state.keys.get('pre-key', ['1']);
    expect(Buffer.from(k['1'].private).toString()).toBe('priv');
    // Copiar a pasta para outro restaurante não funciona (contexto autenticado).
    const t2 = randomUUID();
    cpSync(tenantDir(dir, t1), tenantDir(dir, t2), { recursive: true });
    await expect(useEncryptedAuthState(dir, t2, key)).rejects.toThrow();
    // Outra chave também não.
    await expect(useEncryptedAuthState(dir, t1, randomBytes(32))).rejects.toThrow();
  });

  it('recusa tenantId que não é UUID (sem path traversal)', () => {
    expect(() => tenantDir('/data', '../etc')).toThrow();
  });
});

describe('sessões e API interna', () => {
  const dir = mkdtempSync(join(tmpdir(), 'wa-'));
  const socks: FakeSocket[] = [];
  const mgr = new SessionManager(dir, key, (_state, opts) => {
    const s = new FakeSocket();
    s.opts = opts;
    socks.push(s);
    return s;
  });
  const server = createGatewayServer(mgr, TOKEN);
  let base = '';
  const t = randomUUID();
  const call = (path: string, method = 'GET', body?: object, auth = `Bearer ${TOKEN}`) =>
    fetch(`${base}${path}`, {
      method,
      headers: { Authorization: auth, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });

  beforeAll(async () => {
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => {
    mgr.close();
    server.close();
  });

  it('exige o token interno', async () => {
    expect((await call(`/v1/sessions/${t}`, 'GET', undefined, 'Bearer errado')).status).toBe(401);
    expect((await call(`/v1/sessions/${t}`, 'GET', undefined, '')).status).toBe(401);
    expect((await call('/v1/sessions/nao-uuid')).status).toBe(404);
    expect((await fetch(`${base}/health`)).status).toBe(200);
  });

  it('QR Code → conectado → envia; desconectado no celular apaga a sessão', async () => {
    const r1 = await (await call(`/v1/sessions/${t}/start`, 'POST')).json();
    expect(r1.status).toBe('connecting');
    // Sem conexão, enviar dá 409.
    expect(
      (await call(`/v1/sessions/${t}/messages`, 'POST', { to: '5511987654321', text: 'oi' }))
        .status,
    ).toBe(409);
    socks[0].emit({ qr: 'QR-DE-TESTE' });
    expect(await (await call(`/v1/sessions/${t}`)).json()).toMatchObject({
      status: 'qr',
      qr: 'QR-DE-TESTE',
    });
    socks[0].user = { id: '5511999990000:12@s.whatsapp.net' };
    socks[0].emit({ connection: 'open' });
    expect(await (await call(`/v1/sessions/${t}`)).json()).toMatchObject({
      status: 'connected',
      phone: '5511999990000',
    });
    expect(
      (await call(`/v1/sessions/${t}/messages`, 'POST', { to: '55119', text: 'oi' })).status,
    ).toBe(422);
    const sent = await (
      await call(`/v1/sessions/${t}/messages`, 'POST', {
        to: '5511987654321',
        text: 'Pedido pronto',
      })
    ).json();
    expect(sent).toEqual({ id: 'MSG1', jid: '5511987654321@s.whatsapp.net' });
    expect(socks[0].sent[0]).toEqual({
      jid: '5511987654321@s.whatsapp.net',
      text: 'Pedido pronto',
    });
    // PDF (cardápio, calendário): só PDF de verdade, nome .pdf e dentro do limite.
    const pdf = Buffer.from('%PDF-1.7\nconteudo').toString('base64');
    const doc = await call(`/v1/sessions/${t}/document`, 'POST', {
      to: '5511987654321',
      fileName: 'Cardápio Casa.pdf',
      caption: 'Nosso cardápio',
      data: pdf,
    });
    expect(doc.status).toBe(200);
    expect(socks[0].docs[0]).toMatchObject({
      fileName: 'Cardápio Casa.pdf',
      caption: 'Nosso cardápio',
    });
    // Foto do cardápio (JPEG) vai como imagem.
    const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]).toString('base64');
    expect(
      (
        await call(`/v1/sessions/${t}/document`, 'POST', {
          to: '5511987654321',
          fileName: 'Cardápio 1.jpg',
          data: jpg,
        })
      ).status,
    ).toBe(200);
    expect(socks[0].docs[1]).toMatchObject({ fileName: 'imagem' });
    for (const bad of [
      { fileName: 'virus.exe', data: pdf },
      { fileName: 'falso.pdf', data: Buffer.from('<svg onload=x>').toString('base64') },
      { fileName: '../x.pdf', data: pdf },
      { fileName: 'a.pdf', data: Buffer.from('MZ executavel').toString('base64') },
    ])
      expect(
        (await call(`/v1/sessions/${t}/document`, 'POST', { to: '5511987654321', ...bad })).status,
      ).toBe(422);
    // Outro restaurante não usa a conexão deste.
    expect(
      (
        await call(`/v1/sessions/${randomUUID()}/messages`, 'POST', {
          to: '5511987654321',
          text: 'x',
        })
      ).status,
    ).toBe(409);
    expect(existsSync(tenantDir(dir, t))).toBe(true);
    socks[0].emit({
      connection: 'close',
      lastDisconnect: { error: { output: { statusCode: 401 } } },
    });
    await new Promise((r) => setTimeout(r, 50));
    expect((await (await call(`/v1/sessions/${t}`)).json()).status).toBe('logged_out');
    expect(existsSync(tenantDir(dir, t))).toBe(false);
  });

  it('queda comum reconecta sozinha; logout encerra e apaga', async () => {
    const t2 = randomUUID();
    await call(`/v1/sessions/${t2}/start`, 'POST');
    const first = socks.at(-1)!;
    first.emit({ connection: 'open' });
    first.emit({ connection: 'close', lastDisconnect: { error: { output: { statusCode: 428 } } } });
    expect((await (await call(`/v1/sessions/${t2}`)).json()).status).toBe('connecting');
    await new Promise((r) => setTimeout(r, 1200));
    const second = socks.at(-1)!;
    expect(second).not.toBe(first);
    second.emit({ connection: 'open' });
    expect((await (await call(`/v1/sessions/${t2}`)).json()).status).toBe('connected');
    const out = await (await call(`/v1/sessions/${t2}/logout`, 'POST')).json();
    expect(out.status).toBe('logged_out');
    expect(second.loggedOut).toBe(true);
    expect(existsSync(tenantDir(dir, t2))).toBe(false);
  });

  const close = (sock: FakeSocket, statusCode: number) =>
    sock.emit({ connection: 'close', lastDisconnect: { error: { output: { statusCode } } } });
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

  it('acha o JID certo (com ou sem o 9), recusa número sem WhatsApp e guarda para reenvio', async () => {
    const t3 = randomUUID();
    await call(`/v1/sessions/${t3}/start`, 'POST');
    const sock = socks.at(-1)!;
    sock.emit({ connection: 'open' });
    // Conta antiga, sem o 9: o envio vai para o JID que o WhatsApp devolveu.
    sock.accounts.delete('5511987654321');
    const r = await call(`/v1/sessions/${t3}/messages`, 'POST', {
      to: '5511987654321',
      text: 'Saiu para entrega',
    });
    expect(r.status).toBe(200);
    expect(sock.sent.at(-1)!.jid).toBe('551187654321@s.whatsapp.net');
    const { id } = await r.json();
    expect(await sock.opts!.getMessage({ id })).toEqual({ conversation: 'Saiu para entrega' });
    // Sem WhatsApp: 422 (a API marca como falha, sem ficar tentando).
    const no = await call(`/v1/sessions/${t3}/messages`, 'POST', {
      to: '5521912345678',
      text: 'x',
    });
    expect(no.status).toBe(422);
    await call(`/v1/sessions/${t3}/logout`, 'POST');
  });

  it('QR Code não lido expira sem reconectar e apaga a sessão incompleta', async () => {
    const t4 = randomUUID();
    await call(`/v1/sessions/${t4}/start`, 'POST');
    const sock = socks.at(-1)!;
    sock.emit({ qr: 'QR' });
    const n = socks.length;
    close(sock, 408);
    await wait(1200);
    expect(socks.length).toBe(n);
    const st = await (await call(`/v1/sessions/${t4}`)).json();
    expect(st.status).toBe('disconnected');
    expect(st.error).toMatch(/expirou/);
    expect(existsSync(tenantDir(dir, t4))).toBe(false);
    // Dá para gerar outro QR Code.
    expect((await (await call(`/v1/sessions/${t4}/start`, 'POST')).json()).status).toBe(
      'connecting',
    );
    expect(socks.length).toBe(n + 1);
    await call(`/v1/sessions/${t4}/logout`, 'POST');
  });

  it('reinício pedido pelo WhatsApp reconecta na hora; sessão aberta em outro lugar para', async () => {
    const t5 = randomUUID();
    await call(`/v1/sessions/${t5}/start`, 'POST');
    const a = socks.at(-1)!;
    close(a, 515);
    await wait(50);
    const b = socks.at(-1)!;
    expect(b).not.toBe(a);
    b.emit({ connection: 'open' });
    const n = socks.length;
    close(b, 440);
    await wait(1200);
    expect(socks.length).toBe(n);
    const st = await (await call(`/v1/sessions/${t5}`)).json();
    expect(st.status).toBe('disconnected');
    expect(existsSync(tenantDir(dir, t5))).toBe(true); // credenciais mantidas
    // Evento atrasado do socket antigo não muda nada.
    a.emit({ connection: 'open' });
    expect((await (await call(`/v1/sessions/${t5}`)).json()).status).toBe('disconnected');
    await call(`/v1/sessions/${t5}/logout`, 'POST');
  });

  it('depois de ler o QR Code, reabre com as credenciais já gravadas (sem pedir outro QR)', async () => {
    const dir2 = mkdtempSync(join(tmpdir(), 'wa-'));
    const opened: (string | undefined)[] = [];
    const list: FakeSocket[] = [];
    const m2 = new SessionManager(dir2, key, (state) => {
      opened.push(state.creds.me?.id);
      const s = new FakeSocket();
      // O Baileys muda as credenciais no lugar e avisa por creds.update.
      (s as unknown as { creds: typeof state.creds }).creds = state.creds;
      list.push(s);
      return s;
    });
    const t7 = randomUUID();
    await m2.start(t7);
    const a = list[0];
    a.emit({ qr: 'QR' });
    // Pareou: credenciais novas e, logo em seguida, o pedido de reiniciar (515).
    (a as unknown as { creds: { me?: { id: string } } }).creds.me = {
      id: '5511999990000:7@s.whatsapp.net',
    };
    for (const h of a.handlers['creds.update'] ?? []) (h as () => void)();
    close(a, 515);
    for (let i = 0; i < 100 && list.length < 2; i++) await wait(5);
    expect(opened).toEqual([undefined, '5511999990000:7@s.whatsapp.net']);
    m2.close();
  });

  it('sem INBOUND_URL: avisa na situação e no log (uma vez) que a mensagem não vai para a API', async () => {
    const logs: string[] = [];
    const list: FakeSocket[] = [];
    const m3 = new SessionManager(
      mkdtempSync(join(tmpdir(), 'wa-')),
      key,
      () => {
        const s = new FakeSocket();
        list.push(s);
        return s;
      },
      (m) => logs.push(m),
    );
    const t8 = randomUUID();
    await m3.start(t8);
    list[0].emit({ connection: 'open' });
    expect(m3.status(t8)).toMatchObject({ status: 'connected', inboundOff: true });
    const oi = (id: string) => ({
      key: { remoteJid: '5511987654321@s.whatsapp.net', id },
      message: { conversation: 'oi' },
    });
    list[0].emitUpsert([oi('N1'), oi('N2')]);
    expect(logs.filter((l) => l.includes('INBOUND_URL'))).toHaveLength(1);
    expect(m3.status(t8).lastInboundAt).toBeUndefined();
    m3.close();
  });

  it('logout durante a espera da reconexão cancela a reconexão', async () => {
    const t6 = randomUUID();
    await call(`/v1/sessions/${t6}/start`, 'POST');
    const a = socks.at(-1)!;
    a.emit({ connection: 'open' });
    close(a, 428);
    const n = socks.length;
    await call(`/v1/sessions/${t6}/logout`, 'POST');
    await wait(1200);
    expect(socks.length).toBe(n);
    expect((await (await call(`/v1/sessions/${t6}`)).json()).status).toBe('logged_out');
  });
});

describe('reabrir sessões ao iniciar', () => {
  it('pula a pasta de QR nunca lido e não trava nas outras se uma estiver corrompida', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'wa-'));
    const pending = randomUUID();
    await useEncryptedAuthState(dir, pending, key).then((a) => a.saveCreds());
    const bad = randomUUID();
    const b = await useEncryptedAuthState(dir, bad, key);
    b.state.creds.me = { id: '5511999990000:1@s.whatsapp.net' };
    await b.saveCreds();
    const good = randomUUID();
    const g = await useEncryptedAuthState(dir, good, key);
    g.state.creds.me = { id: '5511999990001:1@s.whatsapp.net' };
    await g.saveCreds();
    // Corrompe a sessão "bad".
    const f = readdirSync(tenantDir(dir, bad))[0];
    writeFileSync(join(tenantDir(dir, bad), f), randomBytes(64));
    const opened: string[] = [];
    const mgr = new SessionManager(dir, key, (state) => {
      opened.push(state.creds.me!.id);
      return new FakeSocket();
    });
    await mgr.restoreAll();
    expect(opened).toEqual(['5511999990001:1@s.whatsapp.net']);
    expect(existsSync(tenantDir(dir, pending))).toBe(false);
    expect(mgr.status(good).status).toBe('connecting');
    expect(mgr.status(bad)).toMatchObject({ status: 'disconnected' });
    mgr.close();
  });

  it('variações do celular brasileiro', () => {
    expect(brazilVariants('5511987654321')).toEqual(['5511987654321', '551187654321']);
    expect(brazilVariants('551187654321')).toEqual(['551187654321', '5511987654321']);
    expect(brazilVariants('551132654321')).toEqual(['551132654321']); // fixo
    expect(brazilVariants('14155550123')).toEqual(['14155550123']);
  });
});

describe('religação e recursos do Baileys', () => {
  const dir = mkdtempSync(join(tmpdir(), 'wa-'));
  const socks: FakeSocket[] = [];
  const inbound: InboundMessage[] = [];
  const versionRefreshes: string[] = [];
  const states: Parameters<ConstructorParameters<typeof SessionManager>[2]>[0][] = [];
  const mgr = new SessionManager(
    dir,
    key,
    (state, opts) => {
      const s = new FakeSocket();
      s.opts = opts;
      states.push(state);
      socks.push(s);
      return s;
    },
    undefined,
    {
      timings: {
        heartbeatMs: 3_600_000, // o teste chama o vigia na mão
        staleMs: 1000,
        keepAliveMs: 1, // só o socket com query (teste do ping) pinga de verdade
        openTimeoutMs: 150,
        backoffBaseMs: 10,
        sendWaitMs: 1500,
        onlineMs: 100,
        reconnectSpreadMs: 0,
        sendGapMs: 0,
        sendTimeoutMs: 300,
      },
      onInbound: (m) => inbound.push(m),
      refreshVersion: async (why) => {
        versionRefreshes.push(why);
      },
    },
  );
  const server = createGatewayServer(mgr, TOKEN);
  let base = '';
  const call = (path: string, body?: object) =>
    fetch(`${base}${path}`, {
      method: body ? 'POST' : 'GET',
      headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  /** Sessão nova já conectada (pareada). */
  async function connected() {
    const t = randomUUID();
    await mgr.start(t);
    const sock = socks.at(-1)!;
    sock.user = { id: '5511999990000:3@s.whatsapp.net' };
    sock.emit({ connection: 'open' });
    return { t, sock };
  }
  /** Espera o próximo socket (religação) e abre a conexão. */
  async function nextOpen(prev: FakeSocket) {
    for (let i = 0; i < 100 && socks.at(-1) === prev; i++) await wait(10);
    const s = socks.at(-1)!;
    expect(s).not.toBe(prev);
    s.user = prev.user;
    s.emit({ connection: 'open' });
    return s;
  }

  beforeAll(async () => {
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => {
    mgr.close();
    server.close();
  });

  it('vigia derruba conexão muda (meio-aberta) e religa sozinho', async () => {
    const { t, sock } = await connected();
    mgr.watchdog(Date.now()); // acabou de receber: nada muda
    expect(socks.at(-1)).toBe(sock);
    mgr.watchdog(Date.now() + 5000); // 5 s sem nada do servidor (limite do teste: 1 s)
    expect(sock.ended).toBe(true);
    expect(mgr.status(t)).toMatchObject({ status: 'connecting', reconnecting: true });
    await nextOpen(sock);
    expect(mgr.status(t).status).toBe('connected');
    await mgr.logout(t);
  });

  it('a religação passa os caches do restaurante para o socket novo', async () => {
    const { t, sock } = await connected();
    const caches = sock.opts!.caches;
    caches.msgRetry.set('msg-1', 2);
    mgr.watchdog(Date.now() + 5000);
    const next = await nextOpen(sock);
    expect(next.opts!.caches).toBe(caches);
    expect(next.opts!.caches.msgRetry.get('msg-1')).toBe(2);
    // Outro restaurante tem os próprios caches.
    const other = await connected();
    expect(other.sock.opts!.caches).not.toBe(caches);
    await mgr.logout(t);
    await mgr.logout(other.t);
  });

  it('vigia religa websocket fechado sem evento de close', async () => {
    const { t, sock } = await connected();
    sock.ws.isOpen = false;
    mgr.watchdog();
    expect(sock.ended).toBe(true);
    await nextOpen(sock);
    expect(mgr.status(t).status).toBe('connected');
    await mgr.logout(t);
  });

  it('servidor que não responde ao conectar: tenta de novo', async () => {
    const t = randomUUID();
    await mgr.start(t);
    const a = socks.at(-1)!;
    a.emit({ connection: 'open' });
    close(a, 428);
    // o socket da religação nunca responde (nem QR, nem open): o prazo vence e vem outro
    for (let i = 0; i < 100 && socks.at(-1) === a; i++) await wait(10);
    const mute = socks.at(-1)!;
    await nextOpen(mute);
    expect(mute.ended).toBe(true);
    expect(mgr.status(t).status).toBe('connected');
    await mgr.logout(t);
  });

  it('envio com a conexão caindo espera a religação em vez de falhar', async () => {
    const { t, sock } = await connected();
    close(sock, 428);
    const sending = call(`/v1/sessions/${t}/messages`, {
      to: '5511987654321',
      text: 'Pedido pronto',
    });
    const s2 = await nextOpen(sock);
    const r = await sending;
    expect(r.status).toBe(200);
    expect(s2.sent.at(-1)!.text).toBe('Pedido pronto');
    await mgr.logout(t);
  });

  it('socket que morre no meio do envio: religa e manda de novo uma vez', async () => {
    const { t, sock } = await connected();
    sock.failNext = true;
    const sending = mgr.send(t, { to: '5511987654321' }, 'oi');
    const s2 = await nextOpen(sock);
    expect(await sending).toMatchObject({ id: 'MSG1' });
    expect(sock.sent).toHaveLength(0);
    expect(s2.sent).toHaveLength(1);
    await mgr.logout(t);
  });

  it('WhatsApp não confirma o envio: 504 "incerto" (pode ter saído), sem mandar de novo', async () => {
    const { t, sock } = await connected();
    sock.hangNext = true;
    const r = await call(`/v1/sessions/${t}/messages`, { to: '5511987654321', text: 'Saiu' });
    expect(r.status).toBe(504);
    const body = (await r.json()) as { uncertain?: boolean; error?: string };
    expect(body.uncertain).toBe(true);
    expect(body.error).toMatch(/incerto/);
    expect(sock.sent.filter((m) => m.text === 'Saiu')).toHaveLength(1);
    expect(socks.at(-1)).toBe(sock); // não derruba nem religa a conexão
    await mgr.logout(t);
  });

  it('parado há muito tempo: ping antes de enviar; sem resposta, religa', async () => {
    const { t, sock } = await connected();
    let pings = 0;
    sock.generateMessageTag = () => 'tag';
    sock.query = async () => {
      pings++;
      throw new Error('Timed Out');
    };
    await wait(5); // parado há mais que o ping (no teste, 1 ms)
    const sending = mgr.send(t, { to: '5511987654321' }, 'oi');
    const s2 = await nextOpen(sock);
    await sending;
    expect(pings).toBe(1);
    expect(s2.sent).toHaveLength(1);
    await mgr.logout(t);
  });

  /** Derruba cada socket novo com `code` até a sessão parar de tentar. */
  async function refuseUntilStop(t: string, code: number) {
    for (let i = 0; i < 10 && mgr.status(t).status === 'connecting'; i++) {
      const sock = socks.at(-1)!;
      close(sock, code);
      for (let j = 0; j < 100 && socks.at(-1) === sock; j++) {
        if (mgr.status(t).status !== 'connecting') break;
        await wait(5);
      }
    }
  }

  it('405 antes do QR Code: busca a versão do WhatsApp Web a cada vez, tenta mais 2 e diz o motivo', async () => {
    const t = randomUUID();
    const first = socks.length;
    versionRefreshes.length = 0;
    await mgr.start(t);
    expect(versionRefreshes).toEqual(['qr']); // "Gerar QR Code" busca a versão antes de abrir
    await refuseUntilStop(t, 405);
    const st = mgr.status(t);
    expect(st.status).toBe('disconnected');
    expect(st.error).toMatch(/erro 405/);
    expect(socks.length - first).toBe(3); // a primeira + 2 tentativas
    expect(versionRefreshes).toEqual(['qr', 'rejected', 'rejected']); // a 3ª recusa para sem buscar
    await wait(50);
    expect(existsSync(tenantDir(dir, t))).toBe(false); // sessão incompleta apagada
    // Gerar o QR Code de novo volta a tentar (e busca a versão de novo).
    expect((await mgr.start(t)).status).toBe('connecting');
    expect(versionRefreshes.at(-1)).toBe('qr');
    await mgr.logout(t);
  });

  it('QR Code recusado de novo e de novo (outro motivo): para e avisa, em vez de ficar "Conectando..."', async () => {
    const t = randomUUID();
    const first = socks.length;
    await mgr.start(t);
    await refuseUntilStop(t, 500);
    const st = mgr.status(t);
    expect(st.status).toBe('disconnected');
    expect(st.error).toMatch(/Tente de novo em alguns minutos/);
    expect(socks.length - first).toBe(4); // a primeira + 3 tentativas
    await mgr.logout(t);
  });

  it('Gerar QR Code apaga as credenciais de uma tentativa anterior que nunca pareou', async () => {
    const t = randomUUID();
    const old = await useEncryptedAuthState(dir, t, key);
    await old.saveCreds();
    const oldNoise = Buffer.from(old.state.creds.noiseKey.public).toString('hex');
    await mgr.start(t);
    const used = Buffer.from(states.at(-1)!.creds.noiseKey.public).toString('hex');
    expect(used).not.toBe(oldNoise);
    await mgr.logout(t);
  });

  it('mensagem de cliente que não abriu: não vai para a API e aparece na situação', async () => {
    const { t, sock } = await connected();
    inbound.length = 0;
    sock.emitUpsert([
      {
        key: { remoteJid: '5511987654321@s.whatsapp.net', id: 'X1' },
        messageStubType: 2,
        messageStubParameters: ['No session record'],
      },
      // De grupo ou nossa: não conta.
      { key: { remoteJid: '120363000000000000@g.us', id: 'X2' }, messageStubType: 2 },
      {
        key: { remoteJid: '5511987654321@s.whatsapp.net', id: 'X3', fromMe: true },
        messageStubType: 2,
      },
    ]);
    expect(inbound).toHaveLength(0);
    expect(mgr.status(t)).toMatchObject({ status: 'connected', unreadable: 1 });
    expect(mgr.status(t).lastInboundAt).toBeUndefined();
    // O celular do cliente mandou de novo e abriu: zera o aviso e marca a hora.
    sock.emitUpsert([
      {
        key: { remoteJid: '5511987654321@s.whatsapp.net', id: 'X1' },
        message: { conversation: 'oi' },
      },
    ]);
    expect(inbound.map((m) => m.text)).toEqual(['oi']);
    const st = mgr.status(t);
    expect(st.inboundOff).toBeUndefined(); // este manager repassa para a API
    expect(st.unreadable).toBeUndefined();
    expect(Date.parse(st.lastInboundAt!)).toBeGreaterThan(Date.now() - 5000);
    await mgr.logout(t);
    expect(mgr.status(t).lastInboundAt).toBeUndefined();
  });

  it('QR Code ainda não lido: enviar responde 409 na hora', async () => {
    const t = randomUUID();
    await mgr.start(t);
    socks.at(-1)!.emit({ qr: 'QR' });
    const started = Date.now();
    expect(
      (await call(`/v1/sessions/${t}/messages`, { to: '5511987654321', text: 'x' })).status,
    ).toBe(409);
    expect(Date.now() - started).toBeLessThan(500);
    await mgr.logout(t);
  });

  it('repassa mensagens de clientes (texto, legenda, LID) e da loja pelo celular; ignora grupo e status', async () => {
    const { t, sock } = await connected();
    inbound.length = 0;
    sock.emitUpsert([
      {
        key: { remoteJid: '5511987654321@s.whatsapp.net', id: 'A1' },
        message: { conversation: 'Oi, tem pizza?' },
        pushName: 'Ana',
        messageTimestamp: 1_760_000_000,
      },
      {
        key: {
          remoteJid: '123456789012345@lid',
          id: 'A2',
          senderPn: '5511911112222@s.whatsapp.net',
        },
        message: { ephemeralMessage: { message: { extendedTextMessage: { text: 'quero 2' } } } },
      },
      // Baileys 7: o número da conversa em LID vem em remoteJidAlt.
      {
        key: {
          remoteJid: '987654321098765@lid',
          id: 'A2b',
          remoteJidAlt: '5511933334444@s.whatsapp.net',
        },
        message: { conversation: 'menu' },
      },
      {
        key: { remoteJid: '5511987654321@s.whatsapp.net', id: 'A3' },
        message: { imageMessage: { caption: 'essa aqui' } },
      },
      {
        key: { remoteJid: '120363000000000000@g.us', id: 'G1', participant: '5511@s.whatsapp.net' },
        message: { conversation: 'grupo' },
      },
      { key: { remoteJid: 'status@broadcast', id: 'S1' }, message: { conversation: 'status' } },
      {
        key: { remoteJid: '5511987654321@s.whatsapp.net', id: 'M1', fromMe: true },
        message: { conversation: 'minha' },
      },
      {
        key: { remoteJid: '5511987654321@s.whatsapp.net', id: 'P1' },
        message: { protocolMessage: { type: 0 } },
      },
      {
        key: { remoteJid: '5511987654321@s.whatsapp.net', id: 'R1' },
        message: { reactionMessage: { text: '👍' } },
      },
      // Reação a uma mensagem: vai com o id dela (sem o id, como a R1, fica de fora).
      {
        key: { remoteJid: '5511987654321@s.whatsapp.net', id: 'R2' },
        message: { reactionMessage: { text: '❤️', key: { id: 'A1' } } },
      },
    ]);
    sock.emitUpsert(
      [
        {
          key: { remoteJid: '5511987654321@s.whatsapp.net', id: 'H1' },
          message: { conversation: 'histórico' },
        },
      ],
      'append',
    );
    expect(inbound.map((m) => [m.id, m.kind, m.text, m.from, m.jid])).toEqual([
      ['A1', 'text', 'Oi, tem pizza?', '5511987654321', '5511987654321@s.whatsapp.net'],
      ['A2', 'text', 'quero 2', '5511911112222', '123456789012345@lid'],
      ['A2b', 'text', 'menu', '5511933334444', '987654321098765@lid'],
      ['A3', 'image', 'essa aqui', '5511987654321', '5511987654321@s.whatsapp.net'],
      // A loja respondeu pelo celular: vai marcada, para a caixa de conversas do sistema.
      ['M1', 'text', 'minha', '5511987654321', '5511987654321@s.whatsapp.net'],
      ['R2', 'reaction', '❤️', '5511987654321', '5511987654321@s.whatsapp.net'],
    ]);
    expect(inbound.find((m) => m.id === 'R2')!.reactTo).toBe('A1');
    expect(inbound.find((m) => m.id === 'M1')).toMatchObject({ fromMe: true, pushName: null });
    expect(inbound.find((m) => m.id === 'A1')!.fromMe).toBeUndefined();
    expect(inbound[0]).toMatchObject({
      tenantId: t,
      pushName: 'Ana',
      timestamp: '2025-10-09T08:53:20.000Z',
    });
    await mgr.logout(t);
  });

  it('o que o próprio gateway mandou não volta como resposta da loja; a do celular volta', async () => {
    const { t, sock } = await connected();
    inbound.length = 0;
    const r = await call(`/v1/sessions/${t}/messages`, { to: '5511987654321', text: 'Oi!' });
    expect(r.status).toBe(200);
    const sentId = ((await r.json()) as { id: string }).id;
    sock.emitUpsert(
      [
        {
          key: { remoteJid: '5511987654321@s.whatsapp.net', id: sentId, fromMe: true },
          message: { conversation: 'Oi!' },
        },
        {
          key: { remoteJid: '5511987654321@s.whatsapp.net', id: 'CEL1', fromMe: true },
          message: { conversation: 'pelo celular' },
        },
        // "append" de cliente (histórico) continua de fora.
        {
          key: { remoteJid: '5511987654321@s.whatsapp.net', id: 'H2' },
          message: { conversation: 'velha' },
        },
      ],
      'append',
    );
    expect(inbound.map((m) => [m.id, m.fromMe])).toEqual([['CEL1', true]]);
    await mgr.logout(t);
  });

  it('digitando, lido, reação e online pelo HTTP; responde no JID da conversa', async () => {
    const { t, sock } = await connected();
    const jid = '123456789012345@lid';
    expect((await call(`/v1/sessions/${t}/read`, { jid, id: 'A2' })).status).toBe(200);
    expect(sock.reads).toEqual([{ remoteJid: jid, id: 'A2', fromMe: false }]);
    expect((await call(`/v1/sessions/${t}/typing`, { jid, ms: 50 })).status).toBe(200);
    expect(sock.presences).toEqual(['available', `composing:${jid}`]);
    await wait(80);
    expect(sock.presences.at(-1)).toBe(`paused:${jid}`);
    const r = await call(`/v1/sessions/${t}/messages`, { jid, text: 'Temos sim!', typingMs: 30 });
    expect(await r.json()).toMatchObject({ jid });
    expect(sock.sent.at(-1)).toEqual({ jid, text: 'Temos sim!' });
    expect(sock.presences.at(-1)).toBe(`paused:${jid}`);
    await wait(150); // passou o tempo de "online": volta a offline (o celular notifica de novo)
    expect(sock.presences.at(-1)).toBe('unavailable');
    expect((await call(`/v1/sessions/${t}/react`, { jid, id: 'A2', emoji: '👍' })).status).toBe(
      200,
    );
    expect(sock.reacts).toHaveLength(1);
    expect((await call(`/v1/sessions/${t}/presence`, { state: 'available' })).status).toBe(200);
    expect(sock.presences.at(-1)).toBe('available');
    // validação
    expect((await call(`/v1/sessions/${t}/read`, { jid: '120363@g.us', id: 'A2' })).status).toBe(
      422,
    );
    expect((await call(`/v1/sessions/${t}/presence`, { state: 'x' })).status).toBe(422);
    expect(
      (await call(`/v1/sessions/${t}/messages`, { jid: 'status@broadcast', text: 'x' })).status,
    ).toBe(422);
    await mgr.logout(t);
  });

  it('cada restaurante com o próprio número, ao mesmo tempo e isolado dos outros', async () => {
    // conexões de vários restaurantes abertas ao mesmo tempo, cada uma com o seu número
    const lojas: { t: string; sock: FakeSocket; phone: string }[] = [];
    for (const phone of ['5511911110001', '5521922220002', '5531933330003']) {
      const t = randomUUID();
      await mgr.start(t);
      const sock = socks.at(-1)!;
      sock.user = { id: `${phone}:7@s.whatsapp.net` };
      sock.emit({ connection: 'open' });
      lojas.push({ t, sock, phone });
    }
    // cada sessão tem a própria pasta cifrada e o próprio número
    for (const l of lojas) {
      expect(mgr.status(l.t)).toMatchObject({ status: 'connected', phone: l.phone });
      expect(existsSync(tenantDir(dir, l.t))).toBe(true);
    }
    // envios em paralelo: cada um sai só pelo socket do seu restaurante
    await Promise.all(
      lojas.map((l, i) =>
        call(`/v1/sessions/${l.t}/messages`, { to: '5511987654321', text: `loja ${i}` }),
      ),
    );
    lojas.forEach((l, i) => expect(l.sock.sent.map((m) => m.text)).toEqual([`loja ${i}`]));
    // mensagem recebida vem marcada com o restaurante do número que recebeu
    inbound.length = 0;
    lojas[1].sock.emitUpsert([
      {
        key: { remoteJid: '5511987654321@s.whatsapp.net', id: 'X1' },
        message: { conversation: 'oi' },
      },
    ]);
    expect(inbound.map((m) => m.tenantId)).toEqual([lojas[1].t]);
    // queda e logout de um não mexem nos outros
    const before = socks.length;
    close(lojas[0].sock, 428);
    await mgr.logout(lojas[2].t);
    expect(existsSync(tenantDir(dir, lojas[2].t))).toBe(false);
    expect(mgr.status(lojas[1].t).status).toBe('connected');
    for (let i = 0; i < 100 && socks.length === before; i++) await wait(10);
    const back = socks.at(-1)!;
    back.user = lojas[0].sock.user;
    back.emit({ connection: 'open' });
    expect(mgr.status(lojas[0].t)).toMatchObject({ status: 'connected', phone: lojas[0].phone });
    expect(lojas[1].sock.ended).toBe(false);
    await Promise.all([mgr.logout(lojas[0].t), mgr.logout(lojas[1].t)]);
  });

  const close = (sock: FakeSocket, statusCode: number) =>
    sock.emit({ connection: 'close', lastDisconnect: { error: { output: { statusCode } } } });
});

describe('entrega das mensagens recebidas para a API', () => {
  const T1 = randomUUID();
  const msg = (id: string): InboundMessage => ({
    tenantId: T1,
    id,
    jid: '5511987654321@s.whatsapp.net',
    from: '5511987654321',
    kind: 'text',
    text: 'oi',
    pushName: null,
    timestamp: new Date().toISOString(),
  });

  it('manda na ordem, com o token, e tenta de novo quando a API está fora', async () => {
    const got: { id: string; auth: string | null }[] = [];
    let fails = 1;
    const fake = (async (_url: string, init: RequestInit) => {
      if (fails-- > 0) return new Response('', { status: 503 });
      const body = JSON.parse(String(init.body));
      got.push({ id: body.id, auth: new Headers(init.headers).get('authorization') });
      return new Response('{}', { status: 200 });
    }) as unknown as typeof fetch;
    const f = new InboundForwarder('http://api/x', TOKEN, undefined, {
      retryMs: [5, 5],
      fetchFn: fake,
    });
    f.push(msg('1'));
    f.push(msg('2'));
    for (let i = 0; i < 50 && got.length < 2; i++) await new Promise((r) => setTimeout(r, 5));
    expect(got).toEqual([
      { id: '1', auth: `Bearer ${TOKEN}` },
      { id: '2', auth: `Bearer ${TOKEN}` },
    ]);
  });

  it('desiste da mensagem recusada (4xx) ou depois das tentativas, sem travar a fila', async () => {
    const seen: string[] = [];
    const fake = (async (_u: string, init: RequestInit) => {
      const id = JSON.parse(String(init.body)).id as string;
      seen.push(id);
      if (id === 'bad') return new Response('', { status: 422 });
      if (id === 'down') throw new Error('ECONNREFUSED');
      return new Response('{}', { status: 200 });
    }) as unknown as typeof fetch;
    const f = new InboundForwarder('http://api/x', TOKEN, undefined, {
      retryMs: [5],
      fetchFn: fake,
    });
    const tenant = randomUUID();
    f.push({ ...msg('bad'), tenantId: tenant });
    f.push({ ...msg('down'), tenantId: tenant });
    f.push({ ...msg('ok'), tenantId: tenant });
    for (let i = 0; i < 50 && f.pending; i++) await new Promise((r) => setTimeout(r, 5));
    expect(seen).toEqual(['bad', 'down', 'down', 'ok']);
  });

  it('conversa lenta não segura as outras; a mesma conversa segue na ordem', async () => {
    const order: string[] = [];
    const release: (() => void)[] = [];
    const fake = (async (_u: string, init: RequestInit) => {
      const id = JSON.parse(String(init.body)).id as string;
      order.push(`in:${id}`);
      if (id === 'lenta1') await new Promise<void>((r) => release.push(r));
      order.push(`ok:${id}`);
      return new Response('{}', { status: 200 });
    }) as unknown as typeof fetch;
    const f = new InboundForwarder('http://api/x', TOKEN, undefined, { fetchFn: fake });
    const other = randomUUID();
    f.push({ ...msg('lenta1'), jid: '5511900000001@s.whatsapp.net' });
    f.push({ ...msg('lenta2'), jid: '5511900000001@s.whatsapp.net' });
    f.push({ ...msg('outra'), tenantId: other });
    for (let i = 0; i < 50 && !order.includes('ok:outra'); i++)
      await new Promise((r) => setTimeout(r, 5));
    expect(order).toContain('ok:outra'); // outro restaurante não esperou
    expect(order).not.toContain('in:lenta2'); // a mesma conversa espera a anterior
    release.forEach((r) => r());
    for (let i = 0; i < 50 && f.pending; i++) await new Promise((r) => setTimeout(r, 5));
    expect(order.indexOf('ok:lenta1')).toBeLessThan(order.indexOf('in:lenta2'));
  });

  it('restaurante com muitas conversas abertas não ocupa todas as vagas', async () => {
    const started: string[] = [];
    const hang = (async (_u: string, init: RequestInit) => {
      const b = JSON.parse(String(init.body));
      started.push(`${b.tenantId === T1 ? 'cheio' : 'outro'}:${b.id}`);
      return new Promise(() => undefined);
    }) as unknown as typeof fetch;
    const f = new InboundForwarder('http://api/x', TOKEN, undefined, {
      fetchFn: hang,
      concurrency: 10,
      maxActivePerTenant: 3,
    });
    for (let i = 0; i < 8; i++) f.push({ ...msg(`a${i}`), jid: `551190000000${i}@s.whatsapp.net` });
    f.push({ ...msg('b'), tenantId: randomUUID() });
    await new Promise((r) => setTimeout(r, 10));
    expect(started.filter((x) => x.startsWith('cheio')).length).toBe(3);
    expect(started).toContain('outro:b'); // não esperou o restaurante cheio
    expect(f.inFlight).toBe(4);
    f.close();
  });

  it('restaurante inundado não ocupa a fila dos outros', async () => {
    const logs: string[] = [];
    const hang = (() => new Promise(() => undefined)) as unknown as typeof fetch;
    const f = new InboundForwarder('http://api/x', TOKEN, (m) => logs.push(m), {
      fetchFn: hang,
      maxPerTenant: 3,
      maxPending: 10,
    });
    for (let i = 0; i < 5; i++) f.push(msg(`a${i}`));
    expect(f.pending).toBe(3);
    expect(logs.some((l) => l.includes('cheia'))).toBe(true);
    f.push({ ...msg('b'), tenantId: randomUUID() });
    expect(f.pending).toBe(4);
    f.close();
  });
});

describe('cache do Baileys por restaurante', () => {
  it('vence pelo prazo e guarda no máximo N itens', () => {
    let now = 0;
    const c = new MemoryCache(1000, 2, () => now);
    c.set('a', 1);
    c.set('b', 2);
    c.set('c', 3); // passou do limite: o mais antigo sai
    expect(c.get('a')).toBeUndefined();
    expect(c.get('b')).toBe(2);
    now = 1500;
    expect(c.get('c')).toBeUndefined();
    c.set('d', 4);
    c.del('d');
    expect(c.get('d')).toBeUndefined();
    c.set('e', 5);
    c.flushAll();
    expect(c.size).toBe(0);
  });
});

describe('muitos restaurantes e mensagens', () => {
  it('mesmo número envia com intervalo; fila longa demais responde "muitas mensagens"', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'wa-'));
    const socks: FakeSocket[] = [];
    const mgr = new SessionManager(
      dir,
      key,
      () => {
        const s = new FakeSocket();
        socks.push(s);
        return s;
      },
      undefined,
      { timings: { sendGapMs: 100, sendQueueMaxMs: 250, heartbeatMs: 3_600_000 } },
    );
    const t = randomUUID();
    await mgr.start(t);
    socks[0].user = { id: '5511999990000:1@s.whatsapp.net' };
    socks[0].emit({ connection: 'open' });
    const at: number[] = [];
    const t0 = Date.now();
    const results = await Promise.allSettled(
      Array.from({ length: 6 }, (_, i) =>
        mgr.send(t, { to: '5511987654321' }, `m${i}`).then(() => at.push(Date.now() - t0)),
      ),
    );
    const rejected = results.filter((r) => r.status === 'rejected');
    expect(rejected.length).toBeGreaterThan(0);
    expect((rejected[0] as PromiseRejectedResult).reason).toBeInstanceOf(TooManyMessagesError);
    at.sort((a, b) => a - b);
    // a 2ª mensagem saiu pelo menos ~80 ms depois da 1ª (100 ms ± 20%)
    expect(at[1] - at[0]).toBeGreaterThanOrEqual(70);
    expect(mgr.stats()).toMatchObject({ total: 1, connected: 1 });
    mgr.close();
  });

  it('reabre as sessões salvas com um respiro entre elas', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'wa-'));
    for (let i = 0; i < 3; i++) {
      const a = await useEncryptedAuthState(dir, randomUUID(), key);
      a.state.creds.me = { id: `551199999000${i}:1@s.whatsapp.net` };
      await a.saveCreds();
    }
    const at: number[] = [];
    const mgr = new SessionManager(
      dir,
      key,
      () => {
        at.push(Date.now());
        return new FakeSocket();
      },
      undefined,
      { timings: { restoreGapMs: 60, heartbeatMs: 3_600_000 } },
    );
    await mgr.restoreAll();
    expect(at).toHaveLength(3);
    expect(at[2] - at[0]).toBeGreaterThanOrEqual(110);
    mgr.close();
  });
});

describe('mídia da caixa de conversas (áudio e foto)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'wa-midia-'));
  const socks: FakeSocket[] = [];
  const inbound: InboundMessage[] = [];
  /** Download falso: o áudio "A" demora, para provar que a mensagem seguinte espera. */
  const mgr = new SessionManager(
    dir,
    key,
    (_state, opts) => {
      const s = new FakeSocket();
      s.opts = opts;
      socks.push(s);
      return s;
    },
    undefined,
    {
      timings: { sendGapMs: 0, reconnectSpreadMs: 0, sendTimeoutMs: 300 },
      onInbound: (m) => inbound.push(m),
      downloadMedia: async (raw) => {
        if (raw.key.id === 'FAIL') throw new Error('sem rede');
        if (raw.key.id === 'AUD') await new Promise((r) => setTimeout(r, 60));
        return Buffer.from(`bytes-${raw.key.id}`);
      },
    },
  );
  const server = createGatewayServer(mgr, TOKEN);
  let base = '';
  const call = (path: string, body: object) =>
    fetch(`${base}${path}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  beforeAll(async () => {
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => {
    mgr.close();
    server.close();
  });
  async function connected() {
    const t = randomUUID();
    await mgr.start(t);
    const sock = socks.at(-1)!;
    sock.user = { id: '5511999990000:3@s.whatsapp.net' };
    sock.emit({ connection: 'open' });
    return { t, sock };
  }

  it('baixa o áudio e a foto e repassa junto, na ordem da conversa; sem download vai só o tipo', async () => {
    const { t, sock } = await connected();
    inbound.length = 0;
    const jid = '5511987654321@s.whatsapp.net';
    sock.emitUpsert([
      {
        key: { remoteJid: jid, id: 'AUD' },
        message: {
          audioMessage: {
            mimetype: 'audio/ogg; codecs=opus',
            seconds: 7,
            ptt: true,
            fileLength: 9,
          },
        },
      },
      { key: { remoteJid: jid, id: 'TXT' }, message: { conversation: 'ouviu?' } },
      { key: { remoteJid: jid, id: 'FAIL' }, message: { imageMessage: { caption: 'foto' } } },
      // Grande demais: nem tenta baixar.
      {
        key: { remoteJid: jid, id: 'BIG' },
        message: { imageMessage: { mimetype: 'image/jpeg', fileLength: 50 * 1024 * 1024 } },
      },
    ]);
    for (let i = 0; i < 50 && inbound.length < 4; i++) await wait(10);
    expect(inbound.map((m) => m.id)).toEqual(['AUD', 'TXT', 'FAIL', 'BIG']);
    expect(inbound[0]!.media).toEqual({
      mimetype: 'audio/ogg',
      data: Buffer.from('bytes-AUD').toString('base64'),
      seconds: 7,
      ptt: true,
    });
    expect(inbound[1]!.media).toBeUndefined();
    expect(inbound[2]).toMatchObject({ kind: 'image', text: 'foto' });
    expect(inbound[2]!.media).toBeUndefined();
    expect(inbound[3]!.media).toBeUndefined();
    await mgr.logout(t);
  });

  it('baixa vídeo e documento com o nome e repassa junto (0.351)', async () => {
    const { t, sock } = await connected();
    inbound.length = 0;
    const jid = '5511987654321@s.whatsapp.net';
    sock.emitUpsert([
      {
        key: { remoteJid: jid, id: 'VID' },
        message: { videoMessage: { mimetype: 'video/mp4', caption: 'olha', fileLength: 20 } },
      },
      {
        key: { remoteJid: jid, id: 'DOC' },
        message: {
          documentWithCaptionMessage: {
            message: {
              documentMessage: {
                mimetype: 'application/vnd.ms-excel',
                fileName: 'precos.xls',
                caption: 'tabela',
                fileLength: 9,
              },
            },
          },
        },
      },
    ]);
    for (let i = 0; i < 50 && inbound.length < 2; i++) await wait(10);
    expect(inbound[0]).toMatchObject({ kind: 'video', text: 'olha' });
    expect(inbound[0]!.media).toEqual({
      mimetype: 'video/mp4',
      data: Buffer.from('bytes-VID').toString('base64'),
    });
    expect(inbound[1]).toMatchObject({ kind: 'document' });
    expect(inbound[1]!.media).toEqual({
      mimetype: 'application/vnd.ms-excel',
      data: Buffer.from('bytes-DOC').toString('base64'),
      fileName: 'precos.xls',
    });
    await mgr.logout(t);
  });

  it('manda vídeo (MP4/MOV) e qualquer documento com o nome (0.351)', async () => {
    const { t, sock } = await connected();
    const mp4 = Buffer.concat([
      Buffer.from([0, 0, 0, 24]),
      Buffer.from('ftypisom'),
      Buffer.alloc(30),
    ]);
    let r = await call(`/v1/sessions/${t}/media`, {
      to: '5511987654321',
      kind: 'video',
      data: mp4.toString('base64'),
      caption: 'o lanche',
    });
    expect(r.status).toBe(200);
    expect(sock.docs.at(-1)).toMatchObject({ fileName: 'video', caption: 'o lanche', size: 42 });
    // Vídeo que não é MP4/MOV de verdade é recusado.
    r = await call(`/v1/sessions/${t}/media`, {
      to: '5511987654321',
      kind: 'video',
      data: Buffer.from('nada de video').toString('base64'),
    });
    expect(r.status).toBe(422);
    const docx = Buffer.from('PK\x03\x04 conteudo');
    r = await call(`/v1/sessions/${t}/media`, {
      to: '5511987654321',
      kind: 'document',
      data: docx.toString('base64'),
      fileName: 'Cardápio de verão.docx',
      mimetype: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    });
    expect(r.status).toBe(200);
    expect(sock.docs.at(-1)).toMatchObject({
      fileName: 'Cardápio de verão.docx',
      mimetype: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    });
    // Nome com pasta ou tipo estranho: recusado.
    for (const bad of [
      { fileName: '../../etc/passwd', mimetype: 'text/plain' },
      { fileName: 'a.txt', mimetype: 'text/plain; charset=utf-8' },
    ]) {
      r = await call(`/v1/sessions/${t}/media`, {
        to: '5511987654321',
        kind: 'document',
        data: docx.toString('base64'),
        ...bad,
      });
      expect(r.status).toBe(422);
    }
    await mgr.logout(t);
  });

  it('manda nota de voz (OGG) e foto pelo tipo real do arquivo; recusa o que não é áudio nem foto', async () => {
    const { t, sock } = await connected();
    const ogg = Buffer.concat([Buffer.from('OggS'), Buffer.alloc(40, 1)]);
    const webm = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(40, 1)]);
    const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(40, 1)]);
    let r = await call(`/v1/sessions/${t}/media`, {
      to: '5511987654321',
      data: ogg.toString('base64'),
      seconds: 4,
    });
    expect(r.status).toBe(200);
    const audioId = ((await r.json()) as { id: string }).id;
    r = await call(`/v1/sessions/${t}/media`, {
      to: '5511987654321',
      data: webm.toString('base64'),
    });
    expect(r.status).toBe(200);
    expect(sock.audios).toEqual([
      {
        jid: '5511987654321@s.whatsapp.net',
        mimetype: 'audio/ogg; codecs=opus',
        ptt: true,
        size: 44,
      },
      { jid: '5511987654321@s.whatsapp.net', mimetype: 'audio/webm', ptt: false, size: 44 },
    ]);
    r = await call(`/v1/sessions/${t}/media`, {
      to: '5511987654321',
      data: jpg.toString('base64'),
      caption: 'olha',
    });
    expect(r.status).toBe(200);
    expect(sock.docs.at(-1)).toMatchObject({ caption: 'olha', size: 44 });
    r = await call(`/v1/sessions/${t}/media`, {
      to: '5511987654321',
      data: Buffer.from('%PDF-1.4 nada').toString('base64'),
    });
    expect(r.status).toBe(422);
    // O áudio que o gateway mandou não volta como "resposta pelo celular".
    inbound.length = 0;
    sock.emitUpsert(
      [
        {
          key: { remoteJid: '5511987654321@s.whatsapp.net', id: audioId, fromMe: true },
          message: { audioMessage: {} },
        },
      ],
      'append',
    );
    await wait(20);
    expect(inbound).toEqual([]);
    await mgr.logout(t);
  });
});
