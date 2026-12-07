import { describe, expect, it } from 'vitest';
import {
  CHAT_DOCUMENT_TYPE,
  checkDocument,
  DOCUMENT_UPLOAD_PATH,
  documentDisposition,
  MAX_CHAT_DOCUMENT_BYTES,
} from './chat-document';

const ID = '3f2b8c1e-0d4a-4b6e-9a1f-2c3d4e5f6a7b';

describe('documento nos chats (0.353)', () => {
  it('o tipo cru do documento só vale nas rotas de documento', () => {
    for (const p of [
      '/api/v1/messaging/inbox/uploads',
      `/api/v1/chat/conversations/${ID}/documents`,
      '/api/v1/store/chat/documents',
      `/api/v1/support/chats/${ID}/documents`,
      '/api/v1/help/chat/documents',
      `/api/v1/platform/support/${ID}/documents`,
    ])
      expect(DOCUMENT_UPLOAD_PATH.test(p), p).toBe(true);
    for (const p of [
      '/api/v1/store/chat/files',
      '/api/v1/chat/media',
      '/api/v1/media',
      `/api/v1/chat/conversations/${ID}/messages`,
      '/api/v1/store/chat/documents/extra',
      '/api/v1/chat/conversations/x/documents',
    ])
      expect(DOCUMENT_UPLOAD_PATH.test(p), p).toBe(false);
  });

  it('confere tipo de envio, tamanho e tira o tipo do conteúdo', () => {
    const pdf = Buffer.from('%PDF-1.7\n%%EOF');
    expect(() => checkDocument(pdf, 'application/pdf', 'a.pdf')).toThrow('Envie um arquivo');
    expect(() => checkDocument(Buffer.alloc(0), CHAT_DOCUMENT_TYPE, 'a.pdf')).toThrow();
    expect(() => checkDocument({}, CHAT_DOCUMENT_TYPE, 'a.pdf')).toThrow();
    expect(() =>
      checkDocument(Buffer.alloc(MAX_CHAT_DOCUMENT_BYTES + 1), CHAT_DOCUMENT_TYPE, 'a.zip'),
    ).toThrow('16 MB');
    // PDF pela assinatura, com qualquer nome.
    expect(checkDocument(pdf, `${CHAT_DOCUMENT_TYPE}; x=1`, 'nota.txt').mime).toBe(
      'application/pdf',
    );
    // Nome de PDF sem ser PDF não vira PDF; HTML nunca vira página.
    expect(checkDocument(Buffer.from('oi'), CHAT_DOCUMENT_TYPE, 'falso.pdf').mime).not.toBe(
      'application/pdf',
    );
    const html = checkDocument(Buffer.from('<script>'), CHAT_DOCUMENT_TYPE, '../x/pagina.html');
    expect(html).toMatchObject({ mime: 'application/octet-stream', name: 'pagina.html' });
    expect(checkDocument(Buffer.from('x'), CHAT_DOCUMENT_TYPE, undefined).name).toBe('arquivo');
  });

  it('download sempre anexo, PDF no leitor', () => {
    expect(documentDisposition('application/pdf', 'a.pdf')).toMatch(/^inline; /);
    expect(documentDisposition('application/zip', 'a.zip')).toMatch(/^attachment; /);
    expect(documentDisposition('application/octet-stream', null)).toContain('filename="arquivo"');
  });
});
