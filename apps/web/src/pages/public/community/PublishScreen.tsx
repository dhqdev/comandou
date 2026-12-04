import { COMMUNITY_LIMITS, OFFENSIVE_MESSAGE, offensiveWordIn } from '@comandou/shared';
import { haptic } from '../../../lib/haptics';
import {
  Camera,
  Check,
  ChevronLeft,
  Globe,
  Receipt,
  Play,
  Search,
  Star,
  ThumbsDown,
  ThumbsUp,
  X,
} from 'lucide-react';
import { type CSSProperties, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { Button, Modal, useToast } from '../../../design-system';
import { shrinkImage } from '../../../lib/media';
import { useStore } from '../context';
import { Photo } from '../ui';
import * as C from './api';
import { useMentionPicker } from './mentions';
import { back, go } from './motion';
import { refreshMine, useMine, useNeedAccount } from './parts';

/** Arquivo escolhido: a prévia local, o envio (com progresso) e o que a API devolveu. */
interface Pick {
  key: string;
  kind: 'image' | 'video';
  preview: string;
  progress: number;
  error: string | null;
  imageId?: string;
  videoId?: string;
  width?: number;
  height?: number;
  durationMs?: number;
}

const VIDEO_EXT = /\.(mp4|m4v|mov)$/i;
const isVideo = (f: File) =>
  f.type === 'video/mp4' || f.type === 'video/quicktime' || (!f.type && VIDEO_EXT.test(f.name));

/** Duração, tamanho e a capa (um quadro do começo) do vídeo, lidos no próprio aparelho. */
function readVideo(file: File): Promise<{ ms: number; poster: Blob; w: number; h: number }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const v = document.createElement('video');
    v.muted = true;
    v.playsInline = true;
    v.preload = 'auto';
    v.src = url;
    const fail = (msg: string) => {
      URL.revokeObjectURL(url);
      reject(new Error(msg));
    };
    const timer = window.setTimeout(
      () => fail('Este vídeo não abriu aqui; grave em MP4 ou envie uma foto'),
      15_000,
    );
    v.onerror = () => {
      window.clearTimeout(timer);
      fail('Este vídeo não abriu aqui; grave em MP4 ou envie uma foto');
    };
    v.onloadedmetadata = () => {
      if (!Number.isFinite(v.duration) || v.duration * 1000 > COMMUNITY_LIMITS.videoMs) {
        window.clearTimeout(timer);
        fail('O vídeo pode ter até 30 segundos: corte e tente de novo');
        return;
      }
      v.currentTime = Math.min(0.15, v.duration / 2);
    };
    v.onseeked = () => {
      window.clearTimeout(timer);
      const scale = Math.min(1, 1080 / Math.max(v.videoWidth, v.videoHeight));
      const w = Math.max(1, Math.round(v.videoWidth * scale));
      const h = Math.max(1, Math.round(v.videoHeight * scale));
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const g = c.getContext('2d');
      if (!g) return fail('Seu navegador não conseguiu ler o vídeo');
      g.drawImage(v, 0, 0, w, h);
      c.toBlob(
        (b) => {
          URL.revokeObjectURL(url);
          if (!b) return reject(new Error('Não deu para tirar a capa do vídeo'));
          resolve({ ms: Math.round(v.duration * 1000), poster: b, w, h });
        },
        'image/jpeg',
        0.84,
      );
    };
  });
}

/** Escolher um item do cardápio para marcar (quando não veio de um pedido). */
function ItemPicker({
  open,
  onClose,
  onPick,
}: {
  open: boolean;
  onClose(): void;
  onPick(id: string): void;
}) {
  const { menu } = useStore();
  const [q, setQ] = useState('');
  const all = useMemo(() => menu.categories.flatMap((c) => c.products), [menu]);
  const list = all
    .filter((p) => p.name.toLowerCase().includes(q.trim().toLowerCase()))
    .slice(0, 40);
  return (
    <Modal open={open} title="Qual item aparece no post?" onClose={onClose}>
      <label className="cy-search">
        <Search size={17} aria-hidden />
        <span className="cm-sr-only">Pesquisar</span>
        <input value={q} placeholder="Pesquisar" onChange={(e) => setQ(e.target.value)} />
      </label>
      <div className="cy-picklist">
        {list.map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => {
              onPick(p.id);
              onClose();
            }}
          >
            <Photo src={p.imageUrl} alt="" className="cy-picklist__photo" w={320} />
            <span>{p.name}</span>
          </button>
        ))}
      </div>
    </Modal>
  );
}

/**
 * Publicar (`/pedir/publicar`): fotos ou vídeo (até 30 s), o item do pedido marcado, a nota, o
 * que mais e o que menos gostou e a legenda. As fotos sobem enquanto a pessoa preenche (já
 * reduzidas no aparelho), então o Publicar é rápido. Sai na hora (a loja revê depois).
 */
export function PublishScreen() {
  const { menu, account, product, refreshLoyalty } = useStore();
  const navigate = useNavigate();
  const toast = useToast();
  const need = useNeedAccount();
  const [params] = useSearchParams();
  const c = menu.community;
  const mine = useMine(!!account?.customer);
  const [picks, setPicks] = useState<Pick[]>([]);
  const [postable, setPostable] = useState<C.Postable | null>(null);
  const [orderId, setOrderId] = useState<string | null>(params.get('pedido'));
  const [items, setItems] = useState<string[]>(() =>
    params.get('item') ? [params.get('item')!] : [],
  );
  const [rating, setRating] = useState(0);
  const [liked, setLiked] = useState<string[]>([]);
  const [disliked, setDisliked] = useState('');
  const [caption, setCaption] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ post: C.Post; points: number } | null>(null);
  const [picker, setPicker] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const captionRef = useRef<HTMLTextAreaElement>(null);
  const at = useMentionPicker(caption, setCaption, captionRef, 'below');

  useEffect(() => {
    if (!account?.customer) return;
    C.postable().then(
      (p) => {
        setPostable(p);
        // Veio do convite do pedido (ou de um item): já marca o pedido e o item.
        const want = params.get('pedido');
        const item = params.get('item');
        // Sem nada pedido no link: o pedido mais novo que ainda rende pontos (ou o mais novo).
        const o = want
          ? p.orders.find((x) => x.id === want)
          : item
            ? p.orders.find((x) => x.items.some((i) => i.id === item))
            : (p.orders.find((x) => x.points > 0) ?? p.orders[0]);
        if (o) {
          setOrderId(o.id);
          setItems((cur) => (cur.length ? cur : o.items.slice(0, 1).map((i) => i.id)));
        } else if (want) setOrderId(null);
      },
      () => setPostable({ points: 0, orders: [] }),
    );
  }, [account?.customer]);
  // Prévias locais saem da memória ao sair da tela.
  useEffect(() => () => picks.forEach((p) => URL.revokeObjectURL(p.preview)), []);

  const update = (key: string, patch: Partial<Pick>) =>
    setPicks((list) => list.map((p) => (p.key === key ? { ...p, ...patch } : p)));

  async function add(files: FileList | null) {
    if (!files?.length) return;
    const room = COMMUNITY_LIMITS.media - picks.length;
    for (const f of [...files].slice(0, room)) {
      const key = `${f.name}-${f.size}-${Math.random().toString(36).slice(2, 7)}`;
      const video = isVideo(f);
      if (video && !c?.allowVideo) {
        toast('Esta loja aceita só fotos', 'danger');
        continue;
      }
      if (!video && !f.type.startsWith('image/')) {
        toast('Escolha uma foto ou um vídeo MP4', 'danger');
        continue;
      }
      const preview = URL.createObjectURL(f);
      setPicks((list) => [
        ...list,
        { key, kind: video ? 'video' : 'image', preview, progress: 0, error: null },
      ]);
      try {
        if (video) {
          if (f.size > COMMUNITY_LIMITS.videoBytes)
            throw new Error('Vídeo maior que 20 MB: grave um mais curto');
          const meta = await readVideo(f);
          const poster = await C.upload('media', meta.poster, { w: meta.w, h: meta.h }, (x) =>
            update(key, { progress: x * 0.15 }),
          );
          const typed = f.type
            ? f
            : new File([f], f.name, {
                type: /\.mov$/i.test(f.name) ? 'video/quicktime' : 'video/mp4',
              });
          const v = await C.upload('videos', typed, { w: meta.w, h: meta.h }, (x) =>
            update(key, { progress: 0.15 + x * 0.85 }),
          );
          update(key, {
            imageId: poster.id,
            videoId: v.id,
            width: meta.w,
            height: meta.h,
            durationMs: v.durationMs ?? meta.ms,
            progress: 1,
          });
        } else {
          const small = await shrinkImage(f, 1440);
          const up = await C.upload('media', small.blob, { w: small.width, h: small.height }, (x) =>
            update(key, { progress: x }),
          );
          update(key, { imageId: up.id, width: small.width, height: small.height, progress: 1 });
        }
      } catch (e) {
        update(key, { error: e instanceof Error ? e.message : C.errorText(e), progress: 0 });
      }
    }
  }

  const ready = picks.length > 0 && picks.every((p) => p.imageId && !p.error);
  const order = postable?.orders.find((o) => o.id === orderId) ?? null;
  const points = order?.points ?? 0;
  const toggle = (list: string[], set: (v: string[]) => void, t: string) =>
    set(
      list.includes(t)
        ? list.filter((x) => x !== t)
        : list.length >= COMMUNITY_LIMITS.tags
          ? list
          : [...list, t],
    );

  async function publish() {
    if (!ready || busy) return;
    // Palavrão ou ofensa na legenda: avisa antes de subir (a API confere de novo).
    if (offensiveWordIn(`${caption} ${disliked}`)) {
      haptic('error');
      return toast(OFFENSIVE_MESSAGE, 'danger');
    }
    setBusy(true);
    try {
      const r = await C.createPost({
        orderId,
        productIds: items,
        media: picks.map((p) => ({
          imageId: p.imageId!,
          videoId: p.videoId ?? null,
          width: p.width,
          height: p.height,
        })),
        rating: rating || null,
        liked,
        disliked: [],
        dislikedText: disliked.trim() || null,
        caption: caption.trim() || null,
      });
      C.prependPost(r.post);
      void refreshMine().catch(() => undefined);
      if (r.points) void refreshLoyalty().catch(() => undefined);
      setDone(r);
      window.setTimeout(
        () => go(navigate, `/pedir/post/${r.post.id}`, 'push', { nav: { replace: true } }),
        r.points ? 1500 : 900,
      );
    } catch (e) {
      toast(C.errorText(e), 'danger');
      setBusy(false);
    }
  }

  const top = (
    <div className="cy-topbar">
      <button
        type="button"
        className="cy-iconbtn"
        aria-label="Fechar"
        onClick={() => back(navigate, '/pedir')}
      >
        <X size={22} />
      </button>
      <strong>Novo post</strong>
    </div>
  );
  if (!c?.interact)
    return (
      <div className="cy-page">
        {top}
        <div className="cy-empty">
          <strong>Esta loja não está recebendo posts agora</strong>
        </div>
      </div>
    );
  if (!account?.customer)
    return (
      <div className="cy-page">
        {top}
        <div className="cy-empty">
          <strong>Entre para postar</strong>
          <span>
            Com a sua conta, você posta fotos do que pediu
            {c.postPoints ? ` e ganha ${c.postPoints} pts` : ''}.
          </span>
          <button type="button" className="cy-empty__btn" onClick={() => need()}>
            Entrar ou criar conta
          </button>
        </div>
      </div>
    );
  if (mine && !mine.canPost)
    return (
      <div className="cy-page">
        {top}
        <div className="cy-empty">
          <strong>
            {mine.reason === 'blocked'
              ? 'Sua participação está pausada'
              : 'Faça um pedido para postar'}
          </strong>
          <span>
            {mine.reason === 'blocked'
              ? 'A loja pausou os seus posts e comentários.'
              : 'Aqui posta quem já pediu: assim todo mundo sabe que a foto é de verdade.'}
          </span>
          {mine.reason !== 'blocked' && (
            <button
              type="button"
              className="cy-empty__btn"
              onClick={() => go(navigate, '/pedir/cardapio', 'push')}
            >
              Ver o cardápio
            </button>
          )}
        </div>
      </div>
    );

  const chosen = items.map((id) => product(id)).filter((p) => !!p);
  return (
    <div className="cy-page cy-publish">
      {top}
      <div className="cy-publish__body">
        <section className="cy-publish__media" aria-label="Fotos e vídeos">
          {picks.map((p) => (
            <figure key={p.key} className="cy-pick" data-error={p.error ? true : undefined}>
              {p.kind === 'video' ? (
                <video src={p.preview} muted playsInline preload="metadata" />
              ) : (
                <img src={p.preview} alt="" />
              )}
              {p.kind === 'video' && (
                <span className="cy-pick__kind" aria-hidden>
                  <Play size={11} fill="currentColor" />
                  {p.durationMs
                    ? ` 0:${String(Math.round(p.durationMs / 1000)).padStart(2, '0')}`
                    : ''}
                </span>
              )}
              {!p.imageId && !p.error && (
                <span
                  className="cy-pick__ring"
                  style={{ '--p': p.progress } as CSSProperties}
                  aria-label="Enviando"
                />
              )}
              {p.imageId && (
                <span className="cy-pick__ok" aria-hidden>
                  <Check size={13} strokeWidth={3} />
                </span>
              )}
              {p.error && <figcaption>{p.error}</figcaption>}
              <button
                type="button"
                className="cy-pick__remove"
                aria-label="Tirar"
                onClick={() => setPicks((list) => list.filter((x) => x.key !== p.key))}
              >
                <X size={14} strokeWidth={2.6} />
              </button>
            </figure>
          ))}
          {picks.length < COMMUNITY_LIMITS.media && (
            <button
              type="button"
              className="cy-pick cy-pick--add"
              onClick={() => file.current?.click()}
            >
              <Camera size={24} aria-hidden />
              <span>{c.allowVideo ? 'Foto ou vídeo' : 'Foto'}</span>
              {c.allowVideo && <small>vídeo até 30 s</small>}
            </button>
          )}
          <input
            ref={file}
            type="file"
            hidden
            multiple
            accept={c.allowVideo ? 'image/*,video/mp4,video/quicktime' : 'image/*'}
            onChange={(e) => {
              void add(e.target.files);
              e.target.value = '';
            }}
          />
        </section>

        {!!postable?.orders.length && (
          <section className="cy-publish__sec">
            <h2>
              Pedido do post <span>· um post por pedido</span>
            </h2>
            <div className="cy-ordpicks" role="radiogroup" aria-label="Pedido do post">
              {postable.orders.slice(0, 6).map((o) => (
                <button
                  key={o.id}
                  type="button"
                  role="radio"
                  aria-checked={orderId === o.id}
                  className="cy-ordpick"
                  onClick={() => {
                    if (orderId === o.id) return;
                    setOrderId(o.id);
                    setItems(o.items.slice(0, 1).map((i) => i.id));
                  }}
                >
                  <span className="cy-ordpick__icon" aria-hidden>
                    <Receipt size={16} />
                  </span>
                  <span className="cy-ordpick__text">
                    <strong>Pedido #{o.number}</strong>
                    <small>
                      {new Date(o.createdAt).toLocaleDateString('pt-BR', {
                        day: '2-digit',
                        month: 'short',
                      })}{' '}
                      · {o.items.length} {o.items.length === 1 ? 'item' : 'itens'}
                    </small>
                  </span>
                  {o.points > 0 && <span className="cy-ordpick__pts">+{o.points} pts</span>}
                  {orderId === o.id && <Check size={16} strokeWidth={2.6} aria-hidden />}
                </button>
              ))}
              <button
                type="button"
                role="radio"
                aria-checked={!orderId}
                className="cy-ordpick cy-ordpick--none"
                onClick={() => setOrderId(null)}
              >
                <span className="cy-ordpick__text">
                  <strong>Sem pedido</strong>
                  <small>Sem o selo de quem pediu e sem pontos</small>
                </span>
                {!orderId && <Check size={16} strokeWidth={2.6} aria-hidden />}
              </button>
            </div>
          </section>
        )}

        <section className="cy-publish__sec">
          <h2>
            O que aparece no post
            {order && <span> · pedido #{order.number}</span>}
          </h2>
          <div className="cy-chips">
            {(postable?.orders ?? []).slice(0, 3).flatMap((o) =>
              o.items.map((it) => {
                const on = items.includes(it.id) && orderId === o.id;
                return (
                  <button
                    key={`${o.id}-${it.id}`}
                    type="button"
                    className="cy-chip-btn cy-chip-btn--item"
                    aria-pressed={on}
                    onClick={() => {
                      if (orderId !== o.id) {
                        setOrderId(o.id);
                        setItems([it.id]);
                      } else
                        setItems((l) =>
                          l.includes(it.id)
                            ? l.filter((x) => x !== it.id)
                            : l.length >= COMMUNITY_LIMITS.items
                              ? l
                              : [...l, it.id],
                        );
                    }}
                  >
                    <Photo src={it.imageUrl} alt="" className="cy-chip-btn__photo" w={320} />
                    {it.name}
                    {on && <Check size={15} strokeWidth={2.6} aria-hidden />}
                  </button>
                );
              }),
            )}
            {chosen
              .filter((p) => !order?.items.some((i) => i.id === p.id))
              .map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className="cy-chip-btn cy-chip-btn--item"
                  aria-pressed
                  onClick={() => setItems((l) => l.filter((x) => x !== p.id))}
                >
                  <Photo src={p.imageUrl} alt="" className="cy-chip-btn__photo" w={320} />
                  {p.name}
                  <Check size={15} strokeWidth={2.6} aria-hidden />
                </button>
              ))}
            <button type="button" className="cy-chip-btn" onClick={() => setPicker(true)}>
              <Search size={15} aria-hidden /> Outro item
            </button>
          </div>
        </section>

        <section className="cy-publish__sec">
          <h2>Sua nota</h2>
          <div className="cy-stars" role="radiogroup" aria-label="Sua nota">
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                type="button"
                role="radio"
                aria-checked={rating === n}
                aria-label={`${n} de 5`}
                data-on={n <= rating || undefined}
                style={{ '--i': n } as CSSProperties}
                onClick={() => setRating(rating === n ? 0 : n)}
              >
                <Star size={30} fill={n <= rating ? 'currentColor' : 'none'} strokeWidth={1.6} />
              </button>
            ))}
            <span className="cy-stars__word">
              {['', 'Ruim', 'Fraco', 'Ok', 'Bom', 'Muito bom'][rating]}
            </span>
          </div>
        </section>

        {c.likedTags.length > 0 && (
          <section className="cy-publish__sec">
            <h2>
              <ThumbsUp size={15} aria-hidden className="cy-ops__good" /> O que mais gostou
            </h2>
            <div className="cy-chips">
              {c.likedTags.map((t) => (
                <button
                  key={t}
                  type="button"
                  className="cy-chip-btn"
                  aria-pressed={liked.includes(t)}
                  onClick={() => toggle(liked, setLiked, t)}
                >
                  {liked.includes(t) && <Check size={14} strokeWidth={2.6} aria-hidden />}
                  {t}
                </button>
              ))}
            </div>
          </section>
        )}
        {/* O que menos gostou: com as palavras do cliente, em vez de botões (03/12). */}
        <label className="cy-publish__caption cy-publish__bad">
          <span>
            <ThumbsDown size={15} aria-hidden className="cy-ops__bad" /> O que menos gostou{' '}
            <small>· opcional</small>
          </span>
          <textarea
            rows={2}
            maxLength={COMMUNITY_LIMITS.dislikedText}
            value={disliked}
            placeholder="Conte o que poderia ser melhor…"
            onChange={(e) => setDisliked(e.target.value)}
          />
        </label>

        <label className="cy-publish__caption">
          <span>Legenda</span>
          <textarea
            ref={captionRef}
            rows={3}
            maxLength={COMMUNITY_LIMITS.caption}
            value={caption}
            placeholder="Conte como foi… use @ para marcar alguém"
            onChange={(e) => setCaption(e.target.value)}
            onKeyDown={(e) => void at.onKeyDown(e)}
          />
          {at.picker}
          <small>
            {caption.length}/{COMMUNITY_LIMITS.caption}
          </small>
        </label>
        <p className="cy-publish__who">
          <Globe size={16} aria-hidden /> Todos podem ver. Aparece no cardápio e no seu perfil.
        </p>
      </div>
      <div className="cy-publish__foot">
        <Button block size="lg" loading={busy} disabled={!ready} onClick={() => void publish()}>
          {!picks.length
            ? 'Escolha uma foto ou vídeo'
            : !ready && !picks.some((p) => p.error)
              ? 'Enviando os arquivos…'
              : points
                ? `Publicar e ganhar ${points} pts`
                : 'Publicar'}
        </Button>
      </div>
      <ItemPicker
        open={picker}
        onClose={() => setPicker(false)}
        onPick={(id) =>
          setItems((l) => (l.includes(id) || l.length >= COMMUNITY_LIMITS.items ? l : [...l, id]))
        }
      />
      {done && (
        <div className="cy-done" role="status">
          <span className="cy-done__check" aria-hidden>
            <Check size={44} strokeWidth={3} />
          </span>
          <strong>Publicado!</strong>
          {done.points > 0 && <span className="cy-done__pts">+{done.points} pts</span>}
        </div>
      )}
    </div>
  );
}
