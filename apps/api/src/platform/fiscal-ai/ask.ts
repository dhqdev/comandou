import {
  isUf,
  MODELO_NOME,
  type RegrasDoEstado,
  regrasDoEstado,
  UF_NOMES,
  type Uf,
  UFS,
} from '@comandou/shared/sefaz';
import { brDate, brDateTime, cleanLine, type DailyReport } from './daily';

/** Perguntas por pessoa a cada hora (Emissor fiscal › Pergunte à IA). */
export const ASK_PER_HOUR = 20;
/** Tamanho máximo da mensagem e da resposta guardada. */
export const QUESTION_MAX = 1500;
export const ANSWER_MAX = 4000;
/** Quantas trocas anteriores da conversa a IA lê junto com a mensagem nova. */
export const HISTORY_TURNS = 6;
/** Tamanho de cada resposta anterior que volta para a IA (o resto é cortado). */
const HISTORY_ANSWER_MAX = 1500;
/** Tamanho do título da conversa (a primeira mensagem, cortada). */
export const CHAT_TITLE_MAX = 80;

/** Título da conversa: a primeira mensagem numa linha só, cortada na palavra. */
export function chatTitle(question: string): string {
  const one = question.replace(/\s+/g, ' ').trim();
  if (one.length <= CHAT_TITLE_MAX) return one || 'Conversa';
  const cut = one.slice(0, CHAT_TITLE_MAX - 1);
  const sp = cut.lastIndexOf(' ');
  return `${(sp > 40 ? cut.slice(0, sp) : cut).trim()}…`;
}

/**
 * Tira da pergunta o que nunca vai para a IA: e-mail, CPF (com ou sem pontos) e sequências de
 * 11 números (CPF ou celular). CNPJ de empresa e chave de acesso ficam (não são dado de cliente).
 */
export function maskPersonal(s: string): string {
  return s
    .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '[e-mail]')
    .replace(/\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g, '[CPF]')
    .replace(/(?<![\d./-])\(?\d{2}\)?\s?9?\d{4}[-\s]?\d{4}(?![\d./-])/g, (m) =>
      m.replace(/\D/g, '').length >= 10 ? '[telefone]' : m,
    )
    .replace(/(?<!\d)\d{11}(?!\d)/g, '[número]');
}

/** Pergunta sobre norma, nota técnica ou legislação: liga a pesquisa na internet do OpenRouter. */
export function needsWeb(q: string): boolean {
  return /\b(nt|nota t[ée]cnica|notas t[ée]cnicas|norma|legisla|ajuste sinief|conv[êe]nio|schema|xsd|manual|moc|lei\b|reforma|ibs|cbs|cclasstrib|obrigat[óo]ri|portal nacional|pl_\d)/i.test(
    q,
  );
}

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Estados citados na pergunta (sigla em maiúsculas ou o nome). */
export function ufsIn(q: string): Uf[] {
  const out = new Set<Uf>();
  for (const m of q.matchAll(/\b([A-Z]{2})\b/g)) if (isUf(m[1])) out.add(m[1]);
  const f = ` ${fold(q).replace(/[^a-z ]/g, ' ')} `;
  for (const uf of UFS) if (f.includes(` ${fold(UF_NOMES[uf])} `)) out.add(uf);
  return [...out];
}

/** Regras do estado em linhas curtas (o que a pessoa pergunta: prazo, contingência, CSC...). */
export function rulesLines(uf: Uf, r: RegrasDoEstado = regrasDoEstado(uf)): string[] {
  const mark = (x: { situacao: string }) => (x.situacao === 'a_conferir' ? ' (a conferir)' : '');
  const yes = (v: boolean | null) => (v === null ? 'a conferir' : v ? 'sim' : 'não');
  return [
    `${uf} · ${UF_NOMES[uf]}:`,
    `- cancelar NFC-e: até ${r.cancelarNfceMinutos.valor} minutos${mark(r.cancelarNfceMinutos)}; NF-e: até ${r.cancelarNfeHoras.valor} horas${mark(r.cancelarNfeHoras)}`,
    `- cancelamento por substituição da NFC-e: ${yes(r.cancelamentoPorSubstituicao.valor)}`,
    `- inutilização de números: ${r.inutilizacao.valor ? `sim (${cleanLine(r.inutilizarAte.valor, 120)})` : 'o estado não tem o serviço'}`,
    `- responsável técnico: ${r.responsavelTecnico.valor}; CSRT: ${r.csrt.valor === 'exigido' ? 'exigido' : 'não exigido'}${mark(r.csrt)}`,
    `- contingência off-line da NFC-e: ${r.contingenciaOffline.valor.permitida ? `sim, transmitir em até ${r.contingenciaOffline.valor.transmitirEmHoras} horas` : 'não'}`,
    `- como o restaurante consegue o código da NFC-e (CSC): ${cleanLine(r.csc.valor.comoObter, 200)}`,
  ];
}

/** O retrato do emissor que acompanha a pergunta (nunca com segredo, CPF, e-mail ou CNPJ). */
export interface AskSnapshot {
  at: string;
  platform: { enabled: boolean; defaultProvider: string; simulated: boolean };
  today: Record<
    'comandou' | 'focus',
    { total: number; ok: number; bad: number; avgSecs: number | null }
  >;
  rejections24h: number;
  rejectionsAvg: number;
  contingency: { pending: number; tenants: number; oldest: string | null };
  alerts: string[];
  tenants: {
    id: string;
    name: string;
    uf: string | null;
    environment: string;
    nfce: string;
    nfe: string | null;
    today: number;
    bad: number;
    contingency: number;
    pausedUntil: string | null;
    missing: string[];
    lastError: { code: string; title: string; at: string; provider: string } | null;
  }[];
  rejections: {
    period: 'hoje' | '7d';
    groups: {
      code: string;
      title: string;
      total: number;
      providers: Record<string, number>;
      tenants: string[];
      hint: string;
    }[];
  }[];
  sefaz: {
    uf: string;
    model: '55' | '65';
    environment: string;
    state: string;
    ms: number | null;
    checkedAt: string;
    downSince: string | null;
  }[];
  ufs: Uf[];
  daily: DailyReport | null;
  dailyAt: string | null;
  calendar: {
    code: string;
    title: string;
    scope: string;
    homologAt: string | null;
    productionAt: string | null;
    status: string;
  }[];
}

const STATE: Record<string, string> = {
  ok: 'no ar',
  slow: 'devagar',
  down: 'fora do ar',
  off: 'serviço desativado',
};
const hm = brDateTime;

/** Retrato em texto (vai na mensagem do usuário, como dado). */
export function snapshotText(s: AskSnapshot): string {
  const out: string[] = [];
  out.push(`Agora: ${hm(s.at)} (horário de Brasília, UTC-3).`);
  out.push(
    `Emissor do Comandou ${s.platform.enabled ? 'ligado' : 'desligado'}; provedor padrão de restaurante novo: ${s.platform.defaultProvider}${s.platform.simulated ? '; ambiente de teste com a SEFAZ simulada' : ''}.`,
  );
  out.push('', '## Hoje');
  for (const p of ['comandou', 'focus'] as const) {
    const t = s.today[p];
    out.push(
      `- ${p === 'comandou' ? 'Emissor do Comandou' : 'Focus NFe'}: ${t.total} notas, ${t.ok} autorizadas, ${t.bad} recusadas${t.avgSecs !== null ? `, ${t.avgSecs} s em média` : ''}`,
    );
  }
  out.push(
    `- Recusas nas últimas 24 horas: ${s.rejections24h} (média de ${s.rejectionsAvg} por dia nos 7 dias antes)`,
  );
  out.push(
    `- Contingência: ${s.contingency.pending} notas esperando em ${s.contingency.tenants} restaurantes${s.contingency.oldest ? `, a mais antiga de ${hm(s.contingency.oldest)}` : ''}`,
  );
  if (s.alerts.length)
    out.push('', '## Avisos do painel', ...s.alerts.map((a) => `- ${cleanLine(a, 240)}`));
  out.push('', '## Restaurantes com nota fiscal ligada');
  for (const t of s.tenants.slice(0, 60))
    out.push(
      `- ${cleanLine(t.name, 80)} (/emissor-fiscal?aba=restaurantes&r=${t.id}) · ${t.uf ?? 'sem UF'} · ${t.environment === 'producao' ? 'produção' : 'homologação'} · NFC-e pela ${t.nfce}${t.nfe ? ` · NF-e pela ${t.nfe}` : ''} · hoje ${t.today} notas, ${t.bad} recusadas${t.contingency ? ` · ${t.contingency} em contingência` : ''}${t.pausedUntil ? ` · emissor pausado até ${hm(t.pausedUntil)}` : ''}${t.missing.length ? ` · falta: ${t.missing.join(', ')}` : ''}${t.lastError ? ` · última recusa ${t.lastError.code} (${cleanLine(t.lastError.title, 100)}) em ${hm(t.lastError.at)} pela ${t.lastError.provider}` : ''}`,
    );
  if (s.tenants.length > 60) out.push(`- e mais ${s.tenants.length - 60} restaurantes`);
  for (const r of s.rejections) {
    out.push('', `## Recusas agrupadas (${r.period === 'hoje' ? 'hoje' : 'últimos 7 dias'})`);
    if (!r.groups.length) out.push('- nenhuma');
    for (const g of r.groups.slice(0, 15))
      out.push(
        `- ${g.code || 'sem código'} · ${cleanLine(g.title, 120)}: ${g.total} notas (${Object.entries(
          g.providers,
        )
          .filter(([, n]) => n)
          .map(([p, n]) => `${p} ${n}`)
          .join(', ')}) · ${g.tenants
          .slice(0, 6)
          .map((n) => cleanLine(n, 60))
          .join(', ')}${g.hint ? ` · o que fazer: ${cleanLine(g.hint, 200)}` : ''}`,
      );
  }
  out.push('', '## SEFAZ por estado (última consulta)');
  if (!s.sefaz.length)
    out.push(
      '- nenhuma consulta ainda (só consulta estados com restaurante no emissor do Comandou)',
    );
  for (const x of s.sefaz)
    out.push(
      `- ${x.uf} ${MODELO_NOME[x.model]} ${x.environment === 'producao' ? 'produção' : 'homologação'}: ${STATE[x.state] ?? x.state}${x.ms !== null ? ` (${x.ms} ms)` : ''}, consultado ${hm(x.checkedAt)}${x.downSince ? `, fora desde ${hm(x.downSince)}` : ''}`,
    );
  if (s.ufs.length) {
    out.push('', '## Regras dos estados');
    for (const uf of s.ufs) out.push(...rulesLines(uf));
  }
  out.push('', '## Última leitura diária');
  if (!s.daily) out.push('- ainda não rodou');
  else {
    out.push(
      `Leitura de ${brDate(s.daily.day)}${s.dailyAt ? ` (terminou ${hm(s.dailyAt)})` : ''}:`,
    );
    out.push(...s.daily.summary.map((l) => `- ${l}`));
    for (const n of s.daily.notes)
      out.push(
        `- ${n.code} · ${n.title} · ${n.scope} · homologação ${brDate(n.homologAt)} · produção ${brDate(n.productionAt)} · ${n.whatChanges}${n.source ? ` · fonte: ${n.source.label}` : ''}`,
      );
    const failed = s.daily.sources.filter((x) => !x.ok);
    if (failed.length) out.push(`- não abriu: ${failed.map((x) => x.label).join('; ')}`);
  }
  out.push('', '## Calendário fiscal');
  for (const c of s.calendar)
    out.push(
      `- ${c.code} · ${cleanLine(c.title, 160)} · ${c.scope} · homologação ${brDate(c.homologAt)} · produção ${brDate(c.productionAt)} · ${c.status}`,
    );
  return out.join('\n');
}

/** Uma troca anterior da conversa (pergunta e o que a IA respondeu). */
export interface ChatTurn {
  question: string;
  answer: string | null;
}

/**
 * As mensagens que vão para a IA: as últimas `HISTORY_TURNS` trocas da conversa (sem o retrato,
 * que muda) e, por último, a mensagem nova com o retrato de agora. Troca sem resposta (a IA
 * falhou) entra só com a pergunta, para a conversa seguir fazendo sentido.
 */
export function chatMessages(
  history: ChatTurn[],
  question: string,
  snapshot: string,
): { role: 'user' | 'assistant'; content: string }[] {
  const out: { role: 'user' | 'assistant'; content: string }[] = [];
  for (const t of history.slice(-HISTORY_TURNS)) {
    out.push({ role: 'user', content: t.question.replace(/<<<|>>>/g, '"') });
    out.push({
      role: 'assistant',
      content: t.answer ? t.answer.slice(0, HISTORY_ANSWER_MAX) : '(sem resposta: a IA falhou)',
    });
  }
  out.push({ role: 'user', content: askUserTurn(question, snapshot) });
  return out;
}

/** Mensagem do usuário: o retrato e a pergunta, separados como dado. */
export function askUserTurn(question: string, snapshot: string): string {
  return `Retrato do emissor agora:
<<<RETRATO
${snapshot.replace(/<<<|>>>/g, '"')}
RETRATO>>>

Pergunta do Super Admin:
<<<PERGUNTA
${question.replace(/<<<|>>>/g, '"')}
PERGUNTA>>>`;
}

/** Resposta da IA como texto da tela: sem controle, sem cerca de código, no tamanho máximo. */
export function readAnswer(raw: string): string | null {
  const s = plainAnswer(
    raw
      .replace(/^```[a-z]*\s*/i, '')
      .replace(/\s*```$/, '')
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, ''),
  );
  return s ? s.slice(0, ANSWER_MAX) : null;
}

/**
 * A tela mostra a resposta como texto: marcas de markdown que o modelo escreve mesmo pedindo que
 * não (0.380: "**Estados**" apareceu com os asteriscos) saem aqui. Fica a lista com "- ".
 */
export function plainAnswer(text: string): string {
  return text
    .split('\n')
    .map((line) =>
      line
        .replace(/^\s{0,3}#{1,6}\s+/, '')
        .replace(/^(\s*)[*+]\s+/, '$1- ')
        .replace(/^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/, '')
        .replace(/\*\*(.+?)\*\*/g, '$1')
        .replace(/__(.+?)__/g, '$1')
        .replace(/(^|[\s(])\*(?!\s)([^*\n]+?)\*(?=[\s).,;:!?]|$)/g, '$1$2')
        .replace(/`([^`\n]+)`/g, '$1')
        .replace(/\[([^\]\n]+)\]\((https?:\/\/[^)\s]+)\)/g, '$1 ($2)')
        .replace(/\s+$/, ''),
    )
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Fontes da pesquisa na internet: só https, sem repetir, no máximo 8. */
export function cleanCitations(urls: string[]): string[] {
  const out: string[] = [];
  for (const u of urls) {
    try {
      const x = new URL(u);
      if (x.protocol !== 'https:' || x.username || x.password) continue;
      const s = x.toString().slice(0, 500);
      if (!out.includes(s)) out.push(s);
    } catch {
      /* link quebrado fica de fora */
    }
  }
  return out.slice(0, 8);
}
