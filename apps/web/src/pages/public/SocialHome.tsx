import { levelOf, toCents } from '@comandou/shared';
import {
  Bell,
  Bike,
  ChevronRight,
  Clock,
  Gift,
  ReceiptText,
  UserRound,
  UtensilsCrossed,
} from 'lucide-react';
import { CSSProperties, Suspense, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { Mascot } from '../../design-system';
import { SlideTabs } from '../../features/ui/SlideTabs';
import { brl } from '../../lib/money';
import { CustomerAvatar } from './avatars';
import { useStore } from './context';
import { AtTableTile } from './AtTableTile';
import { Banners, OpenBadge, ProductGrid, StoreInfo, useOpenProduct } from './HomeScreen';
import { nextGoal, useLoyalty } from './LoyaltyScreens';
import { ReserveCard } from './ReservationScreens';
import { buildSections, requestJump, sectionGlyph, sectionPhoto, useLayout } from './sections';
import {
  bannersFor,
  greeting,
  type HomeMode,
  homeModes,
  menuPathOf,
  startMode,
} from './social-home';
import { loyaltyUnit, type PublicBanner, recentOrders, seenNotices } from './store';
import { track } from './pixel';
import { Photo } from './ui';
import { lazyPage } from '../../lib/lazy-page';

// Comunidade (0.301): as bolinhas das categorias, o feed e os botões do topo vêm à parte (o
// Início aparece antes; eles chegam logo em seguida).
const CategoryStories = lazyPage(
  () => import('./community/Feed'),
  (m) => m.CategoryStories,
);
const CommunityFeed = lazyPage(
  () => import('./community/Feed'),
  (m) => m.CommunityFeed,
);
const CommunityTools = lazyPage(
  () => import('./community/Feed'),
  (m) => m.CommunityTools,
);

const MODE_KEY = 'cm-sf-home-mode';
function savedMode() {
  try {
    return localStorage.getItem(MODE_KEY);
  } catch {
    return null;
  }
}
function saveMode(m: HomeMode) {
  try {
    localStorage.setItem(MODE_KEY, m);
  } catch {
    // Sem armazenamento (aba anônima): só não lembra na próxima visita.
  }
}

/** Topo: "Boa tarde, nome", a frase da loja, aberta/fechada, o sino e a conta. */
function SocialTop({ phone }: { phone: boolean }) {
  const { menu, account, rules } = useStore();
  const me = account?.customer ?? null;
  const first = me?.name.trim().split(/\s+/)[0];
  const live = menu.notices ?? [];
  const fresh = useMemo(() => {
    const seen = new Set(seenNotices());
    return live.some((id) => !seen.has(id));
  }, [live]);
  return (
    <header className="so-top">
      <div className="so-top__text">
        <h1 className="so-top__hi">
          {greeting(new Date().getHours())}
          {first ? `, ${first}` : ''}
        </h1>
        <p className="so-top__sub">{menu.appearance.headline || 'Fome de quê hoje?'}</p>
      </div>
      <div className="so-top__tools">
        <OpenBadge open={menu.store.isOpen} />
        {menu.community?.interact && (
          <Suspense fallback={null}>
            <CommunityTools phone={phone} />
          </Suspense>
        )}
        {live.length > 0 && (
          <Link
            className="hm-iconbtn"
            to="/pedir/conta/notificacoes"
            aria-label={fresh ? 'Avisos da loja (novos)' : 'Avisos da loja'}
          >
            <Bell size={20} />
            {fresh && <i className="hm-iconbtn__dot" aria-hidden />}
          </Link>
        )}
        {/* No tablet e no notebook a conta já está no menu (barra do topo ou lateral). */}
        {phone && rules.accountLogin && (
          <Link
            className="hm-iconbtn hm-iconbtn--me"
            to="/pedir/conta"
            aria-label="Minha conta"
            data-me={me ? '' : undefined}
          >
            {me ? <CustomerAvatar customer={me} size={40} decorative /> : <UserRound size={20} />}
          </Link>
        )}
      </div>
    </header>
  );
}

/** "Meus pontos": saldo, nível e quanto falta para a próxima recompensa. */
function PointsCard() {
  const l = useLoyalty();
  const { account, rules } = useStore();
  if (!l) return null;
  const acc = l.account;
  if (!acc)
    return rules.accountLogin && !account?.customer ? (
      <Link className="so-points so-points--join" to="/pedir/conta">
        <Gift size={20} aria-hidden className="so-points__icon" />
        <span className="so-points__join">
          <strong>Ganhe {loyaltyUnit(l)} a cada pedido</strong>
          <small>Entre na sua conta e troque por prêmios</small>
        </span>
        <ChevronRight size={18} aria-hidden />
      </Link>
    ) : null;
  const level = l.levels?.length ? levelOf(l.levels, acc.earned ?? 0).current : null;
  const goal = nextGoal(l, acc.balance);
  const ready = l.rewards.filter((r) => r.cost <= acc.balance).length;
  return (
    <Link className="so-points" to="/pedir/fidelidade">
      <span className="so-points__head">
        <Gift size={18} aria-hidden className="so-points__icon" />
        <strong>Meus {loyaltyUnit(l)}</strong>
        {level && (
          <span
            className="hm-level"
            style={level.color ? ({ '--lv': level.color } as CSSProperties) : undefined}
          >
            {level.name}
          </span>
        )}
        <span className="so-points__all">
          Ver todos <ChevronRight size={15} aria-hidden />
        </span>
      </span>
      <span className="so-points__nums">
        <span>
          <b>{acc.balance.toLocaleString('pt-BR')}</b>
          <small>{loyaltyUnit(l, acc.balance)} agora</small>
        </span>
        <span>
          <b>{ready}</b>
          <small>{ready === 1 ? 'prêmio para trocar' : 'prêmios para trocar'}</small>
        </span>
        <span>
          <b>{goal ? (goal.cost - acc.balance).toLocaleString('pt-BR') : '—'}</b>
          <small>{goal ? `para ${goal.name}` : 'tudo liberado'}</small>
        </span>
      </span>
    </Link>
  );
}

/**
 * Início no estilo de app (0.289, fase 1 do cardápio social): saudação, Salão ou Delivery, o
 * carrossel com foto ou vídeo, os atalhos do jeito escolhido, o pedido em andamento, os pontos,
 * os mais pedidos e as categorias. O cardápio inteiro fica em `/pedir/cardapio` (botão do meio).
 */
export function SocialHome() {
  const { menu, rules, product } = useStore();
  const phone = useLayout() === 'phone';
  const navigate = useNavigate();
  const open = useOpenProduct();
  const [info, setInfo] = useState(false);
  const r = menu.restaurant;
  const s = menu.store;
  const community = menu.community;
  const menuPath = menuPathOf(menu);
  const modes = homeModes(menu, { reservations: rules.reservations });
  const [mode, setModeState] = useState<HomeMode>(() => startMode(modes, savedMode()));
  const setMode = (m: HomeMode) => {
    saveMode(m);
    setModeState(m);
  };
  const sections = useMemo(() => buildSections(menu), [menu]);
  const popular = sections.find((c) => c.id === '__popular' || c.id === '__featured');
  const cats = sections.filter((c) => !c.id.startsWith('__'));
  const recent = useMemo(() => recentOrders().filter((o) => !o.tableId), []);
  const banners = bannersFor(menu.banners, mode);
  useEffect(() => {
    // O Início entra com o fade dos cartões só na primeira visita (igual ao cardápio).
    const root = document.documentElement;
    if (root.hasAttribute('data-sf-seen')) return;
    const t = window.setTimeout(() => root.setAttribute('data-sf-seen', ''), 600);
    return () => window.clearTimeout(t);
  }, []);

  function pickBanner(b: PublicBanner) {
    track('click_banner', { targetId: b.id });
    if (b.targetType === 'product') {
      const p = product(b.targetId!);
      if (p) open(p);
    } else if (b.targetType === 'category') goCategory(b.targetId!);
  }
  function goCategory(id: string) {
    requestJump(id);
    navigate(menuPath);
  }
  const fee = s.deliveryZones
    ? 'Taxa pelo bairro'
    : toCents(s.deliveryFee)
      ? `Entrega ${brl(s.deliveryFee)}`
      : 'Entrega grátis';

  const storeBtn = (
    <button type="button" className="so-store" onClick={() => setInfo(true)}>
      <Photo src={r.logoUrl} alt={r.name} className="so-store__logo" eager w={320} />
      <span className="so-store__text">
        <strong>{r.name}</strong>
        <small>{r.address || 'Horários, entrega e retirada'}</small>
      </span>
      <ChevronRight size={18} aria-hidden />
    </button>
  );
  const modeTabs = modes.length > 1 && (
    <SlideTabs
      className="so-modes"
      label="Salão ou Delivery"
      value={mode}
      onChange={setMode}
      tabs={[
        { value: 'salao', label: 'Salão' },
        { value: 'delivery', label: 'Delivery' },
      ]}
    />
  );
  const carousel = (
    <Banners
      className="banners--social"
      banners={banners}
      cover={r.coverUrl}
      name={r.name}
      onPick={pickBanner}
    />
  );
  const quick = (
    <>
      <nav className="so-quick" aria-label="Atalhos">
        {mode === 'salao' ? (
          <>
            {rules.reservations && <ReserveCard quick />}
            <AtTableTile quick />
            <Link className="so-quick__btn" to={menuPath}>
              <UtensilsCrossed size={19} aria-hidden />
              <span>Ver o cardápio</span>
            </Link>
          </>
        ) : (
          <>
            <Link className="so-quick__btn" to={menuPath}>
              <UtensilsCrossed size={19} aria-hidden />
              <span>Pedir agora</span>
            </Link>
            <Link className="so-quick__btn" to="/pedir/pedidos">
              <ReceiptText size={19} aria-hidden />
              <span>Meus pedidos</span>
            </Link>
          </>
        )}
      </nav>

      {mode === 'delivery' && (s.acceptsDelivery || s.acceptsPickup) && (
        <p className="so-deliv">
          <Clock size={15} aria-hidden /> {s.etaMin}–{s.etaMax} min
          {s.acceptsDelivery && (
            <>
              <i aria-hidden>·</i>
              <Bike size={15} aria-hidden /> {fee}
            </>
          )}
          {!s.acceptsDelivery && s.acceptsPickup && (
            <>
              <i aria-hidden>·</i> Retirada no balcão
            </>
          )}
        </p>
      )}

      {recent[0] && (
        <Link className="ongoing so-ongoing" to={`/pedido/${recent[0].token}`}>
          <span className="ongoing__dot" aria-hidden />
          Pedido #{recent[0].number}
          <ChevronRight size={16} />
        </Link>
      )}

      <PointsCard />
    </>
  );

  return (
    <div className="so" data-mode={mode}>
      {phone ? (
        <>
          <div className="sf-wrap">
            <SocialTop phone />
            {community?.showWatch && (
              <Suspense fallback={<div className="cy-stories cy-stories--wait" />}>
                <CategoryStories />
              </Suspense>
            )}
            {storeBtn}
            {modeTabs}
          </div>
          {carousel}
          <div className="sf-wrap so-body">{quick}</div>
        </>
      ) : (
        // Tablet e notebook: o carrossel grande à esquerda e, ao lado, a loja, o Salão/Delivery,
        // os atalhos e os pontos numa coluna (no tablet em pé, a coluna desce para baixo dele).
        <div className="sf-wrap">
          <SocialTop phone={false} />
          {community?.showWatch && (
            <Suspense fallback={<div className="cy-stories cy-stories--wait" />}>
              <CategoryStories />
            </Suspense>
          )}
          <div className="so-hero">
            <div className="so-hero__media">{carousel}</div>
            <div className="so-hero__side">
              {storeBtn}
              {modeTabs}
              {quick}
            </div>
          </div>
        </div>
      )}

      <div className="sf-wrap so-body">
        {popular && popular.products.length > 0 && (
          <section className="sec so-sec" aria-labelledby="so-popular">
            <h2 className="sec__title" id="so-popular">
              {popular.name}
            </h2>
            <div className="so-feat">
              <ProductGrid list={popular.products.slice(0, 8)} />
            </div>
          </section>
        )}

        {cats.length > 0 && !community?.showWatch && (
          <section className="sec so-sec" aria-labelledby="so-cats">
            <div className="so-sec__head">
              <h2 className="sec__title" id="so-cats">
                Cardápio
              </h2>
              <Link className="so-sec__more" to={menuPath}>
                Ver tudo <ChevronRight size={15} aria-hidden />
              </Link>
            </div>
            <div className="so-cats">
              {cats.map((c, i) => (
                <button
                  key={c.id}
                  type="button"
                  className="ctile"
                  style={{ '--i': Math.min(i, 8) } as CSSProperties}
                  onClick={() => goCategory(c.id)}
                >
                  <Photo
                    src={sectionPhoto(c)}
                    alt={c.name}
                    className="ctile__photo"
                    glyph={sectionGlyph(c)}
                    w={320}
                  />
                  <span>{c.name}</span>
                </button>
              ))}
            </div>
          </section>
        )}

        <Link className="cta so-cta" to={menuPath}>
          Ver o cardápio completo <ChevronRight size={18} aria-hidden />
        </Link>

        {community?.showFeed && (
          <Suspense fallback={null}>
            <CommunityFeed />
          </Suspense>
        )}

        <footer className="store-foot">
          <p className="store-foot__brand">
            <Mascot size={20} badge /> Pedidos online por <strong>Comandou</strong>
          </p>
        </footer>
      </div>

      <StoreInfo open={info} onClose={() => setInfo(false)} />
    </div>
  );
}
