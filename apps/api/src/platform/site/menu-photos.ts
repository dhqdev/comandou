import { shrink } from '../../birthdays/birthday-image';
import type { Box } from '../../chat/store-import';
import { decodeImage, encodeWebp } from '../../store/media-thumbs';
import type { SiteDraft } from './site-ai';

/**
 * Fotos dos itens recortadas da foto do cardápio enviada na criação pelo site (0.282, David:
 * "pegar a foto de cada item do cardápio para ter uma prévia"). A IA devolve a caixa de cada foto
 * de prato ([topo, esquerda, baixo, direita], de 0 a 1000) e do logo; aqui a imagem é aberta uma
 * vez, cada caixa vira uma foto pequena em WebP (data URI) e entra no rascunho: a prévia mostra e
 * o restaurante criado sobe como a foto do item (`fetchExternal` aceita `data:`).
 */

const ITEM_MAX = 360;
const LOGO_MAX = 320;
const MAX_CROPS = 40;

type Pixels = { width: number; height: number; data: Uint8Array | Uint8ClampedArray };

/**
 * A caixa com uma folguinha de 2% em volta, sem entrar na foto do vizinho (0.324: no cardápio em
 * lista, a folga pegava metade do lanche de baixo). Onde a folga encontra outra caixa (ou as duas
 * já se encostam), o corte fica no meio do caminho entre elas.
 */
export function padBox(box: Box, others: Box[] = [], pad = 20): Box {
  let [t, b] = [box[0], box[2]];
  const [l, r] = [box[1], box[3]];
  let cy = (t + b) / 2;
  const cx = (l + r) / 2;
  // Na coluna de fotos (cardápio em lista), a primeira e a última não têm vizinho de um lado: a
  // caixa delas costuma vir alta e pegar o título ou o rodapé. A altura fica no máximo um pouco
  // acima da altura típica das outras da coluna, cortando do lado sem vizinho.
  const column = others.filter((o) => o !== box && o[1] < r && o[3] > l);
  if (column.length >= 2) {
    const hs = column.map((o) => o[2] - o[0]).sort((x, y) => x - y);
    const typical = hs[Math.floor(hs.length / 2)]!;
    const above = column.some((o) => (o[0] + o[2]) / 2 < cy);
    const below = column.some((o) => (o[0] + o[2]) / 2 > cy);
    const max = typical * 1.1;
    if (b - t > max && below && !above) t = b - max;
    else if (b - t > max && above && !below) b = t + max;
  }
  cy = (t + b) / 2;
  let top = t - pad;
  let left = l - pad;
  let bottom = b + pad;
  let right = r + pad;
  for (const o of others) {
    if (o === box) continue;
    const [ot, ol, ob, or] = o;
    const sideBySide = ol < r && or > l;
    const stacked = ot < b && ob > t;
    const ocy = (ot + ob) / 2;
    const ocx = (ol + or) / 2;
    // Caixas que se encostam (fotos sobrepostas no cardápio): o corte fica no meio da sobra.
    if (sideBySide && ocy > cy + (b - t) / 2) bottom = Math.min(bottom, (b + ot) / 2);
    if (sideBySide && ocy < cy - (b - t) / 2) top = Math.max(top, (t + ob) / 2);
    if (stacked && ocx > cx + (r - l) / 2) right = Math.min(right, (r + ol) / 2);
    if (stacked && ocx < cx - (r - l) / 2) left = Math.max(left, (l + or) / 2);
  }
  return [top, left, bottom, right];
}

/** O pedaço da imagem dentro da caixa (com a folga de `padBox`). */
export function cropBox(img: Pixels, box: Box, others: Box[] = []): Pixels | null {
  const [t, l, b, r] = padBox(box, others);
  const y0 = Math.max(0, Math.floor((t / 1000) * img.height));
  const x0 = Math.max(0, Math.floor((l / 1000) * img.width));
  const y1 = Math.min(img.height, Math.ceil((b / 1000) * img.height));
  const x1 = Math.min(img.width, Math.ceil((r / 1000) * img.width));
  const w = x1 - x0;
  const h = y1 - y0;
  if (w < 24 || h < 24) return null;
  const out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const from = ((y0 + y) * img.width + x0) * 4;
    out.set(img.data.subarray(from, from + w * 4), y * w * 4);
  }
  return { width: w, height: h, data: out };
}

/**
 * Realce leve da foto recortada, sem IA (0.324, "tentar melhorar"): estica o contraste de cada cor
 * entre os 1% mais escuros e os 1% mais claros (foto apagada ganha vida; foto boa quase não muda)
 * e dá um pouco mais de cor. A foto do cardápio já vem pequena: nada de aumentar.
 */
export function enhance(p: Pixels): Pixels {
  const { width, height, data } = p;
  const n = width * height;
  const lo = [0, 0, 0];
  const hi = [255, 255, 255];
  for (let c = 0; c < 3; c++) {
    const hist = new Uint32Array(256);
    for (let i = 0; i < n; i++) hist[data[i * 4 + c]!]!++;
    const cut = Math.floor(n * 0.01);
    let acc = 0;
    let v = 0;
    while (v < 255 && acc + hist[v]! <= cut) acc += hist[v++]!;
    lo[c] = v;
    acc = 0;
    v = 255;
    while (v > 0 && acc + hist[v]! <= cut) acc += hist[v--]!;
    hi[c] = v;
  }
  // Mesmo esticão nas três cores (não muda o tom), limitado para não estourar a foto.
  const low = Math.min(lo[0]!, lo[1]!, lo[2]!);
  const high = Math.max(hi[0]!, hi[1]!, hi[2]!);
  const scale = high - low > 40 ? Math.min(1.35, 255 / (high - low)) : 1;
  const out = new Uint8Array(data.length);
  const clamp = (x: number) => (x < 0 ? 0 : x > 255 ? 255 : Math.round(x));
  for (let i = 0; i < n; i++) {
    const k = i * 4;
    const r = (data[k]! - low) * scale;
    const g = (data[k + 1]! - low) * scale;
    const b = (data[k + 2]! - low) * scale;
    const gray = 0.299 * r + 0.587 * g + 0.114 * b;
    const sat = 1.12;
    out[k] = clamp(gray + (r - gray) * sat);
    out[k + 1] = clamp(gray + (g - gray) * sat);
    out[k + 2] = clamp(gray + (b - gray) * sat);
    out[k + 3] = data[k + 3]!;
  }
  return { width, height, data: out };
}

async function toDataUri(p: Pixels, max: number) {
  const s = shrink(p.width, p.height, p.data, max);
  const webp = await encodeWebp(s.width, s.height, s.data, 80);
  return `data:image/webp;base64,${webp.toString('base64')}`;
}

/**
 * Recorta as fotos dos itens (e o logo, se a loja ainda não tem) e devolve o rascunho com elas.
 * Foto que não abre ou caixa estranha: o item fica sem foto (nunca falha a leitura por isso).
 */
export async function cropMenuPhotos(
  file: Buffer,
  mime: string,
  draft: SiteDraft,
  o: { logo: boolean },
): Promise<SiteDraft> {
  type WithBox = { photoBox?: Box | null; imageUrl?: string | null };
  const wants = draft.categories.some((c) => c.items.some((i) => (i as WithBox).photoBox));
  const logoBox = o.logo ? draft.store.logoBox : null;
  if (!wants && !logoBox) return draft;
  let img: Pixels;
  try {
    img = await decodeImage(mime, file);
  } catch {
    return draft;
  }
  let crops = 0;
  // Todas as caixas, para a folga de cada foto não entrar na do vizinho.
  const boxes = draft.categories.flatMap((c) =>
    c.items.map((i) => (i as WithBox).photoBox).filter((b): b is Box => !!b),
  );
  const categories = [];
  for (const c of draft.categories) {
    const items = [];
    for (const it of c.items) {
      const { photoBox, ...rest } = it as typeof it & WithBox;
      let imageUrl = rest.imageUrl ?? null;
      if (photoBox && !imageUrl && crops < MAX_CROPS) {
        const part = cropBox(img, photoBox, boxes);
        if (part) {
          imageUrl = await toDataUri(enhance(part), ITEM_MAX).catch(() => null);
          crops++;
        }
      }
      items.push({ ...rest, imageUrl });
    }
    categories.push({ ...c, items });
  }
  let logoUrl = draft.store.logoUrl;
  if (logoBox && !logoUrl) {
    const part = cropBox(img, logoBox);
    if (part) logoUrl = await toDataUri(part, LOGO_MAX).catch(() => null);
  }
  return { ...draft, categories, store: { ...draft.store, logoUrl, logoBox: null } };
}
