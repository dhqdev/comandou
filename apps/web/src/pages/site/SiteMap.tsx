import { useEffect, useRef, useState } from 'react';

/**
 * O mapa do "Endereço e horário" da página do restaurante: o ponto da loja (Loja online ›
 * Endereço) num mapa do OpenStreetMap, como o das Entregas. O Leaflet só baixa quando o mapa
 * chega perto da tela (a página abre leve). Rodinha do mouse não dá zoom (rolar a página passa
 * pelo mapa) e, no celular, o mapa não arrasta com um dedo; os botões + e − continuam.
 */
export function SiteMap({ lat, lng, label }: { lat: number; lng: number; label: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    if (typeof IntersectionObserver === 'undefined') return setNear(true);
    const io = new IntersectionObserver(
      (es) => {
        if (es.some((e) => e.isIntersecting)) {
          setNear(true);
          io.disconnect();
        }
      },
      { rootMargin: '400px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!near || !box.current) return;
    let map: { remove(): void } | null = null;
    let gone = false;
    void Promise.all([import('leaflet'), import('leaflet/dist/leaflet.css')]).then(([mod]) => {
      const L = mod.default;
      if (gone || !box.current) return;
      const touch = matchMedia('(pointer: coarse)').matches;
      const m = L.map(box.current, {
        scrollWheelZoom: false,
        dragging: !touch,
        attributionControl: true,
      }).setView([lat, lng], 16);
      m.attributionControl.setPrefix(false);
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; OpenStreetMap',
      }).addTo(m);
      L.marker([lat, lng], {
        icon: L.divIcon({
          className: 'rs-pin',
          html: '<span></span>',
          iconSize: [34, 34],
          iconAnchor: [17, 34],
        }),
        title: label,
        keyboard: false,
      }).addTo(m);
      map = m;
    });
    return () => {
      gone = true;
      map?.remove();
    };
  }, [near, lat, lng, label]);

  return <div ref={box} className="rs-map" role="img" aria-label={`Mapa com ${label}`} />;
}
