import { compactCount, COMMUNITY_LIMITS, postAge } from '@comandou/shared';
import { ArrowUp, ChevronLeft, EyeOff, Heart, Plus } from 'lucide-react';
import { type CSSProperties, type FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useToast } from '../../../design-system';
import { brl } from '../../../lib/money';
import { useStore } from '../context';
import { useLayout } from '../sections';
import { Photo } from '../ui';
import * as C from './api';
import { back, go, mediaName, tap } from './motion';
import {
  Avatar,
  MediaView,
  mediaRatio,
  Opinions,
  PostActions,
  PostHead,
  PostMenu,
  useLivePost,
  useMine,
  useNeedAccount,
  usePostActions,
} from './parts';

/** Comentário com o coração, o Responder e o Apagar (do autor e do dono do post). */
function CommentRow({
  c,
  canDelete,
  onReply,
  onDeleted,
}: {
  c: C.Comment;
  canDelete: boolean;
  onReply(): void;
  onDeleted(): void;
}) {
  const { menu } = useStore();
  const need = useNeedAccount();
  const toast = useToast();
  const navigate = useNavigate();
  const [liked, setLiked] = useState(c.likedByMe);
  const [likes, setLikes] = useState(c.likes);
  const [pop, setPop] = useState(0);
  return (
    <div
      className="cy-cm"
      data-reply={c.parentId ? true : undefined}
      data-house={c.house || undefined}
    >
      {c.house ? (
        <Photo src={menu.restaurant.logoUrl} alt="" className="cy-cm__logo" w={320} />
      ) : (
        <button
          type="button"
          className="cy-cm__av"
          aria-label={`Perfil de ${c.author!.name}`}
          onClick={() => go(navigate, `/pedir/perfil/${c.author!.handle}`, 'push')}
        >
          <Avatar avatar={c.author!.avatar} size={32} />
        </button>
      )}
      <div className="cy-cm__body">
        <p className="cy-cm__who">
          <strong>{c.house ? menu.restaurant.name : c.author!.name}</strong>
          {c.house && <span className="cy-cm__house">Resposta da casa</span>}
          <time dateTime={c.createdAt}>{postAge(c.createdAt)}</time>
        </p>
        <p className="cy-cm__text">{c.body}</p>
        <div className="cy-cm__tools">
          {menu.community?.interact && (
            <button type="button" onClick={onReply}>
              Responder
            </button>
          )}
          {canDelete && (
            <button
              type="button"
              onClick={async () => {
                try {
                  await C.deleteComment(c.id);
                  onDeleted();
                } catch (e) {
                  toast(C.errorText(e), 'danger');
                }
              }}
            >
              Apagar
            </button>
          )}
        </div>
      </div>
      <button
        type="button"
        className="cy-cm__like"
        aria-label={liked ? 'Descurtir comentário' : 'Curtir comentário'}
        aria-pressed={liked}
        data-on={liked || undefined}
        onClick={() => {
          if (need()) return;
          const to = !liked;
          tap();
          if (to) setPop((n) => n + 1);
          setLiked(to);
          setLikes((n) => Math.max(0, n + (to ? 1 : -1)));
          C.likeComment(c.id, to).then(
            (r) => setLikes(r.likes),
            () => {
              setLiked(!to);
              setLikes((n) => Math.max(0, n + (to ? -1 : 1)));
            },
          );
        }}
      >
        <span
          className="cy-heart"
          data-on={liked || undefined}
          key={pop}
          data-pop={pop > 0 || undefined}
        >
          <Heart size={15} fill={liked ? 'currentColor' : 'none'} aria-hidden />
        </span>
        {likes > 0 && <span>{compactCount(likes)}</span>}
      </button>
    </div>
  );
}

/** O item marcado no post, com o Adicionar (abre o item quando tem opções). */
function TaggedItems({ post }: { post: C.Post }) {
  const { product, addToCart } = useStore();
  const navigate = useNavigate();
  const items = post.items.map((i) => product(i.id)).filter((p) => !!p);
  if (!items.length) return null;
  return (
    <div className="cy-tagged">
      {items.map((p) => {
        const simple = !p.optionGroups?.length && !p.soldByWeight;
        return (
          <div key={p.id} className="cy-tagged__row">
            <button
              type="button"
              className="cy-tagged__open"
              onClick={() => navigate(`/pedir/produto/${p.id}`)}
            >
              <Photo src={p.imageUrl} alt="" className="cy-tagged__photo" w={320} />
              <span>
                <strong>{p.name}</strong>
                <small>
                  {brl(p.price)}
                  {p.rating &&
                    ` · ★ ${p.rating.average.toLocaleString('pt-BR', { minimumFractionDigits: 1 })}`}
                </small>
              </span>
            </button>
            <button
              type="button"
              className="cy-tagged__add"
              disabled={p.soldOut}
              aria-label={`Adicionar ${p.name}`}
              onClick={(e) =>
                simple
                  ? addToCart(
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
                      e.currentTarget,
                    )
                  : navigate(`/pedir/produto/${p.id}`)
              }
            >
              {p.soldOut ? 'Esgotado' : <Plus size={18} strokeWidth={2.4} />}
            </button>
          </div>
        );
      })}
    </div>
  );
}

/**
 * Post aberto (`/pedir/post/:id`): a foto cresce do cartão até aqui, com os comentários embaixo
 * (no notebook, ao lado) e o campo de comentar preso no pé. Respostas ficam embaixo do
 * comentário, e a loja aparece como "Resposta da casa".
 */
export function PostScreen() {
  const { id = '' } = useParams();
  const { menu } = useStore();
  const navigate = useNavigate();
  const cached = C.cachedPost(id);
  const [data, setData] = useState<PostData | null>(
    cached ? { post: cached, comments: [], allowComments: !!menu.community?.allowComments } : null,
  );
  const [loaded, setLoaded] = useState(false);
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    let alive = true;
    C.getPost(id).then(
      (r) => {
        if (!alive) return;
        C.remember([r.post]);
        setData(r);
        setLoaded(true);
      },
      () => alive && setMissing(true),
    );
    return () => {
      alive = false;
    };
  }, [id]);
  if (!data)
    return (
      <div className="cy-page">
        <div className="cy-topbar">
          <button
            type="button"
            className="cy-iconbtn"
            aria-label="Voltar"
            onClick={() => back(navigate, '/pedir')}
          >
            <ChevronLeft size={22} />
          </button>
          <strong>Post</strong>
        </div>
        {missing ? (
          <div className="cy-empty">
            <strong>Este post não está mais disponível</strong>
            <span>Pode ter sido apagado por quem postou ou escondido pela loja.</span>
          </div>
        ) : (
          <div className="cy-sk cy-sk--media" />
        )}
      </div>
    );
  return <PostView data={data} setData={setData} loaded={loaded} />;
}

type PostData = { post: C.Post; comments: C.Comment[]; allowComments: boolean };

function PostView({
  data,
  setData,
  loaded,
}: {
  data: PostData;
  setData: (fn: (d: PostData | null) => PostData | null) => void;
  loaded: boolean;
}) {
  const { menu, account } = useStore();
  const navigate = useNavigate();
  const layout = useLayout();
  const toast = useToast();
  const need = useNeedAccount();
  const mine = useMine(!!account?.customer);
  const [draft, setDraft] = useState('');
  const [replyTo, setReplyTo] = useState<C.Comment | null>(null);
  const [sending, setSending] = useState(false);
  const [at, setAt] = useState(0);
  const input = useRef<HTMLTextAreaElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const post = useLivePost(data.post);
  const actions = usePostActions(post);
  const threads = useMemo(() => {
    const top = data.comments.filter((c) => !c.parentId);
    return top.map((c) => ({ c, replies: data.comments.filter((r) => r.parentId === c.id) }));
  }, [data.comments]);

  const canComment = data.allowComments && !!menu.community?.interact;
  async function send(e: FormEvent) {
    e.preventDefault();
    const text = draft.trim();
    if (!text || sending) return;
    if (need()) return;
    setSending(true);
    try {
      const r = await C.comment(post.id, text, replyTo?.id ?? null);
      setDraft('');
      setReplyTo(null);
      setData((d) => (d ? { ...d, comments: [...d.comments, r.comment] } : d));
      C.patchPost(post.id, (p) => ({ ...p, comments: r.count }));
      requestAnimationFrame(() =>
        list.current
          ?.querySelector(`[data-id="${r.comment.id}"]`)
          ?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }),
      );
    } catch (err) {
      toast(C.errorText(err), 'danger');
    } finally {
      setSending(false);
    }
  }
  const removeComment = (cid: string) => {
    setData((d) =>
      d ? { ...d, comments: d.comments.filter((c) => c.id !== cid && c.parentId !== cid) } : d,
    );
    C.patchPost(post.id, (p) => ({ ...p, comments: Math.max(0, p.comments - 1) }));
  };

  const media = (
    <div
      className="cy-postpage__media"
      style={
        {
          viewTransitionName: mediaName(post.id),
          '--ratio': mediaRatio(post.media[0]),
        } as CSSProperties
      }
    >
      <div
        className="cy-carousel"
        onScroll={(e) =>
          setAt(Math.round(e.currentTarget.scrollLeft / (e.currentTarget.clientWidth || 1)))
        }
      >
        {post.media.map((m, i) => (
          <div className="cy-carousel__slide" key={`${m.imageUrl}-${i}`}>
            <MediaView
              m={m}
              alt={post.caption ?? `Foto de ${post.author.name}`}
              full
              eager={i === 0}
              active={i === at}
              fit={layout === 'desktop' ? 'contain' : 'cover'}
            />
          </div>
        ))}
      </div>
      {post.media.length > 1 && (
        <span className="cy-dots" aria-hidden>
          {post.media.map((_, i) => (
            <i key={i} data-on={i === at || undefined} />
          ))}
        </span>
      )}
    </div>
  );

  const details = (
    <div className="cy-postpage__side">
      <PostHead
        post={post}
        menu={<PostMenu post={post} onDeleted={() => back(navigate, '/pedir')} />}
      />
      {post.hidden && (
        <p className="cy-hiddennote">
          <EyeOff size={15} aria-hidden /> A loja escondeu este post do cardápio. Só você vê.
        </p>
      )}
      <div ref={list} className="cy-postpage__scroll">
        {post.caption && <p className="cy-caption cy-caption--full">{post.caption}</p>}
        <Opinions post={post} />
        <TaggedItems post={post} />
        {layout === 'desktop' && (
          <PostActions post={post} actions={actions} onComments={() => input.current?.focus()} />
        )}
        <h2 className="cy-postpage__title">
          {post.comments ? `Comentários · ${post.comments}` : 'Comentários'}
        </h2>
        {loaded && !threads.length && (
          <p className="cy-postpage__none">
            {data.allowComments
              ? 'Ninguém comentou ainda.'
              : 'Os comentários estão desligados nesta loja.'}
          </p>
        )}
        {!loaded && <span className="cy-sk cy-sk--line" />}
        {threads.map(({ c, replies }) => (
          <div key={c.id} className="cy-thread">
            <div data-id={c.id}>
              <CommentRow
                c={c}
                canDelete={!c.house && (!!c.author?.mine || post.author.mine)}
                onReply={() => {
                  setReplyTo(c);
                  input.current?.focus();
                }}
                onDeleted={() => removeComment(c.id)}
              />
            </div>
            {replies.map((r) => (
              <div key={r.id} data-id={r.id}>
                <CommentRow
                  c={r}
                  canDelete={!r.house && (!!r.author?.mine || post.author.mine)}
                  onReply={() => {
                    setReplyTo(c);
                    input.current?.focus();
                  }}
                  onDeleted={() => removeComment(r.id)}
                />
              </div>
            ))}
          </div>
        ))}
      </div>
      {canComment && (
        <form className="cy-compose" onSubmit={send}>
          {replyTo && (
            <p className="cy-compose__reply">
              Respondendo a {replyTo.house ? menu.restaurant.name : replyTo.author?.name}
              <button type="button" onClick={() => setReplyTo(null)}>
                Cancelar
              </button>
            </p>
          )}
          <div className="cy-compose__row">
            {mine?.profile ? <Avatar avatar={mine.profile.avatar} size={34} /> : null}
            <label className="cy-compose__field">
              <span className="cm-sr-only">Escreva um comentário</span>
              <textarea
                ref={input}
                rows={1}
                maxLength={COMMUNITY_LIMITS.comment}
                value={draft}
                placeholder={
                  account?.customer ? 'Comente algo…' : 'Entre na sua conta para comentar'
                }
                onFocus={() => {
                  if (!account?.customer) need();
                }}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    e.currentTarget.form?.requestSubmit();
                  }
                }}
              />
              <button
                type="submit"
                className="cy-compose__send"
                aria-label="Enviar comentário"
                data-ready={draft.trim() ? true : undefined}
                disabled={!draft.trim() || sending}
              >
                <ArrowUp size={18} strokeWidth={2.4} />
              </button>
            </label>
          </div>
        </form>
      )}
    </div>
  );

  return (
    <div className="cy-page cy-postpage" data-layout={layout}>
      <div className="cy-topbar">
        <button
          type="button"
          className="cy-iconbtn"
          aria-label="Voltar"
          onClick={() => back(navigate, '/pedir')}
        >
          <ChevronLeft size={22} />
        </button>
        <strong>Post</strong>
      </div>
      <div className="cy-postpage__grid">
        <div className="cy-postpage__left">
          {media}
          {layout !== 'desktop' && (
            <PostActions post={post} actions={actions} onComments={() => input.current?.focus()} />
          )}
        </div>
        {details}
      </div>
    </div>
  );
}
