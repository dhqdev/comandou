import { describe, expect, it } from 'vitest';
import { videoRange } from './video-range';

describe('videoRange', () => {
  const MB = 1024 * 1024;

  it('sem Range manda o arquivo inteiro', () => {
    expect(videoRange(undefined, 10, MB)).toBeNull();
    expect(videoRange('', 10, MB)).toBeNull();
    expect(videoRange('bytes=-', 10, MB)).toBeNull();
    expect(videoRange('items=0-1', 10, MB)).toBeNull();
  });

  it('pedaço do começo, do meio e do fim', () => {
    expect(videoRange('bytes=0-1', 10, MB)).toEqual({ start: 0, end: 1 });
    expect(videoRange('bytes=4-', 10, MB)).toEqual({ start: 4, end: 9 });
    expect(videoRange('bytes=-3', 10, MB)).toEqual({ start: 7, end: 9 });
    expect(videoRange('bytes=8-100', 10, MB)).toEqual({ start: 8, end: 9 });
  });

  it('pedido aberto vem em pedaços de no máximo maxChunk', () => {
    expect(videoRange('bytes=0-', 20 * MB, 2 * MB)).toEqual({ start: 0, end: 2 * MB - 1 });
    expect(videoRange('bytes=0-99999999', 20 * MB, 2 * MB)).toEqual({ start: 0, end: 2 * MB - 1 });
  });

  it('fora do arquivo é 416', () => {
    expect(videoRange('bytes=10-', 10, MB)).toBe('bad');
    expect(videoRange('bytes=5-2', 10, MB)).toBe('bad');
  });
});
