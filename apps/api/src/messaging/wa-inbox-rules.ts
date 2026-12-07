/**
 * Regras sem banco da caixa de conversas do WhatsApp (testadas em wa-inbox-rules.test.ts).
 */

/** Áudio e foto que a caixa guarda e serve: o tipo sai do conteúdo, nunca do que veio escrito. */
export type InboxMime =
  | 'audio/ogg'
  | 'audio/webm'
  | 'audio/mp4'
  | 'audio/mpeg'
  | 'image/jpeg'
  | 'image/png'
  | 'image/webp'
  | 'image/gif';

/**
 * Tipo pelo começo do arquivo. Null = nem áudio nem foto conhecidos (a mensagem fica sem o
 * arquivo). Nunca SVG nem HTML: o arquivo é servido no mesmo endereço do sistema.
 */
export function sniffInboxMedia(b: Uint8Array): InboxMime | null {
  const at = (i: number, txt: string) => {
    if (b.length < i + txt.length) return false;
    for (let k = 0; k < txt.length; k++) if (b[i + k] !== txt.charCodeAt(k)) return false;
    return true;
  };
  if (at(0, 'OggS')) return 'audio/ogg';
  if (b.length > 4 && b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3)
    return 'audio/webm';
  if (at(4, 'ftyp')) return 'audio/mp4';
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (at(0, '\x89PNG\r\n\x1a\n')) return 'image/png';
  if (at(0, 'RIFF') && at(8, 'WEBP')) return 'image/webp';
  if (at(0, 'GIF87a') || at(0, 'GIF89a')) return 'image/gif';
  // MP3 por último: ID3 ou o quadro 0xFFE… (o JPEG, 0xFFD8, já saiu acima).
  if (at(0, 'ID3') || (b.length > 2 && b[0] === 0xff && (b[1]! & 0xe0) === 0xe0))
    return 'audio/mpeg';
  return null;
}

/** Documento qualquer que a equipe manda pela caixa do WhatsApp (o navegador sobe com este tipo). */
export const INBOX_FILE_TYPE = 'application/vnd.comandou.file';

/** Documento: tipo pela extensão do nome, numa lista fixa (nunca HTML nem SVG). */
const DOC_MIME: Record<string, string> = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  odt: 'application/vnd.oasis.opendocument.text',
  ods: 'application/vnd.oasis.opendocument.spreadsheet',
  odp: 'application/vnd.oasis.opendocument.presentation',
  rtf: 'application/rtf',
  txt: 'text/plain',
  csv: 'text/csv',
  zip: 'application/zip',
  rar: 'application/vnd.rar',
  '7z': 'application/x-7z-compressed',
  xml: 'application/xml',
  json: 'application/json',
};

/**
 * Nome de arquivo que dá para mostrar e baixar: sem pasta, sem caractere de controle e sem os
 * que o Windows recusa; até 120 letras, guardando a extensão.
 */
export function safeFileName(name: string | null | undefined): string | null {
  const base = (name ?? '').split(/[\\/]/).pop() ?? '';
  const clean = base
    .normalize('NFC')
    .replace(/[\u0000-\u001f\u007f<>:"|?*]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '');
  if (!clean) return null;
  if (clean.length <= 120) return clean;
  const ext = /\.[^.]{1,8}$/.exec(clean)?.[0] ?? '';
  return clean.slice(0, 120 - ext.length) + ext;
}

export type InboxFileKind = 'audio' | 'image' | 'video' | 'document';

/**
 * O que é o arquivo da caixa de conversas (0.351): áudio, foto, vídeo ou documento. O tipo sai do
 * conteúdo; `hint` (o tipo informado ou o tipo da mensagem do WhatsApp) só desempata o que o
 * conteúdo não diz sozinho (MP4 de áudio ou de vídeo, WebM). O resto é documento, com o tipo
 * pela extensão (lista fixa) e sempre servido como download.
 */
export function classifyInboxFile(
  data: Uint8Array,
  hint: { mime?: string | null; kind?: string | null; name?: string | null } = {},
): { kind: InboxFileKind; mime: string; name: string | null } | null {
  if (!data.length) return null;
  const at = (i: number, txt: string) => {
    if (data.length < i + txt.length) return false;
    for (let k = 0; k < txt.length; k++) if (data[i + k] !== txt.charCodeAt(k)) return false;
    return true;
  };
  const name = safeFileName(hint.name);
  const said = (hint.mime ?? '').toLowerCase();
  const wantsVideo = hint.kind === 'video' || said.startsWith('video/');
  const wantsAudio = hint.kind === 'audio' || said.startsWith('audio/');
  const wantsDoc = hint.kind === 'document';
  const s = wantsDoc && !at(0, '%PDF-') ? null : sniffInboxMedia(data);
  if (s === 'audio/mp4') {
    const brand = String.fromCharCode(...data.subarray(8, 12));
    if (wantsAudio || /^M4[ABP] $/.test(brand)) return { kind: 'audio', mime: 'audio/mp4', name };
    return { kind: 'video', mime: brand === 'qt  ' ? 'video/quicktime' : 'video/mp4', name };
  }
  if (s === 'audio/webm')
    return wantsVideo
      ? { kind: 'video', mime: 'video/webm', name }
      : { kind: 'audio', mime: s, name };
  if (s?.startsWith('audio/')) return { kind: 'audio', mime: s, name };
  if (s?.startsWith('image/')) return { kind: 'image', mime: s, name };
  const ext = /\.([a-z0-9]{1,8})$/i.exec(name ?? '')?.[1]?.toLowerCase() ?? '';
  // PDF só pela assinatura (0.353): o PDF abre no leitor do navegador, então um arquivo qualquer
  // com nome .pdf não ganha esse tipo.
  const mime = at(0, '%PDF-')
    ? 'application/pdf'
    : ext === 'pdf'
      ? 'application/octet-stream'
      : (DOC_MIME[ext] ?? 'application/octet-stream');
  return {
    kind: 'document',
    mime,
    name: name ?? (mime === 'application/pdf' ? 'documento.pdf' : 'arquivo'),
  };
}

/** Cabeçalho para baixar com o nome certo (acentos pelo filename*; o simples só com ASCII). */
export function attachmentHeader(name: string | null, inline = false): string {
  const n = safeFileName(name) ?? 'arquivo';
  const ascii = n.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  return `${inline ? 'inline' : 'attachment'}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(n)}`;
}

/** Chave da conversa (a mesma da IA): o número quando o WhatsApp informa, senão os dígitos do JID. */
export function chatKeyOf(from: string | null | undefined, jid: string): string {
  return from || jid.split('@')[0]!.replace(/\D/g, '');
}

/** Número de verdade de um JID de telefone (null para @lid, que esconde o número). */
export function phoneOfJid(jid: string | null | undefined): string | null {
  const m = /^([0-9]{8,20})@s\.whatsapp\.net$/.exec(jid ?? '');
  return m ? m[1]! : null;
}

const KIND_LABEL: Record<string, string> = {
  image: '📷 Foto',
  audio: '🎤 Áudio',
  video: '🎥 Vídeo',
  document: '📄 Documento',
  sticker: 'Figurinha',
  location: '📍 Localização',
  contact: '👤 Contato',
  other: 'Mensagem',
};

/** Linha da lista de conversas: o texto, ou o tipo com a legenda ("📷 Foto · olha"). */
export function previewOf(kind: string, body: string, seconds?: number | null): string {
  const text = body.replace(/\s+/g, ' ').trim();
  if (kind === 'text') return text.slice(0, 200);
  const label =
    kind === 'audio' && seconds
      ? `${KIND_LABEL.audio} ${clock(seconds)}`
      : (KIND_LABEL[kind] ?? '');
  return (text ? `${label} · ${text}` : label).slice(0, 200);
}

/** 0:07, 1:32 (duração do áudio). */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/**
 * Até quando a IA fica quieta quando alguém da equipe responde pela caixa (a mesma regra de
 * quando a IA chama a equipe): os minutos da tela Assistente de IA, ou 30 dias quando a conversa
 * só volta à IA pelas mãos da equipe (handoff_minutes = 0).
 */
export function takeoverUntil(handoffMinutes: number, now = Date.now()): Date {
  const min = handoffMinutes > 0 ? handoffMinutes : 30 * 24 * 60;
  return new Date(now + min * 60_000);
}

/** Atalho da resposta rápida: minúsculas, sem acento, sem a barra ("/Pix Já" → "pix-ja"). */
export function cleanShortcut(raw: string): string | null {
  const s = raw
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/^\/+/, '')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9_-]/g, '')
    .slice(0, 24);
  return s || null;
}

// Respostas rápidas prontas e variáveis: @comandou/shared (quick-reply.ts), usadas na tela também.
export { DEFAULT_QUICK_REPLIES, type QuickReplyDraft } from '@comandou/shared';
