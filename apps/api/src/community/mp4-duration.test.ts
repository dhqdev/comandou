import { describe, expect, it } from 'vitest';
import { mp4DurationMs } from './mp4-duration';

const box = (type: string, body: Buffer) => {
  const h = Buffer.alloc(8);
  h.writeUInt32BE(8 + body.length, 0);
  h.write(type, 4, 'ascii');
  return Buffer.concat([h, body]);
};
/** mvhd versão 0: 4 de versão/flags, 4 criação, 4 mudança, 4 escala, 4 duração, resto. */
const mvhd0 = (timescale: number, duration: number) => {
  const b = Buffer.alloc(100);
  b.writeUInt32BE(timescale, 12);
  b.writeUInt32BE(duration, 16);
  return box('mvhd', b);
};
const mvhd1 = (timescale: number, duration: bigint) => {
  const b = Buffer.alloc(112);
  b[0] = 1;
  b.writeUInt32BE(timescale, 20);
  b.writeBigUInt64BE(duration, 24);
  return box('mvhd', b);
};
const ftyp = box('ftyp', Buffer.from('isom\0\0\0\0isomiso2mp41'));

describe('duração do MP4', () => {
  it('lê o mvhd versão 0 e 1, com o moov no começo ou no fim', () => {
    expect(mp4DurationMs(Buffer.concat([ftyp, box('moov', mvhd0(1000, 12_345))]))).toBe(12_345);
    const mdat = box('mdat', Buffer.alloc(5000, 7));
    expect(mp4DurationMs(Buffer.concat([ftyp, mdat, box('moov', mvhd0(600, 18_000))]))).toBe(
      30_000,
    );
    expect(mp4DurationMs(Buffer.concat([ftyp, box('moov', mvhd1(90_000, 2_700_000n))]))).toBe(
      30_000,
    );
  });
  it('acha o mvhd depois de outras caixas dentro do moov', () => {
    const udta = box('udta', Buffer.alloc(40));
    expect(
      mp4DurationMs(Buffer.concat([ftyp, box('moov', Buffer.concat([udta, mvhd0(1, 9)]))])),
    ).toBe(9000);
  });
  it('arquivo quebrado ou sem moov não trava e devolve null', () => {
    expect(mp4DurationMs(ftyp)).toBeNull();
    expect(mp4DurationMs(Buffer.from('nada a ver'))).toBeNull();
    const broken = Buffer.concat([ftyp, box('moov', mvhd0(1000, 1000))]);
    broken.writeUInt32BE(9_999_999, ftyp.length); // tamanho do moov maior que o arquivo
    expect(mp4DurationMs(broken)).toBeNull();
    expect(mp4DurationMs(Buffer.concat([ftyp, box('moov', mvhd0(0, 1000))]))).toBeNull();
    const zero = Buffer.alloc(8); // caixa de tamanho 0 = até o fim
    zero.write('free', 4, 'ascii');
    expect(mp4DurationMs(Buffer.concat([ftyp, zero]))).toBeNull();
  });
});
