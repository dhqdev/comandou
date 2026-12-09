import { Injectable, Logger } from '@nestjs/common';
import { PlatformDb } from '../platform/platform-db.service';
import { TelegramClient, TelegramError } from './telegram.client';
import { clipHtml, logLine, type TgKeyboard } from './tg-menu';

export type Sent = { ok: true; messageId: number } | { ok: false; error: string };

/** Envio pelo bot com a linha no registro do painel (Super Admin › Telegram › Últimas mensagens). */
@Injectable()
export class TelegramSender {
  private readonly logger = new Logger('Telegram');

  constructor(
    private readonly tg: TelegramClient,
    private readonly db: PlatformDb,
  ) {}

  async log(
    chatId: string | number | null,
    direction: 'in' | 'out',
    kind: string,
    summary: string,
    error?: string,
  ) {
    await this.db
      .query(
        `INSERT INTO platform_tg_log (chat_id, direction, kind, summary, ok, error)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [
          chatId,
          direction,
          kind.slice(0, 20),
          summary.slice(0, 160),
          !error,
          error?.slice(0, 300) ?? null,
        ],
      )
      .catch((e: Error) => this.logger.warn(`registro: ${e.message}`));
  }

  async send(
    chatId: string | number,
    html: string,
    keyboard?: TgKeyboard,
    kind = 'resposta',
  ): Promise<Sent> {
    const text = clipHtml(html);
    try {
      const r = await this.tg.send(chatId, text, keyboard);
      await this.log(chatId, 'out', kind, logLine(text));
      return { ok: true, messageId: r.message_id };
    } catch (e) {
      const error = (e as Error).message;
      await this.log(chatId, 'out', kind, logLine(text), error);
      if (!(e instanceof TelegramError)) this.logger.warn(`envio: ${error}`);
      return { ok: false, error };
    }
  }

  /** Troca a tela no mesmo balão; se não der (mensagem velha), manda uma nova. */
  async show(
    chatId: string | number,
    messageId: number | null,
    html: string,
    keyboard: TgKeyboard,
  ) {
    const text = clipHtml(html);
    if (messageId)
      try {
        await this.tg.edit(chatId, messageId, text, keyboard);
        return;
      } catch (e) {
        if (e instanceof TelegramError && /not modified/i.test(e.description)) return;
      }
    await this.send(chatId, text, keyboard);
  }
}
