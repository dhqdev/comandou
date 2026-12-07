import { describe, expect, it } from 'vitest';
import { type InboxMessage, mediaKind, toChat } from './WaInbox';

const msg = (over: Partial<InboxMessage>): InboxMessage => ({
  id: 'm1',
  direction: 'in',
  author: 'customer',
  kind: 'document',
  body: '',
  status: 'received',
  error: null,
  createdAt: '2026-12-07T12:00:00Z',
  staffName: null,
  media: null,
  ...over,
});

describe('arquivos da caixa do WhatsApp na conversa (0.351)', () => {
  it('decide o jeito de mostrar pelo tipo e pelo nome', () => {
    expect(mediaKind('image/jpeg')).toBe('image');
    expect(mediaKind('image/png', 'foto.png')).toBe('document');
    expect(mediaKind('video/mp4')).toBe('video');
    expect(mediaKind('audio/ogg')).toBe('audio');
    expect(mediaKind('application/pdf', 'menu.pdf')).toBe('document');
    expect(mediaKind('application/octet-stream')).toBe('document');
  });

  it('documento vira cartão com nome e tamanho, sem repetir o nome como legenda', () => {
    const media = {
      url: '/m/doc',
      mime: 'application/pdf',
      seconds: null,
      name: 'Festa.pdf',
      bytes: 2048,
    };
    const c = toChat(msg({ body: 'Festa.pdf', media }), null);
    expect(c.file).toMatchObject({ kind: 'document', name: 'Festa.pdf', mime: 'application/pdf' });
    expect(c.body).toBe('');
    expect(toChat(msg({ body: 'Segue o cardápio', media }), null).body).toBe('Segue o cardápio');
  });

  it('sem o arquivo, o tipo aparece escrito com a legenda', () => {
    expect(toChat(msg({ kind: 'video', body: 'olha' }), null).body).toBe('🎥 Vídeo\nolha');
  });
});
