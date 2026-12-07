/** Chave de uma mensagem do Baileys (só o que usamos). */
export interface WAKey {
  remoteJid?: string | null;
  id?: string | null;
  fromMe?: boolean | null;
  participant?: string | null;
  /** Conversa em LID (número escondido), Baileys 6: o número de verdade, quando vem. */
  senderPn?: string | null;
  /** Baileys 7: o outro endereço da conversa (o número, quando a conversa vem em LID). */
  remoteJidAlt?: string | null;
  participantAlt?: string | null;
}

/** Mensagem do Baileys (só o que usamos). */
export interface WAMessageLike {
  key: WAKey;
  message?: Record<string, unknown> | null;
  pushName?: string | null;
  messageTimestamp?: number | { toNumber(): number } | null;
  /** 2 = CIPHERTEXT: o Baileys não conseguiu abrir a mensagem (motivo em messageStubParameters) */
  messageStubType?: number | null;
  messageStubParameters?: (string | null | undefined)[] | null;
}

/** proto.WebMessageInfo.StubType.CIPHERTEXT */
const CIPHERTEXT = 2;

export type InboundKind =
  | 'text'
  | 'image'
  | 'audio'
  | 'video'
  | 'document'
  | 'sticker'
  | 'location'
  | 'contact'
  | 'reaction'
  | 'other';

/** Mensagem de cliente que o gateway repassa para a API. */
export interface InboundMessage {
  tenantId: string;
  /** id da mensagem no WhatsApp (para marcar como lida ou reagir) */
  id: string;
  /** conversa: responda para este JID (pode ser @lid, sem o número) */
  jid: string;
  /** número do cliente só com dígitos, quando o WhatsApp informa */
  from: string | null;
  kind: InboundKind;
  /** texto, legenda da mídia ou a opção escolhida num botão/lista */
  text: string;
  pushName: string | null;
  /** ISO */
  timestamp: string;
  /**
   * Mandada pelo próprio WhatsApp da loja (celular ou WhatsApp Web), não pelo cliente: a API só
   * guarda na conversa (caixa de entrada do sistema), a IA não responde.
   */
  fromMe?: boolean;
  /**
   * Áudio, foto, figurinha, vídeo ou documento: o arquivo vai junto (base64), até
   * MAX_INBOUND_MEDIA_BYTES; documento com o nome (0.351).
   */
  media?: { mimetype: string; data: string; seconds?: number; ptt?: boolean; fileName?: string };
  /** Reação (kind 'reaction'): id da mensagem que recebeu o emoji (`text`; vazio = tirou). */
  reactTo?: string;
}

/** Maior arquivo que o gateway baixa e repassa (áudio, foto, figurinha, vídeo, documento). */
export const MAX_INBOUND_MEDIA_BYTES = 16 * 1024 * 1024;

/** Campo da mensagem do Baileys que tem a mídia que repassamos. */
export type MediaField =
  'audioMessage' | 'imageMessage' | 'stickerMessage' | 'videoMessage' | 'documentMessage';

const MEDIA_FIELDS: readonly MediaField[] = [
  'audioMessage',
  'imageMessage',
  'stickerMessage',
  'videoMessage',
  'documentMessage',
];

const DEFAULT_MIME: Record<MediaField, string> = {
  audioMessage: 'audio/ogg',
  imageMessage: 'image/jpeg',
  stickerMessage: 'image/webp',
  videoMessage: 'video/mp4',
  documentMessage: 'application/octet-stream',
};

/** Qual mídia baixar desta mensagem (null = nenhuma), com o tamanho e a duração que ela diz ter. */
export function mediaOf(raw: WAMessageLike): {
  field: MediaField;
  bytes: number;
  seconds?: number;
  ptt?: boolean;
  mimetype: string;
  fileName?: string;
} | null {
  const c = unwrap(raw.message);
  if (!c) return null;
  for (const field of MEDIA_FIELDS) {
    const m = c[field];
    if (!m || typeof m !== 'object') continue;
    const len = Number((m as { fileLength?: unknown }).fileLength ?? 0) || 0;
    const secs = Number((m as { seconds?: unknown }).seconds ?? 0) || 0;
    const fileName = str((m as { fileName?: unknown }).fileName).slice(0, 255);
    const mime = str((m as { mimetype?: unknown }).mimetype)
      .split(';')[0]!
      .trim()
      .toLowerCase();
    return {
      field,
      bytes: len,
      ...(secs ? { seconds: secs } : {}),
      ...((m as { ptt?: unknown }).ptt ? { ptt: true } : {}),
      ...(fileName ? { fileName } : {}),
      mimetype: /^[a-z]+\/[a-z0-9.+-]{1,100}$/.test(mime) ? mime : DEFAULT_MIME[field],
    };
  }
  return null;
}

/** Embrulhos que o WhatsApp põe em volta do conteúdo (temporária, ver uma vez, editada...). */
const WRAPPERS = [
  'ephemeralMessage',
  'viewOnceMessage',
  'viewOnceMessageV2',
  'viewOnceMessageV2Extension',
  'documentWithCaptionMessage',
  'editedMessage',
];

type Content = Record<string, Record<string, unknown> | string | undefined>;

function unwrap(m: Record<string, unknown> | null | undefined): Content | null {
  let cur = m as Content | null | undefined;
  for (let i = 0; i < 5 && cur; i++) {
    const w = WRAPPERS.find((k) => cur![k]);
    if (!w) break;
    cur = (cur[w] as { message?: Content } | undefined)?.message;
  }
  return cur ?? null;
}

const str = (v: unknown) => (typeof v === 'string' ? v : '');

const PERSONAL = /^([0-9]{5,20})(?::[0-9]+)?@(s\.whatsapp\.net|lid)$/;

/**
 * Mensagem de cliente que chegou mas não abriu (o WhatsApp não entregou a chave a este aparelho,
 * comum logo depois de ler o QR Code). O Baileys já pede ao celular do cliente para mandar de
 * novo; aqui só serve para o log dizer o que aconteceu, em vez de a mensagem sumir calada.
 * Devolve o motivo, ou null se a mensagem abriu (ou não é de cliente).
 */
export function unreadableReason(raw: WAMessageLike): string | null {
  if (raw.messageStubType !== CIPHERTEXT || raw.message || raw.key?.fromMe) return null;
  if (!PERSONAL.test(raw.key?.remoteJid ?? '')) return null;
  return String(raw.messageStubParameters?.[0] ?? 'sem motivo').slice(0, 120);
}

/**
 * Converte a mensagem do Baileys no formato da API. Só conversas individuais de clientes:
 * grupos, status, canais e avisos de protocolo (apagou, votou) ficam de fora (null). Reação vai
 * como kind 'reaction' com o id da mensagem em `reactTo`.
 * Mensagem da própria conta (fromMe) só passa com `opts.fromMe` (o que a loja respondeu pelo
 * celular, para a conversa ficar inteira no sistema).
 */
export function parseInbound(
  tenantId: string,
  raw: WAMessageLike,
  opts: { fromMe?: boolean } = {},
): InboundMessage | null {
  const jid = raw.key?.remoteJid ?? '';
  const id = raw.key?.id ?? '';
  if (!id || (raw.key.fromMe && !opts.fromMe)) return null;
  const pm = PERSONAL.exec(jid);
  if (!pm) return null;
  const c = unwrap(raw.message);
  if (!c) return null;
  let kind: InboundKind;
  let text = '';
  let reactTo: string | undefined;
  const sub = (k: string) => c[k] as Record<string, unknown> | undefined;
  if (typeof c.conversation === 'string') {
    kind = 'text';
    text = c.conversation;
  } else if (sub('extendedTextMessage')) {
    kind = 'text';
    text = str(sub('extendedTextMessage')!.text);
  } else if (sub('imageMessage')) {
    kind = 'image';
    text = str(sub('imageMessage')!.caption);
  } else if (sub('videoMessage')) {
    kind = 'video';
    text = str(sub('videoMessage')!.caption);
  } else if (sub('audioMessage')) kind = 'audio';
  else if (sub('documentMessage')) {
    kind = 'document';
    text = str(sub('documentMessage')!.caption) || str(sub('documentMessage')!.fileName);
  } else if (sub('stickerMessage')) kind = 'sticker';
  else if (sub('locationMessage') || sub('liveLocationMessage')) {
    kind = 'location';
    const l = (sub('locationMessage') ?? sub('liveLocationMessage'))!;
    text = [str(l.name), str(l.address)].filter(Boolean).join(' - ');
  } else if (sub('contactMessage') || sub('contactsArrayMessage')) {
    kind = 'contact';
    text = str(sub('contactMessage')?.displayName);
  } else if (sub('buttonsResponseMessage')) {
    kind = 'text';
    text = str(sub('buttonsResponseMessage')!.selectedDisplayText);
  } else if (sub('listResponseMessage')) {
    kind = 'text';
    text = str(sub('listResponseMessage')!.title);
  } else if (sub('templateButtonReplyMessage')) {
    kind = 'text';
    text = str(sub('templateButtonReplyMessage')!.selectedDisplayText);
  } else if (sub('reactionMessage')) {
    // Reação (👍 numa mensagem): vai para a caixa de conversas mostrar no balão, nunca para a IA.
    const r = sub('reactionMessage')!;
    const target = str((r.key as { id?: unknown } | undefined)?.id).slice(0, 128);
    if (!target) return null;
    kind = 'reaction';
    text = str(r.text).slice(0, 32);
    reactTo = target;
  } else if (
    sub('protocolMessage') ||
    sub('pollUpdateMessage') ||
    Object.keys(c).every((k) => k === 'senderKeyDistributionMessage' || k === 'messageContextInfo')
  )
    return null;
  else kind = 'other';
  // Conversa em LID (número escondido): o número real vem em remoteJidAlt (Baileys 7) ou
  // senderPn (6). Sem ele a API não reconhece o cliente pelo telefone.
  const pnFromKey = [raw.key.remoteJidAlt, raw.key.senderPn, raw.key.participantAlt]
    .map((j) => /^([0-9]{5,20})(?::[0-9]+)?@s\.whatsapp\.net$/.exec(j ?? ''))
    .find(Boolean);
  const from = pm[2] === 's.whatsapp.net' ? pm[1] : (pnFromKey?.[1] ?? null);
  const ts = raw.messageTimestamp;
  const secs = typeof ts === 'number' ? ts : ts ? ts.toNumber() : 0;
  return {
    tenantId,
    id,
    jid: jid.replace(/:[0-9]+@/, '@'),
    from,
    kind,
    text: text.slice(0, 4000),
    // Da própria loja, o pushName é o nome da loja, não do cliente.
    pushName: raw.key.fromMe ? null : raw.pushName?.slice(0, 100) || null,
    timestamp: new Date(secs ? secs * 1000 : Date.now()).toISOString(),
    ...(raw.key.fromMe ? { fromMe: true } : {}),
    ...(reactTo ? { reactTo } : {}),
  };
}
