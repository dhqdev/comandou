import '../community.css';
import { compactCount, postAge } from '@comandou/shared';
import {
  BadgeCheck,
  Bookmark,
  Ellipsis,
  Heart,
  MessageCircle,
  Play,
  Send,
  ShoppingBag,
  Star,
  ThumbsDown,
  ThumbsUp,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  type CSSProperties,
  type MouseEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { Link, useNavigate } from 'react-router';
import { Button, Modal, useToast } from '../../../design-system';
import { mediaSrcSet, sizedMedia } from '../../../lib/media';
import { AvatarArt } from '../avatars';
import { useStore } from '../context';
import { itemPriceText } from '../store';
import { Photo } from '../ui';
import * as C from './api';
import { CommentsSheet } from './Comments';
import { MentionText } from './mentions';
import { go, mediaName, tap } from './motion';

// ---------------------------------------------------------------- avatar

export function Avatar({
  avatar,
  size = 36,
  className = '',
}: {
  avatar: C.Author['avatar'];
  size?: number;
  className?: string;
}) {
  return (
    <span
      className={`cy-av ${className}`}
      style={{ '--av': `${size}px` } as CSSProperties}
      aria-hidden
    >
      <AvatarArt id={avatar} />
    </span>
  );
}

/** Foto de quem postou: o avatar do cliente ou, no post da loja (0.306), a logo dela. */
export function AuthorAvatar({
  author,
  size = 36,
  className = '',
}: {
  author: C.Author;
  size?: number;
  className?: string;
}) {
  const { menu } = useStore();
  if (!author.store) return <Avatar avatar={author.avatar} size={size} className={className} />;
  return (
    <span
      className={`cy-av cy-av--store ${className}`}
      style={{ '--av': `${size}px` } as CSSProperties}
      aria-hidden
    >
      <Photo src={menu.restaurant.logoUrl} alt="" w={320} />
    </span>
  );
}

/** Para onde vai o toque no nome: o perfil do cliente ou, no post da loja, o perfil da loja. */
export function useAuthorLink() {
  return (a: C.Author) => (a.store ? '/pedir/loja' : `/pedir/perfil/${a.handle}`);
}

// ---------------------------------------------------------------- som dos vídeos

let soundOn = false;
const soundListeners = new Set<() => void>();
function useSound(): [boolean, () => void] {
  const on = useSyncExternalStore(
    (cb) => {
      soundListeners.add(cb);
      return () => soundListeners.delete(cb);
    },
    () => soundOn,
  );
  return [
    on,
    useCallback(() => {
      soundOn = !soundOn;
      soundListeners.forEach((l) => l());
    }, []),
  ];
}

// ---------------------------------------------------------------- foto e vídeo

/** Fotos que já apareceram nesta visita: voltam sem esperar (sem o quadro vazio). */
const seen = new Set<string>();

/**
 * Uma foto ou um vídeo do post. A foto sai na miniatura (rápida) e, em `full`, a original entra
 * por cima quando chega. O vídeo toca sozinho, sem som, só enquanto está na tela; a capa (foto)
 * aparece antes e o vídeo só baixa quando vai tocar.
 */
export function MediaView({
  m,
  alt,
  full,
  eager,
  active = true,
  fit = 'cover',
}: {
  m: C.PostMedia;
  alt: string;
  full?: boolean;
  eager?: boolean;
  /** No carrossel, só a mídia à vista toca. */
  active?: boolean;
  fit?: 'cover' | 'contain';
}) {
  const thumb = sizedMedia(m.imageUrl, 640) ?? m.imageUrl;
  // Post aberto: a versão de 1080 px (leve e nítida); a original de até 1600 px não precisa.
  const big = sizedMedia(m.imageUrl, 1080) ?? m.imageUrl;
  const [ready, setReady] = useState(() => seen.has(thumb));
  const [fullReady, setFullReady] = useState(() => !!full && seen.has(big));
  const box = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const [visible, setVisible] = useState(false);
  const [sound, toggleSound] = useSound();
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    if (!m.videoUrl || !box.current || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([e]) => setVisible(!!e && e.intersectionRatio >= 0.6), {
      threshold: [0, 0.6, 1],
    });
    io.observe(box.current);
    return () => io.disconnect();
  }, [m.videoUrl]);
  useEffect(() => {
    const v = video.current;
    if (!v) return;
    if (visible && active) v.play().catch(() => undefined);
    else v.pause();
  }, [visible, active]);
  useEffect(() => {
    if (video.current) video.current.muted = !sound;
  }, [sound]);

  return (
    <div
      ref={box}
      className="cy-media"
      data-ready={ready || undefined}
      data-instant={seen.has(thumb) || undefined}
      data-fit={fit}
    >
      <img
        src={thumb}
        // No feed do celular (tela 2–3×) a de 640 px ficava borrada: o navegador escolhe a
        // largura certa para a tela.
        srcSet={mediaSrcSet(m.imageUrl)}
        sizes="(max-width: 700px) 100vw, 600px"
        alt={alt}
        loading={eager ? 'eager' : 'lazy'}
        decoding="async"
        draggable={false}
        // Primeira foto do feed: o navegador baixa antes das outras.
        {...(eager ? { fetchPriority: 'high' as const } : {})}
        onLoad={() => {
          seen.add(thumb);
          setReady(true);
        }}
      />
      {full && thumb !== big && (
        <img
          className="cy-media__full"
          src={big}
          alt=""
          aria-hidden
          decoding="async"
          draggable={false}
          data-ready={fullReady || undefined}
          onLoad={() => {
            seen.add(big);
            setFullReady(true);
          }}
        />
      )}
      {m.videoUrl && (
        <>
          {(visible || playing) && (
            <video
              ref={video}
              className="cy-media__video"
              src={m.videoUrl}
              poster={thumb}
              muted={!sound}
              loop
              playsInline
              preload="metadata"
              data-playing={playing || undefined}
              onPlaying={() => setPlaying(true)}
              aria-label={alt}
            />
          )}
          {!playing && (
            <span className="cy-media__play" aria-hidden>
              <Play size={22} fill="currentColor" />
            </span>
          )}
          <button
            type="button"
            className="cy-media__sound"
            aria-label={sound ? 'Tirar o som' : 'Ligar o som'}
            onClick={(e) => {
              e.stopPropagation();
              toggleSound();
            }}
          >
            {sound ? <Volume2 size={16} /> : <VolumeX size={16} />}
          </button>
          {m.durationMs && !playing && (
            <span className="cy-media__time">{`0:${String(Math.round(m.durationMs / 1000)).padStart(2, '0')}`}</span>
          )}
        </>
      )}
    </div>
  );
}

/** Proporção da foto no cartão: entre 4:5 (em pé) e 16:10 (deitada). */
export function mediaRatio(m: C.PostMedia | undefined) {
  if (!m?.width || !m.height) return 4 / 5;
  return Math.min(1.6, Math.max(0.8, m.width / m.height));
}

// ---------------------------------------------------------------- coração

/** Coração que pula ao curtir e explode em bolinhas (só transform, nada de opacidade em laço). */
export function HeartIcon({ on, size = 24, pop }: { on: boolean; size?: number; pop: number }) {
  return (
    <span className="cy-heart" data-on={on || undefined} key={pop} data-pop={pop > 0 || undefined}>
      <Heart size={size} fill={on ? 'currentColor' : 'none'} aria-hidden />
      {on && pop > 0 && (
        <span className="cy-heart__burst" aria-hidden>
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <i key={i} style={{ '--i': i } as CSSProperties} />
          ))}
        </span>
      )}
    </span>
  );
}

/** Coração grande no meio da foto depois do toque duplo. */
export function BigHeart({ show }: { show: number }) {
  if (!show) return null;
  return (
    <span className="cy-bigheart" key={show} aria-hidden>
      <Heart size={88} fill="currentColor" />
    </span>
  );
}

// ---------------------------------------------------------------- conta e perfil

/** Meu perfil na comunidade (um pedido por visita; recarrega quando muda). */
let mine: Promise<C.MyCommunity> | null = null;
let mineValue: C.MyCommunity | null = null;
const mineListeners = new Set<() => void>();
export function refreshMine() {
  mine = C.myCommunity().then(
    (v) => {
      mineValue = v;
      mineListeners.forEach((l) => l());
      return v;
    },
    (e: unknown) => {
      mine = null;
      throw e;
    },
  );
  return mine;
}
export function useMine(enabled = true) {
  const v = useSyncExternalStore(
    (cb) => {
      mineListeners.add(cb);
      return () => mineListeners.delete(cb);
    },
    () => mineValue,
  );
  useEffect(() => {
    if (enabled && !mine) void refreshMine().catch(() => undefined);
  }, [enabled]);
  return v;
}
export function setMineUnseen(n: number) {
  if (!mineValue) return;
  mineValue = { ...mineValue, unseen: n };
  mineListeners.forEach((l) => l());
}

/** Sem conta: leva para entrar e volta para cá depois. */
export function useNeedAccount() {
  const { account } = useStore();
  const navigate = useNavigate();
  return useCallback(() => {
    if (account?.customer) return false;
    go(navigate, '/pedir/conta', 'push');
    return true;
  }, [account, navigate]);
}

// ---------------------------------------------------------------- post

const CHANNEL_TEXT: Record<string, string> = {
  delivery: 'pediu no delivery',
  pickup: 'retirou no balcão',
  table: 'pediu no salão',
  counter: 'pediu no balcão',
};

/** Linha "★ 5,0 · pediu no delivery · 2 h". */
export function PostMeta({ post }: { post: C.Post }) {
  return (
    <span className="cy-meta">
      {post.rating && (
        <span className="cy-meta__stars">
          <Star size={12} fill="currentColor" aria-hidden />
          {post.rating.toLocaleString('pt-BR', { minimumFractionDigits: 1 })}
          <i aria-hidden>·</i>
        </span>
      )}
      {post.ordered && post.channel && (
        <>
          {CHANNEL_TEXT[post.channel] ?? 'pediu aqui'}
          <i aria-hidden>·</i>
        </>
      )}
      {/* Pedido ligado ao post (0.316): um post por pedido, com o número à vista. */}
      {post.order && (
        <>
          <span className="cy-meta__order">pedido #{post.order.number}</span>
          <i aria-hidden>·</i>
        </>
      )}
      <time dateTime={post.createdAt}>{postAge(post.createdAt)}</time>
      {post.pinned && (
        <>
          <i aria-hidden>·</i>
          <span className="cy-meta__pin">Destaque da casa</span>
        </>
      )}
    </span>
  );
}

/** "Mais gostou" e "Menos gostou" do post. */
export function Opinions({ post }: { post: C.Post }) {
  if (!post.liked.length && !post.disliked.length) return null;
  return (
    <div className="cy-ops">
      {post.liked.length > 0 && (
        <p>
          <ThumbsUp size={15} aria-hidden className="cy-ops__good" />
          <span>
            <span className="cy-ops__label">Mais gostou:</span>{' '}
            {post.liked.join(', ').toLowerCase()}
          </span>
        </p>
      )}
      {post.disliked.length > 0 && (
        <p>
          <ThumbsDown size={15} aria-hidden className="cy-ops__bad" />
          <span>
            <span className="cy-ops__label">Menos gostou:</span> {post.disliked.join(', ')}
          </span>
        </p>
      )}
    </div>
  );
}

/** Pílula do item marcado em cima da foto: toca e abre o item. */
function ItemTag({ post }: { post: C.Post }) {
  const { product } = useStore();
  const navigate = useNavigate();
  const it = post.items.map((i) => product(i.id)).find(Boolean);
  if (!it) return null;
  return (
    <button
      type="button"
      className="cy-itemtag"
      onClick={(e) => {
        e.stopPropagation();
        navigate(`/pedir/produto/${it.id}`);
      }}
    >
      <ShoppingBag size={15} aria-hidden />
      <span className="cy-itemtag__name">{it.name}</span>
      <span className="cy-itemtag__price">{itemPriceText(it)}</span>
    </button>
  );
}

/** Curtir, salvar e compartilhar um post (com a resposta do servidor por cima do otimista). */
export function usePostActions(post: C.Post) {
  const need = useNeedAccount();
  const toast = useToast();
  const [pop, setPop] = useState(0);
  const like = useCallback(
    (to = !post.likedByMe) => {
      if (need()) return;
      tap();
      if (to) setPop((n) => n + 1);
      C.patchPost(post.id, (p) => ({
        ...p,
        likedByMe: to,
        likes: Math.max(0, p.likes + (to === p.likedByMe ? 0 : to ? 1 : -1)),
      }));
      C.like(post.id, to).then(
        (r) => C.patchPost(post.id, (p) => ({ ...p, likedByMe: r.liked, likes: r.likes })),
        (e: unknown) => {
          C.patchPost(post.id, (p) => ({
            ...p,
            likedByMe: !to,
            likes: Math.max(0, p.likes + (to ? -1 : 1)),
          }));
          toast(C.errorText(e), 'danger');
        },
      );
    },
    [post.id, post.likedByMe, need, toast],
  );
  const save = useCallback(() => {
    if (need()) return;
    const to = !post.savedByMe;
    tap('select');
    C.patchPost(post.id, (p) => ({ ...p, savedByMe: to }));
    C.savePost(post.id, to).then(
      () => toast(to ? 'Salvo no seu perfil' : 'Tirado dos salvos'),
      (e: unknown) => {
        C.patchPost(post.id, (p) => ({ ...p, savedByMe: !to }));
        toast(C.errorText(e), 'danger');
      },
    );
  }, [post.id, post.savedByMe, need, toast]);
  const share = useCallback(async () => {
    const url = `${window.location.origin}/pedir/post/${post.id}`;
    try {
      if (navigator.share) await navigator.share({ title: `Post de ${post.author.name}`, url });
      else {
        await navigator.clipboard.writeText(url);
        toast('Link copiado');
      }
    } catch {
      /* cancelado */
    }
  }, [post.id, post.author.name, toast]);
  return { like, save, share, pop };
}

/** Mantém o post em dia com o cache (curtiu aqui, aparece igual no feed e no post aberto). */
export function useLivePost(initial: C.Post) {
  const [p, setP] = useState(() => C.cachedPost(initial.id) ?? initial);
  useEffect(() => {
    setP(C.cachedPost(initial.id) ?? initial);
    return C.onPostsChanged(() => {
      const c = C.cachedPost(initial.id);
      if (c) setP(c);
    });
  }, [initial]);
  return p;
}

/** Botões de curtir, comentar, enviar e salvar embaixo da foto. */
export function PostActions({
  post,
  actions,
  onComments,
}: {
  post: C.Post;
  actions: ReturnType<typeof usePostActions>;
  onComments?: (e: MouseEvent<HTMLButtonElement>) => void;
}) {
  return (
    <div className="cy-actions">
      <button
        type="button"
        className="cy-act"
        aria-label={post.likedByMe ? 'Descurtir' : 'Curtir'}
        aria-pressed={post.likedByMe}
        onClick={() => actions.like()}
      >
        <HeartIcon on={post.likedByMe} pop={actions.pop} />
        {post.likes > 0 && (
          <span className="cy-count" key={post.likes}>
            {compactCount(post.likes)}
          </span>
        )}
      </button>
      <button type="button" className="cy-act" aria-label="Comentários" onClick={onComments}>
        <MessageCircle size={24} aria-hidden />
        {post.comments > 0 && (
          <span className="cy-count" key={post.comments}>
            {compactCount(post.comments)}
          </span>
        )}
      </button>
      <button
        type="button"
        className="cy-act"
        aria-label="Enviar para alguém"
        onClick={actions.share}
      >
        <Send size={22} aria-hidden />
      </button>
      <span className="cy-actions__space" />
      <button
        type="button"
        className="cy-act cy-act--save"
        aria-label={post.savedByMe ? 'Tirar dos salvos' : 'Salvar'}
        aria-pressed={post.savedByMe}
        data-on={post.savedByMe || undefined}
        onClick={actions.save}
      >
        <Bookmark size={22} fill={post.savedByMe ? 'currentColor' : 'none'} aria-hidden />
      </button>
    </div>
  );
}

/** Cabeçalho do post: quem postou (toca e abre o perfil), o selo e o menu. */
export function PostHead({
  post,
  menu,
  extra,
}: {
  post: C.Post;
  menu?: ReactNode;
  extra?: ReactNode;
}) {
  const navigate = useNavigate();
  const link = useAuthorLink();
  const store = !!post.author.store;
  return (
    <header className="cy-head">
      <button
        type="button"
        className="cy-head__who"
        onClick={(e) =>
          store
            ? navigate(link(post.author))
            : go(navigate, link(post.author), 'push', { from: e.currentTarget })
        }
      >
        <AuthorAvatar author={post.author} size={38} />
        <span className="cy-head__text">
          <span className="cy-head__name">
            {post.author.name}
            {store ? (
              <BadgeCheck
                size={15}
                className="cy-badge cy-badge--store"
                role="img"
                aria-label="Perfil oficial da loja"
              />
            ) : (
              post.ordered && (
                <BadgeCheck size={15} className="cy-badge" role="img" aria-label="Pediu aqui" />
              )
            )}
          </span>
          <PostMeta post={post} />
        </span>
      </button>
      {extra}
      {menu}
    </header>
  );
}

/** Menu ⋯ do post: apagar (o meu) ou denunciar (de outra pessoa), e copiar o link. */
export function PostMenu({ post, onDeleted }: { post: C.Post; onDeleted?: () => void }) {
  const [open, setOpen] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const need = useNeedAccount();
  const close = () => {
    setOpen(false);
    setReporting(false);
  };
  async function remove() {
    setBusy(true);
    try {
      await C.deletePost(post.id);
      C.dropPost(post.id);
      toast('Post apagado');
      close();
      onDeleted?.();
    } catch (e) {
      toast(C.errorText(e), 'danger');
    } finally {
      setBusy(false);
    }
  }
  async function send(reason: 'spam' | 'ofensivo' | 'falso' | 'outro') {
    setBusy(true);
    try {
      await C.report(post.id, reason);
      toast('Obrigado: a loja vai olhar este post');
      close();
    } catch (e) {
      toast(C.errorText(e), 'danger');
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <button
        type="button"
        className="cy-iconbtn"
        aria-label="Mais opções"
        onClick={() => setOpen(true)}
      >
        <Ellipsis size={20} />
      </button>
      <Modal open={open} title={reporting ? 'Por que denunciar?' : 'Post'} onClose={close}>
        <div className="cy-menu">
          {reporting ? (
            (
              [
                ['falso', 'Não é deste lugar ou é falso'],
                ['ofensivo', 'Ofensivo ou impróprio'],
                ['spam', 'Propaganda ou spam'],
                ['outro', 'Outro motivo'],
              ] as const
            ).map(([k, label]) => (
              <button key={k} type="button" disabled={busy} onClick={() => void send(k)}>
                {label}
              </button>
            ))
          ) : (
            <>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard
                    ?.writeText(`${window.location.origin}/pedir/post/${post.id}`)
                    .then(() => toast('Link copiado'));
                  close();
                }}
              >
                Copiar o link
              </button>
              {post.author.store ? null : post.author.mine ? (
                <button
                  type="button"
                  className="cy-menu__danger"
                  disabled={busy}
                  onClick={() => void remove()}
                >
                  Apagar o post
                </button>
              ) : (
                <button
                  type="button"
                  className="cy-menu__danger"
                  onClick={() => {
                    if (!need()) setReporting(true);
                  }}
                >
                  Denunciar
                </button>
              )}
            </>
          )}
        </div>
      </Modal>
    </>
  );
}

/**
 * Cartão do post no feed e nas listas: foto (toque duplo curte), item marcado, botões, texto e
 * opiniões. Tocar na foto ou nos comentários abre o post, com a foto crescendo até o lugar dela.
 */
export function PostCard({ post: initial, eager }: { post: C.Post; eager?: boolean }) {
  const post = useLivePost(initial);
  const navigate = useNavigate();
  const authorLink = useAuthorLink();
  const actions = usePostActions(post);
  const [big, setBig] = useState(0);
  const [at, setAt] = useState(0);
  const lastTap = useRef(0);
  const timer = useRef<number | undefined>(undefined);
  const media = useRef<HTMLDivElement>(null);
  // Folha dos comentários: monta no primeiro toque no balão e fica montada (fecha animando).
  const [sheet, setSheet] = useState<'off' | 'open' | 'shut'>('off');
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const open = (from?: HTMLElement | null) =>
    go(navigate, `/pedir/post/${post.id}`, 'up', {
      from: from ?? media.current,
      name: mediaName(post.id),
    });
  const onMedia = () => {
    const now = Date.now();
    if (now - lastTap.current < 280) {
      window.clearTimeout(timer.current);
      lastTap.current = 0;
      setBig((n) => n + 1);
      if (!post.likedByMe) actions.like(true);
      return;
    }
    lastTap.current = now;
    timer.current = window.setTimeout(() => open(), 280);
  };
  const many = post.media.length > 1;
  return (
    <article className="cy-post" aria-label={`Post de ${post.author.name}`}>
      <PostHead post={post} menu={<PostMenu post={post} />} />
      <div
        ref={media}
        className="cy-post__media"
        style={{ '--ratio': mediaRatio(post.media[0]) } as CSSProperties}
      >
        <div
          className="cy-carousel"
          // Toque abre o post, toque duplo curte. Pelo teclado e leitor de tela, o post abre pelo
          // botão dos comentários (aqui dentro já há o botão do som: nada de botão em botão).
          onClick={onMedia}
          onScroll={(e) => {
            const el = e.currentTarget;
            setAt(Math.round(el.scrollLeft / (el.clientWidth || 1)));
          }}
        >
          {post.media.map((m, i) => (
            <div className="cy-carousel__slide" key={`${m.imageUrl}-${i}`}>
              <MediaView
                m={m}
                alt={post.caption ?? `Foto de ${post.author.name}`}
                eager={eager && i === 0}
                active={i === at}
              />
            </div>
          ))}
        </div>
        <BigHeart show={big} />
        <ItemTag post={post} />
        {many && (
          <span className="cy-dots" aria-hidden>
            {post.media.map((_, i) => (
              <i key={i} data-on={i === at || undefined} />
            ))}
          </span>
        )}
      </div>
      <PostActions post={post} actions={actions} onComments={() => setSheet('open')} />
      {post.caption && (
        <p className="cy-caption">
          <Link to={authorLink(post.author)} className="cy-caption__who">
            {post.author.name}
          </Link>{' '}
          <MentionText text={post.caption} />
        </p>
      )}
      <Opinions post={post} />
      {post.comments > 0 && (
        <button type="button" className="cy-more" onClick={() => setSheet('open')}>
          {post.comments === 1 ? 'Ver o comentário' : `Ver os ${post.comments} comentários`}
        </button>
      )}
      {sheet !== 'off' && (
        <CommentsSheet post={post} open={sheet === 'open'} onClose={() => setSheet('shut')} />
      )}
    </article>
  );
}

/** Quadrado da grade (perfil, item): a capa do post e o ícone do vídeo. */
export function PostTile({ post, onOpen }: { post: C.Post; onOpen?: () => void }) {
  const navigate = useNavigate();
  const m = post.media[0];
  if (!m) return null;
  const src = sizedMedia(m.imageUrl, 320) ?? m.imageUrl;
  return (
    <button
      type="button"
      className="cy-tile"
      aria-label={`Post de ${post.author.name}`}
      onClick={(e) => {
        C.remember([post]);
        onOpen?.();
        go(navigate, `/pedir/post/${post.id}`, 'up', {
          from: e.currentTarget,
          name: mediaName(post.id),
        });
      }}
    >
      <img src={src} alt="" loading="lazy" decoding="async" draggable={false} />
      {m.videoUrl && (
        <span className="cy-tile__video" aria-hidden>
          <Play size={14} fill="currentColor" />
        </span>
      )}
      {post.media.length > 1 && !m.videoUrl && <span className="cy-tile__many" aria-hidden />}
      {post.hidden && <span className="cy-tile__hidden">Escondido pela loja</span>}
      {post.likes > 0 && (
        <span className="cy-tile__likes" aria-hidden>
          <Heart size={13} fill="currentColor" /> {compactCount(post.likes)}
        </span>
      )}
    </button>
  );
}

/** Esqueleto de um post (só o brilho que passa: nada de piscar a opacidade). */
export function PostSkeleton() {
  return (
    <div className="cy-post cy-post--sk" aria-hidden>
      <div className="cy-head">
        <span className="cy-sk cy-sk--av" />
        <span className="cy-sk cy-sk--line" />
      </div>
      <div className="cy-sk cy-sk--media" />
      <span className="cy-sk cy-sk--line" />
      <span className="cy-sk cy-sk--line cy-sk--short" />
    </div>
  );
}

/** Botão Seguir/Seguindo com a troca animada. */
export function FollowButton({
  handle,
  following,
  onChange,
  size = 'md',
}: {
  handle: string;
  following: boolean;
  onChange?: (following: boolean, followers: number) => void;
  size?: 'sm' | 'md';
}) {
  const need = useNeedAccount();
  const toast = useToast();
  const [on, setOn] = useState(following);
  const [busy, setBusy] = useState(false);
  useEffect(() => setOn(following), [following]);
  return (
    <Button
      variant={on ? 'secondary' : 'primary'}
      size={size === 'sm' ? 'sm' : undefined}
      className="cy-follow"
      data-on={on || undefined}
      disabled={busy}
      onClick={async () => {
        if (need()) return;
        const to = !on;
        tap('select');
        setOn(to);
        setBusy(true);
        try {
          const r = await C.follow(handle, to);
          onChange?.(r.following, r.followers);
        } catch (e) {
          setOn(!to);
          toast(C.errorText(e), 'danger');
        } finally {
          setBusy(false);
        }
      }}
    >
      {on ? 'Seguindo' : 'Seguir'}
    </Button>
  );
}
