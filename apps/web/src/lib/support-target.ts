/**
 * Destino depois de entrar (`?ir=`): só caminho do próprio app (começa com uma barra, sem
 * outra barra, sem "..", sem "\\" e sem endereço de fora). O resto vai para o início.
 */
export function supportTarget(raw: string | null): string {
  if (!raw || raw.length > 300) return '/';
  if (!/^\/(?![/\\])[\w\-./?=&%]*$/.test(raw) || raw.includes('..')) return '/';
  return raw;
}
