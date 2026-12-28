import type { PlanModule } from '@comandou/shared';
import type { WeightRules } from '@comandou/shared';
import {
  browserOnline,
  cachedRead,
  enqueue,
  hasUnsyncedId,
  markServerDown,
  markServerUp,
  needsInternet,
  newOpKey,
  offlineEnabled,
  offlineResult,
  OP_HEADER,
  pendingRead,
  reachable,
  resolveTempIds,
  savedSince,
  saveRead,
} from './offline';
import { dropBootFetches, takeBootFetch } from './menu-boot';
import { beginBusy, userAsked } from './busy-cursor';
import { friendlyText, messageForStatus, NETWORK_ERROR } from './friendly-error';
import { noteReadProblem } from './realtime-fresh';

/**
 * Cliente HTTP da API. A API é servida no MESMO domínio do restaurante sob /api
 * (sem CORS). O cookie de sessão é HttpOnly: o frontend nunca lê nem guarda o token.
 */
export const TENANT_SUSPENDED_EVENT = 'cm:tenant-suspended';

/** Resposta da API para restaurante suspenso pelo painel da plataforma. */
export const isSuspended = (body: unknown) =>
  (body as { code?: string } | undefined)?.code === 'tenant_suspended';

/** Restaurante que foi para outro servidor: o endereço novo vem na resposta (410). */
export const TENANT_MOVED_EVENT = 'cm:tenant-moved';
export const movedTo = (body: unknown): string | null => {
  const b = body as { code?: string; movedTo?: string | null } | undefined;
  return b?.code === 'tenant_moved' ? (b.movedTo ?? '') : null;
};

/** Leva para o mesmo caminho no endereço novo (só se for outro endereço, para não dar volta). */
export function followMove(url: string): boolean {
  try {
    const to = new URL(url);
    if (!/^https?:$/.test(to.protocol) || to.host === window.location.host) return false;
    const { pathname, search, hash } = window.location;
    window.location.replace(`${to.origin}${pathname}${search}${hash}`);
    return true;
  } catch {
    return false;
  }
}

/**
 * Resposta 401 fora do login: a sessão pode ter acabado (expirou, foi desligada pelo dono). O app
 * da equipe confere em /auth/me e, se acabou mesmo, volta para o login em vez de seguir dando erro
 * em toda tela.
 */
export const SESSION_CHECK_EVENT = 'cm:session-check';

/** Gravação recusada porque o restaurante está bloqueado pela cobrança. */
export const BILLING_BLOCKED_EVENT = 'cm:billing-blocked';

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public body?: unknown,
  ) {
    super(message);
  }
}

/** Leituras que começaram neste instante e ainda não responderam. */
const starting = new Map<string, Promise<unknown>>();

const copyOf = <T>(x: T): T =>
  typeof structuredClone === 'function' ? structuredClone(x) : (JSON.parse(JSON.stringify(x)) as T);

/**
 * Chama a API. Várias peças da mesma tela que pedem a mesma leitura no mesmo instante (ao abrir, ou
 * todas ouvindo o mesmo aviso) fazem um pedido só; cada uma recebe a sua cópia. Vale só para o que
 * começa junto: quem pede depois (de salvar, de outro aviso) sempre vai ao servidor.
 */
export function api<T>(path: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  if (init) return request<T>(path, init);
  const same = starting.get(path) as Promise<T> | undefined;
  if (same) return same.then((body) => (body === undefined ? body : copyOf(body)));
  const mine = request<T>(path);
  starting.set(path, mine);
  const done = () => {
    if (starting.get(path) === mine) starting.delete(path);
  };
  mine.then(done, done);
  setTimeout(done, 0);
  return mine;
}

async function request<T>(
  rawPath: string,
  init: RequestInit & { json?: unknown } = {},
): Promise<T> {
  const { json: rawJson, headers, ...rest } = init;
  const method = (rest.method ?? 'GET').toUpperCase();
  const reading = method === 'GET' || method === 'HEAD';
  // Modo offline (lib/offline.ts): leitura guardada sem internet; gravação vai para a fila.
  const offline = offlineEnabled();
  // Registro criado sem internet que já subiu: usa o id de verdade.
  const path = offline ? resolveTempIds(rawPath) : rawPath;
  const json =
    offline && rawJson !== undefined && JSON.stringify(rawJson).includes('offline-')
      ? (JSON.parse(resolveTempIds(JSON.stringify(rawJson))) as unknown)
      : rawJson;
  const queueable =
    offline &&
    !reading &&
    needsInternet(method, path, json === undefined ? rest.body : undefined, json) === null;
  const opKey = queueable ? (headerOf(headers, OP_HEADER) ?? newOpKey()) : undefined;

  const whenOffline = async (): Promise<T> => {
    // A tela ficou sem a resposta de agora: ao reconectar, ela recarrega.
    if (reading && !rest.signal?.aborted) noteReadProblem();
    if (offline && reading) {
      const hit = await cachedRead<T>(path);
      if (hit) return hit.body;
    }
    if (queueable) {
      const op = await enqueue(method, path, json, plainHeaders(headers ?? {}), opKey!);
      return offlineResult(op) as T;
    }
    const why =
      offline && !reading
        ? needsInternet(method, path, json === undefined ? rest.body : undefined, json)
        : null;
    throw new ApiError(0, why ? `Sem conexão. ${why}` : NETWORK_ERROR);
  };

  // Registro que só existe neste aparelho: o servidor ainda não o conhece.
  if (offline && hasUnsyncedId(path)) {
    if (reading) {
      const local = pendingRead(path);
      if (local) return local.body as T;
    } else if (queueable) return whenOffline();
  }

  // Sem rede nenhuma: nem tenta (o fetch demoraria a falhar).
  if (offline && !browserOnline()) return whenOffline();
  // Rede ligada mas o servidor não respondeu há pouco: usa o que está no aparelho enquanto o
  // teste leve (offline.ts › ping) não vê o servidor de volta. Leitura sem nada guardado tenta.
  if (offline && !reachable()) {
    if (queueable) return whenOffline();
    if (reading) {
      const hit = await cachedRead<T>(path);
      if (hit) {
        noteReadProblem();
        return hit.body;
      }
    }
  }

  // Cardápio do cliente: o boot.js já pediu esta mesma leitura enquanto o app baixava.
  if (!reading) dropBootFetches();
  const pending =
    (reading && !init.signal && takeBootFetch(path)) ||
    fetch(`/api/v1${path}`, {
      credentials: 'same-origin',
      ...rest,
      method,
      headers: {
        Accept: 'application/json',
        ...(json !== undefined ? { 'Content-Type': 'application/json' } : {}),
        // Exigido pela API em métodos que alteram estado (proteção CSRF).
        ...(!reading ? { 'X-Comandou-Request': '1' } : {}),
        // Se a resposta se perder e a gravação for para a fila, o reenvio não duplica.
        ...(opKey ? { [OP_HEADER]: opKey } : {}),
        ...headers,
      },
      body: json !== undefined ? JSON.stringify(json) : rest.body,
    });

  // Leitura que demora demais (Wi-Fi sem internet): mostra o que está guardado e deixa a
  // resposta chegar por trás (ela atualiza o guardado). Gravação sempre espera o servidor.
  if (offline && method === 'GET') {
    const late = slowRead(pending, path);
    const quick = await late.cached;
    if (quick) {
      noteReadProblem();
      return quick.body as T;
    }
  }

  // Rodinha no cursor: gravação sempre; leitura só quando a pessoa acabou de pedir.
  const endBusy = !reading || userAsked() ? beginBusy() : null;
  let res: Response;
  try {
    res = await pending;
  } catch {
    endBusy?.();
    // Cancelada pela própria tela (trocou de página) não é falta de conexão.
    if (offline && !rest.signal?.aborted) markServerDown();
    return whenOffline();
  }
  if (offline && res.status < 502) markServerUp();
  if (res.status === 204) {
    endBusy?.();
    return undefined as T;
  }
  const body = await res.json().catch(() => undefined);
  endBusy?.();
  if (!res.ok) {
    // Servidor fora do ar (gateway) também conta como sem conexão para a fila.
    if (offline && (res.status === 502 || res.status === 503 || res.status === 504)) {
      markServerDown();
      return whenOffline();
    }
    // Servidor com problema ou limite de pedidos: vale tentar de novo quando a conexão voltar.
    if (reading && (res.status >= 500 || res.status === 429)) noteReadProblem();
    const msg = errorMessage(body, res.status);
    // Restaurante suspenso no meio do uso: o app troca para a tela de aviso.
    if (isSuspended(body)) window.dispatchEvent(new Event(TENANT_SUSPENDED_EVENT));
    // Mudou de servidor: o site antigo leva cada página para o mesmo lugar no endereço novo.
    const moved = movedTo(body);
    if (moved !== null && !followMove(moved))
      window.dispatchEvent(new CustomEvent(TENANT_MOVED_EVENT, { detail: moved }));
    if (res.status === 401 && !path.startsWith('/auth/'))
      window.dispatchEvent(new Event(SESSION_CHECK_EVENT));
    if ((body as { code?: string } | undefined)?.code === 'billing_blocked')
      window.dispatchEvent(new Event(BILLING_BLOCKED_EVENT));
    throw new ApiError(res.status, msg, body);
  }
  if (offline && method === 'GET') void saveRead(path, body);
  return body as T;
}

/**
 * Mensagem para a pessoa. Erro de validação ("Dados inválidos") com um motivo só mostra o motivo
 * ("Essa senha é fácil de adivinhar"), que diz o que mudar.
 */
export function errorMessage(body: unknown, status: number): string {
  const b = body as { message?: unknown; issues?: { message?: unknown }[] } | undefined;
  const reasons = Array.isArray(b?.issues) ? [...new Set(b.issues.map((i) => i?.message))] : [];
  const issue = reasons.length === 1 ? reasons[0] : null;
  if (b?.message === 'Dados inválidos' && typeof issue === 'string' && issue) return issue;
  // Sem mensagem (servidor fora, página de erro do proxy) ou mensagem técnica: frase clara.
  const text = typeof b?.message === 'string' ? b.message.trim() : '';
  return text && friendlyText(text) === text ? text : messageForStatus(status);
}

/** Tempo de espera de uma leitura com o modo offline ligado antes de usar o que está guardado. */
const READ_TIMEOUT = 8_000;

/**
 * Se a leitura passar de READ_TIMEOUT e houver cópia guardada, `cached` traz a cópia; senão
 * (respondeu antes, ou não há cópia) traz null e quem chamou espera a resposta normal. A resposta
 * atrasada continua: quando chega, vai para o guardado.
 */
function slowRead(request: Promise<Response>, path: string) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const done = request.then(
    () => null,
    () => null,
  );
  const timedOut = new Promise<{ body: unknown } | null>((resolve) => {
    timer = setTimeout(() => resolve(cachedRead(path)), READ_TIMEOUT);
  });
  const cached = Promise.race([done, timedOut]).then((r) => {
    clearTimeout(timer);
    if (r)
      // A tela já recebeu o guardado: quando (e se) a resposta chegar, atualiza o guardado.
      void request
        .then(async (res) => {
          if (res.ok) void saveRead(path, await res.json());
        })
        .catch(() => undefined);
    return r;
  });
  return { cached };
}

/**
 * Telas principais guardadas logo depois de entrar, para abrirem sem internet mesmo que ninguém
 * as tenha aberto antes neste aparelho. Mesmo caminho que as telas pedem (a chave do que fica
 * guardado é o caminho). Quem não tem permissão recebe 403 e segue.
 */
const WARM_PATHS = [
  // PDV, salão, garçom e cozinha.
  '/tables',
  '/tabs',
  '/tabs?status=open',
  '/orders?active=true&limit=300',
  '/store/settings',
  '/kitchen/config',
  // Cardápio (lista e cadastro de item).
  '/categories',
  '/products',
  '/option-groups',
  '/product-option-groups',
  '/menus',
  '/sectors',
  '/item-families',
  '/stock/items',
  '/stock/recipes',
  '/fiscal/rules',
];
const WARM_KEY = 'cm:offline-warm';
const WARM_EVERY = 30 * 60_000;

export async function warmOfflineCache(userId: string): Promise<void> {
  if (!offlineEnabled() || !browserOnline()) return;
  try {
    const last = JSON.parse(sessionStorage.getItem(WARM_KEY) ?? 'null') as {
      u: string;
      at: number;
    } | null;
    if (last?.u === userId && Date.now() - last.at < WARM_EVERY) return;
    sessionStorage.setItem(WARM_KEY, JSON.stringify({ u: userId, at: Date.now() }));
  } catch {
    /* sem sessionStorage: aquece igual */
  }
  for (const p of WARM_PATHS) {
    if (!reachable()) return;
    // A tela aberta acabou de trazer esta lista: já está guardada.
    if (savedSince(p, Date.now() - WARM_EVERY)) continue;
    await api(p).catch(() => undefined);
  }
  try {
    sessionStorage.setItem(WARM_KEY, JSON.stringify({ u: userId, at: Date.now(), done: true }));
  } catch {
    /* sem sessionStorage */
  }
}

function headerOf(h: HeadersInit | undefined, name: string): string | undefined {
  if (!h) return undefined;
  const lower = name.toLowerCase();
  for (const [k, v] of Object.entries(plainHeaders(h))) if (k.toLowerCase() === lower) return v;
  return undefined;
}

function plainHeaders(h: HeadersInit): Record<string, string> {
  if (h instanceof Headers) return Object.fromEntries(h.entries());
  if (Array.isArray(h)) return Object.fromEntries(h);
  return { ...(h as Record<string, string>) };
}

export interface Me {
  user: {
    id: string;
    name: string;
    email: string;
    role: string;
    roleLabel: string;
    /** Última troca da foto do perfil (Conta › Meus dados); null = sem foto, mostra as iniciais. */
    photoAt?: string | null;
  };
  permissions: string[];
  tenant: { id: string; slug: string; name: string };
  /** Sessão aberta pelo suporte da plataforma. */
  support?: { adminName: string; adminHost?: string } | null;
  /** Visitante da demonstração ("Ver o sistema" do site): faixa no topo e gravações travadas. */
  visitor?: boolean;
  /** Partes do sistema fora da assinatura (Super Admin › Preço): telas e menu somem. */
  modulesOff?: PlanModule[];
}

export interface Category {
  id: string;
  name: string;
  position: number;
  active: boolean;
  imageId?: string | null;
  /** Emoji da categoria (aparece quando não há foto). */
  icon?: string | null;
  /** Cozinha (KDS) dos itens da categoria. */
  sectorId?: string | null;
}

/** Quanto dá para vender de um item com o estoque de hoje, pela ficha técnica (GET /stock/availability). */
export interface ProductAvailability {
  productId: string;
  /** Algum insumo não dá para mais uma unidade: o item não vende. */
  out: boolean;
  /** Unidades que ainda dá para vender; null = sem limite (por peso ou negativo liberado). */
  portions: number | null;
  /** Ficha de um insumo só, 1 por venda (controle simples): a quantidade se digita no cardápio. */
  direct: boolean;
  missing: string[];
  lines: {
    stockItemId: string;
    name: string;
    unit: string;
    need: string;
    have: string;
    short: boolean;
  }[];
}

export interface Product {
  id: string;
  categoryId: string;
  name: string;
  description: string | null;
  price: string;
  active: boolean;
  soldOut: boolean;
  sectorId: string | null;
  imageId?: string | null;
  /** Destaque e selo no cardápio online. */
  featured?: boolean;
  badge?: string | null;
  /** Dados fiscais da NFC-e; vazio usa o padrão de Ajustes > Nota fiscal. */
  ncm?: string | null;
  cfop?: string | null;
  fiscalCode?: string | null;
  fiscalOrigin?: number | null;
  fiscalUnit?: string | null;
  /** Padrão fiscal próprio do item (senão o do NCM ou o padrão da empresa) e CEST. */
  fiscalRuleId?: string | null;
  cest?: string | null;
  /** Código interno (IT-000001), família, custo informado e código de barras. */
  code?: string | null;
  familyId?: string | null;
  cost?: string | null;
  soldByWeight?: boolean;
  /** Tara em kg ("0.020"). */
  weightTare?: string;
  /** Escolha do peso no cardápio online (tamanhos, faixa, passo e dica); null = padrão. */
  weightRules?: WeightRules | null;
  /** Encomenda: horas de antecedência no cardápio online (null = sai na hora). */
  minNoticeHours?: number | null;
  barcode?: string | null;
  barcodeType?: 'fixed' | 'weight' | 'value';
  position?: number;
}
