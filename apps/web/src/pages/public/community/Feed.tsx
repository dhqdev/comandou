import { compactCount } from '@comandou/shared';
import { ChevronRight, Heart, Plus, SquarePlus, Star } from 'lucide-react';
import { type CSSProperties, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { SlideTabs } from '../../../features/ui/SlideTabs';
import { useStore } from '../context';
import { buildSections, sectionGlyph, sectionPhoto, useLayout } from '../sections';
import { Photo } from '../ui';
import * as C from './api';
import { go } from './motion';
import { Avatar, FollowButton, PostCard, PostSkeleton, useMine } from './parts';

/**
 * Categorias em bolinhas no topo do Início (como os stories): tocar abre o Assistir, a categoria
 * em tela cheia, com a bolinha crescendo até ocupar a tela. A primeira é "Seu post".
 */
export function CategoryStories() {
  const { menu, account } = useStore();
  const navigate = useNavigate();
  const mine = useMine(!!account?.customer);
  const cats = useMemo(() => buildSections(menu).filter((c) => !c.id.startsWith('__')), [menu]);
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
      {cats.map((s, i) => (
        <button
          key={s.id}
          type="button"
          className="cy-story"
          style={{ '--i': Math.min(i, 8) } as CSSProperties}
          onClick={(e) =>
            go(navigate, `/pedir/assistir/${s.id}`, 'zoom', {
              from: e.currentTarget.querySelector<HTMLElement>('.cy-story__ring'),
              name: 'cy-watch',
            })
          }
        >
          <span className="cy-story__ring">
            <Photo
              src={sectionPhoto(s)}
              alt=""
              className="cy-story__photo"
              glyph={sectionGlyph(s)}
              w={320}
            />
          </span>
          <span className="cy-story__label">{s.name}</span>
        </button>
      ))}
    </nav>
  );
}

/** Botões do topo do Início: publicar e os avisos da comunidade (com a bolinha dos novos). */
export function CommunityTools({ phone }: { phone?: boolean }) {
  const { account } = useStore();
  const navigate = useNavigate();
  const mine = useMine(!!account?.customer);
  const unseen = mine?.unseen ?? 0;
  return (
    <>
      {/* No celular, publicar é a primeira bolinha ("Seu post"): o topo fica com a saudação. */}
      {!phone && (
        <button
          type="button"
          className="hm-iconbtn"
          aria-label="Publicar foto ou vídeo"
          onClick={() => go(navigate, '/pedir/publicar', 'up')}
        >
          <SquarePlus size={21} />
        </button>
      )}
      {account?.customer && (
        <button
          type="button"
          className="hm-iconbtn"
          aria-label={unseen ? `Avisos da comunidade (${unseen} novos)` : 'Avisos da comunidade'}
          onClick={() => go(navigate, '/pedir/atividade', 'push')}
        >
          <Heart size={21} />
          {unseen > 0 && <i className="hm-iconbtn__dot" aria-hidden />}
        </button>
      )}
    </>
  );
}

/** Convite para postar o último pedido (com os pontos que rende). */
function PublishPrompt() {
  const { account, menu } = useStore();
  const navigate = useNavigate();
  const [p, setP] = useState<C.Postable | null>(null);
  const logged = !!account?.customer;
  useEffect(() => {
    if (!logged || !menu.community?.interact) return;
    C.postable().then(setP, () => setP(null));
  }, [logged, menu.community?.interact]);
  const o = p?.orders.find((x) => x.points > 0) ?? null;
  if (!o) return null;
  const it = o.items[0];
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
          Poste uma foto{menu.community?.allowVideo ? ' ou vídeo' : ''} e ganhe {o.points} pts
        </small>
      </span>
      <button
        type="button"
        className="cy-prompt__btn"
        onClick={() => go(navigate, `/pedir/publicar?pedido=${o.id}`, 'up')}
      >
        Postar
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
 * Feed do Início: "Para você" (todos, com os destacados pela loja no topo) e "Seguindo". No
 * tablet os posts vão em duas colunas; no notebook, uma coluna com o "Em alta" ao lado.
 */
export function CommunityFeed() {
  const { menu, account } = useStore();
  const layout = useLayout();
  const navigate = useNavigate();
  const [tab, setTab] = useState<'all' | 'following'>('all');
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
  const empty =
    list && !list.length ? (
      <div className="cy-empty">
        <strong>
          {tab === 'following' ? 'Você ainda não segue ninguém' : 'Ainda sem posts por aqui'}
        </strong>
        <span>
          {tab === 'following'
            ? 'Toque no nome de quem posta para ver o perfil e seguir.'
            : 'Seja a primeira pessoa a mostrar como chegou o seu pedido.'}
        </span>
        {tab === 'all' && menu.community.interact && (
          <button
            type="button"
            className="cy-empty__btn"
            onClick={() => go(navigate, '/pedir/publicar', 'up')}
          >
            Postar agora
          </button>
        )}
      </div>
    ) : null;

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
    <section className="cy-feed" aria-labelledby="cy-feed-t" data-layout={layout}>
      <div className="cy-feed__main">
        <div className="cy-feed__head">
          <h2 className="sec__title" id="cy-feed-t">
            Do pessoal
          </h2>
          {logged && menu.community.allowFollow && (
            <SlideTabs
              className="cy-feed__tabs"
              label="Posts de quem"
              size="sm"
              value={tab}
              onChange={(v) => setTab(v as 'all' | 'following')}
              tabs={[
                { value: 'all', label: 'Para você' },
                { value: 'following', label: 'Seguindo' },
              ]}
            />
          )}
        </div>
        {tab === 'all' && <PublishPrompt />}
        {body}
        {next && <div ref={end} className="cy-feed__end" aria-hidden />}
        {loadingMore && <PostSkeleton />}
      </div>
      {layout === 'desktop' && <TrendingAside />}
    </section>
  );
}
