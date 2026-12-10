import { ApiError } from '../../lib/api';
import { openImage } from '../../lib/media';

/** Tipos e tamanhos aceitos na conversa (a API confere de novo). */
export const VIDEO_TYPES = ['video/mp4', 'video/webm', 'video/quicktime'];
export const MAX_VIDEO_BYTES = 20 * 1024 * 1024;
/** Documento qualquer (caixa do WhatsApp, 0.351): o mesmo teto do WhatsApp da loja. */
export const MAX_DOCUMENT_BYTES = 16 * 1024 * 1024;
/** Tipo com que o documento sobe (a API só aceita na rota da caixa do WhatsApp). */
export const DOCUMENT_UPLOAD_TYPE = 'application/vnd.comandou.file';
const MAX_INPUT_IMAGE = 30 * 1024 * 1024;
const MAX_SIDE = 1600;

export type Sender = 'customer' | 'staff' | 'system';

export type ChatFileKind = 'image' | 'video' | 'audio' | 'document';

export interface ChatFile {
  id: string;
  kind: ChatFileKind;
  url: string;
  width: number | null;
  height: number | null;
  size: number;
  /** Duração do áudio (caixa de conversas do WhatsApp). */
  seconds?: number | null;
  /** Nome e tipo do documento (caixa do WhatsApp, 0.351). */
  name?: string | null;
  mime?: string | null;
}

export interface ChatTicket {
  id: string;
  /** #CH-0004 */
  code: string;
  title: string;
  statusLabel?: string;
  done?: boolean;
}

export interface ChatMessage {
  id: string;
  sender: Sender;
  authorName: string | null;
  body: string;
  file: ChatFile | null;
  fileGone: ChatFileKind | null;
  orderNumber: number | null;
  orderId: string | null;
  /** Chamado de que a mensagem fala (só na conversa com a Comandou). */
  ticket?: ChatTicket | null;
  createdAt: string;
  /** Só na tela: mensagem ainda indo (ou que falhou). */
  pending?: 'sending' | 'failed';
  localUrl?: string;
  /** Duração da nota de voz que ainda está indo. */
  localSeconds?: number;
  /** Nome do documento que ainda está indo. */
  localName?: string;
  /**
   * Caixa do WhatsApp: quem mandou do lado da loja muda a cor do balão (a IA, um aviso
   * automático, alguém pelo celular da loja), com o rótulo `tag` em cima.
   */
  tone?: 'ai' | 'auto' | 'phone';
  tag?: string | null;
  /** Saiu do servidor mas o WhatsApp recusou (o motivo aparece embaixo do balão). */
  failed?: string | null;
  /** O que foi dito no áudio (a IA ouviu ou falou), embaixo do balão para a equipe ler. */
  transcript?: string | null;
  /** Reações do WhatsApp na mensagem (uma por pessoa da conversa): o emoji e se foi a loja. */
  reactions?: { emoji: string; mine: boolean }[] | null;
}

/** Arquivo pronto para subir: a foto já reduzida (WebP) ou o vídeo como veio. */
export interface Prepared {
  kind: ChatFileKind;
  blob: Blob;
  previewUrl: string;
  width?: number;
  height?: number;
  /** Nota de voz gravada na conversa. */
  seconds?: number;
  name: string;
}

function toBlob(canvas: HTMLCanvasElement, type: string, quality: number) {
  return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));
}

/** iPhone às vezes manda o vídeo sem tipo; o nome resolve. */
function videoType(file: File): string | null {
  if (VIDEO_TYPES.includes(file.type)) return file.type;
  const ext = file.name.split('.').pop()?.toLowerCase();
  if (ext === 'mov') return 'video/quicktime';
  if (ext === 'mp4' || ext === 'm4v') return 'video/mp4';
  if (ext === 'webm') return 'video/webm';
  return null;
}

/**
 * Prepara foto ou vídeo para a conversa. A foto é reduzida no próprio aparelho (lado maior até
 * 1600 px, WebP), então uma foto de 8 MB vira ~300 KB. O vídeo vai como foi gravado (até 20 MB).
 */
export async function prepareFile(
  file: File,
  opts: {
    /** WhatsApp: a foto vai em JPEG (o formato que todo celular abre como foto). */
    imageType?: 'image/webp' | 'image/jpeg';
    /** Qualquer outro arquivo vai como documento, como veio (caixa do WhatsApp, 0.351). */
    documents?: boolean;
    /** Teto do vídeo (o WhatsApp da loja manda até 16 MB). */
    maxVideoBytes?: number;
  } = {},
): Promise<Prepared> {
  const mb = (n: number) => (n / 1024 / 1024).toFixed(0);
  const asDocument = (): Prepared => {
    if (!file.size) throw new Error('Arquivo vazio');
    if (file.size > MAX_DOCUMENT_BYTES)
      throw new Error(`Arquivo de ${mb(file.size)} MB: o máximo é ${mb(MAX_DOCUMENT_BYTES)} MB.`);
    return {
      kind: 'document',
      blob: file,
      previewUrl: URL.createObjectURL(file),
      name: file.name || 'arquivo',
    };
  };
  const vt = file.type.startsWith('video/') || !file.type ? videoType(file) : null;
  const maxVideo = opts.maxVideoBytes ?? MAX_VIDEO_BYTES;
  if (vt) {
    if (file.size > maxVideo) {
      if (opts.documents && file.size <= MAX_DOCUMENT_BYTES) return asDocument();
      throw new Error(
        `Vídeo de ${mb(file.size)} MB: o máximo é ${mb(maxVideo)} MB. Grave um mais curto.`,
      );
    }
    const blob = file.type === vt ? file : new Blob([file], { type: vt });
    return { kind: 'video', blob, previewUrl: URL.createObjectURL(blob), name: file.name };
  }
  if (!file.type.startsWith('image/') || /svg/.test(file.type)) {
    if (opts.documents) return asDocument();
    if (file.type.startsWith('video/'))
      throw new Error('Formato de vídeo não aceito. Use MP4 ou MOV (o do celular).');
    throw new Error('Escolha uma foto ou um vídeo');
  }
  if (file.size > MAX_INPUT_IMAGE) {
    if (opts.documents) return asDocument();
    throw new Error('Foto muito grande (máximo 30 MB)');
  }
  let bitmap: Awaited<ReturnType<typeof openImage>>;
  try {
    bitmap = await openImage(file);
  } catch {
    // Foto que o navegador não abre (HEIC no computador, por exemplo) segue como arquivo.
    if (opts.documents) return asDocument();
    throw new Error('Não foi possível ler esta foto. Tente JPG, PNG ou WebP.');
  }
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext('2d');
  if (!g) throw new Error('Seu navegador não conseguiu preparar a foto');
  g.imageSmoothingQuality = 'high';
  g.drawImage(bitmap.source, 0, 0, w, h);
  bitmap.close();
  let blob = opts.imageType === 'image/jpeg' ? null : await toBlob(canvas, 'image/webp', 0.84);
  if (!blob || blob.type !== 'image/webp') blob = await toBlob(canvas, 'image/jpeg', 0.86);
  if (!blob) throw new Error('Não foi possível preparar a foto');
  return {
    kind: 'image',
    blob,
    previewUrl: URL.createObjectURL(blob),
    width: w,
    height: h,
    name: file.name,
  };
}

/** Sobe o arquivo mostrando o progresso (vídeo grande demora no 4G). */
export function uploadFile(
  path: string,
  p: Prepared,
  onProgress?: (fraction: number) => void,
): Promise<{ id: string; kind: ChatFileKind }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const q = new URLSearchParams();
    if (p.width && p.height) {
      q.set('w', String(p.width));
      q.set('h', String(p.height));
    } else if (p.seconds) q.set('seconds', String(Math.round(p.seconds)));
    // Nota de voz gravada na tela: o servidor trata o som antes de guardar (0.386).
    if (p.kind === 'audio') q.set('voice', '1');
    // Documento e vídeo levam o nome (a caixa do WhatsApp mostra e manda com ele).
    if (p.kind === 'document' || (p.kind === 'video' && path.includes('/inbox/')))
      q.set('name', p.name.slice(0, 200));
    const qs = q.size ? `?${q.toString()}` : '';
    xhr.open('POST', `/api/v1${path}${qs}`);
    xhr.withCredentials = true;
    xhr.setRequestHeader(
      'Content-Type',
      p.kind === 'document' ? DOCUMENT_UPLOAD_TYPE : p.blob.type,
    );
    xhr.setRequestHeader('X-Comandou-Request', '1');
    xhr.setRequestHeader('Accept', 'application/json');
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(e.loaded / e.total);
    xhr.onerror = () => reject(new ApiError(0, 'Sem conexão. Tente de novo.'));
    xhr.onload = () => {
      let body: unknown;
      try {
        body = JSON.parse(xhr.responseText);
      } catch {
        body = undefined;
      }
      if (xhr.status >= 200 && xhr.status < 300) resolve(body as { id: string; kind: 'image' });
      else
        reject(
          new ApiError(
            xhr.status,
            xhr.status === 413
              ? 'Arquivo grande demais'
              : ((body as { message?: string } | undefined)?.message ?? `Erro ${xhr.status}`),
          ),
        );
    };
    xhr.send(p.blob);
  });
}

/** Arquivos colados ou arrastados: fotos e vídeos (ou qualquer um, com `any`). */
export function mediaFiles(
  list: FileList | DataTransferItemList | null | undefined,
  any = false,
): File[] {
  if (!list) return [];
  const out: File[] = [];
  for (const it of Array.from(list as ArrayLike<File | DataTransferItem>)) {
    const f = it instanceof File ? it : it.kind === 'file' ? it.getAsFile() : null;
    if (f && (any || f.type.startsWith('image/') || f.type.startsWith('video/') || videoType(f)))
      out.push(f);
  }
  return out;
}

/** "1,2 MB", "340 KB". */
export function fileSize(n: number): string {
  return n < 1024 * 1024
    ? `${Math.max(1, Math.round(n / 1024))} KB`
    : `${(n / 1024 / 1024).toFixed(1).replace('.', ',')} MB`;
}

/** Tipo do documento para mostrar: "PDF", "Word", "Excel"... pela extensão do nome. */
export function docLabel(name: string | null | undefined): string {
  const ext = /\.([a-z0-9]{1,8})$/i.exec(name ?? '')?.[1]?.toLowerCase() ?? '';
  const by: Record<string, string> = {
    pdf: 'PDF',
    doc: 'Word',
    docx: 'Word',
    odt: 'Documento',
    rtf: 'Documento',
    txt: 'Texto',
    xls: 'Excel',
    xlsx: 'Excel',
    ods: 'Planilha',
    csv: 'Planilha',
    ppt: 'PowerPoint',
    pptx: 'PowerPoint',
    odp: 'Apresentação',
    zip: 'ZIP',
    rar: 'RAR',
    '7z': '7z',
  };
  return by[ext] ?? (ext ? ext.toUpperCase() : 'Arquivo');
}
