/**
 * Sem zoom no celular (pedido do David, 02/12: "não quero que o cliente consiga aproximar ou
 * expandir as telas, quero que elas fiquem fixas, se moldando para cada estilo de celular").
 *
 * - O viewport do index.html leva maximum-scale=1: o iPhone para de ampliar a tela sozinho ao
 *   tocar num campo (era o que "quebrava" a Sacola da Nova venda: a tela crescia e a folha
 *   ficava cortada dos lados).
 * - touch-action: pan-x pan-y (base.css) tira a pinça e o toque duplo no Chrome/Android.
 * - O Safari do iPhone ignora as duas para a pinça: o gesto dele (gesturestart) é cancelado aqui.
 */
let installed = false;

export function installNoZoom() {
  if (installed || typeof document === 'undefined') return;
  installed = true;
  const stop = (e: Event) => {
    // Mapa (Leaflet) e quem pede a pinça para si (galeria) tratam o gesto por conta própria.
    const t = e.target instanceof Element ? e.target : null;
    if (t?.closest('.leaflet-container, [data-pinch]')) return;
    e.preventDefault();
  };
  for (const name of ['gesturestart', 'gesturechange', 'gestureend'])
    document.addEventListener(name, stop, { passive: false });
  // Pinça com dois dedos fora do mapa: o toque com dois dedos não amplia a página.
  document.addEventListener(
    'touchmove',
    (e) => {
      if (e.touches.length < 2 || !e.cancelable) return;
      const t = e.target instanceof Element ? e.target : null;
      if (t?.closest('.leaflet-container, [data-pinch]')) return;
      e.preventDefault();
    },
    { passive: false },
  );
}
