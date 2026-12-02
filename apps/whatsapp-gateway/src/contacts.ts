import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { open, seal } from './crypto.js';
import { tenantDir } from './auth-store.js';

/** Um contato da agenda do celular da loja, como o WhatsApp sincroniza com o aparelho conectado. */
export interface WaContact {
  /** Número só com dígitos (DDI + DDD + número). */
  phone: string;
  /** Nome salvo na agenda do celular (ou o nome de usuário), quando houver. */
  name: string | null;
  /** Conversa para responder (número@s.whatsapp.net, ou @lid quando o WhatsApp esconde). */
  jid: string;
}

/** O que o Baileys manda em contacts.upsert / contacts.update. */
export interface RawContact {
  id?: string | null;
  name?: string | null;
  notify?: string | null;
  verifiedName?: string | null;
  username?: string | null;
  lid?: string | null;
  phoneNumber?: string | null;
}

const PHONE_JID = /^([0-9]{8,15})(?::[0-9]+)?@s\.whatsapp\.net$/;
const LID_JID = /^[0-9]{5,20}@lid$/;
/** Agenda grande demais não cabe na tela nem faz sentido importar inteira. */
export const MAX_CONTACTS = 5000;
const FILE = 'contacts.sealed';

/**
 * Contato do Baileys → contato com número. Sem número (só @lid, grupo, canal, status) fica de
 * fora: a loja precisa do número para chamar.
 */
export function contactOf(c: RawContact): WaContact | null {
  const id = c.id ?? '';
  const pn = PHONE_JID.exec(id)?.[1] ?? PHONE_JID.exec(c.phoneNumber ?? '')?.[1] ?? null;
  if (!pn) return null;
  const name =
    [c.name, c.verifiedName, c.notify, c.username]
      .map((n) => n?.replace(/[\u0000-\u001f\u007f]/g, '').trim())
      .find((n) => n)
      ?.slice(0, 100) ?? null;
  const jid = PHONE_JID.test(id)
    ? `${pn}@s.whatsapp.net`
    : LID_JID.test(id)
      ? id
      : `${pn}@s.whatsapp.net`;
  return { phone: pn, name, jid };
}

/**
 * Agenda de contatos de cada restaurante: chega pelo WhatsApp (contacts.upsert, no pareamento ou
 * quando a loja pede para importar) e fica CIFRADA na pasta da sessão (some junto com ela no
 * "Desconectar"). Nome novo nunca apaga um nome salvo por um vazio.
 */
export class ContactBook {
  private readonly books = new Map<string, Map<string, WaContact>>();
  private readonly loading = new Map<string, Promise<Map<string, WaContact>>>();
  private readonly timers = new Map<string, NodeJS.Timeout>();
  private readonly writing = new Map<string, Promise<void>>();

  constructor(
    private readonly dataDir: string,
    private readonly key: Buffer,
    private readonly saveDelayMs = 2000,
  ) {}

  private async book(tenantId: string) {
    const have = this.books.get(tenantId);
    if (have) return have;
    let p = this.loading.get(tenantId);
    if (!p) {
      p = this.read(tenantId).finally(() => this.loading.delete(tenantId));
      this.loading.set(tenantId, p);
    }
    const b = await p;
    if (!this.books.has(tenantId)) this.books.set(tenantId, b);
    return this.books.get(tenantId)!;
  }

  private async read(tenantId: string) {
    const map = new Map<string, WaContact>();
    try {
      const raw = await readFile(join(tenantDir(this.dataDir, tenantId), FILE));
      const list = JSON.parse(open(this.key, raw, `${tenantId}:contacts`).toString('utf8'));
      if (Array.isArray(list))
        for (const c of list as WaContact[])
          if (c && typeof c.phone === 'string' && /^[0-9]{8,15}$/.test(c.phone))
            map.set(c.phone, {
              phone: c.phone,
              name: typeof c.name === 'string' ? c.name.slice(0, 100) : null,
              jid: typeof c.jid === 'string' ? c.jid : `${c.phone}@s.whatsapp.net`,
            });
    } catch {
      /* sem arquivo ainda (ou de outra chave): começa vazia */
    }
    return map;
  }

  /** Junta contatos novos à agenda. Devolve quantos entraram ou mudaram. */
  async add(tenantId: string, raw: RawContact[]) {
    const b = await this.book(tenantId);
    let changed = 0;
    for (const r of raw) {
      const c = contactOf(r);
      if (!c) continue;
      const old = b.get(c.phone);
      if (!old && b.size >= MAX_CONTACTS) continue;
      const next = { ...c, name: c.name ?? old?.name ?? null };
      if (old && old.name === next.name && old.jid === next.jid) continue;
      b.set(c.phone, next);
      changed++;
    }
    if (changed) this.scheduleSave(tenantId);
    return changed;
  }

  async list(tenantId: string): Promise<WaContact[]> {
    const b = await this.book(tenantId);
    return [...b.values()].sort((a, z) =>
      (a.name ?? `~${a.phone}`).localeCompare(z.name ?? `~${z.phone}`, 'pt-BR'),
    );
  }

  /** Desconectou: esquece a agenda (o arquivo some junto com a pasta da sessão). */
  forget(tenantId: string) {
    clearTimeout(this.timers.get(tenantId));
    this.timers.delete(tenantId);
    this.books.delete(tenantId);
  }

  private scheduleSave(tenantId: string) {
    if (this.timers.has(tenantId)) return;
    const t = setTimeout(() => {
      this.timers.delete(tenantId);
      void this.save(tenantId).catch(() => undefined);
    }, this.saveDelayMs);
    t.unref?.();
    this.timers.set(tenantId, t);
  }

  /** Grava agora (uma gravação por vez: duas não brigam pelo mesmo arquivo temporário). */
  save(tenantId: string): Promise<void> {
    const prev = this.writing.get(tenantId) ?? Promise.resolve();
    const next = prev.then(
      () => this.write(tenantId),
      () => this.write(tenantId),
    );
    this.writing.set(tenantId, next);
    return next;
  }

  private async write(tenantId: string) {
    const b = this.books.get(tenantId);
    if (!b) return;
    const dir = tenantDir(this.dataDir, tenantId);
    await mkdir(dir, { recursive: true, mode: 0o700 });
    const plain = Buffer.from(JSON.stringify([...b.values()]));
    const path = join(dir, FILE);
    await writeFile(`${path}.tmp`, seal(this.key, plain, `${tenantId}:contacts`), { mode: 0o600 });
    await rename(`${path}.tmp`, path);
  }
}
