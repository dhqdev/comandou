import { compactCount } from '@comandou/shared';
import {
  BadgeCheck,
  ChevronDown,
  ChevronUp,
  MessageCircle,
  Plus,
  Send,
  Star,
  ThumbsUp,
  X,
} from 'lucide-react';
import {
  type CSSProperties,
  type TouchEvent as ReactTouchEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useNavigate, useParams } from 'react-router';
import { brl } from '../../../lib/money';
import { useStore } from '../context';
import { buildSections, useLayout } from '../sections';
import { itemPriceText, type PublicProduct } from '../store';
import * as C from './api';
import { CommentsSheet } from './Comments';
import { go, tap } from './motion';
import { Avatar, AuthorAvatar, HeartIcon, MediaView, usePostActions, useLivePost } from './parts';

/** Uma foto do Assistir: da casa (cadastro do item) ou de um post de cliente. */
type Slide = { key: string; media: C.PostMedia; post: C.Post | null };

function slidesOf(p: PublicProduct, posts: C.Post[]): Slide[] {
  const house = [p.imageUrl, ...(p.photos ?? [])]
    .filter((u): u is string => !!u)
    .map((u, i) => ({
      key: `h${i}`,
      media: { imageUrl: u, videoUrl: null, width: null, height: null, durationMs: null },
      post: null,
    }));
  const guest = posts.flatMap((post) =>
    post.media.slice(0, 2).map((m, i) => ({ key: `${post.id}-${i}`, media: m, post })),
  );
  // Vídeo de cliente primeiro (é o que prende), depois a foto da casa e o resto.
  const videos = guest.filter((s) => s.media.videoUrl);
  const photos = guest.filter((s) => !s.media.videoUrl);
  return [
    ...videos.slice(0, 1),
    ...house.slice(0, 1),
    ...videos.slice(1),
    ...photos,
    ...house.slice(1),
  ];
}

/**
 * Barra de ações do lado (curtir, comentar, enviar) da foto de cliente à vista: uma coluna de
 * vidro com os três botões do mesmo tamanho, o número (ou o nome da ação) embaixo de cada um
 * (0.319, David: "deixe mais bonito e melhore identado a parte de curtida, mensagem e envio").
 */
function SideRail({ post, onComments }: { post: C.Post; onComments(): void }) {
  const live = useLivePost(post);
  const a = usePostActions(live);
  return (
    <div className="cy-watch__rail">
      <button
        type="button"
        className="cy-watch__act"
        aria-label={live.likedByMe ? 'Descurtir' : 'Curtir'}
        aria-pressed={live.likedByMe}
        data-on={live.likedByMe || undefined}
        onClick={() => a.like()}
      >
        <span className="cy-watch__ico">
          <HeartIcon on={live.likedByMe} pop={a.pop} size={26} />
        </span>
        <span className="cy-watch__lbl">{live.likes ? compactCount(live.likes) : 'Curtir'}</span>
      </button>
      <button type="button" className="cy-watch__act" aria-label="Comentários" onClick={onComments}>
        <span className="cy-watch__ico">
          <MessageCircle size={26} strokeWidth={2} />
        </span>
        <span className="cy-watch__lbl">
          {live.comments ? compactCount(live.comments) : 'Comentar'}
        </span>
      </button>
      <button
        type="button"
        className="cy-watch__act"
        aria-label="Enviar para alguém"
        onClick={a.share}
      >
        <span className="cy-watch__ico">
          <Send size={24} strokeWidth={2} />
        </span>
        <span className="cy-watch__lbl">Enviar</span>
      </button>
    </div>
  );
}

/** Um item na tela inteira: as fotos correm de lado, as informações e o Adicionar embaixo. */
function WatchItem({
  p,
  posts,
  index,
  total,
  active,
  nextName,
  onNext,
  onLeave,
}: {
  p: PublicProduct;
  posts: C.Post[];
  index: number;
  total: number;
  active: boolean;
  nextName: string | null;
  onNext(): void;
  /** Fecha o Assistir (depois de pôr o item na sacola). */
  onLeave(): void;
}) {
  const { addToCart } = useStore();
  const navigate = useNavigate();
  const slides = useMemo(() => slidesOf(p, posts), [p, posts]);
  const [at, setAt] = useState(0);
  const track = useRef<HTMLDivElement>(null);
  const addBtn = useRef<HTMLButtonElement>(null);
  const s = slides[Math.min(at, slides.length - 1)];
  const simple = !p.optionGroups?.length && !p.soldByWeight;
  const praise = posts.flatMap((x) => x.liked);
  const top = [...new Set(praise)]
    .map((t) => [t, praise.filter((x) => x === t).length] as const)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 2)
    .map(([t]) => t.toLowerCase());
  const goTo = (i: number) => {
    const el = track.current;
    if (!el) return;
    const n = Math.max(0, Math.min(slides.length - 1, i));
    el.scrollTo({ left: n * el.clientWidth, behavior: 'smooth' });
  };
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') goTo(at + 1);
      if (e.key === 'ArrowLeft') goTo(at - 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  /**
   * Comentários como no Instagram (0.319): no vídeo, ele encolhe para o topo e a folha ocupa o
   * resto; na foto, ela fica parada atrás (escurecida) e a folha sobe por cima. A folha só monta
   * no primeiro toque (busca os comentários aí).
   */
  const [cm, setCm] = useState(false);
  const [cmPost, setCmPost] = useState<C.Post | null>(null);
  const openComments = () => {
    if (!s?.post) return;
    setCmPost(s.post);
    setCm(true);
  };
  const cmKind = s?.media.videoUrl ? 'video' : 'photo';

  return (
    <section
      className="cy-watch__item"
      aria-label={p.name}
      data-active={active || undefined}
      data-cm={cm ? cmKind : undefined}
    >
      <div className="cy-watch__stage">
        <div
          ref={track}
          className="cy-watch__track"
          onScroll={(e) => {
            const el = e.currentTarget;
            setAt(Math.round(el.scrollLeft / (el.clientWidth || 1)));
          }}
        >
          {slides.map((x, i) => (
            <div className="cy-watch__slide" key={x.key}>
              <MediaView
                m={x.media}
                alt={x.post ? `Foto de ${x.post.author.name}` : p.name}
                full
                eager={active && i === 0}
                active={active && i === at}
              />
            </div>
          ))}
        </div>
        <div className="cy-watch__bars" aria-hidden>
          {slides.map((x, i) => (
            <i key={x.key} data-on={i <= at || undefined} />
          ))}
        </div>
        {slides.length > 1 && (
          <>
            <button
              type="button"
              className="cy-watch__tapzone cy-watch__tapzone--prev"
              aria-label="Foto anterior"
              onClick={() => goTo(at - 1)}
            />
            <button
              type="button"
              className="cy-watch__tapzone cy-watch__tapzone--next"
              aria-label="Próxima foto"
              onClick={() => goTo(at + 1)}
            />
          </>
        )}
        {s?.post && <SideRail key={s.post.id} post={s.post} onComments={openComments} />}
      </div>
      {cmPost && (
        <CommentsSheet
          post={cmPost}
          open={cm}
          onClose={() => setCm(false)}
          className={`cy-cmsheet--watch cy-cmsheet--${cmKind}`}
          emojis
        />
      )}

      <div className="cy-watch__info">
        <p className="cy-watch__by">
          {s?.post?.author.store ? (
            <span className="cy-watch__author">
              <AuthorAvatar author={s.post.author} size={28} />
              <strong>{s.post.author.name}</strong>
              <BadgeCheck size={15} role="img" aria-label="Perfil oficial da loja" />
              <span>· post da casa</span>
            </span>
          ) : s?.post ? (
            <button
              type="button"
              className="cy-watch__author"
              onClick={() => go(navigate, `/pedir/perfil/${s.post!.author.handle}`, 'push')}
            >
              <Avatar avatar={s.post.author.avatar} size={28} />
              <strong>{s.post.author.name}</strong>
              {s.post.ordered && <BadgeCheck size={15} role="img" aria-label="Pediu aqui" />}
              <span>· foto de cliente</span>
            </button>
          ) : (
            <span className="cy-watch__author">
              <strong>Foto da casa</strong>
              {posts.length > 0 && (
                <span>
                  · {posts.length} {posts.length === 1 ? 'post' : 'posts'} de clientes
                </span>
              )}
            </span>
          )}
        </p>
        <h2 className="cy-watch__name">{p.name}</h2>
        <p className="cy-watch__price">
          <strong>{itemPriceText(p)}</strong>
          {p.rating?.average != null && (
            <span>
              <Star size={14} fill="currentColor" aria-hidden />
              {p.rating.average.toLocaleString('pt-BR', { minimumFractionDigits: 1 })} (
              {p.rating.count})
            </span>
          )}
        </p>
        {s?.post?.caption ? (
          <p className="cy-watch__desc">“{s.post.caption}”</p>
        ) : (
          p.description && <p className="cy-watch__desc">{p.description}</p>
        )}
        {top.length > 0 && (
          <p className="cy-watch__praise">
            <ThumbsUp size={15} aria-hidden /> <span>Mais elogiado:</span> {top.join(', ')}
          </p>
        )}
        <div className="cy-watch__cta">
          <button
            type="button"
            className="cy-watch__secondary"
            onClick={() => navigate(`/pedir/produto/${p.id}`, { replace: true })}
          >
            Ver prato
          </button>
          <button
            ref={addBtn}
            type="button"
            className="cy-watch__add"
            disabled={p.soldOut}
            onClick={() => {
              // Com opções: abre o item no lugar do Assistir; ao adicionar lá, volta para onde a
              // pessoa estava antes dos stories (não para o story de novo).
              if (!simple) {
                tap('select');
                return navigate(`/pedir/produto/${p.id}`, { replace: true });
              }
              // A foto voa para a sacola e o Assistir fecha junto (0.319, David: "é pra ele sair
              // quando eu clicar e dar o efeito").
              const photo = track.current?.children[at] as HTMLElement | undefined;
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
                photo ?? addBtn.current,
                true,
              );
              onLeave();
            }}
          >
            {p.soldOut ? (
              'Esgotado'
            ) : (
              <>
                <Plus size={19} strokeWidth={2.4} aria-hidden />
                {simple ? `Adicionar · ${brl(p.price)}` : 'Escolher e adicionar'}
              </>
            )}
          </button>
        </div>
        {nextName && (
          <button type="button" className="cy-watch__next" onClick={onNext}>
            <ChevronUp size={18} aria-hidden />
            Próximo: {nextName}
          </button>
        )}
        <span className="cy-watch__pos" aria-hidden>
          {index + 1} de {total}
        </span>
      </div>
    </section>
  );
}

/**
 * Assistir (0.301): a categoria em tela cheia, um item por tela. Para cima vai ao próximo item
 * (rolagem com encaixe do próprio navegador, que é a mais leve), para o lado corre entre a foto
 * da casa e as fotos e vídeos dos clientes. No notebook a foto fica em pé no meio, com as
 * informações ao lado, e as setas do teclado trocam item e foto.
 */
export function WatchScreen() {
  const { categoryId = '' } = useParams();
  const { menu } = useStore();
  const navigate = useNavigate();
  const layout = useLayout();
  const sections = useMemo(() => buildSections(menu).filter((c) => !c.id.startsWith('__')), [menu]);
  const cat = sections.find((c) => c.id === categoryId) ?? sections[0];
  const [posts, setPosts] = useState<Record<string, C.Post[]>>({});
  const [at, setAt] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const [closing, setClosing] = useState(false);
  /**
   * Fechar (X, Esc ou arrastar para baixo): a tela encolhe e some em 180 ms e só então volta,
   * sem a transição de tela do navegador (no iPhone ela prendia a tela no X, 02/12).
   */
  const close = () => {
    if (closing) return;
    setClosing(true);
    const leave = () => {
      const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
      if (idx > 0) navigate(-1);
      else navigate('/pedir', { replace: true });
    };
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    window.setTimeout(leave, reduce ? 0 : 170);
  };
  // Arrastar para baixo no primeiro item fecha, como nos stories.
  const drag = useRef<{ y: number; x: number; dy: number; on: boolean } | null>(null);
  const onTouchStart = (e: ReactTouchEvent) => {
    const t = e.touches[0];
    const top = (list.current?.scrollTop ?? 0) <= 2;
    drag.current =
      t && top && e.touches.length === 1 ? { y: t.clientY, x: t.clientX, dy: 0, on: false } : null;
  };
  const onTouchMove = (e: ReactTouchEvent) => {
    const d = drag.current;
    const t = e.touches[0];
    const el = root.current;
    if (!d || !t || !el) return;
    const dy = t.clientY - d.y;
    const dx = t.clientX - d.x;
    if (!d.on) {
      if (Math.abs(dy) < 8) return;
      if (dy < 0 || Math.abs(dx) > Math.abs(dy)) {
        drag.current = null;
        return;
      }
      d.on = true;
    }
    d.dy = Math.max(0, dy);
    el.dataset.dragging = '';
    el.style.transform = `translateY(${d.dy}px) scale(${Math.max(0.86, 1 - d.dy / 1600)})`;
    el.style.borderRadius = `${Math.min(28, d.dy / 6)}px`;
  };
  const onTouchEnd = () => {
    const d = drag.current;
    const el = root.current;
    drag.current = null;
    if (!d?.on || !el) return;
    delete el.dataset.dragging;
    if (d.dy > 110) return close();
    el.style.removeProperty('transform');
    el.style.removeProperty('border-radius');
  };
  useEffect(() => {
    if (!cat || !menu.community?.showWatch) return;
    C.watch(cat.id).then(
      (r) => {
        C.remember(Object.values(r.items).flat());
        setPosts(r.items);
      },
      () => undefined,
    );
  }, [cat, menu.community?.showWatch]);
  // A tela inteira é desta tela: a página de trás não rola junto.
  useEffect(() => {
    document.documentElement.classList.add('cy-watch-open');
    return () => document.documentElement.classList.remove('cy-watch-open');
  }, []);
  const products = cat?.products ?? [];
  const scrollTo = (i: number) => {
    const el = list.current;
    if (!el) return;
    const n = Math.max(0, Math.min(products.length - 1, i));
    el.scrollTo({ top: n * el.clientHeight, behavior: 'smooth' });
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowDown' || e.key === 'PageDown') {
        e.preventDefault();
        scrollTo(at + 1);
      }
      if (e.key === 'ArrowUp' || e.key === 'PageUp') {
        e.preventDefault();
        scrollTo(at - 1);
      }
      if (e.key === 'Escape') close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  if (!cat) return null;
  const cats = sections.slice(0, 8);
  return (
    <div
      ref={root}
      className="cy-watch"
      data-layout={layout}
      data-closing={closing || undefined}
      style={{ viewTransitionName: 'cy-watch' } as CSSProperties}
      onTouchStart={onTouchStart}
      onTouchMove={onTouchMove}
      onTouchEnd={onTouchEnd}
      onTouchCancel={onTouchEnd}
    >
      <header className="cy-watch__top">
        <div className="cy-watch__title">
          <strong>{cat.name}</strong>
          <span>
            {at + 1} de {products.length} · deslize para cima
          </span>
        </div>
        {layout !== 'phone' && (
          <nav className="cy-watch__cats" aria-label="Outras categorias">
            {cats.map((c) => (
              <button
                key={c.id}
                type="button"
                aria-current={c.id === cat.id || undefined}
                onClick={() => {
                  setAt(0);
                  list.current?.scrollTo({ top: 0 });
                  navigate(`/pedir/assistir/${c.id}`, { replace: true });
                }}
              >
                {c.name}
              </button>
            ))}
          </nav>
        )}
        <button type="button" className="cy-watch__close" aria-label="Fechar" onClick={close}>
          <X size={22} strokeWidth={2.2} />
        </button>
      </header>
      <div
        ref={list}
        className="cy-watch__list"
        onScroll={(e) => {
          const el = e.currentTarget;
          setAt(Math.round(el.scrollTop / (el.clientHeight || 1)));
        }}
      >
        {products.map((p, i) => (
          <WatchItem
            key={p.id}
            p={p}
            posts={posts[p.id] ?? []}
            index={i}
            total={products.length}
            active={Math.abs(i - at) <= 0}
            nextName={products[i + 1]?.name ?? null}
            onNext={() => scrollTo(i + 1)}
            onLeave={close}
          />
        ))}
      </div>
      {layout === 'desktop' && (
        <div className="cy-watch__arrows">
          <button
            type="button"
            aria-label="Item anterior"
            disabled={at === 0}
            onClick={() => scrollTo(at - 1)}
          >
            <ChevronUp size={22} />
          </button>
          <button
            type="button"
            aria-label="Próximo item"
            disabled={at >= products.length - 1}
            onClick={() => scrollTo(at + 1)}
          >
            <ChevronDown size={22} />
          </button>
          <small>Setas ↑ ↓ trocam o item · ← → a foto</small>
        </div>
      )}
    </div>
  );
}
