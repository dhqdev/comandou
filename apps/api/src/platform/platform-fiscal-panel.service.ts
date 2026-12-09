import {
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { explainFiscalError } from '@comandou/shared';
import { isUf, resumoDosEstados, type Uf } from '@comandou/shared/sefaz';
import type { QueryResultRow } from 'pg';
import { ENV, type Env as AppEnv } from '../config/env';
import { EmissorDaPlataforma } from '../fiscal/emissor/plataforma';
import { listaDePendencias } from '../fiscal/emissor/pendencias';
import { MailService } from '../mail/mail.service';
import { certificateExpiryEmail } from '../mail/templates/emails';
import { siteUrlOf, tenantUrlOf } from '../mail/templates/urls';
import { SupportDeskService } from '../support-desk/support-desk.service';
import {
  calendarOrder,
  certificates,
  groupRejections,
  panelAlerts,
  startOfDayBrt,
  usesOwn,
  type Env,
  type Kind,
  type PanelAlert,
  type PanelTenant,
  type Provider,
  type RejectionPeriod,
  type RejectionRow,
  type SefazState,
} from './fiscal-panel';
import type { DailyNumbers } from './fiscal-ai/daily';
import { PlatformDb, platformAudit } from './platform-db.service';
import { PlatformFiscalService } from './platform-fiscal.service';
import type { Actor } from './platform.service';

interface SettingsRow {
  tenantId: string;
  enabled: boolean;
  nfeEnabled: boolean;
  environment: Env;
  nfce: Provider;
  nfe: Provider;
  cnpj: string | null;
  company: Record<string, unknown> | null;
  ibge_code: string | null;
  own_cert_set: boolean;
  ownCertUntil: Date | null;
  cscHomolog: boolean;
  cscProd: boolean;
  pausedUntil: Date | null;
  focusCertUntil: Date | null;
  focusCscHomolog: boolean;
  focusCscProd: boolean;
}

interface DocsRow {
  tenantId: string;
  provider: Provider;
  kind: Kind;
  today: number;
  okToday: number;
  badToday: number;
  bad24h: number;
  bad7d: number;
  authSecs: number | null;
  authN: number;
  contPending: number;
  contOldest: Date | null;
  inFlight: number;
  lastAt: Date | null;
}

const SETTINGS_SQL = `SELECT tenant_id AS "tenantId", enabled, nfe_enabled AS "nfeEnabled", environment,
  provider_nfce AS nfce, provider_nfe AS nfe, cnpj, company, ibge_code, own_cert_set,
  own_cert_valid_until AS "ownCertUntil", own_csc_homolog_set AS "cscHomolog",
  own_csc_prod_set AS "cscProd", own_paused_until AS "pausedUntil",
  certificate_valid_until AS "focusCertUntil", csc_homolog_set AS "focusCscHomolog",
  csc_prod_set AS "focusCscProd"
  FROM tenant_fiscal_settings`;

/** Contagens das notas (hoje, 24 h, 7 dias, em envio e contingência) por restaurante. */
const DOCS_SQL = `SELECT tenant_id AS "tenantId", provider, kind,
  count(*) FILTER (WHERE created_at >= $1)::int AS today,
  count(*) FILTER (WHERE created_at >= $1 AND status IN ('authorized','cancelling','cancelled'))::int AS "okToday",
  count(*) FILTER (WHERE created_at >= $1 AND status IN ('rejected','error'))::int AS "badToday",
  count(*) FILTER (WHERE created_at >= now() - interval '24 hours' AND status IN ('rejected','error'))::int AS "bad24h",
  count(*) FILTER (WHERE created_at < now() - interval '24 hours'
                     AND created_at >= now() - interval '8 days' AND status IN ('rejected','error'))::int AS "bad7d",
  sum(extract(epoch FROM authorized_at - created_at))
    FILTER (WHERE created_at >= $1 AND authorized_at IS NOT NULL AND NOT contingency)::float8 AS "authSecs",
  count(*) FILTER (WHERE created_at >= $1 AND authorized_at IS NOT NULL AND NOT contingency)::int AS "authN",
  count(*) FILTER (WHERE provider = 'comandou' AND status = 'authorized' AND contingency
                     AND contingency_settled_at IS NULL)::int AS "contPending",
  min(coalesce(issued_at, created_at)) FILTER (WHERE provider = 'comandou' AND status = 'authorized'
                     AND contingency AND contingency_settled_at IS NULL) AS "contOldest",
  count(*) FILTER (WHERE status IN ('pending','processing','cancelling'))::int AS "inFlight",
  max(created_at) AS "lastAt"
  FROM fiscal_documents
 WHERE created_at >= now() - interval '8 days'
    OR status IN ('pending','processing','cancelling')
    OR (contingency AND contingency_settled_at IS NULL)
 GROUP BY tenant_id, provider, kind`;

/** Recusas dos últimos 30 dias por restaurante, provedor, modelo e código. */
const REJECTIONS_SQL = `SELECT tenant_id AS "tenantId", provider, kind, coalesce(sefaz_status, '') AS code,
  count(*)::int AS n30,
  count(*) FILTER (WHERE created_at >= now() - interval '7 days')::int AS n7,
  count(*) FILTER (WHERE created_at >= now() - interval '24 hours')::int AS n24,
  count(*) FILTER (WHERE created_at >= $1)::int AS today,
  max(created_at) AS "lastAt", (array_agg(sefaz_message ORDER BY created_at DESC))[1] AS message
  FROM fiscal_documents
 WHERE status IN ('rejected','error') AND created_at >= now() - interval '30 days'
 GROUP BY 1, 2, 3, 4`;

/** Notas das últimas 24 horas por restaurante e provedor (a diferença entre provedores da daily). */
const LAST_24H_SQL = `SELECT tenant_id AS "tenantId", provider,
  count(*)::int AS total,
  count(*) FILTER (WHERE status IN ('rejected','error'))::int AS bad,
  sum(extract(epoch FROM authorized_at - created_at))
    FILTER (WHERE authorized_at IS NOT NULL AND NOT contingency)::float8 AS secs,
  count(*) FILTER (WHERE authorized_at IS NOT NULL AND NOT contingency)::int AS n
  FROM fiscal_documents
 WHERE created_at >= now() - interval '24 hours'
 GROUP BY 1, 2`;

/** A última recusa de cada restaurante (coluna Último erro). */
const LAST_ERROR_SQL = `SELECT DISTINCT ON (tenant_id) tenant_id AS "tenantId",
  coalesce(sefaz_status, '') AS code, sefaz_message AS message, created_at AS at, provider
  FROM fiscal_documents
 WHERE status IN ('rejected','error') AND created_at >= now() - interval '30 days'
 ORDER BY tenant_id, created_at DESC`;

/** Restaurante que existe e ainda pode emitir (fora: excluindo, migrado, criação falhou). */
const TENANTS_SQL = `SELECT id, name, slug, status FROM tenants
  WHERE status IN ('provisioned','suspended','moving','recovering')`;

const iso = (d: Date | string | null | undefined) =>
  d ? (d instanceof Date ? d.toISOString() : new Date(d).toISOString()) : null;
const DAY = 86_400_000;
/** Um aviso de certificado por restaurante e lugar a cada tanto tempo (clique duplo, pressa). */
const NOTICE_GAP_MS = 6 * 3_600_000;
/** "Conferir agora" no máximo a cada tanto tempo (cada rodada fala com a SEFAZ). */
const CHECK_GAP_MS = 30_000;

/** Retrato lido dos bancos (guardado 30 s: a tela e a varredura do WhatsApp leem juntos). */
interface Snapshot {
  at: number;
  tenants: PanelTenant[];
  states: SefazState[];
  rejections: RejectionRow[];
  docs: DocsRow[];
  unreadable: string[];
}

interface ProviderToday {
  total: number;
  ok: number;
  bad: number;
  /** Tempo médio até a autorização (segundos), sem as de contingência. */
  avgSecs: number | null;
}

export interface CalendarPatch {
  homologAt?: string | null;
  productionAt?: string | null;
  status?: 'acompanhando' | 'pendente' | 'pronto' | 'nao_afeta';
  /** Número do chamado ligado (null tira). */
  ticketNumber?: number | null;
}

/**
 * Super Admin › Emissor fiscal: Visão geral, Restaurantes, Recusas, Estados, Certificados e
 * Atualizações. Lê o banco central e os bancos próprios pelo papel do painel, só pelas colunas
 * liberadas nas migrações (nada cifrado e nada de cliente). Ações: avisar o restaurante do
 * certificado, tirar a pausa da SEFAZ (656) e conferir a SEFAZ dos estados agora.
 */
@Injectable()
export class PlatformFiscalPanelService {
  private readonly logger = new Logger('EmissorPainel');
  private cache: Snapshot | null = null;
  private loading: Promise<Snapshot> | null = null;
  private lastCheck = 0;

  constructor(
    @Inject(ENV) private readonly env: AppEnv,
    private readonly db: PlatformDb,
    private readonly plataforma: EmissorDaPlataforma,
    private readonly config: PlatformFiscalService,
    private readonly mail: MailService,
    private readonly support: SupportDeskService,
  ) {}

  /** Esquece o retrato (depois de uma ação, a tela já vê o resultado). */
  forget() {
    this.cache = null;
  }

  private async everywhere<R extends QueryResultRow & { tenantId: string }>(
    sql: string,
    p: unknown[] = [],
  ) {
    const rows = [...(await this.db.query<R>(sql, p))];
    const errors: string[] = [];
    for (const d of await this.db.eachDedicated<R>(sql, p)) {
      if (d.error) errors.push(d.tenantId);
      // Banco próprio só responde pelo restaurante dele.
      rows.push(...d.rows.filter((r) => r.tenantId === d.tenantId));
    }
    return { rows, errors };
  }

  private async snapshot(): Promise<Snapshot> {
    if (this.cache && Date.now() - this.cache.at < 30_000) return this.cache;
    if (!this.loading)
      this.loading = this.read()
        .then((s) => (this.cache = s))
        .finally(() => (this.loading = null));
    return this.loading;
  }

  private async read(): Promise<Snapshot> {
    const now = Date.now();
    const start = startOfDayBrt(now).iso;
    const [settings, docs, rejections, tenants, states, lastErrors] = await Promise.all([
      this.everywhere<SettingsRow>(SETTINGS_SQL),
      this.everywhere<DocsRow>(DOCS_SQL, [start]),
      this.everywhere<Omit<RejectionRow, 'lastAt'> & { lastAt: Date }>(REJECTIONS_SQL, [start]),
      this.db.query<{ id: string; name: string; slug: string; status: string }>(TENANTS_SQL),
      this.db.query<{
        uf: string;
        model: '55' | '65';
        environment: Env;
        state: SefazState['state'];
        c_stat: string | null;
        motive: string | null;
        ms: number | null;
        checked_at: Date;
        down_since: Date | null;
        last_ok_at: Date | null;
        simulated: boolean;
      }>(
        `SELECT uf, model, environment, state, c_stat, motive, ms, checked_at, down_since,
                last_ok_at, simulated
           FROM platform_sefaz_status ORDER BY uf, model, environment`,
      ),
      this.everywhere<{
        tenantId: string;
        code: string;
        message: string | null;
        at: Date;
        provider: Provider;
      }>(LAST_ERROR_SQL),
    ]);
    const byTenant = new Map(tenants.map((t) => [t.id, t]));
    const key = !!this.env.INTEGRATIONS_KEY;
    const docsOf = new Map<string, DocsRow[]>();
    for (const d of docs.rows) docsOf.set(d.tenantId, [...(docsOf.get(d.tenantId) ?? []), d]);
    const lastOf = new Map(lastErrors.rows.map((r) => [r.tenantId, r]));
    const list: PanelTenant[] = [];
    const seen = new Set<string>();
    for (const s of settings.rows) {
      const t = byTenant.get(s.tenantId);
      if (!t || seen.has(t.id)) continue;
      seen.add(t.id);
      const ufRaw = String(s.company?.uf ?? '').toUpperCase();
      const ds = docsOf.get(s.tenantId) ?? [];
      const sum = (f: (d: DocsRow) => number) => ds.reduce((a, d) => a + f(d), 0);
      const oldest = ds
        .map((d) => iso(d.contOldest))
        .filter((x): x is string => !!x)
        .sort()[0];
      const last = ds
        .map((d) => iso(d.lastAt))
        .filter((x): x is string => !!x)
        .sort()
        .pop();
      const le = lastOf.get(s.tenantId);
      list.push({
        tenantId: t.id,
        name: t.name,
        slug: t.slug,
        status: t.status,
        enabled: s.enabled,
        nfeEnabled: s.nfeEnabled,
        environment: s.environment,
        uf: isUf(ufRaw) ? (ufRaw as Uf) : null,
        providers: { nfce: s.nfce, nfe: s.nfe },
        own: {
          certificate: s.own_cert_set,
          certUntil: iso(s.ownCertUntil),
          cscHomolog: s.cscHomolog,
          cscProd: s.cscProd,
          pausedUntil: iso(s.pausedUntil),
          missing: listaDePendencias(s, key).map((p) => p.text),
          missingItems: listaDePendencias(s, key),
        },
        focus: {
          certUntil: iso(s.focusCertUntil),
          cscHomolog: s.focusCscHomolog,
          cscProd: s.focusCscProd,
        },
        docs: {
          today: sum((d) => d.today),
          okToday: sum((d) => d.okToday),
          badToday: sum((d) => d.badToday),
          inFlight: sum((d) => d.inFlight),
          contingencyPending: sum((d) => d.contPending),
          contingencyOldest: oldest ?? null,
          lastAt: last ?? null,
        },
        lastError: le
          ? {
              code: le.code,
              title: explainFiscalError(le.code || null, le.message).title,
              at: iso(le.at)!,
              provider: le.provider,
            }
          : null,
      });
    }
    list.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
    return {
      at: now,
      tenants: list,
      docs: docs.rows.filter((d) => byTenant.has(d.tenantId)),
      rejections: rejections.rows
        .filter((r) => byTenant.has(r.tenantId))
        .map((r) => ({ ...r, lastAt: iso(r.lastAt)! })),
      states: states
        .filter((r) => isUf(r.uf))
        .map((r) => ({
          uf: r.uf as Uf,
          model: r.model,
          environment: r.environment,
          state: r.state,
          cStat: r.c_stat,
          motive: r.motive,
          ms: r.ms,
          checkedAt: iso(r.checked_at)!,
          downSince: iso(r.down_since),
          lastOkAt: iso(r.last_ok_at),
          simulated: r.simulated,
        })),
      unreadable: [
        ...new Set([
          ...settings.errors,
          ...docs.errors,
          ...rejections.errors,
          ...lastErrors.errors,
        ]),
      ].map((id) => byTenant.get(id)?.name ?? id),
    };
  }

  // ------------------------------------------------------------------ alertas

  /** Os alertas de agora (Visão geral e o aviso do WhatsApp do Super Admin). */
  async alerts(): Promise<PanelAlert[]> {
    const s = await this.snapshot();
    const cfg = await this.config.config();
    return panelAlerts({
      now: Date.now(),
      today: startOfDayBrt(Date.now()).day,
      platformEnabled: cfg.enabled,
      respTecComplete: cfg.respTecComplete,
      csrtUfs: new Set(cfg.csrt.map((c) => c.uf)),
      tenants: s.tenants,
      states: s.states,
      rejections: {
        last24h: s.docs.reduce((a, d) => a + d.bad24h, 0),
        previous7d: s.docs.reduce((a, d) => a + d.bad7d, 0),
      },
    });
  }

  // ------------------------------------------------------------------ Visão geral

  async panel() {
    const s = await this.snapshot();
    const cfg = await this.config.config();
    const now = Date.now();
    const today = (p: Provider): ProviderToday => {
      const ds = s.docs.filter((d) => d.provider === p);
      const n = ds.reduce((a, d) => a + d.authN, 0);
      const secs = ds.reduce((a, d) => a + (d.authSecs ?? 0), 0);
      return {
        total: ds.reduce((a, d) => a + d.today, 0),
        ok: ds.reduce((a, d) => a + d.okToday, 0),
        bad: ds.reduce((a, d) => a + d.badToday, 0),
        avgSecs: n ? Math.round((secs / n) * 10) / 10 : null,
      };
    };
    const cont = s.tenants.filter((t) => t.docs.contingencyPending > 0);
    const notices = await this.lastNotices();
    return {
      generatedAt: new Date(s.at).toISOString(),
      platform: {
        enabled: cfg.enabled,
        defaultProvider: cfg.defaultProvider,
        simulated: cfg.simulated,
        respTecComplete: cfg.respTecComplete,
      },
      today: { focus: today('focus'), comandou: today('comandou') },
      rejections: {
        last24h: s.docs.reduce((a, d) => a + d.bad24h, 0),
        avgPerDay: Math.round((s.docs.reduce((a, d) => a + d.bad7d, 0) / 7) * 10) / 10,
      },
      contingency: {
        pending: cont.reduce((a, t) => a + t.docs.contingencyPending, 0),
        tenants: cont.length,
        oldest:
          cont
            .map((t) => t.docs.contingencyOldest)
            .filter((x): x is string => !!x)
            .sort()[0] ?? null,
      },
      counts: {
        tenants: s.tenants.filter((t) => t.enabled).length,
        own: s.tenants.filter(usesOwn).length,
        focus: s.tenants.filter(
          (t) =>
            t.enabled &&
            (t.providers.nfce === 'focus' || (t.nfeEnabled && t.providers.nfe === 'focus')),
        ).length,
      },
      alerts: await this.alerts(),
      tenants: s.tenants,
      certificates: certificates(s.tenants, now).map((c) => ({
        ...c,
        lastNotice: notices.get(`${c.tenantId}:${c.where}`) ?? null,
      })),
      unreadable: s.unreadable,
    };
  }

  private async lastNotices() {
    const rows = await this.db.query<{
      tenant_id: string;
      where_used: Provider;
      sent_at: Date;
      emailed: boolean;
      name: string | null;
    }>(
      `SELECT DISTINCT ON (n.tenant_id, n.where_used) n.tenant_id, n.where_used, n.sent_at,
              n.emailed, a.name
         FROM platform_fiscal_cert_notices n
         LEFT JOIN platform_admins a ON a.id = n.sent_by
        ORDER BY n.tenant_id, n.where_used, n.sent_at DESC`,
    );
    return new Map(
      rows.map((r) => [
        `${r.tenant_id}:${r.where_used}`,
        { at: r.sent_at.toISOString(), emailed: r.emailed, by: r.name },
      ]),
    );
  }

  // ------------------------------------------------------------------ Recusas

  async rejections(period: RejectionPeriod) {
    const s = await this.snapshot();
    const names = new Map(s.tenants.map((t) => [t.tenantId, t.name]));
    const groups = groupRejections(s.rejections, names, period);
    return {
      period,
      total: groups.reduce((a, g) => a + g.total, 0),
      unknown: groups.filter((g) => !g.known).length,
      groups,
    };
  }

  // ------------------------------------------------------------------ leitura diária (IA)

  /**
   * Números da leitura diária do emissor fiscal: recusas das últimas 24 horas contra a média de
   * 7 dias, SEFAZ fora, certificados, contingência e cada provedor nas últimas 24 horas. Só
   * contagens, nomes de restaurante e textos padrão da SEFAZ (nada de cliente nem de segredo).
   */
  async dailyNumbers(): Promise<DailyNumbers> {
    const s = await this.snapshot();
    const now = Date.now();
    const names = new Map(s.tenants.map((t) => [t.tenantId, t.name]));
    const last24 = await this.everywhere<{
      tenantId: string;
      provider: Provider;
      total: number;
      bad: number;
      secs: number | null;
      n: number;
    }>(LAST_24H_SQL);
    const providers = (['comandou', 'focus'] as const).map((provider) => {
      const rs = last24.rows.filter((r) => r.provider === provider);
      const n = rs.reduce((a, r) => a + r.n, 0);
      const secs = rs.reduce((a, r) => a + (r.secs ?? 0), 0);
      return {
        provider,
        total: rs.reduce((a, r) => a + r.total, 0),
        bad: rs.reduce((a, r) => a + r.bad, 0),
        avgSecs: n ? Math.round((secs / n) * 10) / 10 : null,
      };
    });
    const alerts = await this.alerts();
    return {
      rejections: {
        last24h: s.docs.reduce((a, d) => a + d.bad24h, 0),
        avgPerDay: Math.round((s.docs.reduce((a, d) => a + d.bad7d, 0) / 7) * 10) / 10,
        top: groupRejections(s.rejections, names, '24h')
          .slice(0, 5)
          .map((g) => ({
            code: g.code,
            title: g.title,
            total: g.total,
            tenants: g.tenants.length,
          })),
      },
      sefaz: s.states.map((x) => ({
        uf: x.uf,
        model: x.model,
        environment: x.environment,
        state: x.state,
        since: x.downSince,
      })),
      certificates: certificates(s.tenants, now).map((c) => ({
        name: c.name,
        where: c.where,
        daysLeft: c.daysLeft,
      })),
      contingency: (() => {
        const cont = s.tenants.filter((t) => t.docs.contingencyPending > 0);
        return {
          pending: cont.reduce((a, t) => a + t.docs.contingencyPending, 0),
          tenants: cont.length,
          oldest:
            cont
              .map((t) => t.docs.contingencyOldest)
              .filter((x): x is string => !!x)
              .sort()[0] ?? null,
        };
      })(),
      providers: providers.filter((p) => p.total > 0),
      alerts: alerts.map((a) => ({ level: a.level, text: a.text })),
    };
  }

  // ------------------------------------------------------------------ Estados

  async states() {
    const s = await this.snapshot();
    const now = Date.now();
    return {
      intervalSeconds: this.env.SEFAZ_STATUS_INTERVAL_SECONDS,
      simulated: !!this.env.SEFAZ_SIMULADA_URL,
      states: resumoDosEstados().map((e) => {
        const here = s.tenants.filter((t) => t.enabled && t.uf === e.uf);
        return {
          ...e,
          tenants: {
            own: here.filter(usesOwn).length,
            focus: here.filter((t) => !usesOwn(t)).length,
          },
          status: s.states
            .filter((x) => x.uf === e.uf)
            .map((x) => ({ ...x, stale: now - new Date(x.checkedAt).getTime() > 20 * 60_000 })),
        };
      }),
    };
  }

  /** Emissor fiscal › Estados › Conferir agora. */
  async checkStates(a: Actor) {
    if (Date.now() - this.lastCheck < CHECK_GAP_MS)
      throw new ConflictException('A consulta acabou de rodar. Espere meio minuto.');
    this.lastCheck = Date.now();
    const r = await this.plataforma.conferirSefaz();
    this.forget();
    await this.db.tx((c) =>
      platformAudit(c, {
        adminId: a.admin.id,
        action: 'fiscal.sefaz_checked',
        entity: 'platform_sefaz_status',
        data: { ...r },
        ip: a.ip,
      }),
    );
    return r;
  }

  // ------------------------------------------------------------------ Certificados

  /**
   * "Avisar o restaurante": e-mail ao dono (ou ao e-mail de cobrança) e uma mensagem no Suporte
   * do restaurante. Nada do certificado sai daqui além da data de validade.
   */
  async notifyCertificate(tenantId: string, where: Provider, a: Actor) {
    this.forget();
    const s = await this.snapshot();
    const t = s.tenants.find((x) => x.tenantId === tenantId);
    if (!t) throw new NotFoundException('Restaurante não encontrado');
    const cert = certificates([t], Date.now()).find((c) => c.where === where);
    if (!cert)
      throw new UnprocessableEntityException(
        'Este restaurante não tem certificado com validade conhecida nesse emissor',
      );
    const [recent] = await this.db.query<{ sent_at: Date }>(
      `SELECT sent_at FROM platform_fiscal_cert_notices
        WHERE tenant_id = $1 AND where_used = $2 AND sent_at > now() - ($3::int * interval '1 millisecond')
        ORDER BY sent_at DESC LIMIT 1`,
      [tenantId, where, NOTICE_GAP_MS],
    );
    if (recent)
      throw new ConflictException(
        'O restaurante já foi avisado nas últimas 6 horas. Espere antes de avisar de novo.',
      );

    const date = cert.validUntil.slice(0, 10);
    const when = date.split('-').reverse().join('/');
    const label = where === 'comandou' ? 'emissor do Comandou' : 'Focus NFe';
    const body =
      cert.daysLeft < 0
        ? `O certificado digital A1 da nota fiscal (${label}) venceu em ${when}. Nenhuma nota sai até ele ser trocado: envie o arquivo novo e a senha em Fiscal › Configuração. Não mande o certificado nem a senha por aqui.`
        : `O certificado digital A1 da nota fiscal (${label}) vence em ${when} (${cert.daysLeft} ${cert.daysLeft === 1 ? 'dia' : 'dias'}). Renove com a sua certificadora e envie o arquivo novo e a senha em Fiscal › Configuração. Não mande o certificado nem a senha por aqui.`;

    // Mensagem no Suporte (o restaurante vê na aba Suporte).
    let supportSent = false;
    try {
      await this.support.send(
        'admin',
        tenantId,
        { adminId: a.admin.id, name: a.admin.name },
        { body },
      );
      supportSent = true;
    } catch (err) {
      this.logger.warn(`aviso do certificado no Suporte falhou: ${(err as Error).message}`);
    }

    // E-mail ao dono (banco do restaurante), senão ao de cobrança do cadastro.
    let emailed = false;
    const to = await this.ownerEmail(tenantId);
    if (to) {
      try {
        const mail = certificateExpiryEmail({
          store: t.name,
          validUntil: date,
          daysLeft: cert.daysLeft,
          where,
          settingsUrl: `${tenantUrlOf(this.env, t.slug)}/fiscal/configuracao`,
          assets: siteUrlOf(this.env),
        });
        const r = await this.mail.send({
          kind: 'fiscal.cert_expiry',
          tenantId,
          to: [{ email: to.email, name: to.name ?? undefined }],
          subject: mail.subject,
          html: mail.html,
          text: mail.text,
        });
        // Na fila também conta: a entrega tenta de novo sozinha.
        emailed = r.ok || !!r.queued;
      } catch (err) {
        this.logger.warn(`e-mail do certificado não saiu: ${(err as Error).message}`);
      }
    }
    if (!supportSent && !emailed)
      throw new UnprocessableEntityException(
        'Não deu para avisar: o restaurante não tem e-mail e o Suporte não respondeu',
      );

    await this.db.tx(async (c) => {
      await c.query(
        `INSERT INTO platform_fiscal_cert_notices (tenant_id, where_used, valid_until, days_left, emailed, sent_by)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [tenantId, where, cert.validUntil, cert.daysLeft, emailed, a.admin.id],
      );
      await platformAudit(c, {
        adminId: a.admin.id,
        tenantId,
        action: 'fiscal.cert_notified',
        entity: 'tenant_fiscal_settings',
        entityId: tenantId,
        data: { where, validUntil: date, daysLeft: cert.daysLeft, emailed, support: supportSent },
        ip: a.ip,
      });
    });
    return { emailed, support: supportSent, to: to ? maskEmail(to.email) : null };
  }

  private async ownerEmail(
    tenantId: string,
  ): Promise<{ email: string; name: string | null } | null> {
    try {
      const h = await this.db.tenantDb(tenantId);
      const [o] = await h.query<{ email: string; name: string | null }>(
        `SELECT u.email::text AS email, u.name
           FROM memberships m JOIN users u ON u.id = m.user_id
          WHERE m.tenant_id = $1 AND m.role = 'owner' AND m.status = 'active'
            AND u.disabled_at IS NULL AND u.email::text NOT LIKE '%.invalid'
          ORDER BY m.created_at LIMIT 1`,
        [tenantId],
      );
      if (o) return o;
    } catch (err) {
      this.logger.warn(`dono do restaurante não abriu: ${(err as Error).message}`);
    }
    const [b] = await this.db.query<{ email: string; name: string | null }>(
      `SELECT billing_email::text AS email, contact_name AS name FROM tenant_profiles
        WHERE tenant_id = $1 AND coalesce(billing_email::text, '') <> ''`,
      [tenantId],
    );
    return b ?? null;
  }

  // ------------------------------------------------------------------ pausa da SEFAZ (656)

  /** Tira a espera que a SEFAZ pediu (consumo indevido): o emissor volta a enviar já. */
  async unpause(tenantId: string, a: Actor) {
    const [t] = await this.db.query<{ name: string }>(`SELECT name FROM tenants WHERE id = $1`, [
      tenantId,
    ]);
    if (!t) throw new NotFoundException('Restaurante não encontrado');
    const h = await this.db.tenantDb(tenantId);
    const rows = await h.tx(async (c) => {
      const r = await c.query<{ until: Date }>(
        `UPDATE tenant_fiscal_settings s SET own_paused_until = NULL
           FROM (SELECT tenant_id, own_paused_until AS until FROM tenant_fiscal_settings
                  WHERE tenant_id = $1 AND own_paused_until IS NOT NULL) old
          WHERE s.tenant_id = old.tenant_id
          RETURNING old.until`,
        [tenantId],
      );
      return r.rows;
    });
    if (!rows.length) throw new ConflictException('Este restaurante não está em pausa');
    await this.db.tx((c) =>
      platformAudit(c, {
        adminId: a.admin.id,
        tenantId,
        action: 'fiscal.pause_lifted',
        entity: 'tenant_fiscal_settings',
        entityId: tenantId,
        data: { until: rows[0]!.until },
        ip: a.ip,
      }),
    );
    this.forget();
    return { ok: true };
  }

  // ------------------------------------------------------------------ Atualizações

  async calendar() {
    const rows = await this.db.query<{
      id: string;
      code: string;
      title: string;
      scope: 'nfce' | 'nfe' | 'ambos';
      homolog_at: string | null;
      production_at: string | null;
      what_changes: string;
      comandou_change: string;
      emitter_key: string | null;
      status: 'acompanhando' | 'pendente' | 'pronto' | 'nao_afeta';
      source_url: string | null;
      updated_by: 'inicial' | 'daily' | 'admin';
      updated_at: Date;
      ticket_id: string | null;
      ticket_number: number | null;
      ticket_title: string | null;
      ticket_state: string | null;
      ticket_tenant: string | null;
    }>(
      `SELECT c.id, c.code, c.title, c.scope, to_char(c.homolog_at, 'YYYY-MM-DD') AS homolog_at,
              to_char(c.production_at, 'YYYY-MM-DD') AS production_at, c.what_changes,
              c.comandou_change, c.emitter_key, c.status, c.source_url, c.updated_by, c.updated_at,
              c.ticket_id, t.number AS ticket_number, t.title AS ticket_title, t.state AS ticket_state,
              t.tenant_id AS ticket_tenant
         FROM platform_fiscal_calendar c
         LEFT JOIN platform_tickets t ON t.id = c.ticket_id
        ORDER BY coalesce(c.production_at, c.homolog_at, '9999-12-31'::date), c.code`,
    );
    const today = startOfDayBrt(Date.now()).day;
    return {
      items: rows
        .map((r) => {
          const next = [r.homolog_at, r.production_at].filter(
            (d): d is string => !!d && d >= today,
          );
          return {
            id: r.id,
            code: r.code,
            title: r.title,
            scope: r.scope,
            homologAt: r.homolog_at,
            productionAt: r.production_at,
            whatChanges: r.what_changes,
            comandouChange: r.comandou_change,
            emitterKey: r.emitter_key,
            status: r.status,
            sourceUrl: r.source_url,
            updatedBy: r.updated_by,
            updatedAt: r.updated_at.toISOString(),
            daysToNext: next.length
              ? Math.round((new Date(`${next.sort()[0]}T12:00:00Z`).getTime() - Date.now()) / DAY)
              : null,
            ticket: r.ticket_id
              ? {
                  id: r.ticket_id,
                  number: r.ticket_number,
                  title: r.ticket_title,
                  state: r.ticket_state,
                  tenantId: r.ticket_tenant,
                }
              : null,
          };
        })
        .sort(calendarOrder),
    };
  }

  /** O Super Admin corrige uma data, a situação ou o chamado ligado de uma linha do calendário. */
  async updateCalendar(id: string, b: CalendarPatch, a: Actor) {
    const out = await this.db.tx(async (c) => {
      const [cur] = (
        await c.query<{ code: string }>(
          `SELECT code FROM platform_fiscal_calendar WHERE id = $1 FOR UPDATE`,
          [id],
        )
      ).rows;
      if (!cur) throw new NotFoundException('Linha do calendário não encontrada');
      let ticketId: string | null | undefined;
      if (b.ticketNumber !== undefined) {
        if (b.ticketNumber === null) ticketId = null;
        else {
          const [tk] = (
            await c.query<{ id: string }>(`SELECT id FROM platform_tickets WHERE number = $1`, [
              b.ticketNumber,
            ])
          ).rows;
          if (!tk) throw new UnprocessableEntityException(`Chamado #${b.ticketNumber} não existe`);
          ticketId = tk.id;
        }
      }
      const sets: string[] = [];
      const p: unknown[] = [id];
      const put = (col: string, v: unknown) => {
        p.push(v);
        sets.push(`${col} = $${p.length}`);
      };
      if (b.homologAt !== undefined) put('homolog_at', b.homologAt);
      if (b.productionAt !== undefined) put('production_at', b.productionAt);
      if (b.status !== undefined) put('status', b.status);
      if (ticketId !== undefined) put('ticket_id', ticketId);
      if (!sets.length) return cur;
      await c.query(
        `UPDATE platform_fiscal_calendar SET ${sets.join(', ')}, updated_by = 'admin', updated_at = now()
          WHERE id = $1`,
        p,
      );
      await platformAudit(c, {
        adminId: a.admin.id,
        action: 'fiscal.calendar_updated',
        entity: 'platform_fiscal_calendar',
        entityId: id,
        data: { code: cur.code, ...b },
        ip: a.ip,
      });
      return cur;
    });
    // O emissor lê a data de produção daqui: esquece o que tinha guardado.
    this.plataforma.esquecer();
    return { ok: true, code: out.code };
  }
}

/** E-mail que a tela mostra para quem foi o aviso, sem expor o endereço inteiro. */
export function maskEmail(e: string): string {
  const [user, host] = e.split('@');
  if (!user || !host) return '***';
  return `${user.slice(0, 2)}***@${host}`;
}
