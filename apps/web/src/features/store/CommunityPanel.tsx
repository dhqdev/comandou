import { compactCount, postAge } from '@comandou/shared';
import {
  Ban,
  Clapperboard,
  Eye,
  EyeOff,
  Flag,
  Heart,
  MessageCircle,
  Pin,
  PinOff,
  Play,
  Plus,
  Rss,
  Send,
  Star,
  Trash2,
  UserPlus,
  Video,
  X,
} from 'lucide-react';
import {
  type CSSProperties,
  type FormEvent,
  type ReactElement,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from 'react';
import {
  Alert,
  Button,
  Card,
  Modal,
  PillTabs,
  Segmented,
  Skeleton,
  useDevice,
  useToast,
} from '../../design-system';
import { api } from '../../lib/api';
import { sizedMedia } from '../../lib/media';
import { useLiveData } from '../../lib/realtime';
import { StorePostModal } from './StorePost';
import './community-admin.css';

/** Ajustes da comunidade (a API devolve também o que muda o efeito deles). */
interface Settings {
  whoPosts: 'ordered' | 'account';
  allowVideo: boolean;
  allowComments: boolean;
  allowFollow: boolean;
  showFeed: boolean;
  showOnItem: boolean;
  showWatch: boolean;
  postPoints: number;
  likedTags: string[];
  dislikedTags: string[];
  blockedWords: string[];
  accountsEnabled: boolean;
  loyalty: 'points' | 'stamps' | null;
}
interface StaffPost {
  id: string;
  createdAt: string;
  caption: string | null;
  rating: number | null;
  liked: string[];
  disliked: string[];
  ordered: boolean;
  pinned: boolean;
  hidden: boolean;
  author: { handle: string; name: string; store?: boolean };
  media: { imageUrl: string; videoUrl: string | null }[];
  items: { id: string; name: string }[];
  likes: number;
  comments: number;
  customerId: string | null;
  customerName: string | null;
  blocked: boolean;
  reports: number;
  reasons: string[];
}
type Filter = 'all' | 'reported' | 'hidden' | 'pinned';
interface StaffComment {
  id: string;
  parentId: string | null;
  body: string;
  createdAt: string;
  house: boolean;
  hidden: boolean;
  handle: string | null;
  name: string | null;
  staffName: string | null;
}
interface Stats {
  posts: number;
  likes: number;
  comments: number;
  follows: number;
  profiles: number;
  points: number;
  reported: number;
  items: { productId: string; name: string; posts: number; rating: number | null }[];
}

const REASON: Record<string, string> = {
  spam: 'propaganda',
  ofensivo: 'ofensivo',
  falso: 'falso',
  outro: 'outro motivo',
};

// ---------------------------------------------------------------- ajustes

/** Lista de marcações editável: pílulas com o X e um campo para acrescentar. */
function TagEditor({
  label,
  hint,
  value,
  max,
  disabled,
  onChange,
}: {
  label: string;
  hint: string;
  value: string[];
  max: number;
  disabled?: boolean;
  onChange(v: string[]): void;
}) {
  const [draft, setDraft] = useState('');
  const add = (e: FormEvent) => {
    e.preventDefault();
    const t = draft.replace(/\s+/g, ' ').trim().slice(0, 30);
    if (!t || value.some((v) => v.toLowerCase() === t.toLowerCase()) || value.length >= max) return;
    onChange([...value, t]);
    setDraft('');
  };
  return (
    <div className="cya-tags">
      <div className="cya-tags__head">
        <strong>{label}</strong>
        <small>{hint}</small>
      </div>
      <div className="cya-tags__list">
        {value.map((t) => (
          <span key={t} className="cya-tag">
            {t}
            {!disabled && (
              <button
                type="button"
                aria-label={`Tirar ${t}`}
                onClick={() => onChange(value.filter((x) => x !== t))}
              >
                <X size={13} strokeWidth={2.6} />
              </button>
            )}
          </span>
        ))}
        {!value.length && <span className="cya-tags__none">Nenhuma</span>}
      </div>
      {!disabled && value.length < max && (
        <form className="cya-tags__add" onSubmit={add}>
          <label className="cm-sr-only" htmlFor={`cya-${label}`}>
            Acrescentar em {label}
          </label>
          <input
            id={`cya-${label}`}
            className="cm-input"
            value={draft}
            maxLength={30}
            placeholder="Escreva e toque em Acrescentar"
            onChange={(e) => setDraft(e.target.value)}
          />
          <Button
            type="submit"
            variant="secondary"
            icon={<Plus size={16} />}
            disabled={!draft.trim()}
          >
            Acrescentar
          </Button>
        </form>
      )}
    </div>
  );
}

/** Onde a comunidade aparece no cardápio: cada lugar num quadro com ícone e o liga/desliga. */
const PLACES: {
  k: 'showFeed' | 'showOnItem' | 'showWatch';
  icon: ReactElement;
  title: string;
  hint: string;
}[] = [
  {
    k: 'showFeed',
    icon: <Rss />,
    title: 'Feed no Início',
    hint: 'Posts da loja e dos clientes, com os destacados no topo.',
  },
  {
    k: 'showOnItem',
    icon: <Star />,
    title: 'Fotos e opinião no item',
    hint: 'Nota, o que mais gostam, comentários e as fotos dos clientes.',
  },
  {
    k: 'showWatch',
    icon: <Clapperboard />,
    title: 'Assistir',
    hint: 'A categoria em tela cheia, como stories.',
  },
];

/** O que os clientes podem fazer: cada um com o seu ícone. */
const ACTIONS: {
  k: 'allowVideo' | 'allowComments' | 'allowFollow';
  icon: ReactElement;
  title: string;
  hint: string;
}[] = [
  {
    k: 'allowVideo',
    icon: <Video />,
    title: 'Vídeos de até 30 s',
    hint: 'Além das fotos. O celular confere o tempo antes de enviar.',
  },
  {
    k: 'allowComments',
    icon: <MessageCircle />,
    title: 'Comentários',
    hint: 'Clientes comentam e respondem; a casa responde como a loja.',
  },
  {
    k: 'allowFollow',
    icon: <UserPlus />,
    title: 'Seguir',
    hint: 'Clientes seguem uns aos outros.',
  },
];

/**
 * Ajustes da comunidade (revistos na 0.313: o cardápio no estilo de rede social é o único, então
 * não há mais "ligar a comunidade"). A loja escolhe onde ela aparece, quem participa, quanto um
 * post rende e as opções do post.
 */
function SettingsTab({ canManage }: { canManage: boolean }) {
  const toast = useToast();
  const [s, setS] = useState<Settings | null>(null);
  const [busy, setBusy] = useState(false);
  const [points, setPoints] = useState('');
  useEffect(() => {
    api<Settings>('/community/settings').then(
      (r) => {
        setS(r);
        setPoints(String(r.postPoints));
      },
      () => setS(null),
    );
  }, []);
  if (!s) return <Skeleton variant="form" />;
  const save = async (patch: Partial<Settings>) => {
    const next = { ...s, ...patch };
    setS(next);
    setBusy(true);
    try {
      const { accountsEnabled, loyalty, ...body } = next;
      const r = await api<Settings>('/community/settings', { method: 'PUT', json: body });
      setS({ ...r, accountsEnabled, loyalty });
      toast('Salvo', 'success');
    } catch (e) {
      setS(s);
      toast((e as Error).message, 'danger');
    } finally {
      setBusy(false);
    }
  };
  /** Quadro com ícone, nome, explicação e o interruptor (o quadro todo liga e desliga). */
  const tile = (
    o: { k: keyof Settings; icon: ReactElement; title: string; hint: string },
    i: number,
  ) => (
    <label
      key={o.k}
      className="cya-tile"
      data-on={s[o.k] ? '' : undefined}
      style={{ '--i': i } as CSSProperties}
    >
      <span className="cya-tile__ic" aria-hidden>
        {o.icon}
      </span>
      <span className="cya-tile__text">
        <strong>{o.title}</strong>
        <small>{o.hint}</small>
      </span>
      <span className="switch">
        <input
          type="checkbox"
          checked={!!s[o.k]}
          disabled={!canManage || busy}
          onChange={(e) => void save({ [o.k]: e.target.checked })}
        />
        <span className="switch__track" aria-hidden />
      </span>
    </label>
  );
  const pts = Math.max(0, Math.min(1000, Math.round(Number(points) || 0)));
  const shown = PLACES.filter((p) => s[p.k]).length;
  return (
    <div className="os-stack cya-settings">
      <section className="cya-hero" aria-label="Cardápio no estilo rede social">
        <span className="cya-hero__art" aria-hidden>
          <span />
          <span />
          <span />
        </span>
        <span className="cya-hero__text">
          <strong>Seu cardápio é uma rede social</strong>
          <small>
            O cliente abre num Início com o feed: posts da loja, fotos de quem pediu, curtidas e
            comentários. O cardápio fica no botão do meio. Aqui você ajusta o que aparece e quem
            participa.
          </small>
          <span className="cya-hero__chips">
            <span data-on={shown > 0 || undefined}>
              {shown === 3 ? 'Aparece em tudo' : `Aparece em ${shown} de 3 lugares`}
            </span>
            <span data-on={s.accountsEnabled || undefined}>
              {s.accountsEnabled ? 'Clientes participam' : 'Só leitura (contas desligadas)'}
            </span>
          </span>
        </span>
      </section>
      {!s.accountsEnabled && (
        <Alert tone="warning">
          As contas de cliente estão desligadas em Funcionamento: o pessoal vê os posts, mas ninguém
          consegue postar, curtir ou comentar.
        </Alert>
      )}

      <Card title="Onde aparece">
        <div className="cya-tiles">{PLACES.map(tile)}</div>
      </Card>

      <Card title="Quem participa">
        <Segmented
          label="Quem pode postar"
          value={s.whoPosts}
          onChange={(v) => void save({ whoPosts: v })}
          options={[
            { value: 'ordered', label: 'Só quem já pediu' },
            { value: 'account', label: 'Qualquer conta' },
          ]}
        />
        <p className="cm-hint cya-hint">
          {s.whoPosts === 'ordered'
            ? 'Recomendado: o post ganha o selo "Pediu aqui" e todo mundo sabe que a foto é de verdade.'
            : 'Qualquer pessoa com conta posta, mesmo sem ter pedido.'}
        </p>
        <div className="cya-tiles">{ACTIONS.map(tile)}</div>
      </Card>

      <Card title="Pontos por post">
        <form
          className="cya-points"
          onSubmit={(e) => {
            e.preventDefault();
            void save({ postPoints: pts });
          }}
        >
          <label className="cm-field">
            <span className="cm-field__label">Pontos por post de um pedido</span>
            <input
              className="cm-input"
              inputMode="numeric"
              value={points}
              disabled={!canManage || busy}
              onChange={(e) => setPoints(e.target.value.replace(/\D/g, '').slice(0, 4))}
              onBlur={() => pts !== s.postPoints && void save({ postPoints: pts })}
            />
            <span className="cm-field__hint">Uma vez por pedido. 0 = sem pontos.</span>
          </label>
          <Button
            type="submit"
            variant="secondary"
            disabled={!canManage || busy || pts === s.postPoints}
          >
            Salvar pontos
          </Button>
        </form>
        {s.loyalty !== 'points' && (
          <Alert tone="info">
            {s.loyalty === 'stamps'
              ? 'A fidelidade está em carimbos: posts não dão carimbo. Os pontos valem quando ela está em pontos.'
              : 'Ligue a Fidelidade (em pontos) para o post render os pontos.'}
          </Alert>
        )}
      </Card>

      <Card title="Opções do post">
        <TagEditor
          label="O que mais gostou"
          hint="O cliente marca ao postar; viram as barras de elogio no item."
          value={s.likedTags}
          max={16}
          disabled={!canManage}
          onChange={(v) => v.length && void save({ likedTags: v })}
        />
        <p className="cm-hint cya-hint">
          O que menos gostou o cliente escreve com as próprias palavras (opcional).
        </p>
        <TagEditor
          label="Palavras bloqueadas"
          hint="Post, comentário ou perfil com elas não sai (vale sem acento e sem maiúscula)."
          value={s.blockedWords}
          max={100}
          disabled={!canManage}
          onChange={(v) => void save({ blockedWords: v })}
        />
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------- moderação

function PostRow({
  p,
  onOpen,
  onHide,
  onPin,
}: {
  p: StaffPost;
  onOpen(): void;
  onHide(): void;
  onPin(): void;
}) {
  const m = p.media[0];
  return (
    <li
      className="cya-post"
      data-hidden={p.hidden || undefined}
      data-reported={p.reports > 0 || undefined}
    >
      <button type="button" className="cya-post__open" onClick={onOpen}>
        <span className="cya-post__thumb">
          {m && <img src={sizedMedia(m.imageUrl, 320)} alt="" loading="lazy" />}
          {m?.videoUrl && (
            <span className="cya-post__video" aria-label="Vídeo">
              <Play size={12} fill="currentColor" />
            </span>
          )}
        </span>
        <span className="cya-post__body">
          <span className="cya-post__who">
            {p.author.store ? (
              <>
                <strong>{p.author.name}</strong>
                <span className="cya-flag" data-tone="brand">
                  Post da loja
                </span>
              </>
            ) : (
              <>
                <strong>{p.customerName}</strong>
                <span>@{p.author.handle}</span>
              </>
            )}
            <time dateTime={p.createdAt}>· {postAge(p.createdAt)}</time>
          </span>
          {p.caption && <span className="cya-post__caption">{p.caption}</span>}
          <span className="cya-post__meta">
            {p.rating && (
              <span>
                <Star size={12} fill="currentColor" aria-hidden /> {p.rating}
              </span>
            )}
            {p.items.length > 0 && <span>{p.items.map((i) => i.name).join(', ')}</span>}
            <span>
              <Heart size={12} aria-hidden /> {compactCount(p.likes)}
            </span>
            <span>
              <MessageCircle size={12} aria-hidden /> {compactCount(p.comments)}
            </span>
          </span>
          <span className="cya-post__flags">
            {p.reports > 0 && (
              <span className="cya-flag" data-tone="danger">
                <Flag size={12} aria-hidden /> {p.reports}{' '}
                {p.reports === 1 ? 'denúncia' : 'denúncias'}
                {p.reasons.length > 0 && ` · ${p.reasons.map((r) => REASON[r] ?? r).join(', ')}`}
              </span>
            )}
            {p.hidden && (
              <span className="cya-flag" data-tone="warning">
                <EyeOff size={12} aria-hidden /> Escondido
              </span>
            )}
            {p.pinned && (
              <span className="cya-flag" data-tone="brand">
                <Pin size={12} aria-hidden /> Destaque
              </span>
            )}
            {p.blocked && (
              <span className="cya-flag" data-tone="warning">
                <Ban size={12} aria-hidden /> Cliente pausado
              </span>
            )}
          </span>
        </span>
      </button>
      <span className="cya-post__actions">
        <Button
          variant="ghost"
          size="sm"
          icon={p.pinned ? <PinOff size={15} /> : <Pin size={15} />}
          disabled={p.hidden && !p.pinned}
          onClick={onPin}
        >
          {p.pinned ? 'Tirar destaque' : 'Destacar'}
        </Button>
        <Button
          variant={p.hidden ? 'secondary' : 'ghost'}
          size="sm"
          icon={p.hidden ? <Eye size={15} /> : <EyeOff size={15} />}
          onClick={onHide}
        >
          {p.hidden ? 'Mostrar' : 'Esconder'}
        </Button>
      </span>
    </li>
  );
}

/** Post aberto para a equipe: a foto, os comentários (esconder um), responder e pausar o autor. */
function PostDetail({
  id,
  onClose,
  onChanged,
}: {
  id: string | null;
  onClose(): void;
  onChanged(): void;
}) {
  const toast = useToast();
  const [d, setD] = useState<{
    post: StaffPost & { media: { imageUrl: string; videoUrl: string | null }[] };
    comments: StaffComment[];
    reports: { reason: string; at: string; handle: string }[];
  } | null>(null);
  const [reply, setReply] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => {
    if (!id) return;
    api<typeof d>(`/community/posts/${id}`).then(setD, () => setD(null));
  }, [id]);
  useEffect(() => {
    setD(null);
    setReply('');
    load();
  }, [load]);
  const act = async (path: string, json: object, ok: string) => {
    setBusy(true);
    try {
      await api(path, { method: 'POST', json });
      toast(ok, 'success');
      load();
      onChanged();
    } catch (e) {
      toast((e as Error).message, 'danger');
    } finally {
      setBusy(false);
    }
  };
  const p = d?.post;
  return (
    <Modal
      open={!!id}
      title={p?.author.store ? 'Post da loja' : 'Post do cliente'}
      size="lg"
      onClose={onClose}
    >
      {!d || !p ? (
        <Skeleton variant="detail" />
      ) : (
        <div className="cya-detail">
          <div className="cya-detail__media">
            {p.media.map((m, i) =>
              m.videoUrl ? (
                <video
                  key={i}
                  src={m.videoUrl}
                  poster={m.imageUrl}
                  controls
                  playsInline
                  preload="none"
                />
              ) : (
                <img key={i} src={sizedMedia(m.imageUrl, 640)} alt="" />
              ),
            )}
          </div>
          <div className="cya-detail__side">
            <p className="cya-detail__who">
              {p.author.store ? (
                <strong>{p.author.name}</strong>
              ) : (
                <>
                  <strong>@{p.author.handle}</strong> · {p.author.name}
                </>
              )}
            </p>
            {p.caption && <p className="cya-detail__caption">{p.caption}</p>}
            {(p.liked.length > 0 || p.disliked.length > 0) && (
              <p className="cya-detail__ops">
                {p.liked.length > 0 && <span>Mais gostou: {p.liked.join(', ')}</span>}
                {p.disliked.length > 0 && <span>Menos gostou: {p.disliked.join(', ')}</span>}
              </p>
            )}
            {d.reports.length > 0 && (
              <Alert tone="danger">
                {d.reports.map((r) => `@${r.handle}: ${REASON[r.reason] ?? r.reason}`).join(' · ')}
                <div className="cya-detail__row">
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={busy}
                    onClick={() =>
                      void act(
                        `/community/posts/${p.id}/resolve`,
                        {},
                        'Denúncias olhadas: o post fica',
                      )
                    }
                  >
                    Manter o post
                  </Button>
                </div>
              </Alert>
            )}
            <h3 className="cya-detail__title">Comentários</h3>
            {!d.comments.length && <p className="cm-hint">Sem comentários ainda.</p>}
            <ul className="cya-comments">
              {d.comments.map((c) => (
                <li
                  key={c.id}
                  data-reply={c.parentId ? true : undefined}
                  data-hidden={c.hidden || undefined}
                >
                  <span>
                    <strong>
                      {c.house ? `A casa (${c.staffName ?? 'equipe'})` : `@${c.handle}`}
                    </strong>{' '}
                    {c.body}
                  </span>
                  {!c.house && (
                    <button
                      type="button"
                      className="link-btn"
                      disabled={busy}
                      onClick={() =>
                        void act(
                          `/community/comments/${c.id}/hide`,
                          { hidden: !c.hidden },
                          c.hidden ? 'Comentário de volta' : 'Comentário escondido',
                        )
                      }
                    >
                      {c.hidden ? 'Mostrar' : 'Esconder'}
                    </button>
                  )}
                </li>
              ))}
            </ul>
            <form
              className="cya-reply"
              onSubmit={(e) => {
                e.preventDefault();
                if (!reply.trim()) return;
                void act(
                  `/community/posts/${p.id}/reply`,
                  { body: reply },
                  'Resposta publicada',
                ).then(() => setReply(''));
              }}
            >
              <label className="cm-sr-only" htmlFor="cya-reply">
                Responder como a loja
              </label>
              <input
                id="cya-reply"
                className="cm-input"
                value={reply}
                maxLength={500}
                placeholder="Responder como a loja…"
                onChange={(e) => setReply(e.target.value)}
              />
              <Button type="submit" icon={<Send size={15} />} disabled={!reply.trim() || busy}>
                Responder
              </Button>
            </form>
            {p.author.store ? (
              <div className="cya-detail__row cya-detail__danger">
                <Button
                  variant="ghost"
                  size="sm"
                  icon={<Trash2 size={15} />}
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    try {
                      await api(`/community/posts/${p.id}`, { method: 'DELETE' });
                      toast('Post da loja apagado', 'success');
                      onChanged();
                      onClose();
                    } catch (e) {
                      toast((e as Error).message, 'danger');
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  Apagar o post
                </Button>
              </div>
            ) : (
              <div className="cya-detail__row cya-detail__danger">
                <Button
                  variant="ghost"
                  size="sm"
                  icon={<Ban size={15} />}
                  disabled={busy}
                  onClick={() =>
                    void act(
                      `/community/profiles/${p.customerId}/block`,
                      { blocked: !p.blocked },
                      p.blocked
                        ? 'Cliente liberado na comunidade'
                        : 'Cliente pausado: os posts dele saíram do cardápio',
                    )
                  }
                >
                  {p.blocked ? 'Liberar o cliente' : 'Pausar o cliente na comunidade'}
                </Button>
              </div>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}

function PostsTab() {
  const toast = useToast();
  const [filter, setFilter] = useState<Filter>('all');
  const [data, setData] = useState<{
    posts: StaffPost[];
    next: string | null;
    counts: Record<Filter, number>;
  } | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [composing, setComposing] = useState(false);
  const load = useCallback(() => {
    api<typeof data>(`/community/posts?filter=${filter}`).then(setData, () => setData(null));
  }, [filter]);
  useEffect(load, [load]);
  // Post novo, denúncia ou comentário de cliente: a lista se atualiza sozinha.
  useLiveData(['community'], load);
  const more = async () => {
    if (!data?.next) return;
    const r = await api<NonNullable<typeof data>>(
      `/community/posts?filter=${filter}&cursor=${encodeURIComponent(data.next)}`,
    );
    setData((d) => (d ? { ...r, posts: [...d.posts, ...r.posts] } : r));
  };
  const act = async (p: StaffPost, path: string, json: object, ok: string) => {
    try {
      await api(`/community/posts/${p.id}/${path}`, { method: 'POST', json });
      toast(ok, 'success');
      load();
    } catch (e) {
      toast((e as Error).message, 'danger');
    }
  };
  const c = data?.counts;
  return (
    <div className="os-stack">
      {/* A loja também posta (0.306): aparece no feed do Início com a logo e o nome dela. */}
      <Card
        title="Publicar como a loja"
        actions={
          <Button icon={<Plus size={16} />} onClick={() => setComposing(true)}>
            Novo post
          </Button>
        }
      >
        <p className="cm-hint">
          O Início do cardápio é o feed: os posts dos clientes e os da loja. Poste um prato novo, a
          promoção do dia ou os bastidores; marque os itens e o cliente pede direto do post.
        </p>
      </Card>
      <StorePostModal open={composing} onClose={() => setComposing(false)} onDone={load} />
      <Card>
        <Segmented
          label="Quais posts"
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'all', label: 'Todos', count: c?.all },
            { value: 'reported', label: 'Denunciados', count: c?.reported },
            { value: 'hidden', label: 'Escondidos', count: c?.hidden },
            { value: 'pinned', label: 'Destaques', count: c?.pinned },
          ]}
        />
        {!data ? (
          <Skeleton variant="list" />
        ) : !data.posts.length ? (
          <p className="cya-empty">
            {filter === 'all'
              ? 'Nenhum post ainda. Quando os clientes postarem, eles aparecem aqui na hora.'
              : filter === 'reported'
                ? 'Nenhuma denúncia para olhar.'
                : filter === 'hidden'
                  ? 'Nenhum post escondido.'
                  : 'Nenhum post em destaque. Destaque até 3: eles ficam no topo do feed.'}
          </p>
        ) : (
          <ul className="cya-posts">
            {data.posts.map((p) => (
              <PostRow
                key={p.id}
                p={p}
                onOpen={() => setOpen(p.id)}
                onHide={() =>
                  void act(
                    p,
                    'hide',
                    { hidden: !p.hidden },
                    p.hidden ? 'O post voltou ao cardápio' : 'Post escondido do cardápio',
                  )
                }
                onPin={() =>
                  void act(
                    p,
                    'pin',
                    { pinned: !p.pinned },
                    p.pinned ? 'Destaque tirado' : 'Post destacado no topo do feed',
                  )
                }
              />
            ))}
          </ul>
        )}
        {data?.next && (
          <Button variant="ghost" onClick={() => void more()}>
            Ver mais
          </Button>
        )}
      </Card>
      <PostDetail id={open} onClose={() => setOpen(null)} onChanged={load} />
    </div>
  );
}

function StatsTab() {
  const [days, setDays] = useState<'7' | '30' | '90'>('30');
  const [s, setS] = useState<Stats | null>(null);
  useEffect(() => {
    setS(null);
    api<Stats>(`/community/stats?days=${days}`).then(setS, () => setS(null));
  }, [days]);
  const kpis = useMemo(
    () =>
      s
        ? [
            ['Posts', s.posts],
            ['Curtidas', s.likes],
            ['Comentários', s.comments],
            ['Seguidores novos', s.follows],
            ['Perfis novos', s.profiles],
            ['Pontos dados', s.points],
          ]
        : [],
    [s],
  );
  return (
    <div className="os-stack">
      <Card
        title="Números da comunidade"
        actions={
          <Segmented
            label="Período"
            value={days}
            onChange={setDays}
            options={[
              { value: '7', label: '7 dias' },
              { value: '30', label: '30 dias' },
              { value: '90', label: '90 dias' },
            ]}
          />
        }
      >
        {!s ? (
          <Skeleton variant="cards" />
        ) : (
          <>
            <dl className="cya-kpis">
              {kpis.map(([label, n]) => (
                <div key={label as string}>
                  <dt>{label}</dt>
                  <dd>{compactCount(n as number)}</dd>
                </div>
              ))}
            </dl>
            {s.reported > 0 && (
              <Alert tone="warning">
                {s.reported === 1 ? '1 post denunciado' : `${s.reported} posts denunciados`}{' '}
                esperando você olhar (aba Posts › Denunciados).
              </Alert>
            )}
            <h3 className="cya-detail__title">Itens com mais posts</h3>
            {!s.items.length ? (
              <p className="cm-hint">Ainda sem posts com item marcado neste período.</p>
            ) : (
              <ol className="cya-rank">
                {s.items.map((it) => (
                  <li key={it.productId}>
                    <span className="cya-rank__name">{it.name}</span>
                    <span className="cya-rank__n">
                      {it.posts} {it.posts === 1 ? 'post' : 'posts'}
                      {it.rating
                        ? ` · ★ ${it.rating.toLocaleString('pt-BR', { minimumFractionDigits: 1 })}`
                        : ''}
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </>
        )}
      </Card>
    </div>
  );
}

/**
 * Loja online › Comunidade (0.301): o dono configura tudo o que a comunidade mostra no cardápio
 * (Ajustes), olha os posts e as denúncias, esconde, destaca, responde e pausa quem abusa (Posts) e
 * acompanha os números. No celular e no tablet, o mesmo, em pílulas no topo.
 */
export function CommunityPanel({ canManage }: { canManage: boolean }) {
  const device = useDevice();
  const [tab, setTab] = useState<'posts' | 'settings' | 'stats'>('posts');
  return (
    <div className="cya" data-device={device}>
      <PillTabs
        label="Comunidade"
        value={tab}
        onChange={(v) => setTab(v as typeof tab)}
        items={[
          ['posts', 'Posts'],
          ['settings', 'Ajustes'],
          ['stats', 'Números'],
        ]}
      />
      {tab === 'posts' && <PostsTab />}
      {tab === 'settings' && <SettingsTab canManage={canManage} />}
      {tab === 'stats' && <StatsTab />}
    </div>
  );
}
