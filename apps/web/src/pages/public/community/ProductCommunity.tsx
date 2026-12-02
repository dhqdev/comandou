import { Camera, ChevronRight, Star, ThumbsDown, ThumbsUp } from 'lucide-react';
import { type CSSProperties, useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { useStore } from '../context';
import * as C from './api';
import { go } from './motion';
import { PostCard, PostTile } from './parts';

/**
 * "Do pessoal" no item (0.301): a nota dos posts, o que mais e o que menos gostam (em barras), a
 * grade com as fotos e os vídeos dos clientes e os posts mais novos. Sem posts, um convite para
 * ser o primeiro.
 */
export function ProductCommunity({ productId, name }: { productId: string; name: string }) {
  const { menu } = useStore();
  const navigate = useNavigate();
  const [d, setD] = useState<C.ProductCommunity | null>(null);
  const [all, setAll] = useState(false);
  useEffect(() => {
    setD(null);
    C.productCommunity(productId).then(
      (r) => {
        C.remember(r.posts);
        setD(r);
      },
      () => setD(null),
    );
  }, [productId]);
  if (!menu.community?.showOnItem || !d) return null;
  const invite = menu.community.interact && (
    <button
      type="button"
      className="cy-pc__post"
      onClick={() => go(navigate, `/pedir/publicar?item=${productId}`, 'up')}
    >
      <Camera size={17} aria-hidden />
      {d.count ? 'Postar sobre este item' : 'Seja o primeiro a postar'}
    </button>
  );
  if (!d.count)
    return (
      <section className="cy-pc cy-pc--empty" aria-label="Fotos e opinião dos clientes">
        <p>
          Ainda sem fotos de clientes de <strong>{name}</strong>.
        </p>
        {invite}
      </section>
    );
  const max = Math.max(1, ...d.opinions.map((o) => o.pct));
  return (
    <section className="cy-pc" aria-labelledby={`cy-pc-${productId}`}>
      <div className="cy-pc__head">
        <h2 className="cy-pc__title" id={`cy-pc-${productId}`}>
          Do pessoal
        </h2>
        <span className="cy-pc__sum">
          {d.average !== null && (
            <>
              <Star size={14} fill="currentColor" aria-hidden />
              <b>{d.average.toLocaleString('pt-BR', { minimumFractionDigits: 1 })}</b>
              <i aria-hidden>·</i>
            </>
          )}
          {d.count} {d.count === 1 ? 'post' : 'posts'}
        </span>
      </div>
      {d.opinions.length > 0 && (
        <ul className="cy-pc__ops">
          {d.opinions.map((o, i) => (
            <li key={`${o.good}-${o.tag}`} style={{ '--i': i } as CSSProperties}>
              {o.good ? (
                <ThumbsUp size={15} className="cy-ops__good" role="img" aria-label="Elogio" />
              ) : (
                <ThumbsDown size={15} className="cy-ops__bad" role="img" aria-label="Crítica" />
              )}
              <span className="cy-pc__tag">{o.tag}</span>
              <span className="cy-pc__bar" aria-hidden>
                <i
                  data-good={o.good || undefined}
                  style={{ '--w': o.pct / max } as CSSProperties}
                />
              </span>
              <span className="cy-pc__pct">{o.pct}%</span>
            </li>
          ))}
        </ul>
      )}
      {d.media.length > 0 && (
        <>
          <div className="cy-pc__sub">
            <h3>Fotos e vídeos de clientes</h3>
            {menu.community.showWatch && (
              <button
                type="button"
                className="cy-pc__more"
                onClick={() => {
                  const cat = menu.categories.find((c) =>
                    c.products.some((p) => p.id === productId),
                  );
                  if (cat) go(navigate, `/pedir/assistir/${cat.id}`, 'zoom');
                }}
              >
                Assistir <ChevronRight size={15} aria-hidden />
              </button>
            )}
          </div>
          <div className="cy-grid cy-grid--compact">
            {d.posts.slice(0, 6).map((p) => (
              <PostTile key={p.id} post={p} />
            ))}
          </div>
        </>
      )}
      {d.posts.length > 0 && (
        <>
          {all ? (
            <div className="cy-pc__posts">
              {d.posts.slice(0, 3).map((p) => (
                <PostCard key={p.id} post={p} />
              ))}
            </div>
          ) : (
            <button type="button" className="cy-pc__toggle" onClick={() => setAll(true)}>
              Ver o que o pessoal escreveu
            </button>
          )}
        </>
      )}
      {invite}
    </section>
  );
}
