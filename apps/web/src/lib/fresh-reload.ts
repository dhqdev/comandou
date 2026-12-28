import { APP_BUILD, fetchServerBuild } from './app-version';

/** Build para a qual este navegador já tentou trocar nesta aba (evita recarregar em loop). */
const TRIED_KEY = 'cm.freshReload';

function within<T>(p: Promise<T>, ms: number): Promise<T | undefined> {
  return Promise.race([p, new Promise<undefined>((r) => setTimeout(() => r(undefined), ms))]);
}

/**
 * Apaga o que o navegador guarda da versão do app: todos os caches do service worker (arquivos
 * pré-baixados) e o próprio service worker. Sessão, tema, carrinho e preferências ficam.
 */
export async function clearAppCaches(): Promise<void> {
  try {
    if (typeof caches !== 'undefined') {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    }
  } catch {
    /* navegador sem Cache Storage (ex.: aba anônima): nada a limpar */
  }
  await dropWorkers();
}

/** Solta o service worker: a próxima abertura vem do servidor, e o novo se registra do zero. */
async function dropWorkers(): Promise<void> {
  try {
    const regs = (await navigator.serviceWorker?.getRegistrations()) ?? [];
    // O service worker em espera assume antes de sair: sem isso, outra aba (ou o app instalado)
    // aberta seguraria o antigo e o novo voltaria a ficar esperando depois de recarregar.
    for (const r of regs) r.waiting?.postMessage({ type: 'SKIP_WAITING' });
    await Promise.all(regs.map((r) => r.unregister()));
  } catch {
    /* sem service worker */
  }
}

/**
 * Alguma coisa não abriu: apaga tudo que o navegador guarda do app e recarrega direto do servidor.
 * Se a limpeza travar, recarrega do mesmo jeito.
 */
export async function freshReload(): Promise<void> {
  await within(clearAppCaches(), 4000);
  window.location.reload();
}

/**
 * Saiu versão nova: a página volta direto do servidor. As fotos e os arquivos do app já guardados
 * ficam (o nome de cada um leva o resumo do conteúdo), então só desce o que mudou; o service
 * worker novo joga fora o que a versão dele não usa.
 */
export async function reloadToNewVersion(): Promise<void> {
  await within(dropWorkers(), 4000);
  window.location.reload();
}

/**
 * Ao abrir o app: se o servidor já entrega outra build, este navegador está rodando uma cópia
 * velha (o service worker antigo serviu o index.html). Troca de versão, uma vez só.
 */
export async function reloadIfStale(): Promise<boolean> {
  const build = await fetchServerBuild();
  if (!build || build === APP_BUILD) return false;
  if (!claimReload(build)) return false;
  await reloadToNewVersion();
  return true;
}

/**
 * Marca que esta aba vai trocar para `build`. Falso se já tentou (o servidor seguiu entregando a
 * cópia velha) ou se não há sessionStorage: sem a marca não dá para garantir que não entra em loop.
 */
export function claimReload(build: string): boolean {
  try {
    if (sessionStorage.getItem(TRIED_KEY) === build) return false;
    sessionStorage.setItem(TRIED_KEY, build);
    return true;
  } catch {
    return false;
  }
}
