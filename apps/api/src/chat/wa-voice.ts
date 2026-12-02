import OpusScript from 'opusscript';
import { oggOpus } from '@comandou/shared';

/**
 * Áudio da IA no WhatsApp (0.304, pedido do David: "a IA ouvir áudios e responder através
 * deles"). Aqui fica o que não precisa de banco nem de rede (testado em wa-voice.test.ts):
 * - o formato do áudio que o cliente mandou, para a transcrição;
 * - o texto que a IA fala (sem formatação do WhatsApp, links e listas longas);
 * - a voz em PCM virando nota de voz OGG/Opus, o formato do próprio WhatsApp (a bolinha com a
 *   onda no celular do cliente).
 */

/** Áudio do cliente mais longo que isso não vai para a transcrição (a IA pede para escrever). */
export const MAX_LISTEN_SECONDS = 180;
/** Resposta falada mais longa que isso vira texto (áudio de minutos ninguém ouve). */
export const MAX_SPOKEN_CHARS = 700;
/** Taxa do PCM que os modelos de voz devolvem: 16 bits, mono, 24 kHz. */
export const VOICE_RATE = 24_000;

/** Extensão que a transcrição entende, pelo começo do arquivo. Null = não é áudio conhecido. */
export function audioFormat(b: Uint8Array): 'ogg' | 'webm' | 'm4a' | 'mp3' | 'wav' | null {
  const at = (i: number, s: string) => {
    if (b.length < i + s.length) return false;
    for (let k = 0; k < s.length; k++) if (b[i + k] !== s.charCodeAt(k)) return false;
    return true;
  };
  if (at(0, 'OggS')) return 'ogg';
  if (b.length > 4 && b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3)
    return 'webm';
  if (at(4, 'ftyp')) return 'm4a';
  if (at(0, 'RIFF') && at(8, 'WAVE')) return 'wav';
  if (at(0, 'ID3') || (b.length > 2 && b[0] === 0xff && (b[1]! & 0xe0) === 0xe0)) return 'mp3';
  return null;
}

const URL_RE = /https?:\/\/\S+/gi;

/**
 * O que a IA fala no áudio: sem *negrito*, _itálico_, ~riscado~, `código`, citação "> ", e sem
 * link (link falado não serve; ele vai escrito logo depois). Emoji sai (a voz leria o nome dele).
 * Devolve null quando a resposta não é para falar: vazia, longa demais ou uma lista de menu
 * numerada (o cliente precisa ver os números).
 */
export function spokenText(reply: string): { text: string; hasLink: boolean } | null {
  const hasLink = URL_RE.test(reply);
  URL_RE.lastIndex = 0;
  const lines = reply.split('\n');
  const numbered = lines.filter((l) => /^\s*(\*?\d{1,2}[.)️⃣]|[0-9]️?⃣)/u.test(l));
  if (numbered.length >= 3) return null;
  let t = reply
    .replace(URL_RE, '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/^\s*>\s?/gm, '')
    .replace(/(^|[\s(])[*_~]+([^*_~\n]+?)[*_~]+(?=[\s).,!?:;]|$)/gm, '$1$2')
    .replace(/[*_~]{1,3}/g, '')
    .replace(/\p{Extended_Pictographic}(️|‍\p{Extended_Pictographic})*/gu, '')
    .replace(/[•·▪︎◦]/g, ',')
    .replace(/[ \t]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n')
    .replace(/\n{2,}/g, '\n')
    .replace(/\s+([.,!?;:])/g, '$1')
    .replace(/:\s*$/gm, '.')
    .trim();
  if (hasLink) t = `${t}${/[.!?]$/.test(t) ? '' : '.'} Te mandei o link aqui embaixo.`.trim();
  if (!t || t.length > MAX_SPOKEN_CHARS) return null;
  return { text: t, hasLink };
}

/** Segundos de um PCM de 16 bits, mono. */
export const pcmSeconds = (pcm: Uint8Array, rate = VOICE_RATE) => pcm.length / 2 / rate;

/**
 * PCM de 16 bits, mono (24 kHz) → nota de voz OGG/Opus (quadros de 20 ms, 32 kbit/s, ajustado
 * para voz). O último quadro é completado com silêncio.
 */
export function pcmToVoiceNote(pcm: Uint8Array, rate: 24000 | 48000 | 16000 = VOICE_RATE) {
  const frame = (rate / 1000) * 20; // amostras em 20 ms
  const bytes = frame * 2;
  const enc = new OpusScript(rate, 1, OpusScript.Application.VOIP);
  try {
    enc.setBitrate(32_000);
    const packets: Uint8Array[] = [];
    for (let at = 0; at < pcm.length; at += bytes) {
      let chunk = Buffer.from(pcm.buffer, pcm.byteOffset + at, Math.min(bytes, pcm.length - at));
      if (chunk.length < bytes) {
        const pad = Buffer.alloc(bytes);
        chunk.copy(pad);
        chunk = pad;
      }
      packets.push(Uint8Array.from(enc.encode(chunk, frame)));
    }
    if (!packets.length) throw new Error('áudio vazio');
    return Buffer.from(oggOpus(null, packets, rate));
  } finally {
    enc.delete();
  }
}
