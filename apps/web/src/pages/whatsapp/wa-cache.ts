/**
 * O que a tela do WhatsApp já carregou nesta visita (0.383.1, pedido do David: "dá uma tremida
 * na tela ao entrar, como se estivesse juntando as partes"). Voltar para a tela mostra na hora a
 * última lista, conversa e situação conhecidas, no formato final, e a leitura nova da API troca por
 * cima sem a tela passar por esqueleto e vazio. Só na memória da aba, separado por pessoa.
 */
const MAX = 40;
let owner: string | null = null;
const store = new Map<string, unknown>();

function mine(user: string | null | undefined) {
  const u = user ?? '';
  if (owner !== u) {
    owner = u;
    store.clear();
  }
}

export function readWa<T>(user: string | null | undefined, key: string): T | undefined {
  mine(user);
  return store.get(key) as T | undefined;
}

export function keepWa<T>(user: string | null | undefined, key: string, value: T) {
  mine(user);
  store.delete(key);
  store.set(key, value);
  // As mais antigas saem primeiro (a ordem do Map é a de gravação).
  while (store.size > MAX) store.delete(store.keys().next().value as string);
}
