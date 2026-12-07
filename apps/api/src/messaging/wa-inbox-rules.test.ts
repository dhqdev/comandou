import { describe, expect, it } from 'vitest';
import {
  attachmentHeader,
  chatKeyOf,
  classifyInboxFile,
  cleanShortcut,
  clock,
  phoneOfJid,
  previewOf,
  safeFileName,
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

describe('arquivos da caixa do WhatsApp (0.351)', () => {
  const mp4 = (brand: string) =>
    new Uint8Array(
      Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from(`ftyp${brand}`), Buffer.alloc(8)]),
    );

  it('separa vídeo de áudio no MP4 e WebM', () => {
    expect(classifyInboxFile(mp4('isom'))).toMatchObject({ kind: 'video', mime: 'video/mp4' });
    expect(classifyInboxFile(mp4('qt  '))).toMatchObject({
      kind: 'video',
      mime: 'video/quicktime',
    });
    expect(classifyInboxFile(mp4('M4A '))).toMatchObject({ kind: 'audio', mime: 'audio/mp4' });
    expect(classifyInboxFile(mp4('isom'), { kind: 'audio' })).toMatchObject({ kind: 'audio' });
    const webm = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 1, 2]);
    expect(classifyInboxFile(webm)).toMatchObject({ kind: 'audio', mime: 'audio/webm' });
    expect(classifyInboxFile(webm, { mime: 'video/webm' })).toMatchObject({ kind: 'video' });
  });

  it('documento tem o tipo de uma lista fixa pelo nome; o resto baixa como arquivo', () => {
    const zip = new Uint8Array(Buffer.from('PK\x03\x04resto'));
    expect(classifyInboxFile(zip, { name: 'cardápio.docx', kind: 'document' })).toEqual({
      kind: 'document',
      mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      name: 'cardápio.docx',
    });
    const html = new Uint8Array(Buffer.from('<html><script>alert(1)</script>'));
    expect(classifyInboxFile(html, { name: 'x.html', mime: 'text/html' })).toMatchObject({
      kind: 'document',
      mime: 'application/octet-stream',
    });
    expect(
      classifyInboxFile(new Uint8Array(Buffer.from('<svg/>')), { name: 'a.svg' }),
    ).toMatchObject({
      mime: 'application/octet-stream',
    });
    expect(classifyInboxFile(new Uint8Array(Buffer.from('%PDF-1.7')))).toMatchObject({
      kind: 'document',
      mime: 'application/pdf',
      name: 'documento.pdf',
    });
    // Foto mandada como documento continua foto pelo conteúdo (a caixa decide o resto).
    const jpg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0]);
    expect(classifyInboxFile(jpg, { kind: 'document', name: 'f.jpg' })).toMatchObject({
      kind: 'document',
    });
    expect(classifyInboxFile(jpg)).toMatchObject({ kind: 'image', mime: 'image/jpeg' });
    expect(classifyInboxFile(new Uint8Array())).toBeNull();
  });

  it('nome seguro para mostrar e baixar', () => {
    expect(safeFileName('../../etc/passwd')).toBe('passwd');
    expect(safeFileName('C:\\fotos\\a<b>.png')).toBe('ab.png');
    expect(safeFileName('  .oculto  ')).toBe('oculto');
    expect(safeFileName('\u0000')).toBeNull();
    const long = `${'a'.repeat(200)}.xlsx`;
    expect(safeFileName(long)).toHaveLength(120);
    expect(safeFileName(long)!.endsWith('.xlsx')).toBe(true);
    expect(attachmentHeader('Cardápio "novo".pdf')).toBe(
      `attachment; filename="Card_pio novo.pdf"; filename*=UTF-8''${encodeURIComponent('Cardápio novo.pdf')}`,
    );
    expect(attachmentHeader(null, true)).toMatch(/^inline; filename="arquivo"/);
  });
});
