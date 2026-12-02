import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
  UnprocessableEntityException,
} from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import type { Ctx } from '../common/context';
import { one, q } from '../common/sql';
import { DatabaseService, Tx } from '../database/database.service';
import { RealtimeService } from '../realtime/realtime.service';
import { GatewayClient } from './gateway.client';
import {
  chatKeyOf,
  cleanShortcut,
  phoneOfJid,
  previewOf,
  sniffInboxMedia,
  takeoverUntil,
} from './wa-inbox-rules';
import { WhatsAppUnavailableError } from './whatsapp.client';
import { WhatsAppInbound, WhatsAppInboundService } from './whatsapp-inbound.service';

export type WaAuthor = 'customer' | 'ai' | 'staff' | 'phone' | 'system';
type WaKind =
  'text' | 'image' | 'audio' | 'video' | 'document' | 'sticker' | 'location' | 'contact' | 'other';

export interface InboxChat {
  id: string;
  key: string;
  phone: string | null;
  name: string | null;
  customerName: string | null;
  lastAt: string;
  lastPreview: string;
  lastAuthor: WaAuthor | null;
  unread: number;
  /** A IA está quieta nesta conversa (alguém da equipe assumiu ou ela chamou a equipe). */
  aiPaused: boolean;
  aiPausedUntil: string | null;
  /** A própria IA chamou a equipe (a conversa precisa de alguém). */
  handoff: boolean;
}

export interface InboxMessage {
  id: string;
  direction: 'in' | 'out';
  author: WaAuthor;
  kind: WaKind;
  body: string;
  status: 'received' | 'sent' | 'failed';
  error: string | null;
  createdAt: string;
  staffName: string | null;
  media: { url: string; mime: string; seconds: number | null } | null;
}

/** O que saiu pelo WhatsApp da loja e entra na conversa (IA, aviso, equipe). */
export interface OutRecord {
  /** Número ou JID usado no envio. */
  to: string;
  /** JID que o gateway confirmou (com ou sem o 9). */
  jid?: string;
  /** Chave da conversa quando quem mandou já sabe (a IA usa a mesma do ai_customer_chats). */
  key?: string;
  author: Exclude<WaAuthor, 'customer'>;
  kind?: WaKind;
  body: string;
  waId?: string | null;
  ok: boolean;
  error?: string | null;
  staffUserId?: string | null;
  mediaId?: string | null;
}

const PAGE_CHATS = 40;
const PAGE_MESSAGES = 60;
/** Áudio ou foto que a equipe manda pela caixa. */
export const MAX_INBOX_UPLOAD = 16 * 1024 * 1024;

export const mediaPath = (id: string) => `/api/v1/messaging/inbox/media/${id}`;

const CHAT_COLS = `c.id, c.chat_key AS "key", c.phone, c.name,
  (SELECT cu.name FROM customers cu
    WHERE c.phone IS NOT NULL AND app_phone_key(cu.phone) = app_phone_key(c.phone)
    ORDER BY cu.created_at LIMIT 1) AS "customerName",
  c.last_at AS "lastAt", c.last_preview AS "lastPreview", c.last_author AS "lastAuthor", c.unread,
  COALESCE(a.paused_until > now(), false) AS "aiPaused",
  CASE WHEN a.paused_until > now() THEN a.paused_until END AS "aiPausedUntil",
  COALESCE(a.paused_until > now() AND a.handoff_at IS NOT NULL, false) AS handoff`;

const MSG_COLS = `m.id, m.direction, m.author, m.kind, m.body, m.status, m.error,
  m.created_at AS "createdAt", u.name AS "staffName",
  m.media_id AS "mediaId", md.mime, md.seconds`;

type MsgRow = Omit<InboxMessage, 'media'> & {
  mediaId: string | null;
  mime: string | null;
  seconds: number | null;
};

const present = (r: MsgRow): InboxMessage => {
  const { mediaId, mime, seconds, ...rest } = r;
  return {
    ...rest,
    media: mediaId && mime ? { url: mediaPath(mediaId), mime, seconds } : null,
  };
};

/**
 * Caixa de conversas do WhatsApp dentro do sistema (Sistema › WhatsApp): guarda tudo o que passa
 * no número da loja (cliente, IA, avisos de pedido, equipe pelo sistema e pelo celular) e deixa a
 * equipe responder por texto, foto ou áudio. Responder pela caixa faz a IA ficar quieta na
 * conversa (como quando ela chama a equipe); devolver é um botão.
 */
@Injectable()
export class WaInboxService implements OnModuleInit {
  private readonly logger = new Logger('WaInbox');

  constructor(
    private readonly db: DatabaseService,
    private readonly realtime: RealtimeService,
    private readonly inbound: WhatsAppInboundService,
    private readonly gateway: GatewayClient,
    private readonly audit: AuditService,
  ) {}

  onModuleInit() {
    this.inbound.onRecord((m) => this.recordIn(m));
  }

  // ------------------------------------------------------------ gravar

  /** Mensagem que chegou (do cliente) ou que a loja mandou pelo próprio celular (fromMe). */
  async recordIn(m: WhatsAppInbound) {
    const key = chatKeyOf(m.from, m.jid);
    if (!/^[0-9]{5,20}$/.test(key)) return;
    const author: WaAuthor = m.fromMe ? 'phone' : 'customer';
    const data = m.media ? Buffer.from(m.media.data, 'base64') : null;
    const mime = data ? sniffInboxMedia(data) : null;
    const r = await this.db.withTenant({ tenantId: m.tenantId }, async (tx) => {
      const chat = await this.upsertChat(tx, m.tenantId, {
        key,
        jid: m.jid,
        phone: m.from ?? phoneOfJid(m.jid),
        name: m.fromMe ? null : m.pushName,
        moveJid: !m.fromMe,
      });
      const mediaId =
        data && mime ? await this.saveMedia(tx, m.tenantId, data, mime, m.media?.seconds) : null;
      const msg = await this.insertMessage(tx, m.tenantId, chat, {
        direction: m.fromMe ? 'out' : 'in',
        author,
        kind: m.kind,
        body: m.text,
        waId: m.id,
        status: m.fromMe ? 'sent' : 'received',
        mediaId,
        seconds: m.media?.seconds ?? null,
        at: m.timestamp,
      });
      return msg ? { chat, msg } : null;
    });
    if (r) this.notify(m.tenantId, r.chat, r.msg);
  }

  /**
   * O que a loja mandou pelo WhatsApp (resposta da IA, aviso de pedido, aniversário). Falha ao
   * gravar não atrapalha o envio (só fica de fora da caixa).
   */
  async recordOut(tenantId: string, o: OutRecord) {
    try {
      const jid = o.jid ?? (o.to.includes('@') ? o.to : null);
      const key = o.key ?? phoneOfJid(jid) ?? o.to.replace(/\D/g, '');
      if (!/^[0-9]{5,20}$/.test(key)) return null;
      const target = jid ?? `${key}@s.whatsapp.net`;
      if (!/^[0-9]{5,20}@(s\.whatsapp\.net|lid)$/.test(target)) return null;
      const r = await this.db.withTenant({ tenantId }, async (tx) => {
        const chat = await this.upsertChat(tx, tenantId, {
          key,
          jid: target,
          phone: phoneOfJid(target) ?? (o.to.includes('@') ? null : key),
          name: null,
          moveJid: false,
        });
        const msg = await this.insertMessage(tx, tenantId, chat, {
          direction: 'out',
          author: o.author,
          kind: o.kind ?? 'text',
          body: o.body,
          waId: o.waId ?? null,
          status: o.ok ? 'sent' : 'failed',
          error: o.error ?? null,
          staffUserId: o.staffUserId ?? null,
          mediaId: o.mediaId ?? null,
        });
        return msg ? { chat, msg } : null;
      });
      if (r) this.notify(tenantId, r.chat, r.msg);
      return r?.msg ?? null;
    } catch (e) {
      this.logger.warn(
        `mensagem enviada ficou fora da caixa (${tenantId}): ${(e as Error).message}`,
      );
      return null;
    }
  }

  private async upsertChat(
    tx: Tx,
    tenantId: string,
    c: { key: string; jid: string; phone: string | null; name: string | null; moveJid: boolean },
  ) {
    const r = await one<{ id: string }>(
      tx,
      `INSERT INTO wa_chats (tenant_id, chat_key, jid, phone, name)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (tenant_id, chat_key) DO UPDATE
         SET jid = CASE WHEN $6 THEN EXCLUDED.jid ELSE wa_chats.jid END,
             phone = COALESCE(EXCLUDED.phone, wa_chats.phone),
             name = COALESCE(EXCLUDED.name, wa_chats.name)
       RETURNING id`,
      [
        tenantId,
        c.key,
        c.jid,
        c.phone && /^[0-9]{8,20}$/.test(c.phone) ? c.phone : null,
        c.name?.trim().slice(0, 100) || null,
        c.moveJid,
      ],
    );
    return r!.id;
  }

  private async saveMedia(
    tx: Tx,
    tenantId: string,
    data: Buffer,
    mime: string,
    seconds?: number | null,
  ) {
    if (!data.length || data.length > MAX_INBOX_UPLOAD) return null;
    const r = await one<{ id: string }>(
      tx,
      `INSERT INTO wa_media (tenant_id, mime, bytes, seconds, data) VALUES ($1, $2, $3, $4, $5)
       RETURNING id`,
      [
        tenantId,
        mime,
        data.length,
        seconds != null ? Math.min(3600, Math.max(0, Math.round(seconds))) : null,
        data,
      ],
    );
    return r!.id;
  }

  private async insertMessage(
    tx: Tx,
    tenantId: string,
    chatId: string,
    m: {
      direction: 'in' | 'out';
      author: WaAuthor;
      kind: string;
      body: string;
      waId: string | null;
      status: 'received' | 'sent' | 'failed';
      error?: string | null;
      staffUserId?: string | null;
      mediaId: string | null;
      seconds?: number | null;
      at?: Date;
    },
  ) {
    const row = await one<{ id: string }>(
      tx,
      `INSERT INTO wa_messages
         (tenant_id, chat_id, direction, author, staff_user_id, kind, body, media_id, wa_id,
          status, error, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11, COALESCE($12, now()))
       ON CONFLICT (chat_id, wa_id) WHERE wa_id IS NOT NULL DO NOTHING
       RETURNING id`,
      [
        tenantId,
        chatId,
        m.direction,
        m.author,
        m.staffUserId ?? null,
        m.kind,
        m.body.slice(0, 4000),
        m.mediaId,
        m.waId?.slice(0, 128) || null,
        m.status,
        m.error?.slice(0, 300) ?? null,
        // A hora do WhatsApp só vale se não for do futuro (relógio do aparelho errado).
        m.at && m.at.getTime() <= Date.now() ? m.at : null,
      ],
    );
    if (!row) {
      // Repetição do gateway: o arquivo novo não fica órfão.
      if (m.mediaId) await q(tx, `DELETE FROM wa_media WHERE id = $1`, [m.mediaId]);
      return null;
    }
    await q(
      tx,
      `UPDATE wa_chats
          SET last_at = now(), last_preview = $2, last_author = $3,
              unread = CASE WHEN $3 = 'customer' THEN unread + 1
                            WHEN $3 IN ('staff', 'phone') THEN 0 ELSE unread END,
              last_in_wa_id = CASE WHEN $3 = 'customer' THEN COALESCE($4, last_in_wa_id)
                                   ELSE last_in_wa_id END
        WHERE id = $1`,
      [chatId, previewOf(m.kind, m.body, m.seconds), m.author, m.waId],
    );
    return row.id;
  }

  private notify(tenantId: string, chatId: string, messageId: string) {
    this.realtime.publish(tenantId, { type: 'wa.message', chatId, messageId });
  }

  // ------------------------------------------------------------ ler

  /** Situação para a tela: o número conectado pelo QR Code, a IA ligada e o nome dela. */
  async state(ctx: Ctx) {
    const s = await this.db.withTenant(ctx, (tx) =>
      one<{ enabled: boolean; provider: string; ai: boolean; agentName: string | null }>(
        tx,
        `SELECT COALESCE(m.enabled, false) AS enabled, COALESCE(m.provider, 'baileys') AS provider,
                COALESCE(a.whatsapp_enabled, false) AS ai, a.agent_name AS "agentName"
           FROM (SELECT 1) x
           LEFT JOIN tenant_messaging_settings m ON true
           LEFT JOIN ai_agent_settings a ON true`,
      ),
    );
    return {
      // A caixa precisa do WhatsApp pelo QR Code (a API oficial da Meta só manda modelos).
      available: !!s && s.provider === 'baileys' && this.gateway.configured,
      enabled: !!s?.enabled,
      ai: !!s?.ai,
      agentName: s?.agentName ?? null,
    };
  }

  listChats(ctx: Ctx, f: { q?: string; before?: string; filter?: 'unread' | 'team' | 'ai' }) {
    const term = f.q?.trim().toLowerCase() || null;
    const digits = term?.replace(/\D/g, '') || null;
    return this.db.withTenant(ctx, (tx) =>
      q<InboxChat>(
        tx,
        `SELECT ${CHAT_COLS}
           FROM wa_chats c LEFT JOIN ai_customer_chats a ON a.phone = c.chat_key
          WHERE ($1::text IS NULL OR lower(coalesce(c.name, '')) LIKE '%' || $1 || '%'
                 OR ($2::text IS NOT NULL AND coalesce(c.phone, c.chat_key) LIKE '%' || $2 || '%')
                 OR EXISTS (SELECT 1 FROM customers cu
                             WHERE c.phone IS NOT NULL
                               AND app_phone_key(cu.phone) = app_phone_key(c.phone)
                               AND lower(cu.name) LIKE '%' || $1 || '%'))
            AND ($3::timestamptz IS NULL OR c.last_at < $3)
            AND ($4::text IS NULL
                 OR ($4 = 'unread' AND c.unread > 0)
                 OR ($4 = 'team' AND a.paused_until > now())
                 OR ($4 = 'ai' AND (a.paused_until IS NULL OR a.paused_until <= now())))
          ORDER BY c.last_at DESC
          LIMIT ${PAGE_CHATS}`,
        [
          term?.replace(/[%_\\]/g, '') || null,
          digits && digits.length >= 3 ? digits : null,
          f.before ?? null,
          f.filter ?? null,
        ],
      ),
    );
  }

  async chat(ctx: Ctx, id: string) {
    const c = await this.db.withTenant(ctx, (tx) =>
      one<InboxChat>(
        tx,
        `SELECT ${CHAT_COLS} FROM wa_chats c LEFT JOIN ai_customer_chats a ON a.phone = c.chat_key
          WHERE c.id = $1`,
        [id],
      ),
    );
    if (!c) throw new NotFoundException('Conversa não encontrada');
    return c;
  }

  async messages(ctx: Ctx, chatId: string, before?: string) {
    await this.chat(ctx, chatId);
    const rows = await this.db.withTenant(ctx, (tx) =>
      q<MsgRow>(
        tx,
        `SELECT ${MSG_COLS}
           FROM wa_messages m
           LEFT JOIN users u ON u.id = m.staff_user_id
           LEFT JOIN wa_media md ON md.id = m.media_id
          WHERE m.chat_id = $1 AND ($2::timestamptz IS NULL OR m.created_at < $2)
          ORDER BY m.created_at DESC, m.id DESC
          LIMIT ${PAGE_MESSAGES}`,
        [chatId, before ?? null],
      ),
    );
    return { messages: rows.reverse().map(present), more: rows.length === PAGE_MESSAGES };
  }

  async message(ctx: Ctx, id: string) {
    const r = await this.db.withTenant(ctx, (tx) =>
      one<MsgRow & { chatId: string }>(
        tx,
        `SELECT ${MSG_COLS}, m.chat_id AS "chatId"
           FROM wa_messages m
           LEFT JOIN users u ON u.id = m.staff_user_id
           LEFT JOIN wa_media md ON md.id = m.media_id
          WHERE m.id = $1`,
        [id],
      ),
    );
    if (!r) throw new NotFoundException('Mensagem não encontrada');
    const { chatId, ...m } = r;
    return { chatId, message: present(m) };
  }

  /** Abriu a conversa: zera o contador e marca como lida no celular do cliente (tiques azuis). */
  async read(ctx: Ctx, chatId: string) {
    const r = await this.db.withTenant(ctx, (tx) =>
      one<{ jid: string; waId: string | null; unread: number }>(
        tx,
        `UPDATE wa_chats c SET unread = 0 FROM wa_chats old
          WHERE c.id = $1 AND old.id = c.id
          RETURNING c.jid, c.last_in_wa_id AS "waId", old.unread`,
        [chatId],
      ),
    );
    if (!r) throw new NotFoundException('Conversa não encontrada');
    if (r.unread > 0) {
      if (r.waId && this.gateway.configured)
        void this.gateway.markRead(ctx.tenantId, r.jid, r.waId).catch(() => false);
      this.realtime.publish(ctx.tenantId, { type: 'wa.chat', chatId });
    }
    return { ok: true };
  }

  /** Arquivo de uma mensagem (áudio, foto), para tocar ou mostrar na tela. */
  async media(ctx: Ctx, id: string) {
    const r = await this.db.withTenant(ctx, (tx) =>
      one<{ mime: string; data: Buffer }>(tx, `SELECT mime, data FROM wa_media WHERE id = $1`, [
        id,
      ]),
    );
    if (!r) throw new NotFoundException('Arquivo não encontrado');
    return r;
  }

  // ------------------------------------------------------------ responder

  private async target(ctx: Ctx, chatId: string) {
    const st = await this.state(ctx);
    if (!st.available)
      throw new ConflictException(
        'A caixa de conversas funciona com o WhatsApp conectado pelo QR Code',
      );
    const c = await this.db.withTenant(ctx, (tx) =>
      one<{ jid: string; key: string }>(
        tx,
        `SELECT jid, chat_key AS key FROM wa_chats WHERE id = $1`,
        [chatId],
      ),
    );
    if (!c) throw new NotFoundException('Conversa não encontrada');
    return c;
  }

  /**
   * Áudio gravado na caixa ou foto: sobe antes (com a barra de progresso da tela) e vai junto da
   * mensagem. O tipo sai do conteúdo. Arquivo que ficou sem mensagem some depois de um dia.
   */
  async upload(ctx: Ctx, data: Buffer, seconds?: number) {
    const mime = sniffInboxMedia(data);
    if (!mime || mime === 'image/gif')
      throw new UnprocessableEntityException('Envie um áudio ou uma foto (JPEG, PNG ou WebP)');
    if (data.length > MAX_INBOX_UPLOAD)
      throw new UnprocessableEntityException('Arquivo maior que 16 MB');
    const id = await this.db.withTenant(ctx, async (tx) => {
      await q(
        tx,
        `DELETE FROM wa_media md
          WHERE md.created_at < now() - interval '1 day'
            AND NOT EXISTS (SELECT 1 FROM wa_messages m WHERE m.media_id = md.id)`,
      );
      return this.saveMedia(
        tx,
        ctx.tenantId,
        data,
        mime,
        mime.startsWith('audio/') ? seconds : null,
      );
    });
    return { id: id!, kind: mime.startsWith('audio/') ? ('audio' as const) : ('image' as const) };
  }

  /**
   * Resposta da equipe: texto, ou áudio/foto que já subiu (com legenda na foto). Sai pelo número
   * da loja e a IA fica quieta nesta conversa.
   */
  async send(
    ctx: Ctx,
    chatId: string,
    input: { text?: string; mediaId?: string | null; seconds?: number },
  ): Promise<InboxMessage | null> {
    const c = await this.target(ctx, chatId);
    const text = input.text?.trim() ?? '';
    const media = input.mediaId
      ? await this.db.withTenant(ctx, (tx) =>
          one<{ mime: string; data: Buffer; seconds: number | null; used: boolean }>(
            tx,
            `SELECT mime, data, seconds,
                    EXISTS (SELECT 1 FROM wa_messages m WHERE m.media_id = md.id) AS used
               FROM wa_media md WHERE id = $1`,
            [input.mediaId],
          ),
        )
      : null;
    if (input.mediaId && (!media || media.used))
      throw new UnprocessableEntityException('Arquivo não encontrado: envie de novo');
    if (!media && !text) throw new UnprocessableEntityException('Escreva uma mensagem');
    const audio = !!media?.mime.startsWith('audio/');
    let r: Awaited<ReturnType<GatewayClient['send']>>;
    try {
      r = media
        ? await this.gateway.sendMedia(ctx.tenantId, c.jid, {
            data: media.data,
            seconds: audio ? (media.seconds ?? input.seconds) : undefined,
            caption: audio ? undefined : text || undefined,
          })
        : await this.gateway.send(ctx.tenantId, c.jid, text);
    } catch (e) {
      if (e instanceof WhatsAppUnavailableError)
        throw new ConflictException('WhatsApp desconectado: reconecte para responder');
      throw e;
    }
    // Áudio com texto: o texto vai logo depois, numa mensagem só dele (o áudio não tem legenda).
    const id = await this.recordOut(ctx.tenantId, {
      to: c.jid,
      key: c.key,
      author: 'staff',
      kind: media ? (audio ? 'audio' : 'image') : 'text',
      body: audio ? '' : text,
      waId: r.ok ? (r.messageId ?? null) : null,
      ok: r.ok,
      error: r.ok ? null : r.error,
      staffUserId: ctx.userId,
      mediaId: input.mediaId ?? null,
    });
    if (r.ok) await this.takeOver(ctx, c.key);
    if (r.ok && audio && text) return this.send(ctx, chatId, { text });
    return id ? (await this.message(ctx, id)).message : null;
  }

  /** Conversa nova pelo número (botão "+" da lista). Devolve a conversa para a tela abrir. */
  async start(ctx: Ctx, phone: string, text: string) {
    const st = await this.state(ctx);
    if (!st.available)
      throw new ConflictException(
        'A caixa de conversas funciona com o WhatsApp conectado pelo QR Code',
      );
    let r: Awaited<ReturnType<GatewayClient['send']>>;
    try {
      r = await this.gateway.send(ctx.tenantId, phone, text);
    } catch (e) {
      if (e instanceof WhatsAppUnavailableError)
        throw new ConflictException('WhatsApp desconectado: reconecte para mandar mensagem');
      throw e;
    }
    if (!r.ok && !r.uncertain)
      throw new UnprocessableEntityException(r.error || 'Não deu para mandar para este número');
    const id = await this.recordOut(ctx.tenantId, {
      to: phone,
      jid: r.ok ? r.jid : undefined,
      author: 'staff',
      body: text,
      waId: r.ok ? (r.messageId ?? null) : null,
      ok: r.ok,
      error: r.ok ? null : r.error,
      staffUserId: ctx.userId,
    });
    if (!id) throw new UnprocessableEntityException('Número inválido');
    const m = await this.message(ctx, id);
    const key = (await this.chat(ctx, m.chatId)).key;
    if (r.ok) await this.takeOver(ctx, key);
    return { chatId: m.chatId };
  }

  /** "digitando..." no celular do cliente enquanto alguém escreve na caixa. */
  async typing(ctx: Ctx, chatId: string, kind: 'typing' | 'recording') {
    const c = await this.target(ctx, chatId);
    await this.gateway.typing(ctx.tenantId, c.jid, 6000, kind).catch(() => false);
    return { ok: true };
  }

  /** Assume a conversa (a IA fica quieta) ou devolve para a IA. */
  async setAi(ctx: Ctx, chatId: string, paused: boolean) {
    const c = await this.chat(ctx, chatId);
    if (paused) await this.takeOver(ctx, c.key, true);
    else
      await this.db.withTenant(ctx, async (tx) => {
        await q(
          tx,
          `UPDATE ai_customer_chats SET paused_until = NULL, handoff_at = NULL WHERE phone = $1`,
          [c.key],
        );
        await this.audit.record(tx, {
          tenantId: ctx.tenantId,
          actorUserId: ctx.userId,
          action: 'ai_agent.handoff_released',
          entity: 'ai_customer_chat',
          entityId: ctx.tenantId,
          data: { phone: `…${c.key.slice(-4)}`, from: 'inbox' },
          ip: ctx.ip,
        });
      });
    this.realtime.publish(ctx.tenantId, { type: 'wa.chat', chatId });
    return this.chat(ctx, chatId);
  }

  /**
   * Alguém da equipe respondeu (ou assumiu): a IA fica quieta pelo tempo da tela Assistente de
   * IA, como quando ela mesma chama a equipe. Sem a IA ligada, não muda nada.
   */
  private async takeOver(ctx: Ctx, key: string, force = false) {
    if (!/^[0-9]{8,20}$/.test(key)) return;
    const changed = await this.db.withTenant(ctx, async (tx) => {
      const s = await one<{ ai: boolean; minutes: number }>(
        tx,
        `SELECT whatsapp_enabled AS ai, handoff_minutes AS minutes FROM ai_agent_settings`,
      );
      if (!s?.ai && !force) return false;
      const until = takeoverUntil(s?.minutes ?? 720);
      const r = await one<{ phone: string }>(
        tx,
        `INSERT INTO ai_customer_chats (tenant_id, phone, paused_until)
         VALUES ($1, $2, $3)
         ON CONFLICT (tenant_id, phone) DO UPDATE
           SET paused_until = GREATEST(COALESCE(ai_customer_chats.paused_until, now()), $3)
         WHERE ai_customer_chats.paused_until IS NULL OR ai_customer_chats.paused_until < $3
         RETURNING phone`,
        [ctx.tenantId, key, until],
      );
      return !!r;
    });
    if (changed) {
      const c = await this.db.withTenant(ctx, (tx) =>
        one<{ id: string }>(tx, `SELECT id FROM wa_chats WHERE chat_key = $1`, [key]),
      );
      if (c) this.realtime.publish(ctx.tenantId, { type: 'wa.chat', chatId: c.id });
    }
  }

  // ------------------------------------------------------------ respostas rápidas

  quickReplies(ctx: Ctx) {
    return this.db.withTenant(ctx, (tx) =>
      q<{ id: string; shortcut: string; body: string }>(
        tx,
        `SELECT id, shortcut, body FROM wa_quick_replies ORDER BY position, shortcut`,
      ),
    );
  }

  /** Troca a lista inteira (a tela edita tudo de uma vez). */
  async saveQuickReplies(ctx: Ctx, list: { shortcut: string; body: string }[]) {
    const seen = new Set<string>();
    const clean = list
      .map((r) => ({ shortcut: cleanShortcut(r.shortcut), body: r.body.trim().slice(0, 1000) }))
      .filter((r): r is { shortcut: string; body: string } => {
        if (!r.shortcut || !r.body || seen.has(r.shortcut)) return false;
        seen.add(r.shortcut);
        return true;
      })
      .slice(0, 50);
    await this.db.withTenant(ctx, async (tx) => {
      await q(tx, `DELETE FROM wa_quick_replies`);
      for (const [i, r] of clean.entries())
        await q(
          tx,
          `INSERT INTO wa_quick_replies (tenant_id, shortcut, body, position) VALUES ($1,$2,$3,$4)`,
          [ctx.tenantId, r.shortcut, r.body, i],
        );
      await this.audit.record(tx, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'messaging.quick_replies_saved',
        entity: 'wa_quick_replies',
        entityId: ctx.tenantId,
        data: { count: clean.length },
        ip: ctx.ip,
      });
    });
    return this.quickReplies(ctx);
  }
}
