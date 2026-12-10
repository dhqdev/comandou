import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  OnApplicationBootstrap,
  OnModuleDestroy,
  OnModuleInit,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  appCardAcquirer,
  cardBrandCode,
  documentKind,
  explainFiscalError,
  FiscalIssue,
  fromCents,
  IBSCBS_REQUIRED_KEY,
  ibsCbsRequired,
  INTERMEDIARY_CNPJS,
  normalizeDocument,
  PAGBANK_CNPJ,
  paymentLinkRequired,
  type PixKind,
  toCents,
} from '@comandou/shared';
import { randomUUID } from 'node:crypto';
import { AuditService } from '../audit/audit.service';
import { CashService } from '../cash/cash.service';
import type { Ctx } from '../common/context';
import { open, seal } from '../common/secret-box';
import { one, q } from '../common/sql';
import { ENV, Env } from '../config/env';
import { DatabaseService, Tx } from '../database/database.service';
import { OrdersService } from '../orders/orders.service';
import { PrintingService, QR_MARK, VIA_BREAK } from '../printing/printing.service';
import { QueueService, TenantJob } from '../queue/queue.service';
import { RealtimeService } from '../realtime/realtime.service';
import { composeNote, ComposeItem, ComposePayment, Operation, Recipient } from './fiscal-compose';
import {
  EmissorIndisponivel,
  EmissorNaoConfigurado,
  EmissorProprioService,
  type DocOwn,
} from './emissor/emissor.service';
import { lerEventos, lerXml } from './emissor/guarda';
import { danfePdf } from './emissor/danfe';
import { EmissorDaPlataforma } from './emissor/plataforma';
import { CnpjService } from '../cnpj/cnpj.service';
import { MailService } from '../mail/mail.service';
import { ownNoteEmail } from '../mail/templates/emails';
import { siteUrlOf } from '../mail/templates/urls';
import { logoAttachment, STORE_LOGO_CID } from '../store/customer-mail.service';
import { zip } from '../reports/xlsx';
import { FiscalRulesService } from './fiscal-rules.service';
import {
  FiscalKind,
  FocusClient,
  FocusCompanyBody,
  FocusEnvironment,
  FocusResponse,
  FocusUnavailableError,
} from './focus.client';
import { PlanService } from '../plans/plan.service';
import { PlatformDb, platformAudit } from '../platform/platform-db.service';

export { unitPrice } from './fiscal-compose';

export type FiscalStatus =
  | 'draft'
  | 'pending'
  | 'processing'
  | 'authorized'
  | 'rejected'
  | 'error'
  | 'cancelling'
  | 'cancelled'
  | 'discarded';

export type FiscalMode = 'own' | 'managed';

export interface FiscalSettingsInput {
  enabled?: boolean;
  /** own: o restaurante informa o token da Focus; managed: o Comandou cadastra a empresa (revenda). */
  mode?: FiscalMode;
  environment?: FocusEnvironment;
  cnpj?: string | null;
  /** string grava um token novo; null apaga; ausente mantém. Token antigo, vale nos dois ambientes. */
  token?: string | null;
  /** Token próprio da Focus por ambiente (a Focus dá um para homologação e outro para produção). */
  tokenHomolog?: string | null;
  tokenProd?: string | null;
  defaultCfop?: string;
  defaultCode?: string;
  defaultNcm?: string | null;
  /** Obrigatório (true) para mudar para produção. */
  confirmProduction?: boolean;
  nfeEnabled?: boolean;
  nfceNature?: string;
  nfeNature?: string;
  additionalInfo?: string | null;
  autoEmitNfce?: boolean;
  emailCustomer?: boolean;
  /** Imprime o cupom da NFC-e autorizada na impressora do caixa (agente de impressão). */
  printNfce?: boolean;
  /** NFC-e em contingência offline quando a SEFAZ cai (vai para o cadastro na Focus). */
  contingencyOffline?: boolean;
  /** CNPJ da credenciadora da maquininha (null apaga). */
  cardAcquirer?: string | null;
  /** Pix recebido no caixa: estático ou dinâmico. */
  pixKind?: PixKind;
  /** Pedir bandeira e autorização do cartão no caixa. */
  cardDetails?: boolean;
  /** Reforma tributária do Simples (NT 2026.005). */
  ibsCbsRegime?: IbsCbsRegime | null;
  simplesActivity?: SimplesActivity;
  simplesIbsRate?: string | null;
  simplesCbsRate?: string | null;
}

/** Dados cadastrais do emitente (vão para a Focus e ficam no banco, sem segredos). */
export interface FiscalCompany {
  nome: string;
  nomeFantasia?: string | null;
  inscricaoEstadual: string;
  inscricaoMunicipal?: string | null;
  /** 1 Simples Nacional; 2 Simples com excesso de sublimite; 3 Regime normal; 4 MEI. */
  regimeTributario: 1 | 2 | 3 | 4;
  logradouro: string;
  numero: string;
  complemento?: string | null;
  bairro: string;
  municipio: string;
  uf: string;
  cep: string;
  email?: string | null;
  telefone?: string | null;
  /** CPF ou CNPJ do escritório de contabilidade (alguns estados exigem para liberar o XML). */
  contabilidade?: string | null;
  /** Série e próximo número em produção (para continuar a numeração de outro sistema). */
  numeracao?: {
    nfceSerie?: number | null;
    nfceProximo?: number | null;
    nfeSerie?: number | null;
    nfeProximo?: number | null;
  } | null;
}

export interface FiscalCompanyInput {
  cnpj: string;
  company: FiscalCompany;
  /** Certificado A1 (.pfx/.p12) em base64 e a senha. Vão direto para a Focus, nunca para o banco. */
  certificate?: { base64: string; password: string };
  /** CSC da NFC-e (gerado no site da SEFAZ do estado), por ambiente. */
  csc?: {
    homologacao?: { id: string; csc: string };
    producao?: { id: string; csc: string };
  };
}

export interface SettingsRow {
  enabled: boolean;
  mode: FiscalMode;
  focus_company_id: string | null;
  token_homolog_enc: Buffer | null;
  token_prod_enc: Buffer | null;
  company: FiscalCompany | null;
  certificate_valid_until: Date | null;
  csc_homolog_set: boolean;
  csc_prod_set: boolean;
  focus_synced_at: Date | null;
  environment: FocusEnvironment;
  cnpj: string | null;
  token_enc: Buffer | null;
  token_last4: string | null;
  default_cfop: string;
  default_code: string;
  default_ncm: string | null;
  updated_at: Date | null;
  nfe_enabled: boolean;
  nfce_nature: string;
  nfe_nature: string;
  additional_info: string | null;
  auto_emit_nfce: boolean;
  print_nfce: boolean;
  contingency_offline: boolean;
  email_customer: boolean;
  received_version: string;
  received_synced_at: Date | null;
  /** Por onde as próximas notas saem (só o Super Admin troca). */
  provider_nfce: FiscalProvider;
  provider_nfe: FiscalProvider;
  /** Emissor próprio: município (IBGE) e o que já foi enviado (sem abrir nada cifrado). */
  ibge_code: string | null;
  own_cert_set: boolean;
  own_cert_valid_until: Date | null;
  own_cert_subject: string | null;
  own_csc_homolog_set: boolean;
  own_csc_prod_set: boolean;
  own_paused_until: Date | null;
  /** Série das notas do emissor do Comandou (o Super Admin dá na troca). */
  own_series: number;
  /** CNPJ da credenciadora da maquininha (vai no grupo do cartão da nota). */
  card_acquirer: string | null;
  /** Pix recebido no caixa: estático (chave ou QR fixo) ou dinâmico (QR a cada venda). */
  pix_kind: PixKind;
  /** Pedir bandeira e autorização do cartão no caixa (fora dos estados que já exigem). */
  card_details: boolean;
  /** NT 2026.005: tpRegimeIBSCBS, cAtivSN e as alíquotas do Simples (gTribSN). */
  ibscbs_regime: IbsCbsRegime | null;
  simples_activity: SimplesActivity;
  simples_ibs_rate: string | null;
  simples_cbs_rate: string | null;
}

/** tpRegimeIBSCBS (vazio = o caso comum). */
export type IbsCbsRegime = '1' | '2' | '3' | '4';
/** cAtivSN: a atividade do Simples em cada item. */
export type SimplesActivity = '01' | '02' | '03' | '04' | '90';

/** Por onde a nota sai: Focus NFe ou o emissor próprio do Comandou (direto na SEFAZ). */
export type FiscalProvider = 'focus' | 'comandou';

/** Do que a nota trata: um pedido, ou a comanda inteira (todos os pedidos não cancelados). */
interface Scope {
  orderId: string;
  tabId: string | null;
}

interface DocRow {
  id: string;
  order_id: string;
  tab_id: string | null;
  kind: FiscalKind;
  ref: string;
  environment: FocusEnvironment;
  status: FiscalStatus;
  attempts: number;
  request_payload: Record<string, unknown>;
  cancel_reason: string | null;
  recipient: Recipient | null;
  operation: Operation | null;
  customer_id: string | null;
  number: string | null;
  contingency: boolean;
  contingency_settled_at: Date | null;
  provider_status: string | null;
  provider: FiscalProvider;
  access_key: string | null;
  series: string | null;
  protocol: string | null;
  sefaz_status: string | null;
  issued_at: Date | null;
}

const SETTINGS_COLS = `enabled, environment, cnpj, token_enc, token_last4, default_cfop, default_code,
  default_ncm, updated_at, mode, focus_company_id, token_homolog_enc, token_prod_enc, company,
  certificate_valid_until, csc_homolog_set, csc_prod_set, focus_synced_at, nfe_enabled, nfce_nature,
  nfe_nature, additional_info, auto_emit_nfce, print_nfce, email_customer, received_version::text, received_synced_at, contingency_offline,
  provider_nfce, provider_nfe, ibge_code, own_cert_set, own_cert_valid_until, own_cert_subject,
  own_csc_homolog_set, own_csc_prod_set, own_paused_until, own_series, card_acquirer, pix_kind,
  card_details, ibscbs_regime, simples_activity, simples_ibs_rate::text, simples_cbs_rate::text`;

const DOC_COLS = `id, order_id, tab_id, kind, ref, environment, status, attempts, request_payload, cancel_reason,
  recipient, operation, customer_id, number, contingency, contingency_settled_at, provider_status,
  provider, access_key, series, protocol, sefaz_status, issued_at`;

/** O regime do IBS/CBS tem de combinar com o regime da empresa (tabela da NT 2026.005). */
function checkIbsCbsRegime(regime: unknown, tp: IbsCbsRegime | null) {
  const crt = Number(regime ?? 0);
  if (tp === '1' && crt === 3)
    throw new UnprocessableEntityException(
      'O regime regular do IBS/CBS escolhido pelo Simples não vale para empresa do regime normal',
    );
  if (tp && tp !== '1' && [1, 2].includes(crt))
    throw new UnprocessableEntityException(
      'A opção pendente pelo Simples só vale para empresa do regime normal',
    );
}

/** Hoje (AAAA-MM-DD) no horário de Brasília. */
const todaySaoPaulo = () =>
  new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });

/** Alíquota do banco ("3.9500") como a tela mostra ("3.95"); null fica null. */
const rateText = (v: string | null | undefined) =>
  v === null || v === undefined ? null : String(Number(v));

/** Endereço do XML de uma nota do emissor próprio (no próprio Comandou, com a sessão da equipe). */
function ownXmlUrl(id: string, event?: { type: string; sequence: number }) {
  const q = event ? `?evento=${event.type}&seq=${event.sequence}` : '';
  return `/api/v1/fiscal/documents/${id}/xml${q}`;
}

/** Contexto do valor cifrado: um token não decifra se for trocado de ambiente ou de restaurante. */
const tokenContext = (tenantId: string, kind: 'own' | FocusEnvironment) =>
  kind === 'own' ? `focus:${tenantId}` : `focus-${kind}:${tenantId}`;

/**
 * Token cifrado para o ambiente e o contexto que o abre. Os dois modos guardam um token por
 * ambiente; no modo próprio, o token antigo (um só) continua valendo quando falta o do ambiente.
 */
function sealedToken(s: SettingsRow, e: FocusEnvironment) {
  const byEnv = e === 'producao' ? s.token_prod_enc : s.token_homolog_enc;
  if (byEnv) return { sealed: byEnv, kind: e } as const;
  if (s.mode === 'own' && s.token_enc) return { sealed: s.token_enc, kind: 'own' } as const;
  return null;
}

/** Tem token para emitir neste ambiente, no modo atual? */
function hasTokenFor(s: SettingsRow | undefined, e: FocusEnvironment) {
  return !!s && !!sealedToken(s, e);
}

const DOC_SELECT = `
  SELECT d.id, d.order_id AS "orderId", o.number AS "orderNumber", o.channel AS "orderChannel",
         d.tab_id AS "tabId", (SELECT t.number FROM tabs t WHERE t.id = d.tab_id) AS "tabNumber",
         d.kind, d.ref, d.environment, d.provider,
         d.status, d.attempts, d.total::text, d.sefaz_status AS "sefazStatus", d.sefaz_message AS "sefazMessage",
         d.access_key AS "accessKey", d.number, d.series, d.xml_path AS "xmlPath", d.danfe_path AS "danfePath",
         d.qrcode_url AS "qrcodeUrl", d.cancel_reason AS "cancelReason", d.last_error AS "lastError",
         d.issues, d.recipient, d.customer_id AS "customerId", d.protocol,
         coalesce(d.recipient->>'name', o.customer_name) AS "recipientName",
         d.created_at AS "createdAt", d.updated_at AS "updatedAt", d.authorized_at AS "authorizedAt",
         d.cancelled_at AS "cancelledAt", d.discarded_at AS "discardedAt", d.discard_reason AS "discardReason",
         d.contingency, d.contingency_settled_at AS "contingencySettledAt",
         d.returns_document_id AS "returnsDocumentId",
         (SELECT r.id FROM fiscal_documents r WHERE r.returns_document_id = d.id
             AND r.status <> 'discarded' ORDER BY r.created_at DESC LIMIT 1) AS "returnDocumentId"
    FROM fiscal_documents d JOIN orders o ON o.id = d.order_id`;

/** Estados "vivos": a venda já tem nota (ou rascunho) e não recebe outra. */
export const LIVE_STATUSES: FiscalStatus[] = [
  'draft',
  'pending',
  'processing',
  'authorized',
  'cancelling',
];
/** Estados em que a nota ainda pode ser corrigida e reemitida. */
const EDITABLE: FiscalStatus[] = ['draft', 'rejected', 'error'];
const EMIT_JOB = 'fiscal.emit';
const CHECK_JOB = 'fiscal.check';
/** Teto de notas por exportação de XML (um mês movimentado de NFC-e cabe com folga). */
const XML_EXPORT_MAX = 3000;
/** Consultas de uma nota "em processamento": 2s, 4s, 8s... (~8 min no total). */
const CHECK_ATTEMPTS = 8;
/**
 * NFC-e autorizada em contingência offline: consulta até a SEFAZ receber. Começa em 1 minuto e
 * dobra a cada tentativa (2s, 4s, 8s...): 16 tentativas cobrem cerca de 18 horas, dentro do prazo
 * de 24 horas que a SEFAZ dá para transmitir.
 */
const CONTINGENCY_JOB = 'fiscal.contingency';
const CONTINGENCY_ATTEMPTS = 16;

/** O que pode vir no pedido de NFC-e pelo caixa (CPF na nota). */
export interface NfceRequest {
  cpf?: string | null;
  cnpj?: string | null;
  name?: string | null;
}

/** Edição de uma nota em rascunho, rejeitada ou com erro. */
export interface DocumentPatch {
  recipient?: Recipient | null;
  customerId?: string | null;
  operation?: Partial<Omit<Operation, 'lines'>>;
}

/**
 * Notas fiscais pela Focus NFe: NFC-e (modelo 65, cupom do consumidor) e NF-e (modelo 55, nota de
 * produto com destinatário identificado).
 *
 * O Postgres é a fonte da verdade: a requisição grava o documento com o conteúdo congelado e só
 * depois enfileira "fiscal.emit" com {tenantId, documentId}. O consumidor relê tudo do banco dentro
 * do tenant (RLS) antes de chamar a Focus. A referência enviada é fixa por documento ("pm-<id>"):
 * repetir o envio nunca gera duas notas, e reemitir uma nota rejeitada usa a mesma referência (a
 * Focus reaproveita o número). Problemas que dá para ver antes (item sem padrão fiscal, delivery
 * sem CPF) deixam a nota em "erro" com a explicação, sem gastar uma chamada na SEFAZ.
 */
@Injectable()
export class FiscalService implements OnModuleInit, OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger('Fiscal');
  private sweepTimer?: NodeJS.Timeout;
  private sweeping = false;

  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly db: DatabaseService,
    private readonly queue: QueueService,
    private readonly focus: FocusClient,
    private readonly audit: AuditService,
    private readonly realtime: RealtimeService,
    private readonly orders: OrdersService,
    private readonly plans: PlanService,
    private readonly rules: FiscalRulesService,
    private readonly cash: CashService,
    private readonly printing: PrintingService,
    private readonly platformDb: PlatformDb,
    private readonly emissor: EmissorProprioService,
    private readonly mail: MailService,
    private readonly plataforma: EmissorDaPlataforma,
    private readonly cnpjs: CnpjService,
  ) {}

  onModuleInit() {
    this.cash.onOrderPaid((ctx, orderId) => this.autoEmit(ctx, orderId));
    this.orders.onDispatched((ctx, orderId) => this.autoEmit(ctx, orderId));
    this.orders.onTabClosed((ctx, tabId) => this.autoEmitTab(ctx, tabId));
    this.queue.register(EMIT_JOB, (d, attempt, final) => this.runEmit(d, attempt, final));
    this.queue.register(CHECK_JOB, (d, attempt, final) => this.runCheck(d, attempt, final));
    this.queue.register(CONTINGENCY_JOB, (d, attempt, final) =>
      this.runContingency(d, attempt, final),
    );
  }

  onApplicationBootstrap() {
    const s = this.env.FISCAL_SWEEP_INTERVAL_SECONDS;
    if (!s) return;
    this.sweepTimer = setInterval(() => void this.sweepStuckSafely(), s * 1000);
    this.sweepTimer.unref();
  }

  onModuleDestroy() {
    clearInterval(this.sweepTimer);
  }

  // ------------------------------------------------------------------ notas paradas

  /**
   * Restaurantes com nota parada há mais de 15 minutos em "pendente", "processando" ou
   * "cancelando" (o trabalho da fila se perdeu ou esgotou as tentativas). Banco central e bancos
   * próprios; banco ainda sem a migração 0102 (versão anterior) só fica de fora.
   */
  private async tenantsWithStuckNotes(): Promise<string[]> {
    if (!this.platformDb.enabled) return [];
    const sql = `SELECT DISTINCT tenant_id FROM fiscal_documents
                  WHERE status IN ('pending','processing','cancelling')
                    AND updated_at < now() - interval '15 minutes'`;
    // Emissor próprio: contingência ainda não transmitida e chaves "a conferir" (migração 0168).
    const own = `SELECT DISTINCT tenant_id FROM fiscal_documents
                  WHERE provider = 'comandou' AND status = 'authorized' AND contingency
                    AND contingency_settled_at IS NULL AND updated_at < now() - interval '30 minutes'
                 UNION
                 SELECT DISTINCT tenant_id FROM fiscal_key_checks
                  WHERE resolved_at IS NULL AND attempts < 200
                    AND (checked_at IS NULL OR checked_at < now() - interval '10 minutes')`;
    const ids = new Set<string>();
    for (const text of [sql, own]) {
      const central = await this.platformDb.query<{ tenant_id: string }>(text).catch(() => []);
      for (const r of central) ids.add(r.tenant_id);
      for (const d of await this.platformDb.eachDedicated<{ tenant_id: string }>(text))
        for (const r of d.rows) ids.add(r.tenant_id);
    }
    return [...ids];
  }

  /**
   * Reenfileira as notas paradas de um restaurante (até 50 por vez). Seguro mesmo se o trabalho
   * original ainda existir: a referência na Focus é fixa (reenviar nunca emite duas notas) e quem
   * grava confere a situação antes. O id do trabalho muda só a cada rodada, então duas réplicas na
   * mesma rodada não duplicam o trabalho no Redis.
   */
  async sweepStuckTenant(tenantId: string) {
    const docs = await this.db.withTenant({ tenantId }, (tx) =>
      q<{ id: string; status: FiscalStatus }>(
        tx,
        `SELECT id, status FROM fiscal_documents
          WHERE status IN ('pending','processing','cancelling')
            AND updated_at < now() - interval '15 minutes'
          ORDER BY updated_at LIMIT 50`,
      ),
    );
    const round = Math.floor(
      Date.now() / (Math.max(60, this.env.FISCAL_SWEEP_INTERVAL_SECONDS || 300) * 1000),
    );
    for (const d of docs) {
      const job = d.status === 'pending' ? EMIT_JOB : CHECK_JOB;
      try {
        await this.queue.add(
          job,
          { tenantId, documentId: d.id },
          {
            jobId: `${job}-${d.id}-sweep${round}`,
            attempts: job === CHECK_JOB ? CHECK_ATTEMPTS : 5,
            delayMs: 0,
          },
        );
      } catch (err) {
        this.logger.warn(
          `varredura fiscal: falha ao enfileirar ${d.id}: ${(err as Error).message}`,
        );
      }
    }
    // Emissor próprio: NFC-e em contingência que a fila perdeu (uma tentativa por rodada; a falha
    // grava o motivo e empurra a próxima rodada) e as chaves "a conferir".
    const offline = await this.db.withTenant({ tenantId }, (tx) =>
      q<{ id: string }>(
        tx,
        `SELECT id FROM fiscal_documents
          WHERE provider = 'comandou' AND status = 'authorized' AND contingency
            AND contingency_settled_at IS NULL AND updated_at < now() - interval '30 minutes'
          ORDER BY updated_at LIMIT 50`,
      ),
    );
    for (const d of offline)
      await this.queue
        .add(
          CONTINGENCY_JOB,
          { tenantId, documentId: d.id },
          { jobId: `${CONTINGENCY_JOB}-${d.id}-sweep${round}`, attempts: 1, delayMs: 0 },
        )
        .catch((err: Error) => this.logger.warn(`varredura fiscal: ${err.message}`));
    await this.emissor
      .conferirChaves(tenantId)
      .catch((err: Error) => this.logger.warn(`chaves a conferir: ${err.message}`));
    return docs.length + offline.length;
  }

  async sweepStuck() {
    if (this.sweeping) return;
    this.sweeping = true;
    try {
      for (const t of await this.tenantsWithStuckNotes())
        await this.sweepStuckTenant(t).catch((e) =>
          this.logger.warn(`notas paradas de ${t}: ${(e as Error).message}`),
        );
    } finally {
      this.sweeping = false;
    }
  }

  private async sweepStuckSafely() {
    try {
      await this.sweepStuck();
    } catch (e) {
      this.logger.warn(`varredura das notas paradas: ${(e as Error).message}`);
    }
  }

  // ------------------------------------------------------------------ configuração
  async settingsRow(tx: Tx) {
    return one<SettingsRow>(tx, `SELECT ${SETTINGS_COLS} FROM tenant_fiscal_settings`);
  }

  /** A configuração como a tela vê (nada cifrado, nenhum segredo). */
  async presentRow(tx: Tx) {
    return this.present(
      await this.settingsRow(tx),
      await this.focus.hasMaster(),
      (await this.plataforma.config()).enabled,
      await this.ibsCbsFrom(),
    );
  }

  private present(
    s: SettingsRow | undefined,
    managedAvailable: boolean,
    ownAvailable: boolean,
    ibsCbsFrom: string | null,
  ) {
    const environment = s?.environment ?? 'homologacao';
    const regime = s?.company?.regimeTributario ?? null;
    return {
      enabled: s?.enabled ?? false,
      mode: s?.mode ?? 'own',
      /** O servidor tem o token master da Focus (cadastro guiado da empresa disponível)? */
      managedAvailable,
      company: s?.company ?? null,
      focusRegistered: !!s?.focus_company_id,
      hasHomologToken: !!s && hasTokenFor(s, 'homologacao'),
      hasProdToken: !!s && hasTokenFor(s, 'producao'),
      cscHomolog: s?.csc_homolog_set ?? false,
      cscProd: s?.csc_prod_set ?? false,
      certificateValidUntil: s?.certificate_valid_until ?? null,
      focusSyncedAt: s?.focus_synced_at ?? null,
      environment: s?.environment ?? 'homologacao',
      cnpj: s?.cnpj ?? null,
      hasToken: !!s?.token_enc,
      tokenLast4: s?.token_last4 ?? null,
      defaultCfop: s?.default_cfop ?? '5102',
      defaultCode: s?.default_code ?? '102',
      defaultNcm: s?.default_ncm ?? null,
      updatedAt: s?.updated_at ?? null,
      nfeEnabled: s?.nfe_enabled ?? false,
      nfceNature: s?.nfce_nature ?? 'VENDA AO CONSUMIDOR',
      nfeNature: s?.nfe_nature ?? 'VENDA DE MERCADORIA',
      additionalInfo: s?.additional_info ?? null,
      autoEmitNfce: s?.auto_emit_nfce ?? false,
      emailCustomer: s?.email_customer ?? false,
      printNfce: s?.print_nfce ?? true,
      contingencyOffline: s?.contingency_offline ?? true,
      /** Pagamento na nota: maquininha, Pix do caixa e os dados do cartão no caixa. */
      cardAcquirer: s?.card_acquirer ?? null,
      pixKind: s?.pix_kind ?? 'dynamic',
      cardDetails: s?.card_details ?? false,
      /** Reforma tributária do Simples (NT 2026.005). */
      ibsCbsRegime: s?.ibscbs_regime ?? null,
      simplesActivity: s?.simples_activity ?? '01',
      simplesIbsRate: rateText(s?.simples_ibs_rate),
      simplesCbsRate: rateText(s?.simples_cbs_rate),
      /** O estado do restaurante exige os dados do cartão na NFC-e (vinculação do pagamento). */
      paymentLink: paymentLinkRequired(s?.company?.uf),
      regime,
      /**
       * IBS/CBS no regime normal: a data em que a SEFAZ passa a recusar em produção (do calendário
       * fiscal; null = sem data) e se já é obrigatório agora (homologação sempre).
       */
      ibsCbs: {
        from: ibsCbsFrom,
        required: ibsCbsRequired(regime, environment, ibsCbsFrom, todaySaoPaulo()),
      },
      receivedSyncedAt: s?.received_synced_at ?? null,
      /** O servidor tem a chave que cifra o token? Sem ela não dá para salvar token. */
      keyConfigured: !!this.env.INTEGRATIONS_KEY,
      /** Por onde as próximas notas saem (só o Super Admin troca). */
      provider: { nfce: s?.provider_nfce ?? 'focus', nfe: s?.provider_nfe ?? 'focus' },
      /** Emissor do Comandou: o que já foi enviado e o que falta (nunca o conteúdo). */
      own: {
        /** O Super Admin ligou o emissor do Comandou (a aba aparece para deixar tudo pronto). */
        available: ownAvailable,
        series: s?.own_series ?? 2,
        ibgeCode: s?.ibge_code ?? null,
        certificate: !!s?.own_cert_set,
        certificateValidUntil: s?.own_cert_valid_until ?? null,
        certificateSubject: s?.own_cert_subject ?? null,
        cscHomolog: !!s?.own_csc_homolog_set,
        cscProd: !!s?.own_csc_prod_set,
        pausedUntil: s?.own_paused_until ?? null,
        missing: this.emissor.pendencias(s ?? null),
        missingItems: this.emissor.pendenciasComLugar(s ?? null),
        simulated: this.emissor.simulada,
      },
    };
  }

  getSettings(ctx: Ctx) {
    return this.db.withTenant(ctx, async (tx) => this.presentRow(tx));
  }

  /**
   * Reforma tributária (NT 2026.005) e o IBS/CBS do regime normal, como a tela de Padrões fiscais
   * mostra: o dono e o contador (`fiscal:rules`) veem e mudam só isto, nada de token ou certificado.
   */
  async taxReform(ctx: Ctx) {
    const from = await this.ibsCbsFrom();
    return this.db.withTenant(ctx, async (tx) => {
      const s = await this.settingsRow(tx);
      const regime = s?.company?.regimeTributario ?? null;
      const environment = s?.environment ?? 'homologacao';
      return {
        regime,
        ibsCbsRegime: s?.ibscbs_regime ?? null,
        simplesActivity: s?.simples_activity ?? '01',
        simplesIbsRate: rateText(s?.simples_ibs_rate),
        simplesCbsRate: rateText(s?.simples_cbs_rate),
        ibsCbs: { from, required: ibsCbsRequired(regime, environment, from, todaySaoPaulo()) },
      };
    });
  }

  async saveTaxReform(
    ctx: Ctx,
    b: Pick<
      FiscalSettingsInput,
      'ibsCbsRegime' | 'simplesActivity' | 'simplesIbsRate' | 'simplesCbsRate'
    >,
  ) {
    await this.db.withTenant(ctx, async (tx) => {
      const cur = await this.settingsRow(tx);
      if (!cur?.company?.regimeTributario)
        throw new ConflictException(
          'Cadastre a empresa em Fiscal › Configuração antes (o regime tributário vem de lá)',
        );
      const next = {
        ibsCbsRegime: b.ibsCbsRegime !== undefined ? b.ibsCbsRegime : cur.ibscbs_regime,
        simplesActivity: b.simplesActivity ?? cur.simples_activity,
        simplesIbsRate: b.simplesIbsRate !== undefined ? b.simplesIbsRate : cur.simples_ibs_rate,
        simplesCbsRate: b.simplesCbsRate !== undefined ? b.simplesCbsRate : cur.simples_cbs_rate,
      };
      checkIbsCbsRegime(cur.company.regimeTributario, next.ibsCbsRegime);
      await tx.$client.query(
        `UPDATE tenant_fiscal_settings
            SET ibscbs_regime = $1, simples_activity = $2, simples_ibs_rate = $3,
                simples_cbs_rate = $4, updated_by = $5, updated_at = now()`,
        [
          next.ibsCbsRegime,
          next.simplesActivity,
          next.simplesIbsRate,
          next.simplesCbsRate,
          ctx.userId,
        ],
      );
      await this.audit.record(tx, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'fiscal.tax_reform_updated',
        entity: 'tenant_fiscal_settings',
        entityId: ctx.tenantId,
        data: next,
        ip: ctx.ip,
      });
    });
    return this.taxReform(ctx);
  }

  async saveSettings(ctx: Ctx, b: FiscalSettingsInput) {
    const plat = await this.plataforma.config();
    let firstTime = false;
    const r = await this.db.withTenant(ctx, async (tx) => {
      const ins = await tx.$client.query(
        `INSERT INTO tenant_fiscal_settings (tenant_id) VALUES ($1) ON CONFLICT (tenant_id) DO NOTHING
         RETURNING tenant_id`,
        [ctx.tenantId],
      );
      // Restaurante configurando a nota pela primeira vez: vale o emissor padrão da plataforma
      // (o Super Admin grava logo depois; quem já emitia nunca muda por aqui).
      firstTime = !!ins.rowCount;
      const startsOwn = firstTime && plat.enabled && plat.defaultProvider === 'comandou';
      const cur = (await one<SettingsRow>(
        tx,
        `SELECT ${SETTINGS_COLS} FROM tenant_fiscal_settings FOR UPDATE`,
      ))!;
      if (b.environment === 'producao' && cur.environment !== 'producao') {
        if (ctx.user.role !== 'owner')
          throw new ForbiddenException('Só o dono do restaurante muda a emissão para produção');
        if (b.confirmProduction !== true)
          throw new UnprocessableEntityException(
            'Confirme a mudança para produção: as notas passam a ter valor fiscal',
          );
      }
      const mode = b.mode ?? cur.mode;
      if (mode === 'managed' && cur.mode !== 'managed' && !(await this.focus.hasMaster()))
        throw new UnprocessableEntityException(
          'O cadastro guiado da Focus NFe não está disponível neste servidor',
        );
      let tokenEnc = cur.token_enc;
      let last4 = cur.token_last4;
      if (b.token !== undefined) {
        if (b.token === null) {
          tokenEnc = null;
          last4 = null;
        } else {
          if (!this.env.INTEGRATIONS_KEY)
            throw new UnprocessableEntityException(
              'Servidor sem INTEGRATIONS_KEY: não é possível guardar o token com segurança',
            );
          tokenEnc = seal(this.env.INTEGRATIONS_KEY, b.token, tokenContext(ctx.tenantId, 'own'));
          last4 = b.token.slice(-4);
        }
      }
      // Tokens por ambiente (modo próprio): string grava, null apaga, ausente mantém.
      const envToken = (v: string | null | undefined, e: FocusEnvironment, cur: Buffer | null) => {
        if (v === undefined) return cur;
        if (v === null) return null;
        if (!this.env.INTEGRATIONS_KEY)
          throw new UnprocessableEntityException(
            'Servidor sem INTEGRATIONS_KEY: não é possível guardar o token com segurança',
          );
        return seal(this.env.INTEGRATIONS_KEY, v, tokenContext(ctx.tenantId, e));
      };
      const homologEnc = envToken(b.tokenHomolog, 'homologacao', cur.token_homolog_enc);
      const prodEnc = envToken(b.tokenProd, 'producao', cur.token_prod_enc);
      const next = {
        enabled: b.enabled ?? cur.enabled,
        environment: b.environment ?? cur.environment,
        cnpj: b.cnpj !== undefined ? b.cnpj : cur.cnpj,
        defaultCfop: b.defaultCfop ?? cur.default_cfop,
        defaultCode: b.defaultCode ?? cur.default_code,
        defaultNcm: b.defaultNcm !== undefined ? b.defaultNcm : cur.default_ncm,
        nfeEnabled: b.nfeEnabled ?? cur.nfe_enabled,
        nfceNature: b.nfceNature ?? cur.nfce_nature,
        nfeNature: b.nfeNature ?? cur.nfe_nature,
        additionalInfo: b.additionalInfo !== undefined ? b.additionalInfo : cur.additional_info,
        autoEmitNfce: b.autoEmitNfce ?? cur.auto_emit_nfce,
        emailCustomer: b.emailCustomer ?? cur.email_customer,
        printNfce: b.printNfce ?? cur.print_nfce,
        contingencyOffline: b.contingencyOffline ?? cur.contingency_offline,
        cardAcquirer: b.cardAcquirer !== undefined ? b.cardAcquirer : cur.card_acquirer,
        pixKind: b.pixKind ?? cur.pix_kind,
        cardDetails: b.cardDetails ?? cur.card_details,
        ibsCbsRegime: b.ibsCbsRegime !== undefined ? b.ibsCbsRegime : cur.ibscbs_regime,
        simplesActivity: b.simplesActivity ?? cur.simples_activity,
        simplesIbsRate: b.simplesIbsRate !== undefined ? b.simplesIbsRate : cur.simples_ibs_rate,
        simplesCbsRate: b.simplesCbsRate !== undefined ? b.simplesCbsRate : cur.simples_cbs_rate,
      };
      checkIbsCbsRegime(cur.company?.regimeTributario, next.ibsCbsRegime);
      const probe = {
        ...cur,
        mode,
        token_enc: tokenEnc,
        token_homolog_enc: homologEnc,
        token_prod_enc: prodEnc,
      };
      if (next.enabled && !next.cnpj)
        throw new UnprocessableEntityException('Para ativar a emissão, informe o CNPJ');
      // O que vale para ligar depende de por onde cada nota sai: Focus pede o token, o emissor
      // do Comandou pede o que está em Fiscal › Configuração › Emissor do Comandou.
      const viaNfce = startsOwn ? 'comandou' : cur.provider_nfce;
      const viaNfe = startsOwn ? 'comandou' : cur.provider_nfe;
      const focusUsed = viaNfce === 'focus' || (next.nfeEnabled && viaNfe === 'focus');
      const ownUsed = viaNfce === 'comandou' || (next.nfeEnabled && viaNfe === 'comandou');
      if (next.enabled && ownUsed) {
        const falta = this.emissor.pendencias({ ...cur, cnpj: next.cnpj });
        if (falta.length)
          throw new UnprocessableEntityException(
            `Para ativar a emissão pelo emissor do Comandou falta ${falta.join(', ')}`,
          );
      }
      if (next.enabled && focusUsed && !hasTokenFor(probe, next.environment))
        throw new UnprocessableEntityException(
          mode === 'managed'
            ? `Cadastre a empresa na Focus NFe antes de ativar (${next.environment === 'producao' ? 'produção' : 'homologação'} sem token)`
            : `Para ativar a emissão, informe o token de ${next.environment === 'producao' ? 'produção' : 'homologação'} da Focus NFe`,
        );
      if (
        next.enabled &&
        viaNfce === 'focus' &&
        mode === 'managed' &&
        !(next.environment === 'producao' ? cur.csc_prod_set : cur.csc_homolog_set)
      )
        throw new UnprocessableEntityException(
          `Informe o CSC de ${next.environment === 'producao' ? 'produção' : 'homologação'} da NFC-e antes de ativar`,
        );
      await tx.$client.query(
        `UPDATE tenant_fiscal_settings
            SET enabled=$1, environment=$2, cnpj=$3, token_enc=$4, token_last4=$5, default_cfop=$6,
                default_code=$7, default_ncm=$8, updated_by=$9, mode=$10, nfe_enabled=$11,
                nfce_nature=$12, nfe_nature=$13, additional_info=$14, auto_emit_nfce=$15,
                email_customer=$16, token_homolog_enc=$17, token_prod_enc=$18, print_nfce=$19,
                contingency_offline=$20, card_acquirer=$21, pix_kind=$22, card_details=$23,
                ibscbs_regime=$24, simples_activity=$25, simples_ibs_rate=$26,
                simples_cbs_rate=$27, updated_at=now()`,
        [
          next.enabled,
          next.environment,
          next.cnpj,
          tokenEnc,
          last4,
          next.defaultCfop,
          next.defaultCode,
          next.defaultNcm,
          ctx.userId,
          mode,
          next.nfeEnabled,
          next.nfceNature,
          next.nfeNature,
          next.additionalInfo,
          next.autoEmitNfce,
          next.emailCustomer,
          homologEnc,
          prodEnc,
          next.printNfce,
          next.contingencyOffline,
          next.cardAcquirer,
          next.pixKind,
          next.cardDetails,
          next.ibsCbsRegime,
          next.simplesActivity,
          next.simplesIbsRate,
          next.simplesCbsRate,
        ],
      );
      // Nunca registrar o token na auditoria: só se ele mudou.
      await this.audit.record(tx, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'fiscal.settings_updated',
        entity: 'tenant_fiscal_settings',
        entityId: ctx.tenantId,
        data: {
          ...next,
          mode,
          tokenChanged:
            b.token !== undefined || b.tokenHomolog !== undefined || b.tokenProd !== undefined,
        },
        ip: ctx.ip,
      });
      return this.presentRow(tx);
    });
    if (firstTime && plat.enabled && plat.defaultProvider === 'comandou') {
      await this.startOnOwnEmitter(ctx, plat.series);
      return this.getSettings(ctx);
    }
    return r;
  }

  /**
   * Restaurante novo com o emissor do Comandou como padrão da plataforma: o papel do painel
   * (o único que o gatilho deixa mudar o provedor) passa as duas notas para o Comandou, na série
   * da plataforma, e grava no histórico do painel. Só se ainda não há nenhuma nota.
   */
  private async startOnOwnEmitter(ctx: Ctx, series: number) {
    if (!this.platformDb.enabled) return;
    try {
      const h = await this.platformDb.tenantDb(ctx.tenantId);
      await h.tx(async (c) => {
        const u = await c.query(
          `UPDATE tenant_fiscal_settings
              SET provider_nfce = 'comandou', provider_nfe = 'comandou', own_series = $2
            WHERE tenant_id = $1 AND provider_nfce = 'focus' AND provider_nfe = 'focus'
              AND NOT EXISTS (SELECT 1 FROM fiscal_documents WHERE tenant_id = $1)`,
          [ctx.tenantId, series],
        );
        if (!u.rowCount) return;
        await this.platformDb.tx((pc) =>
          platformAudit(pc, {
            tenantId: ctx.tenantId,
            action: 'fiscal_emitter.default_applied',
            entity: 'tenant',
            entityId: ctx.tenantId,
            data: { provider: 'comandou', series, by: ctx.userId },
            ip: ctx.ip,
          }),
        );
      });
    } catch (err) {
      // Sem o papel do painel o restaurante segue na Focus (o padrão de sempre).
      this.logger.warn(`emissor padrão não aplicado: ${(err as Error).message}`);
    }
  }

  // ------------------------------------------------------------------ empresa na Focus (revenda)
  private async assertManaged() {
    if (!(await this.focus.hasMaster()))
      throw new UnprocessableEntityException(
        'O cadastro guiado da Focus NFe não está disponível neste servidor',
      );
  }

  private focusError(b: FocusCompanyBody, http: number) {
    const msg = [b.mensagem, ...(b.erros ?? []).map((e) => e.mensagem)].filter(Boolean).join('; ');
    return msg || `A Focus NFe respondeu ${http}`;
  }

  /** Busca razão social e endereço pelo CNPJ (consulta pública da Focus) para preencher o cadastro. */
  /**
   * Dados da empresa pelo CNPJ para o cadastro da nota (0.381): pelo CNPJá (com a inscrição
   * estadual, o telefone, o e-mail e o código IBGE); se o CNPJá não responder, pela Focus (só com
   * o Token Master). 404 se a Receita não conhece o CNPJ.
   */
  async lookupCnpj(cnpj: string): Promise<
    Partial<FiscalCompany> & {
      simples: boolean | null;
      ibge?: string | null;
      situacao?: string | null;
      ativa?: boolean;
    }
  > {
    try {
      const r = await this.cnpjs.lookup(cnpj, 'restaurante');
      return {
        nome: r.razaoSocial,
        nomeFantasia: r.nomeFantasia,
        inscricaoEstadual: r.inscricaoEstadual ?? undefined,
        logradouro: r.endereco.logradouro,
        numero: r.endereco.numero,
        complemento: r.endereco.complemento,
        bairro: r.endereco.bairro,
        municipio: r.endereco.municipio,
        uf: r.endereco.uf,
        cep: r.endereco.cep,
        email: r.email,
        telefone: r.telefone,
        regimeTributario: r.regimeTributario,
        simples: r.simples,
        ibge: r.endereco.ibge,
        situacao: r.situacao,
        ativa: r.ativa,
      };
    } catch (e) {
      // A Receita não conhece o CNPJ: a resposta é essa. Fora do ar (ou o CNPJá recusou): a
      // Focus tenta, se o Comandou tem o Token Master.
      if (e instanceof NotFoundException || !(await this.focus.hasMaster())) throw e;
    }
    await this.assertManaged();
    let r: { http: number; body: FocusCompanyBody };
    try {
      r = await this.focus.lookupCnpj(cnpj);
    } catch (err) {
      throw new ServiceUnavailableException((err as Error).message);
    }
    if (r.http === 404) throw new NotFoundException('CNPJ não encontrado na Receita');
    if (r.http >= 400) throw new UnprocessableEntityException(this.focusError(r.body, r.http));
    const e = r.body.endereco ?? {};
    const street = [e.tipo_logradouro, e.logradouro].filter(Boolean).join(' ');
    return {
      nome: r.body.razao_social ?? '',
      logradouro: street,
      numero: e.numero ?? '',
      complemento: e.complemento ?? null,
      bairro: e.bairro ?? '',
      municipio: e.nome_municipio ?? '',
      uf: e.uf ?? '',
      cep: (e.cep ?? '').replace(/\D/g, ''),
      regimeTributario: r.body.optante_mei ? 4 : r.body.optante_simples_nacional ? 1 : 3,
      simples: r.body.optante_simples_nacional ?? null,
    };
  }

  /**
   * Cadastra (ou atualiza) a empresa do restaurante na Focus NFe com o token master do Comandou
   * e guarda, cifrados, os tokens de homologação e de produção que a Focus devolve. O certificado
   * A1, a senha e o CSC passam direto para a Focus: nada disso fica no banco.
   */
  async saveCompany(ctx: Ctx, b: FiscalCompanyInput) {
    await this.assertManaged();
    if (!this.env.INTEGRATIONS_KEY)
      throw new UnprocessableEntityException(
        'Servidor sem INTEGRATIONS_KEY: não é possível guardar os tokens com segurança',
      );
    const key = this.env.INTEGRATIONS_KEY;
    const cur = await this.db.withTenant(ctx, async (tx) => {
      await this.plans.assertFeature(tx, 'fiscal');
      return this.settingsRow(tx);
    });
    if (!cur?.focus_company_id && !b.certificate)
      throw new UnprocessableEntityException('Envie o certificado digital A1 (.pfx) da empresa');

    const c = b.company;
    const n = c.numeracao ?? {};
    const payload: Record<string, unknown> = {
      nome: c.nome,
      nome_fantasia: c.nomeFantasia || c.nome,
      cnpj: b.cnpj,
      inscricao_estadual: c.inscricaoEstadual,
      ...(c.inscricaoMunicipal ? { inscricao_municipal: c.inscricaoMunicipal } : {}),
      regime_tributario: c.regimeTributario,
      logradouro: c.logradouro,
      numero: c.numero,
      complemento: c.complemento || undefined,
      bairro: c.bairro,
      municipio: c.municipio,
      uf: c.uf,
      cep: c.cep,
      email: c.email || undefined,
      telefone: c.telefone || undefined,
      ...(c.contabilidade ? { cpf_cnpj_contabilidade: normalizeDocument(c.contabilidade) } : {}),
      habilita_nfce: true,
      habilita_nfe: true,
      habilita_manifestacao: true,
      enviar_email_destinatario: false,
      // SEFAZ fora do ar: a Focus emite a NFC-e em contingência e transmite sozinha quando voltar.
      // Santa Catarina não aceita NFC-e em contingência offline (rejeição 712).
      habilita_contingencia_offline_nfce: (cur?.contingency_offline ?? true) && c.uf !== 'SC',
      reaproveita_numero_nfce_contingencia: true,
      ...(n.nfceSerie ? { serie_nfce_producao: String(n.nfceSerie) } : {}),
      ...(n.nfceProximo ? { proximo_numero_nfce_producao: String(n.nfceProximo) } : {}),
      ...(n.nfeSerie ? { serie_nfe_producao: String(n.nfeSerie) } : {}),
      ...(n.nfeProximo ? { proximo_numero_nfe_producao: String(n.nfeProximo) } : {}),
      ...(b.certificate
        ? {
            arquivo_certificado_base64: b.certificate.base64,
            senha_certificado: b.certificate.password,
          }
        : {}),
      ...(b.csc?.homologacao
        ? {
            id_token_nfce_homologacao: b.csc.homologacao.id,
            csc_nfce_homologacao: b.csc.homologacao.csc,
          }
        : {}),
      ...(b.csc?.producao
        ? {
            id_token_nfce_producao: b.csc.producao.id,
            csc_nfce_producao: b.csc.producao.csc,
          }
        : {}),
    };

    let r: { http: number; body: FocusCompanyBody };
    try {
      r = cur?.focus_company_id
        ? await this.focus.updateCompany(cur.focus_company_id, payload)
        : await this.focus.createCompany(payload);
    } catch (err) {
      throw new ServiceUnavailableException((err as Error).message);
    }
    if (r.http === 401 || r.http === 403)
      throw new UnprocessableEntityException(
        'A Focus NFe recusou o token master do Comandou: avise o suporte',
      );
    if (r.http >= 400 || r.body.id === undefined || r.body.id === null)
      throw new UnprocessableEntityException(
        `A Focus NFe recusou o cadastro: ${this.focusError(r.body, r.http)}`,
      );

    const companyId = String(r.body.id);
    const tokHom = r.body.token_homologacao || null;
    const tokProd = r.body.token_producao || null;
    const validUntil = r.body.certificado_valido_ate
      ? new Date(r.body.certificado_valido_ate)
      : null;

    return this.db.withTenant(ctx, async (tx) => {
      await tx.$client.query(
        `INSERT INTO tenant_fiscal_settings (tenant_id) VALUES ($1) ON CONFLICT (tenant_id) DO NOTHING`,
        [ctx.tenantId],
      );
      await tx.$client.query(
        `UPDATE tenant_fiscal_settings
            SET mode = 'managed', cnpj = $1, focus_company_id = $2, company = $3,
                token_homolog_enc = coalesce($4, token_homolog_enc),
                token_prod_enc = coalesce($5, token_prod_enc),
                certificate_valid_until = coalesce($6, certificate_valid_until),
                csc_homolog_set = csc_homolog_set OR $7, csc_prod_set = csc_prod_set OR $8,
                focus_synced_at = now(), updated_by = $9, updated_at = now()`,
        [
          b.cnpj,
          companyId,
          JSON.stringify(c),
          tokHom ? seal(key, tokHom, tokenContext(ctx.tenantId, 'homologacao')) : null,
          tokProd ? seal(key, tokProd, tokenContext(ctx.tenantId, 'producao')) : null,
          validUntil && !Number.isNaN(validUntil.getTime()) ? validUntil : null,
          !!b.csc?.homologacao,
          !!b.csc?.producao,
          ctx.userId,
        ],
      );
      // Nunca registrar certificado, senha, CSC ou tokens na auditoria.
      await this.audit.record(tx, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: cur?.focus_company_id ? 'fiscal.company_updated' : 'fiscal.company_created',
        entity: 'tenant_fiscal_settings',
        entityId: ctx.tenantId,
        data: {
          cnpj: b.cnpj,
          focusCompanyId: companyId,
          company: c,
          certificateChanged: !!b.certificate,
          cscHomologChanged: !!b.csc?.homologacao,
          cscProdChanged: !!b.csc?.producao,
        },
        ip: ctx.ip,
      });
      return this.presentRow(tx);
    });
  }

  /**
   * Busca na Focus a empresa já cadastrada (modo revenda) e atualiza os tokens e a validade do
   * certificado. Serve para quando o cadastro foi mexido no painel da Focus ou o certificado foi
   * renovado por lá.
   */
  async syncCompany(ctx: Ctx) {
    await this.assertManaged();
    if (!this.env.INTEGRATIONS_KEY)
      throw new UnprocessableEntityException(
        'Servidor sem INTEGRATIONS_KEY: não é possível guardar os tokens com segurança',
      );
    const key = this.env.INTEGRATIONS_KEY;
    const cur = await this.db.withTenant(ctx, (tx) => this.settingsRow(tx));
    if (!cur?.focus_company_id)
      throw new UnprocessableEntityException('Cadastre a empresa na Focus NFe primeiro');
    let r: { http: number; body: FocusCompanyBody };
    try {
      r = await this.focus.getCompany(cur.focus_company_id);
    } catch (err) {
      throw new ServiceUnavailableException((err as Error).message);
    }
    if (r.http === 404)
      throw new UnprocessableEntityException(
        'A empresa não foi encontrada na Focus NFe: cadastre de novo em Empresa',
      );
    if (r.http >= 400)
      throw new UnprocessableEntityException(
        `A Focus NFe não respondeu à sincronização: ${this.focusError(r.body, r.http)}`,
      );
    const tokHom = r.body.token_homologacao || null;
    const tokProd = r.body.token_producao || null;
    const validUntil = r.body.certificado_valido_ate
      ? new Date(r.body.certificado_valido_ate)
      : null;
    return this.db.withTenant(ctx, async (tx) => {
      await tx.$client.query(
        `UPDATE tenant_fiscal_settings
            SET token_homolog_enc = coalesce($1, token_homolog_enc),
                token_prod_enc = coalesce($2, token_prod_enc),
                certificate_valid_until = coalesce($3, certificate_valid_until),
                focus_synced_at = now(), updated_at = now()`,
        [
          tokHom ? seal(key, tokHom, tokenContext(ctx.tenantId, 'homologacao')) : null,
          tokProd ? seal(key, tokProd, tokenContext(ctx.tenantId, 'producao')) : null,
          validUntil && !Number.isNaN(validUntil.getTime()) ? validUntil : null,
        ],
      );
      await this.audit.record(tx, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'fiscal.company_synced',
        entity: 'tenant_fiscal_settings',
        entityId: ctx.tenantId,
        data: { focusCompanyId: cur.focus_company_id },
        ip: ctx.ip,
      });
      return this.presentRow(tx);
    });
  }

  // ------------------------------------------------------------------ consulta
  list(
    ctx: Ctx,
    f: {
      orderId?: string;
      status?: FiscalStatus;
      kind?: FiscalKind;
      from?: string;
      to?: string;
      limit: number;
    },
  ) {
    return this.db.withTenant(ctx, async (tx) => {
      const rows = await q(
        tx,
        `${DOC_SELECT}
          WHERE ($1::uuid IS NULL OR d.order_id = $1)
            AND (CASE WHEN $2::text IS NULL THEN d.status <> 'discarded' ELSE d.status = $2 END)
            AND ($3::text IS NULL OR d.kind = $3)
            AND ($4::date IS NULL OR d.created_at >= $4::date)
            AND ($5::date IS NULL OR d.created_at < $5::date + 1)
          ORDER BY d.created_at DESC LIMIT $6`,
        [
          f.orderId ?? null,
          f.status ?? null,
          f.kind ?? null,
          f.from ?? null,
          f.to ?? null,
          f.limit,
        ],
      );
      return rows.map((r) => this.withUrls(r));
    });
  }

  /**
   * XMLs das notas autorizadas e canceladas do período num .zip (para o contador). Nota do
   * emissor próprio sai do banco (nfeProc e eventos, guardados por 5 anos); nota da Focus NFe é
   * baixada com o token do restaurante, seis de cada vez. O que não vier entra na lista do
   * LEIA-ME.txt, em vez de derrubar a exportação inteira.
   */
  async exportXml(
    ctx: Ctx,
    f: { kind?: FiscalKind; status?: FiscalStatus; from?: string; to?: string },
  ) {
    type Row = {
      id: string;
      kind: FiscalKind;
      status: string;
      number: number | null;
      series: string | null;
      access_key: string | null;
      xml_path: string | null;
      environment: FocusEnvironment;
      own: boolean;
    };
    const files: { name: string; data: Buffer | string }[] = [];
    const missing: string[] = [];
    const used = new Set<string>();
    const baseName = (d: Row) => {
      const folder = d.status === 'cancelled' ? 'canceladas/' : '';
      let name = `${folder}${d.kind}-${d.series ?? '1'}-${d.number ?? d.id}-${d.access_key ?? d.id}`;
      if (used.has(name)) name += `-${d.id.slice(0, 8)}`;
      used.add(name);
      return name;
    };
    const label = (d: Row) =>
      `${d.kind === 'nfe' ? 'NF-e' : 'NFC-e'} ${d.number ?? '?'} série ${d.series ?? '1'}`;
    const { rows, s } = await this.db.withTenant(ctx, async (tx) => {
      const rows = await q<Row>(
        tx,
        `SELECT d.id, d.kind, d.status, d.number, d.series::text, d.access_key, d.xml_path, d.environment,
                EXISTS (SELECT 1 FROM fiscal_xml x WHERE x.document_id = d.id AND x.kind = 'proc') AS own
           FROM fiscal_documents d
          WHERE d.status IN ('authorized','cancelled')
            AND (d.xml_path IS NOT NULL
                 OR EXISTS (SELECT 1 FROM fiscal_xml x WHERE x.document_id = d.id AND x.kind = 'proc'))
            AND ($1::text IS NULL OR d.kind = $1)
            AND ($2::text IS NULL OR d.status = $2)
            AND ($3::date IS NULL OR d.created_at >= $3::date)
            AND ($4::date IS NULL OR d.created_at < $4::date + 1)
          ORDER BY d.created_at LIMIT ${XML_EXPORT_MAX}`,
        [f.kind ?? null, f.status ?? null, f.from ?? null, f.to ?? null],
      );
      // Emissor próprio: o XML está no banco do restaurante (nota com protocolo e os eventos).
      for (const d of rows.filter((r) => r.own)) {
        const proc = await lerXml(tx, d.id, 'proc').catch(() => null);
        if (!proc) {
          missing.push(label(d));
          continue;
        }
        const name = baseName(d);
        files.push({ name: `${name}.xml`, data: proc });
        for (const e of await lerEventos(tx, d.id).catch(() => []))
          files.push({ name: `${name}-evento-${e.eventType}-${e.sequence}.xml`, data: e.xml });
      }
      return { rows: rows.filter((r) => !r.own), s: await this.settingsRow(tx) };
    });
    if (!rows.length && !files.length && !missing.length)
      throw new NotFoundException('Nenhuma nota com XML nesse período');
    if (rows.length && !s) throw new ConflictException('Fiscal não configurado');
    let next = 0;
    const worker = async () => {
      while (next < rows.length) {
        const d = rows[next++]!;
        const token = this.token(ctx.tenantId, s!, d.environment);
        const data = token
          ? await this.focus.file(d.environment, token, d.xml_path!).catch(() => null)
          : null;
        if (!data) {
          missing.push(label(d));
          continue;
        }
        files.push({ name: `${baseName(d)}.xml`, data });
      }
    };
    await Promise.all(Array.from({ length: Math.min(6, rows.length) }, worker));
    if (!files.length)
      throw new ServiceUnavailableException(
        'A Focus NFe não devolveu os XMLs agora. Tente de novo.',
      );
    if (missing.length)
      files.push({
        name: 'LEIA-ME.txt',
        data: `Estas notas ficaram de fora porque o XML não veio agora:\r\n${missing.join('\r\n')}\r\nGere a exportação de novo daqui a pouco.\r\n`,
      });
    files.sort((a, b) => a.name.localeCompare(b.name));
    const kind = f.kind === 'nfe' ? 'NF-e' : f.kind === 'nfce' ? 'NFC-e' : 'notas';
    const period = [f.from, f.to].filter(Boolean).join('_a_') || 'todas';
    return {
      data: zip(files),
      name: `XMLs-${kind}-${period}.zip`,
      count: files.length - (missing.length ? 1 : 0),
      missing: missing.length,
    };
  }

  /** Prévia do cupom na tela: o mesmo texto da bobina do caixa (1ª via), com o link do QR Code. */
  async receiptPreview(ctx: Ctx, id: string) {
    return this.db.withTenant(ctx, async (tx) => {
      const text = await this.printing.fiscalReceipt(tx, id);
      if (!text) throw new NotFoundException('Só NFC-e autorizada tem cupom');
      const via = text.split(VIA_BREAK)[0]!;
      const lines = via.split('\n');
      const qr = lines.find((l) => l.startsWith(QR_MARK))?.slice(QR_MARK.length) ?? null;
      // A linha do QR Code vira só a marca: a tela desenha o código no mesmo lugar do cupom.
      return { lines: lines.map((l) => (l.startsWith(QR_MARK) ? QR_MARK : l)), qrUrl: qr };
    });
  }

  async get(ctx: Ctx, id: string) {
    const r = await this.db.withTenant(ctx, (tx) => one(tx, `${DOC_SELECT} WHERE d.id = $1`, [id]));
    if (!r) throw new NotFoundException('Nota não encontrada');
    return this.withUrls(r);
  }

  /** Detalhe completo: venda, destinatário, itens com o padrão fiscal, pagamentos e eventos. */
  async detail(ctx: Ctx, id: string) {
    return this.db.withTenant(ctx, async (tx) => {
      const r = await one(tx, `${DOC_SELECT} WHERE d.id = $1`, [id]);
      if (!r) throw new NotFoundException('Nota não encontrada');
      const raw = (await one<{
        request_payload: Record<string, unknown>;
        operation: Operation | null;
      }>(tx, `SELECT request_payload, operation FROM fiscal_documents WHERE id = $1`, [id]))!;
      const order = await one(
        tx,
        `SELECT o.id, o.number, o.channel, o.source, o.status, o.created_at AS "createdAt",
                o.subtotal::text, o.discount::text, o.surcharge::text, o.delivery_fee::text AS "deliveryFee",
                o.total::text, o.customer_name AS "customerName", o.customer_phone AS "customerPhone",
                o.delivery_address AS "deliveryAddress", o.customer_id AS "customerId",
                coalesce((SELECT sum(p.amount - p.refunded_amount) FROM payments p WHERE p.order_id = o.id), 0)::text AS paid,
                coalesce((SELECT sum(p.tendered - p.amount) FROM payments p WHERE p.order_id = o.id AND p.tendered IS NOT NULL), 0)::text AS change
           FROM orders o WHERE o.id = $1`,
        [r.orderId],
      );
      const events = await q(
        tx,
        `SELECT id, kind, sequence, text, status, sefaz_status AS "sefazStatus", sefaz_message AS "sefazMessage",
                xml_path AS "xmlPath", pdf_path AS "pdfPath", created_at AS "createdAt"
           FROM fiscal_events WHERE document_id = $1 ORDER BY created_at`,
        [id],
      );
      const env = r.environment as FocusEnvironment;
      const payload = raw.request_payload ?? {};
      const items = (Array.isArray(payload.items) ? payload.items : []) as Record<string, string>[];
      const lines = raw.operation?.lines ?? [];
      return {
        ...this.withUrls(r),
        operation: raw.operation ? { ...raw.operation, lines: undefined } : null,
        order,
        nature: payload.natureza_operacao ?? null,
        presence: payload.presenca_comprador ?? null,
        localDestino: payload.local_destino ?? null,
        info: payload.informacoes_adicionais_contribuinte ?? null,
        items: items.map((it, n) => ({
          number: Number(it.numero_item ?? n + 1),
          name: it.descricao,
          quantity: it.quantidade_comercial,
          unitPrice: it.valor_unitario_comercial,
          total: it.valor_bruto,
          discount: it.valor_desconto ?? null,
          other: it.valor_outras_despesas ?? null,
          freight: it.valor_frete ?? null,
          ncm: it.codigo_ncm ?? null,
          cest: it.cest ?? null,
          cfop: it.cfop,
          cst: it.icms_situacao_tributaria,
          origin: it.icms_origem,
          pisCst: it.pis_situacao_tributaria ?? null,
          cofinsCst: it.cofins_situacao_tributaria ?? null,
          icmsValue: it.icms_valor ?? '0.00',
          ipiValue: it.ipi_valor ?? '0.00',
          cbsValue: it.cbs_valor ?? null,
          ibsValue: it.ibs_valor_total ?? null,
          approxTaxes: it.valor_total_tributos ?? null,
          itemId: lines[n]?.itemId ?? null,
          productId: lines[n]?.productId ?? it.codigo_produto,
          ruleId: lines[n]?.ruleId ?? null,
          ruleCode: lines[n]?.ruleCode ?? null,
          ruleName: lines[n]?.ruleName ?? null,
          ruleSource: lines[n]?.source ?? null,
        })),
        payments: ((payload.formas_pagamento ?? []) as Record<string, string>[]).map((p) => ({
          code: p.forma_pagamento,
          amount: p.valor_pagamento,
          brand: p.bandeira_operadora ?? null,
          auth: p.numero_autorizacao ?? null,
          acquirer: p.cnpj_credenciadora ?? null,
          integrated: p.tipo_integracao === '1',
        })),
        events: events.map((e) =>
          r.provider === 'comandou'
            ? {
                ...e,
                xmlUrl:
                  e.kind === 'correction' && e.status === 'authorized'
                    ? ownXmlUrl(id, { type: '110110', sequence: Number(e.sequence) })
                    : null,
                pdfUrl: null,
              }
            : {
                ...e,
                xmlUrl: this.focus.fileUrl(env, (e.xmlPath as string) ?? null),
                pdfUrl: this.focus.fileUrl(env, (e.pdfPath as string) ?? null),
              },
        ),
      };
    });
  }

  private withUrls(r: Record<string, unknown>) {
    const env = r.environment as FocusEnvironment;
    const { xmlPath, danfePath, ...rest } = r as Record<string, unknown> & { status: FiscalStatus };
    if (r.provider === 'comandou') {
      // Emissor próprio: o XML sai do banco do restaurante e o DANFE da NF-e é montado dele (o
      // cupom da NFC-e é o da impressora, pela prévia da nota).
      const hasXml = ['authorized', 'cancelling', 'cancelled'].includes(r.status as string);
      return {
        ...rest,
        issues: this.explain(r),
        xmlUrl: hasXml ? ownXmlUrl(r.id as string) : null,
        danfeUrl:
          hasXml && r.kind === 'nfe' ? `/api/v1/fiscal/documents/${r.id as string}/danfe` : null,
      };
    }
    return {
      ...rest,
      issues: this.explain(r),
      xmlUrl: this.focus.fileUrl(env, (xmlPath as string) ?? null),
      danfeUrl: this.focus.fileUrl(env, (danfePath as string) ?? null),
    };
  }

  /** Problemas da nota em palavras simples (os gravados ou os deduzidos da resposta da SEFAZ). */
  private explain(r: Record<string, unknown>): FiscalIssue[] {
    const saved = r.issues as FiscalIssue[] | null;
    if (saved?.length) return saved;
    if (r.status === 'rejected')
      return [
        explainFiscalError(r.sefazStatus as string, (r.sefazMessage ?? r.lastError) as string),
      ];
    if (r.status === 'error' && r.lastError)
      return [{ title: 'Não foi possível emitir', detail: String(r.lastError), fix: 'retry' }];
    return [];
  }

  // ------------------------------------------------------------------ montagem
  /** Lê o pedido e monta a nota (conteúdo + problemas) com o destinatário e a operação dados. */
  private async compose(
    tx: Tx,
    kind: FiscalKind,
    scope: Scope,
    s: SettingsRow,
    recipient: Recipient | null,
    operation: Operation,
  ) {
    const orderIds = await this.scopeOrders(tx, scope);
    // Comanda: a nota soma todos os pedidos não cancelados (as rodadas da mesa).
    const o = (await one<{
      channel: string;
      source: string;
      subtotal: string;
      discount: string;
      surcharge: string;
      delivery_fee: string;
      total: string;
      paid: string;
      payment_hint: string | null;
    }>(
      tx,
      `SELECT (array_agg(channel ORDER BY created_at, id))[1] AS channel,
              (array_agg(source ORDER BY created_at, id))[1] AS source,
              sum(subtotal)::text AS subtotal, sum(discount)::text AS discount,
              sum(surcharge)::text AS surcharge, sum(delivery_fee)::text AS delivery_fee,
              sum(total)::text AS total, sum(paid_amount)::text AS paid,
              (array_agg(payment_hint ORDER BY created_at, id))[1] AS payment_hint
         FROM orders WHERE id = ANY($1::uuid[])`,
      [orderIds],
    ))!;
    const rows = await q<{
      id: string;
      product_id: string;
      name: string;
      quantity: string;
      total: string;
      ncm: string | null;
      cest: string | null;
      cfop: string | null;
      fiscal_code: string | null;
      fiscal_origin: number | null;
      fiscal_unit: string | null;
      fiscal_rule_id: string | null;
    }>(
      tx,
      `SELECT i.id, i.product_id, i.name, i.quantity::text, i.total::text,
              p.ncm, p.cest, p.cfop, p.fiscal_code, p.fiscal_origin,
              -- Item vendido por peso sai na nota em KG quando o cadastro não diz outra unidade.
              COALESCE(p.fiscal_unit, CASE WHEN i.unit = 'kg' THEN 'KG' END) AS fiscal_unit,
              p.fiscal_rule_id
         FROM order_items i JOIN products p ON p.id = i.product_id
        WHERE i.order_id = ANY($1::uuid[]) AND i.status <> 'cancelled' AND i.total > 0
        ORDER BY i.created_at, i.id`,
      [orderIds],
    );
    const resolved = await this.rules.resolve(
      tx,
      kind,
      rows.map((r) => ({
        productId: r.product_id,
        ncm: r.ncm ?? s.default_ncm,
        ruleId: operation.lineRules?.[r.id] ?? r.fiscal_rule_id,
      })),
    );
    // Com padrões fiscais cadastrados, todo item precisa resolver um; sem nenhum, valem os códigos antigos.
    const strict = !!(await one(tx, `SELECT 1 FROM fiscal_rules WHERE active LIMIT 1`));
    const items: ComposeItem[] = rows.map((r, n) => ({
      id: r.id,
      productId: r.product_id,
      name: r.name,
      quantity: r.quantity,
      totalCents: toCents(r.total),
      ncm: r.ncm,
      cest: r.cest,
      unit: r.fiscal_unit,
      legacyCfop: r.cfop,
      legacyCode: r.fiscal_code,
      origin: r.fiscal_origin,
      rule: resolved.items[n].rule,
      source: resolved.items[n].source,
    }));
    // Um registro por pagamento (o que já foi devolvido sai), com o que a nota pede de cada um:
    // pago pelo PagBank = integrado, com bandeira e autorização da cobrança; maquininha do
    // caixa = CNPJ da credenciadora da configuração e o que o caixa digitou.
    const paid = await q<{
      method: string;
      net: string;
      app: boolean;
      pix_kind: PixKind | null;
      card_brand: string | null;
      card_auth: string | null;
      pagbank: boolean;
      pagbank_brand: string | null;
      pagbank_charge: string | null;
      app_channel: string | null;
      app_brand: string | null;
      change: string | null;
    }>(
      tx,
      // Pago no aplicativo: a nota leva a forma real (crédito, pix...), nunca "outros".
      `SELECT CASE WHEN p.method = 'app' THEN p.app_method ELSE p.method END AS method,
              (p.amount - p.refunded_amount)::text AS net, p.method = 'app' AS app,
              p.pix_kind, p.card_brand, p.card_auth, p.app_channel, p.app_brand,
              -- Troco que o cliente levou (dinheiro): vai no vTroco da nota.
              CASE WHEN p.method = 'cash' AND p.tendered > p.amount
                   THEN (p.tendered - p.amount)::text END AS change,
              oc.id IS NOT NULL AS pagbank, oc.card_brand AS pagbank_brand,
              oc.pagbank_charge_id AS pagbank_charge
         FROM payments p
         LEFT JOIN LATERAL (
           SELECT c.id, c.card_brand, c.pagbank_charge_id FROM online_charges c
            WHERE c.payment_id = p.id
               OR c.id = (SELECT ocp.charge_id FROM online_charge_payments ocp WHERE ocp.payment_id = p.id)
            LIMIT 1
         ) oc ON true
        WHERE p.order_id = ANY($1::uuid[]) AND p.amount - p.refunded_amount > 0
        ORDER BY p.created_at, p.id`,
      [orderIds],
    );
    const payments: ComposePayment[] = paid.map((p) => {
      if (p.pagbank)
        return {
          method: p.method,
          net: p.net,
          pixKind: 'dynamic',
          integrated: true,
          acquirer: PAGBANK_CNPJ,
          cardBrand: p.method === 'pix' ? null : cardBrandCode(p.pagbank_brand),
          cardAuth: p.pagbank_charge,
        };
      // Pago no aplicativo de entrega: quem recebe o cartão é o próprio aplicativo (ele é a
      // credenciadora da venda), nunca a maquininha do restaurante. A bandeira vem no pedido.
      if (p.app)
        return {
          method: p.method,
          net: p.net,
          // Pix do aplicativo de entrega é cobrança do próprio aplicativo (QR Code da hora).
          pixKind: 'dynamic',
          integrated: false,
          acquirer: appCardAcquirer(p.app_channel),
          cardBrand: p.method === 'pix' ? null : cardBrandCode(p.app_brand),
          cardAuth: null,
        };
      return {
        method: p.method,
        net: p.net,
        pixKind: p.pix_kind ?? s.pix_kind,
        integrated: false,
        acquirer: s.card_acquirer,
        cardBrand: p.card_brand,
        cardAuth: p.card_auth,
        change: p.change,
      };
    });
    // Delivery pago na entrega: a nota sai antes, com a forma que o cliente escolheu (a receber).
    const due = toCents(o.total) - toCents(o.paid);
    if (o.channel === 'delivery' && due > 0) {
      payments.push({
        method: o.payment_hint ?? 'other',
        net: fromCents(due),
        pixKind: s.pix_kind,
        integrated: false,
        acquirer: s.card_acquirer,
      });
    }
    // Pedido de aplicativo: o aplicativo é o intermediador da venda (só os de CNPJ conferido).
    const link = await one<{ channel: string; store_id: string }>(
      tx,
      `SELECT channel, store_id FROM channel_orders WHERE order_id = ANY($1::uuid[])
        ORDER BY created_at LIMIT 1`,
      [orderIds],
    );
    const intermediaryCnpj = link ? INTERMEDIARY_CNPJS[link.channel] : undefined;
    const res = composeNote({
      kind,
      intermediary:
        intermediaryCnpj && link && link.store_id.length >= 2
          ? { cnpj: intermediaryCnpj, storeId: link.store_id }
          : null,
      cnpj: s.cnpj ?? '',
      issuerUf: s.company?.uf ?? null,
      regime: s.company?.regimeTributario ?? null,
      order: {
        channel: o.channel,
        source: o.source,
        subtotalCents: toCents(o.subtotal),
        discountCents: toCents(o.discount),
        surchargeCents: toCents(o.surcharge),
        deliveryFeeCents: toCents(o.delivery_fee),
        totalCents: toCents(o.total),
      },
      items,
      payments,
      settings: {
        defaultCfop: s.default_cfop,
        defaultCode: s.default_code,
        defaultNcm: s.default_ncm,
        nature: kind === 'nfe' ? s.nfe_nature : s.nfce_nature,
        additionalInfo: s.additional_info,
        strictRules: strict,
        ibsCbsRequired: await this.ibsCbsRequiredFor(s),
      },
      recipient,
      operation,
    });
    return { ...res, total: o.total, operation: { ...operation, lines: res.lines } };
  }

  /** Data (AAAA-MM-DD) em que a SEFAZ passa a recusar o regime normal sem IBS/CBS; null = sem data. */
  private async ibsCbsFrom(): Promise<string | null> {
    return (await this.plataforma.dataDeProducao(IBSCBS_REQUIRED_KEY, '')) || null;
  }

  /** O IBS/CBS já é obrigatório nas notas deste restaurante (regime normal)? */
  private async ibsCbsRequiredFor(s: Pick<SettingsRow, 'company' | 'environment'>) {
    if (Number(s.company?.regimeTributario) !== 3) return false;
    return ibsCbsRequired(3, s.environment, await this.ibsCbsFrom(), todaySaoPaulo());
  }

  /** Destinatário a partir do cadastro do cliente (e do endereço da entrega). */
  private async recipientFromCustomer(
    tx: Tx,
    customerId: string | null,
    order?: { customer_name: string | null; customer_phone: string | null },
  ): Promise<Recipient | null> {
    if (!customerId)
      return order?.customer_name ? { name: order.customer_name, ieIndicator: 9 } : null;
    const c = await one<{
      name: string;
      phone: string;
      email: string | null;
      document: string | null;
      state_registration: string | null;
      ie_indicator: number | null;
    }>(
      tx,
      `SELECT name, phone, email, document, state_registration, ie_indicator FROM customers WHERE id = $1`,
      [customerId],
    );
    if (!c) return null;
    const a = await one<{
      street: string;
      number: string | null;
      complement: string | null;
      district: string | null;
      city: string | null;
      state: string | null;
      cep: string | null;
    }>(
      tx,
      `SELECT street, number, complement, district, city, state, cep FROM customer_addresses
        WHERE customer_id = $1 ORDER BY is_default DESC, created_at LIMIT 1`,
      [customerId],
    );
    const doc = normalizeDocument(c.document);
    const kind = documentKind(doc);
    return {
      name: c.name,
      cpf: kind === 'cpf' ? doc : null,
      cnpj: kind === 'cnpj' ? doc : null,
      ie: c.state_registration,
      ieIndicator: (c.ie_indicator as 1 | 2 | 9 | null) ?? 9,
      email: c.email,
      phone: c.phone,
      street: a?.street ?? null,
      number: a?.number ?? null,
      complement: a?.complement ?? null,
      district: a?.district ?? null,
      city: a?.city ?? null,
      state: a?.state ?? null,
      cep: a?.cep ?? null,
    };
  }

  /** Por onde sai a próxima nota deste modelo. */
  private providerFor(s: SettingsRow | undefined, kind: FiscalKind): FiscalProvider {
    return (kind === 'nfe' ? s?.provider_nfe : s?.provider_nfce) ?? 'focus';
  }

  private async assertReady(tx: Tx, kind: FiscalKind, provider?: FiscalProvider) {
    await this.plans.assertFeature(tx, 'fiscal');
    const s = await this.settingsRow(tx);
    const via = provider ?? this.providerFor(s, kind);
    if (via === 'comandou') {
      const falta = s?.enabled ? this.emissor.pendencias(s) : [];
      if (!s?.enabled)
        throw new UnprocessableEntityException(
          'Emissão fiscal desativada: configure em Fiscal > Configuração',
        );
      if (falta.length)
        throw new UnprocessableEntityException(
          `Para emitir pelo emissor do Comandou falta ${falta.join(', ')}: confira em Fiscal > Configuração`,
        );
    } else if (!s?.enabled || !s.cnpj || !hasTokenFor(s, s.environment))
      throw new UnprocessableEntityException(
        'Emissão fiscal desativada: configure em Fiscal > Configuração',
      );
    if (kind === 'nfe' && !s.nfe_enabled)
      throw new UnprocessableEntityException(
        'A NF-e está desligada: ative em Fiscal > Configuração',
      );
    return s!;
  }

  /** Pedidos que a nota cobre: o pedido, ou os pedidos não cancelados da comanda. */
  private async scopeOrders(tx: Tx, scope: Scope): Promise<string[]> {
    if (!scope.tabId) return [scope.orderId];
    const rows = await q<{ id: string }>(
      tx,
      `SELECT id FROM orders WHERE tab_id = $1 AND status <> 'cancelled' ORDER BY created_at, id`,
      [scope.tabId],
    );
    return rows.length ? rows.map((r) => r.id) : [scope.orderId];
  }

  /**
   * A nota sai com a venda paga. Exceção: delivery pago na entrega, que leva a NFC-e junto com a
   * mercadoria (a forma de pagamento é a que o cliente escolheu; o acerto do entregador recebe).
   */
  private async assertPaid(tx: Tx, scope: Scope) {
    const ids = await this.scopeOrders(tx, scope);
    const r = (await one<{ ok: boolean; delivery: boolean }>(
      tx,
      `SELECT (SELECT coalesce(sum(amount - refunded_amount), 0) FROM payments WHERE order_id = ANY($1::uuid[]))
              = (SELECT sum(total) FROM orders WHERE id = ANY($1::uuid[])) AS ok,
              bool_and(channel = 'delivery' AND status IN ('ready','dispatched','completed')) AS delivery
         FROM orders WHERE id = ANY($1::uuid[])`,
      [ids],
    ))!;
    if (!r.ok && !r.delivery)
      throw new UnprocessableEntityException(
        scope.tabId
          ? 'A nota da comanda só é emitida com a conta toda paga'
          : 'A nota só é emitida com o pedido totalmente pago',
      );
  }

  /** Grava uma nota (nova ou reaproveitada) com o conteúdo montado. */
  private async store(
    tx: Tx,
    ctx: Ctx,
    kind: FiscalKind,
    scope: Scope,
    s: SettingsRow,
    reuseId: string | null,
    recipient: Recipient | null,
    customerId: string | null,
    operation: Operation,
    target: 'draft' | 'send' | 'hold',
    /** Devolução do cliente: a nota original que esta NF-e de entrada devolve. */
    returnsId: string | null = null,
  ) {
    const orderId = scope.orderId;
    const c = await this.compose(tx, kind, scope, s, recipient, operation);
    const status: FiscalStatus =
      target === 'draft' ? 'draft' : target === 'hold' || c.issues.length ? 'error' : 'pending';
    const id = reuseId ?? randomUUID();
    if (reuseId) {
      await tx.$client.query(
        `UPDATE fiscal_documents
            SET request_payload = $2, recipient = $3, customer_id = $4, operation = $5, issues = $6,
                status = $7, total = $8, last_error = NULL, sefaz_status = NULL, sefaz_message = NULL,
                provider_status = NULL
          WHERE id = $1`,
        [
          id,
          JSON.stringify(c.payload),
          recipient ? JSON.stringify(recipient) : null,
          customerId,
          JSON.stringify(c.operation),
          c.issues.length ? JSON.stringify(c.issues) : null,
          status,
          c.total,
        ],
      );
    } else {
      await tx.$client.query(
        `INSERT INTO fiscal_documents (id, tenant_id, order_id, kind, ref, environment, total, request_payload,
            created_by, status, recipient, customer_id, operation, issues, tab_id, returns_document_id, provider)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)`,
        [
          id,
          ctx.tenantId,
          orderId,
          kind,
          `pm-${id}`,
          s.environment,
          c.total,
          JSON.stringify(c.payload),
          ctx.userId,
          status,
          recipient ? JSON.stringify(recipient) : null,
          customerId,
          JSON.stringify(c.operation),
          c.issues.length ? JSON.stringify(c.issues) : null,
          scope.tabId,
          returnsId,
          this.providerFor(s, kind),
        ],
      );
    }
    await this.audit.record(tx, {
      tenantId: ctx.tenantId,
      actorUserId: ctx.userId,
      action: reuseId ? `fiscal.${kind}_reissued` : `fiscal.${kind}_requested`,
      entity: 'fiscal_document',
      entityId: id,
      data: {
        orderId,
        ...(scope.tabId ? { tabId: scope.tabId } : {}),
        environment: s.environment,
        total: c.total,
        status,
        issues: c.issues.map((i) => i.title),
      },
      ip: ctx.ip,
    });
    return { id, status };
  }

  // ------------------------------------------------------------------ emissão
  /**
   * Pede a NFC-e de um pedido pago. Repetir o pedido devolve a nota viva já existente; uma NFC-e
   * rejeitada ou com erro do mesmo pedido é corrigida e reenviada com a mesma referência.
   */
  async request(ctx: Ctx, orderId: string, body: NfceRequest = {}) {
    let send = false;
    let again = false;
    const doc = await this.db.withTenant(ctx, async (tx) => {
      const pre = await one<{ tab_id: string | null }>(
        tx,
        `SELECT tab_id FROM orders WHERE id = $1`,
        [orderId],
      );
      if (!pre) throw new NotFoundException('Pedido não encontrado');
      // Pedido de comanda: uma NFC-e só, da conta inteira, depois que a conta fecha.
      // Travas na ordem do caixa: comanda → pedidos (por data, id).
      let o: Awaited<ReturnType<OrdersService['lock']>>;
      let ids: string[];
      if (pre.tab_id) {
        const tab = await one<{ status: string }>(
          tx,
          `SELECT status FROM tabs WHERE id = $1 FOR UPDATE`,
          [pre.tab_id],
        );
        if (tab?.status === 'open')
          throw new ConflictException(
            'A NFC-e da comanda sai quando a conta fecha (uma nota para a mesa toda)',
          );
        const rows = await q<{ id: string }>(
          tx,
          `SELECT id FROM orders WHERE tab_id = $1 AND status <> 'cancelled' ORDER BY created_at, id FOR UPDATE`,
          [pre.tab_id],
        );
        if (!rows.length) throw new ConflictException('Comanda sem pedidos para a nota');
        ids = rows.map((r) => r.id);
        o = await this.orders.lock(tx, ids[0]!);
      } else {
        o = await this.orders.lock(tx, orderId);
        ids = [o.id];
      }
      const scope: Scope = { orderId: o.id, tabId: pre.tab_id };
      const live = await one<{
        id: string;
        kind: FiscalKind;
        status: FiscalStatus;
        tab_id: string | null;
      }>(
        tx,
        `SELECT id, kind, status, tab_id FROM fiscal_documents
          WHERE (order_id = ANY($1::uuid[]) OR ($3::uuid IS NOT NULL AND tab_id = $3)) AND status = ANY($2)
            AND returns_document_id IS NULL
          LIMIT 1`,
        [ids, LIVE_STATUSES, scope.tabId],
      );
      if (live && live.kind === 'nfce' && live.tab_id === scope.tabId) return live;
      if (live && live.kind === 'nfce')
        throw new ConflictException(
          'Um pedido desta comanda já tem NFC-e própria: cancele essa nota para emitir a da mesa',
        );
      if (live)
        throw new ConflictException(
          live.status === 'draft'
            ? 'Esta venda tem uma NF-e em rascunho: emita ou apague o rascunho antes'
            : 'Esta venda já tem NF-e: não dá para emitir NFC-e da mesma venda',
        );
      if (o.status === 'cancelled' || o.status === 'cancel_requested')
        throw new ConflictException('Pedido cancelado não recebe nota');
      const s = await this.assertReady(tx, 'nfce');
      await this.assertPaid(tx, scope);
      const prev = await one<DocRow>(
        tx,
        `SELECT ${DOC_COLS} FROM fiscal_documents
          WHERE kind = 'nfce' AND status IN ('rejected','error')
            AND provider_status IS DISTINCT FROM 'denegado'
            -- Nota de outro ambiente (ex.: recusada em homologação antes de ir para produção)
            -- não é reaproveitada: a nova sai no ambiente atual.
            AND environment = $3
            -- Depois da troca de provedor, a nota nova sai pelo provedor novo.
            AND provider = $4
            AND (CASE WHEN $2::uuid IS NULL THEN order_id = $1 AND tab_id IS NULL ELSE tab_id = $2 END)
          ORDER BY created_at DESC LIMIT 1 FOR UPDATE`,
        [o.id, scope.tabId, s.environment, this.providerFor(s, 'nfce')],
      );
      const extra = await one<{
        customer_id: string | null;
        customer_name: string | null;
        customer_phone: string | null;
        channel: string;
        delivery_address: string | null;
        tax_document: string | null;
      }>(
        tx,
        `SELECT (array_agg(customer_id) FILTER (WHERE customer_id IS NOT NULL))[1] AS customer_id,
                (array_agg(customer_name ORDER BY created_at) FILTER (WHERE customer_name IS NOT NULL))[1] AS customer_name,
                (array_agg(customer_phone) FILTER (WHERE customer_phone IS NOT NULL))[1] AS customer_phone,
                (array_agg(channel ORDER BY created_at))[1] AS channel,
                (array_agg(delivery_address) FILTER (WHERE delivery_address IS NOT NULL))[1] AS delivery_address,
                (array_agg(tax_document ORDER BY created_at DESC) FILTER (WHERE tax_document IS NOT NULL))[1] AS tax_document
           FROM orders WHERE id = ANY($1::uuid[])`,
        [ids],
      );
      let recipient =
        prev?.recipient ??
        (await this.recipientFromCustomer(tx, extra?.customer_id ?? null, extra ?? undefined));
      // Delivery sem endereço cadastrado: começa pelo endereço digitado no pedido e pela cidade da loja.
      if (!prev && extra?.channel === 'delivery' && !recipient?.street && extra.delivery_address)
        recipient = {
          ...(recipient ?? {}),
          name: recipient?.name ?? extra.customer_name,
          phone: recipient?.phone ?? extra.customer_phone,
          street: extra.delivery_address.slice(0, 60),
          city: recipient?.city ?? s.company?.municipio ?? null,
          state: recipient?.state ?? s.company?.uf ?? null,
        };
      // CPF/CNPJ pedido agora; senão o informado no pagamento (se a nota ainda não tem um).
      const asked =
        !body.cpf && !body.cnpj && extra?.tax_document && !recipient?.cpf && !recipient?.cnpj
          ? extra.tax_document
          : '';
      // O CNPJ pode ter letras (CNPJ alfanumérico): normalizado, nunca só os dígitos.
      const cpf = (body.cpf ?? (documentKind(asked) === 'cpf' ? asked : '')).replace(/\D/g, '');
      const cnpj = normalizeDocument(body.cnpj ?? (documentKind(asked) === 'cnpj' ? asked : ''));
      if (cpf || cnpj || body.name)
        recipient = {
          ...(recipient ?? {}),
          ...(cpf ? { cpf, cnpj: null } : {}),
          ...(cnpj ? { cnpj, cpf: null } : {}),
          ...(body.name ? { name: body.name } : {}),
        };
      const r = await this.store(
        tx,
        ctx,
        'nfce',
        scope,
        s,
        prev?.id ?? null,
        recipient,
        prev?.customer_id ?? extra?.customer_id ?? null,
        { lineRules: prev?.operation?.lineRules },
        'send',
      );
      send = r.status === 'pending';
      again = !!prev;
      return r;
    });
    // Reemissão da mesma nota: o id do trabalho precisa ser novo, senão a fila descarta como duplicado.
    if (send) await this.enqueue(ctx.tenantId, doc.id, EMIT_JOB, again);
    this.changed(ctx.tenantId, doc.id, orderId);
    return this.get(ctx, doc.id);
  }

  /** Abre a NF-e de um pedido pago como rascunho (destinatário e operação editáveis). */
  async createNfe(ctx: Ctx, orderId: string, body: { customerId?: string | null } = {}) {
    const doc = await this.db.withTenant(ctx, async (tx) => {
      const o = await this.orders.lock(tx, orderId);
      const live = await one<{ id: string; kind: FiscalKind }>(
        tx,
        `SELECT id, kind FROM fiscal_documents
          WHERE order_id = $1 AND status = ANY($2) AND returns_document_id IS NULL LIMIT 1`,
        [o.id, LIVE_STATUSES],
      );
      if (live && live.kind === 'nfe') return live;
      if (live)
        throw new ConflictException(
          'Esta venda já tem NFC-e: cancele a NFC-e antes de emitir uma NF-e da mesma venda',
        );
      if (o.status === 'cancelled' || o.status === 'cancel_requested')
        throw new ConflictException('Pedido cancelado não recebe nota');
      const s = await this.assertReady(tx, 'nfe');
      await this.assertPaid(tx, { orderId: o.id, tabId: null });
      const extra = (await one<{
        customer_id: string | null;
        customer_name: string | null;
        customer_phone: string | null;
        channel: string;
        source: string;
      }>(
        tx,
        `SELECT customer_id, customer_name, customer_phone, channel, source FROM orders WHERE id = $1`,
        [o.id],
      ))!;
      const customerId = body.customerId ?? extra.customer_id;
      const recipient = await this.recipientFromCustomer(tx, customerId, extra);
      const operation: Operation = {
        nature: s.nfe_nature,
        purpose: '1',
        // "4" (entrega a domicílio) só existe na NFC-e; delivery em NF-e é "não presencial".
        presence:
          extra.source === 'online' || extra.source === 'app'
            ? '2'
            : extra.channel === 'delivery'
              ? '9'
              : '1',
        finalConsumer: recipient?.ieIndicator !== 1,
        info: null,
      };
      return this.store(
        tx,
        ctx,
        'nfe',
        { orderId: o.id, tabId: null },
        s,
        null,
        recipient,
        customerId,
        operation,
        'draft',
      );
    });
    this.changed(ctx.tenantId, doc.id, orderId);
    return this.detail(ctx, doc.id);
  }

  /**
   * Devolução do cliente: NF-e de entrada (finalidade 4) que aponta para a nota autorizada. Nasce
   * em rascunho, com o cliente da nota e os mesmos itens, para conferir antes de emitir. Fazer de
   * novo devolve a mesma devolução.
   */
  async createReturn(ctx: Ctx, id: string) {
    let orderId = '';
    const doc = await this.db.withTenant(ctx, async (tx) => {
      const orig = await one<
        DocRow & { access_key: string | null; returns_document_id: string | null }
      >(
        tx,
        `SELECT ${DOC_COLS}, access_key, returns_document_id FROM fiscal_documents WHERE id = $1 FOR UPDATE`,
        [id],
      );
      if (!orig) throw new NotFoundException('Nota não encontrada');
      orderId = orig.order_id;
      if (orig.returns_document_id) throw new ConflictException('Esta nota já é uma devolução');
      if (orig.status !== 'authorized' || !orig.access_key)
        throw new ConflictException('Só nota autorizada pode ter devolução');
      const live = await one<{ id: string }>(
        tx,
        `SELECT id FROM fiscal_documents WHERE returns_document_id = $1 AND status = ANY($2) LIMIT 1`,
        [orig.id, LIVE_STATUSES],
      );
      if (live) return live;
      const s = await this.assertReady(tx, 'nfe');
      const recipient = (orig.recipient as Recipient | null) ?? null;
      const operation: Operation = {
        nature: 'DEVOLUCAO DE VENDA',
        purpose: '4',
        presence: '0',
        finalConsumer: true,
        freight: '9',
        info: `Devolução da ${orig.kind === 'nfe' ? 'NF-e' : 'NFC-e'} ${orig.number ?? ''} (chave ${orig.access_key}).`,
        referencedKey: orig.access_key,
        entry: true,
      };
      return this.store(
        tx,
        ctx,
        'nfe',
        { orderId: orig.order_id, tabId: orig.tab_id },
        s,
        null,
        recipient,
        orig.customer_id,
        operation,
        'draft',
        orig.id,
      );
    });
    this.changed(ctx.tenantId, doc.id, orderId);
    return this.detail(ctx, doc.id);
  }

  private async lockEditable(tx: Tx, id: string) {
    const d = await one<DocRow>(
      tx,
      `SELECT ${DOC_COLS} FROM fiscal_documents WHERE id = $1 FOR UPDATE`,
      [id],
    );
    if (!d) throw new NotFoundException('Nota não encontrada');
    if (!EDITABLE.includes(d.status))
      throw new ConflictException('Só nota em rascunho, rejeitada ou com erro pode ser alterada');
    // Denegada: o número fica gasto na SEFAZ e a nota não pode ser corrigida nem reenviada.
    if (d.provider_status === 'denegado')
      throw new ConflictException(
        'Nota denegada pela SEFAZ: o número fica registrado e ela não pode ser reemitida. Fale com a contabilidade; a venda pode receber uma nota nova.',
      );
    return d;
  }

  /** Corrige destinatário/operação de uma nota em rascunho, rejeitada ou com erro (sem enviar). */
  async update(ctx: Ctx, id: string, p: DocumentPatch) {
    const orderId = await this.db.withTenant(ctx, async (tx) => {
      const d = await this.lockEditable(tx, id);
      const s = (await this.settingsRow(tx))!;
      let recipient = p.recipient !== undefined ? p.recipient : d.recipient;
      let customerId = d.customer_id;
      if (p.customerId !== undefined) {
        customerId = p.customerId;
        if (p.recipient === undefined) recipient = await this.recipientFromCustomer(tx, customerId);
      }
      const { lines: _l, ...prevOp } = d.operation ?? {};
      const operation: Operation = { ...prevOp, ...(p.operation ?? {}) };
      await this.store(
        tx,
        ctx,
        d.kind,
        { orderId: d.order_id, tabId: d.tab_id },
        s,
        d.id,
        recipient,
        customerId,
        operation,
        // O rascunho segue rascunho; rejeitada/erro fica "erro" (corrigida, ainda não enviada).
        d.status === 'draft' ? 'draft' : 'hold',
      );
      return d.order_id;
    });
    this.changed(ctx.tenantId, id, orderId);
    return this.detail(ctx, id);
  }

  /** Emite um rascunho ou reemite uma nota rejeitada/com erro, com a mesma referência. */
  async reissue(ctx: Ctx, id: string) {
    let send = false;
    const orderId = await this.db.withTenant(ctx, async (tx) => {
      const d = await this.lockEditable(tx, id);
      const s = await this.assertReady(tx, d.kind, d.provider);
      // A nota guarda o ambiente em que foi montada: reemitir depois da troca mandaria uma nota
      // de homologação (sem valor fiscal) achando que é de produção, ou o contrário.
      if (d.environment !== s.environment)
        throw new ConflictException(
          `Esta nota foi montada em ${d.environment === 'producao' ? 'produção' : 'homologação'} e a emissão agora é em ${s.environment === 'producao' ? 'produção' : 'homologação'}: apague esta nota e emita uma nova pela venda.`,
        );
      await this.assertPaid(tx, { orderId: d.order_id, tabId: d.tab_id });
      const { lines: _l, ...op } = d.operation ?? {};
      const r = await this.store(
        tx,
        ctx,
        d.kind,
        { orderId: d.order_id, tabId: d.tab_id },
        s,
        d.id,
        d.recipient,
        d.customer_id,
        op,
        'send',
      );
      send = r.status === 'pending';
      return d.order_id;
    });
    if (send) await this.enqueue(ctx.tenantId, id, EMIT_JOB, true);
    this.changed(ctx.tenantId, id, orderId);
    return this.detail(ctx, id);
  }

  /** Apaga (descarta) uma nota que não foi autorizada: rascunho, rejeitada ou com erro. */
  async discard(ctx: Ctx, id: string, reason: string | null) {
    const orderId = await this.db.withTenant(ctx, async (tx) => {
      const d = await this.lockEditable(tx, id);
      await tx.$client.query(
        `UPDATE fiscal_documents SET status = 'discarded', discarded_at = now(), discard_reason = $2 WHERE id = $1`,
        [id, reason],
      );
      // Emissor próprio: o número recusado volta para a próxima nota (ou fica a conferir).
      if (d.provider === 'comandou')
        await this.emissor.liberarNumero(tx, ctx.tenantId, d as unknown as DocOwn);
      await this.audit.record(tx, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: `fiscal.${d.kind}_discarded`,
        entity: 'fiscal_document',
        entityId: id,
        data: { reason, number: d.number },
        ip: ctx.ip,
      });
      return d.order_id;
    });
    this.changed(ctx.tenantId, id, orderId);
    return this.get(ctx, id);
  }

  /** Reenfileira uma nota parada (pendente ou em processamento), por exemplo após queda do Redis. */
  async sync(ctx: Ctx, id: string) {
    const d = (await this.get(ctx, id)) as Awaited<ReturnType<FiscalService['get']>> & {
      contingency?: boolean;
      contingencySettledAt?: Date | null;
    };
    const status = d.status as FiscalStatus;
    if (status === 'pending') await this.enqueue(ctx.tenantId, id, EMIT_JOB, true);
    else if (status === 'processing' || status === 'cancelling')
      await this.enqueue(ctx.tenantId, id, CHECK_JOB, true);
    else if (status === 'authorized' && d.contingency && !d.contingencySettledAt)
      await this.enqueue(ctx.tenantId, id, CONTINGENCY_JOB, true);
    else if (status === 'authorized' || status === 'cancelled') return this.consult(ctx, id);
    else throw new ConflictException('Nota sem nada a sincronizar');
    return d;
  }

  /**
   * "Buscar situação" de nota já fechada (autorizada ou cancelada): pergunta à Focus/SEFAZ como
   * ela está agora. Cancelada fora do sistema vira cancelada aqui; senão só guarda a mensagem.
   */
  private async consult(ctx: Ctx, id: string) {
    const { doc, s } = await this.load({ tenantId: ctx.tenantId, documentId: id });
    if (!doc || !s) throw new NotFoundException('Nota não encontrada');
    let res: FocusResponse;
    if (doc.provider === 'comandou') {
      const r = await this.emissor.consultar(ctx.tenantId, doc.id);
      if (r.tipo === 'sem_resposta') throw new ServiceUnavailableException(r.mensagem);
      if (r.tipo === 'nao_chegou')
        throw new ConflictException('A SEFAZ não encontrou esta nota pela chave de acesso');
      res = r.res;
    } else {
      const token = this.token(ctx.tenantId, s, doc.environment);
      if (!token) throw new ConflictException('Sem token da Focus NFe para consultar a nota');
      try {
        res = await this.focus.get(doc.environment, token, doc.ref, doc.kind);
      } catch (err) {
        throw new ServiceUnavailableException((err as Error).message);
      }
    }
    const b = res.body;
    if (res.http >= 400 || !b.status)
      throw new ConflictException(
        b.mensagem ? `A Focus NFe respondeu: ${b.mensagem}` : 'Não deu para consultar a nota agora',
      );
    if (doc.provider === 'comandou' && b.status === 'erro_autorizacao')
      throw new ConflictException(`A SEFAZ respondeu: ${b.mensagem_sefaz ?? 'sem detalhes'}`);
    if (doc.status === 'authorized' && b.status === 'cancelado')
      await this.apply(ctx.tenantId, doc, res);
    else
      await this.setDoc(ctx.tenantId, doc.id, {
        provider_status: b.status,
        sefaz_status: b.status_sefaz != null ? String(b.status_sefaz) : null,
        sefaz_message: b.mensagem_sefaz ?? null,
      });
    const situation =
      b.status === 'autorizado'
        ? 'Autorizada'
        : b.status === 'cancelado'
          ? 'Cancelada'
          : b.status === 'processando_autorizacao'
            ? 'Em processamento'
            : b.status;
    const after = await this.get(ctx, id);
    return {
      ...after,
      situation: `${situation} na SEFAZ${b.mensagem_sefaz ? `: ${b.mensagem_sefaz}` : ''}`,
    };
  }

  /** Emissão automática da NFC-e quando o pedido fica pago (se ligada). Nunca derruba o pagamento. */
  async autoEmit(ctx: Ctx, orderId: string) {
    try {
      const on = await this.db.withTenant(ctx, async (tx) => {
        const s = await this.settingsRow(tx);
        if (!s?.enabled || !s.auto_emit_nfce) return false;
        // Pedido de comanda espera o fechamento da conta (uma nota para a mesa toda).
        // Delivery sai com a nota na expedição, mesmo pago na entrega.
        const r = await one<{ ok: boolean }>(
          tx,
          `SELECT o.status NOT IN ('cancelled','cancel_requested')
                  AND o.tab_id IS NULL
                  AND ((SELECT coalesce(sum(amount - refunded_amount), 0) FROM payments WHERE order_id = o.id) = o.total
                       OR (o.channel = 'delivery' AND o.status IN ('dispatched','completed')))
                  AND o.total > 0
                  AND NOT EXISTS (SELECT 1 FROM fiscal_documents f WHERE f.order_id = o.id AND f.status <> 'discarded') AS ok
             FROM orders o WHERE o.id = $1`,
          [orderId],
        );
        return !!r?.ok;
      });
      if (on) await this.request(ctx, orderId);
    } catch (err) {
      this.logger.warn(`emissão automática da NFC-e falhou: ${(err as Error).message}`);
    }
  }

  /** Conta da comanda fechada: emite a NFC-e da mesa toda, se a emissão automática estiver ligada. */
  async autoEmitTab(ctx: Ctx, tabId: string) {
    try {
      const first = await this.db.withTenant(ctx, async (tx) => {
        const s = await this.settingsRow(tx);
        if (!s?.enabled || !s.auto_emit_nfce) return null;
        const r = await one<{ id: string }>(
          tx,
          `SELECT o.id FROM orders o
            WHERE o.tab_id = $1 AND o.status <> 'cancelled'
              AND NOT EXISTS (SELECT 1 FROM fiscal_documents f
                               WHERE (f.tab_id = $1 OR f.order_id = o.id) AND f.status <> 'discarded')
            ORDER BY o.created_at, o.id LIMIT 1`,
          [tabId],
        );
        const total = await one<{ total: string }>(
          tx,
          `SELECT coalesce(sum(total), 0)::text AS total FROM orders WHERE tab_id = $1 AND status <> 'cancelled'`,
          [tabId],
        );
        return r && toCents(total!.total) > 0 ? r.id : null;
      });
      if (first) await this.request(ctx, first);
    } catch (err) {
      this.logger.warn(`emissão automática da NFC-e da comanda falhou: ${(err as Error).message}`);
    }
  }

  async enqueue(tenantId: string, documentId: string, job: string, manual = false) {
    try {
      await this.queue.add(
        job,
        { tenantId, documentId },
        {
          // Id fixo só no primeiro envio (evita mandar a mesma nota duas vezes). Consultas e o
          // envio manual ganham um sufixo: o BullMQ guarda os trabalhos terminados e descartaria
          // calado um trabalho novo com o mesmo id (a nota ficaria parada em "processando").
          jobId: `${job}-${documentId}${manual || job !== EMIT_JOB ? `-${Date.now()}` : ''}`,
          attempts:
            job === CHECK_JOB ? CHECK_ATTEMPTS : job === CONTINGENCY_JOB ? CONTINGENCY_ATTEMPTS : 5,
          delayMs: job === CHECK_JOB ? 3000 : job === CONTINGENCY_JOB ? (manual ? 0 : 60_000) : 0,
        },
      );
    } catch (err) {
      // A nota fica "pendente" no banco e pode ser reenviada pela tela (sincronizar).
      this.logger.error(`falha ao enfileirar ${job} ${documentId}: ${(err as Error).message}`);
    }
  }

  changed(tenantId: string, documentId: string, orderId: string) {
    this.realtime.publish(tenantId, { type: 'fiscal.changed', documentId, orderId });
  }

  /** Lê o documento e as credenciais dentro do tenant do trabalho (revalidação no consumidor). */
  private async load(job: TenantJob) {
    const documentId = String(job.documentId ?? '');
    if (!/^[0-9a-f-]{36}$/i.test(documentId)) throw new Error('trabalho fiscal sem documentId');
    return this.db.withTenant({ tenantId: job.tenantId }, async (tx) => {
      const doc = await one<DocRow>(tx, `SELECT ${DOC_COLS} FROM fiscal_documents WHERE id = $1`, [
        documentId,
      ]);
      const s = await this.settingsRow(tx);
      return { doc, s };
    });
  }

  /** Token para falar com a Focus no ambiente pedido (próprio ou o da empresa cadastrada). */
  token(tenantId: string, s: SettingsRow | undefined, e: FocusEnvironment) {
    if (!s || !this.env.INTEGRATIONS_KEY) return null;
    const t = sealedToken(s, e);
    if (!t) return null;
    try {
      return open(this.env.INTEGRATIONS_KEY, t.sealed, tokenContext(tenantId, t.kind));
    } catch {
      return null;
    }
  }

  /**
   * Grava campos da nota. Com `expect`, só grava se a nota ainda estiver num desses estados
   * (dois trabalhos com a mesma resposta não autorizam, imprimem nem mandam e-mail duas vezes).
   * Devolve se gravou.
   */
  private async setDoc(
    tenantId: string,
    id: string,
    fields: Record<string, unknown>,
    audit?: string,
    expect?: FiscalStatus[],
  ): Promise<boolean> {
    const cols = Object.keys(fields);
    const sets = cols.map((c, i) => `${c} = $${i + 2}`).join(', ');
    const guard = expect ? ` AND status = ANY($${cols.length + 2})` : '';
    const row = await this.db.withTenant({ tenantId }, async (tx) => {
      const r = await one<{ order_id: string; status: string }>(
        tx,
        `UPDATE fiscal_documents SET ${sets} WHERE id = $1${guard} RETURNING order_id, status`,
        [id, ...cols.map((c) => fields[c]), ...(expect ? [expect] : [])],
      );
      if (r && audit)
        await this.audit.record(tx, {
          tenantId,
          action: audit,
          entity: 'fiscal_document',
          entityId: id,
          data: { status: r.status, sefazMessage: fields.sefaz_message ?? null },
        });
      return r;
    });
    if (row) this.changed(tenantId, id, row.order_id);
    return !!row;
  }

  /** Aplica o retorno da Focus ao documento. Devolve o novo status. */
  private async apply(tenantId: string, doc: DocRow, res: FocusResponse): Promise<FiscalStatus> {
    const b = res.body;
    const label = doc.kind ?? 'nfce';
    const common = {
      provider_status: b.status ?? null,
      sefaz_status: b.status_sefaz != null ? String(b.status_sefaz) : null,
      sefaz_message: b.mensagem_sefaz ?? null,
      last_error: null,
    };
    switch (b.status) {
      case 'autorizado': {
        // Contingência offline: vale para o cliente, mas a SEFAZ ainda vai receber (até 24 h).
        const offline = b.contingencia_offline === true || b.contingencia_offline === 'true';
        const settled =
          !offline ||
          b.contingencia_offline_efetivada === true ||
          b.contingencia_offline_efetivada === 'true';
        const wasPending = doc.contingency && !doc.contingency_settled_at;
        if (doc.status === 'authorized' && wasPending) {
          // Já autorizada em contingência: só falta saber se a SEFAZ recebeu.
          if (settled)
            await this.setDoc(
              tenantId,
              doc.id,
              {
                ...common,
                contingency_settled_at: new Date(),
                protocol: b.protocolo != null ? String(b.protocolo) : null,
                qrcode_url: b.qrcode_url ?? null,
                xml_path: b.caminho_xml_nota_fiscal ?? null,
              },
              `fiscal.${label}_contingency_settled`,
            );
          return 'authorized';
        }
        const first = await this.setDoc(
          tenantId,
          doc.id,
          {
            ...common,
            status: 'authorized',
            issues: null,
            access_key: b.chave_nfe ?? null,
            number: b.numero ?? null,
            series: b.serie ?? null,
            protocol: b.protocolo != null ? String(b.protocolo) : null,
            xml_path: b.caminho_xml_nota_fiscal ?? null,
            danfe_path: b.caminho_danfe ?? null,
            qrcode_url: b.qrcode_url ?? null,
            consult_url: b.url_consulta_nf ?? null,
            authorized_at: new Date(),
            contingency: offline,
            contingency_settled_at: offline && settled ? new Date() : null,
          },
          offline ? `fiscal.${label}_authorized_contingency` : `fiscal.${label}_authorized`,
          ['pending', 'processing'],
        );
        // Outro trabalho já autorizou esta nota (ex.: "Atualizar" junto com o envio): nada a repetir.
        if (!first) return 'authorized';
        void this.emailOnAuthorize(tenantId, doc);
        if (label === 'nfce') void this.printOnAuthorize(tenantId, doc);
        if (offline && !settled) await this.enqueue(tenantId, doc.id, CONTINGENCY_JOB);
        return 'authorized';
      }
      case 'processando_autorizacao':
        await this.setDoc(tenantId, doc.id, { ...common, status: 'processing' });
        return 'processing';
      case 'cancelado':
        await this.setDoc(
          tenantId,
          doc.id,
          {
            ...common,
            status: 'cancelled',
            cancel_reason:
              doc.cancel_reason ??
              (doc.provider === 'comandou' ? 'Cancelada na SEFAZ' : 'Cancelada na Focus NFe'),
            cancelled_at: new Date(),
          },
          `fiscal.${label}_cancelled`,
        );
        return 'cancelled';
      case 'erro_autorizacao':
      case 'denegado':
        await this.setDoc(
          tenantId,
          doc.id,
          {
            ...common,
            status: 'rejected',
            ...(b.numero ? { number: b.numero, series: b.serie ?? null } : {}),
            issues: JSON.stringify([
              ...(doc.contingency
                ? [
                    {
                      title: 'Nota em contingência recusada pela SEFAZ',
                      detail:
                        'O cupom foi entregue ao cliente enquanto a SEFAZ estava fora, mas ao transmitir ela recusou. Corrija o motivo abaixo e emita de novo: o número é o mesmo.',
                      fix: 'retry' as const,
                    },
                  ]
                : []),
              explainFiscalError(common.sefaz_status, b.mensagem_sefaz),
            ]),
          },
          `fiscal.${label}_rejected`,
        );
        return 'rejected';
      default: {
        const msg = [b.mensagem, ...(b.erros ?? []).map((e) => e.mensagem)]
          .filter(Boolean)
          .join('; ');
        const text = (msg || `HTTP ${res.http}`).slice(0, 500);
        await this.setDoc(
          tenantId,
          doc.id,
          {
            ...common,
            status: 'rejected',
            last_error: text,
            issues: JSON.stringify([explainFiscalError(null, text)]),
          },
          `fiscal.${label}_rejected`,
        );
        return 'rejected';
      }
    }
  }

  /** Cupom da NFC-e na impressora do caixa, se ligado na configuração (e houver agente). */
  private async printOnAuthorize(tenantId: string, doc: DocRow) {
    try {
      const s = await this.db.withTenant({ tenantId }, (tx) => this.settingsRow(tx));
      if (s && !s.print_nfce) return;
      await this.printing.enqueueFiscalReceipt(tenantId, doc.id, null);
    } catch (err) {
      this.logger.warn(`cupom da NFC-e não impresso: ${(err as Error).message}`);
    }
  }

  /** Reimpressão do cupom da NFC-e pela tela. */
  async print(ctx: Ctx, id: string) {
    await this.printing.enqueueFiscalReceipt(ctx.tenantId, id, ctx.userId ?? null, true);
    return { ok: true };
  }

  /** Manda o DANFE/XML para o e-mail do cliente, se ligado na configuração. */
  private async emailOnAuthorize(tenantId: string, doc: DocRow) {
    try {
      const email = doc.recipient?.email;
      if (!email) return;
      const s = await this.db.withTenant({ tenantId }, (tx) => this.settingsRow(tx));
      if (!s?.email_customer) return;
      if (doc.provider === 'comandou') {
        await this.emailOwn(tenantId, doc.id, [email], null);
        return;
      }
      const token = this.token(tenantId, s, doc.environment);
      if (!token) return;
      const r = await this.focus.email(doc.environment, token, doc.ref, [email], doc.kind);
      await this.db.withTenant({ tenantId }, (tx) =>
        tx.$client.query(
          `INSERT INTO fiscal_events (tenant_id, document_id, kind, text, status, sefaz_message)
           VALUES ($1, $2, 'email', $3, $4, $5)`,
          [tenantId, doc.id, email, r.http < 300 ? 'sent' : 'error', r.body.mensagem ?? null],
        ),
      );
    } catch (err) {
      this.logger.warn(`e-mail da nota não enviado: ${(err as Error).message}`);
    }
  }

  /** Consumidor de "fiscal.emit": envia a nota para a Focus. */
  async runEmit(job: TenantJob, _attempt: number, final: boolean) {
    const { doc, s } = await this.load(job);
    if (!doc) return this.logger.warn(`documento fiscal não encontrado no tenant do trabalho`);
    if (doc.status === 'processing') return this.enqueue(job.tenantId, doc.id, CHECK_JOB);
    if (doc.status !== 'pending') return; // já resolvido por outro trabalho
    if (doc.provider === 'comandou') return this.runEmitOwn(job.tenantId, doc, s);
    const token = this.token(job.tenantId, s, doc.environment);
    if (!s?.enabled || !token) {
      await this.setDoc(job.tenantId, doc.id, {
        status: 'error',
        last_error: 'Emissão desativada ou token indisponível',
      });
      return;
    }
    await this.setDoc(job.tenantId, doc.id, { attempts: doc.attempts + 1 });
    const payload = { ...doc.request_payload, data_emissao: new Date().toISOString() };
    let res: FocusResponse;
    try {
      res = await this.focus.emit(doc.environment, token, doc.ref, payload, doc.kind);
    } catch (err) {
      if (!(err instanceof FocusUnavailableError)) throw err;
      if (!final) throw err;
      // Não sabemos se a Focus recebeu: consultar pela referência decide (nunca reemitir às cegas).
      await this.setDoc(job.tenantId, doc.id, { status: 'processing', last_error: err.message });
      return this.enqueue(job.tenantId, doc.id, CHECK_JOB);
    }
    if (res.http === 401 || res.http === 403) {
      await this.setDoc(job.tenantId, doc.id, {
        status: 'error',
        last_error: 'Token da Focus NFe recusado: confira em Fiscal > Configuração',
      });
      return;
    }
    if (res.http >= 400 && !res.body.status) {
      // Erro de validação ou referência já usada: a consulta pela referência diz o estado real.
      const cur = await this.focus.get(doc.environment, token, doc.ref, doc.kind).catch(() => null);
      if (cur && cur.http === 200 && cur.body.status) res = cur;
    }
    const st = await this.apply(job.tenantId, doc, res);
    if (st === 'processing') await this.enqueue(job.tenantId, doc.id, CHECK_JOB);
  }

  /** Emissor próprio: envia direto para a SEFAZ e aplica o que voltou como a resposta da Focus. */
  private async runEmitOwn(tenantId: string, doc: DocRow, s: SettingsRow | undefined) {
    if (!s?.enabled) {
      await this.setDoc(tenantId, doc.id, {
        status: 'error',
        last_error: 'Emissão fiscal desativada: configure em Fiscal > Configuração',
      });
      return;
    }
    const r = await this.emissor.emitir(tenantId, doc.id);
    switch (r.tipo) {
      case 'nada':
        return;
      case 'erro':
        await this.setDoc(
          tenantId,
          doc.id,
          { status: 'error', last_error: r.mensagem },
          undefined,
          ['pending'],
        );
        return;
      case 'esperar':
        // A nota não saiu: segue pendente, com o motivo na tela, e a fila tenta de novo.
        await this.setDoc(tenantId, doc.id, { last_error: r.mensagem }, undefined, ['pending']);
        await this.queue
          .add(
            EMIT_JOB,
            { tenantId, documentId: doc.id },
            { jobId: `${EMIT_JOB}-${doc.id}-${Date.now()}`, attempts: 5, delayMs: r.ms },
          )
          .catch((err: Error) => this.logger.error(`falha ao reagendar a nota: ${err.message}`));
        return;
      case 'consultar':
        await this.setDoc(
          tenantId,
          doc.id,
          { status: 'processing', last_error: r.mensagem },
          undefined,
          ['pending'],
        );
        await this.enqueue(tenantId, doc.id, CHECK_JOB);
        return;
      case 'resposta': {
        const fresh = (await this.load({ tenantId, documentId: doc.id })).doc ?? doc;
        const st = await this.apply(tenantId, fresh, r.res);
        if (st === 'processing') await this.enqueue(tenantId, doc.id, CHECK_JOB);
      }
    }
  }

  /** Emissor próprio: consulta pela chave a nota "processando" ou "cancelando". */
  private async runCheckOwn(tenantId: string, doc: DocRow, final: boolean) {
    const r = await this.emissor.consultar(tenantId, doc.id);
    if (r.tipo === 'sem_resposta') {
      if (final) {
        await this.setDoc(tenantId, doc.id, {
          last_error: `${r.mensagem}; use "Atualizar" mais tarde`,
        });
        return;
      }
      throw new Error(r.mensagem);
    }
    if (doc.status === 'cancelling') {
      if (r.tipo === 'resposta' && r.res.body.status === 'cancelado') {
        await this.apply(tenantId, doc, r.res);
        return;
      }
      // Autorizada lá: o cancelamento não chegou. Manda de novo (a SEFAZ voltou).
      try {
        const res = await this.emissor.cancelar(tenantId, doc.id, doc.cancel_reason ?? '');
        if (res.body.status === 'cancelado') await this.apply(tenantId, doc, res);
        else
          await this.setDoc(tenantId, doc.id, {
            status: 'authorized',
            cancel_reason: null,
            last_error: `Cancelamento recusado: ${res.body.mensagem_sefaz ?? ''}`.slice(0, 500),
          });
      } catch (err) {
        if (!(err instanceof EmissorIndisponivel) || final)
          await this.setDoc(tenantId, doc.id, {
            status: 'authorized',
            last_error: 'Cancelamento não confirmado pela SEFAZ: tente de novo',
          });
        else throw err;
      }
      return;
    }
    if (r.tipo === 'nao_chegou') {
      // A nota não chegou na SEFAZ: volta para a fila e sai com o mesmo número.
      await this.setDoc(
        tenantId,
        doc.id,
        { status: 'pending', last_error: 'A nota não chegou na SEFAZ: enviando de novo' },
        undefined,
        ['processing'],
      );
      await this.enqueue(tenantId, doc.id, EMIT_JOB, true);
      return;
    }
    await this.apply(tenantId, doc, r.res);
  }

  /** Consumidor de "fiscal.check": consulta a nota pela referência até sair de "processando". */
  async runCheck(job: TenantJob, _attempt: number, final: boolean) {
    const { doc, s } = await this.load(job);
    if (!doc) return;
    if (doc.status !== 'processing' && doc.status !== 'cancelling') return;
    if (doc.provider === 'comandou') return this.runCheckOwn(job.tenantId, doc, final);
    const token = this.token(job.tenantId, s, doc.environment);
    if (!token) {
      await this.setDoc(job.tenantId, doc.id, {
        last_error: 'Token indisponível para consultar a nota',
      });
      return;
    }
    let res: FocusResponse;
    try {
      res = await this.focus.get(doc.environment, token, doc.ref, doc.kind);
    } catch (err) {
      if (final) {
        await this.setDoc(job.tenantId, doc.id, { last_error: (err as Error).message });
        return;
      }
      throw err;
    }
    if (res.http === 404) {
      // A Focus não conhece a referência: nada foi emitido. Libera emitir de novo.
      if (doc.status === 'cancelling')
        await this.setDoc(job.tenantId, doc.id, {
          status: 'authorized',
          last_error: 'Cancelamento não confirmado',
        });
      else
        await this.setDoc(job.tenantId, doc.id, {
          status: 'error',
          last_error: 'A Focus NFe não recebeu a nota; emita de novo',
        });
      return;
    }
    if (doc.status === 'cancelling') {
      if (res.body.status === 'cancelado') await this.apply(job.tenantId, doc, res);
      else if (res.body.status === 'autorizado')
        await this.setDoc(job.tenantId, doc.id, {
          status: 'authorized',
          last_error: 'Cancelamento não confirmado pela SEFAZ',
        });
      return;
    }
    const st = await this.apply(job.tenantId, doc, res);
    if (st === 'processing') {
      if (final) {
        await this.setDoc(job.tenantId, doc.id, {
          last_error: 'SEFAZ ainda processando; use "Atualizar" mais tarde',
        });
        return;
      }
      throw new Error('nota ainda em processamento');
    }
  }

  /**
   * Consumidor de "fiscal.contingency": a NFC-e saiu em contingência offline e a Focus transmite
   * para a SEFAZ quando ela volta. Consulta até a nota ser recebida (ou recusada).
   */
  async runContingency(job: TenantJob, _attempt: number, final: boolean) {
    const { doc, s } = await this.load(job);
    if (!doc || doc.status !== 'authorized' || !doc.contingency || doc.contingency_settled_at)
      return;
    let res: FocusResponse;
    if (doc.provider === 'comandou') {
      // Emissor próprio: o Comandou mesmo transmite a nota (a mesma chave) quando a SEFAZ volta.
      try {
        res = await this.emissor.transmitirContingencia(job.tenantId, doc.id);
      } catch (err) {
        if (!final) throw err;
        await this.setDoc(job.tenantId, doc.id, {
          last_error:
            'A SEFAZ ainda não recebeu esta NFC-e emitida em contingência. O Comandou tenta de novo sozinho; se passar de 24 horas, fale com a contabilidade.',
        });
        return;
      }
      await this.apply(job.tenantId, doc, res);
      return;
    }
    const token = this.token(job.tenantId, s, doc.environment);
    if (!token) return;
    try {
      res = await this.focus.get(doc.environment, token, doc.ref, doc.kind);
    } catch (err) {
      if (final) return;
      throw err;
    }
    if (res.http !== 200 || !res.body.status) {
      if (final) return;
      throw new Error(`consulta da contingência respondeu ${res.http}`);
    }
    await this.apply(job.tenantId, doc, res);
    const settled =
      res.body.status !== 'autorizado' ||
      res.body.contingencia_offline_efetivada === true ||
      res.body.contingencia_offline_efetivada === 'true';
    if (!settled) {
      if (final) {
        await this.setDoc(job.tenantId, doc.id, {
          last_error:
            'A SEFAZ ainda não recebeu esta NFC-e emitida em contingência. Use "Atualizar" e, se passar de 24 horas, fale com a contabilidade.',
        });
        return;
      }
      throw new Error('contingência ainda não transmitida');
    }
  }

  // ------------------------------------------------------------------ cancelamento
  /** Cancela uma nota autorizada (NFC-e: até 30 minutos; NF-e: até 24 horas, na maioria dos estados). */
  async cancel(ctx: Ctx, id: string, reason: string) {
    const doc = await this.db.withTenant(ctx, async (tx) => {
      const d = await one<DocRow>(
        tx,
        `SELECT ${DOC_COLS} FROM fiscal_documents WHERE id = $1 FOR UPDATE`,
        [id],
      );
      if (!d) throw new NotFoundException('Nota não encontrada');
      if (d.status !== 'authorized')
        throw new ConflictException('Só nota autorizada pode ser cancelada');
      if (d.contingency && !d.contingency_settled_at)
        throw new ConflictException(
          'Nota emitida em contingência: espere a SEFAZ recebê-la para cancelar (use "Atualizar")',
        );
      await tx.$client.query(
        `UPDATE fiscal_documents SET status = 'cancelling', cancel_reason = $2, last_error = NULL WHERE id = $1`,
        [id, reason],
      );
      await this.audit.record(tx, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: `fiscal.${d.kind}_cancel_requested`,
        entity: 'fiscal_document',
        entityId: id,
        data: { reason },
        ip: ctx.ip,
      });
      return { ...d, cancel_reason: reason };
    });
    this.changed(ctx.tenantId, id, doc.order_id);
    if (doc.provider === 'comandou') return this.cancelOwn(ctx, doc, reason);
    const s = await this.db.withTenant(ctx, (tx) => this.settingsRow(tx));
    const token = this.token(ctx.tenantId, s, doc.environment);
    if (!token) {
      await this.setDoc(ctx.tenantId, id, {
        status: 'authorized',
        last_error: 'Token indisponível',
      });
      throw new UnprocessableEntityException('Token da Focus NFe indisponível');
    }
    let res: FocusResponse;
    try {
      res = await this.focus.cancel(doc.environment, token, doc.ref, reason, doc.kind);
    } catch (err) {
      if (!(err instanceof FocusUnavailableError)) throw err;
      // Resultado incerto: fica "cancelando" e a consulta decide.
      await this.setDoc(ctx.tenantId, id, { last_error: err.message });
      await this.enqueue(ctx.tenantId, id, CHECK_JOB);
      return this.get(ctx, id);
    }
    if (res.body.status === 'cancelado') {
      await this.apply(ctx.tenantId, doc, res);
      return this.get(ctx, id);
    }
    const msg =
      res.body.mensagem_sefaz ||
      [res.body.mensagem, ...(res.body.erros ?? []).map((e) => e.mensagem)]
        .filter(Boolean)
        .join('; ') ||
      `HTTP ${res.http}`;
    await this.setDoc(ctx.tenantId, id, {
      status: 'authorized',
      cancel_reason: null,
      last_error: `Cancelamento recusado: ${msg}`.slice(0, 500),
    });
    throw new UnprocessableEntityException(`Cancelamento recusado: ${msg}`);
  }

  /** Cancelamento pelo emissor próprio (evento 110111 direto na SEFAZ). */
  private async cancelOwn(ctx: Ctx, doc: DocRow, reason: string) {
    let res: FocusResponse;
    try {
      res = await this.emissor.cancelar(ctx.tenantId, doc.id, reason);
    } catch (err) {
      if (err instanceof EmissorIndisponivel) {
        // SEFAZ fora: fica "cancelando" e a consulta (ou o reenvio) decide.
        await this.setDoc(ctx.tenantId, doc.id, {
          last_error: 'A SEFAZ não respondeu agora: o cancelamento será enviado de novo',
        });
        await this.enqueue(ctx.tenantId, doc.id, CHECK_JOB);
        return this.get(ctx, doc.id);
      }
      const msg =
        err instanceof EmissorNaoConfigurado ? err.message : 'Não deu para cancelar a nota agora';
      await this.setDoc(ctx.tenantId, doc.id, {
        status: 'authorized',
        cancel_reason: null,
        last_error: msg,
      });
      throw new UnprocessableEntityException(msg);
    }
    if (res.body.status === 'cancelado') {
      await this.apply(ctx.tenantId, doc, res);
      return this.get(ctx, doc.id);
    }
    const msg = `${res.body.mensagem_sefaz ?? 'A SEFAZ recusou'}`;
    await this.setDoc(ctx.tenantId, doc.id, {
      status: 'authorized',
      cancel_reason: null,
      sefaz_status: res.body.status_sefaz != null ? String(res.body.status_sefaz) : null,
      sefaz_message: msg.slice(0, 500),
      last_error: `Cancelamento recusado: ${msg}`.slice(0, 500),
    });
    throw new UnprocessableEntityException(`Cancelamento recusado: ${msg}`);
  }

  // ------------------------------------------------------------------ CC-e e e-mail
  /** Carta de correção de uma NF-e autorizada (texto de 15 a 1000 caracteres, até 20 por nota). */
  async correction(ctx: Ctx, id: string, text: string) {
    const { doc, s, seq, before } = await this.db.withTenant(ctx, async (tx) => {
      const d = await one<DocRow>(tx, `SELECT ${DOC_COLS} FROM fiscal_documents WHERE id = $1`, [
        id,
      ]);
      if (!d) throw new NotFoundException('Nota não encontrada');
      if (d.kind !== 'nfe') throw new BadRequestException('Carta de correção só existe para NF-e');
      if (d.status !== 'authorized')
        throw new ConflictException('Só NF-e autorizada recebe carta de correção');
      const n = (await one<{ n: number }>(
        tx,
        `SELECT count(*)::int AS n FROM fiscal_events WHERE document_id = $1 AND kind = 'correction' AND status = 'authorized'`,
        [id],
      ))!.n;
      if (n >= 20) throw new ConflictException('A NF-e já tem 20 cartas de correção (o limite)');
      // A última carta vale por todas: o emissor próprio manda as anteriores junto.
      const before =
        d.provider === 'comandou'
          ? (
              await q<{ text: string }>(
                tx,
                `SELECT text FROM fiscal_events WHERE document_id = $1 AND kind = 'correction'
                    AND status = 'authorized' ORDER BY sequence, created_at`,
                [id],
              )
            ).map((r) => r.text)
          : [];
      return { doc: d, s: await this.settingsRow(tx), seq: n + 1, before };
    });
    let res: FocusResponse;
    if (doc.provider === 'comandou') {
      try {
        res = await this.emissor.cartaCorrecao(ctx.tenantId, id, text, seq, before);
      } catch (err) {
        if (err instanceof EmissorIndisponivel)
          throw new ServiceUnavailableException(
            'A SEFAZ não respondeu agora: tente a carta de correção daqui a pouco',
          );
        if (err instanceof EmissorNaoConfigurado)
          throw new UnprocessableEntityException(err.message);
        throw err;
      }
    } else {
      const token = this.token(ctx.tenantId, s, doc.environment);
      if (!token) throw new UnprocessableEntityException('Token da Focus NFe indisponível');
      try {
        res = await this.focus.correction(doc.environment, token, doc.ref, text);
      } catch (err) {
        throw new ServiceUnavailableException((err as Error).message);
      }
    }
    const ok = res.body.status === 'autorizado';
    const msg =
      res.body.mensagem_sefaz ??
      [res.body.mensagem, ...(res.body.erros ?? []).map((e) => e.mensagem)]
        .filter(Boolean)
        .join('; ');
    await this.db.withTenant(ctx, async (tx) => {
      await tx.$client.query(
        `INSERT INTO fiscal_events (tenant_id, document_id, kind, sequence, text, status, sefaz_status,
            sefaz_message, xml_path, pdf_path, created_by)
         VALUES ($1,$2,'correction',$3,$4,$5,$6,$7,$8,$9,$10)`,
        [
          ctx.tenantId,
          id,
          res.body.numero_carta_correcao ?? seq,
          text,
          ok ? 'authorized' : 'rejected',
          res.body.status_sefaz != null ? String(res.body.status_sefaz) : null,
          msg || null,
          res.body.caminho_xml_carta_correcao ?? null,
          res.body.caminho_pdf_carta_correcao ?? null,
          ctx.userId,
        ],
      );
      await this.audit.record(tx, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: ok ? 'fiscal.nfe_corrected' : 'fiscal.nfe_correction_rejected',
        entity: 'fiscal_document',
        entityId: id,
        data: { text, message: msg },
        ip: ctx.ip,
      });
    });
    this.changed(ctx.tenantId, id, doc.order_id);
    if (!ok)
      throw new UnprocessableEntityException(
        `Carta de correção recusada: ${msg || `HTTP ${res.http}`}`,
      );
    return this.detail(ctx, id);
  }

  /** Manda o DANFE e o XML de uma nota autorizada para os e-mails informados (a Focus envia). */
  async email(ctx: Ctx, id: string, emails: string[]) {
    const { doc, s } = await this.db.withTenant(ctx, async (tx) => {
      const d = await one<DocRow>(tx, `SELECT ${DOC_COLS} FROM fiscal_documents WHERE id = $1`, [
        id,
      ]);
      if (!d) throw new NotFoundException('Nota não encontrada');
      if (!['authorized', 'cancelled'].includes(d.status))
        throw new ConflictException('Só nota autorizada ou cancelada pode ser enviada');
      return { doc: d, s: await this.settingsRow(tx) };
    });
    if (doc.provider === 'comandou') {
      await this.emailOwn(ctx.tenantId, id, emails, ctx.userId ?? null);
      return { ok: true };
    }
    const token = this.token(ctx.tenantId, s, doc.environment);
    if (!token) throw new UnprocessableEntityException('Token da Focus NFe indisponível');
    let res: FocusResponse;
    try {
      res = await this.focus.email(doc.environment, token, doc.ref, emails, doc.kind);
    } catch (err) {
      throw new ServiceUnavailableException((err as Error).message);
    }
    const ok = res.http < 300;
    await this.db.withTenant(ctx, (tx) =>
      tx.$client.query(
        `INSERT INTO fiscal_events (tenant_id, document_id, kind, text, status, sefaz_message, created_by)
         VALUES ($1,$2,'email',$3,$4,$5,$6)`,
        [
          ctx.tenantId,
          id,
          emails.join(', '),
          ok ? 'sent' : 'error',
          res.body.mensagem ?? null,
          ctx.userId,
        ],
      ),
    );
    if (!ok)
      throw new UnprocessableEntityException(
        `A Focus NFe não enviou o e-mail: ${res.body.mensagem ?? `HTTP ${res.http}`}`,
      );
    return { ok: true };
  }

  /**
   * E-mail da nota do emissor próprio: o XML com o protocolo anexado e o link de consulta. Sai
   * pelo e-mail do Comandou, com o nome do restaurante no remetente.
   */
  private async emailOwn(tenantId: string, id: string, emails: string[], userId: string | null) {
    const info = await this.db.withTenant({ tenantId }, async (tx) => {
      const d = await one<{
        kind: FiscalKind;
        number: string | null;
        series: string | null;
        access_key: string | null;
        consult_url: string | null;
        total: string;
        status: FiscalStatus;
      }>(
        tx,
        `SELECT kind, number, series, access_key, consult_url, total::text, status
           FROM fiscal_documents WHERE id = $1`,
        [id],
      );
      const s = await this.settingsRow(tx);
      const xml = d ? await this.emissor.xmlDaNota(tx, id) : null;
      // Logo da loja no topo (sem logo, o ícone da aba; sem os dois, só o nome).
      const logo = await one<{ type: string; bytes: Buffer }>(
        tx,
        `SELECT m.content_type AS type, m.bytes FROM tenant_store_settings st
           JOIN media m ON m.id = COALESCE(st.logo_image_id, st.favicon_image_id)`,
      );
      return { d, s, xml, logo };
    });
    const { d, s, xml } = info;
    const logo = await logoAttachment(info.logo);
    if (!d || !xml) throw new ConflictException('A nota ainda não tem o XML para mandar');
    // NF-e: o DANFE em PDF vai junto (quem compra com NF-e costuma pedir o PDF).
    const pdf = d.kind === 'nfe' ? await this.danfeOf(xml, d.status === 'cancelled') : null;
    const store = s?.company?.nomeFantasia || s?.company?.nome || 'Restaurante';
    const label = `${d.kind === 'nfe' ? 'NF-e' : 'NFC-e'} ${d.number ?? ''}`.trim();
    const key = (d.access_key ?? '').replace(/^NFe/i, '');
    const mailContent = ownNoteEmail({
      store,
      label,
      total: d.total,
      accessKey: key,
      consultUrl: d.consult_url,
      cancelled: d.status === 'cancelled',
      pdf: !!pdf,
      logo: logo ? `cid:${STORE_LOGO_CID}` : null,
      assets: siteUrlOf(this.env),
    });
    let ok = true;
    let message: string | null = null;
    try {
      await this.mail.send({
        kind: 'fiscal.note',
        tenantId,
        from: { name: store },
        to: emails.map((email) => ({ email })),
        ...mailContent,
        attachments: [
          {
            filename: `${d.kind}-${d.series ?? '2'}-${d.number ?? ''}-${key}.xml`,
            contentType: 'application/xml',
            data: Buffer.from(xml, 'utf8'),
          },
          ...(pdf
            ? [
                {
                  filename: `danfe-${d.series ?? '2'}-${d.number ?? ''}-${key}.pdf`,
                  contentType: 'application/pdf',
                  data: pdf,
                },
              ]
            : []),
          ...(logo ? [logo] : []),
        ],
      });
    } catch (err) {
      ok = false;
      message = (err as Error).message.slice(0, 300);
    }
    await this.db.withTenant({ tenantId }, (tx) =>
      tx.$client.query(
        `INSERT INTO fiscal_events (tenant_id, document_id, kind, text, status, sefaz_message, created_by)
         VALUES ($1,$2,'email',$3,$4,$5,$6)`,
        [tenantId, id, emails.join(', '), ok ? 'sent' : 'error', message, userId],
      ),
    );
    if (!ok)
      throw new UnprocessableEntityException('O e-mail da nota não saiu agora: tente de novo');
  }

  /** DANFE em PDF da NF-e (null se o XML não abrir: o e-mail segue só com o XML). */
  private async danfeOf(xml: string, cancelled: boolean): Promise<Buffer | null> {
    try {
      return Buffer.from(await danfePdf(xml, { cancelada: cancelled }));
    } catch (err) {
      this.logger.warn(`DANFE da NF-e não saiu: ${(err as Error).message}`);
      return null;
    }
  }

  /** DANFE em PDF de uma NF-e do emissor próprio (autorizada ou cancelada). */
  async ownDanfe(ctx: Ctx, id: string) {
    const r = await this.db.withTenant(ctx, async (tx) => {
      const d = await one<{
        kind: FiscalKind;
        number: string | null;
        series: string | null;
        access_key: string | null;
        provider: FiscalProvider;
        status: FiscalStatus;
      }>(
        tx,
        `SELECT kind, number, series, access_key, provider, status
           FROM fiscal_documents WHERE id = $1`,
        [id],
      );
      if (!d || d.provider !== 'comandou' || d.kind !== 'nfe')
        throw new NotFoundException('Nota não encontrada');
      if (!['authorized', 'cancelling', 'cancelled'].includes(d.status))
        throw new ConflictException('O DANFE sai depois que a SEFAZ autoriza a nota');
      return { d, xml: await this.emissor.xmlDaNota(tx, id) };
    });
    if (!r.xml) throw new NotFoundException('A nota ainda não tem XML');
    const key = (r.d.access_key ?? '').replace(/^NFe/i, '');
    return {
      name: `danfe-${r.d.series ?? '2'}-${r.d.number ?? ''}-${key}.pdf`,
      data: Buffer.from(await danfePdf(r.xml, { cancelada: r.d.status === 'cancelled' })),
    };
  }

  /**
   * XML de uma nota do emissor próprio para baixar (o nfeProc; na contingência ainda não
   * transmitida, a nota assinada) ou de um evento dela (cancelamento, carta de correção).
   */
  async ownXml(ctx: Ctx, id: string, event?: { type: string; sequence: number }) {
    return this.db.withTenant(ctx, async (tx) => {
      const d = await one<{
        kind: FiscalKind;
        number: string | null;
        series: string | null;
        access_key: string | null;
        provider: FiscalProvider;
      }>(
        tx,
        `SELECT kind, number, series, access_key, provider FROM fiscal_documents WHERE id = $1`,
        [id],
      );
      if (!d || d.provider !== 'comandou') throw new NotFoundException('Nota não encontrada');
      const key = (d.access_key ?? '').replace(/^NFe/i, '');
      const base = `${d.kind}-${d.series ?? '2'}-${d.number ?? ''}-${key}`;
      if (event) {
        const ev = (await lerEventos(tx, id)).find(
          (e) => e.eventType === event.type && e.sequence === event.sequence,
        );
        if (!ev) throw new NotFoundException('Evento sem XML guardado');
        return { name: `${base}-evento-${event.type}-${event.sequence}.xml`, data: ev.xml };
      }
      const xml = await this.emissor.xmlDaNota(tx, id);
      if (!xml) throw new NotFoundException('A nota ainda não tem XML');
      return { name: `${base}.xml`, data: xml };
    });
  }
}
