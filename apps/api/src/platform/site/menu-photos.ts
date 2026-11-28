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

/** O pedaço da imagem dentro da caixa (com uma folguinha de 2% em volta). */
export function cropBox(img: Pixels, box: Box): Pixels | null {
  const [t, l, b, r] = box;
  const pad = 20;
  const y0 = Math.max(0, Math.floor(((t - pad) / 1000) * img.height));
  const x0 = Math.max(0, Math.floor(((l - pad) / 1000) * img.width));
  const y1 = Math.min(img.height, Math.ceil(((b + pad) / 1000) * img.height));
  const x1 = Math.min(img.width, Math.ceil(((r + pad) / 1000) * img.width));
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
  const categories = [];
  for (const c of draft.categories) {
    const items = [];
    for (const it of c.items) {
      const { photoBox, ...rest } = it as typeof it & WithBox;
      let imageUrl = rest.imageUrl ?? null;
      if (photoBox && !imageUrl && crops < MAX_CROPS) {
        const part = cropBox(img, photoBox);
        if (part) {
          imageUrl = await toDataUri(part, ITEM_MAX).catch(() => null);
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
