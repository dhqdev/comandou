import { compactCount } from '@comandou/shared';
import { ArrowUp, BadgeCheck, Heart, Star } from 'lucide-react';
import { type CSSProperties, type FormEvent, useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Modal, useToast } from '../../../design-system';
import { api, ApiError } from '../../../lib/api';
import { useStore } from '../context';
import { type ProductReview, type ReviewsState, when } from '../ProductReviews';
import type { PublicProduct } from '../store';
import { tap } from './motion';
import { Avatar, useNeedAccount } from './parts';
import './item-comments.css';

/**
 * Avaliações do item como comentários (03/12, pedido do David: "quando alguém fizer avaliação ou
 * colocar estrela num item, coloque como se fosse comentário no item"). Cada nota com texto vira
 * um comentário com as estrelas ao lado do nome; no feed, o post do item mostra o balão com a
 * contagem, o comentário mais curtido embaixo e a folha com todos, onde dá para comentar dando a
 * nota ali mesmo. A mesma linha serve à tela do item (ProductReviews).
 */

const cache = new Map<string, ReviewsState>();

/** Avaliações do item, guardadas por item na sessão (o feed não busca duas vezes). */
export function useItemReviews(productId: string, enabled = true) {
  const { account } = useStore();
  const toast = useToast();
  const need = useNeedAccount();
  const me = account?.customer?.id ?? null;
  const [data, setData] = useState<ReviewsState | null>(() => cache.get(productId) ?? null);
  const put = useCallback(
    (fn: (d: ReviewsState) => ReviewsState) =>
      setData((d) => {
        if (!d) return d;
        const n = fn(d);
        cache.set(productId, n);
        return n;
      }),
    [productId],
  );
  const load = useCallback(
    () =>
      api<ReviewsState>(`/store/products/${productId}/reviews`).then(
        (r) => {
          cache.set(productId, r);
          setData(r);
        },
        () => undefined,
      ),
    [productId],
  );
  useEffect(() => {
    if (enabled) void load();
  }, [load, enabled, me]);

  async function like(r: ProductReview) {
    if (need()) return;
    const liked = !r.liked;
    tap();
    const patch = (likes: number, on: boolean) =>
      put((d) => ({
        ...d,
        reviews: d.reviews.map((x) => (x.id === r.id ? { ...x, liked: on, likes } : x)),
      }));
    patch(r.likes + (liked ? 1 : -1), liked);
    try {
      const res = await api<{ liked: boolean; likes: number }>(
        `/store/products/${productId}/reviews/${r.id}/like`,
        { method: 'POST', json: { liked } },
      );
      patch(res.likes, res.liked);
    } catch (e) {
      patch(r.likes, r.liked);
      toast((e as Error).message, 'danger');
    }
  }
  return { data, load, like };
}

/** Estrelinhas da nota ao lado do nome. */
function MiniStars({ value }: { value: number }) {
  return (
    <span className="ic-stars" role="img" aria-label={`Nota ${value} de 5`}>
      {[1, 2, 3, 4, 5].map((i) => (
        <Star key={i} size={11} aria-hidden data-on={i <= value || undefined} />
      ))}
    </span>
  );
}

/** Uma avaliação no jeito de comentário: foto, nome, estrelas, texto, quando e o coração. */
export function ReviewComment({
  r,
  onLike,
  i = 0,
}: {
  r: ProductReview;
  onLike(): void;
  i?: number;
}) {
  const [pop, setPop] = useState(0);
  return (
    <div className="cy-cm ic-cm" style={{ '--i': Math.min(i, 8) } as CSSProperties}>
      <span className="cy-cm__av">
        <Avatar avatar={r.avatar} size={32} />
      </span>
      <div className="cy-cm__body">
        <p className="cy-cm__who">
          <strong>{r.mine ? 'Você' : r.name}</strong>
          <MiniStars value={r.rating} />
          <time dateTime={r.createdAt}>{when(r.createdAt)}</time>
        </p>
        {r.comment ? (
          <p className="cy-cm__text">{r.comment}</p>
        ) : (
          <p className="cy-cm__text ic-cm__only">Deu {r.rating} estrelas</p>
        )}
        {r.ordered && (
          <span className="ic-cm__badge">
            <BadgeCheck size={12} aria-hidden /> Pediu este item
          </span>
        )}
      </div>
      <button
        type="button"
        className="cy-cm__like"
        aria-label={r.liked ? 'Descurtir comentário' : 'Curtir comentário'}
        aria-pressed={r.liked}
        data-on={r.liked || undefined}
        onClick={() => {
          if (!r.liked) setPop((n) => n + 1);
          onLike();
        }}
      >
        <span
          className="cy-heart"
          data-on={r.liked || undefined}
          key={pop}
          data-pop={pop > 0 || undefined}
        >
          <Heart size={14} fill={r.liked ? 'currentColor' : 'none'} aria-hidden />
        </span>
        {r.likes > 0 && <span>{compactCount(r.likes)}</span>}
      </button>
    </div>
  );
}

const LABELS = ['', 'Não gostei', 'Poderia ser melhor', 'Bom', 'Muito bom', 'Amei!'];

/** Campo de comentar com as estrelas em cima: a nota é o que conta, o texto é opcional. */
export function ReviewCompose({
  productId,
  mine,
  onSaved,
}: {
  productId: string;
  mine: ProductReview | null;
  onSaved(): void | Promise<void>;
}) {
  const { account, menu } = useStore();
  const need = useNeedAccount();
  const toast = useToast();
  const [rating, setRating] = useState(mine?.rating ?? 0);
  const [text, setText] = useState(mine?.comment ?? '');
  const [busy, setBusy] = useState(false);
  const [shake, setShake] = useState(0);
  useEffect(() => {
    setRating(mine?.rating ?? 0);
    setText(mine?.comment ?? '');
  }, [mine?.id, mine?.rating, mine?.comment]);
  if (!menu.appearance.accountsEnabled) return null;
  const ready = rating > 0;

  async function send(e: FormEvent) {
    e.preventDefault();
    if (need() || busy) return;
    if (!rating) {
      setShake((n) => n + 1);
      return;
    }
    setBusy(true);
    try {
      await api(`/store/products/${productId}/reviews`, {
        method: 'PUT',
        json: { rating, comment: text.trim() || null },
      });
      tap();
      toast(mine ? 'Comentário atualizado' : 'Obrigado pelo comentário!', 'success');
      await onSaved();
    } catch (err) {
      toast(
        err instanceof ApiError ? err.message : 'Não deu para enviar. Tente de novo.',
        'danger',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="cy-compose ic-compose" onSubmit={send}>
      <div
        className="ic-rate"
        role="radiogroup"
        aria-label="Sua nota"
        key={shake}
        data-shake={shake > 0 || undefined}
      >
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={rating === n}
            aria-label={`${n} ${n === 1 ? 'estrela' : 'estrelas'}`}
            data-on={n <= rating || undefined}
            style={{ '--n': n } as CSSProperties}
            onClick={() => {
              if (need()) return;
              tap();
              setRating(n);
            }}
          >
            <Star size={22} aria-hidden />
          </button>
        ))}
        <span className="ic-rate__label" aria-live="polite">
          {rating ? LABELS[rating] : 'Sua nota'}
        </span>
      </div>
      <div className="cy-compose__row">
        <label className="cy-compose__field">
          <span className="cm-sr-only">Escreva um comentário</span>
          <textarea
            rows={1}
            maxLength={500}
            value={text}
            placeholder={
              account?.customer ? 'Conte o que achou…' : 'Entre na sua conta para comentar'
            }
            onFocus={() => {
              if (!account?.customer) need();
            }}
            onChange={(e) => setText(e.target.value)}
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
            data-ready={ready || undefined}
            disabled={busy}
          >
            <ArrowUp size={18} strokeWidth={2.4} />
          </button>
        </label>
      </div>
    </form>
  );
}

/** Lista das avaliações como comentários (com o vazio animado). */
export function ReviewCommentList({
  data,
  onLike,
}: {
  data: ReviewsState | null;
  onLike(r: ProductReview): void;
}) {
  if (!data)
    return (
      <div className="cy-cmwait" aria-busy="true">
        <span className="cy-sk cy-sk--line" />
        <span className="cy-sk cy-sk--line" />
      </div>
    );
  if (!data.reviews.length)
    return (
      <div className="cy-cmnone">
        <span aria-hidden>⭐</span>
        <strong>Ainda sem comentários</strong>
        <small>Dê a sua nota e conte o que achou.</small>
      </div>
    );
  return (
    <div className="ic-list">
      {data.reviews.map((r, i) => (
        <ReviewComment key={r.id} r={r} i={i} onLike={() => onLike(r)} />
      ))}
    </div>
  );
}

/** Folha dos comentários do item: sobe de baixo, com a nota média no topo. */
export function ItemCommentsSheet({
  product,
  open,
  onClose,
}: {
  product: PublicProduct;
  open: boolean;
  onClose(): void;
}) {
  const { data, load, like } = useItemReviews(product.id);
  const count = data?.count ?? product.rating?.count ?? 0;
  // Fora do post (no fim da página): dentro dele, o post de baixo desenhava por cima da folha no
  // iPhone (03/12).
  return createPortal(
    <Modal
      open={open}
      title={count ? `Comentários · ${compactCount(count)}` : 'Comentários'}
      onClose={onClose}
      className="cy-cmsheet"
      footer={<ReviewCompose productId={product.id} mine={data?.mine ?? null} onSaved={load} />}
    >
      <div className="cy-cmsheet__list">
        {data && data.average !== null && data.count > 0 && (
          <div className="ic-avg">
            <strong>
              {data.average.toLocaleString('pt-BR', {
                minimumFractionDigits: 1,
                maximumFractionDigits: 1,
              })}
            </strong>
            <MiniStars value={Math.round(data.average)} />
            <small>
              {data.count} {data.count === 1 ? 'nota' : 'notas'}
            </small>
          </div>
        )}
        <ReviewCommentList data={data} onLike={(r) => void like(r)} />
      </div>
    </Modal>,
    document.body,
  );
}

/**
 * Embaixo do post do item no feed: o comentário mais curtido (com texto) e o "Ver os N
 * comentários", como no Instagram. A busca só acontece quando o post chega perto da tela.
 */
export function ItemCommentsPreview({
  product,
  visible,
  onOpen,
}: {
  product: PublicProduct;
  visible: boolean;
  onOpen(): void;
}) {
  const { data } = useItemReviews(product.id, visible && !!product.rating?.count);
  const count = data?.count ?? product.rating?.count ?? 0;
  const top =
    data?.reviews
      .filter((r) => r.comment)
      .reduce<ProductReview | null>((a, r) => (!a || r.likes > a.likes ? r : a), null) ?? null;
  if (!count) return null;
  return (
    <div className="ic-preview">
      {top && (
        <button type="button" className="ic-preview__top" onClick={onOpen}>
          <strong>{top.mine ? 'Você' : top.name}</strong>
          <MiniStars value={top.rating} />
          <span>{top.comment}</span>
        </button>
      )}
      <button type="button" className="cy-more" onClick={onOpen}>
        {count === 1 ? 'Ver 1 comentário' : `Ver os ${compactCount(count)} comentários`}
      </button>
    </div>
  );
}
