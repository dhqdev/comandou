/*
 * Versão deste app: vem do index.html que abriu a página (`<meta name="cm-build">`, posta pelo
 * vite.config.ts), não de dentro dos arquivos. Assim uma versão nova só troca o nome do arquivo que
 * mudou de verdade, e o aparelho aproveita o resto.
 */
const meta =
  typeof document === 'undefined'
    ? null
    : document.querySelector<HTMLMetaElement>('meta[name="cm-build"]');
/** Build deste app: comparada com a de /version.json para saber se saiu versão nova. */
export const APP_BUILD: string = meta?.content || 'dev';
/** Versão mostrada na tela: a tag publicada (com a correção, ex.: 0.108.5). */
export const APP_VERSION: string = meta?.dataset.version || 'dev';
/** Versão de Novidades (package.json da raiz, igual à última entrada de Novidades). */
export const APP_RELEASE: string = meta?.dataset.release || 'dev';

/**
 * Build que o servidor está entregando agora. /version.json não entra no cache do service worker
 * e o Nginx manda revalidar, então a resposta é sempre a do deploy atual. null = não deu para saber.
 */
export async function fetchServerBuild(): Promise<string | null> {
  try {
    const res = await fetch('/version.json', { cache: 'no-store' });
    if (!res.ok) return null;
    const body = (await res.json()) as { build?: unknown };
    return typeof body.build === 'string' ? body.build : null;
  } catch {
    return null;
  }
}
