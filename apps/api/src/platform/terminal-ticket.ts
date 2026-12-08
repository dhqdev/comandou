import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/** O ticket do terminal vale só este tempo depois do código do autenticador. */
export const TERMINAL_TICKET_MS = 60_000;

const keyOf = (secret: string) =>
  createHash('sha256').update(`comandou:terminal-ticket:${secret}`).digest();
const sessionHash = (token: string) => createHash('sha256').update(token).digest('base64url');

/**
 * Ticket do terminal da VM (0.358): assinado com a INTEGRATIONS_KEY, preso ao Super Admin e à
 * sessão (cookie) que confirmou o código do autenticador, com prazo de 60 s e uso único (o
 * `nonce` não volta a valer nesta réplica). Sozinho não abre nada: o WebSocket confere também o
 * cookie do painel.
 */
export function signTerminalTicket(secret: string, adminId: string, sessionToken: string) {
  const body = Buffer.from(
    JSON.stringify({
      a: adminId,
      s: sessionHash(sessionToken),
      e: Date.now() + TERMINAL_TICKET_MS,
      n: randomBytes(12).toString('base64url'),
    }),
  ).toString('base64url');
  const sig = createHmac('sha256', keyOf(secret)).update(body).digest('base64url');
  return `${body}.${sig}`;
}

const used = new Map<string, number>();

export function verifyTerminalTicket(
  secret: string,
  ticket: unknown,
  adminId: string,
  sessionToken: string,
  now = Date.now(),
): boolean {
  if (typeof ticket !== 'string' || ticket.length > 400) return false;
  const [body, sig] = ticket.split('.');
  if (!body || !sig) return false;
  const want = createHmac('sha256', keyOf(secret)).update(body).digest();
  const got = Buffer.from(sig, 'base64url');
  if (got.length !== want.length || !timingSafeEqual(got, want)) return false;
  let p: { a?: string; s?: string; e?: number; n?: string };
  try {
    p = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as typeof p;
  } catch {
    return false;
  }
  if (p.a !== adminId || p.s !== sessionHash(sessionToken) || !p.e || p.e < now || !p.n)
    return false;
  for (const [n, exp] of used) if (exp < now) used.delete(n);
  if (used.has(p.n)) return false;
  used.set(p.n, p.e);
  return true;
}
