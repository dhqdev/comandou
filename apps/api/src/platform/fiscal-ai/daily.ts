import { z } from 'zod';
import { datesIn, FISCAL_SOURCES, type FiscalSourceId, normalizeCode, sourceById } from './sources';

/** Uma fonte lida hoje: abriu ou não, o que mudou desde a leitura anterior. */
export interface SourceRead {
  id: FiscalSourceId;
  label: string;
  url: string;
  optional: boolean;
  ok: boolean;
  error: string | null;
  /** O texto mudou desde a leitura anterior (hash diferente). */
  changed: boolean;
  /** Primeira vez que a fonte foi lida (sem leitura anterior para comparar). */
  firstRead: boolean;
  /** Linhas que apareceram (vão para a IA). */
  news: string[];
  /** Só o MOC: "NT 2025.002 v.1.30" e a da leitura anterior. */
  moc?: string | null;
  mocBefore?: string | null;
}

export type Scope = 'nfce' | 'nfe' | 'ambos';

/** Números do emissor que entram na daily (sem nenhum dado de cliente). */
export interface DailyNumbers {
  rejections: {
    last24h: number;
    avgPerDay: number;
    top: { code: string; title: string; total: number; tenants: number }[];
  };
  sefaz: {
    uf: string;
    model: '55' | '65';
    environment: string;
    state: string;
    since: string | null;
  }[];
  certificates: { name: string; where: 'comandou' | 'focus'; daysLeft: number }[];
  contingency: { pending: number; tenants: number; oldest: string | null };
  providers: {
    provider: 'comandou' | 'focus';
    total: number;
    bad: number;
    avgSecs: number | null;
  }[];
  /** Avisos do painel (os mesmos da Visão geral), já em ordem. */
  alerts: { level: 'bad' | 'warn' | 'info' | 'ok'; text: string }[];
}

/** Linha do calendário fiscal como a daily precisa. */
export interface CalendarRow {
  id: string;
  code: string;
  title: string;
  scope: Scope;
  homologAt: string | null;
  productionAt: string | null;
  status: string;
  updatedBy: 'inicial' | 'daily' | 'admin';
  ticketId: string | null;
}

// ------------------------------------------------------------------ texto

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const decimal = (n: number) =>
  n.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const pct = (part: number, total: number) => (total ? Math.round((part / total) * 1000) / 10 : 0);
export const brDate = (iso: string | null) =>
  iso ? iso.slice(0, 10).split('-').reverse().join('/') : '—';
/** Instante (ISO em UTC) → "09/12/2026 07:05" no horário de Brasília (UTC-3, sem horário de verão). */
export function brDateTime(iso: string): string {
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return '—';
  const d = new Date(t - 3 * 3_600_000).toISOString();
  return `${brDate(d)} ${d.slice(11, 16)}`;
}
const MODEL: Record<'55' | '65', string> = { '55': 'NF-e', '65': 'NFC-e' };
const PROVIDER = { comandou: 'Emissor do Comandou', focus: 'Focus NFe' } as const;

/** Texto que veio de fora (página oficial, recusa): uma linha, sem controle nem delimitadores. */
export function cleanLine(s: string, max = 300): string {
  return (
    s
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u001f\u007f]/g, ' ')
      .replace(/<<<|>>>/g, '"')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, max)
  );
}

/** Recusas acima do normal: a mesma régua do aviso da Visão geral. */
export const rejectionsAbove = (r: DailyNumbers['rejections']) =>
  r.last24h >= 5 && r.last24h > Math.max(3, r.avgPerDay * 2);

/**
 * Diferença entre os provedores nas últimas 24 horas: o emissor do Comandou recusando bem mais que
 * a Focus (ou o contrário), ou bem mais lento. Só com 10 notas ou mais em cada um.
 */
export function providerGap(p: DailyNumbers['providers']): string | null {
  const own = p.find((x) => x.provider === 'comandou');
  const focus = p.find((x) => x.provider === 'focus');
  if (!own || !focus || own.total < 10 || focus.total < 10) return null;
  const a = pct(own.bad, own.total);
  const b = pct(focus.bad, focus.total);
  if (Math.abs(a - b) >= 5) {
    const worse = a > b ? PROVIDER.comandou : PROVIDER.focus;
    return `${worse} recusou mais nas últimas 24 horas: emissor do Comandou ${decimal(a)}% (${own.bad} de ${own.total}) e Focus ${decimal(b)}% (${focus.bad} de ${focus.total}).`;
  }
  if (own.avgSecs !== null && focus.avgSecs !== null && own.avgSecs - focus.avgSecs >= 5)
    return `O emissor do Comandou autorizou mais devagar que a Focus: ${decimal(own.avgSecs)} s contra ${decimal(focus.avgSecs)} s em média.`;
  return null;
}

/** Os números em linhas (para a IA e para o relatório). */
export function numbersLines(n: DailyNumbers): string[] {
  const out: string[] = [];
  const r = n.rejections;
  out.push(
    `Recusas nas últimas 24 horas: ${r.last24h} (média de ${decimal(r.avgPerDay)} por dia nos 7 dias antes)${rejectionsAbove(r) ? ', acima do normal' : ''}.`,
  );
  for (const g of r.top.slice(0, 5))
    out.push(
      `- Recusa ${g.code || 'sem código'} (${cleanLine(g.title, 120)}): ${plural(g.total, 'nota', 'notas')} em ${plural(g.tenants, 'restaurante', 'restaurantes')}.`,
    );
  const down = n.sefaz.filter((s) => s.state === 'down' || s.state === 'off');
  out.push(
    down.length
      ? `SEFAZ fora do ar: ${down
          .map(
            (s) =>
              `${s.uf} ${MODEL[s.model]} (${s.environment === 'producao' ? 'produção' : 'homologação'}${s.since ? `, desde ${brDateTime(s.since)}` : ''})`,
          )
          .join('; ')}.`
      : 'SEFAZ: nenhum estado fora do ar na última consulta.',
  );
  const certs = n.certificates
    .filter((c) => c.daysLeft <= 30)
    .sort((a, b) => a.daysLeft - b.daysLeft);
  out.push(
    certs.length
      ? `Certificados vencendo em até 30 dias: ${certs
          .slice(0, 8)
          .map(
            (c) =>
              `${cleanLine(c.name, 80)} (${c.where === 'focus' ? 'na Focus' : 'no emissor do Comandou'}, ${c.daysLeft < 0 ? 'vencido' : c.daysLeft === 0 ? 'vence hoje' : `vence em ${plural(c.daysLeft, 'dia', 'dias')}`})`,
          )
          .join('; ')}.`
      : 'Certificados: nenhum vencendo em 30 dias.',
  );
  out.push(
    n.contingency.pending
      ? `Contingência: ${plural(n.contingency.pending, 'nota esperando', 'notas esperando')} para transmitir em ${plural(n.contingency.tenants, 'restaurante', 'restaurantes')}${n.contingency.oldest ? `, a mais antiga de ${brDateTime(n.contingency.oldest)}` : ''}.`
      : 'Contingência: nenhuma nota esperando.',
  );
  for (const p of n.providers)
    out.push(
      `${PROVIDER[p.provider]} nas últimas 24 horas: ${plural(p.total, 'nota', 'notas')}, ${plural(p.bad, 'recusada', 'recusadas')}${p.avgSecs !== null ? `, ${decimal(p.avgSecs)} s em média para autorizar` : ''}.`,
    );
  const gap = providerGap(n.providers);
  if (gap) out.push(gap);
  return out;
}

const LEVEL_RANK = { bad: 0, warn: 1, info: 2, ok: 3 } as const;

/** Fontes que não abriram, em uma linha (o relatório sempre diz qual). */
export function failedLine(reads: SourceRead[]): string | null {
  const failed = reads.filter((r) => !r.ok);
  if (!failed.length) return null;
  return `Não deu para ler: ${failed.map((r) => r.label).join('; ')}. A leitura de amanhã tenta de novo.`;
}

/**
 * Resumo sem IA (nenhuma novidade nas páginas, ou a IA não respondeu): os avisos do painel, o mais
 * urgente primeiro, e as fontes que não abriram. Sem nada, "Nada a fazer.".
 */
export function basicSummary(n: DailyNumbers, reads: SourceRead[]): string[] {
  const out = [...n.alerts]
    .filter((a) => a.level !== 'ok')
    .sort((a, b) => LEVEL_RANK[a.level] - LEVEL_RANK[b.level])
    .map((a) => cleanLine(a.text, 240));
  const gap = providerGap(n.providers);
  if (gap) out.push(gap);
  const failed = failedLine(reads);
  if (failed) out.push(failed);
  return out.length ? finishSummary(out, reads) : ['Nada a fazer.'];
}

/** Junta o resumo em no máximo 5 linhas, garantindo a linha das fontes que não abriram. */
export function finishSummary(lines: string[], reads: SourceRead[]): string[] {
  let out = lines.map((l) => cleanLine(l, 240)).filter(Boolean);
  const failed = failedLine(reads);
  if (failed && !out.includes(failed)) {
    // "Nada a fazer" com fonte fechada não é verdade: a fonte pode ter novidade.
    out = out.filter((l) => !/^nada a fazer/i.test(l));
    out = [...out.slice(0, 4), failed];
  }
  return (out.length ? out : ['Nada a fazer.']).slice(0, 5);
}

// ------------------------------------------------------------------ o que vai para a IA

/** Mensagem do usuário da daily: novidades por fonte, números e o calendário. */
export function dailyUserTurn(p: {
  day: string;
  reads: SourceRead[];
  numbers: DailyNumbers;
  calendar: CalendarRow[];
}): string {
  const blocks = p.reads.map((r) => {
    const head = `### ${r.id} · ${r.label} · ${r.url}`;
    if (!r.ok) return `${head}\n(não abriu: ${cleanLine(r.error ?? 'sem resposta', 160)})`;
    const moc =
      r.moc !== undefined
        ? `\nVersão do MOC: atualizado até a ${r.moc ?? '(linha não encontrada)'}${r.mocBefore && r.mocBefore !== r.moc ? ` (na leitura anterior: ${r.mocBefore})` : ''}`
        : '';
    if (!r.news.length) return `${head}\n(sem novidade)${moc}`;
    return `${head}${r.firstRead ? '\n(primeira leitura desta fonte: o começo da página)' : ''}${moc}\n${r.news.map((l) => `- ${cleanLine(l)}`).join('\n')}`;
  });
  const cal = p.calendar.map(
    (c) =>
      `- ${c.code} · ${cleanLine(c.title, 160)} · ${c.scope} · homologação ${brDate(c.homologAt)} · produção ${brDate(c.productionAt)} · ${c.status}`,
  );
  return `Hoje: ${brDate(p.day)} (leitura das 7h, horário de Brasília).

## Novidades das páginas oficiais
<<<NOVIDADES
${blocks.join('\n\n')}
NOVIDADES>>>

## Números do emissor
${numbersLines(p.numbers).join('\n')}

## Calendário fiscal
${cal.join('\n') || '(vazio)'}`;
}

// ------------------------------------------------------------------ leitura da resposta

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .nullable()
  .catch(null);
const text = (max: number) =>
  z
    .string()
    .catch('')
    .transform((s) => cleanLine(s, max));

const DailyNote = z.object({
  codigo: text(40),
  titulo: text(200),
  afeta: z.enum(['nfce', 'nfe', 'ambos', 'nenhum']).catch('ambos'),
  oQueMuda: text(600),
  homologacao: isoDate.optional().transform((v) => v ?? null),
  producao: isoDate.optional().transform((v) => v ?? null),
  noComandou: text(600),
  fonte: text(40),
});
const DailyAction = z.object({
  titulo: text(120),
  descricao: z
    .string()
    .catch('')
    // eslint-disable-next-line no-control-regex
    .transform((s) =>
      s
        .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, ' ')
        .trim()
        .slice(0, 3000),
    ),
  urgencia: z.enum(['low', 'medium', 'high', 'critical']).catch('medium'),
  nota: z.string().max(40).nullable().optional().catch(null),
});
const DailyAi = z.object({
  resumo: z.array(z.string()).catch([]),
  notas: z.array(z.unknown()).catch([]),
  acoes: z.array(z.unknown()).catch([]),
});

export type DailyNoteAi = z.infer<typeof DailyNote>;
export type DailyActionAi = z.infer<typeof DailyAction>;
export interface DailyAiOut {
  summary: string[];
  notes: DailyNoteAi[];
  actions: DailyActionAi[];
}

/** JSON da IA (com ou sem cerca de código) → o que o servidor usa; null se não deu para ler. */
export function readDaily(raw: string): DailyAiOut | null {
  const s = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '');
  const start = s.indexOf('{');
  const end = s.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  let j: unknown;
  try {
    j = JSON.parse(s.slice(start, end + 1));
  } catch {
    return null;
  }
  const top = DailyAi.safeParse(j);
  if (!top.success) return null;
  const notes = top.data.notas
    .map((n) => DailyNote.safeParse(n))
    .flatMap((r) => (r.success && r.data.codigo && r.data.titulo ? [r.data] : []))
    .slice(0, 12);
  const actions = top.data.acoes
    .map((a) => DailyAction.safeParse(a))
    .flatMap((r) => (r.success && r.data.titulo.length >= 5 ? [r.data] : []))
    .slice(0, 3);
  return {
    summary: top.data.resumo
      .map((l) => cleanLine(String(l), 240))
      .filter(Boolean)
      .slice(0, 5),
    notes,
    actions,
  };
}

// ------------------------------------------------------------------ calendário

export interface CalendarChange {
  code: string;
  field: 'homologacao' | 'producao' | 'nova';
  from: string | null;
  to: string | null;
}
export interface CalendarSkip {
  code: string;
  field: 'homologacao' | 'producao';
  value: string;
  reason: string;
}
export interface CalendarPlan {
  updates: { id: string; homologAt?: string; productionAt?: string }[];
  inserts: {
    code: string;
    title: string;
    scope: Scope;
    homologAt: string | null;
    productionAt: string | null;
    whatChanges: string;
    comandouChange: string;
    sourceUrl: string | null;
  }[];
  changes: CalendarChange[];
  skipped: CalendarSkip[];
}

/** Notas novas que a daily cria no calendário num dia (o resto fica só no relatório). */
const MAX_NEW_PER_DAY = 8;

/**
 * O que a daily muda no calendário fiscal: só datas, só as que estão escritas numa página lida
 * hoje, e nunca por cima de uma data que o Super Admin corrigiu à mão. Nota nova entra como
 * "acompanhando". Situação, texto e chave do emissor nunca mudam por aqui.
 */
export function planCalendar(
  notes: DailyNoteAi[],
  rows: CalendarRow[],
  sourceTexts: string[],
): CalendarPlan {
  const written = new Set<string>();
  for (const t of sourceTexts) for (const d of datesIn(t)) written.add(d);
  const byCode = new Map(rows.map((r) => [r.code.toLowerCase(), r]));
  const plan: CalendarPlan = { updates: [], inserts: [], changes: [], skipped: [] };
  const seen = new Set<string>();
  for (const n of notes) {
    if (n.afeta === 'nenhum') continue;
    const code = normalizeCode(n.codigo);
    if (code.length < 2 || seen.has(code.toLowerCase())) continue;
    seen.add(code.toLowerCase());
    const proposed = { homologacao: n.homologacao, producao: n.producao };
    const row = byCode.get(code.toLowerCase());
    if (row) {
      const up: CalendarPlan['updates'][number] = { id: row.id };
      for (const field of ['homologacao', 'producao'] as const) {
        const value = proposed[field];
        const current = field === 'homologacao' ? row.homologAt : row.productionAt;
        if (!value || value === current) continue;
        if (!written.has(value)) {
          plan.skipped.push({ code, field, value, reason: 'a data não está escrita na página' });
          continue;
        }
        if (row.updatedBy === 'admin') {
          plan.skipped.push({
            code,
            field,
            value,
            reason: 'a data foi corrigida no painel e não é trocada pela leitura diária',
          });
          continue;
        }
        if (field === 'homologacao') up.homologAt = value;
        else up.productionAt = value;
        plan.changes.push({ code, field, from: current, to: value });
      }
      if (up.homologAt || up.productionAt) plan.updates.push(up);
      continue;
    }
    if (plan.inserts.length >= MAX_NEW_PER_DAY) continue;
    const date = (v: string | null, field: 'homologacao' | 'producao') => {
      if (!v) return null;
      if (written.has(v)) return v;
      plan.skipped.push({ code, field, value: v, reason: 'a data não está escrita na página' });
      return null;
    };
    const ins = {
      code,
      title: n.titulo.length >= 3 ? n.titulo : code,
      scope: n.afeta as Scope,
      homologAt: date(n.homologacao, 'homologacao'),
      productionAt: date(n.producao, 'producao'),
      whatChanges: n.oQueMuda.slice(0, 1000),
      comandouChange: n.noComandou.slice(0, 1000),
      sourceUrl: sourceById(n.fonte)?.url ?? null,
    };
    plan.inserts.push(ins);
    plan.changes.push({ code, field: 'nova', from: null, to: ins.productionAt ?? ins.homologAt });
  }
  return plan;
}

// ------------------------------------------------------------------ chamados

/** Texto do chamado que a daily abre por ação (a esteira só anda com a aprovação do David). */
export function ticketBody(a: DailyActionAi, day: string, notes: DailyNoteAi[]) {
  const note = a.nota
    ? notes.find((n) => normalizeCode(n.codigo) === normalizeCode(a.nota!))
    : null;
  const src = note ? sourceById(note.fonte) : undefined;
  const lines = [
    a.descricao || a.titulo,
    '',
    `Aberto pela leitura diária do emissor fiscal de ${brDate(day)} (Super Admin › Emissor fiscal › Atualizações).`,
  ];
  if (note) {
    lines.push(
      '',
      `Nota: ${normalizeCode(note.codigo)} · ${note.titulo}`,
      `O que muda: ${note.oQueMuda || '—'}`,
      `Homologação: ${brDate(note.homologacao)} · Produção: ${brDate(note.producao)}`,
      `No Comandou: ${note.noComandou || '—'}`,
    );
    if (src) lines.push(`Fonte: ${src.label} (${src.url})`);
  }
  lines.push(
    '',
    'A leitura diária nunca muda código nem configuração sozinha: aprove ou recuse este chamado.',
  );
  return {
    title: a.titulo.slice(0, 120),
    description: lines.join('\n').slice(0, 8000),
    kind: 'improvement' as const,
    urgency: a.urgencia,
    note: note ? normalizeCode(note.codigo) : null,
  };
}

/** Relatório gravado e mostrado em Emissor fiscal › Atualizações. */
export interface DailyReport {
  day: string;
  summary: string[];
  notes: {
    code: string;
    title: string;
    scope: Scope | 'nenhum';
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
  calendar: CalendarChange[];
  skipped: CalendarSkip[];
  tickets: { id: string; number: number; title: string; existing: boolean }[];
  ai: {
    used: boolean;
    /** Por que chamou ou não chamou a IA, em palavras da tela. */
    reason: string;
    error: string | null;
    model: string | null;
    tokens: number;
    costUsd: number;
  };
}

export const reportNotes = (notes: DailyNoteAi[]): DailyReport['notes'] =>
  notes.map((n) => {
    const s = sourceById(n.fonte);
    return {
      code: normalizeCode(n.codigo),
      title: n.titulo,
      scope: n.afeta,
      whatChanges: n.oQueMuda,
      homologAt: n.homologacao,
      productionAt: n.producao,
      comandouChange: n.noComandou,
      source: s ? { id: s.id, label: s.label, url: s.url } : null,
    };
  });

export const reportSources = (reads: SourceRead[]): DailyReport['sources'] =>
  reads.map((r) => ({
    id: r.id,
    label: r.label,
    url: r.url,
    ok: r.ok,
    error: r.error,
    changed: r.changed,
    firstRead: r.firstRead,
    news: r.news.length,
    ...(r.moc !== undefined ? { moc: r.moc } : {}),
  }));

/** Ordem das fontes no relatório (a da lista). */
export const SOURCE_ORDER = FISCAL_SOURCES.map((s) => s.id);
