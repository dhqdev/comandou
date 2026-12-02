import { describe, expect, it } from 'vitest';
import { opusSamples } from '@comandou/shared';
import { audioFormat, pcmSeconds, pcmToVoiceNote, spokenText } from './wa-voice';

describe('áudio da IA no WhatsApp', () => {
  it('reconhece a nota de voz e os outros formatos pelo começo do arquivo', () => {
    expect(audioFormat(Buffer.from('OggS\0\x02rest'))).toBe('ogg');
    expect(audioFormat(Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 1]))).toBe('webm');
    expect(audioFormat(Buffer.from('\0\0\0\x20ftypM4A '))).toBe('m4a');
    expect(audioFormat(Buffer.from('ID3\x04'))).toBe('mp3');
    expect(audioFormat(Buffer.from('RIFF\0\0\0\0WAVEfmt '))).toBe('wav');
    expect(audioFormat(Buffer.from('<html>'))).toBeNull();
  });

  it('fala sem a formatação do WhatsApp, sem emoji e sem link (avisa que o link vai escrito)', () => {
    expect(spokenText('Oi, *Maria*! 😊 Seu pedido _já saiu_ para entrega 🛵')).toEqual({
      text: 'Oi, Maria! Seu pedido já saiu para entrega',
      hasLink: false,
    });
    const r = spokenText('O cardápio está aqui: https://loja.comandou.com/pedir');
    expect(r?.hasLink).toBe(true);
    expect(r?.text).toBe('O cardápio está aqui. Te mandei o link aqui embaixo.');
    expect(spokenText('> Mande `menu` para ver as opções.')?.text).toBe(
      'Mande menu para ver as opções.',
    );
  });

  it('menu numerado e resposta longa ficam em texto', () => {
    expect(spokenText('Escolha:\n1. Cardápio\n2. Meus pedidos\n3. Falar com a equipe')).toBeNull();
    expect(spokenText('a'.repeat(800))).toBeNull();
    expect(spokenText('  ')).toBeNull();
  });

  it('voz em PCM vira nota de voz OGG/Opus com a duração certa', () => {
    const rate = 24_000;
    const seconds = 1.5;
    const pcm = Buffer.alloc(rate * seconds * 2);
    for (let i = 0; i < rate * seconds; i++)
      pcm.writeInt16LE(Math.round(Math.sin((i / rate) * 2 * Math.PI * 220) * 8000), i * 2);
    expect(pcmSeconds(pcm)).toBe(1.5);
    const ogg = pcmToVoiceNote(pcm);
    expect(ogg.subarray(0, 4).toString()).toBe('OggS');
    expect(ogg.includes(Buffer.from('OpusHead'))).toBe(true);
    // 75 quadros de 20 ms = 1,5 s (granule em 48 kHz na última página).
    const last = ogg.lastIndexOf(Buffer.from('OggS'));
    expect(ogg.readUInt32LE(last + 6)).toBe(75 * 960);
    expect(opusSamples(Uint8Array.from([(15 << 3) | 0]))).toBe(960);
    expect(ogg.length).toBeLessThan(pcm.length / 5);
  });
});
