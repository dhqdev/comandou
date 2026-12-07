import { compactCount, scheduleText } from '@comandou/shared';
import {
  AtSign,
  Bookmark,
  CalendarDays,
  ChevronRight,
  CreditCard,
  Gift,
  Grid3x3,
  Heart,
  Info,
  KeyRound,
  LifeBuoy,
  LogOut,
  MapPin,
  Menu as MenuIcon,
  MessageCircle,
  Moon,
  Plus,
  ReceiptText,
  Send,
  ShieldCheck,
  Store,
  Sun,
  UserPlus,
  UserRound,
  X,
} from 'lucide-react';
import {
  type CSSProperties,
  type ReactNode,
  type TouchEvent as ReactTouchEvent,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { Link, useNavigate } from 'react-router';
import { clickPoint, switchTheme, useTheme, useToast } from '../../design-system';
import { useBackCloses } from '../../design-system/back-closes';
import { AccountScreen, liveOrder, useAccountOrders } from './AccountScreens';
import { CustomerAvatar } from './avatars';
import { useStoreChat } from './chat';
import { useStore } from './context';
import * as C from './community/api';
import { go } from './community/motion';
import { PostTile, useMine } from './community/parts';
import { EditProfile, FollowList } from './community/ProfileScreen';
import { GGroup, GItem, GShortcut } from './gkit';
import { useLoyalty } from './LoyaltyScreens';
import { ProfilePhoto } from './ProfilePhoto';
import { useLayout } from './sections';
import {
  type AccountOrder,
  type CustomerAccount,
  fmtPhone,
  loyaltyUnit,
  PAYMENT_OPTIONS,
  STEP_LABEL,
} from './store';
import { brl } from '../../lib/money';
import { sizedMedia } from '../../lib/media-size';
import './me.css';

/**
 * Aba da conta com a comunidade ligada (0.306, pedido do David): o perfil do cliente no jeito do
 * Instagram (foto, posts, seguidores, seguindo, bio e a grade dos posts) e um menu lateral (☰)
 * que desliza com tudo da conta: dados, endereços, pagamento, pedidos, pontos, cupons, ajuda e
 * sair, nas peças no jeito dos apps do Google (gkit.tsx). Sem conta aberta, a tela de entrar.
 */
export function MeScreen() {
  const { account } = useStore();
  const me = account?.customer ?? null;
  if (!account || !me) return <AccountScreen />;
  return <MyProfile me={me} />;
}

function MyProfile({ me }: { me: CustomerAccount }) {
  const { menu, rules, account } = useStore();
  const navigate = useNavigate();
  const layout = useLayout();
  const toast = useToast();
  const loyalty = useLoyalty();
  const mine = useMine(true);
  const handle = mine?.profile?.handle ?? null;
  const [view, setView] = useState<C.ProfileView | null>(null);
  const [tab, setTab] = useState<'posts' | 'saved' | 'tagged'>('posts');
  const [saved, setSaved] = useState<C.Post[] | null>(null);
  const [tagged, setTagged] = useState<C.Post[] | null>(null);
  const [list, setList] = useState<'followers' | 'following' | null>(null);
  const [edit, setEdit] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const wide = useWide();
  const sideMenu = layout === 'desktop' && wide;
  const orders = useAccountOrders(true);
  const live = liveOrder(orders);
  const community = menu.community;

  const load = () => {
    if (!handle) return setView(null);
    C.profile(handle).then(
      (v) => {
        C.remember(v.posts);
        setView(v);
      },
      () => setView(null),
    );
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(load, [handle]);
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
  // Marcações (0.316): posts em que me marcaram com @.
  useEffect(() => {
    if (tab !== 'tagged' || tagged) return;
    if (!handle) return setTagged([]);
    C.tagged(handle).then(
      (r) => {
        C.remember(r.posts);
        setTagged(r.posts);
      },
      () => setTagged([]),
    );
  }, [tab, tagged, handle]);

  const p = view?.profile;
  const first = me.name.trim().split(/\s+/)[0];
  const posts =
    tab === 'saved' ? saved : tab === 'tagged' ? tagged : (view?.posts ?? (handle ? null : []));
  const balance = loyalty?.account?.balance ?? null;
  const home = useStore().account?.addresses.find((a) => a.isDefault);

  async function share() {
    const url = handle
      ? `${window.location.origin}/pedir/perfil/${handle}`
      : `${window.location.origin}/pedir`;
    try {
      if (navigator.share) await navigator.share({ title: p?.name ?? me.name, url });
      else {
        await navigator.clipboard.writeText(url);
        toast('Link copiado');
      }
    } catch {
      /* cancelado */
    }
  }

  const publish = () => go(navigate, '/pedir/publicar', 'up');
  const publishBtn = community?.interact ? (
    <button type="button" className="me-iconbtn" aria-label="Publicar" onClick={publish}>
      <Plus size={24} />
    </button>
  ) : null;
  const menuBtn = (
    <button
      type="button"
      className="me-iconbtn"
      aria-label="Menu da conta"
      aria-haspopup="dialog"
      aria-expanded={drawer}
      onClick={() => setDrawer(true)}
    >
      <MenuIcon size={24} />
    </button>
  );
  const stats = (
    <div className="me-stats">
      <span className="me-stat">
        <b>{compactCount(p?.posts ?? 0)}</b>
        <small>{(p?.posts ?? 0) === 1 ? 'post' : 'posts'}</small>
      </span>
      <button
        type="button"
        className="me-stat"
        disabled={!handle}
        onClick={() => setList('followers')}
      >
        <b>{compactCount(p?.followers ?? 0)}</b>
        <small>{(p?.followers ?? 0) === 1 ? 'seguidor' : 'seguidores'}</small>
      </button>
      <button
        type="button"
        className="me-stat"
        disabled={!handle}
        onClick={() => setList('following')}
      >
        <b>{compactCount(p?.following ?? 0)}</b>
        <small>seguindo</small>
      </button>
    </div>
  );
  const bio = p?.bio ? (
    <p className="me-bio">{p.bio}</p>
  ) : // Menos texto (03/12): só a contagem de pedidos, quando há.
  p?.orders ? (
    <p className="me-bio me-bio--soft">
      {p.orders} {p.orders === 1 ? 'pedido' : 'pedidos'}
    </p>
  ) : null;
  const btns = (
    <div className="me-btns">
      <button
        type="button"
        className="me-btn"
        onClick={() => (mine?.profile ? setEdit(true) : navigate('/pedir/conta/dados'))}
      >
        Editar perfil
      </button>
      <button type="button" className="me-btn" onClick={() => void share()}>
        Compartilhar perfil
      </button>
    </div>
  );
  let n = 0;
  const page = (
    <div className="me gk-enter" data-layout={layout}>
      {layout === 'phone' ? (
        <>
          <header className="me-top">
            <strong className="me-top__name">{handle ? `@${handle}` : first}</strong>
            <span className="me-top__tools">
              {publishBtn}
              {menuBtn}
            </span>
          </header>
          <section className="me-head">
            <div className="me-head__row">
              <span className="me-head__photo">
                <ProfilePhoto me={me} size={88} />
              </span>
              {stats}
            </div>
            <h1 className="me-name">{p?.name ?? me.name}</h1>
            {bio}
            {btns}
          </section>
        </>
      ) : (
        // Tablet e notebook (03/12): como o Instagram no computador. Foto grande à esquerda e, ao
        // lado, o @ com os botões, os números numa linha, o nome e a bio.
        <section className="me-dh">
          <span className="me-dh__photo">
            <ProfilePhoto me={me} size={layout === 'desktop' ? 160 : 132} />
          </span>
          <div className="me-dh__info">
            <div className="me-dh__row">
              <strong className="me-dh__handle">{handle ? `@${handle}` : first}</strong>
              {btns}
              <span className="me-dh__tools">
                {publishBtn}
                {!sideMenu && menuBtn}
              </span>
            </div>
            {stats}
            <h1 className="me-dh__name">{p?.name ?? me.name}</h1>
            {bio}
          </div>
        </section>
      )}

      {live && <LiveOrderCard o={live} />}

      {/* Falta e-mail, aniversário ou endereço: um toque abre o cadastro em etapas (0.353). */}
      {(() => {
        const missing = [
          !me.email && 'e-mail',
          !me.birthDay && 'aniversário',
          rules.delivery && !account?.addresses.length && 'endereço',
        ].filter(Boolean);
        return missing.length ? (
          <Link className="me-complete" to="/pedir/conta/completar">
            <span
              className="me-complete__ring"
              aria-hidden
              style={{ '--p': 1 - missing.length / 3 } as CSSProperties}
            >
              <UserRound size={18} />
            </span>
            <span className="me-complete__text">
              <strong>Complete seu cadastro</strong>
              <small>
                Falta{' '}
                {missing.length > 1
                  ? `${missing.slice(0, -1).join(', ')} e ${missing.at(-1)}`
                  : missing[0]}
              </small>
            </span>
            <ChevronRight aria-hidden />
          </Link>
        ) : null;
      })()}

      {/* Destaques: os atalhos da conta em bolinhas coloridas, como nos apps do Google. */}
      <nav className="me-shorts" aria-label="Atalhos da conta">
        <GShortcut
          i={n++}
          tone="orange"
          icon={<ReceiptText />}
          label="Pedidos"
          to="/pedir/pedidos"
        />
        {loyalty && (
          <GShortcut
            i={n++}
            tone="amber"
            icon={<Gift />}
            label={loyalty.mode === 'stamps' ? 'Carimbos' : 'Pontos'}
            value={balance !== null ? balance.toLocaleString('pt-BR') : undefined}
            to="/pedir/fidelidade"
          />
        )}
        {rules.favorites && (
          <GShortcut i={n++} tone="red" icon={<Heart />} label="Favoritos" to="/pedir/favoritos" />
        )}
        {rules.delivery && (
          <GShortcut
            i={n++}
            tone="teal"
            icon={<MapPin />}
            label="Endereços"
            value={home ? home.label || undefined : undefined}
            to="/pedir/conta/enderecos"
          />
        )}
      </nav>

      <div className="cy-tabs me-tabs" role="tablist" aria-label="O que mostrar">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'posts'}
          onClick={() => setTab('posts')}
        >
          <Grid3x3 size={18} aria-hidden /> Posts
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'tagged'}
          onClick={() => setTab('tagged')}
        >
          <AtSign size={18} aria-hidden /> Marcações
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'saved'}
          onClick={() => setTab('saved')}
        >
          <Bookmark size={18} aria-hidden /> Salvos
        </button>
      </div>
      {posts === null ? (
        <div className="cy-grid">
          {Array.from({ length: 6 }, (_, i) => (
            <span key={i} className="cy-sk cy-sk--tile" />
          ))}
        </div>
      ) : posts.length === 0 ? (
        <div className="me-empty">
          <span className="me-empty__ring" aria-hidden>
            {tab === 'saved' ? (
              <Bookmark size={30} />
            ) : tab === 'tagged' ? (
              <AtSign size={30} />
            ) : (
              <Grid3x3 size={30} />
            )}
          </span>
          <strong>
            {tab === 'saved'
              ? 'Nada salvo ainda'
              : tab === 'tagged'
                ? 'Ninguém marcou você ainda'
                : 'Mostre o que você pediu'}
          </strong>
          {tab === 'tagged' && handle && (
            <span>Quando alguém escrever @{handle} num post, ele aparece aqui.</span>
          )}
          {tab === 'posts' && community?.postPoints ? (
            <span>Ganhe {community.postPoints} pts por post</span>
          ) : null}
          {tab === 'posts' && community?.interact && (
            <button type="button" className="me-empty__btn" onClick={publish}>
              Fazer meu primeiro post
            </button>
          )}
        </div>
      ) : (
        <div className="cy-grid">
          {posts.map((x) => (
            <PostTile key={x.id} post={x} />
          ))}
        </div>
      )}

      {!sideMenu && <AccountDrawer open={drawer} onClose={() => setDrawer(false)} />}
      {handle && <FollowList handle={handle} kind={list} onClose={() => setList(null)} />}
      {mine?.profile && p && (
        <EditProfile
          open={edit}
          stay
          onClose={() => {
            setEdit(false);
            load();
          }}
          initial={p}
        />
      )}
    </div>
  );
  if (!sideMenu) return page;
  // Notebook largo: o menu da conta (o mesmo do ☰ do celular) fica aberto ao lado do perfil.
  return (
    <div className="me-desk">
      {page}
      <aside className="me-side" aria-label="Menu da conta">
        <DrawerBody inline onClose={() => undefined} />
      </aside>
    </div>
  );
}

/** Notebook com espaço para o perfil (935px) e o menu da conta ao lado. */
const WIDE = '(min-width: 1360px)';
function useWide() {
  return useSyncExternalStore(
    (cb) => {
      const m = window.matchMedia?.(WIDE);
      m?.addEventListener?.('change', cb);
      return () => m?.removeEventListener?.('change', cb);
    },
    () => !!window.matchMedia?.(WIDE).matches,
    () => false,
  );
}

/**
 * Menu lateral da conta: desliza da direita (arrastar para a direita ou tocar fora fecha; o
 * voltar do Android também). As opções em grupos, cada assunto com a sua cor.
 */
function AccountDrawer({ open, onClose }: { open: boolean; onClose(): void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [shown, setShown] = useState(open);
  useBackCloses(open, onClose);
  useLayoutEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open) {
      setShown(true);
      d.removeAttribute('data-closing');
      if (!d.open) d.showModal?.();
      return;
    }
    if (!d.open) return;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    d.setAttribute('data-closing', '');
    const t = window.setTimeout(
      () => {
        d.close?.();
        d.removeAttribute('data-closing');
        setShown(false);
      },
      reduce ? 0 : 210,
    );
    return () => window.clearTimeout(t);
  }, [open]);

  // Arrastar para a direita fecha.
  const drag = useRef<{ x: number; y: number; dx: number; on: boolean } | null>(null);
  const onStart = (e: ReactTouchEvent) => {
    const t = e.touches[0];
    drag.current = t ? { x: t.clientX, y: t.clientY, dx: 0, on: false } : null;
  };
  const onMove = (e: ReactTouchEvent) => {
    const d = drag.current;
    const t = e.touches[0];
    const el = ref.current;
    if (!d || !t || !el) return;
    const dx = t.clientX - d.x;
    if (!d.on) {
      if (Math.abs(dx) < 8 && Math.abs(t.clientY - d.y) < 8) return;
      if (dx < 0 || Math.abs(t.clientY - d.y) > Math.abs(dx)) {
        drag.current = null;
        return;
      }
      d.on = true;
    }
    d.dx = Math.max(0, dx);
    el.setAttribute('data-dragging', '');
    el.style.transform = `translateX(${d.dx}px)`;
  };
  const onEnd = () => {
    const d = drag.current;
    const el = ref.current;
    drag.current = null;
    if (!d?.on || !el) return;
    el.removeAttribute('data-dragging');
    el.style.removeProperty('transform');
    if (d.dx > 80) onClose();
  };

  return (
    <dialog
      ref={ref}
      className="me-drawer"
      aria-label="Menu da conta"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      onClose={(e) => {
        if (e.target === e.currentTarget && open) onClose();
      }}
      onTouchStart={onStart}
      onTouchMove={onMove}
      onTouchEnd={onEnd}
      onTouchCancel={onEnd}
    >
      {shown && <DrawerBody onClose={onClose} />}
    </dialog>
  );
}

function DrawerBody({ onClose, inline = false }: { onClose(): void; inline?: boolean }) {
  const { account, logout, menu, rules, favs, customer } = useStore();
  const chat = useStoreChat();
  const loyalty = useLoyalty();
  const toast = useToast();
  const [theme] = useTheme();
  const me = account?.customer;
  if (!me) return null;
  const dark = theme === 'dark';
  const home = account.addresses.find((a) => a.isDefault) ?? account.addresses[0];
  const payLabel = PAYMENT_OPTIONS.find((o) => o.value === customer.paymentMethod)?.label;
  const referral = loyalty?.referral ?? null;
  const unit = (x: number) => (loyalty ? loyaltyUnit(loyalty, x) : 'pontos');
  // Fecha o menu ao escolher uma opção (a tela nova abre por trás).
  const pick = () => onClose();
  let i = 0;
  const groups: ReactNode[] = [];
  groups.push(
    <GGroup key="conta" title="Sua conta">
      <GItem
        i={i++}
        tone="green"
        icon={<UserRound />}
        title="Seus dados"
        hint={me.email ?? 'Nome, e-mail, CPF e aniversário'}
        to="/pedir/conta/dados"
        onClick={pick}
      />
      {rules.delivery && (
        <GItem
          i={i++}
          tone="teal"
          icon={<MapPin />}
          title="Endereços"
          hint={home ? `${home.street}, ${home.number}` : 'Nenhum salvo ainda'}
          to="/pedir/conta/enderecos"
          onClick={pick}
        />
      )}
      {rules.delivery && (
        <GItem
          i={i++}
          tone="blue"
          icon={<CreditCard />}
          title="Pagamento"
          hint={payLabel ? `Preferida: ${payLabel}` : 'Formas de pagar'}
          to="/pedir/conta/pagamento"
          onClick={pick}
        />
      )}
      <GItem
        i={i++}
        tone="indigo"
        icon={<KeyRound />}
        title="Senha"
        hint="Criar ou trocar a senha"
        to="/pedir/conta/senha"
        onClick={pick}
      />
    </GGroup>,
  );
  groups.push(
    <GGroup key="pedidos" title="Pedidos e vantagens">
      <GItem
        i={i++}
        tone="orange"
        icon={<ReceiptText />}
        title="Pedidos"
        hint="Acompanhe e peça de novo"
        to="/pedir/pedidos"
        onClick={pick}
      />
      {loyalty && (
        <GItem
          i={i++}
          tone="amber"
          icon={<Gift />}
          title={loyalty.mode === 'stamps' ? 'Carimbos' : 'Pontos'}
          hint={
            loyalty.account
              ? `${loyalty.account.balance.toLocaleString('pt-BR')} ${unit(loyalty.account.balance)} agora`
              : 'Junte a cada pedido'
          }
          to="/pedir/fidelidade"
          onClick={pick}
        />
      )}
      {rules.favorites && (
        <GItem
          i={i++}
          tone="red"
          icon={<Heart />}
          title="Favoritos"
          hint={
            favs.length ? `${favs.length} ${favs.length === 1 ? 'item' : 'itens'}` : 'Nenhum ainda'
          }
          to="/pedir/favoritos"
          onClick={pick}
        />
      )}
      {rules.reservations && (
        <GItem
          i={i++}
          tone="purple"
          icon={<CalendarDays />}
          title="Reservas"
          hint="Reservar e ver as suas"
          to="/pedir/reservas"
          onClick={pick}
        />
      )}
      {rules.loyalty && referral && (
        <GItem
          i={i++}
          tone="green"
          icon={<UserPlus />}
          title="Indique um amigo"
          hint={
            referral.points > 0
              ? `Ganhe ${referral.points.toLocaleString('pt-BR')} ${unit(referral.points)}`
              : 'Convide quem ainda não pede'
          }
          to="/pedir/conta/indique"
          onClick={pick}
        />
      )}
    </GGroup>,
  );
  groups.push(
    <GGroup key="ajuda" title="Ajuda e loja">
      {chat.enabled && (
        <GItem
          i={i++}
          tone="blue"
          icon={<MessageCircle />}
          title="Conversa com a loja"
          hint={
            chat.unread
              ? `${chat.unread} ${chat.unread === 1 ? 'resposta nova' : 'respostas novas'}`
              : 'Fale com a gente'
          }
          count={chat.unread}
          to="/pedir/conversa"
          onClick={pick}
        />
      )}
      <GItem
        i={i++}
        tone="teal"
        icon={<Store />}
        title="A loja"
        hint={scheduleText(menu.store.isOpen, menu.store.schedule)}
        to="/pedir/conta/loja"
        onClick={pick}
      />
      <GItem
        i={i++}
        tone="gray"
        icon={<LifeBuoy />}
        title="Ajuda"
        hint="Perguntas frequentes"
        to="/pedir/conta/ajuda"
        onClick={pick}
      />
      <GItem
        i={i++}
        tone="gray"
        icon={<Info />}
        title="Sobre"
        hint={menu.restaurant.name}
        to="/pedir/conta/sobre"
        onClick={pick}
      />
    </GGroup>,
  );
  groups.push(
    <GGroup key="prefs" title="Preferências">
      {menu.appearance.theme === 'auto' && (
        <GItem
          i={i++}
          tone="indigo"
          icon={dark ? <Moon /> : <Sun />}
          title="Tema escuro"
          hint={dark ? 'Ligado' : 'Desligado'}
          toggle={dark}
          onClick={(e) => switchTheme(dark ? 'light' : 'dark', clickPoint(e, e.currentTarget))}
        />
      )}
      <GItem
        i={i++}
        tone="purple"
        icon={<ShieldCheck />}
        title="Privacidade e dados"
        hint="Baixar ou apagar os seus dados"
        to="/pedir/conta/privacidade"
        onClick={pick}
      />
      <GItem
        i={i++}
        tone="red"
        icon={<LogOut />}
        title="Sair"
        hint="Sair desta conta neste aparelho"
        danger
        onClick={async () => {
          onClose();
          await logout();
          toast('Você saiu da conta');
        }}
      />
    </GGroup>,
  );
  return (
    <div className="me-drawer__inner gk-enter">
      <header className="me-drawer__head">
        <CustomerAvatar customer={me} size={48} decorative />
        <span className="me-drawer__who">
          <strong>{me.name}</strong>
          <small>{fmtPhone(me.phone)}</small>
        </span>
        {!inline && (
          <button type="button" className="me-iconbtn" aria-label="Fechar o menu" onClick={onClose}>
            <X size={22} />
          </button>
        )}
      </header>
      <div className="me-drawer__groups" style={{ '--n': i } as CSSProperties}>
        {groups}
      </div>
    </div>
  );
}

/** Etapas que o pedido percorre até sair da loja, por jeito de pedir (a barrinha do cartão). */
const LIVE_STEPS: Record<AccountOrder['channel'], AccountOrder['step'][]> = {
  delivery: ['awaiting', 'accepted', 'ready', 'dispatched'],
  pickup: ['awaiting', 'accepted', 'ready'],
  table: ['awaiting', 'accepted', 'ready'],
};

/**
 * Pedido em andamento no perfil (0.337, pedido do David: "mais minimalista e mais bonito"): a foto
 * do primeiro item, a etapa em destaque, o número com os itens e o total numa linha só, e uma
 * barrinha fina dividida nas etapas. Sem bolinha pulsando nem fotos empilhadas.
 */
function LiveOrderCard({ o }: { o: AccountOrder }) {
  const steps = LIVE_STEPS[o.channel] ?? LIVE_STEPS.pickup;
  const at = Math.max(0, steps.indexOf(o.step));
  const photo = o.items.find((it) => it.imageUrl)?.imageUrl ?? null;
  const count = o.items.reduce((n, it) => n + (Number.isInteger(it.quantity) ? it.quantity : 1), 0);
  return (
    <Link className="me-live" to={`/pedir/pedidos/${o.id}`} data-step={o.step}>
      <span className="me-live__ph" aria-hidden>
        {photo ? (
          <img src={sizedMedia(photo, 320)} alt="" loading="lazy" decoding="async" />
        ) : (
          <ReceiptText size={20} />
        )}
      </span>
      <span className="me-live__text">
        <strong>{STEP_LABEL[o.step]}</strong>
        <small>
          Pedido #{o.number} · {count} {count === 1 ? 'item' : 'itens'} · {brl(o.total)}
        </small>
      </span>
      <ChevronRight className="me-live__chev" size={18} aria-hidden />
      <span className="me-live__bar" aria-label={`Etapa ${at + 1} de ${steps.length}`}>
        {steps.map((s, k) => (
          <i key={s} data-on={k <= at || undefined} data-now={k === at || undefined} />
        ))}
      </span>
    </Link>
  );
}
