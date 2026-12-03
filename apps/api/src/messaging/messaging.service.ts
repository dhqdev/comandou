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
import { open, seal } from '../common/secret-box';
import { one, q } from '../common/sql';
import { ENV, Env } from '../config/env';
import { DatabaseService, Tx } from '../database/database.service';
import { QueueService, TenantJob } from '../queue/queue.service';
import { GatewayClient } from './gateway.client';
import { WaInboxService } from './wa-inbox.service';
import { WhatsAppClient, WhatsAppUnavailableError } from './whatsapp.client';
import { PlanService } from '../plans/plan.service';

export type MessageEvent =
  'order.accepted' | 'order.ready' | 'order.dispatched' | 'order.delivered' | 'order.cancelled';
export type MessagingProvider = 'baileys' | 'meta_cloud';

/** Cada aviso: sufixo das colunas (text_*, template_*, notify_*) e texto padrão. */
export const EVENTS = {
  'order.accepted': {
    key: 'Accepted',
    col: 'accepted',
    text: '✅ *Pedido #{pedido} confirmado!*\n\nOi, {cliente}! O {restaurante} já recebeu seu pedido e está preparando. 👨‍🍳',
  },
  'order.ready': {
    key: 'Ready',
    col: 'ready',
    text: '🛍️ *Pedido #{pedido} pronto!*\n\n{cliente}, já pode vir buscar no {restaurante}. Te esperamos! 😊',
  },
  'order.dispatched': {
    key: 'Dispatched',
    col: 'dispatched',
    text: '🛵 *Pedido #{pedido} saiu para entrega!*\n\n{cliente}, seu pedido está a caminho e chega em poucos minutos.',
  },
  'order.delivered': {
    key: 'Delivered',
    col: 'delivered',
    text: '🎉 *Pedido #{pedido} entregue!*\n\nObrigado por pedir no {restaurante}, {cliente}. Bom apetite! 😋',
  },
  'order.cancelled': {
    key: 'Cancelled',
    col: 'cancelled',
    text: '❌ *Pedido #{pedido} cancelado*\n\n{cliente}, seu pedido no {restaurante} foi cancelado.\n> Se tiver qualquer dúvida, é só responder esta mensagem.',
  },
} as const satisfies Record<MessageEvent, { key: string; col: string; text: string }>;
type EventKey = (typeof EVENTS)[MessageEvent]['key'];
type EventCol = (typeof EVENTS)[MessageEvent]['col'];
const EVENT_LIST = Object.values(EVENTS);

type PerEventInput = {
  [K in EventKey as `template${K}`]?: string | null;
} & { [K in EventKey as `text${K}`]?: string } & { [K in EventKey as `notify${K}`]?: boolean };

export interface MessagingSettingsInput extends PerEventInput {
  provider?: MessagingProvider;
  enabled?: boolean;
  phoneNumberId?: string | null;
  /** string grava um token novo; null apaga; ausente mantém. */
  token?: string | null;
  language?: string;
  /** Modelo de autenticação da Meta para o código de "esqueci minha senha". */
  templateReset?: string | null;
}

type SettingsRow = {
  provider: MessagingProvider;
  enabled: boolean;
  phone_number_id: string | null;
  token_enc: Buffer | null;
  token_last4: string | null;
  language: string;
  template_reset: string | null;
  updated_at: Date | null;
} & { [C in EventCol as `template_${C}`]: string | null } & {
  [C in EventCol as `text_${C}`]: string;
} & { [C in EventCol as `notify_${C}`]: boolean };

const SEND_JOB = 'message.send';
const SETTINGS_COLS = [
  'provider',
  'enabled',
  'phone_number_id',
  'token_enc',
  'token_last4',
  'language',
  'template_reset',
  'updated_at',
  ...EVENT_LIST.flatMap((e) => [`template_${e.col}`, `text_${e.col}`, `notify_${e.col}`]),
].join(', ');
/** Campos simples da tela (nome na API → coluna). O token tem tratamento próprio. */
const PLAIN_FIELDS: [keyof MessagingSettingsInput, keyof SettingsRow][] = [
  ['provider', 'provider'],
  ['enabled', 'enabled'],
  ['phoneNumberId', 'phone_number_id'],
  ['language', 'language'],
  ['templateReset', 'template_reset'],
  ...EVENT_LIST.flatMap(
    (e) =>
      [
        [`template${e.key}`, `template_${e.col}`],
        [`text${e.key}`, `text_${e.col}`],
        [`notify${e.key}`, `notify_${e.col}`],
      ] as [keyof MessagingSettingsInput, keyof SettingsRow][],
  ),
];
const MSG_SELECT = `
  SELECT m.id, m.order_id AS "orderId", o.number AS "orderNumber", m.event, m.provider, m.to_phone AS "toPhone",
         m.template, m.body, m.status, m.attempts, m.last_error AS "lastError", m.created_at AS "createdAt",
         m.sent_at AS "sentAt"
    FROM message_outbox m LEFT JOIN orders o ON o.id = m.order_id`;

/**
 * Telefone brasileiro em formato internacional só com dígitos (ex.: 5511987654321).
 * Aceita DDD + número (10 ou 11 dígitos) e acrescenta o 55. Devolve null se não der para usar.
 */
export function normalizePhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let d = raw.replace(/\D/g, '').replace(/^0+/, '');
  if (d.length === 10 || d.length === 11) d = `55${d}`;
  if (!/^55[1-9][0-9]{9,10}$/.test(d)) return null;
  return d;
}

/** Troca {cliente}, {pedido} e {restaurante} no texto do aviso. */
export function renderText(
  text: string,
  v: { cliente: string; pedido: string; restaurante: string },
): string {
  return text.replace(/\{(cliente|pedido|restaurante)\}/g, (_, k: keyof typeof v) => v[k]);
}

/**
 * Avisos ao cliente pelo WhatsApp. Provedor padrão: Baileys (QR Code), num serviço separado;
 * alternativa: API oficial da Meta.
 * O aviso é gravado na caixa de saída NA MESMA transação da mudança do pedido; a fila só
 * leva {tenantId, messageId}. O consumidor relê a mensagem e a configuração dentro do tenant
 * e, se a transação original não tiver sido gravada, não envia nada.
 */
@Injectable()
export class MessagingService implements OnModuleInit {
  private readonly logger = new Logger('Messaging');

  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly db: DatabaseService,
    private readonly queue: QueueService,
    private readonly whatsapp: WhatsAppClient,
    private readonly gateway: GatewayClient,
    private readonly audit: AuditService,
    private readonly plans: PlanService,
    private readonly inbox: WaInboxService,
  ) {}

  onModuleInit() {
    this.queue.register(SEND_JOB, (d, attempt, final) => this.runSend(d, attempt, final));
  }

  private settingsRow(tx: Tx) {
    return one<SettingsRow>(tx, `SELECT ${SETTINGS_COLS} FROM tenant_messaging_settings`);
  }

  private present(s: SettingsRow | undefined) {
    const perEvent: Record<string, unknown> = {};
    for (const e of EVENT_LIST) {
      perEvent[`template${e.key}`] = s?.[`template_${e.col}`] ?? null;
      perEvent[`text${e.key}`] = s?.[`text_${e.col}`] ?? e.text;
      perEvent[`notify${e.key}`] = s?.[`notify_${e.col}`] ?? true;
    }
    return {
      provider: s?.provider ?? 'baileys',
      enabled: s?.enabled ?? false,
      phoneNumberId: s?.phone_number_id ?? null,
      hasToken: !!s?.token_enc,
      tokenLast4: s?.token_last4 ?? null,
      language: s?.language ?? 'pt_BR',
      templateReset: s?.template_reset ?? null,
      ...perEvent,
      updatedAt: s?.updated_at ?? null,
      keyConfigured: !!this.env.INTEGRATIONS_KEY,
      gatewayConfigured: this.gateway.configured,
    };
  }

  getSettings(ctx: Ctx) {
    return this.db.withTenant(ctx, async (tx) => this.present(await this.settingsRow(tx)));
  }

  saveSettings(ctx: Ctx, b: MessagingSettingsInput) {
    return this.db.withTenant(ctx, async (tx) => {
      await tx.$client.query(
        `INSERT INTO tenant_messaging_settings (tenant_id) VALUES ($1) ON CONFLICT (tenant_id) DO NOTHING`,
        [ctx.tenantId],
      );
      const cur = (await one<SettingsRow>(
        tx,
        `SELECT ${SETTINGS_COLS} FROM tenant_messaging_settings FOR UPDATE`,
      ))!;
      let tokenEnc = cur.token_enc;
      let last4 = cur.token_last4;
      if (b.token === null) {
        tokenEnc = null;
        last4 = null;
      } else if (b.token !== undefined) {
        if (!this.env.INTEGRATIONS_KEY)
          throw new UnprocessableEntityException(
            'Servidor sem INTEGRATIONS_KEY: não é possível guardar o token com segurança',
          );
        tokenEnc = seal(this.env.INTEGRATIONS_KEY, b.token, `whatsapp:${ctx.tenantId}`);
        last4 = b.token.slice(-4);
      }
      const next = Object.fromEntries(
        PLAIN_FIELDS.map(([k, col]) => [col, b[k] !== undefined ? b[k] : cur[col]]),
      ) as Record<string, unknown>;
      if (next.enabled && !cur.enabled) await this.plans.assertFeature(tx, 'whatsapp');
      if (next.enabled && next.provider === 'meta_cloud' && (!next.phone_number_id || !tokenEnc))
        throw new UnprocessableEntityException(
          'Para ativar a API oficial, informe o ID do número e o token de acesso',
        );
      const cols = Object.keys(next);
      await tx.$client.query(
        `UPDATE tenant_messaging_settings
            SET ${cols.map((c, i) => `${c} = $${i + 1}`).join(', ')},
                token_enc = $${cols.length + 1}, token_last4 = $${cols.length + 2},
                updated_by = $${cols.length + 3}, updated_at = now()`,
        [...cols.map((c) => next[c]), tokenEnc, last4, ctx.userId],
      );
      await this.audit.record(tx, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'messaging.settings_updated',
        entity: 'tenant_messaging_settings',
        entityId: ctx.tenantId,
        data: { ...next, tokenChanged: b.token !== undefined },
        ip: ctx.ip,
      });
      return this.present(await this.settingsRow(tx));
    });
  }

  // ------------------------------------------------------------- conexão Baileys (QR Code)
  async session(ctx: Ctx) {
    const r = await this.gateway.session(ctx.tenantId).catch((e: Error) => {
      throw new ConflictException(e.message);
    });
    // Número conectado: o cardápio mostra "Pedir pelo WhatsApp" com ele (atendimento da IA).
    if (r.status === 'connected' && r.phone && /^[0-9]{10,15}$/.test(r.phone))
      await this.db
        .withTenant(ctx, (tx) =>
          tx.$client.query(
            `INSERT INTO ai_agent_settings (tenant_id, wa_phone) VALUES ($1, $2)
             ON CONFLICT (tenant_id) DO UPDATE SET wa_phone = EXCLUDED.wa_phone
              WHERE ai_agent_settings.wa_phone IS DISTINCT FROM EXCLUDED.wa_phone`,
            [ctx.tenantId, r.phone],
          ),
        )
        .catch(() => undefined);
    return r;
  }

  /** Reinicia a conexão (sem ler o QR Code de novo). */
  async restart(ctx: Ctx) {
    const r = await this.gateway.restart(ctx.tenantId).catch((e: Error) => {
      throw new ConflictException(e.message);
    });
    await this.db.withTenant(ctx, (tx) =>
      this.audit.record(tx, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'messaging.session_restarted',
        entity: 'tenant_messaging_settings',
        entityId: ctx.tenantId,
        ip: ctx.ip,
      }),
    );
    return r;
  }

  async connect(ctx: Ctx) {
    const r = await this.gateway.start(ctx.tenantId).catch((e: Error) => {
      throw new ConflictException(e.message);
    });
    await this.db.withTenant(ctx, (tx) =>
      this.audit.record(tx, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'messaging.session_started',
        entity: 'tenant_messaging_settings',
        entityId: ctx.tenantId,
        ip: ctx.ip,
      }),
    );
    return r;
  }

  async disconnect(ctx: Ctx) {
    const r = await this.gateway.logout(ctx.tenantId).catch((e: Error) => {
      throw new ConflictException(e.message);
    });
    await this.db.withTenant(ctx, (tx) =>
      this.audit.record(tx, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'messaging.session_logged_out',
        entity: 'tenant_messaging_settings',
        entityId: ctx.tenantId,
        ip: ctx.ip,
      }),
    );
    return r;
  }

  /**
   * Mensagens recentes, com filtro pela situação (enviada, na fila, falhou), pelo aviso e por
   * telefone ou número do pedido.
   */
  list(
    ctx: Ctx,
    limit: number,
    f: { status?: 'queued' | 'sent' | 'failed'; event?: string; q?: string } = {},
  ) {
    const digits = (f.q ?? '').replace(/\D/g, '');
    return this.db.withTenant(ctx, (tx) =>
      q(
        tx,
        `${MSG_SELECT}
          WHERE ($2::text IS NULL OR m.status = $2)
            AND ($3::text IS NULL OR m.event = $3)
            AND ($4::text IS NULL OR m.to_phone LIKE '%' || $4 || '%' OR o.number::text = $4)
          ORDER BY m.created_at DESC LIMIT $1`,
        [limit, f.status ?? null, f.event ?? null, digits || null],
      ),
    );
  }

  /** Quantas mensagens em cada situação (últimos 30 dias), para os filtros da tela. */
  async summary(ctx: Ctx) {
    const r = await this.db.withTenant(ctx, (tx) =>
      one<{ all: number; queued: number; sent: number; failed: number; today: number }>(
        tx,
        `SELECT count(*)::int AS all,
                count(*) FILTER (WHERE status = 'queued')::int AS queued,
                count(*) FILTER (WHERE status = 'sent')::int AS sent,
                count(*) FILTER (WHERE status = 'failed')::int AS failed,
                count(*) FILTER (WHERE created_at > now() - interval '24 hours')::int AS today
           FROM message_outbox WHERE created_at > now() - interval '30 days'`,
      ),
    );
    return r ?? { all: 0, queued: 0, sent: 0, failed: 0, today: 0 };
  }

  /**
   * Grava o aviso de um pedido (aceito, pronto, saiu, entregue, cancelado) dentro da transação
   * da mudança de status e o coloca na fila. Sem WhatsApp ativo, aviso desligado, modelo ou
   * telefone válido, não faz nada. Nunca impede a operação do pedido.
   */
  async stage(tx: Tx, tenantId: string, orderId: string, event: MessageEvent) {
    const s = await this.settingsRow(tx);
    if (!s?.enabled) return;
    // Plano sem WhatsApp: o aviso não sai, mas o pedido segue normalmente.
    if (!(await this.plans.hasFeature(tx, 'whatsapp'))) return;
    const ev = EVENTS[event];
    if (!s[`notify_${ev.col}`]) return;
    const template = s[`template_${ev.col}`];
    if (s.provider === 'meta_cloud' && !template) return;
    const o = await one<{
      number: number;
      customer_name: string | null;
      customer_phone: string | null;
      name: string;
    }>(
      tx,
      `SELECT o.number, o.customer_name, o.customer_phone, t.name
         FROM orders o JOIN tenants t ON t.id = o.tenant_id WHERE o.id = $1`,
      [orderId],
    );
    const phone = normalizePhone(o?.customer_phone);
    if (!o || !phone) return;
    const vars = {
      // Só o primeiro nome ("Oi, David!"): o nome inteiro deixava a mensagem dura (0.281).
      cliente: o.customer_name?.trim().split(/\s+/)[0] || 'cliente',
      pedido: String(o.number),
      restaurante: o.name,
    };
    // Meta: parâmetros do modelo, nesta ordem: {{1}} cliente, {{2}} pedido, {{3}} restaurante.
    // Baileys: o texto do restaurante com as variáveis trocadas.
    const meta = s.provider === 'meta_cloud';
    let body = meta ? null : renderText(s[`text_${ev.col}`], vars);
    // Saiu para entrega: o código que o cliente passa ao entregador vai junto (texto livre).
    if (body !== null && event === 'order.dispatched') {
      const d = await one<{ code: string | null }>(
        tx,
        `SELECT confirm_code AS code FROM deliveries WHERE order_id = $1 AND status = 'out'`,
        [orderId],
      );
      if (d?.code)
        body = `${body}\n\n🔑 Código de entrega: *${d.code}*\n> Informe ao entregador quando ele chegar.`;
    }
    body = body?.slice(0, 4000) ?? null;
    const m = await one<{ id: string }>(
      tx,
      `INSERT INTO message_outbox (tenant_id, order_id, event, provider, to_phone, template, language, params, body)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
       ON CONFLICT (tenant_id, order_id, event) WHERE order_id IS NOT NULL DO NOTHING RETURNING id`,
      [
        tenantId,
        orderId,
        event,
        s.provider,
        phone,
        meta ? template : null,
        meta ? s.language : null,
        JSON.stringify(meta ? [vars.cliente, vars.pedido, vars.restaurante] : []),
        body,
      ],
    );
    if (m) await this.enqueue(tenantId, m.id);
  }

  /**
   * O WhatsApp da loja consegue mandar o código de "esqueci minha senha"? (Ativo, no plano e,
   * na API oficial, com o modelo de autenticação informado.)
   */
  async canSendCode(tx: Tx) {
    const s = await this.settingsRow(tx);
    if (!s?.enabled || !(await this.plans.hasFeature(tx, 'whatsapp'))) return false;
    if (s.provider === 'baileys') return this.gateway.configured;
    return !!(s.template_reset && s.phone_number_id && s.token_enc && this.env.INTEGRATIONS_KEY);
  }

  /**
   * Dá para entrar no cardápio só com o código do WhatsApp agora (0.306)? Pede, além do
   * canSendCode, o WhatsApp do restaurante conectado de verdade (QR Code). A resposta fica 30 s
   * guardada por restaurante: a tela de entrar consulta sempre e o gateway não precisa responder
   * a cada abertura. Sem resposta do gateway em 2,5 s, vale como desconectado (entra por senha).
   */
  private readyCache = new Map<string, { at: number; ok: boolean }>();
  async codeReady(tenantId: string): Promise<boolean> {
    const hit = this.readyCache.get(tenantId);
    if (hit && Date.now() - hit.at < 30_000) return hit.ok;
    const s = await this.db.withTenant({ tenantId }, async (tx) =>
      (await this.canSendCode(tx)) ? await this.settingsRow(tx) : null,
    );
    let ok = !!s;
    if (s?.provider === 'baileys') {
      const status = await Promise.race([
        this.gateway.session(tenantId).then(
          (r) => r.status,
          () => 'error',
        ),
        new Promise<string>((r) => setTimeout(() => r('timeout'), 2500)),
      ]);
      ok = status === 'connected';
    }
    if (this.readyCache.size > 2000) this.readyCache.clear();
    this.readyCache.set(tenantId, { at: Date.now(), ok });
    return ok;
  }

  /**
   * Manda o código de redefinição de senha na hora (sem caixa de saída: o código não fica
   * guardado em texto em lugar nenhum). Devolve false se não deu para enviar.
   */
  async sendCode(
    tenantId: string,
    phoneRaw: string,
    code: string,
    restaurant: string,
    /** Para que é o código: senha nova, confirmar o celular no cadastro ou entrar (0.306). */
    purpose: 'reset' | 'signup' | 'login' = 'reset',
  ) {
    const phone = normalizePhone(phoneRaw);
    if (!phone) return false;
    const s = await this.db.withTenant({ tenantId }, (tx) => this.settingsRow(tx));
    if (!s?.enabled) return false;
    try {
      if (s.provider === 'baileys') {
        if (!this.gateway.configured) return false;
        const r = await this.gateway.send(
          tenantId,
          phone,
          purpose === 'signup'
            ? `${code} é o seu código para confirmar o celular e criar a sua conta no ${restaurant}. Vale por 15 minutos. Não passe este código para ninguém.`
            : purpose === 'login'
              ? `${code} é o seu código para entrar no cardápio do ${restaurant}. Vale por 15 minutos. Não passe este código para ninguém.`
              : `${code} é o seu código para criar uma nova senha no ${restaurant}. Vale por 15 minutos. Não passe este código para ninguém.`,
        );
        return r.ok;
      }
      const token = this.metaToken(tenantId, s);
      if (!s.template_reset || !s.phone_number_id || !token) return false;
      const r = await this.whatsapp.sendTemplate({
        phoneNumberId: s.phone_number_id,
        token,
        to: phone,
        template: s.template_reset,
        language: s.language,
        params: [code],
        codeButton: code,
      });
      return r.ok;
    } catch (err) {
      this.logger.warn(`código de senha não enviado: ${(err as Error).message}`);
      return false;
    }
  }

  /**
   * O WhatsApp da loja consegue mandar texto livre (lembrete da Agenda)? Só pelo QR Code: a API
   * oficial da Meta exige modelo aprovado para cada mensagem.
   */
  async canSendText(tx: Tx) {
    const s = await this.settingsRow(tx);
    if (!s?.enabled || s.provider !== 'baileys' || !this.gateway.configured) return false;
    return this.plans.hasFeature(tx, 'whatsapp');
  }

  /**
   * Manda um texto pelo WhatsApp da loja na hora, sem caixa de saída (lembrete da Agenda para a
   * própria pessoa da equipe). Devolve o motivo quando não deu.
   */
  async sendText(tenantId: string, phoneRaw: string, text: string) {
    const phone = normalizePhone(phoneRaw);
    if (!phone) return { ok: false, error: 'Número de WhatsApp inválido' };
    const can = await this.db.withTenant({ tenantId }, (tx) => this.canSendText(tx));
    if (!can) return { ok: false, error: 'WhatsApp do restaurante desconectado' };
    try {
      const r = await this.gateway.send(tenantId, phone, text);
      return r.ok ? { ok: true } : { ok: false, error: r.error ?? 'erro no envio' };
    } catch (err) {
      return { ok: false, error: (err as Error).message };
    }
  }

  private metaToken(tenantId: string, s: SettingsRow) {
    if (!s.token_enc || !this.env.INTEGRATIONS_KEY) return null;
    try {
      return open(this.env.INTEGRATIONS_KEY, s.token_enc, `whatsapp:${tenantId}`);
    } catch {
      return null;
    }
  }

  /** Mensagem de teste. Meta: modelo "hello_world" (criado em toda conta nova). */
  async sendTest(ctx: Ctx, phoneRaw: string) {
    const phone = normalizePhone(phoneRaw);
    if (!phone) throw new UnprocessableEntityException('Telefone inválido: use DDD + número');
    const m = await this.db.withTenant(ctx, async (tx) => {
      const s = await this.settingsRow(tx);
      if (!s?.enabled) throw new ConflictException('Ative o WhatsApp antes de testar');
      await this.plans.assertFeature(tx, 'whatsapp');
      const meta = s.provider === 'meta_cloud';
      return one<{ id: string }>(
        tx,
        `INSERT INTO message_outbox (tenant_id, event, provider, to_phone, template, language, body, created_by)
         VALUES ($1,'test',$2,$3,$4,$5,$6,$7) RETURNING id`,
        [
          ctx.tenantId,
          s.provider,
          phone,
          meta ? 'hello_world' : null,
          meta ? 'en_US' : null,
          meta ? null : 'Mensagem de teste do Comandou: o WhatsApp do restaurante está conectado.',
          ctx.userId,
        ],
      );
    });
    await this.enqueue(ctx.tenantId, m!.id);
    return this.db.withTenant(ctx, (tx) => one(tx, `${MSG_SELECT} WHERE m.id = $1`, [m!.id]));
  }

  /** Reenvia uma mensagem que falhou. */
  async retry(ctx: Ctx, id: string) {
    const r = await this.db.withTenant(ctx, async (tx) => {
      const m = await one<{ status: string }>(
        tx,
        `SELECT status FROM message_outbox WHERE id = $1 FOR UPDATE`,
        [id],
      );
      if (!m) throw new NotFoundException('Mensagem não encontrada');
      if (m.status === 'sent') throw new ConflictException('Mensagem já enviada');
      // Na fila: o envio já está em andamento; um segundo trabalho mandaria o aviso duas vezes.
      if (m.status === 'queued') throw new ConflictException('Mensagem já está na fila de envio');
      await tx.$client.query(
        `UPDATE message_outbox SET status = 'queued', last_error = NULL WHERE id = $1`,
        [id],
      );
      return one(tx, `${MSG_SELECT} WHERE m.id = $1`, [id]);
    });
    await this.enqueue(ctx.tenantId, id, `-${Date.now()}`);
    return r;
  }

  private async enqueue(tenantId: string, messageId: string, suffix = '') {
    try {
      await this.queue.add(
        SEND_JOB,
        { tenantId, messageId },
        // O atraso dá tempo de a transação que gravou o aviso terminar antes do consumidor ler.
        { jobId: `${SEND_JOB}-${messageId}${suffix}`, attempts: 4, delayMs: 1000 },
      );
    } catch (err) {
      this.logger.error(`falha ao enfileirar ${messageId}: ${(err as Error).message}`);
    }
  }

  private async update(tenantId: string, id: string, fields: Record<string, unknown>) {
    const cols = Object.keys(fields);
    await this.db.withTenant({ tenantId }, (tx) =>
      tx.$client.query(
        `UPDATE message_outbox SET ${cols.map((c, i) => `${c} = $${i + 2}`).join(', ')} WHERE id = $1`,
        [id, ...cols.map((c) => fields[c])],
      ),
    );
  }

  /** Consumidor de "message.send": revalida tudo no banco do tenant e envia. */
  async runSend(job: TenantJob, _attempt: number, final: boolean) {
    const id = String(job.messageId ?? '');
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw new Error('trabalho sem messageId');
    const { m, s } = await this.db.withTenant({ tenantId: job.tenantId }, async (tx) => ({
      m: await one<{
        status: string;
        attempts: number;
        provider: MessagingProvider;
        to_phone: string;
        template: string | null;
        language: string | null;
        params: string[];
        body: string | null;
      }>(
        tx,
        `SELECT status, attempts, provider, to_phone, template, language, params, body
           FROM message_outbox WHERE id = $1`,
        [id],
      ),
      s: await this.settingsRow(tx),
    }));
    if (!m) {
      // A transação que criou o aviso pode ainda não ter terminado (ou foi desfeita).
      if (!final) throw new Error('mensagem ainda não gravada');
      return;
    }
    if (m.status !== 'queued') return;
    const fail = (last_error: string) =>
      this.update(job.tenantId, id, { status: 'failed', last_error: last_error.slice(0, 500) });
    if (!s?.enabled) return fail('WhatsApp desativado');

    let send: () => Promise<{ ok: boolean; messageId?: string; error?: string; jid?: string }>;
    if (m.provider === 'baileys') {
      if (!this.gateway.configured) return fail('Serviço de WhatsApp não configurado no servidor');
      send = () => this.gateway.send(job.tenantId, m.to_phone, m.body ?? '');
    } else {
      const token = this.metaToken(job.tenantId, s);
      if (!s.phone_number_id || !token) return fail('Token da API oficial indisponível');
      send = () =>
        this.whatsapp.sendTemplate({
          phoneNumberId: s.phone_number_id!,
          token: token!,
          to: m.to_phone,
          template: m.template ?? '',
          language: m.language ?? 'pt_BR',
          params: m.params ?? [],
        });
    }
    // Marca a tentativa só se ninguém mexeu desde a leitura: dois trabalhos da mesma mensagem
    // (ex.: "reenviar" clicado enquanto a fila ainda tentava) não mandam o aviso duas vezes.
    const claimed = await this.db.withTenant({ tenantId: job.tenantId }, (tx) =>
      tx.$client.query(
        `UPDATE message_outbox SET attempts = attempts + 1
          WHERE id = $1 AND status = 'queued' AND attempts = $2`,
        [id, m.attempts],
      ),
    );
    if (!claimed.rowCount) return;
    try {
      const r = await send();
      // Aviso pelo QR Code: entra na conversa do cliente na caixa do sistema (balão "aviso").
      if (m.provider === 'baileys' && m.body)
        await this.inbox.recordOut(job.tenantId, {
          to: m.to_phone,
          jid: r.jid,
          author: 'system',
          body: m.body,
          waId: r.ok ? (r.messageId ?? null) : null,
          ok: r.ok,
          error: r.ok ? null : (r.error ?? null),
        });
      if (r.ok)
        await this.update(job.tenantId, id, {
          status: 'sent',
          provider_message_id: r.messageId ?? null,
          sent_at: new Date(),
          last_error: null,
        });
      else await fail(r.error ?? 'erro');
    } catch (err) {
      if (!(err instanceof WhatsAppUnavailableError)) throw err;
      if (!final) throw err;
      await fail(err.message);
    }
  }
}
