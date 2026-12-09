import {
  Inject,
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { RELEASES } from '@comandou/shared/releases';
import { ENV, type Env } from '../config/env';
import { PlatformDb } from '../platform/platform-db.service';
import { brasiliaNow } from '../platform-whatsapp/admin-menu';
import { PlatformWaChecks } from '../platform-whatsapp/admin-checks.service';
import { TelegramClient } from './telegram.client';
import { TelegramSender } from './telegram-sender.service';
import { TelegramVm } from './telegram-vm.service';
import { escapeHtml, TG_TOPICS, TgKeyboard, TgTopic, topicOf, waToHtml } from './tg-menu';

/** Problema que acabou só avisa de novo se voltar depois desse tempo. */
const REARM_HOURS = 6;

export interface AlertItem {
  key: string;
  level: 'ok' | 'bad' | 'warn' | 'info';
  text: string;
  /** Novidade com emoji próprio (restaurante novo, versão, suporte) vai sem a bolinha. */
  plain?: boolean;
}

interface ChatRow {
  chatId: string;
  topics: string[];
}

const ICON = { ok: '✅', bad: '🔴', warn: '⚠️', info: 'ℹ️' } as const;
const ALERT_KB: TgKeyboard = [
  [
    { text: '🚨 Problemas agora', callback_data: 'v:issues' },
    { text: '🖥️ Servidor', callback_data: 'v:vm' },
  ],
  [{ text: '🏠 Menu', callback_data: 'm' }],
];

/** Avisos agrupados por assunto, só os assuntos que a conversa recebe. */
export function alertMessage(
  items: AlertItem[],
  topics: string[],
  resolved = false,
): string | null {
  const mine = items.filter((i) => topics.includes(topicOf(i.key)));
  if (!mine.length) return null;
  const lines = [resolved ? '✅ <b>Voltou ao normal</b>' : '🔔 <b>Aviso do Comandou</b>'];
  for (const t of TG_TOPICS) {
    const group = mine.filter((i) => topicOf(i.key) === t.id);
    if (!group.length) continue;
    lines.push('', `${t.emoji} <b>${t.label}</b>`);
    for (const i of group)
      lines.push(
        resolved
          ? `• <s>${escapeHtml(i.text)}</s>`
          : i.plain
            ? waToHtml(i.text)
            : `${ICON[i.level]} ${escapeHtml(i.text)}`,
      );
  }
  return lines.join('\n');
}

/**
 * Avisos automáticos e resumo do dia pelo bot do Telegram. Junta a varredura geral do sistema
 * (a mesma do menu do WhatsApp), os problemas da VM pelo agente do servidor, os restaurantes
 * novos e a versão nova no ar. Cada aviso é reservado no banco antes de sair (sai uma vez só,
 * mesmo com várias réplicas) e, quando o problema some, sai o "voltou ao normal".
 */
@Injectable()
export class TelegramAlerts implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger('TelegramAlerts');
  private timer?: NodeJS.Timeout;
  private running = false;
  private last: { at: number; bad: number; warn: number } | null = null;

  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly pdb: PlatformDb,
    private readonly tg: TelegramClient,
    private readonly out: TelegramSender,
    private readonly checks: PlatformWaChecks,
    private readonly vm: TelegramVm,
  ) {}

  onApplicationBootstrap() {
    const s = this.env.PLATFORM_TG_ALERTS_SECONDS;
    if (!s || !this.pdb.enabled) return;
    this.timer = setInterval(() => void this.tick(), s * 1000);
    this.timer.unref();
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }

  /** Contagem da última varredura (o menu mostra sem refazer tudo). Esquece depois de 15 min. */
  snapshot() {
    return this.last && Date.now() - this.last.at < 15 * 60_000 ? this.last : null;
  }

  async tick() {
    if (this.running) return;
    this.running = true;
    try {
      await this.sweep();
    } catch (e) {
      this.logger.warn(`avisos do Telegram: ${(e as Error).message}`);
    } finally {
      this.running = false;
    }
  }

  private async chats(col: 'alerts' | 'summary'): Promise<ChatRow[]> {
    return this.pdb.query<ChatRow>(
      `SELECT c.chat_id::text AS "chatId", c.topics FROM platform_tg_chats c
         JOIN platform_admins a ON a.id = c.admin_id AND a.disabled_at IS NULL
        WHERE c.${col} ORDER BY c.created_at`,
    );
  }

  /** Tudo que vale aviso agora (sem reservar). */
  async current(): Promise<AlertItem[]> {
    const [issues, vm, fresh] = await Promise.all([
      this.checks.issues(),
      this.vm.findings().catch(() => []),
      this.pdb.query<{ id: string; name: string; slug: string; city: string | null }>(
        `SELECT t.id, t.name, t.slug, p.city FROM tenants t
           LEFT JOIN tenant_profiles p ON p.tenant_id = t.id
          WHERE t.created_at > now() - interval '1 day' ORDER BY t.created_at DESC`,
      ),
    ]);
    const all = [...issues, ...vm];
    this.last = {
      at: Date.now(),
      bad: all.filter((i) => i.level === 'bad').length,
      warn: all.filter((i) => i.level === 'warn').length,
    };
    const r = RELEASES[0];
    return [
      ...all.filter((i) => i.alert).map((i) => ({ key: i.key, level: i.level, text: i.text })),
      ...fresh.map((t) => ({
        key: `tenant:new:${t.id}`,
        level: 'info' as const,
        text: `🎉 Restaurante novo: *${t.name}* (${t.slug})${t.city ? ` · ${t.city}` : ''}`,
        plain: true,
      })),
      {
        key: `app:version:${r.version}`,
        level: 'info' as const,
        text: `🚀 Versão *${r.version}* no ar: ${r.title}`,
        plain: true,
      },
    ];
  }

  /**
   * Uma volta: avisos novos, os que voltaram ao normal e, na hora marcada, o resumo do dia. Sem
   * bot conectado (token e webhook) não reserva nada: os avisos saem quando ele for ligado.
   */
  async sweep(now = new Date()): Promise<{ alerts: number; resolved: number; summary: boolean }> {
    const none = { alerts: 0, resolved: 0, summary: false };
    if (!this.pdb.enabled) return none;
    const [st] = await this.pdb.query<{
      enabled: boolean;
      summaryHour: number | null;
      on: boolean;
    }>(
      `SELECT enabled, summary_hour AS "summaryHour", connected_at IS NOT NULL AS on
         FROM platform_tg_settings WHERE id`,
    );
    if (!st?.enabled || !st.on || !(await this.tg.token())) return none;
    const items = await this.current();
    const { fresh, resolved } = await this.claim(items);
    const ops = await this.chats('alerts');
    for (const c of ops) {
      const msg = alertMessage(fresh, c.topics);
      if (msg) await this.out.send(c.chatId, msg, ALERT_KB, 'aviso');
      const back = alertMessage(resolved, c.topics, true);
      if (back) await this.out.send(c.chatId, back, undefined, 'normal');
    }
    const summary = await this.summary(st.summaryHour, now);
    await this.pdb.query(`DELETE FROM platform_tg_log WHERE at < now() - interval '30 days'`);
    await this.pdb.query(`DELETE FROM platform_tg_updates WHERE at < now() - interval '1 day'`);
    await this.pdb.query(
      `DELETE FROM platform_tg_link_codes WHERE expires_at < now() - interval '1 day'`,
    );
    return { alerts: fresh.length, resolved: resolved.length, summary };
  }

  /** Reserva os avisos novos e os que acabaram (uma réplica ganha cada um). */
  private async claim(items: AlertItem[]) {
    const keys = items.map((i) => i.key.slice(0, 120));
    // Acabou: só problema de verdade ganha o "voltou ao normal" (novidades não acabam).
    const gone = await this.pdb.query<{ key: string; level: AlertItem['level']; text: string }>(
      `UPDATE platform_tg_alerts SET resolved_at = now()
        WHERE resolved_at IS NULL AND NOT (key = ANY($1::text[]))
          AND level IN ('bad', 'warn') AND topic NOT IN ('novos', 'versoes')
        RETURNING key, level, text`,
      [keys],
    );
    // Voltou cedo (antes do REARM): só reabre, sem avisar de novo.
    await this.pdb.query(
      `UPDATE platform_tg_alerts SET resolved_at = NULL WHERE key = ANY($1::text[]) AND resolved_at IS NOT NULL`,
      [keys],
    );
    await this.pdb.query(
      `DELETE FROM platform_tg_alerts
        WHERE (resolved_at IS NOT NULL AND resolved_at < now() - interval '${REARM_HOURS} hours')
           OR (sent_at < now() - interval '30 days' AND NOT (key = ANY($1::text[])))`,
      [keys],
    );
    if (!items.length) return { fresh: [] as AlertItem[], resolved: gone };
    const claimed = new Set(
      (
        await this.pdb.query<{ key: string }>(
          `INSERT INTO platform_tg_alerts (key, topic, level, text)
           SELECT * FROM unnest($1::text[], $2::text[], $3::text[], $4::text[])
           ON CONFLICT (key) DO NOTHING RETURNING key`,
          [
            keys,
            items.map((i) => topicOf(i.key) as TgTopic),
            items.map((i) => i.level),
            items.map((i) => i.text.replace(/[*_~]/g, '').slice(0, 400)),
          ],
        )
      ).map((r) => r.key),
    );
    return { fresh: items.filter((i) => claimed.has(i.key.slice(0, 120))), resolved: gone };
  }

  /** Resumo do dia, uma vez por dia (trava no banco), entre a hora marcada e duas horas depois. */
  private async summary(hour: number | null, now: Date): Promise<boolean> {
    if (hour == null) return false;
    const b = brasiliaNow(now);
    if (b.hour < hour || b.hour > hour + 1) return false;
    const list = await this.chats('summary');
    if (!list.length) return false;
    const [won] = await this.pdb.query<{ ok: boolean }>(
      `UPDATE platform_tg_settings SET last_summary_on = $1::date
        WHERE id AND (last_summary_on IS NULL OR last_summary_on < $1::date) RETURNING true AS ok`,
      [b.day],
    );
    if (!won) return false;
    const text = await this.summaryText();
    for (const c of list) await this.out.send(c.chatId, text, ALERT_KB, 'resumo');
    return true;
  }

  async summaryText(): Promise<string> {
    const [s, vm] = await Promise.all([
      this.checks.summary('☀️ *Resumo do dia · Comandou*'),
      this.vm.line().catch(() => null),
    ]);
    return `${waToHtml(s.replace(/ \(opção \d para ver\)/g, ''))}${vm ? `\n\n${vm}` : ''}`;
  }
}
