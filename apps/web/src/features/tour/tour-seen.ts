/** Apresentação do primeiro acesso já vista neste aparelho (por usuário). Leve: fica fora do tour. */

const storageKey = (tenantId: string, userId: string) => `cm-tour:${tenantId}:${userId}`;

export function tourSeen(tenantId: string, userId: string) {
  try {
    return localStorage.getItem(storageKey(tenantId, userId)) === 'done';
  } catch {
    // Sem armazenamento não dá para lembrar: melhor não mostrar a cada recarga.
    return true;
  }
}

export function markTourSeen(tenantId: string, userId: string) {
  try {
    localStorage.setItem(storageKey(tenantId, userId), 'done');
  } catch {
    /* sem armazenamento */
  }
}
