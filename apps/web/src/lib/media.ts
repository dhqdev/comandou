import { ApiError } from './api';
import { type MediaWidth, sizedMedia } from './media-size';

export { mediaSizes, mediaSrcSet, sizedMedia, type MediaWidth } from './media-size';

/**
 * URL pública de uma foto guardada no Comandou (ou null). Com `w`, a miniatura (lado maior em
 * px): use em cartão, grade e lista; a original só onde a foto aparece grande.
 */
export const mediaUrl = (id: string | null | undefined, w?: MediaWidth) =>
  !id
    ? null
    : id.startsWith('demo:')
      ? demoPhoto(id.slice(5), w)
      : w
        ? sizedMedia(`/api/v1/media/${id}`, w)
        : `/api/v1/media/${id}`;

/**
 * Fotos do exemplo do site (/experimente, src/sandbox): a Fumaça Burger usa as fotos do próprio
 * site (public/site/food), em duas larguras.
 */
const demoPhoto = (key: string, w?: MediaWidth) =>
  /^[a-z0-9-]{1,60}$/.test(key) ? `/site/food/${key}${w === 320 ? '-sm' : ''}.webp` : null;

/**
 * Abre a imagem para desenhar. O leitor rápido (`createImageBitmap`) às vezes recusa imagem muito
 * grande (cardápio exportado em alta resolução) ou formato que só a tag <img> abre (SVG, alguns
 * PNG/GIF); aí tenta sem opções e, por fim, pela <img>, que reduz na hora de desenhar.
 */
export async function openImage(
  file: Blob,
): Promise<{ source: CanvasImageSource; width: number; height: number; close: () => void }> {
  for (const opts of [{ imageOrientation: 'from-image' } as ImageBitmapOptions, undefined]) {
    try {
      const b = await createImageBitmap(file, opts);
      return { source: b, width: b.width, height: b.height, close: () => b.close() };
    } catch {
      /* tenta o próximo jeito */
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    let w = img.naturalWidth;
    let h = img.naturalHeight;
    // SVG sem tamanho: desenha num quadrado bom para a IA ler.
    if (!w || !h) [w, h] = [1600, 1600];
    return {
      source: img,
      width: w,
      height: h,
      close: () => URL.revokeObjectURL(url),
    };
  } catch {
    URL.revokeObjectURL(url);
    throw new Error(
      'Não consegui abrir esta imagem neste navegador. Se for foto do iPhone (HEIC), mande um print da tela ou exporte como JPG.',
    );
  }
}

const MAX_SIDE = 1600;
const MAX_INPUT_BYTES = 25 * 1024 * 1024;

function toBlob(canvas: HTMLCanvasElement, type: string, quality: number) {
  return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));
}

/**
 * Reduz a foto no próprio navegador (lado maior até 1600 px, WebP ~85%) e envia para a API.
 * Fotos de celular de 5–10 MB viram ~150–400 KB, carregam rápido no cardápio e ocupam pouco banco.
 * Navegadores sem WebP no canvas caem para JPEG.
 */
/** Foto pronta para subir: reduzida no navegador (lado maior até 1600 px, WebP ou JPEG). */
export async function shrinkImage(
  file: File,
  /** Lado maior em px. A leitura do cardápio pede mais para a letra miúda continuar legível. */
  maxSide = MAX_SIDE,
): Promise<{ blob: Blob; width: number; height: number }> {
  // Tipo vazio acontece (HEIC no Windows, arquivo sem extensão): tenta abrir assim mesmo.
  if (file.type && !file.type.startsWith('image/')) throw new Error('Escolha um arquivo de imagem');
  if (file.size > MAX_INPUT_BYTES) throw new Error('Imagem muito grande (máximo 25 MB)');
  const bitmap = await openImage(file);
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext('2d');
  if (!g) throw new Error('Seu navegador não conseguiu processar a imagem');
  g.imageSmoothingQuality = 'high';
  g.drawImage(bitmap.source, 0, 0, w, h);
  bitmap.close();
  let blob = await toBlob(canvas, 'image/webp', 0.85);
  if (!blob || blob.type !== 'image/webp') blob = await toBlob(canvas, 'image/jpeg', 0.86);
  if (!blob) throw new Error('Não foi possível preparar a imagem');
  return { blob, width: w, height: h };
}

export async function uploadImage(file: File): Promise<{ id: string; url: string }> {
  const { blob, width: w, height: h } = await shrinkImage(file);

  let res: Response;
  try {
    res = await fetch(`/api/v1/media?w=${w}&h=${h}`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': blob.type, 'X-Comandou-Request': '1', Accept: 'application/json' },
      body: blob,
    });
  } catch {
    throw new ApiError(0, 'Sem conexão com o servidor');
  }
  const body = await res.json().catch(() => undefined);
  if (!res.ok)
    throw new ApiError(
      res.status,
      (body as { message?: string } | undefined)?.message ?? `Erro ${res.status}`,
    );
  return body as { id: string; url: string };
}

/** Vídeo curto do banner: MP4, MOV ou WebM até 20 MB (o servidor confere de novo). */
export const MAX_VIDEO_BYTES = 20 * 1024 * 1024;
const VIDEO_TYPES = ['video/mp4', 'video/quicktime', 'video/webm'];

/** Largura e altura do vídeo, lidas no próprio navegador (null se não der para abrir). */
function videoSize(file: File): Promise<{ w: number; h: number } | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const v = document.createElement('video');
    const done = (r: { w: number; h: number } | null) => {
      URL.revokeObjectURL(url);
      resolve(r);
    };
    v.preload = 'metadata';
    v.muted = true;
    v.onloadedmetadata = () =>
      done(v.videoWidth && v.videoHeight ? { w: v.videoWidth, h: v.videoHeight } : null);
    v.onerror = () => done(null);
    window.setTimeout(() => done(null), 8000);
    v.src = url;
  });
}

/** Envia o vídeo do banner como está (o vídeo já vem comprimido do celular). */
export async function uploadVideo(file: File): Promise<{ id: string; url: string }> {
  if (!VIDEO_TYPES.includes(file.type)) throw new Error('Escolha um vídeo MP4, MOV ou WebM');
  if (file.size > MAX_VIDEO_BYTES) throw new Error('Vídeo maior que 20 MB: use um mais curto');
  const size = await videoSize(file);
  const qs = size ? `?w=${Math.min(size.w, 8192)}&h=${Math.min(size.h, 8192)}` : '';
  let res: Response;
  try {
    res = await fetch(`/api/v1/videos${qs}`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': file.type, 'X-Comandou-Request': '1', Accept: 'application/json' },
      body: file,
    });
  } catch {
    throw new ApiError(0, 'Sem conexão com o servidor');
  }
  const body = await res.json().catch(() => undefined);
  if (!res.ok)
    throw new ApiError(
      res.status,
      (body as { message?: string } | undefined)?.message ?? `Erro ${res.status}`,
    );
  return body as { id: string; url: string };
}
