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

/** Duração de um pacote Opus em amostras de 48 kHz (pelo byte TOC, RFC 6716 §3.1). */
export function opusSamples(packet: Uint8Array): number {
  if (!packet.length) return 0;
  const toc = packet[0]!;
  const config = toc >> 3;
  // Duração de um quadro em décimos de milissegundo.
  const tenths =
    config < 12
      ? [100, 200, 400, 600][config % 4]!
      : config < 16
        ? [100, 200][config % 2]!
        : [25, 50, 100, 200][config % 4]!;
  const c = toc & 3;
  const frames = c === 0 ? 1 : c === 3 ? (packet[1] ?? 0) & 0x3f : 2;
  return (tenths * 48 * frames) / 10;
}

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

// ------------------------------------------------------------------ OGG (escrita)

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let r = i << 24;
    for (let k = 0; k < 8; k++) r = r & 0x80000000 ? (r << 1) ^ 0x04c11db7 : r << 1;
    t[i] = r >>> 0;
  }
  return t;
})();

function crc(page: Uint8Array) {
  let c = 0;
  for (const byte of page) c = ((c << 8) ^ CRC_TABLE[((c >>> 24) ^ byte) & 0xff]!) >>> 0;
  return c >>> 0;
}

function oggPage(
  packets: Uint8Array[],
  o: { serial: number; seq: number; granule: number; first?: boolean; last?: boolean },
) {
  const lacing: number[] = [];
  for (const p of packets) {
    let n = p.length;
    while (n >= 255) {
      lacing.push(255);
      n -= 255;
    }
    lacing.push(n);
  }
  const bodyLen = packets.reduce((a, p) => a + p.length, 0);
  const page = new Uint8Array(27 + lacing.length + bodyLen);
  const v = new DataView(page.buffer);
  page.set([0x4f, 0x67, 0x67, 0x53], 0); // OggS
  page[4] = 0;
  page[5] = (o.first ? 0x02 : 0) | (o.last ? 0x04 : 0);
  v.setUint32(6, o.granule % 2 ** 32, true);
  v.setUint32(10, Math.floor(o.granule / 2 ** 32), true);
  v.setUint32(14, o.serial, true);
  v.setUint32(18, o.seq, true);
  page[26] = lacing.length;
  page.set(lacing, 27);
  let at = 27 + lacing.length;
  for (const p of packets) {
    page.set(p, at);
    at += p.length;
  }
  v.setUint32(22, crc(page), true);
  return page;
}

const ascii = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));

/** OpusHead de 1 canal, 48 kHz, quando o WebM não trouxe o dele. */
function defaultHead() {
  const h = new Uint8Array(19);
  h.set(ascii('OpusHead'), 0);
  h[8] = 1; // versão
  h[9] = 1; // canais
  new DataView(h.buffer).setUint16(10, 312, true); // pre-skip
  new DataView(h.buffer).setUint32(12, 48000, true);
  return h;
}

/** Junta os pacotes Opus num arquivo OGG (cabeçalho, comentários e o áudio em páginas). */
export function oggOpus(head: Uint8Array | null, packets: Uint8Array[]): Uint8Array {
  const serial = 0x636d6464; // "cmdd"
  const opusHead =
    head && head.length >= 19 && ascii('OpusHead').every((c, i) => head[i] === c)
      ? head
      : defaultHead();
  const vendor = ascii('Comandou');
  const tags = new Uint8Array(8 + 4 + vendor.length + 4);
  tags.set(ascii('OpusTags'), 0);
  new DataView(tags.buffer).setUint32(8, vendor.length, true);
  tags.set(vendor, 12);
  const pages: Uint8Array[] = [
    oggPage([opusHead], { serial, seq: 0, granule: 0, first: true }),
    oggPage([tags], { serial, seq: 1, granule: 0 }),
  ];
  let granule = 0;
  let seq = 2;
  let batch: Uint8Array[] = [];
  let segments = 0;
  const flush = (last: boolean) => {
    if (!batch.length) return;
    pages.push(oggPage(batch, { serial, seq: seq++, granule, last }));
    batch = [];
    segments = 0;
  };
  packets.forEach((p, i) => {
    const segs = Math.floor(p.length / 255) + 1;
    // Página de até ~1 s (50 pacotes) e nunca mais de 255 segmentos.
    if (segments + segs > 255 || batch.length >= 50) flush(false);
    batch.push(p);
    segments += segs;
    granule += opusSamples(p);
    if (i === packets.length - 1) flush(true);
  });
  const total = pages.reduce((a, p) => a + p.length, 0);
  const out = new Uint8Array(total);
  let at = 0;
  for (const p of pages) {
    out.set(p, at);
    at += p.length;
  }
  return out;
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
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 },
    });
  } catch {
    throw new Error('Libere o microfone no navegador para gravar o áudio');
  }
  const rec = new MediaRecorder(stream, type ? { mimeType: type, audioBitsPerSecond: 32000 } : {});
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
  const release = () => {
    stream.getTracks().forEach((t) => t.stop());
    void ctx?.close().catch(() => undefined);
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
        rec.onstop = async () => {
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
