import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useEffect, useRef } from 'react';

/**
 * Mapa da conversa de criar (0.286, pedido do David: "durante o processo de criação apareça o
 * mapa na tela dizendo aonde é o restaurante"). O pino cai no ponto achado pelo CEP e pelo número;
 * a pessoa arrasta ou toca no mapa para acertar. Carregado só quando aparece (Leaflet é pesado).
 */
const pin = L.divIcon({
  className: 'stc-pin',
  html: '<span class="stc-pin__drop"><span class="stc-pin__head"></span></span><span class="stc-pin__ring"></span>',
  iconSize: [36, 44],
  iconAnchor: [18, 42],
});

export default function PlaceMap({
  point,
  zoom,
  onMove,
}: {
  point: { lat: number; lng: number };
  zoom: number;
  onMove(lat: number, lng: number): void;
}) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const marker = useRef<L.Marker | null>(null);
  const cb = useRef(onMove);
  cb.current = onMove;

  useEffect(() => {
    if (!el.current) return;
    if (!map.current) {
      const m = L.map(el.current, {
        zoomControl: false,
        attributionControl: true,
        scrollWheelZoom: false,
      });
      m.attributionControl.setPrefix(false);
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; OpenStreetMap',
      }).addTo(m);
      L.control.zoom({ position: 'bottomright' }).addTo(m);
      const round = (v: number) => Math.round(v * 1e6) / 1e6;
      marker.current = L.marker([point.lat, point.lng], { icon: pin, draggable: true }).addTo(m);
      marker.current.on('dragend', () => {
        const ll = marker.current!.getLatLng();
        cb.current(round(ll.lat), round(ll.lng));
      });
      m.on('click', (e: L.LeafletMouseEvent) => {
        marker.current?.setLatLng(e.latlng);
        cb.current(round(e.latlng.lat), round(e.latlng.lng));
      });
      m.setView([point.lat, point.lng], zoom);
      map.current = m;
    } else {
      marker.current?.setLatLng([point.lat, point.lng]);
      map.current.panTo([point.lat, point.lng]);
    }
  }, [point.lat, point.lng, zoom]);

  useEffect(
    () => () => {
      map.current?.remove();
      map.current = null;
    },
    [],
  );

  return <div ref={el} className="stc-map__canvas" role="application" aria-label="Mapa" />;
}
