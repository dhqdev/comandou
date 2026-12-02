import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ContactBook, contactOf } from './contacts.js';
import { SessionManager, type ConnectionUpdate, type SocketLike } from './sessions.js';

const key = randomBytes(32);

describe('agenda de contatos do celular da loja', () => {
  it('só entra contato com número; nome da agenda primeiro', () => {
    expect(
      contactOf({ id: '5511987654321@s.whatsapp.net', name: 'Ana', notify: 'aninha' }),
    ).toEqual({ phone: '5511987654321', name: 'Ana', jid: '5511987654321@s.whatsapp.net' });
    // @lid com o número junto: responde pelo @lid, guarda o número.
    expect(
      contactOf({ id: '123456789012@lid', phoneNumber: '5511912345678@s.whatsapp.net' }),
    ).toEqual({ phone: '5511912345678', name: null, jid: '123456789012@lid' });
    expect(contactOf({ id: '123456789012@lid' })).toBeNull();
    expect(contactOf({ id: '1203630@g.us', name: 'Grupo' })).toBeNull();
    expect(contactOf({ id: 'status@broadcast' })).toBeNull();
  });

  it('guarda cifrado, junta sem perder o nome e volta depois de reiniciar', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'wa-contacts-'));
    const t = randomUUID();
    const a = new ContactBook(dir, key, 0);
    await a.add(t, [
      { id: '5511987654321@s.whatsapp.net', name: 'Bruno' },
      { id: '5511999990000@s.whatsapp.net', notify: 'Carla' },
    ]);
    // Atualização sem nome não apaga o nome salvo.
    expect(await a.add(t, [{ id: '5511987654321@s.whatsapp.net' }])).toBe(0);
    await a.save(t);
    const b = new ContactBook(dir, key, 0);
    expect((await b.list(t)).map((c) => c.name)).toEqual(['Bruno', 'Carla']);
    // Outra chave não abre o arquivo (começa vazia).
    expect(await new ContactBook(dir, randomBytes(32), 0).list(t)).toEqual([]);
  });
});

class Sock implements SocketLike {
  handlers: Record<string, ((u: never) => void)[]> = {};
  user = { id: '5511900000000:1@s.whatsapp.net' };
  synced: string[][] = [];
  versions: unknown[] = [];
  ev = {
    on: (event: string, fn: (u: never) => void) => {
      (this.handlers[event] ??= []).push(fn);
    },
  } as SocketLike['ev'];
  emit(event: string, u: unknown) {
    for (const h of this.handlers[event] ?? []) (h as (x: unknown) => void)(u);
  }
  authState = {
    keys: {
      set: (d: Record<string, Record<string, unknown>>) => {
        this.versions.push(d);
      },
    },
  };
  async resyncAppState(c: readonly string[]) {
    this.synced.push([...c]);
    this.emit('contacts.upsert', [{ id: '5521988887777@s.whatsapp.net', name: 'Diego' }]);
  }
  async profilePictureUrl(jid: string) {
    if (jid.startsWith('5511')) return 'https://pps.whatsapp.net/v/t61/foto.jpg';
    throw Object.assign(new Error('not-authorized'), { output: { statusCode: 401 } });
  }
  async onWhatsApp(...jids: string[]) {
    return jids.map((jid) => ({ jid, exists: true }));
  }
  async sendMessage() {
    return { key: { id: 'X' } };
  }
  async logout() {}
  end() {}
}

describe('importar contatos e foto do perfil', () => {
  it('pede a agenda inteira de novo e devolve a foto (ou nada quando está escondida)', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'wa-sess-'));
    const t = randomUUID();
    let sock!: Sock;
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
    const fetched: string[] = [];
    const mgr = new SessionManager(
      dir,
      key,
      () => {
        sock = new Sock();
        return sock;
      },
      () => undefined,
      {
        contacts: new ContactBook(dir, key, 0),
        fetchImage: async (u) => {
          fetched.push(u);
          return jpeg;
        },
      },
    );
    await mgr.start(t);
    sock.emit('connection.update', { connection: 'open' } satisfies ConnectionUpdate);
    sock.emit('contacts.upsert', [{ id: '5511987654321@s.whatsapp.net', name: 'Bruno' }]);
    await new Promise((r) => setTimeout(r, 10));
    expect((await mgr.contacts(t)).map((c) => c.name)).toEqual(['Bruno']);

    const all = await mgr.contacts(t, true);
    expect(sock.synced).toEqual([['critical_unblock_low']]);
    expect(sock.versions).toEqual([{ 'app-state-sync-version': { critical_unblock_low: null } }]);
    await new Promise((r) => setTimeout(r, 10));
    expect((await mgr.contacts(t)).map((c) => c.name)).toEqual(['Bruno', 'Diego']);
    expect(all.length).toBeGreaterThanOrEqual(1);

    expect(await mgr.avatar(t, { jid: '5511987654321@s.whatsapp.net' })).toEqual(jpeg);
    expect(fetched).toEqual(['https://pps.whatsapp.net/v/t61/foto.jpg']);
    expect(await mgr.avatar(t, { jid: '5521988887777@s.whatsapp.net' })).toBeNull();
    mgr.close();
  });
});
