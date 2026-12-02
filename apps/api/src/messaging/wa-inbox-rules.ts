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
