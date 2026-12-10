import { UnprocessableEntityException } from '@nestjs/common';
import { attachmentHeader, classifyInboxFile, INBOX_FILE_TYPE } from '../messaging/wa-inbox-rules';

/**
 * Documento nos chats do sistema (0.353): chat da equipe, conversa com o cliente do cardápio e
 * Suporte. Mesmas regras da caixa do WhatsApp (0.351): o navegador sobe o arquivo cru com o tipo
 * próprio `INBOX_FILE_TYPE` e o nome em `?name=`; o tipo de verdade sai do conteúdo (PDF pela
 * assinatura) ou de uma lista fixa pela extensão, nunca do que veio escrito; o nome passa por
 * `safeFileName`; o download é sempre anexo (PDF abre no leitor, com o nome).
 */
export const CHAT_DOCUMENT_TYPE = INBOX_FILE_TYPE;
export const MAX_CHAT_DOCUMENT_BYTES = 16 * 1024 * 1024;

/**
 * Rotas que aceitam o corpo cru de documento (o resto responde 415 antes de ler, `bootstrap.ts`).
 * Rota nova de documento entra aqui e na lista da varredura de segurança.
 */
const ID = '[0-9a-f-]{36}';
export const DOCUMENT_UPLOAD_PATH = new RegExp(
  `/(messaging/inbox/uploads|chat/conversations/${ID}/documents|store/chat/documents|` +
    `support/chats/${ID}/documents|help/chat/documents|platform/support/${ID}/documents)$`,
  'i',
);

export interface ChatDocument {
  mime: string;
  name: string;
  bytes: Buffer;
}

/** Confere o documento enviado no corpo: tipo de envio, tamanho, tipo pelo conteúdo e nome. */
export function checkDocument(
  body: unknown,
  type: string | undefined,
  name: string | undefined,
): ChatDocument {
  const mime = (type ?? '').split(';')[0]!.trim().toLowerCase();
  if (mime !== CHAT_DOCUMENT_TYPE || !Buffer.isBuffer(body) || !body.length)
    throw new UnprocessableEntityException('Envie um arquivo');
  if (body.length > MAX_CHAT_DOCUMENT_BYTES)
    throw new UnprocessableEntityException('Arquivo maior que 16 MB');
  const f = classifyInboxFile(body, { kind: 'document', name: name ?? null });
  if (!f) throw new UnprocessableEntityException('Envie um arquivo');
  return { mime: f.mime, name: f.name ?? 'arquivo', bytes: body };
}

/** Cabeçalho de quem baixa o documento: anexo com o nome (o PDF abre no leitor do navegador). */
export function documentDisposition(mime: string, name: string | null) {
  return attachmentHeader(name, mime === 'application/pdf');
}

/** Nota de voz dos chats do sistema (Suporte, 0.386): os tipos que o gravador do navegador faz. */
const VOICE_TYPES = new Set(['audio/ogg', 'audio/webm', 'audio/mp4', 'audio/mpeg']);
export const MAX_VOICE_NOTE_BYTES = 16 * 1024 * 1024;

/** Confere a nota de voz enviada no corpo: tipo de envio, tamanho e o tipo pelo conteúdo. */
export function checkVoiceNote(body: unknown, type: string | undefined) {
  const mime = (type ?? '').split(';')[0]!.trim().toLowerCase();
  if (!VOICE_TYPES.has(mime) || !Buffer.isBuffer(body) || !body.length)
    throw new UnprocessableEntityException('Envie um áudio');
  if (body.length > MAX_VOICE_NOTE_BYTES)
    throw new UnprocessableEntityException('Áudio maior que 16 MB');
  const f = classifyInboxFile(body, { mime, kind: 'audio' });
  if (!f || f.kind !== 'audio' || !VOICE_TYPES.has(f.mime))
    throw new UnprocessableEntityException('O arquivo não é um áudio válido');
  return { mime: f.mime, bytes: body };
}
