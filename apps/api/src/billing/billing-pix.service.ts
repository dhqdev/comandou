import {
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  accessUntil,
  addDays,
  forecastDueDates,
  formatPixKey,
  normalizePixKey,
  PIX_CITY_MAX,
  PIX_KEY_TYPES,
  PIX_NAME_MAX,
  pixBrCode,
  pixText,
  spDate,
  toCents,
  type PixKeyType,
} from '@comandou/shared';
import { z } from 'zod';
import { PlatformDb, platformAudit } from '../platform/platform-db.service';
import { BillingService, PaidBody } from './billing.service';

/** Super Admin › Cobrança › Pix direto: chave, nome e cidade do QR Code. */
export const PixSettingsBody = z
  .object({
    enabled: z.boolean(),
    keyType: z.enum(PIX_KEY_TYPES),
    key: z.string().trim().max(120),
    name: z.string().trim().max(60),
    city: z.string().trim().max(40),
  })
  .superRefine((b, ctx) => {
    if (!b.enabled && !b.key) return;
    if (!normalizePixKey(b.keyType, b.key))
      ctx.addIssue({ code: 'custom', path: ['key'], message: 'Chave Pix inválida para o tipo' });
    if (!pixText(b.name, PIX_NAME_MAX))
      ctx.addIssue({ code: 'custom', path: ['name'], message: 'Informe o nome de quem recebe' });
    if (!pixText(b.city, PIX_CITY_MAX))
      ctx.addIssue({ code: 'custom', path: ['city'], message: 'Informe a cidade' });
  });
export type PixSettingsInput = z.infer<typeof PixSettingsBody>;

interface Actor {
  admin: { id: string; name: string };
  ip?: string;
}

interface PixRow {
  pix_enabled: boolean;
  pix_key_type: PixKeyType | null;
  pix_key: string | null;
  pix_name: string | null;
  pix_city: string | null;
}

interface ReportRow {
  id: string;
  tenant_id: string;
  invoice_id: string | null;
  amount: string;
  due_date: string | null;
  txid: string;
  reported_by: string;
  reported_at: Date;
  status: 'pending' | 'confirmed' | 'rejected';
}

const REPORT_COLS = `id, tenant_id, invoice_id, amount::text AS amount, due_date::text AS due_date,
  txid, reported_by, reported_at, status`;

/**
 * Pix direto da assinatura (0.358): o restaurante paga pela chave Pix do Comandou, sem o Asaas.
 * O QR Code e o copia-e-cola saem do `pixBrCode` do shared (o mesmo do cardápio) com o valor da
 * fatura em aberto ou, sem fatura, da mensalidade. O banco não avisa nada: o restaurante toca
 * "Já paguei" e o Super Admin confere no extrato e dá baixa (`markPaid`/`markForecastPaid`).
 */
@Injectable()
export class BillingPixService {
  constructor(
    private readonly db: PlatformDb,
    private readonly billing: BillingService,
  ) {}

  private async settings(): Promise<PixRow> {
    const [s] = await this.db.query<PixRow>(
      `SELECT pix_enabled, pix_key_type, pix_key, pix_name, pix_city
         FROM platform_billing_settings WHERE id`,
    );
    return s!;
  }

  private ready(s: PixRow) {
    return !!(s.pix_enabled && s.pix_key_type && s.pix_key && s.pix_name && s.pix_city);
  }

  /** O que o Super Admin vê no formulário (a chave não é segredo: vai no QR Code). */
  async adminSettings() {
    const s = await this.settings();
    return {
      enabled: s.pix_enabled,
      ready: this.ready(s),
      keyType: s.pix_key_type ?? 'cnpj',
      key: s.pix_key ?? '',
      name: s.pix_name ?? '',
      city: s.pix_city ?? '',
    };
  }

  async saveSettings(b: PixSettingsInput, a: Actor) {
    const key = b.key ? normalizePixKey(b.keyType, b.key) : null;
    const name = pixText(b.name, PIX_NAME_MAX) || null;
    const city = pixText(b.city, PIX_CITY_MAX) || null;
    await this.db.tx(async (c) => {
      await c.query(
        `UPDATE platform_billing_settings
            SET pix_enabled = $1, pix_key_type = $2, pix_key = $3, pix_name = $4, pix_city = $5,
                updated_at = now(), updated_by = $6
          WHERE id`,
        [b.enabled, b.keyType, key, name, city, a.admin.id],
      );
      await platformAudit(c, {
        adminId: a.admin.id,
        action: 'platform.billing_pix_updated',
        entity: 'billing',
        data: { enabled: b.enabled, keyType: b.keyType, name, city },
        ip: a.ip,
      });
    });
    return this.adminSettings();
  }

  /**
   * O que pagar agora: a fatura em aberto mais antiga ou, sem nenhuma, a próxima mensalidade
   * (o mesmo vencimento que o calendário do Super Admin mostra).
   */
  private async due(tenantId: string) {
    const [inv] = await this.db.query<{ id: string; amount: string; due: string }>(
      `SELECT id, amount::text AS amount, due_date::text AS due FROM billing_invoices
        WHERE tenant_id = $1 AND status IN ('pending', 'overdue')
        ORDER BY due_date, created_at LIMIT 1`,
      [tenantId],
    );
    if (inv) return { invoiceId: inv.id, amount: inv.amount, due: inv.due };
    const [sub] = await this.db.query<{
      status: string;
      trial_ends_at: Date | null;
      current_period_end: Date | null;
      price: string;
    }>(
      `SELECT s.status, s.trial_ends_at, s.current_period_end,
              COALESCE(s.price_override, sp.price_monthly, p.price_monthly)::text AS price
         FROM subscriptions s JOIN plans p ON p.id = s.plan_id
         LEFT JOIN plans sp ON sp.id = s.scheduled_plan_id
        WHERE s.tenant_id = $1 AND s.status <> 'cancelled'
        ORDER BY s.created_at DESC LIMIT 1`,
      [tenantId],
    );
    if (!sub || toCents(sub.price) <= 0) return null;
    const until = accessUntil({
      status: sub.status,
      trialEndsAt: sub.trial_ends_at,
      currentPeriodEnd: sub.current_period_end,
    });
    const today = spDate();
    let due: string | null = until ? spDate(until) : null;
    if (until && due! < today)
      due = forecastDueDates(until, today, spDate(addDays(new Date(), 60)), today)[0] ?? null;
    return { invoiceId: null, amount: sub.price, due };
  }

  private async pending(tenantId: string) {
    const [r] = await this.db.query<ReportRow>(
      `SELECT ${REPORT_COLS} FROM billing_pix_reports WHERE tenant_id = $1 AND status = 'pending'`,
      [tenantId],
    );
    return r ?? null;
  }

  /** Tela Assinatura do restaurante: o Pix para pagar agora (sempre, mesmo bloqueado). */
  async forTenant(tenantId: string) {
    if (!this.db.enabled) return { enabled: false as const };
    const s = await this.settings();
    if (!this.ready(s)) return { enabled: false as const };
    const due = await this.due(tenantId);
    const txid = `CMD${tenantId.replace(/-/g, '').slice(0, 10)}`.toUpperCase();
    const amount = due?.amount ?? null;
    const report = await this.pending(tenantId);
    return {
      enabled: true as const,
      amount,
      due: due?.due ?? null,
      invoiceId: due?.invoiceId ?? null,
      name: s.pix_name!,
      city: s.pix_city!,
      keyType: s.pix_key_type!,
      key: formatPixKey(s.pix_key_type!, s.pix_key!),
      txid,
      code: pixBrCode({ key: s.pix_key!, name: s.pix_name!, city: s.pix_city! }, amount, txid),
      reported: report
        ? { at: report.reported_at, amount: report.amount, by: report.reported_by }
        : null,
    };
  }

  /** "Já paguei": deixa o aviso para o Super Admin conferir (um esperando por restaurante). */
  async report(tenantId: string, by: { id: string; name: string }) {
    const p = await this.forTenant(tenantId);
    if (!p.enabled) throw new ConflictException('Pix direto desligado');
    if (!p.amount) throw new ConflictException('Nada a pagar agora');
    await this.db.query(
      `INSERT INTO billing_pix_reports (tenant_id, invoice_id, amount, due_date, txid, reported_by)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (tenant_id) WHERE status = 'pending' DO NOTHING`,
      [tenantId, p.invoiceId, p.amount, p.due, p.txid, by.name.slice(0, 160)],
    );
    return this.forTenant(tenantId);
  }

  /** Super Admin › Cobrança › Pix para conferir. */
  async adminReports() {
    return this.db.query(
      `SELECT r.id, r.tenant_id AS "tenantId", t.name AS "tenantName", r.amount::text AS amount,
              r.due_date::text AS due, r.invoice_id AS "invoiceId", r.txid,
              r.reported_by AS "reportedBy", r.reported_at AS "reportedAt"
         FROM billing_pix_reports r JOIN tenants t ON t.id = r.tenant_id
        WHERE r.status = 'pending' ORDER BY r.reported_at`,
    );
  }

  private async reportOf(id: string) {
    const [r] = await this.db.query<ReportRow>(
      `SELECT ${REPORT_COLS} FROM billing_pix_reports WHERE id = $1`,
      [id],
    );
    if (!r) throw new NotFoundException('Aviso de Pix não encontrado');
    if (r.status !== 'pending') throw new ConflictException('Este Pix já foi conferido');
    return r;
  }

  private async decide(id: string, status: 'confirmed' | 'rejected', a: Actor) {
    await this.db.tx(async (c) => {
      const r = await c.query(
        `UPDATE billing_pix_reports SET status = $2, decided_at = now(), decided_by = $3
          WHERE id = $1 AND status = 'pending' RETURNING tenant_id, amount::text AS amount`,
        [id, status, a.admin.id],
      );
      const row = r.rows[0] as { tenant_id: string; amount: string } | undefined;
      if (!row) throw new ConflictException('Este Pix já foi conferido');
      await platformAudit(c, {
        adminId: a.admin.id,
        tenantId: row.tenant_id,
        action:
          status === 'confirmed'
            ? 'platform.billing_pix_confirmed'
            : 'platform.billing_pix_rejected',
        entity: 'billing',
        entityId: id,
        data: { amount: row.amount },
        ip: a.ip,
      });
    });
  }

  /**
   * Caiu no banco: dá baixa na fatura em aberto (se ainda estiver) ou na próxima mensalidade
   * prevista, pela mesma baixa à mão do calendário, e marca o aviso como conferido.
   */
  async confirm(id: string, b: z.infer<typeof PaidBody>, a: Actor) {
    const r = await this.reportOf(id);
    const now = await this.due(r.tenant_id);
    if (now?.invoiceId) await this.billing.markPaid(now.invoiceId, a, b.paidOn);
    else if (now?.due)
      await this.billing.markForecastPaid(r.tenant_id, { due: now.due, paidOn: b.paidOn }, a);
    else
      throw new UnprocessableEntityException(
        'Restaurante sem mensalidade em aberto: dê baixa na ficha dele',
      );
    await this.decide(id, 'confirmed', a);
    return { ok: true };
  }

  /** Não chegou: o aviso some e o restaurante pode avisar de novo. */
  async reject(id: string, a: Actor) {
    await this.reportOf(id);
    await this.decide(id, 'rejected', a);
    return { ok: true };
  }
}
