/**
 * Chave do envio do pedido, guardada no aparelho. O pedido pode chegar à loja e a resposta se
 * perder (internet caiu, a página recarregou): com a mesma chave o reenvio devolve o mesmo pedido.
 * Antes a chave ficava só na memória, e recarregar a página criava um segundo pedido igual.
 */
import { newIdempotencyKey } from '../../lib/idempotency';
import { newOrderToken } from './store';

const STORE_KEY = 'cm-order-attempt';
/** Depois disso é outro pedido, mesmo com a mesma sacola. */
const TTL_MS = 30 * 60_000;

export interface OrderAttempt {
  key: string;
  token: string;
}

function read(now: number): OrderAttempt | null {
  try {
    const a = JSON.parse(localStorage.getItem(STORE_KEY) ?? 'null') as
      (OrderAttempt & { at: number }) | null;
    if (!a?.key || !a.token || !(now - a.at < TTL_MS)) return null;
    return { key: a.key, token: a.token };
  } catch {
    return null;
  }
}

/** O envio em aberto neste aparelho, ou um novo. */
export function openAttempt(now = Date.now()): OrderAttempt {
  const open = read(now);
  if (open) return open;
  const fresh = { key: newIdempotencyKey(), token: newOrderToken() };
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify({ ...fresh, at: now }));
  } catch {
    /* sem armazenamento: a chave vale só nesta tela */
  }
  return fresh;
}

/** O pedido entrou, foi recusado por uma regra ou já é outro: o próximo envio usa chave nova. */
export function closeAttempt() {
  try {
    localStorage.removeItem(STORE_KEY);
  } catch {
    /* sem armazenamento */
  }
}
