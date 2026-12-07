/** Endereço do site (comandou.com) a partir do endereço de um restaurante (fumaca.comandou.com). */
export function siteOrigin(loc: Pick<Location, 'protocol' | 'host'> = window.location): string {
  const host = loc.host.split('.').slice(1).join('.') || loc.host;
  return `${loc.protocol}//${host}`;
}
