import { createHash } from 'node:crypto';

/**
 * Páginas oficiais que a leitura diária do emissor fiscal (daily das 7h) baixa. A ordem é a do
 * relatório. `optional`: fonte "quando possível" (falhar não é novidade, mas o relatório diz).
 */
export const FISCAL_SOURCES = [
  {
    id: 'nfe_avisos',
    label: 'Avisos da NF-e (Portal SVRS)',
    url: 'https://dfe-portal.svrs.rs.gov.br/Nfe/Avisos',
    optional: false,
  },
  {
    id: 'nfce_avisos',
    label: 'Avisos da NFC-e (Portal SVRS)',
    url: 'https://dfe-portal.svrs.rs.gov.br/Nfce/Avisos',
    optional: false,
  },
  {
    id: 'nfe_documentos',
    label: 'Documentos da NF-e: notas técnicas e schemas (Portal SVRS)',
    url: 'https://dfe-portal.svrs.rs.gov.br/NFe/Documentos',
    optional: false,
  },
  {
    id: 'nfce_legislacao',
    label: 'Legislação da NFC-e (Portal SVRS)',
    url: 'https://dfe-portal.svrs.rs.gov.br/Nfce/Legislacao',
    optional: false,
  },
  {
    id: 'moc',
    label: 'Manual de Orientação do Contribuinte (MOC)',
    url: 'https://moc.sped.fazenda.pr.gov.br/NFe_NFCe/VisaoGeral.html',
    optional: false,
  },
  {
    id: 'portal_nacional',
    label: 'Portal Nacional da NF-e (informes)',
    url: 'https://www.nfe.fazenda.gov.br/portal/informe.aspx?ehCTG=false',
    optional: true,
  },
] as const;

export type FiscalSourceId = (typeof FISCAL_SOURCES)[number]['id'];
export const FISCAL_SOURCE_IDS = FISCAL_SOURCES.map((s) => s.id) as FiscalSourceId[];
export const sourceById = (id: string) => FISCAL_SOURCES.find((s) => s.id === id);

/** Texto guardado por fonte (o bastante para a página inteira de avisos). */
export const SOURCE_TEXT_MAX = 120_000;
/** Linha mais curta que isto não conta como novidade (data solta, "Leia mais", contador). */
const MIN_NEWS_LINE = 15;
/** Linhas novas de uma fonte que vão para a IA. */
export const NEWS_LINES_MAX = 60;
/** Primeira leitura de uma fonte (sem a do dia anterior): só o começo, onde ficam os avisos novos. */
export const FIRST_READ_LINES = 40;

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ordm: 'º',
  ordf: 'ª',
  ndash: '–',
  mdash: '—',
  laquo: '«',
  raquo: '»',
  hellip: '…',
  ccedil: 'ç',
  Ccedil: 'Ç',
  atilde: 'ã',
  Atilde: 'Ã',
  otilde: 'õ',
  Otilde: 'Õ',
  aacute: 'á',
  Aacute: 'Á',
  eacute: 'é',
  Eacute: 'É',
  iacute: 'í',
  Iacute: 'Í',
  oacute: 'ó',
  Oacute: 'Ó',
  uacute: 'ú',
  Uacute: 'Ú',
  acirc: 'â',
  Acirc: 'Â',
  ecirc: 'ê',
  Ecirc: 'Ê',
  ocirc: 'ô',
  Ocirc: 'Ô',
  agrave: 'à',
  Agrave: 'À',
  uuml: 'ü',
};

function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (all, e: string) => {
    if (e[0] === '#') {
      const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ' ';
    }
    return ENTITIES[e] ?? all;
  });
}

/**
 * HTML → texto em linhas: tira script, estilo, comentários e tags (bloco vira quebra de linha),
 * decodifica as entidades e junta os espaços. Linhas iguais seguidas viram uma.
 */
export function htmlToText(html: string): string {
  const s = html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|svg|head|template)\b[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(
      /<\/?(p|div|br|li|ul|ol|tr|td|th|table|h[1-6]|section|article|header|footer|nav|dd|dt|option|blockquote)\b[^>]*>/gi,
      '\n',
    )
    .replace(/<[^>]*>/g, ' ');
  const out: string[] = [];
  for (const raw of decodeEntities(s).split('\n')) {
    // eslint-disable-next-line no-control-regex
    const line = raw
      .replace(/[\u0000-\u001f\u007f]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (line && line !== out[out.length - 1]) out.push(line);
  }
  return out.join('\n').slice(0, SOURCE_TEXT_MAX);
}

export const textHash = (text: string) => createHash('sha256').update(text).digest('hex');

const meaningful = (l: string) => l.length >= MIN_NEWS_LINE && /\p{L}{3}/u.test(l);

/**
 * Linhas que apareceram desde a leitura anterior (na ordem da página). Sem leitura anterior, o
 * começo da página (onde os portais põem o aviso mais novo).
 */
export function newLines(prev: string | null, next: string): string[] {
  const lines = next.split('\n').filter(meaningful);
  if (prev === null) return lines.slice(0, FIRST_READ_LINES).map((l) => l.slice(0, 300));
  const seen = new Set(prev.split('\n'));
  return lines
    .filter((l) => !seen.has(l))
    .slice(0, NEWS_LINES_MAX)
    .map((l) => l.slice(0, 300));
}

/** "Versão atualizada até a NT 2025.002 v.1.30" do MOC → "NT 2025.002 v.1.30". */
export function mocVersion(text: string): string | null {
  const m =
    /atualizad[oa]\s+at[ée]\s+(?:a\s+)?(NT\s*\d{4}[.\s]\d{3}(?:\s*[-–]?\s*v(?:ers[ãa]o)?\.?\s*\d+(?:\.\d+)*)?)/i.exec(
      text,
    );
  return m ? m[1]!.replace(/\s+/g, ' ').trim() : null;
}

const MONTHS = [
  'janeiro',
  'fevereiro',
  'marco',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
];
const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
/** Data que existe (31/02 não), entre 2000 e 2100, em AAAA-MM-DD. */
function iso(y: number, m: number, d: number): string | null {
  if (y < 2000 || y > 2100 || m < 1 || m > 12 || d < 1) return null;
  const t = new Date(Date.UTC(y, m - 1, d));
  if (t.getUTCMonth() !== m - 1 || t.getUTCDate() !== d) return null;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/**
 * Datas escritas no texto (dd/mm/aaaa, dd.mm.aaaa, dd-mm-aaaa e "5 de abril de 2027"), em
 * AAAA-MM-DD. A daily só grava no calendário uma data que está escrita na página oficial.
 */
export function datesIn(text: string): Set<string> {
  const out = new Set<string>();
  for (const m of text.matchAll(/\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})\b/g)) {
    const d = iso(Number(m[3]), Number(m[2]), Number(m[1]));
    if (d) out.add(d);
  }
  const folded = fold(text);
  for (const m of folded.matchAll(/\b(\d{1,2})(?:º|o)?\s+de\s+([a-z]+)\s+de\s+(\d{4})\b/g)) {
    const month = MONTHS.indexOf(m[2]!) + 1;
    const d = month ? iso(Number(m[3]), month, Number(m[1])) : null;
    if (d) out.add(d);
  }
  return out;
}

/** "nt 2026.5" / "NT2026.005" / "Nota Técnica 2026.005" → "NT 2026.005"; o resto, como veio. */
export function normalizeCode(raw: string): string {
  const s = raw.replace(/\s+/g, ' ').trim();
  const nt = /^(?:NT|nota t[ée]cnica)\s*(\d{4})[.\s](\d{1,3})(?:\s*v\.?\s*([\d.]+))?$/i.exec(s);
  if (nt) return `NT ${nt[1]}.${nt[2]!.padStart(3, '0')}`;
  const pl = /^PL[_\s]?(\d{3}[a-z]?)$/i.exec(s);
  if (pl) return `PL_${pl[1]!.toLowerCase()}`;
  return s.slice(0, 40);
}
