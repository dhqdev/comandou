/** Primeiros passos já vistos neste aparelho (por usuário). Leve: fica fora da conversa. */

const key = (tenantId: string, userId: string) => `cm-tour:inicio:${tenantId}:${userId}`;

export function onboardingSeen(tenantId: string, userId: string) {
  try {
    return localStorage.getItem(key(tenantId, userId)) === 'done';
  } catch {
    return true;
  }
}
export function markOnboardingSeen(tenantId: string, userId: string) {
  try {
    localStorage.setItem(key(tenantId, userId), 'done');
  } catch {
    /* sem armazenamento */
  }
}
