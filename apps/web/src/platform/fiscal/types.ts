/** Tipos do Super Admin › Emissor fiscal (respostas de /platform/fiscal-emitter). */

/**
 * O que falta para o emissor do Comandou, com o lugar onde arrumar: `focus` é o campo em
 * Fiscal › Configuração do restaurante; `null` é coisa do servidor (Credenciais).
 */
export interface MissingItem {
  key: 'cnpj' | 'empresa' | 'uf' | 'ibge' | 'certificado' | 'chave';
  text: string;
  focus: string | null;
}

export type EmitterProvider = 'focus' | 'comandou';
export type EmitterKind = 'nfce' | 'nfe';

export interface EmitterConfig {
  enabled: boolean;
  defaultProvider: EmitterProvider;
  series: number;
  respTec: { cnpj: string; contact: string; email: string; phone: string };
  respTecComplete: boolean;
  /** Só o estado, o id e quando: o código nunca volta. */
  csrt: { uf: string; id: string; updatedAt: string }[];
  respTecRequired: string[];
  csrtRequired: string[];
  keyConfigured: boolean;
  simulated: boolean;
  updatedAt: string | null;
}

export interface EmitterKindState {
  provider: EmitterProvider;
  inFlight: number;
  pendingContingency: number;
  focusSeries: number;
  ownSeries: number;
  ownNext: number;
  blockers: string[];
  warnings: string[];
  preview: string;
}

export interface EmitterTenantState {
  tenantId: string;
  name: string;
  configured: boolean;
  fiscalEnabled: boolean;
  environment: 'homologacao' | 'producao';
  uf: string | null;
  cnpj: string | null;
  own: {
    certificate: boolean;
    certificateValidUntil: string | null;
    certificateSubject: string | null;
    cscHomolog: boolean;
    cscProd: boolean;
    ibgeCode: string | null;
    pausedUntil: string | null;
    missing: string[];
    missingItems: MissingItem[];
  };
  platformEnabled: boolean;
  kinds: Record<EmitterKind, EmitterKindState>;
  changed?: boolean;
  undo?: { kind: EmitterKind; provider: EmitterProvider } | null;
}

// ------------------------------------------------------------------ painel (0.376)

export type PanelLevel = 'bad' | 'warn' | 'info';

export type PanelAction =
  | {
      kind: 'tab';
      tab: 'recusas' | 'estados' | 'certificados' | 'config' | 'restaurantes';
      label: string;
    }
  | { kind: 'tenant'; tenantId: string; label: string }
  | { kind: 'unpause'; tenantId: string; label: string }
  | { kind: 'notify'; tenantId: string; where: EmitterProvider; label: string }
  | { kind: 'check'; label: string };

export interface PanelAlert {
  key: string;
  level: PanelLevel;
  text: string;
  action: PanelAction;
  whatsapp: boolean;
}

export interface PanelTenant {
  tenantId: string;
  name: string;
  slug: string;
  status: string;
  enabled: boolean;
  nfeEnabled: boolean;
  environment: 'homologacao' | 'producao';
  uf: string | null;
  providers: Record<EmitterKind, EmitterProvider>;
  own: {
    certificate: boolean;
    certUntil: string | null;
    cscHomolog: boolean;
    cscProd: boolean;
    pausedUntil: string | null;
    missing: string[];
    missingItems: MissingItem[];
  };
  focus: { certUntil: string | null; cscHomolog: boolean; cscProd: boolean };
  docs: {
    today: number;
    okToday: number;
    badToday: number;
    inFlight: number;
    contingencyPending: number;
    contingencyOldest: string | null;
    lastAt: string | null;
  };
  lastError: { code: string; title: string; at: string; provider: EmitterProvider } | null;
}

export interface PanelCert {
  tenantId: string;
  name: string;
  where: EmitterProvider;
  validUntil: string;
  daysLeft: number;
  threshold: 30 | 15 | 7 | 0 | null;
  level: PanelLevel | 'ok';
  inUse: boolean;
  lastNotice: { at: string; emailed: boolean; by: string | null } | null;
}

export interface ProviderToday {
  total: number;
  ok: number;
  bad: number;
  avgSecs: number | null;
}

export interface FiscalPanel {
  generatedAt: string;
  platform: {
    enabled: boolean;
    defaultProvider: EmitterProvider;
    simulated: boolean;
    respTecComplete: boolean;
  };
  today: Record<EmitterProvider, ProviderToday>;
  rejections: { last24h: number; avgPerDay: number };
  contingency: { pending: number; tenants: number; oldest: string | null };
  counts: { tenants: number; own: number; focus: number };
  alerts: PanelAlert[];
  tenants: PanelTenant[];
  certificates: PanelCert[];
  unreadable: string[];
}

export type RejectionPeriod = 'hoje' | '7d' | '30d';

export interface RejectionGroup {
  code: string;
  known: boolean;
  title: string;
  detail: string;
  fixWhere: string | null;
  total: number;
  today: number;
  lastAt: string;
  example: string | null;
  providers: Record<EmitterProvider, number>;
  kinds: Record<EmitterKind, number>;
  tenants: { tenantId: string; name: string; n: number }[];
}

export interface RejectionsResponse {
  period: RejectionPeriod;
  total: number;
  unknown: number;
  groups: RejectionGroup[];
}

export interface StateRule<T> {
  valor: T;
  fonte: string;
  link?: string;
  conferidoEm: string | null;
  situacao: 'conferido' | 'a_conferir';
  nota?: string;
}

export interface SefazStatusRow {
  uf: string;
  model: '55' | '65';
  environment: 'homologacao' | 'producao';
  state: 'ok' | 'slow' | 'down' | 'off';
  cStat: string | null;
  motive: string | null;
  ms: number | null;
  checkedAt: string;
  downSince: string | null;
  lastOkAt: string | null;
  simulated: boolean;
  stale: boolean;
}

export interface StateRow {
  uf: string;
  nome: string;
  codigo: number;
  autorizadorNfce: string;
  autorizadorNfe: string;
  svc: 'SVCAN' | 'SVCRS';
  qr: Record<'homologacao' | 'producao', { url: string; versao: number }>;
  urlChave: Record<'homologacao' | 'producao', string>;
  regras: {
    cancelarNfceMinutos: StateRule<number>;
    cancelarNfeHoras: StateRule<number>;
    cancelamentoPorSubstituicao: StateRule<boolean | null>;
    inutilizacao: StateRule<boolean>;
    inutilizarAte: StateRule<string>;
    responsavelTecnico: StateRule<'exigido' | 'aceito'>;
    csrt: StateRule<'exigido' | 'nao_exigido'>;
    contingenciaOffline: StateRule<{ permitida: boolean; transmitirEmHoras: number }>;
    csc: StateRule<{ comoObter: string; porServico: boolean }>;
    cscHomologacaoSeparado: StateRule<boolean | null>;
  };
  aConferir: number;
  tenants: { own: number; focus: number };
  status: SefazStatusRow[];
}

export interface StatesResponse {
  intervalSeconds: number;
  simulated: boolean;
  states: StateRow[];
}

export type CalendarStatus = 'acompanhando' | 'pendente' | 'pronto' | 'nao_afeta';

export interface CalendarItem {
  id: string;
  code: string;
  title: string;
  scope: 'nfce' | 'nfe' | 'ambos';
  homologAt: string | null;
  productionAt: string | null;
  whatChanges: string;
  comandouChange: string;
  emitterKey: string | null;
  status: CalendarStatus;
  sourceUrl: string | null;
  updatedBy: 'inicial' | 'daily' | 'admin';
  updatedAt: string;
  daysToNext: number | null;
  ticket: {
    id: string;
    number: number | null;
    title: string | null;
    state: string | null;
    tenantId: string | null;
  } | null;
}

/** Leitura diária do emissor fiscal (daily das 7h), como a API grava em `report`. */
export interface DailyReport {
  day: string;
  summary: string[];
  notes: {
    code: string;
    title: string;
    scope: 'nfce' | 'nfe' | 'ambos' | 'nenhum';
    whatChanges: string;
    homologAt: string | null;
    productionAt: string | null;
    comandouChange: string;
    source: { id: string; label: string; url: string } | null;
  }[];
  sources: {
    id: string;
    label: string;
    url: string;
    ok: boolean;
    error: string | null;
    changed: boolean;
    firstRead: boolean;
    news: number;
    moc?: string | null;
  }[];
  numbers: string[];
  calendar: {
    code: string;
    field: 'homologacao' | 'producao' | 'nova';
    from: string | null;
    to: string | null;
  }[];
  skipped: { code: string; field: 'homologacao' | 'producao'; value: string; reason: string }[];
  tickets: { id: string; number: number; title: string; existing: boolean }[];
  ai: {
    used: boolean;
    reason: string;
    error: string | null;
    model: string | null;
    tokens: number;
    costUsd: number;
  };
}

export interface DailyDay {
  day: string;
  status: 'running' | 'done' | 'failed';
  startedAt: string;
  finishedAt: string | null;
  trigger: 'agenda' | 'painel';
  report: DailyReport | null;
  error: string | null;
}

export interface DailyHistory {
  hour: number;
  scheduled: boolean;
  days: DailyDay[];
  sources: {
    id: string;
    label: string;
    url: string;
    optional: boolean;
    ok: boolean | null;
    error: string | null;
    checkedAt: string | null;
    changedAt: string | null;
    moc?: string | null;
  }[];
}

/** Uma pergunta do Pergunte à IA. */
export interface AskItem {
  id: string;
  chatId: string | null;
  question: string;
  answer: string | null;
  citations: string[];
  web: boolean;
  error: string | null;
  at: string;
}

/** Uma conversa do Pergunte à IA (o título é a primeira mensagem). */
export interface AskChat {
  id: string;
  title: string;
  at: string;
  count: number;
}

export interface AskQuota {
  limit: number;
  remaining: number;
  nextAt: string | null;
}

export interface AskList extends AskQuota {
  chats: AskChat[];
}

export interface AskThread {
  chat: AskChat;
  items: AskItem[];
}
