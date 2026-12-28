import { useEffect, useRef, useState } from 'react';
import { io, Socket } from 'socket.io-client';
import { lastReadProblem, needsReload } from './realtime-fresh';
import { emitRealtimeReady } from './realtime-ready';
import { inSandbox } from './sandbox';
import { checkCacheEpoch, wipeTenantCache } from './tenant-cache';

export { onRealtimeReady } from './realtime-ready';

/** Áreas sem evento próprio: qualquer gravação nelas avisa as outras telas abertas. */
export type LiveArea = 'finance' | 'customers' | 'team' | 'agenda' | 'community';

export type RealtimeEvent =
  | { type: 'data.changed'; area: LiveArea }
  | { type: 'order.changed'; orderId: string; status?: string }
  | { type: 'kitchen.changed'; orderId: string }
  | { type: 'kitchen.settings' }
  | { type: 'tab.changed'; tabId: string }
  // Mesa chamou o garçom pelo celular (ou o chamado foi atendido/cancelado).
  | {
      type: 'table.call';
      tableId: string;
      callId: string;
      status: 'open' | 'answered' | 'cancelled';
    }
  | { type: 'cash.changed'; sessionId: string }
  | { type: 'menu.changed' }
  | { type: 'channels.changed' }
  // Repasses e o que os pedidos dos aplicativos renderam foram lidos de novo.
  | { type: 'channels.finance' }
  // Avaliações dos aplicativos lidas de novo ou respondidas.
  | { type: 'channels.reviews' }
  | { type: 'ifood.sync'; menuId: string }
  | { type: 'store.changed' }
  | { type: 'stock.changed' }
  | { type: 'delivery.changed'; deliveryId: string }
  // Só para o entregador: a fila de pedidos prontos para pegar pode ter mudado.
  | { type: 'runs.changed' }
  | {
      type: 'delivery.location';
      deliveryId: string;
      lat: number;
      lng: number;
      heading: number | null;
      speed: number | null;
      at: string;
    }
  | { type: 'print.changed' }
  | { type: 'fiscal.changed'; documentId: string; orderId: string }
  | { type: 'reservation.changed'; reservationId: string }
  | { type: 'chat.message'; conversationId: string; messageId: string; authorId: string | null }
  | { type: 'chat.changed'; conversationId?: string }
  | { type: 'chat.read'; conversationId: string; userId: string }
  | { type: 'chat.typing'; conversationId: string; userId: string; name: string }
  | { type: 'chat.mural' }
  | { type: 'chat.notice' }
  | { type: 'support.message'; chatId: string; messageId: string; sender: string }
  | { type: 'support.read'; chatId: string; by: 'customer' | 'staff' }
  | { type: 'support.typing'; chatId: string; by: 'customer' | 'staff'; name?: string }
  | { type: 'help.message'; messageId: string; sender: string }
  | { type: 'help.read' }
  // O Super Admin limpou o cache do restaurante: apaga o que o aparelho guardou e recarrega.
  | { type: 'cache.clear'; at: string }
  // Caixa de conversas do WhatsApp (só ids; a tela busca pela API).
  | { type: 'wa.message'; chatId: string; messageId: string }
  | { type: 'wa.chat'; chatId: string };

type Listener = (e: RealtimeEvent) => void;
type StatusListener = (s: RealtimeStatus) => void;
export type RealtimeStatus = 'connecting' | 'live' | 'offline';

/**
 * Uma conexão por aba, compartilhada pelas telas. Eventos são só avisos de "algo mudou":
 * a tela sempre busca o estado oficial pela API. Ao (re)conectar, as telas recarregam se algo pode
 * ter mudado (`needsReload`), porque eventos perdidos durante a queda não são reenviados.
 */
let socket: Socket | null = null;
let status: RealtimeStatus = 'connecting';
const listeners = new Set<Listener>();
/** Recarga de cada tela e desde quando ela está montada (a carga dela começa nessa hora). */
const reconnectListeners = new Set<{ since: number; run: () => void }>();
/** Último sinal de vida do servidor (evento, `ready` ou o ping da conexão). */
let aliveAt = 0;
const statusListeners = new Set<StatusListener>();

function setStatus(s: RealtimeStatus) {
  status = s;
  statusListeners.forEach((l) => l(s));
}

function ensureSocket() {
  if (socket || typeof window === 'undefined') return;
  // Exemplo do site: sem servidor; os avisos vêm do servidor de mentira (emitLocal).
  if (inSandbox()) {
    if (status !== 'live') setStatus('live');
    return;
  }
  socket = io({ path: '/api/ws', transports: ['websocket', 'polling'], withCredentials: true });
  socket.on('ready', (r?: { cacheEpoch?: string | null; idleMs?: number | null }) => {
    if (checkCacheEpoch(r?.cacheEpoch)) return;
    setStatus('live');
    const now = Date.now();
    const known = aliveAt;
    aliveAt = now;
    for (const l of [...reconnectListeners]) {
      const since = Math.max(l.since, known);
      if (needsReload({ now, since, idleMs: r?.idleMs, problemAt: lastReadProblem() })) l.run();
    }
    emitRealtimeReady();
  });
  const alive = () => (aliveAt = Date.now());
  socket.io.on('ping', alive);
  socket.on('disconnect', () => setStatus('offline'));
  socket.on('connect_error', () => setStatus('offline'));
  socket.on('event', (e: RealtimeEvent) => {
    alive();
    if (e.type === 'cache.clear') return void wipeTenantCache(e.at);
    listeners.forEach((l) => l(e));
  });
}

/** Exemplo do site (src/sandbox): o servidor de mentira avisa as telas como o de verdade. */
export function emitLocal(e: RealtimeEvent) {
  listeners.forEach((l) => l(e));
}

export function closeRealtime() {
  socket?.close();
  socket = null;
  aliveAt = 0;
  setStatus('connecting');
}

/**
 * Assina eventos do restaurante. `onEvent` decide se recarrega; `reload` roda ao (re)conectar quando
 * algo pode ter mudado (lib/realtime-fresh.ts). A primeira carga é sempre da tela: nunca conte com o
 * `reload` para ela.
 */
export function useRealtime(onEvent: Listener, reload?: () => void) {
  const ev = useRef(onEvent);
  const rl = useRef(reload);
  ev.current = onEvent;
  rl.current = reload;
  useEffect(() => {
    ensureSocket();
    const l: Listener = (e) => ev.current(e);
    const r = { since: Date.now(), run: () => rl.current?.() };
    listeners.add(l);
    reconnectListeners.add(r);
    return () => {
      listeners.delete(l);
      reconnectListeners.delete(r);
    };
  }, []);
}

/**
 * Escuta os eventos; com `connect` false, sem abrir a conexão (só ouve se outra tela já abriu).
 */
export function useRealtimeEvents(onEvent: Listener, connect = true) {
  const ev = useRef(onEvent);
  ev.current = onEvent;
  useEffect(() => {
    if (connect) ensureSocket();
    const l: Listener = (e) => ev.current(e);
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  }, [connect]);
}

export function useRealtimeStatus(): RealtimeStatus {
  const [s, setS] = useState(status);
  useEffect(() => {
    ensureSocket();
    statusListeners.add(setS);
    setS(status);
    return () => {
      statusListeners.delete(setS);
    };
  }, []);
  return s;
}

/**
 * Tempo de ida e volta até o servidor pela própria conexão do tempo real, em milissegundos.
 * `null` = sem conexão ou sem resposta dentro do prazo.
 */
export function measureRtt(timeoutMs = 4000): Promise<number | null> {
  ensureSocket();
  const s = socket;
  if (!s?.connected) return Promise.resolve(null);
  const started = performance.now();
  return new Promise((resolve) => {
    s.timeout(timeoutMs).emit('rtt', (err: Error | null) =>
      resolve(err ? null : Math.round(performance.now() - started)),
    );
  });
}

/**
 * Escuta as telas que dependem de áreas sem evento próprio (Financeiro, Clientes, Equipe…):
 * recarrega quando alguém grava nelas ou quando chega um dos `also` (ex.: pedido pago muda o
 * financeiro). Várias mudanças seguidas viram uma recarga só, e a tela escondida não recarrega
 * até voltar a aparecer.
 */
export function useLiveData(
  areas: LiveArea[],
  reload: () => void,
  also: RealtimeEvent['type'][] = [],
  ms = 800,
) {
  const pending = useRef(false);
  const rl = useRef(reload);
  rl.current = reload;
  const run = useDebounced(() => {
    if (typeof document !== 'undefined' && document.hidden) pending.current = true;
    else rl.current();
  }, ms);
  const match = useRef<(e: RealtimeEvent) => boolean>(() => false);
  match.current = (e) =>
    (e.type === 'data.changed' && areas.includes(e.area)) || also.includes(e.type);
  useEffect(() => {
    const onVisible = () => {
      if (!document.hidden && pending.current) {
        pending.current = false;
        rl.current();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, []);
  useRealtime(
    (e) => {
      if (match.current(e)) run();
    },
    () => rl.current(),
  );
}

/** Agrupa vários eventos seguidos em uma única recarga. */
export function useDebounced(fn: () => void, ms = 250) {
  const t = useRef<ReturnType<typeof setTimeout> | null>(null);
  const f = useRef(fn);
  f.current = fn;
  useEffect(
    () => () => {
      if (t.current) clearTimeout(t.current);
    },
    [],
  );
  return () => {
    if (t.current) clearTimeout(t.current);
    t.current = setTimeout(() => f.current(), ms);
  };
}
