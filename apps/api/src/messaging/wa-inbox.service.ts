import {
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
  UnprocessableEntityException,
} from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import type { Ctx } from '../common/context';
import { one, q } from '../common/sql';
import { VoiceEnhancer } from '../common/voice-enhance';
import { ENV, Env } from '../config/env';
import { DatabaseService, Tx } from '../database/database.service';
import { RealtimeService } from '../realtime/realtime.service';
import { GatewayClient } from './gateway.client';
import {
  chatKeyOf,
  cleanShortcut,
  DEFAULT_QUICK_REPLIES,
  phoneOfJid,
  previewOf,
  classifyInboxFile,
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
  /** Foto do perfil: true = tem (GET …/avatar), false = não tem ou esconde, null = ainda não sabe. */
  hasAvatar: boolean | null;
  avatarAt: string | null;
}

/** Pedido do cliente no topo da conversa (o em andamento, senão o último). */
export interface ChatOrder {
  id: string;
  number: number;
  status: string;
  channel: string;
  total: string;
  paymentStatus: string;
  createdAt: string;
  items: { name: string; quantity: number }[];
  itemCount: number;
}

/**
 * Conta em aberto do cliente da conversa (Fechar conta no topo, 0.383): comanda aberta em que ele
 * tem pedido, ou pedido fora de comanda ainda sem pagar (nem concluído, nem cancelado).
 */
export interface OpenBill {
  kind: 'tab' | 'order';
  id: string;
  number: number;
  /** Pedido: o canal; comanda: a mesa (se tiver). */
  channel: string | null;
  table: string | null;
  status: string | null;
  /** O que falta pagar (comanda: a soma dos pedidos, sem a taxa de serviço). */
  balance: string;
  createdAt: string;
}

/** Quem é o cliente da conversa, para o topo: cadastro, pedido e quantos já fez. */
export interface ChatCustomer {
  customerId: string | null;
  name: string | null;
  orders: number;
  since: string | null;
  order: ChatOrder | null;
  open: OpenBill[];
}

/** Contato para começar uma conversa: agenda do celular da loja ou cliente do Comandou. */
export interface InboxContact {
  phone: string;
  name: string | null;
  source: 'agenda' | 'cliente';
  chatId: string | null;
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
  media: {
    url: string;
    mime: string;
    seconds: number | null;
    /** Nome do arquivo (documento e vídeo, 0.351). */
    name: string | null;
    bytes: number;
  } | null;
  /** O que foi falado no áudio (a IA ouviu o cliente, ou o texto da resposta em áudio da IA). */
  transcript: string | null;
  /** Reações do WhatsApp na mensagem: a do cliente e a da loja (pelo celular). */
  reactions: { customer?: string; store?: string };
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
  transcript?: string | null;
}

const PAGE_CHATS = 40;
const PAGE_MESSAGES = 60;
/** Áudio, foto, vídeo ou documento que a equipe manda pela caixa (e o maior que guarda). */
export const MAX_INBOX_UPLOAD = 16 * 1024 * 1024;

export const mediaPath = (id: string) => `/api/v1/messaging/inbox/media/${id}`;

const CHAT_COLS = `c.id, c.chat_key AS "key", c.phone, c.name,
  (SELECT cu.name FROM customers cu
    WHERE c.phone IS NOT NULL AND app_phone_key(cu.phone) = app_phone_key(c.phone)
    ORDER BY cu.created_at LIMIT 1) AS "customerName",
  c.last_at AS "lastAt", c.last_preview AS "lastPreview", c.last_author AS "lastAuthor", c.unread,
  COALESCE(a.paused_until > now(), false) AS "aiPaused",
  CASE WHEN a.paused_until > now() THEN a.paused_until END AS "aiPausedUntil",
  COALESCE(a.paused_until > now() AND a.handoff_at IS NOT NULL, false) AS handoff,
  CASE WHEN av.chat_key IS NULL THEN NULL ELSE av.data IS NOT NULL END AS "hasAvatar",
  av.fetched_at AS "avatarAt"`;

/** Conversa com o que a lista e o topo mostram (IA da conversa e foto do perfil). */
const CHAT_FROM = `wa_chats c
  LEFT JOIN ai_customer_chats a ON a.phone = c.chat_key
  LEFT JOIN wa_avatars av ON av.chat_key = c.chat_key`;

const MSG_COLS = `m.id, m.direction, m.author, m.kind, m.body, m.status, m.error, m.transcript,
  m.reactions,
  m.created_at AS "createdAt", u.name AS "staffName",
  m.media_id AS "mediaId", md.mime, md.seconds, md.file_name AS "fileName", md.bytes`;

type MsgRow = Omit<InboxMessage, 'media'> & {
  mediaId: string | null;
  mime: string | null;
  seconds: number | null;
  fileName: string | null;
  bytes: number | null;
};

/** O arquivo combina com o tipo da mensagem do WhatsApp? Documento aceita qualquer arquivo. */
function fitsKind(kind: string, file: 'audio' | 'image' | 'video' | 'document'): boolean {
  if (kind === 'document') return true;
  if (kind === 'sticker') return file === 'image';
  return kind === file;
}

/** Tipo de mensagem do WhatsApp pelo arquivo guardado (documento tem sempre o nome). */
function mediaKind(mime: string, name: string | null): 'audio' | 'image' | 'video' | 'document' {
  if (mime.startsWith('audio/')) return 'audio';
  if (mime.startsWith('video/')) return 'video';
  if (/^image\/(jpeg|png|webp)$/.test(mime) && !name) return 'image';
  return 'document';
}

const present = (r: MsgRow): InboxMessage => {
  const { mediaId, mime, seconds, fileName, bytes, ...rest } = r;
  return {
    ...rest,
    media:
      mediaId && mime
        ? { url: mediaPath(mediaId), mime, seconds, name: fileName, bytes: bytes ?? 0 }
        : null,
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
    @Inject(ENV) private readonly env: Env,
    private readonly db: DatabaseService,
    private readonly realtime: RealtimeService,
    private readonly inbound: WhatsAppInboundService,
    private readonly gateway: GatewayClient,
    private readonly audit: AuditService,
    private readonly voice: VoiceEnhancer,
  ) {}

  onModuleInit() {
    this.inbound.onRecord((m) => this.recordIn(m));
  }

  // ------------------------------------------------------------ gravar

  /** Mensagem que chegou (do cliente) ou que a loja mandou pelo próprio celular (fromMe). */
  async recordIn(m: WhatsAppInbound) {
    const key = chatKeyOf(m.from, m.jid);
    if (!/^[0-9]{5,20}$/.test(key)) return;
    if (m.kind === 'reaction') return this.recordReaction(m, key);
    const author: WaAuthor = m.fromMe ? 'phone' : 'customer';
    const data = m.media ? Buffer.from(m.media.data, 'base64') : null;
    // Vídeo e documento também chegam com o arquivo (0.351); o tipo sai do conteúdo.
    const got = data
      ? classifyInboxFile(data, { mime: m.media?.mimetype, kind: m.kind, name: m.media?.fileName })
      : null;
    // Foto, figurinha, áudio e vídeo só ficam se o conteúdo for mesmo isso (um "SVG" com cara de
    // foto não vira arquivo); qualquer coisa só vale quando veio como documento.
    const file = got && fitsKind(m.kind, got.kind) ? got : null;
    const r = await this.db.withTenant({ tenantId: m.tenantId }, async (tx) => {
      const chat = await this.upsertChat(tx, m.tenantId, {
        key,
        jid: m.jid,
        phone: m.from ?? phoneOfJid(m.jid),
        name: m.fromMe ? null : m.pushName,
        moveJid: !m.fromMe,
      });
      const mediaId =
        data && file
          ? await this.saveMedia(tx, m.tenantId, data, file.mime, m.media?.seconds, file.name)
          : null;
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
    // Cliente chamou: a foto do perfil dele já aparece na lista (busca em segundo plano).
    if (r && !m.fromMe)
      void this.refreshAvatar(m.tenantId, key, m.jid, m.from ?? phoneOfJid(m.jid)).catch(
        () => undefined,
      );
  }

  /**
   * Reação do WhatsApp (0.305): o cliente (ou a loja, pelo celular) pôs um emoji numa mensagem.
   * Fica na própria mensagem, uma por lado da conversa, como no WhatsApp; emoji vazio tira.
   * Reação a uma mensagem que não está na caixa (anterior à conexão) é ignorada.
   */
  private async recordReaction(m: WhatsAppInbound, key: string) {
    const target = m.reactTo?.slice(0, 128);
    if (!target) return;
    const who = m.fromMe ? 'store' : 'customer';
    const emoji = m.text.trim().slice(0, 32);
    const r = await this.db.withTenant({ tenantId: m.tenantId }, (tx) =>
      one<{ id: string; chatId: string }>(
        tx,
        `UPDATE wa_messages w
            SET reactions = CASE WHEN $4 = '' THEN w.reactions - $3
                                 ELSE w.reactions || jsonb_build_object($3::text, $4::text) END
           FROM wa_chats c
          WHERE c.chat_key = $1 AND w.chat_id = c.id AND w.wa_id = $2
          RETURNING w.id, w.chat_id AS "chatId"`,
        [key, target, who, emoji],
      ),
    );
    if (r) this.notify(m.tenantId, r.chatId, r.id);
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
          transcript: o.transcript ?? null,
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
    name?: string | null,
  ) {
    if (!data.length || data.length > MAX_INBOX_UPLOAD) return null;
    const r = await one<{ id: string }>(
      tx,
      `INSERT INTO wa_media (tenant_id, mime, bytes, seconds, data, file_name)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id`,
      [
        tenantId,
        mime,
        data.length,
        seconds != null ? Math.min(3600, Math.max(0, Math.round(seconds))) : null,
        data,
        name ?? null,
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
      transcript?: string | null;
    },
  ) {
    const row = await one<{ id: string }>(
      tx,
      `INSERT INTO wa_messages
         (tenant_id, chat_id, direction, author, staff_user_id, kind, body, media_id, wa_id,
          status, error, created_at, transcript)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11, COALESCE($12, now()), $13)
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
        m.transcript?.slice(0, 4000) || null,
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

  /**
   * A IA ouviu o áudio do cliente: a transcrição entra na mensagem (a equipe lê embaixo do áudio)
   * e a prévia da lista mostra o que ele falou.
   */
  async setTranscript(tenantId: string, key: string, waId: string, text: string) {
    try {
      const r = await this.db.withTenant({ tenantId }, (tx) =>
        one<{ id: string; chatId: string }>(
          tx,
          `UPDATE wa_messages m SET transcript = $3
             FROM wa_chats c
            WHERE c.chat_key = $1 AND m.chat_id = c.id AND m.wa_id = $2
            RETURNING m.id, m.chat_id AS "chatId"`,
          [key, waId.slice(0, 128), text.slice(0, 4000)],
        ),
      );
      if (r)
        this.realtime.publish(tenantId, { type: 'wa.message', chatId: r.chatId, messageId: r.id });
    } catch (e) {
      this.logger.warn(`transcrição ficou fora da conversa (${tenantId}): ${(e as Error).message}`);
    }
  }

  /** Guarda o áudio que a IA mandou (para tocar na conversa). Null se não deu para guardar. */
  async saveOutMedia(tenantId: string, data: Buffer, seconds: number) {
    const mime = sniffInboxMedia(data);
    if (!mime) return null;
    try {
      return await this.db.withTenant({ tenantId }, (tx) =>
        this.saveMedia(tx, tenantId, data, mime, seconds),
      );
    } catch {
      return null;
    }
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
    const store = await this.store(ctx).catch(() => ({ name: null, url: null }));
    return {
      // A caixa precisa do WhatsApp pelo QR Code (a API oficial da Meta só manda modelos).
      available: !!s && s.provider === 'baileys' && this.gateway.configured,
      enabled: !!s?.enabled,
      ai: !!s?.ai,
      agentName: s?.agentName ?? null,
      // {loja} e {link} das respostas rápidas.
      storeName: store.name,
      storeUrl: store.url,
    };
  }

  /** Nome da loja e o endereço do cardápio online (domínio próprio ou subdomínio). */
  private store(ctx: { tenantId: string }) {
    return this.db.withCentral(ctx, async (tx) => {
      const t = await one<{ name: string; slug: string; host: string | null }>(
        tx,
        `SELECT t.name, t.slug,
                (SELECT d.hostname::text FROM tenant_domains d
                  WHERE d.tenant_id = t.id AND d.verified_at IS NOT NULL AND d.removed_at IS NULL
                  ORDER BY d.verified_at DESC LIMIT 1) AS host
           FROM tenants t WHERE t.id = $1`,
        [ctx.tenantId],
      );
      if (!t) return { name: null, url: null };
      const base = this.env.COMANDOU_BASE_DOMAIN;
      const host = t.host ?? `${t.slug}.${base}`;
      const scheme = base.endsWith('localhost') && !t.host ? 'http' : 'https';
      return { name: t.name, url: `${scheme}://${host}/pedir` };
    });
  }

  listChats(ctx: Ctx, f: { q?: string; before?: string; filter?: 'unread' | 'team' | 'ai' }) {
    const term = f.q?.trim().toLowerCase() || null;
    const digits = term?.replace(/\D/g, '') || null;
    return this.db.withTenant(ctx, (tx) =>
      q<InboxChat>(
        tx,
        `SELECT ${CHAT_COLS}
           FROM ${CHAT_FROM}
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
      one<InboxChat>(tx, `SELECT ${CHAT_COLS} FROM ${CHAT_FROM} WHERE c.id = $1`, [id]),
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

  /**
   * A loja reage a uma mensagem com um emoji (0.306, pedido do David: "responder usando os emojis
   * nas mensagens"). Vai pelo WhatsApp conectado e fica na mensagem como a reação da loja; o
   * mesmo emoji de novo (ou vazio) tira. Só mensagens que existem no WhatsApp (com wa_id).
   */
  async react(ctx: Ctx, messageId: string, emoji: string) {
    const m = await this.db.withTenant(ctx, (tx) =>
      one<{ chatId: string; jid: string; waId: string | null; direction: string; mine: string }>(
        tx,
        `SELECT m.chat_id AS "chatId", c.jid, m.wa_id AS "waId", m.direction,
                COALESCE(m.reactions->>'store', '') AS mine
           FROM wa_messages m JOIN wa_chats c ON c.id = m.chat_id
          WHERE m.id = $1`,
        [messageId],
      ),
    );
    if (!m) throw new NotFoundException('Mensagem não encontrada');
    if (!m.waId) throw new ConflictException('Esta mensagem não pode receber reação');
    await this.target(ctx, m.chatId);
    const next = emoji && emoji !== m.mine ? emoji : '';
    const ok = await this.gateway
      .react(ctx.tenantId, m.jid, m.waId, next, m.direction === 'out')
      .catch(() => false);
    if (!ok)
      throw new ConflictException('O WhatsApp não confirmou a reação. Tente de novo em instantes.');
    await this.db.withTenant(ctx, (tx) =>
      q(
        tx,
        `UPDATE wa_messages SET reactions = CASE WHEN $2 = '' THEN reactions - 'store'
                                ELSE reactions || jsonb_build_object('store', $2::text) END
          WHERE id = $1`,
        [messageId, next],
      ),
    );
    this.notify(ctx.tenantId, m.chatId, messageId);
    return { emoji: next };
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

  /** Arquivo de uma mensagem (áudio, foto, vídeo, documento), para tocar, mostrar ou baixar. */
  async media(ctx: Ctx, id: string) {
    const r = await this.db.withTenant(ctx, (tx) =>
      one<{ mime: string; data: Buffer; name: string | null }>(
        tx,
        `SELECT mime, data, file_name AS name FROM wa_media WHERE id = $1`,
        [id],
      ),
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
   * Arquivo que a equipe manda pela caixa (áudio gravado, foto, vídeo ou qualquer documento,
   * 0.351): sobe antes (com a barra de progresso da tela) e vai junto da mensagem. O tipo sai do
   * conteúdo; o informado só desempata. Arquivo que ficou sem mensagem some depois de um dia.
   * Nota de voz gravada na caixa (`voice`, 0.386) sai tratada pelo `VoiceEnhancer` (menos
   * ruído, voz clara, mesmo volume); sem o tratamento, vai como gravou.
   */
  async upload(
    ctx: Ctx,
    data: Buffer,
    o: { seconds?: number; mime?: string; name?: string; document?: boolean; voice?: boolean } = {},
  ) {
    if (data.length > MAX_INBOX_UPLOAD)
      throw new UnprocessableEntityException('Arquivo maior que 16 MB');
    let file = classifyInboxFile(data, {
      mime: o.mime,
      name: o.name,
      kind: o.document ? 'document' : null,
    });
    if (!file) throw new UnprocessableEntityException('Arquivo vazio');
    // Veio dizendo que é áudio, foto ou vídeo: tem que ser mesmo (documento sobe com o tipo dele).
    if (!o.document && file.kind === 'document')
      throw new UnprocessableEntityException('O arquivo não é o que diz ser: envie de novo');
    // GIF e foto que veio como arquivo vão como documento (o WhatsApp só manda foto JPEG/PNG/WebP).
    if (file.kind === 'image' && (file.mime === 'image/gif' || o.document))
      file = { kind: 'document', mime: file.mime, name: file.name ?? 'imagem' };
    let seconds = o.seconds;
    if (file.kind === 'audio' && o.voice && !o.document) {
      const better = await this.voice.enhance(data, file.mime);
      if (better) {
        data = better.data;
        seconds = better.seconds;
        file = { kind: 'audio', mime: better.mime, name: null };
      }
    }
    const f = file;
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
        f.mime,
        f.kind === 'audio' ? seconds : null,
        f.kind === 'document' || f.kind === 'video' ? f.name : null,
      );
    });
    return { id: id!, kind: f.kind };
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
          one<{
            mime: string;
            data: Buffer;
            seconds: number | null;
            name: string | null;
            used: boolean;
          }>(
            tx,
            `SELECT mime, data, seconds, file_name AS name,
                    EXISTS (SELECT 1 FROM wa_messages m WHERE m.media_id = md.id) AS used
               FROM wa_media md WHERE id = $1`,
            [input.mediaId],
          ),
        )
      : null;
    if (input.mediaId && (!media || media.used))
      throw new UnprocessableEntityException('Arquivo não encontrado: envie de novo');
    if (!media && !text) throw new UnprocessableEntityException('Escreva uma mensagem');
    const kind = media ? mediaKind(media.mime, media.name) : null;
    const audio = kind === 'audio';
    let r: Awaited<ReturnType<GatewayClient['send']>>;
    try {
      r = media
        ? await this.gateway.sendMedia(ctx.tenantId, c.jid, {
            data: media.data,
            kind: kind!,
            mimetype: media.mime,
            fileName: media.name ?? undefined,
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
      kind: kind ?? 'text',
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

  // ------------------------------------------------------------ foto do perfil

  /** Buscas de foto em andamento (a mesma conversa não pergunta duas vezes ao mesmo tempo). */
  private readonly avatarLoads = new Map<string, Promise<Buffer | null>>();

  /**
   * Foto do perfil do cliente. Guardada: com foto, 3 dias; sem foto (ou escondida), 1 dia. Depois
   * disso pergunta de novo ao WhatsApp. Sem WhatsApp conectado, fica a que já tinha.
   */
  async avatar(ctx: Ctx, chatId: string): Promise<Buffer | null> {
    const c = await this.db.withTenant(ctx, (tx) =>
      one<{ key: string; jid: string; phone: string | null }>(
        tx,
        `SELECT chat_key AS key, jid, phone FROM wa_chats WHERE id = $1`,
        [chatId],
      ),
    );
    if (!c) throw new NotFoundException('Conversa não encontrada');
    return this.refreshAvatar(ctx.tenantId, c.key, c.jid, c.phone);
  }

  private refreshAvatar(
    tenantId: string,
    key: string,
    jid: string,
    phone: string | null,
  ): Promise<Buffer | null> {
    const id = `${tenantId}:${key}`;
    const going = this.avatarLoads.get(id);
    if (going) return going;
    const p = (async () => {
      const ctx = { tenantId };
      const have = await this.db.withTenant(ctx, (tx) =>
        one<{ data: Buffer | null; fresh: boolean }>(
          tx,
          `SELECT data, fetched_at > now() - CASE WHEN data IS NULL THEN interval '1 day'
                                                  ELSE interval '3 days' END AS fresh
             FROM wa_avatars WHERE chat_key = $1`,
          [key],
        ),
      );
      if (have?.fresh || !this.gateway.configured) return have?.data ?? null;
      let data: Buffer | null;
      try {
        data = await this.gateway.avatar(tenantId, jid);
      } catch {
        return have?.data ?? null; // WhatsApp desconectado: fica a que já tinha
      }
      await this.db.withTenant(ctx, (tx) =>
        q(
          tx,
          `INSERT INTO wa_avatars (tenant_id, chat_key, phone, data) VALUES ($1, $2, $3, $4)
           ON CONFLICT (tenant_id, chat_key) DO UPDATE SET data = EXCLUDED.data,
             phone = COALESCE(EXCLUDED.phone, wa_avatars.phone), fetched_at = now()`,
          [tenantId, key, phone && /^[0-9]{8,20}$/.test(phone) ? phone : phoneOfJid(jid), data],
        ),
      );
      // A lista e o topo da conversa trocam a inicial pela foto.
      if ((data ? 1 : 0) !== (have?.data ? 1 : 0) || !have) {
        const chat = await this.db.withTenant(ctx, (tx) =>
          one<{ id: string }>(tx, `SELECT id FROM wa_chats WHERE chat_key = $1`, [key]),
        );
        if (chat) this.realtime.publish(tenantId, { type: 'wa.chat', chatId: chat.id });
      }
      return data;
    })().finally(() => this.avatarLoads.delete(id));
    this.avatarLoads.set(id, p);
    return p;
  }

  // ------------------------------------------------------------ cliente e pedido

  /**
   * Quem é o cliente da conversa: o cadastro (pelo telefone), quantos pedidos já fez e o pedido
   * do topo (o em andamento mais novo, senão o último dos 30 dias).
   */
  async customer(ctx: Ctx, chatId: string): Promise<ChatCustomer> {
    return this.db.withTenant(ctx, async (tx) => {
      const c = await one<{ phone: string | null }>(
        tx,
        `SELECT phone FROM wa_chats WHERE id = $1`,
        [chatId],
      );
      if (!c) throw new NotFoundException('Conversa não encontrada');
      if (!c.phone)
        return { customerId: null, name: null, orders: 0, since: null, order: null, open: [] };
      const who = await one<{
        customerId: string | null;
        name: string | null;
        orders: number;
        since: string | null;
      }>(
        tx,
        `SELECT cu.id AS "customerId", cu.name,
                (SELECT count(*)::int FROM orders o
                  WHERE o.customer_phone IS NOT NULL AND o.status <> 'cancelled'
                    AND app_phone_key(o.customer_phone) = app_phone_key($1)) AS orders,
                cu.created_at AS since
           FROM (SELECT 1) x
           LEFT JOIN LATERAL (SELECT id, name, created_at FROM customers
                               WHERE app_phone_key(phone) = app_phone_key($1)
                               ORDER BY created_at LIMIT 1) cu ON true`,
        [c.phone],
      );
      const order = await one<Omit<ChatOrder, 'items' | 'itemCount'>>(
        tx,
        `SELECT o.id, o.number, o.status, o.channel, o.total::text AS total,
                o.payment_status AS "paymentStatus", o.created_at AS "createdAt"
           FROM orders o
          WHERE o.customer_phone IS NOT NULL AND o.created_at > now() - interval '30 days'
            AND app_phone_key(o.customer_phone) = app_phone_key($1)
          ORDER BY (o.status NOT IN ('completed', 'cancelled')) DESC, o.created_at DESC
          LIMIT 1`,
        [c.phone],
      );
      let full: ChatOrder | null = null;
      if (order) {
        const items = await q<{ name: string; quantity: number }>(
          tx,
          `SELECT name, quantity::float AS quantity FROM order_items
            WHERE order_id = $1 AND status <> 'cancelled' ORDER BY created_at, id`,
          [order.id],
        );
        full = {
          ...order,
          number: Number(order.number),
          items: items.slice(0, 4),
          itemCount: items.length,
        };
      }
      // Do cliente = mesmo número (o jeito de sempre) ou o cadastro achado por ele.
      const mine = `((o.customer_phone IS NOT NULL AND app_phone_key(o.customer_phone) = app_phone_key($1))
                     OR ($2::uuid IS NOT NULL AND o.customer_id = $2::uuid))`;
      const tabs = await q<OpenBill>(
        tx,
        `SELECT 'tab' AS kind, t.id, t.number, NULL AS channel, dt.label AS "table", NULL AS status,
                COALESCE((SELECT sum(x.total - x.paid_amount) FROM orders x
                           WHERE x.tab_id = t.id AND x.status <> 'cancelled'), 0)::text AS balance,
                t.opened_at AS "createdAt"
           FROM tabs t
           LEFT JOIN dining_tables dt ON dt.id = t.table_id
          WHERE t.status = 'open'
            AND EXISTS (SELECT 1 FROM orders o WHERE o.tab_id = t.id AND o.status <> 'cancelled'
                          AND ${mine})
          ORDER BY t.opened_at DESC
          LIMIT 5`,
        [c.phone, who?.customerId ?? null],
      );
      const loose = await q<OpenBill>(
        tx,
        `SELECT 'order' AS kind, o.id, o.number, o.channel, NULL AS "table", o.status,
                (o.total - o.paid_amount)::text AS balance, o.created_at AS "createdAt"
           FROM orders o
          WHERE o.tab_id IS NULL AND o.status NOT IN ('completed', 'cancelled')
            AND o.payment_status <> 'paid' AND o.created_at > now() - interval '7 days'
            AND ${mine}
          ORDER BY o.created_at DESC
          LIMIT 10`,
        [c.phone, who?.customerId ?? null],
      );
      return {
        customerId: who?.customerId ?? null,
        name: who?.name ?? null,
        orders: who?.orders ?? 0,
        since: who?.since ?? null,
        order: full,
        open: [...tabs, ...loose].map((b) => ({ ...b, number: Number(b.number) })),
      };
    });
  }

  // ------------------------------------------------------------ contatos

  /**
   * Importa a agenda do celular da loja (o WhatsApp manda a agenda inteira de novo ao aparelho
   * conectado). Devolve quantos contatos com número ficaram guardados.
   */
  async importContacts(ctx: Ctx) {
    const st = await this.state(ctx);
    if (!st.available)
      throw new ConflictException('Conecte o WhatsApp pelo QR Code para importar os contatos');
    let list: Awaited<ReturnType<GatewayClient['contacts']>>;
    try {
      list = await this.gateway.contacts(ctx.tenantId, true);
    } catch (e) {
      if (e instanceof WhatsAppUnavailableError)
        throw new ConflictException('WhatsApp desconectado: reconecte para importar os contatos');
      throw e;
    }
    const clean = list
      .filter(
        (c) =>
          /^[0-9]{8,20}$/.test(c.phone) && /^[0-9]{5,20}@(s\.whatsapp\.net|lid)$/.test(c.jid ?? ''),
      )
      .slice(0, 5000);
    const before = await this.db.withTenant(ctx, async (tx) => {
      const n = await one<{ n: number }>(tx, `SELECT count(*)::int AS n FROM wa_contacts`);
      for (let i = 0; i < clean.length; i += 500) {
        const part = clean.slice(i, i + 500);
        await q(
          tx,
          `INSERT INTO wa_contacts (tenant_id, phone, name, jid)
           SELECT $1, x.phone, NULLIF(left(x.name, 100), ''), x.jid
             FROM unnest($2::text[], $3::text[], $4::text[]) AS x(phone, name, jid)
           ON CONFLICT (tenant_id, phone) DO UPDATE
             SET name = COALESCE(EXCLUDED.name, wa_contacts.name), jid = EXCLUDED.jid,
                 imported_at = now()`,
          [
            ctx.tenantId,
            part.map((c) => c.phone),
            part.map((c) => c.name?.trim() ?? ''),
            part.map((c) => c.jid),
          ],
        );
      }
      await q(
        tx,
        `INSERT INTO wa_inbox_settings (tenant_id, contacts_at) VALUES ($1, now())
         ON CONFLICT (tenant_id) DO UPDATE SET contacts_at = now()`,
        [ctx.tenantId],
      );
      await this.audit.record(tx, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'messaging.contacts_imported',
        entity: 'wa_contacts',
        entityId: ctx.tenantId,
        data: { count: clean.length },
        ip: ctx.ip,
      });
      return n?.n ?? 0;
    });
    const total = await this.db.withTenant(ctx, (tx) =>
      one<{ n: number }>(tx, `SELECT count(*)::int AS n FROM wa_contacts`),
    );
    return {
      found: clean.length,
      added: Math.max(0, (total?.n ?? 0) - before),
      total: total?.n ?? 0,
    };
  }

  /**
   * Contatos para começar uma conversa: a agenda importada do celular e os clientes cadastrados
   * no Comandou (sem repetir o mesmo número). Quem já tem conversa vem com o `chatId`.
   */
  async contacts(ctx: Ctx, f: { q?: string }) {
    const term =
      f.q
        ?.trim()
        .toLowerCase()
        .replace(/[%_\\]/g, '') || null;
    const digits = term?.replace(/\D/g, '') || null;
    return this.db.withTenant(ctx, async (tx) => {
      const rows = await q<InboxContact>(
        tx,
        `WITH people AS (
           SELECT phone, name, 'agenda'::text AS source, 1 AS rank FROM wa_contacts
           UNION ALL
           SELECT regexp_replace(phone, '[^0-9]', '', 'g'), name, 'cliente', 2 FROM customers
            WHERE phone IS NOT NULL AND length(regexp_replace(phone, '[^0-9]', '', 'g')) >= 10
         ), one_each AS (
           SELECT DISTINCT ON (app_phone_key(phone)) phone, name, source
             FROM people
            WHERE ($1::text IS NULL OR lower(coalesce(name, '')) LIKE '%' || $1 || '%'
                   OR ($2::text IS NOT NULL AND phone LIKE '%' || $2 || '%'))
            ORDER BY app_phone_key(phone), rank, name NULLS LAST
         )
         SELECT p.phone, p.name, p.source,
                (SELECT c.id FROM wa_chats c
                  WHERE c.phone IS NOT NULL AND app_phone_key(c.phone) = app_phone_key(p.phone)
                  ORDER BY c.last_at DESC LIMIT 1) AS "chatId"
           FROM one_each p
          ORDER BY p.name IS NULL, lower(p.name), p.phone
          LIMIT 300`,
        [term, digits && digits.length >= 3 ? digits : null],
      );
      const meta = await one<{ total: number; at: string | null }>(
        tx,
        `SELECT (SELECT count(*)::int FROM wa_contacts) AS total,
                (SELECT contacts_at FROM wa_inbox_settings) AS at`,
      );
      return { contacts: rows, imported: meta?.total ?? 0, importedAt: meta?.at ?? null };
    });
  }

  // ------------------------------------------------------------ respostas rápidas

  /**
   * Respostas rápidas da loja. Na primeira vez, entram as prontas do Comandou (as que a loja já
   * tinha ficam; atalho repetido não entra). Apagar todas depois não traz as prontas de volta.
   */
  async quickReplies(ctx: Ctx) {
    return this.db.withTenant(ctx, async (tx) => {
      const seeded = await one<{ quickSeeded: boolean }>(
        tx,
        `SELECT quick_seeded AS "quickSeeded" FROM wa_inbox_settings`,
      );
      if (!seeded?.quickSeeded) {
        const base = await one<{ n: number }>(
          tx,
          `SELECT COALESCE(max(position) + 1, 0)::int AS n FROM wa_quick_replies`,
        );
        for (const [i, r] of DEFAULT_QUICK_REPLIES.entries())
          await q(
            tx,
            `INSERT INTO wa_quick_replies (tenant_id, shortcut, title, body, position)
             VALUES ($1, $2, $3, $4, $5) ON CONFLICT (tenant_id, shortcut) DO NOTHING`,
            [ctx.tenantId, r.shortcut, r.title, r.body, (base?.n ?? 0) + i],
          );
        await q(
          tx,
          `INSERT INTO wa_inbox_settings (tenant_id, quick_seeded) VALUES ($1, true)
           ON CONFLICT (tenant_id) DO UPDATE SET quick_seeded = true`,
          [ctx.tenantId],
        );
      }
      return q<{ id: string; shortcut: string; title: string | null; body: string }>(
        tx,
        `SELECT id, shortcut, title, body FROM wa_quick_replies ORDER BY position, shortcut`,
      );
    });
  }

  /** Troca a lista inteira (a tela edita tudo de uma vez). */
  async saveQuickReplies(
    ctx: Ctx,
    list: { shortcut: string; title?: string | null; body: string }[],
  ) {
    const seen = new Set<string>();
    const clean = list
      .map((r) => ({
        shortcut: cleanShortcut(r.shortcut),
        title: r.title?.trim().slice(0, 60) || null,
        body: r.body.trim().slice(0, 1000),
      }))
      .filter((r): r is { shortcut: string; title: string | null; body: string } => {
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
          `INSERT INTO wa_quick_replies (tenant_id, shortcut, title, body, position)
           VALUES ($1,$2,$3,$4,$5)`,
          [ctx.tenantId, r.shortcut, r.title, r.body, i],
        );
      // Salvou a lista: as prontas não entram mais sozinhas (nem depois de apagar todas).
      await q(
        tx,
        `INSERT INTO wa_inbox_settings (tenant_id, quick_seeded) VALUES ($1, true)
         ON CONFLICT (tenant_id) DO UPDATE SET quick_seeded = true`,
        [ctx.tenantId],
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
