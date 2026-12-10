/**
 * Nota de voz da caixa de conversas do WhatsApp (0.303): grava no navegador e entrega em OGG/Opus,
 * o formato do próprio WhatsApp (assim o cliente recebe a bolinha de áudio de sempre, com a
 * onda, e não um arquivo).
 *
 * - Firefox grava OGG direto.
 * - Chrome e Edge gravam WebM com o mesmo som (Opus): `webmToOgg` só troca a embalagem, sem
 *   recodificar nada (rápido e sem perder qualidade).
 * - Safari grava MP4 (AAC): vai como está e o WhatsApp mostra como arquivo de áudio, que toca
 *   do mesmo jeito.
 */

import { oggOpus, opusSamples } from '@comandou/shared';

export { oggOpus, opusSamples };

/** Tipos que o gravador do navegador aceita, na ordem que preferimos. */
const RECORD_TYPES = ['audio/ogg;codecs=opus', 'audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'];

export function recordType(): string | null {
  if (typeof MediaRecorder === 'undefined') return null;
  return RECORD_TYPES.find((t) => MediaRecorder.isTypeSupported?.(t)) ?? '';
}

export const canRecord = () =>
  typeof navigator !== 'undefined' &&
  !!navigator.mediaDevices?.getUserMedia &&
  recordType() !== null;

// ------------------------------------------------------------------ WebM (Matroska), só leitura

const ID = {
  ebml: 0x1a45dfa3,
  segment: 0x18538067,
  cluster: 0x1f43b675,
  tracks: 0x1654ae6b,
  trackEntry: 0xae,
  codecPrivate: 0x63a2,
  blockGroup: 0xa0,
  block: 0xa1,
  simpleBlock: 0xa3,
} as const;
/** Elementos "caixa" que abrimos para ler o que tem dentro. */
const MASTER = new Set<number>([ID.segment, ID.cluster, ID.tracks, ID.trackEntry, ID.blockGroup]);

/** Número de tamanho variável do EBML. `keepMarker`: o ID guarda o bit marcador. */
function vint(b: Uint8Array, at: number, keepMarker: boolean) {
  const first = b[at];
  if (first === undefined) return null;
  let len = 1;
  while (len <= 8 && !(first & (0x80 >> (len - 1)))) len++;
  if (len > 8 || at + len > b.length) return null;
  let value = keepMarker ? first : first & (0xff >> len);
  let allOnes = value === 0xff >> len;
  for (let i = 1; i < len; i++) {
    value = value * 256 + b[at + i]!;
    if (b[at + i] !== 0xff) allOnes = false;
  }
  return { value, len, unknown: !keepMarker && allOnes };
}

/**
 * Pacotes Opus e o cabeçalho (OpusHead) de um WebM do gravador do navegador. Null quando o
 * arquivo não é o que esperamos (aí ele vai como veio).
 */
export function readWebmOpus(
  b: Uint8Array,
): { head: Uint8Array | null; packets: Uint8Array[] } | null {
  const packets: Uint8Array[] = [];
  let head: Uint8Array | null = null;
  let at = 0;
  let sawEbml = false;
  while (at < b.length) {
    const id = vint(b, at, true);
    if (!id) break;
    const size = vint(b, at + id.len, false);
    if (!size) break;
    const body = at + id.len + size.len;
    if (id.value === ID.ebml) sawEbml = true;
    if (MASTER.has(id.value)) {
      at = body; // entra na caixa (o tamanho pode ser "desconhecido", como no gravador)
      continue;
    }
    const end = size.unknown ? b.length : Math.min(b.length, body + size.value);
    if (id.value === ID.codecPrivate) head = b.slice(body, end);
    else if (id.value === ID.simpleBlock || id.value === ID.block) {
      const track = vint(b, body, false);
      if (!track) return null;
      const flags = b[body + track.len + 2] ?? 0;
      // Laces (vários quadros num bloco): o gravador não usa; se aparecer, não arriscamos.
      if (flags & 0x06) return null;
      const data = b.slice(body + track.len + 3, end);
      if (data.length) packets.push(data);
    }
    at = end;
  }
  return sawEbml && packets.length ? { head, packets } : null;
}

/** WebM/Opus do Chrome → OGG/Opus do WhatsApp. Null quando não deu (vai o WebM como veio). */
export function webmToOgg(b: Uint8Array): Uint8Array | null {
  const r = readWebmOpus(b);
  return r ? oggOpus(r.head, r.packets) : null;
}

// ------------------------------------------------------------------ gravação

export interface VoiceNote {
  blob: Blob;
  seconds: number;
}

/**
 * Gravação em andamento: `stop()` entrega a nota (já em OGG quando possível), `cancel()` joga
 * fora. O microfone é liberado nos dois casos.
 */
export interface Recording {
  stop(): Promise<VoiceNote | null>;
  cancel(): void;
  /** Nível do som agora (0 a 1), para a onda que se mexe enquanto grava. */
  level(): number;
  startedAt: number;
}

export async function startRecording(): Promise<Recording> {
  const type = recordType();
  if (type === null) throw new Error('Este navegador não grava áudio');
  let stream: MediaStream;
  setAudioSession('play-and-record');
  try {
    // Captura limpa para o tratamento do servidor (0.386): sem o cancelamento de eco (não há
    // ninguém do outro lado, e ele "bombeia" a voz) e sem o ganho automático (o servidor deixa
    // todo áudio no mesmo volume, sem subir o ruído junto). A redução de ruído do aparelho fica
    // ligada: o servidor mede o que sobrou e só completa.
    stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: false,
        noiseSuppression: true,
        autoGainControl: false,
        channelCount: 1,
        sampleRate: { ideal: 48000 },
      },
    });
  } catch {
    setAudioSession('auto');
    throw new Error('Libere o microfone no navegador para gravar o áudio');
  }
  // 64 kb/s: a gravação chega ao servidor sem perda audível (ele fecha a nota em 48 kb/s).
  const rec = new MediaRecorder(stream, type ? { mimeType: type, audioBitsPerSecond: 64000 } : {});
  const chunks: Blob[] = [];
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  // Medidor do nível (a onda da tela); sem AudioContext, fica parada.
  let analyser: AnalyserNode | null = null;
  let ctx: AudioContext | null = null;
  try {
    ctx = new AudioContext();
    analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    ctx.createMediaStreamSource(stream).connect(analyser);
  } catch {
    analyser = null;
  }
  const buf = new Uint8Array(128);
  let released = false;
  // Solta o microfone de vez: as trilhas, o medidor e o modo de gravação do iPhone (com o modo
  // "gravar" ativo, o iOS seguia mostrando o microfone ligado depois de enviar e sair do app).
  const release = () => {
    if (released) return;
    released = true;
    stream.getTracks().forEach((t) => t.stop());
    analyser?.disconnect();
    void ctx?.close().catch(() => undefined);
    setAudioSession('auto');
  };
  const startedAt = Date.now();
  rec.start(250);
  return {
    startedAt,
    level() {
      if (!analyser) return 0;
      analyser.getByteTimeDomainData(buf);
      let peak = 0;
      for (const v of buf) peak = Math.max(peak, Math.abs(v - 128));
      return Math.min(1, peak / 64);
    },
    cancel() {
      rec.ondataavailable = null;
      if (rec.state !== 'inactive') rec.stop();
      release();
    },
    stop() {
      return new Promise((resolve) => {
        // Se o gravador não avisar que parou (já aconteceu no iPhone), o microfone sai do mesmo
        // jeito em 2 s.
        const guard = window.setTimeout(release, 2000);
        rec.onstop = async () => {
          window.clearTimeout(guard);
          release();
          const seconds = Math.round((Date.now() - startedAt) / 1000);
          const raw = new Blob(chunks, { type: rec.mimeType || type || 'audio/webm' });
          if (!raw.size || seconds < 1) return resolve(null);
          resolve({ blob: await toWhatsApp(raw), seconds });
        };
        if (rec.state !== 'inactive') rec.stop();
      });
    },
  };
}

/**
 * Modo de áudio do Safari (iOS 16.4+): "play-and-record" só enquanto grava; depois volta ao
 * automático, que fecha o modo de gravação do aparelho. Nos outros navegadores não faz nada.
 */
function setAudioSession(type: 'auto' | 'play-and-record') {
  try {
    const s = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
    if (s && s.type !== type) s.type = type;
  } catch {
    /* sem suporte */
  }
}

/** Entrega no formato do WhatsApp quando dá (WebM → OGG); senão como gravou. */
export async function toWhatsApp(raw: Blob): Promise<Blob> {
  const type = raw.type.split(';')[0];
  if (type === 'audio/ogg') return new Blob([raw], { type: 'audio/ogg' });
  if (type === 'audio/webm') {
    const ogg = webmToOgg(new Uint8Array(await raw.arrayBuffer()));
    if (ogg) return new Blob([ogg.buffer as ArrayBuffer], { type: 'audio/ogg' });
  }
  return new Blob([raw], { type: type || 'audio/webm' });
}
