import { useEffect, useState } from 'react';
import { api, ApiError } from '../../lib/api';
import { mediaUrl } from '../../lib/media';

/**
 * IA nas fotos dos itens do cardápio (API em apps/api/src/catalog/item-ai.*): a foto vai
 * reduzida em JPEG e volta a sugestão de retoque (feito aqui no navegador) ou a foto com fundo
 * limpo.
 */

export interface CatalogAiStatus {
  photo: boolean;
  reason: string | null;
}

export interface PhotoAdjust {
  brightness: number;
  contrast: number;
  saturation: number;
  warmth: number;
}
export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
export interface PhotoTips {
  score: number;
  summary: string;
  tips: string[];
  adjust: PhotoAdjust;
  crop: Box | null;
  background: 'ok' | 'busy' | 'dark';
  cleanWorth: boolean;
}

let statusCache: Promise<CatalogAiStatus> | null = null;

/** Se a IA das fotos está liberada (uma consulta por abertura do app). */
export function useCatalogAi(enabled = true): CatalogAiStatus | null {
  const [s, setS] = useState<CatalogAiStatus | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    statusCache ??= api<CatalogAiStatus>('/catalog-ai').catch(() => {
      statusCache = null;
      return { photo: false, reason: null };
    });
    void statusCache.then((v) => alive && setS(v));
    return () => {
      alive = false;
    };
  }, [enabled]);
  return s;
}

/** Abre a foto (arquivo escolhido ou a já salva no Comandou) para desenhar no canvas. */
export async function loadBitmap(src: Blob | string): Promise<ImageBitmap> {
  let blob: Blob;
  if (typeof src === 'string') {
    const url = mediaUrl(src);
    if (!url) throw new Error('O item não tem foto');
    const res = await fetch(url, { credentials: 'same-origin' }).catch(() => null);
    if (!res?.ok) throw new Error('Não deu para abrir a foto do item');
    blob = await res.blob();
  } else blob = src;
  try {
    return await createImageBitmap(blob, { imageOrientation: 'from-image' });
  } catch {
    throw new Error('Não foi possível ler esta foto. Tente uma JPG, PNG ou WebP.');
  }
}

/**
 * A foto num canvas, com o lado maior em até `maxSide` px (e o corte, se houver). Com `minSide`,
 * foto pequena (recorte do cardápio, print) é ampliada aqui, com a suavização boa do canvas, até
 * esse lado (no máximo 3×): a nitidez do retoque passa a ser feita na foto grande e não vira
 * serrilhado quando o celular amplia a foto pequena na tela.
 */
export function canvasOf(
  img: ImageBitmap,
  maxSide: number,
  crop: Box | null = null,
  minSide = 0,
): HTMLCanvasElement {
  const sx = crop ? crop.x0 * img.width : 0;
  const sy = crop ? crop.y0 * img.height : 0;
  const sw = crop ? (crop.x1 - crop.x0) * img.width : img.width;
  const sh = crop ? (crop.y1 - crop.y0) * img.height : img.height;
  const scale = outScale(Math.max(sw, sh), maxSide, minSide);
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(sw * scale));
  c.height = Math.max(1, Math.round(sh * scale));
  const g = c.getContext('2d');
  if (!g) throw new Error('Seu navegador não conseguiu preparar a foto');
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, sx, sy, sw, sh, 0, 0, c.width, c.height);
  return c;
}

/** Escala da foto de lado maior `side`: reduz até `maxSide`, amplia até `minSide` (até 3×). */
export function outScale(side: number, maxSide: number, minSide = 0): number {
  if (side <= 0) return 1;
  if (side > maxSide) return maxSide / side;
  if (minSide && side < minSide) return Math.min(3, minSide / side);
  return 1;
}

/**
 * Lado maior a partir do qual a foto fica nítida em qualquer tela: o feed do celular mostra a
 * foto com ~400 px de largura numa tela de densidade 2,6–3 (≈ 1080 px de verdade).
 */
export const SHARP_SIDE = 1080;
/** Abaixo disto a foto fica borrada no celular mesmo com retoque: vale a foto profissional. */
export const SMALL_SIDE = 800;

/** Lado maior que a foto vai ter depois do corte. */
export const croppedSide = (w: number, h: number, crop: Box | null) =>
  Math.max(crop ? (crop.x1 - crop.x0) * w : w, crop ? (crop.y1 - crop.y0) * h : h);

export function jpegOf(c: HTMLCanvasElement, quality = 0.88): Promise<Blob> {
  return new Promise((resolve, reject) =>
    c.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Não foi possível preparar a foto'))),
      'image/jpeg',
      quality,
    ),
  );
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/**
 * Retoque leve, pixel a pixel (sem `ctx.filter`, que o Safari não tem): luz por curva, contraste em
 * volta do meio, cor e temperatura puxando vermelho × azul. `strength` escala tudo (0 = foto
 * original).
 *
 * Para não "estourar" (0.360, David: foto melhorada ficava estourada no celular):
 * - a cor sobe como "vibração": quem já é muito colorido (ketchup, mostarda, cheddar) quase não
 *   muda, só o que está apagado ganha cor;
 * - o contraste é uma curva em S que deixa o branco e o preto no lugar (nada passa do branco).
 */
export function tunePixels(d: Uint8ClampedArray, a: PhotoAdjust, strength = 1): void {
  const b = a.brightness * strength;
  const c = a.contrast * strength;
  const s = a.saturation * strength;
  const w = a.warmth * strength;
  if (!b && !c && !s && !w) return;
  // Curva de luz + contraste num quadro de 256 valores.
  const gamma = 1 / Math.max(0.4, 1 + 1.6 * b);
  const lut = new Float32Array(256);
  for (let i = 0; i < 256; i++) {
    const x = Math.pow(i / 255, gamma);
    lut[i] = clamp01(contrastCurve(x, c));
  }
  const warmR = 1 + 0.1 * w;
  const warmB = 1 - 0.1 * w;
  for (let i = 0; i < d.length; i += 4) {
    let r = lut[d[i]!]!;
    let g = lut[d[i + 1]!]!;
    let bl = lut[d[i + 2]!]!;
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * bl;
    const max = Math.max(r, g, bl);
    const min = Math.min(r, g, bl);
    const sat = max - min;
    // Subir cor: proporcional ao que falta (vibração). Tirar cor: igual para todos.
    let k = s > 0 ? s * (1 - sat) * (1 - sat) : s;
    // O canal mais forte não passa do branco: limita o ganho para o pixel não queimar.
    if (k > 0 && max > lum) k = Math.min(k, (1 - lum) / (max - lum) - 1);
    r = lum + (r - lum) * (1 + k);
    g = lum + (g - lum) * (1 + k);
    bl = lum + (bl - lum) * (1 + k);
    d[i] = clamp01(r * warmR) * 255;
    d[i + 1] = clamp01(g) * 255;
    d[i + 2] = clamp01(bl * warmB) * 255;
  }
}

/**
 * Contraste em S (preto e branco ficam no lugar): o contraste reto de antes empurrava tudo acima de
 * ~85% de luz para o branco puro e o queijo virava uma mancha chapada.
 */
export function contrastCurve(x: number, c: number): number {
  return x + 2 * c * (x * x * (3 - 2 * x) - x);
}

/**
 * Nitidez leve (máscara de nitidez 3 × 3): realça a textura da comida (crosta, gergelim, queijo)
 * sem criar halo. `amount` 0 não mexe; 0,3 é o retoque normal. Borda da foto fica como está.
 */
export function sharpenPixels(d: Uint8ClampedArray, w: number, h: number, amount: number): void {
  if (amount <= 0 || w < 3 || h < 3) return;
  const src = new Uint8ClampedArray(d);
  const k = amount;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = (y * w + x) * 4;
      for (let ch = 0; ch < 3; ch++) {
        const c = src[i + ch]!;
        const blur =
          (src[i - 4 + ch]! + src[i + 4 + ch]! + src[i - w * 4 + ch]! + src[i + w * 4 + ch]!) / 4;
        d[i + ch] = c + (c - blur) * k;
      }
    }
  }
}

/**
 * A foto com o retoque aplicado (cor, luz, nitidez e o corte), pronta para mostrar ou salvar. Com
 * `minSide`, foto pequena é ampliada antes da nitidez (veja `canvasOf`).
 */
export function tuned(
  img: ImageBitmap,
  a: PhotoAdjust,
  opts: { strength?: number; crop?: Box | null; maxSide?: number; minSide?: number } = {},
): HTMLCanvasElement {
  const c = canvasOf(img, opts.maxSide ?? 1600, opts.crop ?? null, opts.minSide ?? 0);
  const g = c.getContext('2d')!;
  const data = g.getImageData(0, 0, c.width, c.height);
  const strength = opts.strength ?? 1;
  tunePixels(data.data, a, strength);
  sharpenPixels(data.data, c.width, c.height, 0.25 * Math.min(strength, 1.2));
  g.putImageData(data, 0, 0);
  return c;
}

/** Manda a foto (corpo = o arquivo) e lê a resposta: JSON ou a foto que voltou. */
async function sendPhoto(path: string, photo: Blob, as: 'json' | 'blob') {
  let res: Response;
  try {
    res = await fetch(`/api/v1${path}`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': photo.type || 'image/jpeg',
        'X-Comandou-Request': '1',
        Accept: as === 'json' ? 'application/json' : 'image/*',
      },
      body: photo,
    });
  } catch {
    throw new ApiError(0, 'Sem conexão com o servidor');
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => undefined)) as { message?: string } | undefined;
    throw new ApiError(res.status, body?.message ?? `Erro ${res.status}`, body);
  }
  return as === 'json' ? res.json() : res.blob();
}

export const photoTips = (photo: Blob, item: string) =>
  sendPhoto(
    `/catalog-ai/photo/tips?item=${encodeURIComponent(item)}`,
    photo,
    'json',
  ) as Promise<PhotoTips>;

export const photoClean = (photo: Blob, item: string) =>
  sendPhoto(
    `/catalog-ai/photo/clean?item=${encodeURIComponent(item)}`,
    photo,
    'blob',
  ) as Promise<Blob>;

/** Foto do item criada do zero pela IA, pelo nome e pela descrição (volta a foto). */
export async function photoCreate(name: string, description?: string | null): Promise<Blob> {
  let res: Response;
  try {
    res = await fetch('/api/v1/catalog-ai/photo/create', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        'X-Comandou-Request': '1',
        Accept: 'image/*',
      },
      body: JSON.stringify({
        name: name.trim().slice(0, 120),
        ...(description?.trim() ? { description: description.trim().slice(0, 500) } : {}),
      }),
    });
  } catch {
    throw new ApiError(0, 'Sem conexão com o servidor');
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => undefined)) as { message?: string } | undefined;
    throw new ApiError(res.status, body?.message ?? `Erro ${res.status}`, body);
  }
  return res.blob();
}

/** Logo da loja redesenhado pela IA (Loja online › Capa e logo, 0.286). Volta o logo novo. */
export const logoPolish = (logo: Blob, store: string) =>
  sendPhoto(
    `/catalog-ai/logo?loja=${encodeURIComponent(store.slice(0, 80))}`,
    logo,
    'blob',
  ) as Promise<Blob>;
