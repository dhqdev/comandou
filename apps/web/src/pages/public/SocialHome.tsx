import { levelOf, toCents } from '@comandou/shared';
import { Bike, ChevronRight, Clock, Gift, ReceiptText, UtensilsCrossed } from 'lucide-react';
import { CSSProperties, Suspense, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { SlideTabs } from '../../features/ui/SlideTabs';
import { brl } from '../../lib/money';
import { useStore } from './context';
import { AtTableTile } from './AtTableTile';
import { TableCard } from './TableCard';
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
import { loyaltyUnit, type PublicBanner, recentOrders } from './store';
import { track } from './pixel';
import { Photo } from './ui';
import { lazyPage } from '../../lib/lazy-page';
import { DayGlyph, useHour } from './DayGlyph';
import { SeasonGarland, SeasonMark } from '../../features/seasons/season';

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

/**
 * Topo do Início (02/12, pedido do David): só o "Boa noite, David" com o desenho do momento do
 * dia e o selo de loja aberta. Saíram a frase da loja, o coração dos avisos da comunidade, o sino
 * e a foto da conta (a conta é a aba de baixo).
 */
function SocialTop() {
  const { menu, account } = useStore();
  const me = account?.customer ?? null;
  const first = me?.name.trim().split(/\s+/)[0];
  const hour = useHour();
  return (
    <>
      <header className="so-top">
        {/* Época do ano: o gorro, o chapéu de palha ou as orelhas pousam no desenho do dia. */}
        <SeasonMark>
          <DayGlyph hour={hour} />
        </SeasonMark>
        <h1 className="so-top__hi">
          {greeting(hour)}
          {first ? `, ${first}` : ''}
        </h1>
        <OpenBadge open={menu.store.isOpen} />
      </header>
      <SeasonGarland />
    </>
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
 * Início no estilo de app (0.306, pedido do David): o feed. No topo a saudação e as bolinhas das
 * categorias; embaixo os posts dos clientes e os da própria loja. A loja, o Salão/Delivery, os
 * banners, os atalhos, os pontos e os mais pedidos saíram daqui: o pedido começa no Cardápio
 * (botão do meio), que pergunta como o cliente vai pedir. Sem o feed ligado na loja, fica o
 * Início da fase 1 (abaixo).
 */
export function SocialHome() {
  const { menu, table } = useStore();
  const community = menu.community;
  useFirstVisitFade();
  if (!community?.showFeed) return <ClassicSocialHome />;
  return (
    <div className="so so--feed">
      <div className="sf-wrap">
        <SocialTop />
        {community.showWatch && (
          <Suspense fallback={<div className="cy-stories cy-stories--wait" />}>
            <CategoryStories />
          </Suspense>
        )}
        {/* Mesa do QR Code (0.314): a mesa e os atalhos dela antes do feed. */}
        {table && <TableCard />}
      </div>
      <div className="sf-wrap so-body">
        <Suspense fallback={null}>
          <CommunityFeed />
        </Suspense>
      </div>
    </div>
  );
}

/** O Início entra com o fade dos cartões só na primeira visita (igual ao cardápio). */
function useFirstVisitFade() {
  useEffect(() => {
    const root = document.documentElement;
    if (root.hasAttribute('data-sf-seen')) return;
    const t = window.setTimeout(() => root.setAttribute('data-sf-seen', ''), 600);
    return () => window.clearTimeout(t);
  }, []);
}

/**
 * Início da fase 1 (0.289), para a loja com o Início de app ligado mas sem o feed da comunidade:
 * saudação, Salão ou Delivery, o carrossel com foto ou vídeo, os atalhos do jeito escolhido, o
 * pedido em andamento, os pontos, os mais pedidos e as categorias.
 */
function ClassicSocialHome() {
  const { menu, rules, product, table } = useStore();
  const phone = useLayout() === 'phone';
  const navigate = useNavigate();
  const open = useOpenProduct();
  const [info, setInfo] = useState(false);
  const r = menu.restaurant;
  const s = menu.store;
  const community = menu.community;
  const menuPath = menuPathOf(menu);
  // Na mesa do QR Code o jeito é um só (Salão), sem Delivery nem Retirar (0.314).
  const modes: HomeMode[] = table
    ? ['salao']
    : homeModes(menu, { reservations: rules.reservations });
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
  const quick = table ? (
    <>
      <TableCard />
      <PointsCard />
    </>
  ) : (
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
            <SocialTop />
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
          <SocialTop />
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
      </div>

      <StoreInfo open={info} onClose={() => setInfo(false)} />
    </div>
  );
}
