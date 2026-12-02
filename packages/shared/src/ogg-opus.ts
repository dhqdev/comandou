/**
 * Arquivo OGG/Opus (a nota de voz do WhatsApp) a partir de pacotes Opus já codificados: o
 * navegador junta os pacotes que o Chrome grava em WebM; a API junta os que ela mesma codifica a
 * partir da voz da IA. Sem dependências: só bytes.
 */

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

/** OpusHead de 1 canal (taxa original informada; o Opus toca sempre em 48 kHz). */
function defaultHead(inputRate = 48000) {
  const h = new Uint8Array(19);
  h.set(ascii('OpusHead'), 0);
  h[8] = 1; // versão
  h[9] = 1; // canais
  new DataView(h.buffer).setUint16(10, 312, true); // pre-skip
  new DataView(h.buffer).setUint32(12, inputRate, true);
  return h;
}

/** Junta os pacotes Opus num arquivo OGG (cabeçalho, comentários e o áudio em páginas). */
export function oggOpus(
  head: Uint8Array | null,
  packets: Uint8Array[],
  inputRate = 48000,
): Uint8Array {
  const serial = 0x636d6464; // "cmdd"
  const opusHead =
    head && head.length >= 19 && ascii('OpusHead').every((c, i) => head[i] === c)
      ? head
      : defaultHead(inputRate);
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
