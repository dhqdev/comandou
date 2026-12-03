import '../menu-posts.css';
import {
  BadgeCheck,
  ChevronLeft,
  Grid3x3,
  MapPin,
  MessageCircle,
  Plus,
  Send,
  Share2,
  Star,
  UtensilsCrossed,
} from 'lucide-react';
import { type CSSProperties, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { useToast } from '../../../design-system';
import { brl } from '../../../lib/money';
import { useStore } from '../context';
import { useOpenProduct } from '../HomeScreen';
import { buildSections, requestJump, sectionGlyph, sectionPhoto } from '../sections';
import { menuPathOf } from '../social-home';
import type { PublicMenu, PublicProduct } from '../store';
import { Photo } from '../ui';
import { back, go, tap } from './motion';
import { ItemCommentsPreview, ItemCommentsSheet } from './ItemComments';
import { BigHeart, HeartIcon } from './parts';

/**
 * Posts do cardápio (03/12, pedido do David: "quando não tiver nada postado, coloque as fotos dos
 * itens do cardápio como se o restaurante tivesse postado"). Cada item com foto vira um post do
 * perfil da loja (logo, nome e o selo oficial): a foto grande, o coração (que é o Favoritos do
 * cardápio), enviar, o "Adicionar" e o texto do item como legenda. O perfil da loja
 * (`/pedir/loja`) mostra tudo em grade, como um perfil de rede social.
 *
 * Nada disso vai ao servidor: os posts saem do cardápio que o cliente já baixou.
 */

export interface MenuPost {
  p: PublicProduct;
  category: string;
  categoryId: string;
}

/**
 * Itens com foto, sem repetir: os destaques e os mais pedidos primeiro e depois um de cada
 * categoria por vez (o feed não fica com cinco hambúrgueres seguidos).
 */
export function menuPosts(menu: PublicMenu): MenuPost[] {
  const sections = buildSections(menu);
  const catOf = new Map<string, { id: string; name: string }>();
  for (const c of menu.categories)
    for (const p of c.products) catOf.set(p.id, { id: c.id, name: c.name });
  const used = new Set<string>();
  const out: MenuPost[] = [];
  const push = (p: PublicProduct) => {
    if (used.has(p.id) || !p.imageUrl) return;
    const c = catOf.get(p.id);
    if (!c) return;
    used.add(p.id);
    out.push({ p, category: c.name, categoryId: c.id });
  };
  for (const s of sections.filter((x) => x.id.startsWith('__'))) s.products.forEach(push);
  const queues = sections.filter((x) => !x.id.startsWith('__')).map((s) => [...s.products]);
  while (queues.some((q) => q.length)) for (const q of queues) if (q.length) push(q.shift()!);
  return out;
}

function useShareProduct() {
  const toast = useToast();
  return async (p: PublicProduct) => {
    const url = `${window.location.origin}/pedir/produto/${p.id}`;
    try {
      if (navigator.share) await navigator.share({ title: p.name, url });
      else {
        await navigator.clipboard.writeText(url);
        toast('Link copiado');
      }
    } catch {
      /* cancelado */
    }
  };
}

/** Adicionar direto (sem opções) ou abrir o item para escolher. */
function useAdd() {
  const { addToCart } = useStore();
  const navigate = useNavigate();
  return (p: PublicProduct, from: HTMLElement | null) => {
    if (p.optionGroups?.length || p.soldByWeight) {
      navigate(`/pedir/produto/${p.id}`);
      return;
    }
    tap();
    addToCart(
      {
        key: `${p.id}::`,
        productId: p.id,
        name: p.name,
        imageUrl: p.imageUrl,
        unit: p.price,
        optionIds: [],
        optionNames: [],
        quantity: 1,
        notes: '',
      },
      from,
    );
  };
}

/** Logo da loja na bolinha (com o anel nas cores da loja). */
function StoreLogo({ size, ring }: { size: number; ring?: boolean }) {
  const { menu } = useStore();
  return (
    <span
      className="mp-logo"
      data-ring={ring || undefined}
      style={{ '--av': `${size}px` } as CSSProperties}
      aria-hidden
    >
      <Photo src={menu.restaurant.logoUrl} alt="" w={320} />
    </span>
  );
}

/** Um item do cardápio como post da loja. */
export function MenuPostCard({ post, index }: { post: MenuPost; index: number }) {
  const { menu, favs, toggleFav } = useStore();
  const navigate = useNavigate();
  const open = useOpenProduct();
  const share = useShareProduct();
  const add = useAdd();
  const { p } = post;
  const fav = favs.includes(p.id);
  const [pop, setPop] = useState(0);
  const [big, setBig] = useState(0);
  const lastTap = useRef(0);
  const timer = useRef<number | undefined>(undefined);
  const media = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLElement>(null);
  // Comentários do item (as avaliações): a folha só monta no primeiro toque; a prévia só busca
  // quando o post chega perto da tela.
  const [sheet, setSheet] = useState<'off' | 'open' | 'shut'>('off');
  const [near, setNear] = useState(false);
  const reviews = p.rating?.count ?? 0;
  useEffect(() => () => window.clearTimeout(timer.current), []);
  useEffect(() => {
    const el = card.current;
    if (!el || near || !reviews) return;
    if (typeof IntersectionObserver === 'undefined') return setNear(true);
    const io = new IntersectionObserver(
      (es) => {
        if (es.some((e) => e.isIntersecting)) setNear(true);
      },
      { rootMargin: '400px 0px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [near, reviews]);
  const like = (to = !fav) => {
    if (to) setPop((n) => n + 1);
    if (to !== fav) toggleFav(p.id);
  };
  const onMedia = () => {
    const now = Date.now();
    if (now - lastTap.current < 280) {
      window.clearTimeout(timer.current);
      lastTap.current = 0;
      setBig((n) => n + 1);
      like(true);
      return;
    }
    lastTap.current = now;
    timer.current = window.setTimeout(() => open(p, media.current), 280);
  };
  const rating = p.rating?.average;
  return (
    <article
      ref={card}
      className="cy-post mp-post"
      aria-label={`${p.name}, do cardápio de ${menu.restaurant.name}`}
      style={{ '--i': Math.min(index, 6) } as CSSProperties}
    >
      <header className="cy-head">
        <button
          type="button"
          className="cy-head__who"
          onClick={(e) => go(navigate, '/pedir/loja', 'push', { from: e.currentTarget })}
        >
          <StoreLogo size={38} ring />
          <span className="cy-head__text">
            <span className="cy-head__name">
              {menu.restaurant.name}
              <BadgeCheck
                size={15}
                className="cy-badge cy-badge--store"
                role="img"
                aria-label="Perfil oficial da loja"
              />
            </span>
            <span className="cy-meta">
              <UtensilsCrossed size={11} aria-hidden /> {post.category}
            </span>
          </span>
        </button>
      </header>
      <div
        ref={media}
        className="cy-post__media mp-post__media"
        onClick={onMedia}
        data-soldout={p.soldOut || undefined}
      >
        <Photo src={p.imageUrl} alt={p.name} ratio="4 / 5" w="full" eager={index === 0} />
        {p.badge && <span className="mp-post__badge">{p.badge}</span>}
        {p.soldOut && <span className="mp-post__badge mp-post__badge--out">Esgotado hoje</span>}
        <BigHeart show={big} />
        <span className="mp-post__price" aria-hidden>
          {brl(p.price)}
        </span>
      </div>
      <div className="cy-actions">
        <button
          type="button"
          className="cy-act"
          aria-label={fav ? 'Tirar dos favoritos' : 'Favoritar'}
          aria-pressed={fav}
          onClick={() => like()}
        >
          <HeartIcon on={fav} pop={pop} />
        </button>
        <button
          type="button"
          className="cy-act mp-cmt"
          aria-label={reviews ? `Comentários (${reviews})` : 'Comentar'}
          onClick={() => setSheet('open')}
        >
          <MessageCircle size={23} aria-hidden />
          {reviews > 0 && <span>{reviews}</span>}
        </button>
        <button
          type="button"
          className="cy-act"
          aria-label="Enviar para alguém"
          onClick={() => void share(p)}
        >
          <Send size={22} aria-hidden />
        </button>
        <span className="cy-actions__space" />
        <button
          type="button"
          className="mp-add"
          disabled={p.soldOut}
          onClick={(e) => add(p, e.currentTarget)}
        >
          <Plus size={17} strokeWidth={2.6} aria-hidden />
          {p.soldOut ? 'Esgotado' : 'Adicionar'}
        </button>
      </div>
      <p className="mp-post__title">
        <strong>{p.name}</strong>
        {rating ? (
          <span className="mp-post__stars">
            <Star size={13} fill="currentColor" aria-hidden />
            {rating.toLocaleString('pt-BR', { minimumFractionDigits: 1 })}
          </span>
        ) : null}
      </p>
      {p.description && <p className="cy-caption mp-post__caption">{p.description}</p>}
      <ItemCommentsPreview product={p} visible={near} onOpen={() => setSheet('open')} />
      {sheet !== 'off' && (
        <ItemCommentsSheet product={p} open={sheet === 'open'} onClose={() => setSheet('shut')} />
      )}
    </article>
  );
}

/** Os posts do cardápio no feed (com o título quando vêm depois dos posts dos clientes). */
export function MenuPostList({ after }: { after?: boolean }) {
  const { menu } = useStore();
  const posts = useMemo(() => menuPosts(menu), [menu]);
  const [shown, setShown] = useState(6);
  const end = useRef<HTMLDivElement>(null);
  // Vai mostrando de 6 em 6 conforme rola (o feed não baixa todas as fotos de uma vez).
  useEffect(() => {
    const el = end.current;
    if (!el || shown >= posts.length || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      ([e]) => {
        if (e?.isIntersecting) setShown((n) => n + 6);
      },
      { rootMargin: '900px 0px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [shown, posts.length]);
  if (!posts.length) return null;
  return (
    <div className="mp-list">
      {after && (
        <p className="mp-list__sep">
          <span>Do cardápio</span>
        </p>
      )}
      {posts.slice(0, shown).map((x, i) => (
        <MenuPostCard key={x.p.id} post={x} index={i} />
      ))}
      {shown < posts.length && <div ref={end} className="cy-feed__end" aria-hidden />}
    </div>
  );
}

/**
 * Perfil da loja (`/pedir/loja`), no jeito de um perfil de rede social: a logo com o anel, os
 * números (itens, categorias e a nota), o endereço, os botões e a grade com as fotos do cardápio.
 * As bolinhas das categorias filtram a grade.
 */
export function StoreProfileScreen() {
  const { menu } = useStore();
  const navigate = useNavigate();
  const toast = useToast();
  const open = useOpenProduct();
  const posts = useMemo(() => menuPosts(menu), [menu]);
  const sections = useMemo(() => buildSections(menu).filter((c) => !c.id.startsWith('__')), [menu]);
  const [cat, setCat] = useState<string | null>(null);
  const r = menu.restaurant;
  const rated = menu.categories
    .flatMap((c) => c.products)
    .filter((p) => p.rating?.count)
    .map((p) => p.rating!);
  const votes = rated.reduce((n, x) => n + x.count, 0);
  const avg = votes ? rated.reduce((n, x) => n + x.average * x.count, 0) / votes : null;
  const items = menu.categories.reduce((n, c) => n + c.products.length, 0);
  const grid = cat ? posts.filter((x) => x.categoryId === cat) : posts;
  async function shareStore() {
    const url = `${window.location.origin}/pedir/loja`;
    try {
      if (navigator.share) await navigator.share({ title: r.name, url });
      else {
        await navigator.clipboard.writeText(url);
        toast('Link copiado');
      }
    } catch {
      /* cancelado */
    }
  }
  return (
    <div className="cy-page mp-store">
      <div className="cy-topbar">
        <button
          type="button"
          className="cy-iconbtn"
          aria-label="Voltar"
          onClick={() => back(navigate, '/pedir')}
        >
          <ChevronLeft size={22} />
        </button>
        <strong>{r.name}</strong>
      </div>
      <div className="mp-store__body">
        <div className="mp-store__top">
          <StoreLogo size={92} ring />
          <dl className="mp-store__nums">
            <div>
              <dt>{items}</dt>
              <dd>itens</dd>
            </div>
            <div>
              <dt>{sections.length}</dt>
              <dd>categorias</dd>
            </div>
            <div>
              <dt>
                {avg ? (
                  <>
                    <Star size={15} fill="currentColor" aria-hidden />
                    {avg.toLocaleString('pt-BR', {
                      maximumFractionDigits: 1,
                      minimumFractionDigits: 1,
                    })}
                  </>
                ) : (
                  '—'
                )}
              </dt>
              <dd>{avg ? `${votes} notas` : 'nota'}</dd>
            </div>
          </dl>
        </div>
        <p className="mp-store__name">
          {r.name}
          <BadgeCheck size={16} className="cy-badge cy-badge--store" aria-label="Perfil oficial" />
        </p>
        <p className="mp-store__state" data-open={menu.store.isOpen || undefined}>
          <i aria-hidden /> {menu.store.isOpen ? 'Aberto agora' : 'Fechado agora'}
        </p>
        {r.address && (
          <p className="mp-store__addr">
            <MapPin size={14} aria-hidden /> {r.address}
          </p>
        )}
        <div className="mp-store__btns">
          <button
            type="button"
            className="mp-store__btn mp-store__btn--main"
            onClick={() => navigate(menuPathOf(menu))}
          >
            <UtensilsCrossed size={17} aria-hidden /> Ver o cardápio
          </button>
          <button type="button" className="mp-store__btn" onClick={() => void shareStore()}>
            <Share2 size={17} aria-hidden /> Compartilhar
          </button>
        </div>
        {sections.length > 1 && (
          <nav className="mp-store__cats" aria-label="Categorias">
            {sections.map((s, i) => (
              <button
                key={s.id}
                type="button"
                className="mp-store__cat"
                aria-pressed={cat === s.id}
                style={{ '--i': Math.min(i, 8) } as CSSProperties}
                onClick={() => {
                  tap();
                  setCat((c) => (c === s.id ? null : s.id));
                }}
                onDoubleClick={() => {
                  requestJump(s.id);
                  navigate(menuPathOf(menu));
                }}
              >
                <span className="mp-store__catring">
                  <Photo src={sectionPhoto(s)} alt="" glyph={sectionGlyph(s)} w={320} />
                </span>
                <span>{s.name}</span>
              </button>
            ))}
          </nav>
        )}
        <div className="mp-store__tab">
          <Grid3x3 size={18} aria-hidden /> Posts
        </div>
        <div className="mp-store__grid" key={cat ?? 'all'}>
          {grid.map((x, i) => (
            <button
              key={x.p.id}
              type="button"
              className="mp-tile"
              style={{ '--i': Math.min(i, 12) } as CSSProperties}
              aria-label={x.p.name}
              onClick={(e) => open(x.p, e.currentTarget)}
            >
              <Photo src={x.p.imageUrl} alt="" w={320} />
              <span className="mp-tile__price">{brl(x.p.price)}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
