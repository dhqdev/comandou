/**
 * Pedaço do vídeo pedido pelo navegador (cabeçalho Range). O iPhone só toca vídeo servido em
 * pedaços; e o "bytes=0-" aberto do Chrome não precisa do arquivo inteiro de uma vez: o servidor
 * manda no máximo `maxChunk` e o navegador pede o resto quando precisa.
 *
 * - `null`: sem Range (ou um que não entendemos): manda o arquivo inteiro com 200.
 * - `'bad'`: fora do arquivo (416).
 * - `{ start, end }`: os bytes de `start` a `end`, inclusive (206).
 */
export function videoRange(
  header: string | undefined,
  total: number,
  maxChunk: number,
): { start: number; end: number } | 'bad' | null {
  const m = /^bytes=(\d*)-(\d*)$/.exec((header ?? '').trim());
  if (!m || (!m[1] && !m[2])) return null;
  let start: number;
  let end: number;
  if (m[1]) {
    start = Number(m[1]);
    end = m[2] ? Number(m[2]) : total - 1;
  } else {
    // "bytes=-500": os últimos 500 bytes.
    start = Math.max(0, total - Number(m[2]));
    end = total - 1;
  }
  end = Math.min(end, total - 1, start + maxChunk - 1);
  if (!Number.isFinite(start) || start >= total || start > end) return 'bad';
  return { start, end };
}
