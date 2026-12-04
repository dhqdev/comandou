import { createPortal } from 'react-dom';
import {
  compactCount,
  COMMUNITY_LIMITS,
  OFFENSIVE_MESSAGE,
  offensiveWordIn,
  postAge,
} from '@comandou/shared';
import { ArrowUp, Heart } from 'lucide-react';
import {
  type CSSProperties,
  type FormEvent,
  type RefObject,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useNavigate } from 'react-router';
import { Modal, useToast } from '../../../design-system';
import { useStore } from '../context';
import { Photo } from '../ui';
import * as C from './api';
import { MentionText, useMentionPicker } from './mentions';
import { go, tap } from './motion';
import { Avatar, useMine, useNeedAccount } from './parts';

/**
 * Comentários do post (03/12, pedido do David: "quando eu clico em comentários ele quebra um pouco
 * pra cima"). A lista e o campo de comentar ficam aqui e servem ao post aberto e à folha de
 * comentários do feed: no feed, o balão abre a folha que sobe de baixo (como no Instagram), sem
 * trocar de tela; antes ele abria o post com a foto crescendo a partir do botãozinho.
 */

/** Comentário com o coração, o Responder e o Apagar (do autor e do dono do post). */
export function CommentRow({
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
        <p className="cy-cm__text">
          <MentionText text={c.body} />
        </p>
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

/** Comentários de um post: os que já vieram e a busca dos que faltam. */
export function useComments(postId: string, seed?: { comments: C.Comment[]; allow: boolean }) {
  const { menu } = useStore();
  const [comments, setComments] = useState<C.Comment[]>(seed?.comments ?? []);
  const [allow, setAllow] = useState(seed?.allow ?? !!menu.community?.allowComments);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    if (seed) return;
    let alive = true;
    C.getPost(postId).then(
      (r) => {
        if (!alive) return;
        C.remember([r.post]);
        setComments(r.comments);
        setAllow(r.allowComments);
        setLoaded(true);
      },
      () => alive && setLoaded(true),
    );
    return () => {
      alive = false;
    };
  }, [postId, seed]);
  return { comments, setComments, allow, loaded: seed ? true : loaded };
}

/** A lista: cada comentário com as respostas embaixo. */
export function CommentThreads({
  post,
  comments,
  loaded,
  allow,
  onReply,
  onRemoved,
}: {
  post: C.Post;
  comments: C.Comment[];
  loaded: boolean;
  allow: boolean;
  onReply(c: C.Comment): void;
  onRemoved(id: string): void;
}) {
  const threads = useMemo(() => {
    const top = comments.filter((c) => !c.parentId);
    return top.map((c) => ({ c, replies: comments.filter((r) => r.parentId === c.id) }));
  }, [comments]);
  const remove = (id: string) => {
    C.patchPost(post.id, (p) => ({ ...p, comments: Math.max(0, p.comments - 1) }));
    onRemoved(id);
  };
  if (!loaded)
    return (
      <div className="cy-cmwait" aria-hidden>
        <span className="cy-sk cy-sk--line" />
        <span className="cy-sk cy-sk--line cy-sk--short" />
      </div>
    );
  if (!threads.length)
    return (
      <div className="cy-cmnone">
        <span className="cy-cmnone__icon" aria-hidden>
          💬
        </span>
        <strong>{allow ? 'Ainda sem comentários' : 'Comentários desligados'}</strong>
        {allow && <span>Seja o primeiro a comentar.</span>}
      </div>
    );
  return (
    <>
      {threads.map(({ c, replies }, i) => (
        <div key={c.id} className="cy-thread" style={{ '--i': Math.min(i, 8) } as CSSProperties}>
          <div data-id={c.id}>
            <CommentRow
              c={c}
              canDelete={!c.house && (!!c.author?.mine || post.author.mine)}
              onReply={() => onReply(c)}
              onDeleted={() => remove(c.id)}
            />
          </div>
          {replies.map((r) => (
            <div key={r.id} data-id={r.id}>
              <CommentRow
                c={r}
                canDelete={!r.house && (!!r.author?.mine || post.author.mine)}
                onReply={() => onReply(c)}
                onDeleted={() => remove(r.id)}
              />
            </div>
          ))}
        </div>
      ))}
    </>
  );
}

/** Emojis de um toque em cima do campo (folha do Assistir). */
const QUICK_EMOJIS = ['❤️', '🙌', '🔥', '👏', '😢', '😍', '😮', '😂'];

/** Campo de comentar (com o "Respondendo a…"). */
export function CommentCompose({
  post,
  replyTo,
  setReplyTo,
  input,
  onSent,
  emojis,
}: {
  post: C.Post;
  replyTo: C.Comment | null;
  setReplyTo(c: C.Comment | null): void;
  input: RefObject<HTMLTextAreaElement | null>;
  onSent(c: C.Comment): void;
  emojis?: boolean;
}) {
  const { menu, account } = useStore();
  const toast = useToast();
  const need = useNeedAccount();
  const mine = useMine(!!account?.customer);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const at = useMentionPicker(draft, setDraft, input, 'above');
  async function send(e: FormEvent) {
    e.preventDefault();
    const text = draft.trim();
    if (!text || sending) return;
    if (need()) return;
    // Palavrão ou ofensa: avisa na hora (a API confere de novo).
    if (offensiveWordIn(text)) {
      tap('error');
      return toast(OFFENSIVE_MESSAGE, 'danger');
    }
    setSending(true);
    try {
      const r = await C.comment(post.id, text, replyTo?.id ?? null);
      tap('send');
      setDraft('');
      setReplyTo(null);
      C.patchPost(post.id, (p) => ({ ...p, comments: r.count }));
      onSent(r.comment);
    } catch (err) {
      toast(C.errorText(err), 'danger');
    } finally {
      setSending(false);
    }
  }
  return (
    <form className="cy-compose" onSubmit={send}>
      {at.picker}
      {replyTo && (
        <p className="cy-compose__reply">
          Respondendo a {replyTo.house ? menu.restaurant.name : replyTo.author?.name}
          <button type="button" onClick={() => setReplyTo(null)}>
            Cancelar
          </button>
        </p>
      )}
      {emojis && (
        <div className="cy-emojis" role="group" aria-label="Emojis">
          {QUICK_EMOJIS.map((e) => (
            <button
              key={e}
              type="button"
              {...keepFocus}
              aria-label={`Inserir ${e}`}
              onClick={() => {
                if (!account?.customer) return void need();
                tap('select');
                setDraft((d) => d + e);
              }}
            >
              {e}
            </button>
          ))}
        </div>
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
              account?.customer ? 'Comente ou marque com @…' : 'Entre na sua conta para comentar'
            }
            onFocus={() => {
              if (!account?.customer) need();
            }}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (at.onKeyDown(e)) return;
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                e.currentTarget.form?.requestSubmit();
              }
            }}
          />
          <button
            type="submit"
            className="cy-compose__send"
            {...keepFocus}
            aria-label="Enviar comentário"
            data-ready={draft.trim() ? true : undefined}
            disabled={!draft.trim() || sending}
          >
            <ArrowUp size={18} strokeWidth={2.4} />
          </button>
        </label>
      </div>
    </form>
  );
}

/**
 * Rola só a caixa que tem a lista até `el` (0.319). O `scrollIntoView` também rolava a página e a
 * parte visível do iPhone com o teclado aberto, e a folha dos comentários encolhia ao enviar.
 */
export function scrollWithin(el: Element | null | undefined) {
  if (!(el instanceof HTMLElement)) return;
  let box = el.parentElement;
  while (box && !/(auto|scroll)/.test(getComputedStyle(box).overflowY)) box = box.parentElement;
  if (!box) return;
  const r = el.getBoundingClientRect();
  const b = box.getBoundingClientRect();
  const delta =
    r.bottom > b.bottom ? r.bottom - b.bottom + 8 : r.top < b.top ? r.top - b.top - 8 : 0;
  if (delta) box.scrollBy({ top: delta, behavior: 'smooth' });
}

/** Rola até o comentário novo (depois de ele aparecer). */
export function scrollToComment(list: HTMLElement | null, id: string) {
  requestAnimationFrame(() => scrollWithin(list?.querySelector(`[data-id="${id}"]`)));
}

/** Botão de enviar que não tira o foco do campo: o teclado do iPhone fica aberto ao enviar. */
export const keepFocus = { onPointerDown: (e: { preventDefault(): void }) => e.preventDefault() };

/**
 * Folha de comentários do feed: sobe de baixo por cima do feed (arrastar para baixo fecha) com a
 * lista e o campo de comentar preso no pé. Quem usa só monta a folha depois do primeiro toque no
 * balão (a busca dos comentários acontece aí, não para cada post do feed).
 */
export function CommentsSheet({
  post,
  open,
  onClose,
  className,
  emojis,
}: {
  post: C.Post;
  open: boolean;
  onClose(): void;
  /** Classe a mais na folha (Assistir: `cy-cmsheet--watch`). */
  className?: string;
  /** Fileira de emojis de um toque em cima do campo (como no Instagram). */
  emojis?: boolean;
}) {
  const { menu } = useStore();
  const [replyTo, setReplyTo] = useState<C.Comment | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const t = useComments(post.id);
  const { setComments } = t;
  return createPortal(
    <Modal
      open={open}
      title={post.comments ? `Comentários · ${compactCount(post.comments)}` : 'Comentários'}
      onClose={onClose}
      className={className ? `cy-cmsheet ${className}` : 'cy-cmsheet'}
      footer={
        menu.community?.interact && t.allow ? (
          <CommentCompose
            post={post}
            replyTo={replyTo}
            setReplyTo={setReplyTo}
            input={input}
            emojis={emojis}
            onSent={(c) => {
              setComments((all) => [...all, c]);
              scrollToComment(list.current, c.id);
            }}
          />
        ) : undefined
      }
    >
      <div ref={list} className="cy-cmsheet__list">
        <CommentThreads
          post={post}
          comments={t.comments}
          loaded={t.loaded}
          allow={t.allow}
          onReply={(c) => {
            setReplyTo(c);
            input.current?.focus();
          }}
          onRemoved={(id) =>
            setComments((all) => all.filter((c) => c.id !== id && c.parentId !== id))
          }
        />
      </div>
    </Modal>,
    document.body,
  );
}
