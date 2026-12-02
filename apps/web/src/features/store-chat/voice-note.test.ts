import { describe, expect, it } from 'vitest';
import { oggOpus, opusSamples, readWebmOpus, webmToOgg } from './voice-note';

/** Elemento EBML: id (com o marcador), tamanho e o conteúdo. `unknown`: tamanho desconhecido. */
function el(id: number[], body: Uint8Array | number[], unknown = false): Uint8Array {
  const data = body instanceof Uint8Array ? body : Uint8Array.from(body);
  const size = unknown
    ? [0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]
    : data.length < 127
      ? [0x80 | data.length]
      : [0x40 | (data.length >> 8), data.length & 0xff];
  return cat(Uint8Array.from(id), Uint8Array.from(size), data);
}
function cat(...parts: Uint8Array[]) {
  const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}
const opusHead = () => {
  const h = new Uint8Array(19);
  h.set(
    Array.from('OpusHead', (c) => c.charCodeAt(0)),
    0,
  );
  h[8] = 1;
  h[9] = 1;
  new DataView(h.buffer).setUint16(10, 312, true);
  new DataView(h.buffer).setUint32(12, 48000, true);
  return h;
};
/** Pacote Opus CELT de 20 ms (config 31, um quadro) com `n` bytes. */
const packet = (n: number, fill: number) => {
  const p = new Uint8Array(n).fill(fill);
  p[0] = (31 << 3) | 0;
  return p;
};
const simpleBlock = (p: Uint8Array) => el([0xa3], cat(Uint8Array.from([0x81, 0, 0, 0x80]), p));

/** WebM como o gravador do Chrome escreve: Segment e Cluster com tamanho desconhecido. */
function chromeWebm(packets: Uint8Array[]) {
  return cat(
    el(
      [0x1a, 0x45, 0xdf, 0xa3],
      el(
        [0x42, 0x82],
        Array.from('webm', (c) => c.charCodeAt(0)),
      ),
    ),
    el(
      [0x18, 0x53, 0x80, 0x67],
      cat(
        el([0x15, 0x49, 0xa9, 0x66], el([0x2a, 0xd7, 0xb1], [0x0f, 0x42, 0x40])), // Info
        el(
          [0x16, 0x54, 0xae, 0x6b],
          el(
            [0xae],
            cat(
              el([0xd7], [1]),
              el(
                [0x86],
                Array.from('A_OPUS', (c) => c.charCodeAt(0)),
              ),
              el([0x63, 0xa2], opusHead()),
            ),
          ),
        ),
        el([0x1f, 0x43, 0xb6, 0x75], cat(el([0xe7], [0]), ...packets.map(simpleBlock)), true),
      ),
      true,
    ),
  );
}

/** Lê as páginas de um OGG conferindo o CRC de cada uma. */
function pages(ogg: Uint8Array) {
  const out: { type: number; granule: number; seq: number; packets: number[] }[] = [];
  let at = 0;
  while (at < ogg.length) {
    expect(String.fromCharCode(...ogg.subarray(at, at + 4))).toBe('OggS');
    const v = new DataView(ogg.buffer, ogg.byteOffset + at);
    const n = ogg[at + 26]!;
    const lacing = Array.from(ogg.subarray(at + 27, at + 27 + n));
    const len = 27 + n + lacing.reduce((a, b) => a + b, 0);
    const copy = ogg.slice(at, at + len);
    copy.fill(0, 22, 26);
    expect(crc(copy)).toBe(v.getUint32(22, true));
    const packets: number[] = [];
    let cur = 0;
    for (const l of lacing) {
      cur += l;
      if (l < 255) {
        packets.push(cur);
        cur = 0;
      }
    }
    out.push({
      type: ogg[at + 5]!,
      granule: v.getUint32(6, true) + v.getUint32(10, true) * 2 ** 32,
      seq: v.getUint32(18, true),
      packets,
    });
    at += len;
  }
  return out;
}
function crc(b: Uint8Array) {
  let c = 0;
  for (const byte of b) {
    c ^= byte << 24;
    for (let k = 0; k < 8; k++) c = c & 0x80000000 ? (c << 1) ^ 0x04c11db7 : c << 1;
    c >>>= 0;
  }
  return c >>> 0;
}

describe('nota de voz em OGG (formato do WhatsApp)', () => {
  it('lê a duração de cada pacote Opus pelo primeiro byte', () => {
    expect(opusSamples(packet(10, 1))).toBe(960); // 20 ms
    expect(opusSamples(Uint8Array.from([(16 << 3) | 0]))).toBe(120); // 2,5 ms
    expect(opusSamples(Uint8Array.from([(3 << 3) | 1]))).toBe(2880 * 2); // 2 × 60 ms
    expect(opusSamples(Uint8Array.from([(31 << 3) | 3, 3]))).toBe(960 * 3);
  });

  it('tira os pacotes do WebM do Chrome (tamanho desconhecido) com o cabeçalho', () => {
    const list = [packet(40, 2), packet(300, 3), packet(5, 4)];
    const r = readWebmOpus(chromeWebm(list))!;
    expect(r.packets.map((p) => p.length)).toEqual([40, 300, 5]);
    expect(String.fromCharCode(...r.head!.subarray(0, 8))).toBe('OpusHead');
    expect(readWebmOpus(Uint8Array.from([1, 2, 3]))).toBeNull();
  });

  it('monta o OGG: cabeçalho, comentários e o áudio com a duração certa e CRC válido', () => {
    const list = Array.from({ length: 120 }, (_, i) => packet(i === 7 ? 600 : 60, i));
    const ogg = webmToOgg(chromeWebm(list))!;
    const ps = pages(ogg);
    expect(ps[0]).toMatchObject({ type: 0x02, granule: 0, seq: 0, packets: [19] });
    expect(ps[1]!.granule).toBe(0);
    expect(ps.at(-1)!.type).toBe(0x04);
    expect(ps.at(-1)!.granule).toBe(120 * 960); // 2,4 s
    expect(ps.map((p) => p.seq)).toEqual(ps.map((_, i) => i));
    expect(ps.slice(2).flatMap((p) => p.packets)).toEqual(list.map((p) => p.length));
  });

  it('sem o cabeçalho no WebM, escreve um OpusHead de 48 kHz', () => {
    const ogg = oggOpus(null, [packet(20, 1)]);
    const head = ogg.subarray(28, 28 + 19);
    expect(String.fromCharCode(...head.subarray(0, 8))).toBe('OpusHead');
    expect(new DataView(head.buffer, head.byteOffset).getUint32(12, true)).toBe(48000);
  });
});
