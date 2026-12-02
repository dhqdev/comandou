/**
 * Duração de um vídeo MP4/MOV (ISO BMFF) sem ffmpeg: lê a caixa `moov › mvhd` (escala de tempo e
 * duração). Serve para o servidor conferir o limite de 30 s dos vídeos da comunidade; o aparelho
 * também confere antes de enviar, mas a palavra final é daqui. Devolve null quando não acha.
 */
export function mp4DurationMs(b: Buffer): number | null {
  const moov = findBox(b, 0, b.length, 'moov');
  if (!moov) return null;
  const mvhd = findBox(b, moov.body, moov.end, 'mvhd');
  if (!mvhd || mvhd.end - mvhd.body < 20) return null;
  const version = b[mvhd.body]!;
  let timescale: number;
  let duration: number;
  if (version === 1) {
    if (mvhd.end - mvhd.body < 32) return null;
    timescale = b.readUInt32BE(mvhd.body + 20);
    duration = Number(b.readBigUInt64BE(mvhd.body + 24));
  } else {
    timescale = b.readUInt32BE(mvhd.body + 12);
    duration = b.readUInt32BE(mvhd.body + 16);
  }
  if (!timescale || !Number.isFinite(duration)) return null;
  // Duração "desconhecida" (todos os bits ligados): trata como não achada.
  if (duration === 0xffffffff || duration >= Number.MAX_SAFE_INTEGER) return null;
  return Math.round((duration / timescale) * 1000);
}

interface Box {
  body: number;
  end: number;
}

/** Procura uma caixa pelo tipo entre `start` e `end` (no mesmo nível). */
function findBox(b: Buffer, start: number, end: number, type: string): Box | null {
  let at = start;
  // Limite de voltas: arquivo malformado nunca prende o servidor.
  for (let guard = 0; guard < 10_000 && at + 8 <= end; guard++) {
    let size = b.readUInt32BE(at);
    const kind = b.toString('ascii', at + 4, at + 8);
    let header = 8;
    if (size === 1) {
      if (at + 16 > end) return null;
      const big = b.readBigUInt64BE(at + 8);
      if (big > BigInt(end - at)) return null;
      size = Number(big);
      header = 16;
    } else if (size === 0) {
      size = end - at;
    }
    if (size < header || at + size > end) return null;
    if (kind === type) return { body: at + header, end: at + size };
    at += size;
  }
  return null;
}
