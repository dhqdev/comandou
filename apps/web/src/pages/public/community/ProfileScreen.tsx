import { COMMUNITY_LIMITS, compactCount, normalizeHandle } from '@comandou/shared';
import { AtSign, Bookmark, ChevronLeft, Grid3x3, Lock, Plus, Search, Send } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { Button, Modal, TextField, useToast } from '../../../design-system';
import { useStore } from '../context';
import { useLayout } from '../sections';
import * as C from './api';
import { back, go } from './motion';
import { Avatar, FollowButton, PostTile, refreshMine, useMine, useNeedAccount } from './parts';

/** Quem segue / quem é seguido, numa folha. */
export function FollowList({
  handle,
  kind,
  onClose,
}: {
  handle: string;
  kind: 'followers' | 'following' | null;
  onClose(): void;
}) {
  const navigate = useNavigate();
  const [list, setList] = useState<C.FollowPerson[] | null>(null);
  useEffect(() => {
    if (!kind) return;
    setList(null);
    C.follows(handle, kind).then(setList, () => setList([]));
  }, [handle, kind]);
  return (
    <Modal open={!!kind} title={kind === 'following' ? 'Seguindo' : 'Seguidores'} onClose={onClose}>
      <div className="cy-people">
        {list === null && <span className="cy-sk cy-sk--line" />}
        {list?.length === 0 && (
          <p className="cy-postpage__none">
            {kind === 'following' ? 'Ainda não segue ninguém.' : 'Ainda sem seguidores.'}
          </p>
        )}
        {list?.map((u) => (
          <div key={u.handle} className="cy-people__row">
            <button
              type="button"
              className="cy-people__who"
              onClick={() => {
                onClose();
                go(navigate, `/pedir/perfil/${u.handle}`, 'push');
              }}
            >
              <Avatar avatar={u.avatar} size={40} />
              <span>
                <strong>{u.name}</strong>
                <small>@{u.handle}</small>
              </span>
            </button>
            {!u.mine && <FollowButton handle={u.handle} following={u.followedByMe} size="sm" />}
          </div>
        ))}
      </div>
    </Modal>
  );
}

/** Editar o perfil (@, nome e bio) e sair da comunidade. */
export function EditProfile({
  open,
  onClose,
  initial,
  stay,
}: {
  open: boolean;
  onClose(): void;
  initial: { handle: string; name: string; bio: string | null };
  /** Na aba da conta (0.306): trocar o @ não leva para outra tela. */
  stay?: boolean;
}) {
  const toast = useToast();
  const navigate = useNavigate();
  const [handle, setHandle] = useState(initial.handle);
  const [name, setName] = useState(initial.name);
  const [bio, setBio] = useState(initial.bio ?? '');
  const [busy, setBusy] = useState(false);
  const [leaving, setLeaving] = useState(false);
  useEffect(() => {
    if (!open) return;
    setHandle(initial.handle);
    setName(initial.name);
    setBio(initial.bio ?? '');
    setLeaving(false);
  }, [open, initial]);
  const ok = normalizeHandle(handle);
  async function save() {
    if (!ok) return;
    setBusy(true);
    try {
      const r = await C.saveProfile({ handle: ok, name, bio: bio.trim() || null });
      await refreshMine().catch(() => undefined);
      toast('Perfil salvo', 'success');
      onClose();
      if (r.handle !== initial.handle && !stay)
        navigate(`/pedir/perfil/${r.handle}`, { replace: true });
    } catch (e) {
      toast(C.errorText(e), 'danger');
    } finally {
      setBusy(false);
    }
  }
  async function leave() {
    setBusy(true);
    try {
      await C.leaveCommunity();
      await refreshMine().catch(() => undefined);
      toast('Você saiu da comunidade. Seus posts foram apagados.');
      onClose();
      navigate('/pedir', { replace: true });
    } catch (e) {
      toast(C.errorText(e), 'danger');
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      open={open}
      title={leaving ? 'Sair da comunidade?' : 'Editar perfil'}
      onClose={onClose}
      footer={
        leaving ? (
          <>
            <Button variant="ghost" onClick={() => setLeaving(false)}>
              Voltar
            </Button>
            <Button variant="danger" loading={busy} onClick={() => void leave()}>
              Sair e apagar meus posts
            </Button>
          </>
        ) : (
          <>
            <Button variant="ghost" onClick={onClose}>
              Cancelar
            </Button>
            <Button loading={busy} disabled={!ok || !name.trim()} onClick={() => void save()}>
              Salvar
            </Button>
          </>
        )
      }
    >
      {leaving ? (
        <p className="cy-note">
          Seu perfil, seus posts, curtidas, comentários e quem você segue saem da comunidade desta
          loja. Seus pedidos e pontos continuam na sua conta.
        </p>
      ) : (
        <div className="cm-form cy-editform">
          <TextField
            label="Seu @"
            value={handle}
            maxLength={24}
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            hint={ok ? `Seu perfil: @${ok}` : 'De 3 a 24 letras, números, ponto ou sublinhado'}
            onChange={(e) => setHandle(e.target.value)}
          />
          <TextField
            label="Nome que aparece"
            value={name}
            maxLength={COMMUNITY_LIMITS.displayName}
            onChange={(e) => setName(e.target.value)}
          />
          <label className="cm-field cm-form__wide">
            <span className="cm-field__label">Bio</span>
            <textarea
              className="cm-input"
              rows={3}
              maxLength={COMMUNITY_LIMITS.bio}
              value={bio}
              placeholder="Ex.: Smash, batata e milk-shake. Nessa ordem."
              onChange={(e) => setBio(e.target.value)}
            />
            <span className="cm-field__hint">
              {bio.length}/{COMMUNITY_LIMITS.bio}
            </span>
          </label>
          <button type="button" className="cy-leave" onClick={() => setLeaving(true)}>
            Sair da comunidade
          </button>
        </div>
      )}
    </Modal>
  );
}

/**
 * Perfil (`/pedir/perfil/:handle`, e `/pedir/perfil` para o meu): foto, números, bio, Seguir (ou
 * Editar no meu) e a grade dos posts. No meu, a aba Salvos.
 */
export function ProfileScreen() {
  const { handle: param } = useParams();
  const { account, menu } = useStore();
  const navigate = useNavigate();
  const layout = useLayout();
  const need = useNeedAccount();
  const toast = useToast();
  const mine = useMine(!!account?.customer);
  const handle = param ?? mine?.profile?.handle ?? null;
  const [view, setView] = useState<C.ProfileView | null>(null);
  const [missing, setMissing] = useState(false);
  const [tab, setTab] = useState<'posts' | 'saved' | 'tagged'>('posts');
  const [saved, setSaved] = useState<C.Post[] | null>(null);
  const [tagged, setTagged] = useState<C.Post[] | null>(null);
  const [list, setList] = useState<'followers' | 'following' | null>(null);
  const [edit, setEdit] = useState(false);
  const [more, setMore] = useState(false);
  const end = useRef<HTMLDivElement>(null);

  const load = useCallback(() => {
    if (!handle) return;
    setMissing(false);
    C.profile(handle).then(
      (v) => {
        C.remember(v.posts);
        setView(v);
      },
      () => setMissing(true),
    );
  }, [handle]);
  useEffect(() => {
    setView(null);
    setTab('posts');
    setTagged(null);
    load();
  }, [load]);
  // Marcações (0.316): posts em que a pessoa foi marcada com @ na legenda.
  useEffect(() => {
    if (tab !== 'tagged' || tagged || !handle) return;
    C.tagged(handle).then(
      (r) => {
        C.remember(r.posts);
        setTagged(r.posts);
      },
      () => setTagged([]),
    );
  }, [tab, tagged, handle]);
  useEffect(() => {
    if (tab !== 'saved' || saved) return;
    C.saved().then(
      (r) => {
        C.remember(r.posts);
        setSaved(r.posts);
      },
      () => setSaved([]),
    );
  }, [tab, saved]);
  // Mais posts ao chegar no fim da grade.
  const next = view?.next;
  useEffect(() => {
    const el = end.current;
    if (!el || !next || !handle || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      ([e]) => {
        if (!e?.isIntersecting || more) return;
        setMore(true);
        C.profilePosts(handle, next)
          .then((r) => {
            C.remember(r.posts);
            setView((v) => (v ? { ...v, posts: [...v.posts, ...r.posts], next: r.next } : v));
          })
          .catch(() => undefined)
          .finally(() => setMore(false));
      },
      { rootMargin: '600px 0px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [next, handle, more]);

  const top = (
    <div className="cy-topbar">
      <button
        type="button"
        className="cy-iconbtn"
        aria-label="Voltar"
        onClick={() => back(navigate, '/pedir')}
      >
        <ChevronLeft size={22} />
      </button>
      <strong>{handle ? `@${handle}` : 'Seu perfil'}</strong>
      <button
        type="button"
        className="cy-iconbtn cy-topbar__end"
        aria-label="Buscar pessoas"
        onClick={() => go(navigate, '/pedir/pessoas', 'push')}
      >
        <Search size={20} />
      </button>
    </div>
  );

  // Meu perfil ainda não existe: convite para criar.
  if (!param && !account?.customer)
    return (
      <div className="cy-page">
        {top}
        <div className="cy-empty">
          <strong>Entre para ter o seu perfil</strong>
          <span>Poste fotos do que pediu, siga quem também pede aqui e ganhe pontos.</span>
          <button type="button" className="cy-empty__btn" onClick={() => need()}>
            Entrar ou criar conta
          </button>
        </div>
      </div>
    );
  if (!param && mine && !mine.profile)
    return (
      <div className="cy-page">
        {top}
        <div className="cy-empty">
          <strong>Seu perfil começa no primeiro post</strong>
          <span>
            {menu.community?.postPoints
              ? `Mostre como chegou o seu pedido e ganhe ${menu.community.postPoints} pts.`
              : 'Mostre como chegou o seu pedido para quem também pede aqui.'}
          </span>
          <button
            type="button"
            className="cy-empty__btn"
            onClick={() => go(navigate, '/pedir/publicar', 'up')}
          >
            Fazer meu primeiro post
          </button>
        </div>
      </div>
    );
  if (missing)
    return (
      <div className="cy-page">
        {top}
        <div className="cy-empty">
          <strong>Perfil não encontrado</strong>
          <span>Pode ter mudado de @ ou saído da comunidade.</span>
        </div>
      </div>
    );
  if (!view)
    return (
      <div className="cy-page">
        {top}
        <div className="cy-profile">
          <div className="cy-profile__head">
            <span className="cy-sk cy-sk--avbig" />
            <span className="cy-sk cy-sk--line" />
          </div>
          <div className="cy-grid">
            {Array.from({ length: 6 }, (_, i) => (
              <span key={i} className="cy-sk cy-sk--tile" />
            ))}
          </div>
        </div>
      </div>
    );

  const p = view.profile;
  const posts = tab === 'saved' ? saved : tab === 'tagged' ? tagged : view.posts;
  return (
    <div className="cy-page" data-layout={layout}>
      {top}
      <div className="cy-profile">
        <section className="cy-profile__head">
          <Avatar
            avatar={p.avatar}
            size={layout === 'phone' ? 86 : 132}
            className="cy-profile__av"
          />
          <div className="cy-profile__main">
            <div className="cy-profile__line">
              <h1 className="cy-profile__name">{p.name}</h1>
              {layout !== 'phone' && <ProfileButtons />}
            </div>
            <p className="cy-profile__handle">
              @{p.handle}
              {p.followsMe && !p.mine && <span className="cy-chip">Segue você</span>}
            </p>
            <div className="cy-profile__stats">
              <span>
                <b>{compactCount(p.posts)}</b> {p.posts === 1 ? 'post' : 'posts'}
              </span>
              <button type="button" onClick={() => setList('followers')}>
                <b key={p.followers}>{compactCount(p.followers)}</b>{' '}
                {p.followers === 1 ? 'seguidor' : 'seguidores'}
              </button>
              <button type="button" onClick={() => setList('following')}>
                <b>{compactCount(p.following)}</b> seguindo
              </button>
            </div>
            {p.bio && <p className="cy-profile__bio">{p.bio}</p>}
            {p.blocked && (
              <p className="cy-hiddennote">
                <Lock size={15} aria-hidden /> A loja pausou a sua participação na comunidade.
              </p>
            )}
          </div>
        </section>
        {layout === 'phone' && (
          <div className="cy-profile__buttons">
            <ProfileButtons />
          </div>
        )}

        <div className="cy-tabs" role="tablist" aria-label="O que mostrar">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'posts'}
            onClick={() => setTab('posts')}
          >
            <Grid3x3 size={16} aria-hidden /> Posts
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'tagged'}
            onClick={() => setTab('tagged')}
          >
            <AtSign size={16} aria-hidden /> Marcações
          </button>
          {p.mine && (
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'saved'}
              onClick={() => setTab('saved')}
            >
              <Bookmark size={16} aria-hidden /> Salvos
            </button>
          )}
        </div>
        {posts === null ? (
          <div className="cy-grid">
            {Array.from({ length: 6 }, (_, i) => (
              <span key={i} className="cy-sk cy-sk--tile" />
            ))}
          </div>
        ) : posts.length === 0 ? (
          <div className="cy-empty cy-empty--flat">
            <strong>
              {tab === 'saved'
                ? 'Nada salvo ainda'
                : tab === 'tagged'
                  ? p.mine
                    ? 'Ninguém marcou você ainda'
                    : `Ninguém marcou ${p.name} ainda`
                  : p.mine
                    ? 'Você ainda não postou'
                    : `${p.name} ainda não postou`}
            </strong>
            {tab === 'saved' ? (
              <span>Toque no marcador de um post para guardar aqui.</span>
            ) : tab === 'tagged' ? (
              <span>Quando alguém escrever @{p.handle} num post, ele aparece aqui.</span>
            ) : (
              p.mine && (
                <button
                  type="button"
                  className="cy-empty__btn"
                  onClick={() => go(navigate, '/pedir/publicar', 'up')}
                >
                  Fazer um post
                </button>
              )
            )}
          </div>
        ) : (
          <div className="cy-grid">
            {posts.map((x) => (
              <PostTile key={x.id} post={x} />
            ))}
          </div>
        )}
        {tab === 'posts' && view.next && <div ref={end} className="cy-feed__end" aria-hidden />}
      </div>
      <FollowList handle={p.handle} kind={list} onClose={() => setList(null)} />
      {p.mine && (
        <EditProfile
          open={edit}
          onClose={() => {
            setEdit(false);
            load();
          }}
          initial={p}
        />
      )}
    </div>
  );

  function ProfileButtons() {
    const prof = view!.profile;
    const share = async () => {
      const url = `${window.location.origin}/pedir/perfil/${prof.handle}`;
      try {
        if (navigator.share) await navigator.share({ title: prof.name, url });
        else {
          await navigator.clipboard.writeText(url);
          toast('Link do perfil copiado');
        }
      } catch {
        /* cancelado */
      }
    };
    return prof.mine ? (
      <span className="cy-profile__btns">
        <Button variant="secondary" onClick={() => setEdit(true)}>
          Editar perfil
        </Button>
        <Button
          variant="secondary"
          icon={<Plus size={17} />}
          onClick={() => go(navigate, '/pedir/publicar', 'up')}
        >
          Postar
        </Button>
        <Button
          variant="secondary"
          icon={<Send size={16} />}
          aria-label="Compartilhar perfil"
          onClick={() => void share()}
        />
      </span>
    ) : (
      <span className="cy-profile__btns">
        {menu.community?.allowFollow && (
          <FollowButton
            handle={prof.handle}
            following={prof.followedByMe}
            onChange={(f, n) =>
              setView((v) =>
                v ? { ...v, profile: { ...v.profile, followedByMe: f, followers: n } } : v,
              )
            }
          />
        )}
        <Button
          variant="secondary"
          icon={<Send size={16} />}
          aria-label="Compartilhar perfil"
          onClick={() => void share()}
        />
      </span>
    );
  }
}
