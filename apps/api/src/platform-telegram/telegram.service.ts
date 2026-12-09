import {
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { ENV, type Env } from '../config/env';
import { adminUrlOf } from '../mail/templates/urls';
import { PlatformDb, platformAudit } from '../platform/platform-db.service';
import type { Actor } from '../platform/platform.service';
import { CHAT_COLS, TelegramBot, TgChat, TgUpdate } from './telegram-bot.service';
import { TelegramAlerts } from './telegram-alerts.service';
import { TelegramClient, TgWebhookInfo } from './telegram.client';
import { TelegramSender } from './telegram-sender.service';
import { TelegramVm } from './telegram-vm.service';
import { BOT_COMMANDS, mainKeyboard, mainText, TG_TOPICS, TgTopic } from './tg-menu';

/** Código de ligar a conversa vale isso (e uma vez só). */
export const LINK_MINUTES = 15;
const ALNUM = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';

const sha = (s: string) => createHash('sha256').update(s).digest();
const randomCode = (n: number) =>
  Array.from(randomBytes(n), (b) => ALNUM[b % ALNUM.length]).join('');

interface Settings {
  enabled: boolean;
  summaryHour: number | null;
  botId: string | null;
  botUsername: string | null;
  botName: string | null;
  hook: string | null;
  secretHash: Buffer | null;
  webhookUrl: string | null;
  connectedAt: string | null;
  lastUpdateAt: string | null;
  lastError: string | null;
  lastErrorAt: string | null;
}

/** Super Admin › Telegram: ligar o bot, quem recebe, avisos e o webhook que o Telegram chama. */
@Injectable()
export class TelegramService {
  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly pdb: PlatformDb,
    private readonly tg: TelegramClient,
    private readonly out: TelegramSender,
    private readonly bot: TelegramBot,
    private readonly alerts: TelegramAlerts,
    private readonly vm: TelegramVm,
  ) {}

  private async settings(): Promise<Settings> {
    const [s] = await this.pdb.query<Settings>(
      `SELECT enabled, summary_hour AS "summaryHour", bot_id::text AS "botId",
              bot_username AS "botUsername", bot_name AS "botName", hook,
              secret_hash AS "secretHash", webhook_url AS "webhookUrl",
              connected_at AS "connectedAt", last_update_at AS "lastUpdateAt",
              last_error AS "lastError", last_error_at AS "lastErrorAt"
         FROM platform_tg_settings WHERE id`,
    );
    return s;
  }

  /** Endereço que o Telegram chama (precisa de https). */
  webhookBase() {
    return `${adminUrlOf(this.env)}/api/v1/platform/telegram/webhook/`;
  }

  async overview(admin: { id: string; name: string }) {
    const [s, token, chats, log] = await Promise.all([
      this.settings(),
      this.tg.status(),
      this.pdb.query<TgChat & { createdAt: string; lastSeenAt: string | null }>(
        `SELECT ${CHAT_COLS}, c.created_at AS "createdAt", c.last_seen_at AS "lastSeenAt"
           FROM platform_tg_chats c JOIN platform_admins a ON a.id = c.admin_id
          ORDER BY c.created_at`,
      ),
      this.pdb.query<{
        id: string;
        chatId: string | null;
        direction: 'in' | 'out';
        kind: string;
        summary: string;
        ok: boolean;
        error: string | null;
        at: string;
      }>(
        `SELECT id::text, chat_id::text AS "chatId", direction, kind, summary, ok, error, at
           FROM platform_tg_log ORDER BY at DESC LIMIT 25`,
      ),
    ]);
    let info: TgWebhookInfo | null = null;
    let infoError: string | null = null;
    if (token?.readable)
      info = await this.tg.call<TgWebhookInfo>('getWebhookInfo').catch((e: Error) => {
        infoError = e.message;
        return null;
      });
    const expected = s.hook ? `${this.webhookBase()}${s.hook}` : null;
    const hookOk = !!info && !!expected && info.url === expected;
    return {
      token: token
        ? { saved: true, last4: token.last4, readable: token.readable }
        : { saved: false },
      bot: s.botUsername ? { id: s.botId, username: s.botUsername, name: s.botName } : null,
      webhook: {
        connected: !!s.connectedAt && hookOk,
        connectedAt: s.connectedAt,
        // Outro endereço no Telegram (outro sistema usando o mesmo bot, ou trocado à mão).
        mismatch: !!s.connectedAt && !!info && !hookOk,
        pending: info?.pending_update_count ?? null,
        lastUpdateAt: s.lastUpdateAt,
        lastError: info?.last_error_message ?? infoError ?? s.lastError ?? null,
        lastErrorAt: info?.last_error_date
          ? new Date(info.last_error_date * 1000).toISOString()
          : s.lastErrorAt,
        https: adminUrlOf(this.env).startsWith('https://'),
      },
      settings: { enabled: s.enabled, summaryHour: s.summaryHour },
      agent: this.vm.enabled,
      snapshot: this.alerts.snapshot(),
      chats: chats.map((c) => ({ ...c, mine: c.adminId === admin.id })),
      topics: TG_TOPICS,
      commands: BOT_COMMANDS,
      log,
      preview: {
        text: mainText(admin.name, '✅ <b>Tudo certo agora</b>'),
        keyboard: mainKeyboard(),
      },
    };
  }

  /** Liga o webhook, os comandos do menu "/" e a descrição do bot. */
  async connect(a: Actor) {
    const token = await this.tg.token();
    if (!token) throw new UnprocessableEntityException('Cadastre o token do bot em Credenciais');
    const base = this.webhookBase();
    if (!base.startsWith('https://'))
      throw new UnprocessableEntityException(
        `O Telegram só chama endereço com https (este painel está em ${adminUrlOf(this.env)})`,
      );
    const me = await this.tg.getMe();
    const hook = randomBytes(18).toString('base64url');
    const secret = randomBytes(32).toString('base64url');
    const url = `${base}${hook}`;
    try {
      await this.tg.call('setWebhook', {
        url,
        secret_token: secret,
        allowed_updates: ['message', 'callback_query'],
        drop_pending_updates: true,
        max_connections: 10,
      });
      await this.tg.call('setMyCommands', { commands: BOT_COMMANDS });
      await this.tg
        .call('setMyShortDescription', {
          short_description: 'Situação do Comandou: servidor, serviços, backups e restaurantes.',
        })
        .catch(() => 0);
      await this.tg
        .call('setMyDescription', {
          description:
            '🐼 Bot privado do painel do Comandou.\n\nMostra a VM, os serviços, os backups e os restaurantes, e avisa sozinho quando algo sai do normal. Para usar, ligue o seu Telegram no Super Admin › Telegram.',
        })
        .catch(() => 0);
    } catch (e) {
      await this.pdb.query(
        `UPDATE platform_tg_settings SET last_error = $1, last_error_at = now() WHERE id`,
        [(e as Error).message.slice(0, 500)],
      );
      throw new UnprocessableEntityException((e as Error).message);
    }
    await this.pdb.tx(async (c) => {
      await c.query(
        `UPDATE platform_tg_settings
            SET bot_id = $1, bot_username = $2, bot_name = $3, hook = $4, secret_hash = $5,
                webhook_url = $6, connected_at = now(), last_error = NULL, last_error_at = NULL,
                updated_at = now()
          WHERE id`,
        [String(me.id), me.username ?? null, me.first_name.slice(0, 128), hook, sha(secret), url],
      );
      await platformAudit(c, {
        adminId: a.admin.id,
        action: 'telegram.connected',
        entity: 'telegram',
        data: { bot: me.username ?? me.id },
        ip: a.ip,
      });
    });
    return { bot: { username: me.username, name: me.first_name } };
  }

  async disconnect(a: Actor) {
    if (await this.tg.token()) await this.tg.call('deleteWebhook', {}).catch(() => 0);
    await this.pdb.tx(async (c) => {
      await c.query(
        `UPDATE platform_tg_settings SET hook = NULL, secret_hash = NULL, webhook_url = NULL,
                connected_at = NULL, updated_at = now() WHERE id`,
      );
      await platformAudit(c, {
        adminId: a.admin.id,
        action: 'telegram.disconnected',
        entity: 'telegram',
        ip: a.ip,
      });
    });
  }

  /** Token trocado ou apagado: o bot antigo some do painel até ligar de novo. */
  async forgetBot() {
    await this.pdb.query(
      `UPDATE platform_tg_settings SET bot_id = NULL, bot_username = NULL, bot_name = NULL,
              hook = NULL, secret_hash = NULL, webhook_url = NULL, connected_at = NULL,
              updated_at = now() WHERE id`,
    );
  }

  async saveSettings(b: { enabled: boolean; summaryHour: number | null }, a: Actor) {
    await this.pdb.tx(async (c) => {
      await c.query(
        `UPDATE platform_tg_settings SET enabled = $1, summary_hour = $2, updated_at = now() WHERE id`,
        [b.enabled, b.summaryHour],
      );
      await platformAudit(c, {
        adminId: a.admin.id,
        action: 'telegram.settings',
        entity: 'telegram',
        data: b,
        ip: a.ip,
      });
    });
  }

  /** Código de uso único: o Super Admin abre o link, o Telegram manda /start <código>. */
  async linkCode(a: Actor) {
    const s = await this.settings();
    if (!s.botUsername || !s.connectedAt)
      throw new UnprocessableEntityException('Conecte o bot antes (botão Conectar)');
    const code = randomCode(12);
    const [r] = await this.pdb.query<{ expiresAt: string }>(
      `INSERT INTO platform_tg_link_codes (code, admin_id, expires_at)
       VALUES ($1, $2, now() + interval '${LINK_MINUTES} minutes') RETURNING expires_at AS "expiresAt"`,
      [code, a.admin.id],
    );
    return {
      code,
      url: `https://t.me/${s.botUsername}?start=${code}`,
      expiresAt: r.expiresAt,
    };
  }

  private async chat(id: string) {
    const [c] = await this.pdb.query<TgChat>(
      `SELECT ${CHAT_COLS} FROM platform_tg_chats c JOIN platform_admins a ON a.id = c.admin_id
        WHERE c.id = $1`,
      [id],
    );
    if (!c) throw new NotFoundException('Conversa não encontrada');
    return c;
  }

  async updateChat(
    id: string,
    b: { alerts?: boolean; summary?: boolean; topics?: TgTopic[] },
    a: Actor,
  ) {
    await this.chat(id);
    await this.pdb.tx(async (c) => {
      await c.query(
        `UPDATE platform_tg_chats SET alerts = COALESCE($2, alerts), summary = COALESCE($3, summary),
                topics = COALESCE($4::text[], topics) WHERE id = $1`,
        [id, b.alerts ?? null, b.summary ?? null, b.topics ?? null],
      );
      await platformAudit(c, {
        adminId: a.admin.id,
        action: 'telegram.chat_updated',
        entity: 'telegram',
        entityId: id,
        data: b,
        ip: a.ip,
      });
    });
  }

  async removeChat(id: string, a: Actor) {
    const chat = await this.chat(id);
    await this.pdb.tx(async (c) => {
      await c.query(`DELETE FROM platform_tg_chats WHERE id = $1`, [id]);
      await platformAudit(c, {
        adminId: a.admin.id,
        action: 'telegram.chat_removed',
        entity: 'telegram',
        entityId: id,
        data: { name: chat.name, username: chat.username },
        ip: a.ip,
      });
    });
    await this.out
      .send(
        chat.chatId,
        '👋 Este Telegram foi desligado do painel do Comandou. Os avisos param por aqui.',
        undefined,
        'desligou',
      )
      .catch(() => 0);
  }

  async testChat(id: string) {
    const chat = await this.chat(id);
    const home = await this.bot.screen(chat, { kind: 'home' });
    const r = await this.out.send(
      chat.chatId,
      `🧪 <b>Teste do painel</b>\n\nSe você está lendo isto, os avisos chegam aqui. 🎉\n\n${home.text}`,
      home.keyboard,
      'teste',
    );
    if (!r.ok) throw new UnprocessableEntityException(r.error);
    return { ok: true };
  }

  /** Mandar o resumo do dia agora (todas as conversas com o resumo ligado). */
  async sendSummary() {
    const list = await this.pdb.query<{ chatId: string }>(
      `SELECT c.chat_id::text AS "chatId" FROM platform_tg_chats c
         JOIN platform_admins a ON a.id = c.admin_id AND a.disabled_at IS NULL WHERE c.summary`,
    );
    if (!list.length) throw new UnprocessableEntityException('Nenhum Telegram com o resumo ligado');
    const text = await this.alerts.summaryText();
    let sent = 0;
    for (const c of list) if ((await this.out.send(c.chatId, text, undefined, 'resumo')).ok) sent++;
    return { sent, total: list.length };
  }

  /* ------------------------------------------------------------------ webhook */

  /**
   * O Telegram chamando: o pedaço do endereço e o segredo do cabeçalho têm de bater. Responde
   * na hora e trata a atualização depois (o Telegram não espera a leitura do sistema).
   */
  async webhook(hook: string, secret: string | undefined, body: unknown) {
    const s = await this.settings();
    if (!s.hook || !s.secretHash || hook.length !== s.hook.length || hook !== s.hook)
      throw new NotFoundException();
    const got = sha(secret ?? '');
    if (!secret || !timingSafeEqual(got, s.secretHash)) throw new ForbiddenException();
    const u = body as TgUpdate;
    if (!u || typeof u.update_id !== 'number') return { ok: true };
    await this.pdb.query(`UPDATE platform_tg_settings SET last_update_at = now() WHERE id`);
    const [fresh] = await this.pdb.query<{ id: string }>(
      `INSERT INTO platform_tg_updates (update_id) VALUES ($1) ON CONFLICT DO NOTHING RETURNING update_id::text AS id`,
      [u.update_id],
    );
    if (fresh) void this.bot.handle(u);
    return { ok: true };
  }
}
