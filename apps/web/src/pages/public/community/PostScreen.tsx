import { BadgeCheck, ChevronLeft, ChevronRight, EyeOff, Plus, Receipt } from 'lucide-react';
import { type CSSProperties, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useStore } from '../context';
import { itemPriceText } from '../store';
import { useLayout } from '../sections';
import { Photo } from '../ui';
import * as C from './api';
import { CommentCompose, CommentThreads, scrollToComment } from './Comments';
import { MentionText } from './mentions';
import { back, mediaName } from './motion';
import {
  MediaView,
  mediaRatio,
  Opinions,
  PostActions,
  PostHead,
  PostMenu,
  useLivePost,
  usePostActions,
} from './parts';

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
                  {itemPriceText(p)}
                  {p.rating?.average != null &&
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
  const navigate = useNavigate();
  const layout = useLayout();
  const [replyTo, setReplyTo] = useState<C.Comment | null>(null);
  const [at, setAt] = useState(0);
  const input = useRef<HTMLTextAreaElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const post = useLivePost(data.post);
  const actions = usePostActions(post);
  const { menu } = useStore();
  const canComment = data.allowComments && !!menu.community?.interact;
  const setComments = (fn: (all: C.Comment[]) => C.Comment[]) =>
    setData((d) => (d ? { ...d, comments: fn(d.comments) } : d));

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
        {post.caption && (
          <p className="cy-caption cy-caption--full">
            <MentionText text={post.caption} />
          </p>
        )}
        <OrderLink post={post} />
        <Opinions post={post} />
        <TaggedItems post={post} />
        {layout === 'desktop' && (
          <PostActions post={post} actions={actions} onComments={() => input.current?.focus()} />
        )}
        <h2 className="cy-postpage__title">
          {post.comments ? `Comentários · ${post.comments}` : 'Comentários'}
        </h2>
        <CommentThreads
          post={post}
          comments={data.comments}
          loaded={loaded}
          allow={data.allowComments}
          onReply={(c) => {
            setReplyTo(c);
            input.current?.focus();
          }}
          onRemoved={(id) =>
            setComments((all) => all.filter((c) => c.id !== id && c.parentId !== id))
          }
        />
      </div>
      {canComment && (
        <CommentCompose
          post={post}
          replyTo={replyTo}
          setReplyTo={setReplyTo}
          input={input}
          onSent={(c) => {
            setComments((all) => [...all, c]);
            scrollToComment(list.current, c.id);
          }}
        />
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

/**
 * Pedido ligado ao post (0.316, pedido do David: "vincular o pedido na postagem"): número do
 * pedido com o selo de quem pediu aqui. O autor toca e abre o pedido; para os outros é só o selo.
 */
function OrderLink({ post }: { post: C.Post }) {
  const o = post.order;
  if (!o) return null;
  const body = (
    <>
      <span className="cy-order__icon" aria-hidden>
        <Receipt size={18} />
      </span>
      <span className="cy-order__text">
        <strong>Pedido #{o.number}</strong>
        <small>
          <BadgeCheck size={13} aria-hidden /> Post de quem pediu aqui
        </small>
      </span>
    </>
  );
  return o.id ? (
    <Link className="cy-order" to={`/pedir/pedidos/${o.id}`}>
      {body}
      <span className="cy-order__go">
        Ver pedido <ChevronRight size={16} aria-hidden />
      </span>
    </Link>
  ) : (
    <div className="cy-order">{body}</div>
  );
}
