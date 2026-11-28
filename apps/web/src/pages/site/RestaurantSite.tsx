import {
  ArrowRight,
  Bike,
  Clock,
  MapPin,
  MessageCircle,
  Navigation,
  ShoppingBag,
  Store,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Skeleton, StoreMark } from '../../design-system';
import { api, ApiError } from '../../lib/api';
import { maskPhone } from '../../lib/br-format';
import { brl } from '../../lib/money';
import { foodGlyph } from '../public/food-glyph';
import { SiteMap } from './SiteMap';
import './restaurant-site.css';

export interface SiteData {
  restaurant: {
    name: string;
    address: string | null;
    whatsapp: string | null;
    city: string | null;
    state: string | null;
    coverUrl: string | null;
    logoUrl: string | null;
    location?: { lat: number; lng: number } | null;
  };
  copy: {
    headline: string;
    tagline: string;
    sells?: string;
    about: string;
    highlights: { title: string; text: string }[];
    cta: string;
  };
  ordering: boolean;
  isOpen: boolean;
  acceptsDelivery: boolean;
  acceptsPickup: boolean;
  eta?: { min: number; max: number } | null;
  hours: { day: number; open: string; close: string }[];
  categories?: { id: string; name: string; items: number; imageUrl: string | null }[];
  products: {
    id: string;
    name: string;
    description: string | null;
    price: string;
    imageUrl: string | null;
  }[];
}

const DAYS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
const SCHEMA_DAYS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const;
const digits = (p: string) => p.replace(/\D/g, '');
const waLink = (p: string) => {
  const d = digits(p);
  return `https://wa.me/${d.length >= 12 ? d : `55${d}`}`;
};
/** (11) 98765-4321, também quando vem guardado com o 55 na frente. */
export const showPhone = (p: string) => {
  const d = digits(p);
  return maskPhone(d.length >= 12 && d.startsWith('55') ? d.slice(2) : d);
};
const mapsQuery = (r: SiteData['restaurant']) =>
  encodeURIComponent([r.address, r.city, r.state].filter(Boolean).join(', '));

/** "Entrega em 30–50 min e retirada no balcão" (ou só uma das duas). */
export function serveLine(delivery: boolean, pickup: boolean, eta: string | null) {
  const parts = [
    delivery && (eta ? `entrega em ${eta}` : 'entrega'),
    pickup && 'retirada no balcão',
  ].filter(Boolean) as string[];
  const line = parts.join(' e ');
  return line.charAt(0).toUpperCase() + line.slice(1);
}

/** Dia da semana agora em Brasília (0 = domingo), para marcar "hoje" no horário. */
function todayInBrazil(now = new Date()) {
  const wd = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Sao_Paulo',
    weekday: 'short',
  }).format(now);
  return Math.max(0, ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(wd));
}

/**
 * "Lanches, porções e bebidas": a linha do que a casa vende quando o texto guardado é de antes
 * dela (0.284) ou veio vazio. Categorias genéricas ("Outros", "Adicionais") ficam de fora.
 */
export function sellsFrom(categories: { name: string }[]): string {
  const vague = /^(outros?|diversos?|adicionais|extras?|promo\S*|destaques?|novidades?)$/i;
  const names = categories
    .map((c) => c.name.trim())
    .filter((n) => n && !vague.test(n))
    .slice(0, 5)
    .map((n, i) => (i === 0 ? n : n.charAt(0).toLowerCase() + n.slice(1)));
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} e ${names.at(-1)}`;
}

/** Dados da página para os buscadores (Google): restaurante, endereço, telefone e horário. */
function schemaOf(d: SiteData, sells: string) {
  const r = d.restaurant;
  return {
    '@context': 'https://schema.org',
    '@type': 'Restaurant',
    name: r.name,
    description: d.copy.tagline || d.copy.about || undefined,
    image:
      r.coverUrl || r.logoUrl
        ? new URL(r.coverUrl || r.logoUrl!, window.location.origin).href
        : undefined,
    url: `${window.location.origin}/site`,
    servesCuisine: sells || undefined,
    telephone: r.whatsapp ? `+${digits(waLink(r.whatsapp))}` : undefined,
    hasMenu: d.ordering ? `${window.location.origin}/pedir` : undefined,
    address:
      r.address || r.city
        ? {
            '@type': 'PostalAddress',
            streetAddress: r.address ?? undefined,
            addressLocality: r.city ?? undefined,
            addressRegion: r.state ?? undefined,
            addressCountry: 'BR',
          }
        : undefined,
    geo: r.location
      ? { '@type': 'GeoCoordinates', latitude: r.location.lat, longitude: r.location.lng }
      : undefined,
    openingHoursSpecification: d.hours.map((h) => ({
      '@type': 'OpeningHoursSpecification',
      dayOfWeek: SCHEMA_DAYS[h.day],
      opens: h.open,
      closes: h.close,
    })),
  };
}

/** Título, descrição e os dados para o Google na cabeça da página (some ao sair). */
function useHead(d: SiteData | null, sells: string) {
  useEffect(() => {
    if (!d) return;
    const { name } = d.restaurant;
    const head = d.copy.headline;
    // "Fumaça: peça direto com a gente" já tem o nome; senão, "Nome · título".
    document.title = !head ? name : head.includes(name) ? head : `${name} · ${head}`;
    const added: Element[] = [];
    let meta = document.querySelector<HTMLMetaElement>('meta[name="description"]');
    const before = meta?.content ?? null;
    if (!meta) {
      meta = document.createElement('meta');
      meta.name = 'description';
      document.head.append(meta);
      added.push(meta);
    }
    meta.content = (d.copy.tagline || sells || d.copy.about).slice(0, 160);
    const ld = document.createElement('script');
    ld.type = 'application/ld+json';
    ld.textContent = JSON.stringify(schemaOf(d, sells));
    document.head.append(ld);
    added.push(ld);
    return () => {
      added.forEach((e) => e.remove());
      if (before !== null && meta) meta.content = before;
    };
  }, [d, sells]);
}

/**
 * Página do restaurante (<endereço>/site): o site da casa que a IA escreve nos primeiros passos
 * (skill em apps/api/assets/ai/site/pagina-do-restaurante.md). Título, frase, o que vende,
 * destaques e "sobre" vêm dos textos guardados; logo, capa, contato, endereço com o mapa, horário,
 * categorias e itens vêm do cadastro da loja na hora. O botão leva ao cardápio online (/pedir).
 *
 * 0.284 (David: "mais profissional e bonito… clean! Coloque endereço, o que ele vende"): topo em
 * duas colunas com a capa ao lado (antes era a foto escura atrás do texto), a linha do que a casa
 * vende, as categorias com foto, o endereço com o mapa e o "Como chegar", o horário com o dia de
 * hoje marcado e, no celular, o botão de pedir preso embaixo.
 */
export function RestaurantSite() {
  const [data, setData] = useState<SiteData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<SiteData>('/store/site').then(setData, (e: ApiError) =>
      setError(e.status === 404 ? e.message : 'Não foi possível abrir a página agora.'),
    );
  }, []);

  const cats = data?.categories ?? [];
  const sells = (data?.copy.sells || sellsFrom(cats)).trim();
  useHead(data, sells);

  // Celular: o botão de pedir preso embaixo só aparece quando o do topo saiu da tela.
  const heroBtns = useRef<HTMLDivElement>(null);
  const [docked, setDocked] = useState(false);
  useEffect(() => {
    const el = heroBtns.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([e]) =>
      setDocked(!!e && !e.isIntersecting && e.boundingClientRect.top < 0),
    );
    io.observe(el);
    return () => io.disconnect();
  }, [data]);

  if (error)
    return (
      <main className="rs rs--empty">
        <StoreMark size={72} mood="sleep" />
        <p>{error}</p>
      </main>
    );
  if (!data) return <Skeleton variant="page" />;

  const { restaurant: r, copy: c } = data;
  const where = [r.city, r.state].filter(Boolean).join(' · ');
  const hasPlace = !!(r.address || where);
  const today = todayInBrazil();
  const itemsTotal = cats.reduce((n, x) => n + x.items, 0);
  const photos = data.products.filter((p) => p.imageUrl).slice(0, 3);
  const serve =
    data.acceptsDelivery && data.acceptsPickup
      ? 'Entrega e retirada'
      : data.acceptsDelivery
        ? 'Entrega'
        : data.acceptsPickup
          ? 'Retirada no balcão'
          : '';
  const eta = data.eta ? `${data.eta.min}–${data.eta.max} min` : null;
  const byDay = DAYS.map((label, day) => ({
    day,
    label,
    slots: data.hours.filter((h) => h.day === day).map((h) => `${h.open}–${h.close}`),
  }));
  const week = [...byDay.slice(1), byDay[0]!];
  const order = (size: 'lg' | 'md' = 'lg', className = '') =>
    data.ordering && (
      <a
        className={`cm-btn cm-btn--primary ${size === 'lg' ? 'cm-btn--lg' : ''} ${className}`}
        href="/pedir"
      >
        <ShoppingBag size={18} aria-hidden /> {c.cta}
      </a>
    );
  const whats = r.whatsapp && (
    <a
      className="cm-btn cm-btn--secondary cm-btn--lg"
      href={waLink(r.whatsapp)}
      target="_blank"
      rel="noreferrer"
    >
      <MessageCircle size={18} aria-hidden /> WhatsApp
    </a>
  );

  return (
    <main
      className="rs"
      data-ordering={data.ordering || undefined}
      data-dock={(data.ordering && docked) || undefined}
    >
      <header className="rs-top">
        <div className="rs-top__in">
          <a className="rs-brand" href="#topo">
            {r.logoUrl ? (
              <img src={r.logoUrl} alt="" />
            ) : (
              <span className="rs-brand__mark" aria-hidden>
                {r.name.trim().charAt(0).toUpperCase()}
              </span>
            )}
            <strong>{r.name}</strong>
          </a>
          <nav className="rs-nav" aria-label="Seções">
            {(cats.length > 0 || data.products.length > 0) && <a href="#cardapio">Cardápio</a>}
            {c.about && <a href="#sobre">Sobre</a>}
            {(hasPlace || data.hours.length > 0) && <a href="#onde">Endereço e horário</a>}
          </nav>
          {data.ordering ? (
            <a className="cm-btn cm-btn--primary rs-top__cta" href="/pedir">
              Pedir
            </a>
          ) : (
            r.whatsapp && (
              <a
                className="cm-btn cm-btn--secondary rs-top__cta"
                href={waLink(r.whatsapp)}
                target="_blank"
                rel="noreferrer"
              >
                WhatsApp
              </a>
            )
          )}
        </div>
      </header>

      <section className="rs-hero" id="topo">
        <div className="rs-hero__in" data-media={r.coverUrl || photos.length ? true : undefined}>
          <div className="rs-hero__text">
            {data.ordering && (
              <ul className="rs-status" aria-label="Funcionamento">
                <li data-open={data.isOpen || undefined}>
                  <i aria-hidden /> {data.isOpen ? 'Aberto agora' : 'Fechado agora'}
                </li>
                {serve && <li>{serve}</li>}
                {eta && data.acceptsDelivery && (
                  <li>
                    <Clock size={14} aria-hidden /> {eta}
                  </li>
                )}
              </ul>
            )}
            <h1>{c.headline}</h1>
            {c.tagline && <p className="rs-hero__tag">{c.tagline}</p>}
            {sells && (
              <p className="rs-sells">
                <span className="rs-muted">O que tem aqui:</span> {sells}
              </p>
            )}
            <div className="rs-hero__btns" ref={heroBtns}>
              {order()}
              {whats}
            </div>
            {hasPlace && (
              <a className="rs-hero__place" href="#onde">
                <MapPin size={16} aria-hidden />
                <span>{r.address ?? where}</span>
              </a>
            )}
          </div>
          {r.coverUrl ? (
            <figure className="rs-hero__media">
              <img src={r.coverUrl} alt={`Foto de ${r.name}`} />
            </figure>
          ) : (
            photos.length > 0 && (
              <figure className="rs-hero__media rs-hero__mosaic" data-n={photos.length}>
                {photos.map((p) => (
                  <img key={p.id} src={`${p.imageUrl}?w=640`} alt={p.name} />
                ))}
              </figure>
            )
          )}
        </div>
      </section>

      {(cats.length > 0 || data.products.length > 0) && (
        <section className="rs-sec" id="cardapio">
          <div className="rs-sec__head">
            <div>
              <h2>O que vendemos</h2>
              {itemsTotal > 0 && (
                <p className="rs-muted">
                  {itemsTotal} {itemsTotal === 1 ? 'item' : 'itens'} no cardápio
                  {cats.length > 1 ? `, em ${cats.length} categorias` : ''}
                </p>
              )}
            </div>
            {data.ordering && (
              <a className="rs-more" href="/pedir">
                Ver o cardápio completo <ArrowRight size={16} aria-hidden />
              </a>
            )}
          </div>
          {cats.length > 0 && (
            <ul className="rs-cats">
              {cats.map((x) => (
                <li key={x.id}>
                  <a href={data.ordering ? '/pedir' : undefined}>
                    <span className="rs-cats__ph" aria-hidden>
                      {x.imageUrl ? (
                        <img src={`${x.imageUrl}?w=320`} alt="" loading="lazy" />
                      ) : (
                        (foodGlyph(x.name) ?? x.name.charAt(0).toUpperCase())
                      )}
                    </span>
                    <strong>{x.name}</strong>
                    <small>
                      {x.items} {x.items === 1 ? 'item' : 'itens'}
                    </small>
                  </a>
                </li>
              ))}
            </ul>
          )}
          {data.products.length > 0 && (
            <ul className="rs-products">
              {data.products.map((p) => (
                <li key={p.id}>
                  <a href={data.ordering ? `/pedir/produto/${p.id}` : undefined}>
                    <span className="rs-products__ph">
                      {p.imageUrl ? (
                        <img src={`${p.imageUrl}?w=640`} alt="" loading="lazy" />
                      ) : (
                        <span aria-hidden>{foodGlyph(p.name) ?? '🍽️'}</span>
                      )}
                    </span>
                    <span className="rs-products__body">
                      <strong>{p.name}</strong>
                      {p.description && <span>{p.description}</span>}
                      <em>{brl(p.price)}</em>
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {c.highlights.length > 0 && (
        <section className="rs-sec">
          <h2>Por que pedir com a gente</h2>
          <ul className="rs-highlights">
            {c.highlights.map((h) => (
              <li key={h.title}>
                <strong>{h.title}</strong>
                {h.text && <span>{h.text}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}

      {c.about && (
        <section className="rs-sec rs-about" id="sobre">
          <h2>Sobre {r.name}</h2>
          <p>{c.about}</p>
        </section>
      )}

      {(hasPlace || data.hours.length > 0 || r.whatsapp) && (
        <section className="rs-sec rs-visit" id="onde">
          <div className="rs-visit__info">
            <h2>Endereço e horário</h2>
            {hasPlace && (
              <div className="rs-visit__row">
                <MapPin size={20} aria-hidden />
                <div>
                  {r.address && <p className="rs-visit__addr">{r.address}</p>}
                  {where && <p className="rs-muted">{where}</p>}
                  {r.address && (
                    <div className="rs-visit__btns">
                      <a
                        className="cm-btn cm-btn--secondary"
                        href={`https://www.google.com/maps/dir/?api=1&destination=${mapsQuery(r)}`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        <Navigation size={16} aria-hidden /> Como chegar
                      </a>
                    </div>
                  )}
                </div>
              </div>
            )}
            {(serve || eta) && (
              <div className="rs-visit__row">
                {data.acceptsDelivery ? (
                  <Bike size={20} aria-hidden />
                ) : (
                  <Store size={20} aria-hidden />
                )}
                <div>
                  <p>{serveLine(data.acceptsDelivery, data.acceptsPickup, eta)}</p>
                  {data.ordering && <p className="rs-muted">Peça pelo cardápio online.</p>}
                </div>
              </div>
            )}
            {r.whatsapp && (
              <div className="rs-visit__row">
                <MessageCircle size={20} aria-hidden />
                <div>
                  <a href={waLink(r.whatsapp)} target="_blank" rel="noreferrer">
                    {showPhone(r.whatsapp)}
                  </a>
                  <p className="rs-muted">WhatsApp</p>
                </div>
              </div>
            )}
            {data.hours.length > 0 && (
              <div className="rs-visit__row">
                <Clock size={20} aria-hidden />
                <dl className="rs-hours">
                  {week.map((d) => (
                    <div key={d.label} data-today={d.day === today || undefined}>
                      <dt>
                        {d.label}
                        {d.day === today && <small> · hoje</small>}
                      </dt>
                      <dd>{d.slots.length ? d.slots.join(', ') : 'Fechado'}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            )}
          </div>
          {r.location && (
            <div className="rs-visit__map">
              <SiteMap lat={r.location.lat} lng={r.location.lng} label={r.name} />
            </div>
          )}
        </section>
      )}

      <footer className="rs-foot">
        <div className="rs-foot__in">
          <div>
            <strong>{r.name}</strong>
            {hasPlace && (
              <p className="rs-muted">{[r.address, where].filter(Boolean).join(' · ')}</p>
            )}
          </div>
          <a href="https://comandou.com" target="_blank" rel="noreferrer">
            Pedidos online por Comandou
          </a>
        </div>
      </footer>

      {data.ordering && (
        <div className="rs-dock" aria-hidden={!docked || undefined} inert={!docked || undefined}>
          {order('lg', 'rs-dock__btn')}
        </div>
      )}
    </main>
  );
}
