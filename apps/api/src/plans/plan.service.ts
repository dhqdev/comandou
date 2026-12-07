import { ForbiddenException, Injectable } from '@nestjs/common';
import {
  FEATURE_LABELS,
  modulesOffOf,
  PlanFeature,
  PlanModule,
  PlanLimits,
  PlanResource,
  RESOURCE_LABELS,
  SubscriptionStatus,
  withinLimit,
} from '@comandou/shared';
import { one } from '../common/sql';
import { DatabaseService, type Tx } from '../database/database.service';

export interface CurrentPlan {
  subscription: {
    id: string;
    status: SubscriptionStatus;
    startedAt: Date;
    trialEndsAt: Date | null;
    currentPeriodEnd: Date | null;
  };
  plan: {
    id: string;
    code: string;
    name: string;
    priceMonthly: string;
    limits: PlanLimits;
    features: Record<PlanFeature, boolean>;
    /** Partes do sistema fora da assinatura (Super Admin › Preço), com as colunas antigas. */
    modulesOff: PlanModule[];
  };
}

interface Row {
  sub_id: string;
  status: SubscriptionStatus;
  started_at: Date;
  trial_ends_at: Date | null;
  current_period_end: Date | null;
  plan_id: string;
  code: string;
  name: string;
  price_monthly: string;
  max_users: number | null;
  max_products: number | null;
  max_orders_month: number | null;
  feature_fiscal: boolean;
  feature_whatsapp: boolean;
  feature_custom_domain: boolean;
  modules_off: string[];
}

/** Contagens usadas pelos limites. Rodam com o RLS do restaurante (só veem os dados dele). */
const USAGE_SQL: Record<PlanResource, string> = {
  users: `SELECT count(*)::int AS n FROM memberships WHERE status = 'active'`,
  products: `SELECT count(*)::int AS n FROM products WHERE active`,
  orders_month: `SELECT count(*)::int AS n FROM orders o, tenants t
                  WHERE o.created_at >= (date_trunc('month', now() AT TIME ZONE t.timezone) AT TIME ZONE t.timezone)`,
};

/**
 * Plano do restaurante e aplicação dos limites. Sempre dentro da transação da operação, com o
 * RLS do restaurante: o tenant vem do contexto (Host + sessão), nunca do cliente.
 * Sem assinatura viva, nenhum limite se aplica (ver packages/shared/src/plans.ts).
 */
@Injectable()
export class PlanService {
  constructor(private readonly db: DatabaseService) {}

  /**
   * Plano e assinatura ficam sempre no banco CENTRAL. Se a transação já está nele, usa a mesma;
   * se o restaurante tem banco próprio, abre uma consulta curta no central com o mesmo RLS.
   */
  private async onCentral<T>(tx: Tx, fn: (q: Tx) => Promise<T>): Promise<T> {
    const r = (await one<{ t: string; db: string }>(
      tx,
      `SELECT current_setting('app.tenant_id', true) AS t, current_database() AS db`,
    ))!;
    if (r.db === this.db.centralName) return fn(tx);
    return this.db.withCentral({ tenantId: r.t }, fn);
  }

  async current(tx: Tx): Promise<CurrentPlan | null> {
    const r = await this.onCentral(tx, (q) =>
      one<Row>(
        q,
        `SELECT s.id AS sub_id, s.status, s.started_at, s.trial_ends_at, s.current_period_end,
              p.id AS plan_id, p.code, p.name,
              COALESCE(s.price_override, p.price_monthly) AS price_monthly, p.max_users, p.max_products,
              p.max_orders_month, p.feature_fiscal, p.feature_whatsapp, p.feature_custom_domain,
              p.modules_off
         FROM subscriptions s JOIN plans p ON p.id = s.plan_id
        WHERE s.status <> 'cancelled'
        LIMIT 1`,
      ),
    );
    if (!r) return null;
    return {
      subscription: {
        id: r.sub_id,
        status: r.status,
        startedAt: r.started_at,
        trialEndsAt: r.trial_ends_at,
        currentPeriodEnd: r.current_period_end,
      },
      plan: {
        id: r.plan_id,
        code: r.code,
        name: r.name,
        priceMonthly: r.price_monthly,
        limits: {
          users: r.max_users,
          products: r.max_products,
          orders_month: r.max_orders_month,
        },
        features: {
          fiscal: r.feature_fiscal,
          whatsapp: r.feature_whatsapp,
          custom_domain: r.feature_custom_domain,
        },
        modulesOff: modulesOffOf({
          modulesOff: r.modules_off,
          featureFiscal: r.feature_fiscal,
          featureWhatsapp: r.feature_whatsapp,
          featureCustomDomain: r.feature_custom_domain,
        }),
      },
    };
  }

  async usage(tx: Tx, resource: PlanResource): Promise<number> {
    return (await one<{ n: number }>(tx, USAGE_SQL[resource]))!.n;
  }

  async usageAll(tx: Tx): Promise<Record<PlanResource, number>> {
    return {
      users: await this.usage(tx, 'users'),
      products: await this.usage(tx, 'products'),
      orders_month: await this.usage(tx, 'orders_month'),
    };
  }

  /** Lança 403 se adicionar `adding` unidades passar do limite do plano. */
  async assertCanAdd(tx: Tx, resource: PlanResource, adding = 1): Promise<void> {
    const cur = await this.current(tx);
    const limit = cur?.plan.limits[resource] ?? null;
    if (limit === null) return;
    // Duas criações ao mesmo tempo não passam juntas do limite: uma espera a outra terminar.
    await one(
      tx,
      `SELECT pg_advisory_xact_lock(hashtext(current_setting('app.tenant_id', true) || ':plan:' || $1::text))`,
      [resource],
    );
    const used = await this.usage(tx, resource);
    if (!withinLimit(limit, used, adding)) {
      throw new ForbiddenException(
        `Limite do plano ${cur!.plan.name} atingido: ${limit} ${RESOURCE_LABELS[resource]}. ` +
          'O limite some quando a mensalidade passar para o valor único do Comandou; se precisar antes, fale com o suporte.',
      );
    }
  }

  async hasFeature(tx: Tx, feature: PlanFeature): Promise<boolean> {
    const cur = await this.current(tx);
    return cur ? cur.plan.features[feature] : true;
  }

  /** A parte do sistema está na assinatura? Sem assinatura viva, tudo está. */
  async moduleOn(tx: Tx, m: PlanModule): Promise<boolean> {
    const cur = await this.current(tx);
    return !cur || !cur.plan.modulesOff.includes(m);
  }

  async assertFeature(tx: Tx, feature: PlanFeature): Promise<void> {
    if (!(await this.hasFeature(tx, feature))) {
      throw new ForbiddenException(
        `Seu plano atual não inclui ${FEATURE_LABELS[feature]}. O valor único do Comandou inclui tudo e vale a partir da próxima mensalidade; se precisar antes, fale com o suporte.`,
      );
    }
  }
}
