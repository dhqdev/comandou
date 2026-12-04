import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Check, LocateFixed, Lock, MapPin, Move, RotateCw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { api } from '../../lib/api';
import { brl } from '../../lib/money';
import type { DeliveryQuote, PinnedQuote } from './store';
import { haptic } from '../../lib/haptics';

const pinIcon = L.divIcon({
  className: 'addr-pin',
  html: '<span></span>',
  iconSize: [30, 30],
  iconAnchor: [15, 30],
});

/** Endereço que o mapa procura (a API completa cidade e UF com as da loja). */
export interface PinAddress {
  street: string;
  number: string;
  district: string;
  city?: string | null;
  state?: string | null;
  cep?: string | null;
}

/** Quanto o ponto achado diz do endereço (GET /store/locate). */
type Precision = 'house' | 'street' | 'district' | 'city' | 'store';
interface Located {
  lat: number;
  lng: number;
  label: string;
  precision: Precision;
}

const ZOOM: Record<Precision, number> = {
  house: 17,
  street: 17,
  district: 16,
  city: 14,
  store: 14,
};

/**
 * Confirma o endereço no mapa (OpenStreetMap) e calcula a taxa da área de entrega. A API procura
 * o endereço em etapas (a casa, a rua, o bairro, a cidade); o mapa sempre aparece e o ponto só
 * vale depois que o cliente confirma: toca em "É aqui", arrasta o pino ou toca no mapa. Achou só
 * a cidade (ou nada): o cliente tem de marcar a casa.
 */
export default function AddressPin({
  address,
  saved,
  onChange,
}: {
  /** Endereço digitado ou salvo (null enquanto falta rua, número ou bairro). */
  address: PinAddress | null;
  /** Ponto já salvo no endereço da conta. */
  saved?: { lat: number; lng: number } | null;
  onChange(v: PinnedQuote | null): void;
}) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const marker = useRef<L.Marker | null>(null);
  const [point, setPoint] = useState<{ lat: number; lng: number } | null>(saved ?? null);
  // Ponto que vale para a taxa: o salvo ou o que o cliente confirmou ou marcou.
  const [confirmed, setConfirmed] = useState(!!saved);
  const [precision, setPrecision] = useState<Precision | 'saved' | 'marked'>(
    saved ? 'saved' : 'house',
  );
  const [quote, setQuote] = useState<DeliveryQuote | null>(null);
  const [status, setStatus] = useState<'idle' | 'searching' | 'error'>('idle');
  /**
   * Endereço salvo cujo ponto ficou longe de onde o mapa acha a casa (0.313.3, David: "o endereço
   * já cadastrado está no lugar errado no mapa"). Ponto antigo de quando o endereço era outro, ou
   * confirmado só pela rua: o mapa avisa e um toque leva o pino para o endereço.
   */
  const [away, setAway] = useState<Away | null>(null);
  const [retry, setRetry] = useState(0);
  /**
   * Endereço já cadastrado (com o ponto salvo): o mapa fica parado no ponto e o pino não sai do
   * lugar com um toque sem querer (03/12, David: "que ele não consiga mudar com tanta
   * facilidade"). Para mudar, o cliente toca em "Ajustar o ponto".
   */
  const [locked, setLocked] = useState(!!saved);
  const lockedRef = useRef(locked);
  lockedRef.current = locked;
  const cb = useRef(onChange);
  cb.current = onChange;
  const district = address?.district.trim().slice(0, 80) ?? '';

  const params = address
    ? new URLSearchParams(
        Object.entries({
          street: address.street.trim(),
          number: address.number.trim(),
          district: address.district.trim(),
          city: address.city?.trim() ?? '',
          state: address.state?.trim() ?? '',
          cep: address.cep?.replace(/\D/g, '') ?? '',
        }).filter(([, v]) => v),
      ).toString()
    : '';

  // Procura o endereço (com uma pausa para não buscar a cada letra).
  useEffect(() => {
    if (saved) {
      setPoint(saved);
      setConfirmed(true);
      setPrecision('saved');
      setLocked(true);
      setAway(null);
      if (!params || trusted(saved)) return;
      // Confere o ponto salvo com o endereço escrito (sem mexer em nada se a busca falhar): o
      // mapa diz em que rua o ponto fica e onde acha a casa (0.314.1).
      let alive = true;
      const check = new URLSearchParams({
        lat: String(saved.lat),
        lng: String(saved.lng),
        street: address?.street.trim() ?? '',
      });
      void Promise.all([
        api<Located | null>(`/store/locate?${params}`).catch(() => null),
        api<{ street: string | null; same: boolean | null }>(`/store/locate/check?${check}`).catch(
          () => null,
        ),
      ]).then(([r, c]) => {
        if (!alive) return;
        const target = r && (r.precision === 'house' || r.precision === 'street') ? r : null;
        const otherStreet = c?.same === false;
        const farHouse = r?.precision === 'house' && metersBetween(saved, r) > FAR_M;
        if (!otherStreet && !farHouse) return;
        // Praticamente no mesmo lugar (a esquina pode cair na rua de lado): nada a fazer.
        if (target && metersBetween(saved, target) < NEAR_M) return;
        const a: Away = {
          target: target ? { lat: target.lat, lng: target.lng } : null,
          house: target?.precision === 'house',
          street: otherStreet ? (c?.street ?? null) : null,
          moved: false,
        };
        if (a.house && a.target) {
          // Achou a casa: o pino já vai para ela (vale ao fazer o pedido) e dá para voltar.
          setLocked(false);
          setPrecision('marked');
          setConfirmed(true);
          setPoint(a.target);
          setAway({ ...a, moved: true });
        } else setAway(a);
      });
      return () => {
        alive = false;
      };
    }
    setLocked(false);
    setQuote(null);
    cb.current(null);
    if (!params) {
      setPoint(null);
      setStatus('idle');
      return;
    }
    let alive = true;
    const t = setTimeout(async () => {
      setStatus('searching');
      try {
        const r = await api<Located | null>(`/store/locate?${params}`);
        if (!alive) return;
        setStatus(r ? 'idle' : 'error');
        setPoint(r ? { lat: r.lat, lng: r.lng } : null);
        setPrecision(r?.precision ?? 'store');
        // Endereço novo: o cliente confirma o pino antes de valer (a busca pode errar a casa).
        setConfirmed(false);
      } catch {
        if (alive) setStatus('error');
      }
    }, 700);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [params, saved?.lat, saved?.lng, retry]);

  // Calcula a taxa quando o ponto vale (achado ou marcado pelo cliente).
  useEffect(() => {
    if (!point || !confirmed) {
      setQuote(null);
      cb.current(null);
      return;
    }
    let alive = true;
    // O bairro vai junto: na taxa por bairro, a área com o nome dele vale mesmo com o pino um
    // pouco fora do desenho.
    api<DeliveryQuote>('/store/delivery-quote', {
      method: 'POST',
      json: { ...point, district: district || undefined },
    })
      .then((q) => {
        if (!alive) return;
        setQuote(q);
        cb.current({ ...point, quote: q });
      })
      .catch(() => alive && setStatus('error'));
    return () => {
      alive = false;
    };
  }, [point?.lat, point?.lng, confirmed, district]);

  // Mapa pequeno com o pino arrastável; tocar no mapa também move o pino.
  useEffect(() => {
    if (!point) {
      map.current?.remove();
      map.current = null;
      return;
    }
    if (!el.current) return;
    const zoom = precision === 'saved' || precision === 'marked' ? 17 : ZOOM[precision];
    if (!map.current) {
      const m = L.map(el.current, { zoomControl: false, attributionControl: true });
      m.attributionControl.setPrefix(false);
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; OpenStreetMap',
      }).addTo(m);
      const mark = (lat: number, lng: number) => {
        if (lockedRef.current) return;
        setPrecision('marked');
        setConfirmed(true);
        setPoint({ lat: round(lat), lng: round(lng) });
      };
      marker.current = L.marker([point.lat, point.lng], { icon: pinIcon, draggable: true }).addTo(
        m,
      );
      marker.current.on('dragend', () => {
        const ll = marker.current!.getLatLng();
        mark(ll.lat, ll.lng);
      });
      m.on('click', (e: L.LeafletMouseEvent) => mark(e.latlng.lat, e.latlng.lng));
      m.setView([point.lat, point.lng], zoom);
      map.current = m;
      // A folha abre animando: com o tamanho errado o Leaflet desenhava o mapa pela metade (cinza)
      // até um toque. Mudou o tamanho, o mapa se ajusta sozinho e volta para o ponto.
      if (typeof ResizeObserver === 'function') {
        const ro = new ResizeObserver(() => {
          m.invalidateSize();
          const at = marker.current?.getLatLng();
          if (at && lockedRef.current) m.setView(at, m.getZoom(), { animate: false });
        });
        ro.observe(el.current);
        m.on('unload', () => ro.disconnect());
      }
    } else {
      marker.current?.setLatLng([point.lat, point.lng]);
      if (precision === 'marked') map.current.panTo([point.lat, point.lng]);
      else map.current.setView([point.lat, point.lng], zoom);
    }
  }, [point, precision]);
  // Travado: sem arrastar o mapa nem o pino (a página rola por cima do mapa normalmente).
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    const handlers = [m.dragging, m.touchZoom, m.doubleClickZoom, m.scrollWheelZoom, m.boxZoom];
    for (const h of handlers) {
      if (!h) continue;
      if (locked) h.disable();
      else h.enable();
    }
    const d = marker.current?.dragging;
    if (d) {
      if (locked) d.disable();
      else d.enable();
    }
    el.current?.toggleAttribute('data-locked', locked);
  }, [locked, point]);
  useEffect(
    () => () => {
      map.current?.remove();
      map.current = null;
    },
    [],
  );

  function useMyLocation() {
    navigator.geolocation?.getCurrentPosition(
      (p) => {
        setPrecision('marked');
        setConfirmed(true);
        setStatus('idle');
        setPoint({ lat: round(p.coords.latitude), lng: round(p.coords.longitude) });
      },
      () => setStatus('error'),
      { enableHighAccuracy: true, timeout: 15_000 },
    );
  }

  const rough = !confirmed && !!point;
  // Só a casa achada confirma num toque: com a rua ou o bairro, o pino fica no meio da rua e
  // confirmar sem mexer gravava o ponto errado no endereço. Aí o cliente marca no mapa.
  const canConfirm = rough && precision === 'house';
  return (
    <div className="addr-map">
      {point && (
        <div
          ref={el}
          className="addr-map__map"
          data-rough={rough || undefined}
          aria-label="Mapa do endereço de entrega"
        />
      )}
      {status === 'searching' ? (
        <p className="form-hint">Procurando o endereço no mapa…</p>
      ) : rough ? (
        <p className="form-hint addr-map__ask" role="status">
          <MapPin size={14} />
          {precision === 'house'
            ? 'Confira no mapa: o pino está na sua casa? Se não, arraste até ela.'
            : precision === 'street'
              ? 'Achamos a rua. Toque no mapa ou arraste o pino até a sua casa.'
              : precision === 'district'
                ? 'Achamos o bairro, mas não a rua. Toque no mapa ou arraste o pino até a sua casa.'
                : 'Não achamos esse endereço no mapa. Toque no mapa ou arraste o pino até a sua casa.'}
        </p>
      ) : point ? (
        <p className="form-hint">
          <MapPin size={14} />
          {locked
            ? 'Entrega no ponto já cadastrado deste endereço.'
            : precision === 'saved'
              ? 'Arraste o pino até a sua porta ou toque no mapa.'
              : 'Pronto: a entrega vai para o ponto marcado. Arraste o pino se precisar.'}
        </p>
      ) : status === 'error' ? (
        <p className="form-hint">
          Não foi possível abrir o mapa agora.{' '}
          <button type="button" className="link" onClick={() => setRetry((n) => n + 1)}>
            <RotateCw size={13} /> Tentar de novo
          </button>{' '}
          ou use sua localização.
        </p>
      ) : (
        <p className="form-hint">Preencha rua, número e bairro para calcular a entrega.</p>
      )}
      {away && (
        <div className="addr-map__away" role="status">
          <MapPin size={15} aria-hidden />
          <span>
            {away.moved
              ? `O ponto salvo estava ${away.street ? `na ${away.street}` : 'longe da casa'}. Levamos o pino para o endereço: confira.`
              : `O ponto salvo está ${away.street ? `na ${away.street}` : 'longe deste endereço'}, não na rua do endereço. Marque a casa no mapa.`}
          </span>
          {away.moved ? (
            <button
              type="button"
              className="addr-map__away-undo"
              onClick={() => {
                if (!saved) return;
                trust(saved);
                setPoint(saved);
                setPrecision('saved');
                setConfirmed(true);
                setLocked(true);
                setAway(null);
              }}
            >
              Voltar ao ponto salvo
            </button>
          ) : (
            precision === 'saved' && (
              <button
                type="button"
                onClick={() => {
                  haptic('select');
                  setLocked(false);
                  // Na rua do endereço (ou onde está), sem valer até o cliente marcar a casa.
                  if (away.target) setPoint(away.target);
                  setPrecision('street');
                  setConfirmed(false);
                }}
              >
                Marcar no mapa
              </button>
            )
          )}
        </div>
      )}
      <div className="addr-map__actions">
        {canConfirm && status !== 'searching' && (
          <button
            type="button"
            className="addr-map__confirm"
            onClick={() => {
              setPrecision('marked');
              setConfirmed(true);
            }}
          >
            <Check size={16} /> É aqui, confirmar local
          </button>
        )}
        {locked ? (
          <button
            type="button"
            className="addr-map__unlock"
            onClick={() => {
              haptic('select');
              setLocked(false);
            }}
          >
            <Move size={16} /> Ajustar o ponto
          </button>
        ) : (
          <>
            {saved && (
              <button type="button" className="addr-map__unlock" onClick={() => setLocked(true)}>
                <Lock size={16} /> Pronto
              </button>
            )}
            <button type="button" className="addr-map__locate" onClick={useMyLocation}>
              <LocateFixed size={16} /> Usar minha localização
            </button>
          </>
        )}
      </div>
      {quote &&
        confirmed &&
        (quote.covered ? (
          <p className="addr-map__quote" data-ok>
            {quote.zone ? `${quote.zone.name}: ` : ''}
            entrega {Number(quote.fee) ? brl(quote.fee) : 'grátis'}
            {quote.etaMin && quote.etaMax ? ` · ${quote.etaMin}–${quote.etaMax} min` : ''}
            {quote.minOrder ? ` · pedido mínimo ${brl(quote.minOrder)}` : ''}
          </p>
        ) : (
          <p className="addr-map__quote">
            Ainda não entregamos neste ponto. Se o pino não está na sua casa, arraste até ela.
            {quote.areas?.length ? (
              <span className="addr-map__areas">
                Entregamos em: {quote.areas.join(', ')}. Se o seu bairro é um desses, confira o nome
                do bairro no endereço.
              </span>
            ) : null}
          </p>
        ))}
    </div>
  );
}

const round = (n: number) => Math.round(n * 1e6) / 1e6;

/** Distância a partir da qual o ponto salvo é tido como de outro lugar (uma quadra e pouco). */
const FAR_M = 250;
/** Mais perto que isso do ponto achado, o ponto salvo vale (na esquina a rua de lado aparece). */
const NEAR_M = 40;

/** Ponto salvo longe do endereço escrito (outra rua ou longe da casa achada). */
interface Away {
  /** Onde o mapa acha o endereço (a casa ou a rua). */
  target: { lat: number; lng: number } | null;
  house: boolean;
  /** Rua em que o ponto salvo está, quando é outra. */
  street: string | null;
  /** O pino já foi levado para a casa achada (dá para voltar). */
  moved: boolean;
}

/**
 * "Voltar ao ponto salvo": o cliente disse que o ponto está certo, e o aviso não volta para ele
 * neste celular.
 */
const TRUST_KEY = 'cm-pin-trust';
const pointKey = (p: { lat: number; lng: number }) => `${p.lat.toFixed(5)},${p.lng.toFixed(5)}`;
function trusted(p: { lat: number; lng: number }) {
  try {
    return (JSON.parse(localStorage.getItem(TRUST_KEY) ?? '[]') as string[]).includes(pointKey(p));
  } catch {
    return false;
  }
}
function trust(p: { lat: number; lng: number }) {
  try {
    const all = JSON.parse(localStorage.getItem(TRUST_KEY) ?? '[]') as string[];
    localStorage.setItem(TRUST_KEY, JSON.stringify([...all, pointKey(p)].slice(-20)));
  } catch {
    /* sem armazenamento: o aviso volta na próxima vez */
  }
}

/** Distância em metros entre dois pontos (haversine). */
export function metersBetween(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const R = 6371000;
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
