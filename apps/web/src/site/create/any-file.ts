/**
 * Qualquer arquivo no campo da criação (0.350.2, pedido do David: "precisa aceitar todo tipo de
 * arquivo no prompt"). O navegador descobre o que é pelo conteúdo (não só pela extensão) e manda
 * para a IA do jeito que ela lê:
 * - foto em qualquer formato que o navegador abre (JPG, PNG, WebP, GIF, BMP, AVIF, SVG, ICO; HEIC
 *   e TIFF onde o navegador abre) → reduzida e enviada como imagem;
 * - PDF → como está; maior que o limite, as primeiras páginas viram fotos;
 * - Word, Excel, PowerPoint e os do LibreOffice (docx, xlsx, pptx, odt, ods, odp) → o texto de
 *   dentro, lido aqui mesmo (o arquivo é um zip de XML);
 * - texto, CSV, planilha salva como texto, HTML, JSON, RTF → o texto.
 * O servidor continua aceitando só imagem, PDF e texto: nada de arquivo estranho passa para lá.
 */

export type FileKind = 'pdf' | 'image' | 'office' | 'text' | 'unknown';

const IMAGE_EXT =
  /\.(jpe?g|jfif|pjpeg|png|webp|gif|bmp|dib|avif|svg|ico|cur|tiff?|heic|heif|apng)$/i;
const OFFICE_EXT = /\.(docx|docm|dotx|xlsx|xlsm|xltx|pptx|ppsx|odt|ods|odp)$/i;
const TEXT_EXT = /\.(txt|text|csv|tsv|md|markdown|json|html?|xml|rtf|log|ini|tab)$/i;

/** Rótulo curto para o anexo ("PDF", "Foto", "Documento"…). */
export function fileLabel(f: File): string {
  const k = kindByName(f);
  if (k === 'pdf') return 'PDF';
  if (k === 'image') return 'Foto';
  if (/\.(xlsx|xlsm|xltx|ods|csv|tsv)$/i.test(f.name)) return 'Planilha';
  if (k === 'office' || k === 'text') return 'Documento';
  return 'Arquivo';
}

/** O que o arquivo parece ser pelo nome e pelo tipo que o sistema informou. */
export function kindByName(f: { name: string; type: string }): FileKind {
  const t = f.type.toLowerCase();
  if (t === 'application/pdf' || /\.pdf$/i.test(f.name)) return 'pdf';
  if (t.startsWith('image/') || IMAGE_EXT.test(f.name)) return 'image';
  if (OFFICE_EXT.test(f.name) || /officedocument|opendocument/.test(t)) return 'office';
  if (t.startsWith('text/') || TEXT_EXT.test(f.name) || t === 'application/json') return 'text';
  return 'unknown';
}

/** O que o arquivo é pelos primeiros bytes (a extensão pode mentir: "cardapio.png" que é JPEG). */
export function kindByBytes(b: Uint8Array): FileKind | null {
  const s = (i: number, txt: string) => [...txt].every((c, k) => b[i + k] === c.charCodeAt(0));
  if (s(0, '%PDF-')) return 'pdf';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image';
  if (b[0] === 0x89 && s(1, 'PNG')) return 'image';
  if (s(0, 'GIF8') || s(0, 'BM')) return 'image';
  if (s(0, 'RIFF') && s(8, 'WEBP')) return 'image';
  if (s(4, 'ftyp') && /^(avif|avis|heic|heix|heif|mif1|msf1|hevc)/.test(ascii(b, 8, 4)))
    return 'image';
  if ((s(0, 'II*\0') || s(0, 'MM\0*')) && b.length > 8) return 'image';
  if (b[0] === 0 && b[1] === 0 && b[2] === 1 && b[3] === 0) return 'image'; // .ico
  if (s(0, 'PK\x03\x04')) return 'office';
  return null;
}

const ascii = (b: Uint8Array, at: number, n: number) =>
  String.fromCharCode(...b.subarray(at, at + n));

/** Tipo final: os bytes mandam; sem assinatura conhecida, vale o nome; texto legível vira texto. */
export async function detectKind(f: File): Promise<FileKind> {
  const head = new Uint8Array(await f.slice(0, 64).arrayBuffer());
  const byBytes = kindByBytes(head);
  if (byBytes) return byBytes;
  const byName = kindByName(f);
  if (byName !== 'unknown') return byName;
  // Sem extensão conhecida: se o começo é texto legível, é texto.
  const sample = new Uint8Array(await f.slice(0, 4096).arrayBuffer());
  return looksLikeText(sample) ? 'text' : 'unknown';
}

export function looksLikeText(b: Uint8Array): boolean {
  if (!b.length) return false;
  let bad = 0;
  for (const c of b) if (c === 0 || (c < 9 && c !== 0) || (c > 13 && c < 32 && c !== 27)) bad++;
  return bad / b.length < 0.02;
}

/* ----------------------------------- texto ----------------------------------- */

/** Texto de um arquivo de texto: UTF-8; se não for (CSV do Excel no Windows), Windows-1252. */
export function decodeText(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^\uFEFF/, '');
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};
export function unescapeXml(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

const stripTags = (s: string) => unescapeXml(s.replace(/<[^>]*>/g, ''));
const tidy = (s: string) =>
  s
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();

/** Texto legível de HTML, RTF ou texto comum. */
export function plainText(name: string, raw: string): string {
  if (/\.html?$/i.test(name) || /^\s*<(!doctype|html)/i.test(raw))
    return tidy(
      stripTags(
        raw
          .replace(/<(script|style)[\s\S]*?<\/\1>/gi, '')
          .replace(/<br\s*\/?>/gi, '\n')
          .replace(/<\/(p|div|li|tr|h\d)>/gi, '\n')
          .replace(/<\/t[dh]>/gi, ' | '),
      ),
    );
  if (/^\{\\rtf/.test(raw))
    return tidy(
      raw
        .replace(/\\par[d]?\b/g, '\n')
        .replace(/\\'([0-9a-f]{2})/gi, (_, h: string) =>
          new TextDecoder('windows-1252').decode(new Uint8Array([parseInt(h, 16)])),
        )
        .replace(/\\[a-z]+-?\d* ?/gi, '')
        .replace(/[{}]/g, ''),
    );
  return tidy(raw);
}

/* ------------------------------ Office (zip de XML) ------------------------------ */

interface ZipEntry {
  name: string;
  method: number;
  size: number;
  offset: number;
}

/** Lista os arquivos de dentro de um zip (diretório central). */
export function zipEntries(buf: Uint8Array): ZipEntry[] {
  const v = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 66_000); i--)
    if (v.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  if (eocd < 0) throw new Error('zip');
  const count = v.getUint16(eocd + 10, true);
  let p = v.getUint32(eocd + 16, true);
  const out: ZipEntry[] = [];
  for (let n = 0; n < count && p + 46 <= buf.length; n++) {
    if (v.getUint32(p, true) !== 0x02014b50) break;
    const method = v.getUint16(p + 10, true);
    const size = v.getUint32(p + 20, true);
    const nameLen = v.getUint16(p + 28, true);
    const extra = v.getUint16(p + 30, true);
    const comment = v.getUint16(p + 32, true);
    const offset = v.getUint32(p + 42, true);
    const name = new TextDecoder().decode(buf.subarray(p + 46, p + 46 + nameLen));
    out.push({ name, method, size, offset });
    p += 46 + nameLen + extra + comment;
  }
  return out;
}

/** Conteúdo de um arquivo do zip (guardado ou comprimido com deflate). */
export async function zipRead(buf: Uint8Array, e: ZipEntry): Promise<Uint8Array> {
  const v = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  if (v.getUint32(e.offset, true) !== 0x04034b50) throw new Error('zip');
  const start = e.offset + 30 + v.getUint16(e.offset + 26, true) + v.getUint16(e.offset + 28, true);
  const data = buf.subarray(start, start + e.size);
  if (e.method === 0) return data;
  if (e.method !== 8) throw new Error('zip');
  const stream = new Blob([data as BlobPart])
    .stream()
    .pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

const MAX_XML = 8 * 1024 * 1024;
const byNumber = (a: ZipEntry, b: ZipEntry) =>
  Number(/(\d+)\.xml$/.exec(a.name)?.[1] ?? 0) - Number(/(\d+)\.xml$/.exec(b.name)?.[1] ?? 0);

/** Texto de dentro de um docx, xlsx, pptx, odt, ods ou odp. */
export async function officeText(bytes: Uint8Array): Promise<string> {
  const entries = zipEntries(bytes);
  const read = async (e: ZipEntry) =>
    e.size > MAX_XML ? '' : new TextDecoder().decode(await zipRead(bytes, e));
  const find = (re: RegExp) => entries.filter((e) => re.test(e.name)).sort(byNumber);

  // Word
  const doc = find(/^word\/document\.xml$/)[0];
  if (doc)
    return tidy(
      stripTags(
        (await read(doc))
          .replace(/<w:tab\/>/g, '\t')
          .replace(/<w:br\/>/g, '\n')
          .replace(/<\/w:p>/g, '\n')
          .replace(/<\/w:tc>/g, ' | '),
      ),
    );

  // Excel: textos repetidos ficam em sharedStrings; cada célula aponta para eles.
  const sheets = find(/^xl\/worksheets\/sheet\d+\.xml$/);
  if (sheets.length) {
    const sst = find(/^xl\/sharedStrings\.xml$/)[0];
    const shared = sst
      ? [...(await read(sst)).matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) =>
          stripTags(m[1]!.replace(/<rPh[\s\S]*?<\/rPh>/g, '')),
        )
      : [];
    const lines: string[] = [];
    for (const s of sheets.slice(0, 10)) {
      for (const row of (await read(s)).matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
        const cells = [...row[1]!.matchAll(/<c([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)].map((c) => {
          const attrs = c[1]!;
          const inner = c[2] ?? '';
          const val = /<v>([\s\S]*?)<\/v>/.exec(inner)?.[1];
          if (/t="s"/.test(attrs)) return shared[Number(val)] ?? '';
          if (/t="inlineStr"/.test(attrs)) return stripTags(inner);
          return val !== undefined ? unescapeXml(val) : '';
        });
        const line = cells.map((x) => x.trim()).filter(Boolean);
        if (line.length) lines.push(line.join(' | '));
      }
      lines.push('');
    }
    return tidy(lines.join('\n'));
  }

  // PowerPoint
  const slides = find(/^ppt\/slides\/slide\d+\.xml$/);
  if (slides.length) {
    const out: string[] = [];
    for (const s of slides.slice(0, 60))
      out.push(stripTags((await read(s)).replace(/<\/a:p>/g, '\n')));
    return tidy(out.join('\n\n'));
  }

  // LibreOffice (odt, ods, odp)
  const content = find(/^content\.xml$/)[0];
  if (content)
    return tidy(
      stripTags(
        (await read(content))
          .replace(/<text:tab\/>/g, '\t')
          .replace(/<text:line-break\/>/g, '\n')
          .replace(/<\/text:(p|h)>/g, '\n')
          .replace(/<\/table:table-cell>/g, ' | ')
          .replace(/<\/table:table-row>/g, '\n'),
      ),
    );

  return '';
}
