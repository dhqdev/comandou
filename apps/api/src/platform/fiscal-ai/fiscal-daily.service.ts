import {
  ConflictException,
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { chatFallbacks } from '../../chat/ai-models';
import { OpenRouterClient } from '../../chat/openrouter';
import { ENV, type Env } from '../../config/env';
import { brasiliaNow } from '../../platform-whatsapp/admin-menu';
import { TicketsService } from '../../tickets/tickets.service';
import { type KeyRow, recordSystemUsage, systemKey } from '../ai-keys';
import { PlatformDb, platformAudit } from '../platform-db.service';
import { PlatformFiscalPanelService } from '../platform-fiscal-panel.service';
import type { Actor } from '../platform.service';
import {
  basicSummary,
  type CalendarRow,
  dailyUserTurn,
  type DailyReport,
  finishSummary,
  numbersLines,
  planCalendar,
  readDaily,
  reportNotes,
  reportSources,
  type SourceRead,
  ticketBody,
} from './daily';
import { dailyPrompt } from './prompts';
import { FiscalSourceReader } from './source-reader';
import { FISCAL_SOURCES, htmlToText, mocVersion, newLines, textHash } from './sources';

/** A leitura diária roda a partir desta hora (Brasília), uma vez por dia. */
export const DAILY_HOUR = 7;
/** "Ler agora" no máximo a cada tanto tempo (cada leitura baixa 6 páginas e pode chamar a IA). */
const MANUAL_GAP_MS = 10 * 60_000;
/** Uma leitura presa (réplica caiu no meio) libera o dia depois disto. */
const STUCK_MINUTES = 20;
/** Quem aparece como autor dos chamados que a leitura abre. */
export const DAILY_AUTHOR = 'Leitura diária do emissor fiscal';

/** Página que abriu, esperando para ser guardada (depois que a IA leu as novidades). */
interface PendingSource {
  id: string;
  url: string;
  text: string;
  hash: string;
  moc: string | null;
  /** Tem novidade (ou o MOC mudou de versão) que a IA ainda não leu. */
  unread: boolean;
}

interface SourceRow {
  id: string;
  content: string | null;
  hash: string | null;
  moc_version: string | null;
  ok: boolean;
}

/**
 * Leitura diária do emissor fiscal (daily das 7h, Super Admin › Emissor fiscal › Atualizações):
 * baixa as páginas oficiais da NF-e e da NFC-e, compara com a leitura anterior (hash e texto por
 * fonte) e só chama a IA (chave do sistema, fonte `emissor` em Tokens de IA) quando apareceu
 * linha nova. Junta os números do emissor, escreve o resumo de 5 linhas, atualiza as DATAS do
 * calendário fiscal (só as escritas numa página oficial e nunca por cima do que o Super Admin
 * corrigiu) e abre um chamado por ação na esteira, que espera a aprovação. Nunca muda código nem
 * configuração.
 */
@Injectable()
export class FiscalDailyService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger('FiscalDaily');
  private timer?: NodeJS.Timeout;
  private running: Promise<DailyReport | null> | null = null;
  private lastManual = 0;

  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly db: PlatformDb,
    private readonly panel: PlatformFiscalPanelService,
    private readonly tickets: TicketsService,
    private readonly reader: FiscalSourceReader,
  ) {}

  onApplicationBootstrap() {
    const s = this.env.FISCAL_DAILY_INTERVAL_SECONDS;
    if (!s || !this.db.enabled) return;
    this.timer = setInterval(() => void this.tick(), s * 1000);
    this.timer.unref();
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }

  /** A cada volta da agenda: passou das 7h em Brasília e o dia ainda não tem leitura. */
  async tick(now = new Date()) {
    try {
      const b = brasiliaNow(now);
      if (b.hour < DAILY_HOUR) return;
      await this.runOnce({ day: b.day, trigger: 'agenda' });
    } catch (e) {
      this.logger.warn(`leitura diária: ${(e as Error).message}`);
    }
  }

  /** Emissor fiscal › Atualizações › Ler agora (refaz a leitura de hoje). */
  async runNow(a: Actor) {
    if (!this.db.enabled) throw new ConflictException('Servidor sem banco do painel');
    if (Date.now() - this.lastManual < MANUAL_GAP_MS)
      throw new ConflictException('A leitura acabou de rodar. Espere 10 minutos para ler de novo.');
    this.lastManual = Date.now();
    const report = await this.runOnce({
      day: brasiliaNow().day,
      trigger: 'painel',
      adminId: a.admin.id,
      force: true,
    });
    if (!report) throw new ConflictException('Uma leitura já está rodando. Espere ela terminar.');
    await this.db.tx((c) =>
      platformAudit(c, {
        adminId: a.admin.id,
        action: 'fiscal.daily_run',
        entity: 'platform_fiscal_dailies',
        data: { day: report.day, ai: report.ai.used, tickets: report.tickets.length },
        ip: a.ip,
      }),
    );
    return report;
  }

  /** Uma leitura por vez neste processo; entre réplicas, a trava é a linha do dia. */
  runOnce(p: {
    day: string;
    trigger: 'agenda' | 'painel';
    adminId?: string;
    force?: boolean;
  }): Promise<DailyReport | null> {
    if (this.running) return p.force ? Promise.resolve(null) : this.running.then(() => null);
    this.running = this.claimAndRun(p).finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private async claimAndRun(p: {
    day: string;
    trigger: 'agenda' | 'painel';
    adminId?: string;
    force?: boolean;
  }): Promise<DailyReport | null> {
    // A agenda só pega o dia sem leitura (ou com uma que falhou ou travou); o painel refaz.
    const [won] = await this.db.query<{ day: string }>(
      `INSERT INTO platform_fiscal_dailies (day, status, trigger, admin_id)
       VALUES ($1::date, 'running', $2, $3)
       ON CONFLICT (day) DO UPDATE
          SET status = 'running', started_at = now(), finished_at = NULL, trigger = $2,
              admin_id = $3, error = NULL
        WHERE ${
          p.force
            ? `platform_fiscal_dailies.status <> 'running'`
            : `platform_fiscal_dailies.status = 'failed'`
        }
           OR (platform_fiscal_dailies.status = 'running'
               AND platform_fiscal_dailies.started_at < now() - interval '${STUCK_MINUTES} minutes')
       RETURNING to_char(day, 'YYYY-MM-DD') AS day`,
      [p.day, p.trigger, p.adminId ?? null],
    );
    if (!won) return null;
    try {
      const report = await this.read(p.day);
      if (p.force) await this.keepEarlier(p.day, report);
      await this.db.query(
        `UPDATE platform_fiscal_dailies SET status = 'done', finished_at = now(), report = $2
          WHERE day = $1::date`,
        [p.day, JSON.stringify(report)],
      );
      // Pergunte à IA: guarda 90 dias.
      await this.db.query(
        `DELETE FROM platform_fiscal_questions WHERE created_at < now() - interval '90 days'`,
      );
      return report;
    } catch (e) {
      const msg = (e as Error).message.slice(0, 500);
      this.logger.warn(`leitura diária de ${p.day} falhou: ${msg}`);
      await this.db.query(
        `UPDATE platform_fiscal_dailies SET status = 'failed', finished_at = now(), error = $2
          WHERE day = $1::date`,
        [p.day, msg],
      );
      throw e;
    }
  }

  // ------------------------------------------------------------------ fontes

  /**
   * Baixa as páginas e compara com a leitura guardada. A página que não abriu é gravada na hora
   * (com o erro); o texto novo das que abriram só é guardado por `saveSources`, depois que a IA
   * leu as novidades: se a IA falhar ou faltar a chave, a leitura seguinte vê a novidade de novo.
   */
  private async readSources(): Promise<{
    reads: SourceRead[];
    texts: string[];
    pending: PendingSource[];
  }> {
    const before = new Map(
      (
        await this.db.query<SourceRow>(
          `SELECT id, content, hash, moc_version, ok FROM platform_fiscal_sources`,
        )
      ).map((r) => [r.id, r]),
    );
    const reads: SourceRead[] = [];
    const texts: string[] = [];
    const pending: PendingSource[] = [];
    const pages = await Promise.all(FISCAL_SOURCES.map((s) => this.reader.read(s.url)));
    for (const [i, src] of FISCAL_SOURCES.entries()) {
      const page = pages[i]!;
      const prev = before.get(src.id);
      const base = { id: src.id, label: src.label, url: src.url, optional: src.optional };
      if (!page.ok) {
        reads.push({
          ...base,
          ok: false,
          error: page.error,
          changed: false,
          firstRead: false,
          news: [],
        });
        await this.db.query(
          `INSERT INTO platform_fiscal_sources (id, url, ok, error, checked_at)
           VALUES ($1, $2, false, $3, now())
           ON CONFLICT (id) DO UPDATE SET url = $2, ok = false, error = $3, checked_at = now()`,
          [src.id, src.url, page.error.slice(0, 300)],
        );
        continue;
      }
      const text = htmlToText(page.html);
      const hash = textHash(text);
      const firstRead = !prev?.content;
      const changed = hash !== prev?.hash;
      const news = changed ? newLines(prev?.content ?? null, text) : [];
      const moc = src.id === 'moc' ? mocVersion(text) : undefined;
      texts.push(text);
      reads.push({
        ...base,
        ok: true,
        error: null,
        changed,
        firstRead,
        news,
        ...(moc !== undefined ? { moc, mocBefore: prev?.moc_version ?? null } : {}),
      });
      pending.push({
        id: src.id,
        url: src.url,
        text,
        hash,
        moc: moc ?? null,
        unread: news.length > 0 || (!!moc && !!prev?.moc_version && moc !== prev.moc_version),
      });
    }
    return { reads, texts, pending };
  }

  /**
   * Guarda a leitura de cada página. `read = false` (a IA não leu): a página com novidade fica
   * marcada como aberta, mas o texto antigo continua, para a próxima leitura ver a novidade.
   */
  private async saveSources(pending: PendingSource[], read: boolean) {
    for (const s of pending) {
      if (!read && s.unread) {
        await this.db.query(
          `INSERT INTO platform_fiscal_sources (id, url, ok, error, checked_at)
           VALUES ($1, $2, true, NULL, now())
           ON CONFLICT (id) DO UPDATE SET url = $2, ok = true, error = NULL, checked_at = now()`,
          [s.id, s.url],
        );
        continue;
      }
      await this.db.query(
        `INSERT INTO platform_fiscal_sources (id, url, content, hash, moc_version, ok, error, checked_at, changed_at)
         VALUES ($1, $2, $3, $4, $5, true, NULL, now(), now())
         ON CONFLICT (id) DO UPDATE
            SET url = $2, content = $3, hash = $4, moc_version = $5, ok = true, error = NULL,
                checked_at = now(),
                changed_at = CASE WHEN platform_fiscal_sources.hash IS DISTINCT FROM $4
                                  THEN now() ELSE platform_fiscal_sources.changed_at END`,
        [s.id, s.url, s.text, s.hash, s.moc],
      );
    }
  }

  private async calendarRows(): Promise<CalendarRow[]> {
    return this.db.query<CalendarRow>(
      `SELECT id, code, title, scope, to_char(homolog_at, 'YYYY-MM-DD') AS "homologAt",
              to_char(production_at, 'YYYY-MM-DD') AS "productionAt", status,
              updated_by AS "updatedBy", ticket_id AS "ticketId"
         FROM platform_fiscal_calendar ORDER BY code`,
    );
  }

  // ------------------------------------------------------------------ a leitura

  private async read(day: string): Promise<DailyReport> {
    const { reads, texts, pending } = await this.readSources();
    this.panel.forget();
    const numbers = await this.panel.dailyNumbers();
    const calendar = await this.calendarRows();
    const report: DailyReport = {
      day,
      summary: [],
      notes: [],
      sources: reportSources(reads),
      numbers: numbersLines(numbers),
      calendar: [],
      skipped: [],
      tickets: [],
      ai: { used: false, reason: '', error: null, model: null, tokens: 0, costUsd: 0 },
    };
    const withNews = reads.filter((r) => r.news.length > 0);
    const mocMoved = reads.some((r) => r.moc && r.mocBefore && r.moc !== r.mocBefore);
    if (!withNews.length && !mocMoved) {
      report.ai.reason = reads.some((r) => r.ok)
        ? 'Nada novo nas páginas oficiais: a IA não foi chamada.'
        : 'Nenhuma página abriu: a IA não foi chamada.';
      report.summary = basicSummary(numbers, reads);
      await this.saveSources(pending, true);
      return report;
    }
    const ai = await this.ai();
    if (!ai) {
      report.ai.reason =
        'Há novidade nas páginas, mas falta a chave do OpenRouter (Super Admin › Credenciais).';
      report.summary = finishSummary(
        [
          ...basicSummary(numbers, reads).filter((l) => !/^nada a fazer/i.test(l)),
          `Novidade em: ${withNews.map((r) => r.label).join('; ')}. Sem a chave da IA, confira na fonte.`,
        ],
        reads,
      );
      await this.saveSources(pending, false);
      return report;
    }
    report.ai.reason = `Novidade em: ${withNews.map((r) => r.label).join('; ') || 'versão do MOC'}.`;
    try {
      const res = await ai.client.complete(
        ai.model,
        [
          { role: 'system', content: dailyPrompt() },
          { role: 'user', content: dailyUserTurn({ day, reads, numbers, calendar }) },
        ],
        {
          json: true,
          maxTokens: 3000,
          reasoning: false,
          fallbacks: chatFallbacks(ai.model),
          signal: AbortSignal.timeout(150_000),
        },
      );
      report.ai = {
        ...report.ai,
        used: true,
        model: res.model,
        tokens: res.usage.promptTokens + res.usage.completionTokens,
        costUsd: res.usage.costUsd,
      };
      await recordSystemUsage(this.db, {
        source: 'emissor',
        ref: `daily ${day}`,
        model: res.model,
        usage: res.usage,
        key: ai.key,
        step: 'daily',
      }).catch((e: Error) =>
        this.logger.warn(`uso da leitura diária não registrado: ${e.message}`),
      );
      const out = readDaily(res.text);
      if (!out) throw new Error('a IA não respondeu no formato combinado');
      report.summary = finishSummary(
        out.summary.length ? out.summary : basicSummary(numbers, reads),
        reads,
      );
      report.notes = reportNotes(out.notes);
      // Calendário: só datas escritas numa página lida hoje.
      const plan = planCalendar(out.notes, calendar, texts);
      await this.applyCalendar(plan);
      report.calendar = plan.changes;
      report.skipped = plan.skipped;
      // Um chamado por ação (a esteira espera a aprovação do David).
      for (const a of out.actions) {
        const t = ticketBody(a, day, out.notes);
        const ticket = await this.openTicket(t);
        if (ticket) report.tickets.push(ticket);
      }
      await this.saveSources(pending, true);
    } catch (e) {
      report.ai.error = (e as Error).message.slice(0, 300);
      report.summary = finishSummary(
        [
          ...basicSummary(numbers, reads).filter((l) => !/^nada a fazer/i.test(l)),
          `A IA não conseguiu ler as novidades (${report.ai.error}). Confira: ${withNews.map((r) => r.label).join('; ')}.`,
        ],
        reads,
      );
      await this.saveSources(pending, false);
    }
    return report;
  }

  /**
   * "Ler agora" no mesmo dia: as páginas já foram lidas às 7h, então a segunda leitura não acha
   * nada novo. Ela não apaga o que a de antes encontrou (notas, datas e chamados do dia).
   */
  private async keepEarlier(day: string, report: DailyReport) {
    if (report.ai.used || report.notes.length || report.tickets.length) return;
    // A linha do dia ainda guarda o relatório anterior (o claim não apaga a coluna).
    const [row] = await this.db.query<{ report: DailyReport | null }>(
      `SELECT report FROM platform_fiscal_dailies WHERE day = $1::date`,
      [day],
    );
    const prev = row?.report;
    if (!prev || (!prev.notes?.length && !prev.tickets?.length && !prev.calendar?.length)) return;
    report.notes = prev.notes;
    report.calendar = prev.calendar ?? [];
    report.skipped = prev.skipped ?? [];
    report.tickets = prev.tickets;
    const failed = report.summary.filter((l) => /^não deu para ler/i.test(l));
    report.summary = [
      ...prev.summary.filter((l) => !/^não deu para ler/i.test(l)),
      ...failed,
    ].slice(-5);
    report.ai = {
      ...prev.ai,
      reason: `${report.ai.reason} As notas e os chamados abaixo são da leitura anterior de hoje.`,
    };
  }

  private async applyCalendar(plan: ReturnType<typeof planCalendar>) {
    if (!plan.updates.length && !plan.inserts.length) return;
    await this.db.tx(async (c) => {
      for (const u of plan.updates)
        await c.query(
          `UPDATE platform_fiscal_calendar
              SET homolog_at = coalesce($2::date, homolog_at),
                  production_at = coalesce($3::date, production_at),
                  updated_by = 'daily', updated_at = now()
            WHERE id = $1 AND updated_by <> 'admin'`,
          [u.id, u.homologAt ?? null, u.productionAt ?? null],
        );
      for (const n of plan.inserts)
        await c.query(
          `INSERT INTO platform_fiscal_calendar
             (code, title, scope, homolog_at, production_at, what_changes, comandou_change,
              status, source_url, updated_by)
           VALUES ($1, $2, $3, $4::date, $5::date, $6, $7, 'acompanhando', $8, 'daily')
           ON CONFLICT (code) DO NOTHING`,
          [
            n.code,
            n.title.slice(0, 200),
            n.scope,
            n.homologAt,
            n.productionAt,
            n.whatChanges,
            n.comandouChange,
            n.sourceUrl,
          ],
        );
    });
  }

  /**
   * Abre o chamado da ação, ou devolve o que já está aberto com o mesmo título (a leitura do dia
   * seguinte não repete o chamado). Liga o chamado à nota do calendário que ainda não tem.
   */
  private async openTicket(t: ReturnType<typeof ticketBody>) {
    const [open] = await this.db.query<{ id: string; number: number }>(
      `SELECT id, number FROM platform_tickets
        WHERE source = 'emissor' AND lower(title) = lower($1)
          AND state NOT IN ('done','rejected','cancelled')
        LIMIT 1`,
      [t.title],
    );
    let ticket = open ? { ...open, existing: true } : null;
    if (!ticket) {
      try {
        const row = await this.tickets.createInternal(
          { title: t.title, description: t.description, kind: t.kind, urgency: t.urgency },
          DAILY_AUTHOR,
        );
        ticket = { id: row.id, number: row.number, existing: false };
      } catch (e) {
        this.logger.warn(`chamado da leitura diária não aberto: ${(e as Error).message}`);
        return null;
      }
    }
    if (t.note)
      await this.db.query(
        `UPDATE platform_fiscal_calendar SET ticket_id = $2
          WHERE lower(code) = lower($1) AND ticket_id IS NULL`,
        [t.note, ticket.id],
      );
    return { id: ticket.id, number: ticket.number, title: t.title, existing: ticket.existing };
  }

  /** A chave do sistema (sem ela, a dos restaurantes) e o modelo da conversa do painel. */
  private async ai() {
    const [r] = await this.db.query<KeyRow & { model: string }>(
      `SELECT api_key_enc, owner_api_key_enc, model FROM platform_ai_settings WHERE id`,
    );
    const k = r ? systemKey(this.env.INTEGRATIONS_KEY, r) : null;
    if (!k) return null;
    return {
      client: new OpenRouterClient(this.env.OPENROUTER_BASE_URL, k.key),
      model: r!.model,
      key: k.kind,
    };
  }

  // ------------------------------------------------------------------ leitura da tela

  /** Emissor fiscal › Atualizações: a última leitura, as anteriores e as fontes. */
  async history() {
    const days = await this.db.query<{
      day: string;
      status: 'running' | 'done' | 'failed';
      startedAt: Date;
      finishedAt: Date | null;
      trigger: 'agenda' | 'painel';
      report: DailyReport | null;
      error: string | null;
    }>(
      `SELECT to_char(day, 'YYYY-MM-DD') AS day, status, started_at AS "startedAt",
              finished_at AS "finishedAt", trigger, report, error
         FROM platform_fiscal_dailies ORDER BY day DESC LIMIT 14`,
    );
    const sources = await this.db.query<{
      id: string;
      ok: boolean;
      error: string | null;
      checkedAt: Date;
      changedAt: Date | null;
      moc: string | null;
    }>(
      `SELECT id, ok, error, checked_at AS "checkedAt", changed_at AS "changedAt",
              moc_version AS moc
         FROM platform_fiscal_sources`,
    );
    const byId = new Map(sources.map((s) => [s.id, s]));
    return {
      hour: DAILY_HOUR,
      scheduled: !!this.env.FISCAL_DAILY_INTERVAL_SECONDS,
      days: days.map((d) => ({
        day: d.day,
        status: d.status,
        startedAt: d.startedAt.toISOString(),
        finishedAt: d.finishedAt?.toISOString() ?? null,
        trigger: d.trigger,
        report: d.report,
        error: d.error,
      })),
      sources: FISCAL_SOURCES.map((s) => {
        const r = byId.get(s.id);
        return {
          id: s.id,
          label: s.label,
          url: s.url,
          optional: s.optional,
          ok: r?.ok ?? null,
          error: r?.error ?? null,
          checkedAt: r?.checkedAt.toISOString() ?? null,
          changedAt: r?.changedAt?.toISOString() ?? null,
          moc: s.id === 'moc' ? (r?.moc ?? null) : undefined,
        };
      }),
    };
  }

  /** A última leitura terminada (vai no retrato do Pergunte à IA). */
  async latest(): Promise<{ report: DailyReport; at: string } | null> {
    const [r] = await this.db.query<{ report: DailyReport; at: Date }>(
      `SELECT report, finished_at AS at FROM platform_fiscal_dailies
        WHERE status = 'done' AND report IS NOT NULL ORDER BY day DESC LIMIT 1`,
    );
    return r ? { report: r.report, at: r.at.toISOString() } : null;
  }
}
