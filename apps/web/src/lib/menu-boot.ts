/*
 * Abertura rápida do cardápio do cliente (/pedir).
 *
 * - public/boot.js já pede ao servidor o cardápio, a identidade da loja, a conta e o feed enquanto
 *   os arquivos do app ainda baixam; a primeira chamada de api() para o mesmo endereço usa essa
 *   resposta (takeBootFetch). No celular, a primeira tela é pintada com elas antes de o app chegar
 *   (src/boot/).
 * - O app espera o cardápio antes de montar (readBootAnswers, main.tsx) e já nasce com o que
 *   chegou (arrivedAnswer): monta a tela uma vez só, em vez de esqueleto, esqueleto e tela.
 * - O último cardápio aberto fica guardado no aparelho: ao recarregar, ele aparece na hora e o
 *   novo, quando chega, toma o lugar (preço, foto e loja aberta/fechada sempre do servidor).
 * - O tema escolhido pela loja fica guardado para o esqueleto já abrir na cor certa.
 */

/** Resposta pedida pelo boot.js só vale logo depois de abrir a página. */
const BOOT_FETCH_MAX_AGE_MS = 30_000;
const MENU_KEY = 'cm.menu:';
const THEME_KEY = 'cm.storeTheme';
/** Cardápio guardado há mais tempo que isso não aparece (abre com o esqueleto). */
const MENU_MAX_AGE_MS = 14 * 24 * 3_600_000;
/** Cardápio muito grande não vai para o aparelho (o localStorage tem uns 5 MB por endereço). */
const MENU_MAX_CHARS = 1_500_000;

interface BootFetch {
  at: number;
  res: Promise<Response>;
  /** A mesma resposta, já lida (null: não veio, ou veio com erro). */
  json?: Promise<unknown>;
}

declare global {
  interface Window {
    /** Leituras já pedidas, pelo endereço (`/store`, `/store/account`…). */
    __cmBootFetch?: Record<string, BootFetch>;
  }
}

/** A resposta que o boot.js já pediu para este endereço (uma vez só), ou null. */
export function takeBootFetch(path: string): Promise<Response> | null {
  const calls = typeof window === 'undefined' ? undefined : window.__cmBootFetch;
  const call = calls?.[path];
  if (!call) return null;
  delete calls![path];
  return Date.now() - call.at < BOOT_FETCH_MAX_AGE_MS ? call.res : null;
}

/** O que já tinha chegado quando o app montou, pelo endereço. */
const arrived = new Map<string, unknown>();

/** Gravou alguma coisa (entrou na conta, curtiu um post): o que foi pedido antes não vale mais. */
export function dropBootFetches() {
  if (typeof window !== 'undefined') window.__cmBootFetch = undefined;
  arrived.clear();
}

/**
 * Antes de o app montar: espera o cardápio que o boot.js pediu (se este aparelho não tem o da
 * última visita para mostrar) e leva junto o que mais já tiver chegado.
 */
export async function readBootAnswers(): Promise<void> {
  const calls = window.__cmBootFetch ?? {};
  const menu = Object.keys(calls).find((path) => /^\/store(\?|$)/.test(path));
  if (menu && !cachedMenu(menu)) await calls[menu]!.json;
  for (const [path, call] of Object.entries(calls)) {
    // Ainda não chegou: o app pede do jeito dele, sem esperar.
    const body = await Promise.race([call.json, null]);
    if (body) arrived.set(path, body);
  }
}

/** Resposta que chegou antes de o app montar: só para o estado inicial das telas. */
export const arrivedAnswer = <T>(path: string) => (arrived.get(path) as T | undefined) ?? null;

/** A primeira tela já montou: daqui em diante vale o que o servidor responder. */
export const forgetArrived = () => arrived.clear();

/**
 * O mesmo conteúdo de antes? Então fica o de antes: a resposta que chega igual à que já está na
 * tela não refaz a tela inteira.
 */
export const keepSame =
  <T>(next: T) =>
  (old: T): T =>
    old && JSON.stringify(old) === JSON.stringify(next) ? old : next;

/** Último cardápio aberto neste aparelho para este endereço (/store ou /store?mesa=…). */
export function cachedMenu<T>(path: string, now = Date.now()): T | null {
  try {
    const raw = localStorage.getItem(MENU_KEY + path);
    if (!raw) return null;
    const saved = JSON.parse(raw) as { at?: number; menu?: T };
    if (typeof saved.at !== 'number' || !saved.menu || now - saved.at > MENU_MAX_AGE_MS)
      return null;
    return saved.menu;
  } catch {
    return null;
  }
}

/** Guarda o cardápio que acabou de chegar (sem dado de cliente: é o mesmo para todo mundo). */
export function saveMenu(path: string, menu: unknown, now = Date.now()) {
  try {
    const raw = JSON.stringify({ at: now, menu });
    if (raw.length > MENU_MAX_CHARS) localStorage.removeItem(MENU_KEY + path);
    else localStorage.setItem(MENU_KEY + path, raw);
  } catch {
    /* sem espaço ou navegação privada: abre com o esqueleto */
  }
}

/** Apaga os cardápios guardados (loja fora do ar, limpeza de cache pelo painel). */
export function forgetMenus() {
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (k?.startsWith(MENU_KEY)) localStorage.removeItem(k);
    }
  } catch {
    /* sem localStorage */
  }
}

/** Tema da loja guardado (claro/escuro), para abrir já na cor certa; null = o do aparelho. */
export function storeTheme(): 'light' | 'dark' | null {
  try {
    const t = localStorage.getItem(THEME_KEY);
    return t === 'light' || t === 'dark' ? t : null;
  } catch {
    return null;
  }
}

export function rememberStoreTheme(theme: string | null | undefined) {
  try {
    if (theme === 'light' || theme === 'dark') localStorage.setItem(THEME_KEY, theme);
    else localStorage.removeItem(THEME_KEY);
  } catch {
    /* sem localStorage */
  }
}

/** Está no cardápio do cliente? (o mesmo teste do boot.js) */
export const isMenuPath = (pathname: string) => /^\/pedir(\/|$)/.test(pathname);
