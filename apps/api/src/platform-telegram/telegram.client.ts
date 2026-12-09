import { Inject, Injectable, UnprocessableEntityException } from '@nestjs/common';
import { open, seal } from '../common/secret-box';
import { ENV, type Env } from '../config/env';
import { PlatformDb, platformAudit } from '../platform/platform-db.service';
import type { Actor } from '../platform/platform.service';
import type { TgKeyboard } from './tg-menu';

/** Contexto da cifra do token do bot em `platform_credentials` (linha `telegram_bot`). */
export const TELEGRAM_CONTEXT = 'platform:telegram_bot';
const NAME = 'telegram_bot';
const API = 'https://api.telegram.org';
const TIMEOUT_MS = 15_000;

/** Token do BotFather: "<id>:<35 letras>". */
export const TOKEN_RE = /^\d{5,15}:[A-Za-z0-9_-]{30,60}$/;

export interface TgUser {
  id: number;
  is_bot: boolean;
  first_name: string;
  last_name?: string;
  username?: string;
}
export interface TgWebhookInfo {
  url: string;
  pending_update_count: number;
  last_error_date?: number;
  last_error_message?: string;
}

/** Erro devolvido pelo Telegram (`ok: false`), em português quando dá. */
export class TelegramError extends Error {
  constructor(
    readonly code: number,
    readonly description: string,
  ) {
    super(explain(code, description));
  }
}

function explain(code: number, d: string): string {
  if (code === 401) return 'O Telegram recusou o token do bot (confira no @BotFather)';
  if (code === 403 && /blocked/i.test(d)) return 'A pessoa bloqueou o bot no Telegram';
  if (code === 403) return 'O bot não pode falar com esta conversa (mande /start para ele)';
  if (code === 400 && /chat not found/i.test(d)) return 'Conversa não encontrada no Telegram';
  if (code === 429) return 'O Telegram pediu para esperar um pouco (muitas mensagens)';
  return `Telegram respondeu ${code}: ${d.slice(0, 160)}`;
}

/**
 * Cliente da Bot API do Telegram (https://core.telegram.org/bots/api). O token mora em Super
 * Admin › Credenciais, cifrado com a INTEGRATIONS_KEY; só sai daqui no endereço da chamada.
 */
@Injectable()
export class TelegramClient {
  /** Separado para os testes trocarem a internet por uma função. */
  fetcher: typeof fetch = (...a) => fetch(...a);
  private cache: { at: number; value: string | null } | null = null;

  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly db: PlatformDb,
  ) {}

  /** O token salvo (30 s na memória). */
  async token(): Promise<string | null> {
    if (this.cache && Date.now() - this.cache.at < 30_000) return this.cache.value;
    let value: string | null = null;
    if (this.db.enabled && this.env.INTEGRATIONS_KEY) {
      const [row] = await this.db
        .query<{ v: Buffer }>(`SELECT value_enc AS v FROM platform_credentials WHERE name = $1`, [
          NAME,
        ])
        .catch(() => []);
      if (row)
        try {
          value = open(this.env.INTEGRATIONS_KEY, row.v, TELEGRAM_CONTEXT);
        } catch {
          value = null;
        }
    }
    this.cache = { at: Date.now(), value };
    return value;
  }

  /** Situação para Credenciais (só o final do token). */
  async status(): Promise<{ last4: string; at: string; readable: boolean } | null> {
    if (!this.db.enabled) return null;
    const [row] = await this.db
      .query<{ last4: string; at: string }>(
        `SELECT last4, updated_at AS at FROM platform_credentials WHERE name = $1`,
        [NAME],
      )
      .catch(() => []);
    if (!row) return null;
    return { ...row, readable: !!(await this.token()) };
  }

  async save(token: string, a: Actor) {
    if (!this.env.INTEGRATIONS_KEY)
      throw new UnprocessableEntityException(
        'Servidor sem INTEGRATIONS_KEY: não é possível guardar o token com segurança',
      );
    if (!TOKEN_RE.test(token))
      throw new UnprocessableEntityException(
        'Token em formato estranho: o do BotFather é parecido com 123456789:AAH…',
      );
    const enc = seal(this.env.INTEGRATIONS_KEY, token, TELEGRAM_CONTEXT);
    await this.db.tx(async (c) => {
      await c.query(
        `INSERT INTO platform_credentials (name, value_enc, last4, updated_by)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (name) DO UPDATE
           SET value_enc = EXCLUDED.value_enc, last4 = EXCLUDED.last4,
               updated_by = EXCLUDED.updated_by, updated_at = now()`,
        [NAME, enc, token.slice(-4), a.admin.id],
      );
      await platformAudit(c, {
        adminId: a.admin.id,
        action: 'credentials.save',
        entity: 'credential',
        entityId: NAME,
        ip: a.ip,
      });
    });
    this.cache = null;
  }

  async remove(a: Actor) {
    await this.db.tx(async (c) => {
      await c.query(`DELETE FROM platform_credentials WHERE name = $1`, [NAME]);
      await platformAudit(c, {
        adminId: a.admin.id,
        action: 'credentials.remove',
        entity: 'credential',
        entityId: NAME,
        ip: a.ip,
      });
    });
    this.cache = null;
  }

  /** Chama um método da Bot API. Sem token salvo (e sem `token`), erro claro. */
  async call<T>(method: string, body: Record<string, unknown> = {}, token?: string): Promise<T> {
    const t = token ?? (await this.token());
    if (!t) throw new UnprocessableEntityException('Cadastre o token do bot em Credenciais');
    let res: Response;
    try {
      res = await this.fetcher(`${API}/bot${t}/${method}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      throw new TelegramError(0, 'sem resposta do api.telegram.org');
    }
    const data = (await res.json().catch(() => null)) as {
      ok?: boolean;
      result?: T;
      error_code?: number;
      description?: string;
    } | null;
    if (!data?.ok)
      throw new TelegramError(data?.error_code ?? res.status, data?.description ?? 'sem resposta');
    return data.result as T;
  }

  getMe(token?: string) {
    return this.call<TgUser>('getMe', {}, token);
  }

  /** Testar (Credenciais): o token novo ou o salvo, sem mandar nada a ninguém. */
  async test(
    token?: string,
  ): Promise<{ ok: boolean; username?: string; name?: string; error?: string }> {
    try {
      const me = await this.getMe(token || undefined);
      return { ok: true, username: me.username, name: me.first_name };
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
  }

  send(chatId: number | string, html: string, keyboard?: TgKeyboard) {
    return this.call<{ message_id: number }>('sendMessage', {
      chat_id: chatId,
      text: html,
      parse_mode: 'HTML',
      link_preview_options: { is_disabled: true },
      ...(keyboard ? { reply_markup: { inline_keyboard: keyboard } } : {}),
    });
  }

  /** Troca o texto da mensagem do menu (a tela "anda" no mesmo lugar, como um app). */
  edit(chatId: number | string, messageId: number, html: string, keyboard?: TgKeyboard) {
    return this.call('editMessageText', {
      chat_id: chatId,
      message_id: messageId,
      text: html,
      parse_mode: 'HTML',
      link_preview_options: { is_disabled: true },
      ...(keyboard ? { reply_markup: { inline_keyboard: keyboard } } : {}),
    });
  }

  answer(callbackId: string, text?: string) {
    return this.call('answerCallbackQuery', {
      callback_query_id: callbackId,
      ...(text ? { text: text.slice(0, 190) } : {}),
    });
  }

  typing(chatId: number | string) {
    return this.call('sendChatAction', { chat_id: chatId, action: 'typing' });
  }
}
