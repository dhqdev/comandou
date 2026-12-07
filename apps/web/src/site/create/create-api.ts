import { shrinkImage } from '../../lib/media';
import { decodeText, detectKind, type FileKind, officeText, plainText } from './any-file';

/**
 * Chamadas e formatos da criação do restaurante pelo site (campo único na página inicial e a
 * conversa em /criar). A IA lê cada parte (texto, links, fotos, PDF) e soma num rascunho que fica
 * no servidor; o navegador só guarda o token dele (`claim`).
 */

export interface MenuItemOut {
  name: string;
  description: string | null;
  price: string | null;
  imageUrl?: string | null;
  /** undefined = ainda sem sugestão; null = sem controle (peso, rodízio, adicional). */
  stock?: { qty: number; min: number } | null;
  /** Ficha técnica sugerida (0.324): insumo e quanto sai dele por unidade. */
  recipe?: { supply: string; qty: number }[];
}

/** Resposta de cada parte do campo único (texto ou arquivo). */
export interface Composed {
  claim: string;
  kind: string | null;
  site: {
    name: string | null;
    tagline: string | null;
    about: string | null;
    brandColor: string | null;
    accentColor: string | null;
    logoUrl: string | null;
    coverUrl: string | null;
    suggested: boolean;
    items: number;
  };
  menu: {
    items: number;
    suggested: boolean;
    stockPending: boolean;
    /** Insumos que as fichas técnicas usam (0.324). */
    supplies?: { name: string; unit: 'un' | 'g' | 'ml'; qty: number; min: number }[];
    categories: { name: string; items: MenuItemOut[] }[];
  };
  legal: { document: string | null; legalName: string | null };
  store: {
    address: string | null;
    city: string | null;
    state: string | null;
    cep: string | null;
    whatsapp: string | null;
    hours: number;
  };
  parts: number;
  files: string[];
}

export interface Created {
  token: string;
  entry: string;
  slug: string;
  url: string;
  email: string;
  password: string;
  trialDays: number;
  trialEndsAt: string;
  emailOn: boolean;
}

export interface ContractState {
  url: string | null;
  signed: boolean;
  reason: string | null;
  loading: boolean;
}

const HEADERS = {
  'Content-Type': 'application/json',
  Accept: 'application/json',
  'X-Comandou-Request': '1',
};

export async function answer<T>(r: Response): Promise<T> {
  const data = (await r.json().catch(() => ({}))) as { message?: string | string[] };
  if (!r.ok) {
    const m = Array.isArray(data.message) ? data.message[0] : data.message;
    throw new Error(
      r.status === 429
        ? 'Muitas tentativas agora. Espere um pouco e tente de novo.'
        : r.status === 413
          ? 'Arquivo grande demais. Mande uma foto ou um PDF menor.'
          : (m ?? 'Não deu certo agora. Tente de novo.'),
    );
  }
  return data as T;
}

export async function post<T>(path: string, body: unknown): Promise<T> {
  return answer<T>(
    await fetch(`/api/v1/public/site/${path}`, {
      method: 'POST',
      headers: HEADERS,
      body: JSON.stringify(body),
    }),
  );
}

/** Esta visita ao site: junta as partes e o cardápio ao restaurante criado no fim. */
const SESSION_KEY = 'cm:site-session';
const ID_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
export function siteSession(): string {
  const fresh = () =>
    Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) => ID_CHARS[b & 63]).join('');
  try {
    const saved = sessionStorage.getItem(SESSION_KEY);
    if (saved && /^[A-Za-z0-9_-]{16,64}$/.test(saved)) return saved;
    const id = fresh();
    sessionStorage.setItem(SESSION_KEY, id);
    return id;
  } catch {
    return fresh();
  }
}

/** Foto ou PDF até 3 MB (o limite da API). Logo em PNG pequeno vai como está (transparência). */
export const FILE_MAX = 3 * 1024 * 1024;
export const MAX_FILES = 8;
/** Qualquer arquivo (0.350.2): o navegador descobre o que é e manda do jeito que a IA lê. */
export const FILE_ACCEPT: string | undefined = undefined;
export const isPdf = (f: File) =>
  f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf');
/** Páginas de PDF grande que viram foto (as primeiras; o cardápio costuma estar nelas). */
const PDF_PAGES = 4;
/** Texto de documento: até 3 partes do tamanho que a API aceita por vez. */
const TEXT_PART = 5800;

/** Foto pronta para a API: PNG pequeno de verdade vai como está; o resto, reduzido. */
export async function imageBody(file: Blob): Promise<{ body: Blob; type: string }> {
  const head = new Uint8Array(await file.slice(0, 8).arrayBuffer());
  const realPng = head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47;
  if (realPng && file.size <= 500 * 1024) return { body: file, type: 'image/png' };
  const f = file instanceof File ? file : new File([file], 'foto', { type: file.type });
  let img = await shrinkImage(f, 2000);
  if (img.blob.size > FILE_MAX) img = await shrinkImage(f);
  return { body: img.blob, type: img.blob.type };
}

/** PDF pequeno vai como está; foto (qualquer formato que o navegador abre) vai reduzida. */
export async function fileBody(file: File): Promise<{ body: Blob; type: string }> {
  if (isPdf(file)) {
    if (file.size > FILE_MAX)
      throw new Error('O PDF tem mais de 3 MB. Mande as páginas como fotos ou um PDF menor.');
    return { body: file, type: 'application/pdf' };
  }
  return imageBody(file);
}

/** Texto de dentro de um documento (Word, Excel, PowerPoint, LibreOffice, texto, CSV, HTML). */
export async function fileText(file: File, kind: FileKind): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (kind === 'office') {
    try {
      return await officeText(bytes);
    } catch {
      throw new Error(`Não consegui abrir "${file.name}". Salve como PDF e mande de novo.`);
    }
  }
  return plainText(file.name, decodeText(bytes));
}

const sendRaw = async (
  body: Blob,
  type: string,
  name: string,
  o: { session: string; claim?: string },
) => {
  const q = new URLSearchParams({ sessao: o.session, nome: name.slice(0, 100) });
  if (o.claim) q.set('rascunho', o.claim);
  return answer<Composed>(
    await fetch(`/api/v1/public/site/compose/file?${q}`, {
      method: 'POST',
      headers: { 'Content-Type': type, Accept: 'application/json', 'X-Comandou-Request': '1' },
      body,
    }),
  );
};

/**
 * Manda um arquivo do campo único e devolve o rascunho somado. Qualquer tipo (0.350.2): foto vai
 * reduzida, PDF como está (grande, as primeiras páginas como foto), documento e planilha viram o
 * texto de dentro. Tipo que não dá para ler explica o que mandar.
 */
export async function composeFile(
  file: File,
  o: { session: string; claim?: string },
): Promise<Composed> {
  const kind = await detectKind(file);
  if (kind === 'office' || kind === 'text') {
    const text = (await fileText(file, kind)).trim();
    if (text.length < 2) throw new Error(`Não achei texto em "${file.name}".`);
    let claim = o.claim;
    let last: Composed | null = null;
    for (let at = 0; at < text.length && at < TEXT_PART * 3; at += TEXT_PART) {
      last = await post<Composed>('compose', {
        text: `Arquivo "${file.name.slice(0, 80)}"${at ? ' (continuação)' : ''}:\n${text.slice(at, at + TEXT_PART)}`,
        session: o.session,
        ...(claim ? { claim } : {}),
      });
      claim = last.claim;
    }
    return last!;
  }
  if (kind === 'pdf') {
    if (file.size <= FILE_MAX) return sendRaw(file, 'application/pdf', file.name, o);
    let claim = o.claim;
    let last: Composed | null = null;
    for (const [n, page] of (await pdfPages(file, PDF_PAGES)).entries()) {
      last = await sendRaw(page, 'image/jpeg', `${file.name} (página ${n + 1})`, {
        ...o,
        ...(claim ? { claim } : {}),
      });
      claim = last.claim;
    }
    if (!last) throw new Error(`O PDF "${file.name}" não tem páginas.`);
    return last;
  }
  // Foto ou tipo desconhecido: tenta abrir como imagem.
  try {
    const { body, type } = await imageBody(file);
    return sendRaw(body, type, file.name, o);
  } catch (e) {
    if (kind === 'image') throw e;
    const ext = /\.([a-z0-9]{1,6})$/i.exec(file.name)?.[1]?.toUpperCase();
    throw new Error(
      `Não sei ler ${ext ? `arquivo ${ext}` : 'este arquivo'} ("${file.name.slice(0, 40)}"). Mande foto, PDF, Word, Excel ou texto.`,
    );
  }
}

/** Links escritos no campo (para mostrar o que a IA vai abrir). */
export const LINK_RE =
  /\b((?:https?:\/\/|www\.)[^\s<>"']+|[a-z0-9][a-z0-9-]{1,62}\.(?:com\.br|com|net\.br|net|app|site|menu|food|delivery)(?:\/[^\s<>"']*)?)/gi;
export function linksOf(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(LINK_RE)) {
    const u = m[1]!.replace(/[),.;!?]+$/, '');
    if (!out.includes(u)) out.push(u);
  }
  return out.slice(0, 3);
}
export const shortLink = (u: string) =>
  u
    .replace(/^https?:\/\/(www\.)?/i, '')
    .replace(/\/$/, '')
    .slice(0, 34);

/** "12345678000190" → "12.345.678/0001-90"; "12345678901" → "123.456.789-01". */
export function maskDocument(v: string) {
  const d = v.replace(/\D/g, '').slice(0, 14);
  if (d.length <= 11)
    return d
      .replace(/^(\d{3})(\d)/, '$1.$2')
      .replace(/^(\d{3})\.(\d{3})(\d)/, '$1.$2.$3')
      .replace(/\.(\d{3})(\d{1,2})$/, '.$1-$2');
  return d
    .replace(/^(\d{2})(\d)/, '$1.$2')
    .replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3')
    .replace(/\.(\d{3})(\d)/, '.$1/$2')
    .replace(/(\d{4})(\d)/, '$1-$2');
}

/** "11987654321" → "(11) 98765-4321". */
export function maskPhone(v: string) {
  const d = v
    .replace(/\D/g, '')
    .replace(/^55(?=\d{10,11}$)/, '')
    .slice(0, 11);
  if (d.length <= 2) return d;
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
}

/** "24.90" → "24,90" (como a pessoa digita) e de volta. */
export const toBr = (p: string | null | undefined) => (p ? p.replace('.', ',') : '');
export function fromBr(v: string): string | null {
  const t = v
    .replace(/[^\d,.]/g, '')
    .replace(/\.(?=\d{3}(\D|$))/g, '')
    .replace(',', '.');
  if (!t) return null;
  const n = Number(t);
  if (!Number.isFinite(n) || n < 0 || n > 999_999) return null;
  return n.toFixed(2);
}

/** Logo trocado na conversa: quadrado pequeno em WebP (vai junto da criação, sem passar de ~60 KB). */
export async function smallLogo(file: File): Promise<string> {
  const { blob } = await shrinkImage(file, 320);
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new Error('Não consegui abrir a imagem'));
    r.readAsDataURL(blob);
  });
}

/** Duas cores que aparecem no logo (para sugerir as cores da loja). */
export async function logoColors(src: string): Promise<string[]> {
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.src = src;
  await img.decode();
  const c = document.createElement('canvas');
  const s = 48;
  c.width = s;
  c.height = s;
  const g = c.getContext('2d');
  if (!g) return [];
  g.drawImage(img, 0, 0, s, s);
  const px = g.getImageData(0, 0, s, s).data;
  const buckets = new Map<string, { n: number; r: number; g: number; b: number }>();
  for (let i = 0; i < px.length; i += 4) {
    const [r, gg, b, a] = [px[i]!, px[i + 1]!, px[i + 2]!, px[i + 3]!];
    if (a < 200) continue;
    const max = Math.max(r, gg, b);
    const min = Math.min(r, gg, b);
    // Sem branco, preto e cinza: a cor da marca.
    if (max < 40 || min > 215 || max - min < 40) continue;
    const k = `${r >> 5}-${gg >> 5}-${b >> 5}`;
    const cur = buckets.get(k) ?? { n: 0, r: 0, g: 0, b: 0 };
    buckets.set(k, { n: cur.n + 1, r: cur.r + r, g: cur.g + gg, b: cur.b + b });
  }
  const hex = (v: number) => Math.round(v).toString(16).padStart(2, '0');
  return [...buckets.values()]
    .sort((a, z) => z.n - a.n)
    .slice(0, 2)
    .map((x) => `#${hex(x.r / x.n)}${hex(x.g / x.n)}${hex(x.b / x.n)}`);
}

const RAW_HEADERS = { Accept: 'application/json', 'X-Comandou-Request': '1' };
const asDataUrl = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new Error('Não consegui abrir a imagem'));
    r.readAsDataURL(blob);
  });

/**
 * Foto de um item escolhida na conversa (0.286): reduzida aqui (lado maior 720 px, WebP) para a
 * prévia mostrar na hora e enviada ao rascunho. Devolve a imagem e a referência que vai no
 * combinado do cadastro (`foto:<id>`), com o token do rascunho (novo, se ainda não havia).
 */
export async function itemPhoto(file: File): Promise<{ url: string; blob: Blob }> {
  if (file.type && !file.type.startsWith('image/')) throw new Error('Mande uma foto');
  const { blob } = await shrinkImage(file, 720);
  return { url: await asDataUrl(blob), blob };
}
export async function sendPhoto(
  blob: Blob,
  o: { session: string; claim?: string | null },
): Promise<{ claim: string; photo: string }> {
  const q = new URLSearchParams({ sessao: o.session });
  if (o.claim) q.set('rascunho', o.claim);
  return answer(
    await fetch(`/api/v1/public/site/compose/photo?${q}`, {
      method: 'POST',
      headers: { ...RAW_HEADERS, 'Content-Type': blob.type || 'image/webp' },
      body: blob,
    }),
  );
}

/**
 * O logo redesenhado pela IA (0.286): manda o logo escolhido agora (data URL ou imagem) ou nada,
 * para a IA usar o logo que já tirou do que a pessoa mandou. `fromMenu` (0.326): a imagem é uma
 * página do cardápio e a IA acha o logo nela e redesenha em alta resolução.
 */
export async function polishLogo(
  logo: string | Blob | null,
  o: { session: string; claim?: string | null; name?: string; fromMenu?: boolean },
): Promise<{ claim: string; photo: string; url: string }> {
  const q = new URLSearchParams({ sessao: o.session });
  if (o.claim) q.set('rascunho', o.claim);
  if (o.name) q.set('nome', o.name.slice(0, 80));
  if (o.fromMenu) q.set('de', 'cardapio');
  let body: Blob | null = null;
  if (logo instanceof Blob) body = logo;
  else if (logo && /^data:image\/(?:png|jpeg|webp);base64,/.test(logo))
    body = await (await fetch(logo)).blob();
  return answer(
    await fetch(`/api/v1/public/site/logo?${q}`, {
      method: 'POST',
      headers: body ? { ...RAW_HEADERS, 'Content-Type': body.type || 'image/jpeg' } : RAW_HEADERS,
      body,
    }),
  );
}

/** Logo criado do zero pela IA (0.326), uma vez por rascunho, para quem ainda não tem logo. */
export async function newLogo(o: {
  session: string;
  claim?: string | null;
  name?: string;
  kind?: string | null;
}): Promise<{ claim: string; photo: string; url: string }> {
  const q = new URLSearchParams({ sessao: o.session });
  if (o.claim) q.set('rascunho', o.claim);
  if (o.name) q.set('nome', o.name.slice(0, 80));
  if (o.kind) q.set('tipo', o.kind.slice(0, 80));
  return answer(
    await fetch(`/api/v1/public/site/logo/novo?${q}`, { method: 'POST', headers: RAW_HEADERS }),
  );
}

/**
 * Foto profissional de um item (0.326, pedido do David: "não usar exatamente as imagens e sim
 * criar elas de uma maneira mais bonita"): a foto que veio do cardápio (ou a enviada) vai para a
 * IA e volta como foto de estúdio, com fundo e nitidez melhores.
 */
export async function enhancePhoto(
  src: string,
  o: { session: string; claim?: string | null; name?: string },
): Promise<{ claim: string; photo: string; url: string }> {
  const got = await (await fetch(src)).blob();
  const type = got.type || 'image/jpeg';
  // Até 600 KB (o limite da API): reduz para 720 px quando passar ou não for foto comum.
  const body =
    got.size <= 560 * 1024 && /^image\/(png|jpeg|webp)$/.test(type)
      ? got
      : (await shrinkImage(new File([got], 'foto', { type }), 720)).blob;
  const q = new URLSearchParams({ sessao: o.session });
  if (o.claim) q.set('rascunho', o.claim);
  if (o.name) q.set('nome', o.name.slice(0, 80));
  return answer(
    await fetch(`/api/v1/public/site/compose/enhance?${q}`, {
      method: 'POST',
      headers: { ...RAW_HEADERS, 'Content-Type': body.type || 'image/webp' },
      body,
    }),
  );
}

/**
 * Páginas de um PDF como imagens JPEG de até 1600 px: a primeira para a IA achar o logo (0.326) e
 * as primeiras de um PDF grande demais para ir inteiro (0.350.2). O leitor de PDF só carrega
 * quando alguém manda um PDF.
 */
export async function pdfPages(file: Blob, count: number, maxSide = 1600): Promise<Blob[]> {
  const [pdfjs, worker] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ]);
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  const doc = await task.promise;
  try {
    const out: Blob[] = [];
    for (let n = 1; n <= Math.min(count, doc.numPages); n++) {
      const page = await doc.getPage(n);
      const v1 = page.getViewport({ scale: 1 });
      const scale = Math.min(4, maxSide / Math.max(v1.width, v1.height));
      const vp = page.getViewport({ scale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(vp.width);
      canvas.height = Math.round(vp.height);
      const g = canvas.getContext('2d');
      if (!g) throw new Error('Não consegui abrir o PDF');
      g.fillStyle = '#fff';
      g.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvas, canvasContext: g, viewport: vp }).promise;
      let done: Blob | null = null;
      for (const quality of [0.88, 0.75, 0.6]) {
        const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', quality));
        if (blob && blob.size <= FILE_MAX) {
          done = blob;
          break;
        }
      }
      if (!done) throw new Error('A página do PDF ficou grande demais');
      out.push(done);
    }
    return out;
  } finally {
    void task.destroy();
  }
}

/** A primeira página de um PDF como imagem (logo, prévia do anexo). */
export async function pdfPage(file: Blob, maxSide = 1600): Promise<Blob> {
  const [first] = await pdfPages(file, 1, maxSide);
  if (!first) throw new Error('O PDF não tem páginas');
  return first;
}

/** Página do cardápio (foto ou PDF) pronta para a IA achar o logo: imagem de até 1600 px. */
export async function menuPage(file: File): Promise<Blob> {
  if (isPdf(file)) return pdfPage(file);
  return (await shrinkImage(file, 1600)).blob;
}

export interface WaState {
  status: 'disconnected' | 'connecting' | 'qr' | 'connected' | 'logged_out';
  qr: string | null;
  phone: string | null;
}
/** WhatsApp do restaurante recém-criado (0.326): liga a conexão (`start`) ou lê a situação. */
export async function trialWhatsapp(token: string, start = false): Promise<WaState> {
  return answer<WaState>(
    await fetch(`/api/v1/public/site/trials/${token}/whatsapp`, {
      method: start ? 'POST' : 'GET',
      headers: RAW_HEADERS,
    }),
  );
}

/**
 * WhatsApp na hora, ainda na conversa (0.349): sem `token` reserva o id do restaurante que vai
 * nascer e liga a conexão (volta o token da reserva); com o token, liga de novo ou só lê.
 */
export async function earlyWhatsapp(
  token: string | null,
  start: boolean,
): Promise<WaState & { token?: string }> {
  if (!start && token)
    return answer(await fetch(`/api/v1/public/site/whatsapp/${token}`, { headers: RAW_HEADERS }));
  return post('whatsapp', token ? { token } : {});
}

/**
 * Cancelar a criação (0.349): antes do cadastro apaga os rascunhos e o WhatsApp reservado; depois,
 * exclui o restaurante inteiro (sem backup). Enquanto ele ainda está nascendo, a API responde 409
 * e aqui tenta de novo a cada 3 s (até 3 minutos).
 */
export async function cancelCreation(o: {
  claims: string[];
  whatsapp: string | null;
  trial: string | null;
}): Promise<void> {
  if (!o.trial) {
    await post('cancel', { claims: o.claims, ...(o.whatsapp ? { whatsapp: o.whatsapp } : {}) });
    return;
  }
  for (let i = 0; ; i++) {
    const r = await fetch(`/api/v1/public/site/trials/${o.trial}/cancel`, {
      method: 'POST',
      headers: HEADERS,
      body: '{}',
    });
    if (r.status !== 409 || i >= 60) {
      await answer(r);
      return;
    }
    await new Promise((ok) => setTimeout(ok, 3000));
  }
}

export interface CepAddress {
  cep: string;
  street: string;
  district: string;
  city: string;
  state: string;
}
/** Endereço pelo CEP (null = não existe). */
export async function findCep(cep: string): Promise<CepAddress | null> {
  const r = await fetch(`/api/v1/public/site/cep/${cep.replace(/\D/g, '')}`, {
    headers: RAW_HEADERS,
  });
  if (r.status === 404) return null;
  return answer<CepAddress>(r);
}

export interface Spot {
  lat: number;
  lng: number;
  label: string;
  precision: 'house' | 'street' | 'district' | 'city' | 'store';
}
/** O ponto do endereço no mapa: a casa, a rua, o bairro ou a cidade (null = marcar no mapa). */
export async function locateAddress(a: {
  street?: string;
  number?: string;
  district?: string;
  city?: string;
  state?: string;
  cep?: string;
}): Promise<Spot | null> {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(a)) if (v?.trim()) q.set(k, v.trim());
  const r = await fetch(`/api/v1/public/site/locate?${q}`, { headers: RAW_HEADERS });
  return (await answer<{ found: Spot | null }>(r)).found;
}

/** "01304001" → "01304-001". */
export function maskCep(v: string) {
  const d = v.replace(/\D/g, '').slice(0, 8);
  return d.length > 5 ? `${d.slice(0, 5)}-${d.slice(5)}` : d;
}

/**
 * Endereço escrito de uma vez ("Rua Augusta, 1200 - Consolação, São Paulo") em partes, para o
 * mapa achar: rua, número, bairro e cidade.
 */
export function splitAddress(text: string): {
  street: string;
  number: string;
  district: string;
  city: string;
} {
  const parts = text
    .split(/\s*[,;]\s*|\s+-\s+/)
    .map((p) => p.trim())
    .filter(Boolean);
  let street = parts.shift() ?? '';
  let number = '';
  const inline = /^(.*?)\s+(?:n[ºo°.]?\s*)?(\d+[a-z]?)$/i.exec(street);
  if (inline) {
    street = inline[1]!;
    number = inline[2]!;
  } else if (parts[0] && /^(?:n[ºo°.]?\s*)?\d+[a-z]?$/i.test(parts[0]))
    number = parts.shift()!.replace(/^n[ºo°.]?\s*/i, '');
  const [district = '', city = ''] = parts;
  return { street, number, district, city: city.replace(/\/[A-Z]{2}$/i, '') };
}
