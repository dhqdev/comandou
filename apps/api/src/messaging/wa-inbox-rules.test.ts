import { describe, expect, it } from 'vitest';
import {
  chatKeyOf,
  cleanShortcut,
  clock,
  phoneOfJid,
  previewOf,
  sniffInboxMedia,
  takeoverUntil,
} from './wa-inbox-rules';

const b = (...parts: (string | number[])[]) =>
  Buffer.concat(
    parts.map((p) => (typeof p === 'string' ? Buffer.from(p, 'latin1') : Buffer.from(p))),
  );

describe('regras da caixa de conversas do WhatsApp', () => {
  it('reconhece áudio e foto pelo conteúdo e recusa o resto (SVG, HTML, PDF)', () => {
    expect(sniffInboxMedia(b('OggS', [0, 2]))).toBe('audio/ogg');
    expect(sniffInboxMedia(b([0x1a, 0x45, 0xdf, 0xa3, 1]))).toBe('audio/webm');
    expect(sniffInboxMedia(b([0, 0, 0, 0x20], 'ftypM4A '))).toBe('audio/mp4');
    expect(sniffInboxMedia(b('ID3', [3, 0]))).toBe('audio/mpeg');
    expect(sniffInboxMedia(b([0xff, 0xfb, 0x90]))).toBe('audio/mpeg');
    expect(sniffInboxMedia(b([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg');
    expect(sniffInboxMedia(b('\x89PNG\r\n\x1a\n', [0]))).toBe('image/png');
    expect(sniffInboxMedia(b('RIFF', [0, 0, 0, 0], 'WEBPVP8 '))).toBe('image/webp');
    expect(sniffInboxMedia(b('GIF89a'))).toBe('image/gif');
    for (const bad of ['<svg onload=1>', '<html>', '%PDF-1.4', ''])
      expect(sniffInboxMedia(b(bad))).toBeNull();
  });

  it('a chave da conversa é a mesma da IA: o número, ou os dígitos do @lid', () => {
    expect(chatKeyOf('5511987654321', '123456789012345@lid')).toBe('5511987654321');
    expect(chatKeyOf(null, '123456789012345@lid')).toBe('123456789012345');
    expect(phoneOfJid('5511987654321@s.whatsapp.net')).toBe('5511987654321');
    expect(phoneOfJid('123456789012345@lid')).toBeNull();
  });

  it('a linha da lista mostra o texto ou o tipo com a legenda', () => {
    expect(previewOf('text', ' Oi,\n tudo bem? ')).toBe('Oi, tudo bem?');
    expect(previewOf('audio', '', 67)).toBe('🎤 Áudio 1:07');
    expect(previewOf('image', 'olha')).toBe('📷 Foto · olha');
    expect(previewOf('sticker', '')).toBe('Figurinha');
    expect(clock(5)).toBe('0:05');
  });

  it('responder pela caixa deixa a IA quieta pelo tempo da tela da IA (ou 30 dias no manual)', () => {
    const now = Date.UTC(2026, 11, 2, 12);
    expect(takeoverUntil(60, now).getTime() - now).toBe(3_600_000);
    expect(takeoverUntil(0, now).getTime() - now).toBe(30 * 86_400_000);
  });

  it('atalho da resposta rápida sem barra, acento nem espaço', () => {
    expect(cleanShortcut('/Pix Já')).toBe('pix-ja');
    expect(cleanShortcut('  Horário ')).toBe('horario');
    expect(cleanShortcut('///')).toBeNull();
  });
});
