import type { Pendencia } from '../fiscal/emissor/pendencias';
import { explainFiscalError, isKnownFiscalCode, type FiscalIssue } from '@comandou/shared';
import { regrasDoEstado, UF_NOMES, type Uf } from '@comandou/shared/sefaz';

/**
 * Regras puras do Super Admin › Emissor fiscal: o que é alerta (e quais viram aviso no WhatsApp
 * do Super Admin), as recusas agrupadas e os certificados por validade. Tudo a partir do retrato
 * que o `PlatformFiscalPanelService` lê dos bancos (sem segredo e sem dado de cliente).
 */

export type Provider = 'focus' | 'comandou';
export type Kind = 'nfce' | 'nfe';
export type Env = 'homologacao' | 'producao';
export type Level = 'bad' | 'warn' | 'info';

/** Um restaurante com a nota fiscal configurada, como o painel vê. */
export interface PanelTenant {
  tenantId: string;
  name: string;
  slug: string;
  status: string;
  enabled: boolean;
  nfeEnabled: boolean;
  environment: Env;
  uf: Uf | null;
  providers: Record<Kind, Provider>;
  own: {
    certificate: boolean;
    certUntil: string | null;
    cscHomolog: boolean;
    cscProd: boolean;
    pausedUntil: string | null;
    missing: string[];
    /** O mesmo `missing`, com o campo onde se arruma (link na tela). */
    missingItems: Pendencia[];
  };
  /** Certificado e CSC guardados na Focus NFe (validade quando o Comandou sabe). */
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
  lastError: { code: string; title: string; at: string; provider: Provider } | null;
}

/** Situação gravada da SEFAZ de um estado (tabela platform_sefaz_status). */
export interface SefazState {
  uf: Uf;
  model: '55' | '65';
  environment: Env;
  state: 'ok' | 'slow' | 'down' | 'off';
  cStat: string | null;
  motive: string | null;
  ms: number | null;
  checkedAt: string;
  downSince: string | null;
  lastOkAt: string | null;
  simulated: boolean;
}

export type AlertAction =
  | {
      kind: 'tab';
      tab: 'recusas' | 'estados' | 'certificados' | 'config' | 'restaurantes';
      label: string;
    }
  | { kind: 'tenant'; tenantId: string; label: string }
  | { kind: 'unpause'; tenantId: string; label: string }
  | { kind: 'notify'; tenantId: string; where: Provider; label: string }
  | { kind: 'check'; label: string };

export interface PanelAlert {
  /** Chave estável enquanto o problema dura (o aviso do WhatsApp sai uma vez por chave). */
  key: string;
  level: Level;
  text: string;
  action: AlertAction;
  /** Urgente: vira aviso no WhatsApp do Super Admin. */
  whatsapp: boolean;
}

export interface PanelInput {
  now: number;
  /** AAAA-MM-DD de hoje em Brasília (chave do aviso de recusas). */
  today: string;
  platformEnabled: boolean;
  respTecComplete: boolean;
  csrtUfs: Set<string>;
  tenants: PanelTenant[];
  states: SefazState[];
  rejections: { last24h: number; previous7d: number };
}

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** Contingência mais velha que isto: aviso urgente (a regra é transmitir em até 24 horas). */
export const CONTINGENCY_URGENT_MS = 20 * HOUR;
/** Contingência mais velha que isto já aparece na Visão geral. */
export const CONTINGENCY_WARN_MS = 2 * HOUR;
/** A consulta da SEFAZ que não roda há tanto tempo merece uma olhada. */
export const STATUS_STALE_MS = 20 * 60_000;
/** Resposta mais lenta que isto é "devagar" (a SEFAZ responde em 1 a 3 s). */
export const SLOW_MS = 5_000;
/** Recusas nas últimas 24 h acima do normal: pelo menos isto e o dobro da média dos 7 dias. */
export const REJECTIONS_MIN = 5;

export const KIND_LABEL: Record<Kind, string> = { nfce: 'NFC-e', nfe: 'NF-e' };
const MODEL_KIND: Record<'55' | '65', Kind> = { '55': 'nfe', '65': 'nfce' };
const ENV_LABEL: Record<Env, string> = { homologacao: 'homologação', producao: 'produção' };

const brTime = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
const brDay = (iso: string) =>
  new Date(iso).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
/** "1 dia" / "3 dias": nada de "dia(s)" nos avisos. */
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
/** 0,1 com vírgula, como se escreve no Brasil. */
const decimal = (n: number) =>
  n.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** Restaurante que emite (alguma parte) pelo emissor do Comandou. */
export const usesOwn = (t: PanelTenant) =>
  t.enabled &&
  (t.providers.nfce === 'comandou' || (t.nfeEnabled && t.providers.nfe === 'comandou'));

/** Faixa de aviso do certificado: 30, 15 ou 7 dias antes, ou vencido (0). */
export function certThreshold(daysLeft: number): 30 | 15 | 7 | 0 | null {
  if (daysLeft < 0) return 0;
  if (daysLeft <= 7) return 7;
  if (daysLeft <= 15) return 15;
  if (daysLeft <= 30) return 30;
  return null;
}

export interface CertRow {
  tenantId: string;
  name: string;
  where: Provider;
  validUntil: string;
  daysLeft: number;
  threshold: 30 | 15 | 7 | 0 | null;
  level: Level | 'ok';
  /** O restaurante usa este certificado agora (emite por aquele provedor). */
  inUse: boolean;
}

/** Certificados por validade (o mais perto de vencer primeiro). */
export function certificates(tenants: PanelTenant[], now: number): CertRow[] {
  const out: CertRow[] = [];
  const push = (t: PanelTenant, where: Provider, until: string | null, inUse: boolean) => {
    if (!until) return;
    const daysLeft = Math.floor((new Date(until).getTime() - now) / DAY);
    const threshold = certThreshold(daysLeft);
    out.push({
      tenantId: t.tenantId,
      name: t.name,
      where,
      validUntil: until,
      daysLeft,
      threshold,
      level:
        threshold === null ? 'ok' : threshold <= 7 ? 'bad' : threshold === 15 ? 'warn' : 'info',
      inUse,
    });
  };
  for (const t of tenants) {
    const own = usesOwn(t);
    if (t.own.certificate) push(t, 'comandou', t.own.certUntil, own);
    push(
      t,
      'focus',
      t.focus.certUntil,
      t.enabled && (t.providers.nfce === 'focus' || (t.nfeEnabled && t.providers.nfe === 'focus')),
    );
  }
  return out.sort((a, b) => a.validUntil.localeCompare(b.validUntil));
}

/** Tudo que precisa de atenção, do mais urgente ao menos. */
export function panelAlerts(i: PanelInput): PanelAlert[] {
  const out: PanelAlert[] = [];
  const own = i.tenants.filter(usesOwn);

  // SEFAZ do estado (só onde há restaurante emitindo pelo Comandou naquele ambiente e modelo).
  const using = (s: SefazState) =>
    own.filter(
      (t) =>
        t.uf === s.uf &&
        t.environment === s.environment &&
        t.providers[MODEL_KIND[s.model]] === 'comandou',
    );
  for (const s of i.states) {
    const who = using(s);
    if (!who.length) continue;
    const label = `SEFAZ de ${s.uf} (${s.model === '65' ? 'NFC-e' : 'NF-e'}, ${ENV_LABEL[s.environment]})`;
    if (s.state === 'down' || s.state === 'off')
      out.push({
        key: `sefaz:${s.uf}:${s.model}:${s.environment}:${s.downSince ?? s.checkedAt}`,
        level: 'bad',
        text:
          s.state === 'off'
            ? `${label}: serviço desativado. ${plural(who.length, 'restaurante afetado', 'restaurantes afetados')}.`
            : `${label} fora do ar desde ${brTime(s.downSince ?? s.checkedAt)}${s.motive ? ` (${s.motive})` : ''}. ${plural(who.length, 'restaurante', 'restaurantes')} em contingência.`,
        action: { kind: 'check', label: 'Conferir agora' },
        whatsapp: true,
      });
    else if (s.state === 'slow')
      out.push({
        key: `sefaz:slow:${s.uf}:${s.model}:${s.environment}`,
        level: 'info',
        text: `${label} respondendo devagar (${decimal((s.ms ?? 0) / 1000)} s).`,
        action: { kind: 'tab', tab: 'estados', label: 'Ver estados' },
        whatsapp: false,
      });
    if (i.now - new Date(s.checkedAt).getTime() > STATUS_STALE_MS)
      out.push({
        key: `sefaz:stale:${s.uf}:${s.model}:${s.environment}`,
        level: 'info',
        text: `A consulta da ${label} não roda desde ${brTime(s.checkedAt)}.`,
        action: { kind: 'check', label: 'Conferir agora' },
        whatsapp: false,
      });
  }

  // Contingência perto do prazo de 24 horas.
  for (const t of i.tenants) {
    const old = t.docs.contingencyOldest;
    if (!old || !t.docs.contingencyPending) continue;
    const age = i.now - new Date(old).getTime();
    if (age < CONTINGENCY_WARN_MS) continue;
    const urgent = age >= CONTINGENCY_URGENT_MS;
    out.push({
      key: `fiscalcont:${t.tenantId}:${old}`,
      level: urgent ? 'bad' : 'warn',
      text: `${t.name}: ${t.docs.contingencyPending} NFC-e em contingência sem transmitir, a mais antiga há ${Math.floor(age / HOUR)} h (o prazo é 24 h).`,
      action: { kind: 'tenant', tenantId: t.tenantId, label: 'Abrir o restaurante' },
      whatsapp: urgent,
    });
  }

  // Recusas acima do normal.
  const avg = i.rejections.previous7d / 7;
  if (i.rejections.last24h >= REJECTIONS_MIN && i.rejections.last24h > Math.max(3, avg * 2))
    out.push({
      key: `fiscalrej:${i.today}`,
      level: 'warn',
      text: `${i.rejections.last24h} notas recusadas nas últimas 24 h (média de ${decimal(avg)} por dia nos 7 dias antes).`,
      action: { kind: 'tab', tab: 'recusas', label: 'Ver recusas' },
      whatsapp: true,
    });

  // Certificado vencendo (só o que está em uso).
  for (const c of certificates(i.tenants, i.now)) {
    if (!c.inUse || c.threshold === null) continue;
    const where = c.where === 'comandou' ? 'emissor do Comandou' : 'Focus NFe';
    out.push({
      key: `fiscalcert:${c.tenantId}:${c.where}:${c.threshold}:${c.validUntil.slice(0, 10)}`,
      level: c.threshold <= 7 ? 'bad' : c.threshold === 15 ? 'warn' : 'info',
      text:
        c.threshold === 0
          ? `${c.name}: o certificado digital (${where}) venceu em ${brDay(c.validUntil)}.`
          : `${c.name}: o certificado digital (${where}) ${c.daysLeft === 0 ? 'vence hoje' : `vence em ${plural(c.daysLeft, 'dia', 'dias')}`}, ${brDay(c.validUntil)}.`,
      action: {
        kind: 'notify',
        tenantId: c.tenantId,
        where: c.where,
        label: 'Avisar o restaurante',
      },
      whatsapp: true,
    });
  }

  // Estado que exige responsável técnico ou CSRT, sem cadastro (toda nota seria recusada).
  const ownUfs = [...new Set(own.map((t) => t.uf).filter((u): u is Uf => !!u))].sort();
  for (const uf of ownUfs) {
    const r = regrasDoEstado(uf);
    if (r.responsavelTecnico.valor === 'exigido' && !i.respTecComplete)
      out.push({
        key: `fiscalresp:${uf}`,
        level: 'bad',
        text: `${UF_NOMES[uf]} exige o responsável técnico na nota e ele não está completo.`,
        action: { kind: 'tab', tab: 'config', label: 'Abrir a configuração' },
        whatsapp: true,
      });
    if (r.csrt.valor === 'exigido' && !i.csrtUfs.has(uf))
      out.push({
        key: `fiscalcsrt:${uf}`,
        level: 'bad',
        text: `${UF_NOMES[uf]} exige o CSRT e ele não está cadastrado: as notas de lá são recusadas.`,
        action: { kind: 'tab', tab: 'config', label: 'Cadastrar o CSRT' },
        whatsapp: true,
      });
  }

  // SEFAZ pediu para esperar (656) e restaurante com algo faltando.
  for (const t of own) {
    if (t.own.pausedUntil && new Date(t.own.pausedUntil).getTime() > i.now)
      out.push({
        key: `fiscalpause:${t.tenantId}:${t.own.pausedUntil}`,
        level: 'warn',
        text: `${t.name}: a SEFAZ pediu para esperar (consumo indevido, 656). Nada sai até ${brTime(t.own.pausedUntil)}.`,
        action: { kind: 'unpause', tenantId: t.tenantId, label: 'Tirar a pausa' },
        whatsapp: false,
      });
    if (t.own.missing.length)
      out.push({
        key: `fiscalmissing:${t.tenantId}`,
        level: 'warn',
        text: `${t.name} emite pelo Comandou, mas falta ${t.own.missing.join(', ')}.`,
        action: { kind: 'tenant', tenantId: t.tenantId, label: 'Abrir o restaurante' },
        whatsapp: false,
      });
  }

  if (!i.platformEnabled && own.length)
    out.push({
      key: 'fiscaloff',
      level: 'info',
      text: `O emissor do Comandou está desligado, mas ${own.length === 1 ? '1 restaurante segue' : `${own.length} restaurantes seguem`} emitindo por ele.`,
      action: { kind: 'tab', tab: 'config', label: 'Abrir a configuração' },
      whatsapp: false,
    });

  const order: Record<Level, number> = { bad: 0, warn: 1, info: 2 };
  return out.sort((a, b) => order[a.level] - order[b.level]);
}

// ---------------------------------------------------------------------------- recusas

/** Onde corrigir cada tipo de recusa, em palavras da tela do restaurante. */
export const FIX_WHERE: Record<NonNullable<FiscalIssue['fix']>, string> = {
  recipient: 'No pedido: dados do cliente (CPF/CNPJ, nome, endereço)',
  items: 'No cardápio: dados fiscais dos itens (NCM, unidade)',
  rules: 'Fiscal › Padrões: CST/CSOSN, CFOP e IBS/CBS',
  settings: 'Fiscal › Configuração: dados da empresa, IE e CSC',
  payment: 'No pedido: formas de pagamento',
  certificate: 'Fiscal › Configuração: certificado digital A1',
  retry: 'Na nota: Atualizar ou emitir de novo',
  none: 'Nada no Comandou: SEFAZ ou contabilidade do restaurante',
};

/** Texto da SEFAZ para o painel: uma linha, curto, sem número de CPF/CNPJ nem e-mail. */
export function sefazText(s: string | null | undefined): string {
  return (s ?? '')
    .replace(/\s+/g, ' ')
    .replace(/\S+@\S+/g, '***')
    .replace(/(?<![\dA-Z])(\d{11}|[\dA-Z]{12}\d{2}|\d{3}\.\d{3}\.\d{3}-\d{2})(?![\dA-Z])/g, '***')
    .trim()
    .slice(0, 240);
}

export interface RejectionRow {
  tenantId: string;
  provider: Provider;
  kind: Kind;
  code: string;
  /** Quantas nos últimos 30 dias, 7 dias, 24 horas e hoje. */
  n30: number;
  n7: number;
  n24: number;
  today: number;
  lastAt: string;
  message: string | null;
}

export type RejectionPeriod = 'hoje' | '24h' | '7d' | '30d';
const PERIOD_COUNT: Record<RejectionPeriod, (r: RejectionRow) => number> = {
  hoje: (r) => r.today,
  '24h': (r) => r.n24,
  '7d': (r) => r.n7,
  '30d': (r) => r.n30,
};

/** Título que o `explainFiscalError` dá quando não reconhece nada. */
const GENERIC_TITLE = 'A SEFAZ recusou a nota';

export interface RejectionGroup {
  code: string;
  /** O Comandou já sabe explicar este código. */
  known: boolean;
  title: string;
  detail: string;
  fixWhere: string | null;
  total: number;
  today: number;
  lastAt: string;
  example: string | null;
  providers: Record<Provider, number>;
  kinds: Record<Kind, number>;
  tenants: { tenantId: string; name: string; n: number }[];
}

/** Recusas agrupadas pelo código da SEFAZ (as que mais aparecem primeiro). */
export function groupRejections(
  all: RejectionRow[],
  names: Map<string, string>,
  period: RejectionPeriod = '7d',
): RejectionGroup[] {
  const count = PERIOD_COUNT[period];
  const rows = all.filter((r) => count(r) > 0);
  const by = new Map<string, RejectionRow[]>();
  for (const r of rows) by.set(r.code, [...(by.get(r.code) ?? []), r]);
  const out: RejectionGroup[] = [];
  for (const [code, list] of by) {
    const last = list.reduce((a, b) => (b.lastAt > a.lastAt ? b : a));
    const example = sefazText(last.message) || null;
    const known = !!code && isKnownFiscalCode(code);
    const issue = explainFiscalError(code || null, known ? null : example);
    // Sem código: a palavra da mensagem às vezes já diz o que é (certificado, CSC, NCM...).
    const byText = !code && issue.title !== GENERIC_TITLE;
    const tenants = new Map<string, number>();
    for (const r of list) tenants.set(r.tenantId, (tenants.get(r.tenantId) ?? 0) + count(r));
    const sum = (f: (r: RejectionRow) => boolean) =>
      list.filter(f).reduce((a, r) => a + count(r), 0);
    out.push({
      code,
      known,
      title:
        known || byText
          ? issue.title
          : code
            ? 'Sem explicação ainda'
            : 'Erro antes da SEFAZ (configuração ou conexão)',
      detail: known
        ? issue.detail
        : byText
          ? sefazText(issue.detail)
          : code
            ? 'O Comandou ainda não tem a explicação deste código: o texto da SEFAZ está no exemplo.'
            : 'A nota não chegou na SEFAZ. O exemplo traz o motivo que o provedor devolveu.',
      fixWhere: (known || byText) && issue.fix ? FIX_WHERE[issue.fix] : null,
      total: sum(() => true),
      today: list.reduce((a, r) => a + r.today, 0),
      lastAt: last.lastAt,
      example,
      providers: {
        focus: sum((r) => r.provider === 'focus'),
        comandou: sum((r) => r.provider === 'comandou'),
      },
      kinds: { nfce: sum((r) => r.kind === 'nfce'), nfe: sum((r) => r.kind === 'nfe') },
      tenants: [...tenants]
        .map(([tenantId, n]) => ({ tenantId, name: names.get(tenantId) ?? 'Restaurante', n }))
        .sort((a, b) => b.n - a.n),
    });
  }
  return out.sort((a, b) => b.total - a.total || b.lastAt.localeCompare(a.lastAt));
}

/** Início do dia de hoje em Brasília (a "hoje" do painel). */
export function startOfDayBrt(now: number): { iso: string; day: string } {
  const day = new Date(now - 3 * HOUR).toISOString().slice(0, 10);
  return { iso: `${day}T03:00:00.000Z`, day };
}

/**
 * Ordem do calendário fiscal: o que precisa mudar no Comandou primeiro, depois a próxima data
 * (a mais perto antes), o que só está sendo acompanhado e, no fim, o que já passou ou não afeta.
 */
export function calendarOrder(
  a: { status: string; daysToNext: number | null; code: string },
  b: { status: string; daysToNext: number | null; code: string },
) {
  const rank = (c: typeof a) =>
    c.status === 'pendente'
      ? 0
      : c.daysToNext !== null && c.status !== 'nao_afeta'
        ? 1
        : c.status === 'acompanhando'
          ? 2
          : c.status === 'nao_afeta'
            ? 4
            : 3;
  return (
    rank(a) - rank(b) ||
    (a.daysToNext ?? Infinity) - (b.daysToNext ?? Infinity) ||
    a.code.localeCompare(b.code)
  );
}
