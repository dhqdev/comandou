import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mediaKind } from '../../pages/whatsapp/WaInbox';
import { docLabel, fileSize, mediaFiles, prepareFile } from './chat-media';

describe('qualquer arquivo na caixa do WhatsApp (0.351)', () => {
  beforeEach(() => {
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:x' }));
  });
  afterEach(() => vi.unstubAllGlobals());

  it('documento vai como veio, com o nome; sem a opção continua recusado', async () => {
    const doc = new File(['PK\x03\x04'], 'Cardápio.docx', {
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    });
    await expect(prepareFile(doc)).rejects.toThrow('Escolha uma foto ou um vídeo');
    const p = await prepareFile(doc, { documents: true });
    expect(p).toMatchObject({ kind: 'document', name: 'Cardápio.docx' });
    expect(p.blob).toBe(doc);
    // SVG nunca vira foto: vai como arquivo.
    const svg = new File(['<svg/>'], 'logo.svg', { type: 'image/svg+xml' });
    expect((await prepareFile(svg, { documents: true })).kind).toBe('document');
  });

  it('vídeo acima do teto do WhatsApp: vira arquivo se couber, senão avisa', async () => {
    const big = new File([new Uint8Array(17 * 1024 * 1024)], 'festa.mp4', { type: 'video/mp4' });
    await expect(
      prepareFile(big, { documents: true, maxVideoBytes: 16 * 1024 * 1024 }),
    ).rejects.toThrow('máximo é 16 MB');
    const mid = new File([new Uint8Array(1024)], 'clip.mp4', { type: 'video/mp4' });
    expect((await prepareFile(mid, { maxVideoBytes: 16 * 1024 * 1024 })).kind).toBe('video');
  });

  it('nome, tipo e tamanho para mostrar', () => {
    expect(docLabel('a.PDF')).toBe('PDF');
    expect(docLabel('precos.xlsx')).toBe('Excel');
    expect(docLabel('x.bin')).toBe('BIN');
    expect(docLabel(null)).toBe('Arquivo');
    expect(fileSize(2048)).toBe('2 KB');
    expect(fileSize(1.5 * 1024 * 1024)).toBe('1,5 MB');
    const list = [new File(['a'], 'a.pdf', { type: 'application/pdf' })];
    expect(mediaFiles(list as unknown as FileList)).toHaveLength(0);
    expect(mediaFiles(list as unknown as FileList, true)).toHaveLength(1);
  });

  it('o que chega do WhatsApp aparece pelo tipo do arquivo', () => {
    expect(mediaKind('video/mp4')).toBe('video');
    expect(mediaKind('audio/ogg')).toBe('audio');
    expect(mediaKind('image/jpeg')).toBe('image');
    expect(mediaKind('image/jpeg', 'foto.jpg')).toBe('document');
    expect(mediaKind('application/pdf', 'menu.pdf')).toBe('document');
  });
});
