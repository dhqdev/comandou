/**
 * Endereços que o service worker nunca responde com o index.html guardado: vão sempre ao servidor.
 *
 * O Workbox confere estas regras contra o caminho **com a busca** (`/experimente?tela=pdv`). O
 * index.html guardado veio do `location /` do Nginx, com `X-Frame-Options: DENY`; servido pelo
 * service worker dentro de uma moldura, o navegador recusa ("A conexão com comandou.com foi
 * recusada"). Até a 0.288.1 a regra do exemplo terminava em `(\/|$)` e não pegava o `?tela=`, então
 * quem já tinha visitado o site via a moldura do sistema de exemplo recusada.
 */
export const SW_NAVIGATE_DENYLIST: RegExp[] = [
  /^\/api\//,
  // Prévia da Loja online (/pedir?previa=1): moldura do próprio painel.
  /[?&]previa=1(&|$)/,
  // Sistema de exemplo do site (/experimente, /experimente?tela=pdv): moldura da página de vendas.
  /^\/experimente(\/|\?|$)/,
];

/** Igual ao `NavigationRoute` do Workbox: a regra vale para o caminho mais a busca. */
export function swServesFromServer(pathAndSearch: string): boolean {
  return SW_NAVIGATE_DENYLIST.some((r) => r.test(pathAndSearch));
}
