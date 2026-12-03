import { compactCount } from '@comandou/shared';
import { ChevronRight, Plus, Search, Star, X } from 'lucide-react';
import { type CSSProperties, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { useStore } from '../context';
import { buildSections, sectionGlyph, sectionPhoto, useLayout } from '../sections';
import { Photo } from '../ui';
import * as C from './api';
import { MenuPostList } from './MenuPosts';
import { go } from './motion';
import { Avatar, FollowButton, PostCard, PostSkeleton, useMine } from './parts';

const SEEN_KEY = 'cm-sf-stories-seen';
function seenStories(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(SEEN_KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string').slice(-60) : [];
  } catch {
    return [];
  }
}
/** Categoria aberta no Assistir: a bolinha fica com o anel cinza (já vista), como nos stories. */
export function markStorySeen(id: string) {
  try {
    const list = seenStories().filter((x) => x !== id);
    localStorage.setItem(SEEN_KEY, JSON.stringify([...list, id].slice(-60)));
  } catch {
    // Sem armazenamento: só não lembra.
  }
}

/**
 * Categorias em bolinhas no topo do Início (como os stories): tocar abre o Assistir, a categoria
 * em tela cheia, com a bolinha crescendo até ocupar a tela. A primeira é "Seu post". O anel é
 * colorido (cores da loja) até a pessoa abrir a categoria; depois fica cinza e vai para o fim.
 */
export function CategoryStories() {
  const { menu, account } = useStore();
  const navigate = useNavigate();
  const mine = useMine(!!account?.customer);
  const [seen] = useState(() => new Set(seenStories()));
  const cats = useMemo(() => {
    const all = buildSections(menu).filter((c) => !c.id.startsWith('__'));
    // As não vistas primeiro (na ordem do cardápio), as já vistas depois.
    return [...all.filter((x) => !seen.has(x.id)), ...all.filter((x) => seen.has(x.id))];
  }, [menu, seen]);
  const c = menu.community;
  if (!c?.showWatch || !cats.length) return null;
  return (
    <nav className="cy-stories" aria-label="Categorias em tela cheia">
      {c.interact && (
        <button
          type="button"
          className="cy-story cy-story--me"
          onClick={() => go(navigate, '/pedir/publicar', 'up')}
        >
          <span className="cy-story__ring" data-seen>
            {mine?.profile ? (
              <Avatar avatar={mine.profile.avatar} size={60} />
            ) : (
              <span className="cy-story__plus-bg" aria-hidden />
            )}
            <span className="cy-story__plus" aria-hidden>
              <Plus size={14} strokeWidth={3} />
            </span>
          </span>
          <span className="cy-story__label">Seu post</span>
        </button>
      )}
      {/* Buscar pessoas da comunidade e ver os posts delas (0.316). */}
      <button
        type="button"
        className="cy-story cy-story--find"
        onClick={() => go(navigate, '/pedir/pessoas', 'push')}
      >
        <span className="cy-story__ring" data-seen>
          <span className="cy-story__find" aria-hidden>
            <Search size={26} strokeWidth={2.2} />
          </span>
        </span>
        <span className="cy-story__label">Pessoas</span>
      </button>
      {cats.map((s, i) => (
        <button
          key={s.id}
          type="button"
          className="cy-story"
          style={{ '--i': Math.min(i, 8) } as CSSProperties}
          onClick={(e) => {
            markStorySeen(s.id);
            go(navigate, `/pedir/assistir/${s.id}`, 'zoom', {
              from: e.currentTarget.querySelector<HTMLElement>('.cy-story__ring'),
              name: 'cy-watch',
            });
          }}
        >
          <span className="cy-story__ring" data-seen={seen.has(s.id) || undefined}>
            <Photo
              src={sectionPhoto(s)}
              alt=""
              className="cy-story__photo"
              glyph={sectionGlyph(s)}
              w={320}
              eager={i < 5}
            />
          </span>
          <span className="cy-story__label">{s.name}</span>
        </button>
      ))}
    </nav>
  );
}

/**
 * Convite para postar o pedido (0.316, pedido do David: "tem que aparecer uma vez por pedido e
 * vincular o pedido na postagem"). Vale para o pedido mais novo já entregue que ainda não virou
 * post; o X fecha de vez (a API lembra, em qualquer aparelho) e postar também tira. O post já
 * sai ligado ao pedido.
 */
function PublishPrompt() {
  const { account, menu } = useStore();
  const navigate = useNavigate();
  const [p, setP] = useState<C.Postable | null>(null);
  const [gone, setGone] = useState<string | null>(null);
  const logged = !!account?.customer;
  useEffect(() => {
    if (!logged || !menu.community?.interact) return;
    C.postable().then(setP, () => setP(null));
  }, [logged, menu.community?.interact]);
  const o = (p?.prompt && p.orders.find((x) => x.id === p.prompt)) || null;
  if (!o || gone === o.id) return null;
  const it = o.items[0];
  const media = menu.community?.allowVideo ? 'uma foto ou vídeo' : 'uma foto';
  return (
    <div className="cy-prompt">
      {it?.imageUrl ? (
        <Photo src={it.imageUrl} alt="" className="cy-prompt__photo" w={320} />
      ) : (
        <span className="cy-prompt__photo" aria-hidden />
      )}
      <span className="cy-prompt__text">
        <strong>Como foi o pedido #{o.number}?</strong>
        <small>
          {o.points > 0 ? `Poste ${media} e ganhe ${o.points} pts` : `Poste ${media} do pedido`}
        </small>
      </span>
      <button
        type="button"
        className="cy-prompt__btn"
        onClick={() => go(navigate, `/pedir/publicar?pedido=${o.id}`, 'up')}
      >
        Postar
      </button>
      <button
        type="button"
        className="cy-prompt__x"
        aria-label={`Não postar sobre o pedido #${o.number}`}
        onClick={() => {
          setGone(o.id);
          void C.skipPrompt(o.id).catch(() => undefined);
        }}
      >
        <X size={16} strokeWidth={2.4} />
      </button>
    </div>
  );
}

/** Coluna "Em alta hoje" e "Quem mais posta" do notebook. */
function TrendingAside() {
  const { product } = useStore();
  const navigate = useNavigate();
  const [t, setT] = useState<C.Trending | null>(null);
  useEffect(() => {
    C.trending().then(setT, () => setT(null));
  }, []);
  const items = (t?.items ?? [])
    .map((x) => ({ ...x, p: product(x.productId) }))
    .filter((x) => !!x.p)
    .slice(0, 4);
  if (!items.length && !t?.people.length) return null;
  return (
    <aside className="cy-aside" aria-label="Em alta">
      {items.length > 0 && (
        <section>
          <h3 className="cy-aside__title">Em alta</h3>
          {items.map((x, i) => (
            <button
              key={x.productId}
              type="button"
              className="cy-aside__item"
              onClick={() => navigate(`/pedir/produto/${x.productId}`)}
            >
              <span className="cy-aside__rank">{i + 1}</span>
              <Photo src={x.p!.imageUrl} alt="" className="cy-aside__photo" w={320} />
              <span className="cy-aside__text">
                <strong>{x.p!.name}</strong>
                <small>
                  {x.posts} {x.posts === 1 ? 'post' : 'posts'}
                  {x.rating ? (
                    <>
                      {' · '}
                      <Star size={11} fill="currentColor" aria-hidden />{' '}
                      {x.rating.toLocaleString('pt-BR', { minimumFractionDigits: 1 })}
                    </>
                  ) : null}
                </small>
              </span>
              <ChevronRight size={16} aria-hidden />
            </button>
          ))}
        </section>
      )}
      {!!t?.people.length && (
        <section>
          <h3 className="cy-aside__title">Quem mais posta aqui</h3>
          {t.people.map((u) => (
            <div key={u.handle} className="cy-aside__person">
              <button
                type="button"
                className="cy-aside__who"
                onClick={() => go(navigate, `/pedir/perfil/${u.handle}`, 'push')}
              >
                <Avatar avatar={u.avatar} size={38} />
                <span className="cy-aside__text">
                  <strong>{u.name}</strong>
                  <small>
                    @{u.handle} · {compactCount(u.posts)} {u.posts === 1 ? 'post' : 'posts'}
                  </small>
                </span>
              </button>
              <FollowButton handle={u.handle} following={u.following} size="sm" />
            </div>
          ))}
        </section>
      )}
    </aside>
  );
}

/**
 * Feed do Início: todos os posts, com os destacados pela loja no topo (o "Para você" e o
 * "Seguindo" saíram em 03/12; quem a pessoa segue continua no perfil). Sem posts, ou no fim
 * deles, entram os itens do cardápio como posts da loja (MenuPosts). No tablet os posts vão em
 * duas colunas; no notebook, uma coluna com o "Em alta" ao lado.
 */
export function CommunityFeed() {
  const { menu, account } = useStore();
  const layout = useLayout();
  const navigate = useNavigate();
  const tab = 'all' as const;
  const [page, setPage] = useState<C.FeedPage | null>(() => C.cachedFeed('all'));
  const [loadingMore, setLoadingMore] = useState(false);
  const [failed, setFailed] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const logged = !!account?.customer;

  const load = useCallback((t: 'all' | 'following') => {
    setFailed(false);
    C.feed(t).then(
      (p) => {
        C.saveFeed(t, p);
        setPage(p);
      },
      () => setFailed(true),
    );
  }, []);
  useEffect(() => {
    setPage(C.cachedFeed(tab));
    load(tab);
  }, [tab, load, logged]);
  useEffect(() => C.onPostsChanged(() => setPage(C.cachedFeed(tab))), [tab]);

  // Rolando até o fim: a próxima página chega antes de a pessoa ver o fim.
  const next = page?.next;
  useEffect(() => {
    const el = end.current;
    if (!el || !next || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      ([e]) => {
        if (!e?.isIntersecting || loadingMore) return;
        setLoadingMore(true);
        C.feed(tab, next)
          .then((p) => {
            const cur = C.cachedFeed(tab);
            const merged = {
              pinned: cur?.pinned ?? [],
              posts: [...(cur?.posts ?? []), ...p.posts],
              next: p.next,
            };
            C.saveFeed(tab, merged);
            setPage(merged);
          })
          .catch(() => undefined)
          .finally(() => setLoadingMore(false));
      },
      { rootMargin: '900px 0px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [next, tab, loadingMore]);

  if (!menu.community?.showFeed) return null;
  const list = page ? [...page.pinned, ...page.posts] : null;
  const cards = (posts: C.Post[], from = 0) =>
    posts.map((p, i) => <PostCard key={p.id} post={p} eager={from + i === 0} />);
  // Sem nenhum post: o cardápio vira o feed, com os itens postados pela loja.
  const empty = list && !list.length ? <MenuPostList /> : null;

  let body;
  if (!list)
    body = failed ? (
      <div className="cy-empty">
        <strong>Não deu para carregar os posts</strong>
        <button type="button" className="cy-empty__btn" onClick={() => load(tab)}>
          Tentar de novo
        </button>
      </div>
    ) : (
      <div className="cy-feed__list">
        <PostSkeleton />
        <PostSkeleton />
      </div>
    );
  else if (empty) body = empty;
  else if (layout === 'tablet')
    body = (
      <div className="cy-feed__masonry">
        <div className="cy-feed__col">{cards(list.filter((_, i) => i % 2 === 0))}</div>
        <div className="cy-feed__col">
          {cards(
            list.filter((_, i) => i % 2 === 1),
            1,
          )}
        </div>
      </div>
    );
  else body = <div className="cy-feed__list">{cards(list)}</div>;

  return (
    <section className="cy-feed" aria-label="Posts" data-layout={layout}>
      <div className="cy-feed__main">
        <PublishPrompt />
        {body}
        {next && <div ref={end} className="cy-feed__end" aria-hidden />}
        {loadingMore && <PostSkeleton />}
        {list && list.length > 0 && !next && <MenuPostList after />}
      </div>
      {layout === 'desktop' && <TrendingAside />}
    </section>
  );
}
