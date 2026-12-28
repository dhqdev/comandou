import { lazyPage } from '../lib/lazy-page';

const load = () => import('../pages/public/StoreApp');

/** Cardápio do cliente (/pedir): arquivo à parte, sem nada do sistema da equipe. */
export const StoreApp = lazyPage(load, (m) => m.StoreApp);

/**
 * Antes de montar o app no cardápio (main.tsx): o arquivo da loja e o que o boot.js pediu para a
 * primeira tela. O esqueleto do index.html (no celular, a primeira tela de src/boot) já está à
 * vista; sem esta espera o app desenhava por cima um esqueleto igual, depois outro, e só então a
 * loja. Falhou alguma coisa: monta assim mesmo, e a tela trata a falta.
 */
export async function storeReady(): Promise<void> {
  await StoreApp.preload();
  await (await load()).prepareStore();
}
