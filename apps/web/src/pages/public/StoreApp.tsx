import { fromCents, storeScreenAllowed } from '@comandou/shared';
import {
  BellRing,
  ChevronRight,
  Gift,
  HandPlatter,
  Heart,
  House,
  MessageCircle,
  ReceiptText,
  ShoppingBag,
  TicketPercent,
  UserRound,
  UtensilsCrossed,
} from 'lucide-react';
import {
  forwardRef,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
} from 'react';
import type { LucideIcon } from 'lucide-react';
import {
  Link,
  Navigate,
  NavLink,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useNavigationType,
} from 'react-router';
import { applyTheme, StoreMark, setPullRefreshHandler, Skeleton } from '../../design-system';
import { api, ApiError } from '../../lib/api';
import { lazyPage, preloadPages } from '../../lib/lazy-page';
import { brl } from '../../lib/money';
import { checkCacheEpoch } from '../../lib/tenant-cache';
import { MenuSkeleton } from '../../app/MenuSkeleton';
import { cachedMenu, forgetMenus, rememberStoreTheme, saveMenu } from '../../lib/menu-boot';
import { CustomerAvatar } from './avatars';
import { StoreChatProvider, useStoreChat } from './chat';
import { StoreProvider, useStore } from './context';
import { FavoritesScreen, HomeScreen } from './HomeScreen';
import { SocialHome } from './SocialHome';
import { isMenuPath, socialHomeOn } from './social-home';
import { LoyaltyScreen } from './LoyaltyScreens';
import { ProductScreen } from './ProductScreen';
import { MyReservationsScreen, ReservationStatusScreen, ReserveScreen } from './ReservationScreens';
import { InstallHint, useHomeScreenMeta } from './InstallHint';
import { TableHere } from './TableHere';
import { TableBillScreen, TableServiceScreen } from './TableServiceScreen';
import {
  captureInvite,
  isTableId,
  rememberTable,
  storedTableId,
  type PublicMenu,
  type StoreStatus,
} from './store';
import { MagicNav, type MagicTab } from './MagicNav';
import { startPixel } from './pixel';
import { useLayout } from './sections';
import { CartPanel, OrderBar, SideBar, StoreStatusLine } from './Shell';
import { Photo } from './ui';
import './public.css';
import './storefront.css';
// Depois do storefront.css: a moldura do tablet e do notebook ajusta as peças comuns.
import './shell.css';
// Por último: o início do app (saudação, faixa da loja, grupos) e as telas novas da Conta.
import './app.css';
// O Início no estilo de app (0.289) e o título do Cardápio dele, depois de tudo.
import './social.css';

/*
 * Quem abre o cardápio baixa só o início e o produto. Sacola, pedidos, conversa e conta vêm em
 * arquivos à parte, baixados em segundo plano logo depois que o cardápio aparece (ao tocar, já
 * estão prontos).
 */
const CartScreen = lazyPage(
  () => import('./CartScreen'),
  (m) => m.CartScreen,
);
const OrdersScreen = lazyPage(
  () => import('./OrdersScreen'),
  (m) => m.OrdersScreen,
);
const PublicOrderPage = lazyPage(
  () => import('./PublicOrderPage'),
  (m) => m.PublicOrderPage,
);
const ChatScreen = lazyPage(
  () => import('./ChatScreen'),
  (m) => m.ChatScreen,
);
const AccountScreen = lazyPage(
  () => import('./AccountScreens'),
  (m) => m.AccountScreen,
);
const ProfileScreen = lazyPage(
  () => import('./AccountScreens'),
  (m) => m.ProfileScreen,
);
const AddressesScreen = lazyPage(
  () => import('./AccountScreens'),
  (m) => m.AddressesScreen,
);
const PasswordScreen = lazyPage(
  () => import('./AccountScreens'),
  (m) => m.PasswordScreen,
);
const PrivacyScreen = lazyPage(
  () => import('./AccountScreens'),
  (m) => m.PrivacyScreen,
);
const ForgotPasswordScreen = lazyPage(
  () => import('./AccountScreens'),
  (m) => m.ForgotPasswordScreen,
);
const CouponsScreen = lazyPage(
  () => import('./CouponScreens'),
  (m) => m.CouponsScreen,
);
// Aba da conta com a comunidade (0.306): o perfil no jeito do Instagram e o menu lateral.
const MeScreen = lazyPage(
  () => import('./MeScreen'),
  (m) => m.MeScreen,
);
const PaymentScreen = lazyPage(
  () => import('./AppScreens'),
  (m) => m.PaymentScreen,
);
const StoresScreen = lazyPage(
  () => import('./AppScreens'),
  (m) => m.StoresScreen,
);
const ReferralScreen = lazyPage(
  () => import('./AppScreens'),
  (m) => m.ReferralScreen,
);
const HelpScreen = lazyPage(
  () => import('./AppScreens'),
  (m) => m.HelpScreen,
);
const AboutScreen = lazyPage(
  () => import('./AppScreens'),
  (m) => m.AboutScreen,
);
// Comunidade (0.301): post aberto, perfil, Assistir, publicar e avisos.
const PostScreen = lazyPage(
  () => import('./community/PostScreen'),
  (m) => m.PostScreen,
);
const CommunityProfile = lazyPage(
  () => import('./community/ProfileScreen'),
  (m) => m.ProfileScreen,
);
const WatchScreen = lazyPage(
  () => import('./community/WatchScreen'),
  (m) => m.WatchScreen,
);
const PublishScreen = lazyPage(
  () => import('./community/PublishScreen'),
  (m) => m.PublishScreen,
);
// Perfil da loja com os itens do cardápio como posts (03/12).
const StoreProfileScreen = lazyPage(
  () => import('./community/MenuPosts'),
  (m) => m.StoreProfileScreen,
);
const COMMUNITY_SCREENS = [
  StoreProfileScreen,
  PostScreen,
  CommunityProfile,
  WatchScreen,
  PublishScreen,
  MeScreen,
];
const LATER_SCREENS = [
  CartScreen,
  OrdersScreen,
  AccountScreen,
  ProfileScreen,
  AddressesScreen,
  PasswordScreen,
  PrivacyScreen,
  ForgotPasswordScreen,
  PublicOrderPage,
  ChatScreen,
  CouponsScreen,
];

/** Quantas abas cabem embaixo (celular) e na barra do topo (tablet). */
const MAX_TABS = 5;

/**
 * Abas do cardápio: embaixo no celular, no topo no tablet e no menu lateral no notebook. As do
 * app (Início, Cupons, Pontos, Pedidos e Conta) vêm primeiro; Favoritos e Conversa entram se
 * sobrar lugar (`fit`) e, senão, moram nos quadrados da Conta.
 */
function useNavTabs(fit = false): MagicTab[] {
  const { account, rules, menu } = useStore();
  const chat = useStoreChat();
  const me = account?.customer ?? null;
  const name = me?.name.split(' ')[0];
  // Com a conta aberta, a aba "Conta" mostra a foto ou o avatar no lugar do ícone.
  const meIcon = useMemo(
    () =>
      me
        ? (forwardRef<HTMLSpanElement, { size?: number }>(function MeIcon({ size = 20 }, _ref) {
            return (
              <CustomerAvatar
                customer={me}
                size={Number(size) + 4}
                className="sf-tab-avatar"
                decorative
              />
            );
          }) as unknown as LucideIcon)
        : UserRound,
    [me],
  );
  // Cada cardápio só mostra as abas que as regras dele deixam (store-rules.ts): na mesa, o
  // cardápio, a aba do meio (chamar o garçom e fechar a conta) e os pedidos da mesa.
  const atTable = rules.mode === 'table';
  const coupons = rules.coupons && (menu.coupons ?? 0) > 0;
  // Pontos pedem a conta do cliente (o saldo é de quem entrou).
  const points = rules.loyalty && rules.accountTab && !!menu.loyalty;
  const base: MagicTab[] = [
    { to: '/pedir', label: atTable ? 'Cardápio' : 'Início', icon: House, end: true, badge: 0 },
    ...(rules.tableService
      ? [{ to: '/pedir/mesa', label: 'Garçom', icon: BellRing, badge: 0 }]
      : []),
    ...(coupons ? [{ to: '/pedir/cupons', label: 'Cupons', icon: TicketPercent, badge: 0 }] : []),
    ...(points
      ? [
          {
            to: '/pedir/fidelidade',
            label: menu.loyalty?.mode === 'stamps' ? 'Carimbos' : 'Pontos',
            icon: Gift,
            badge: 0,
          },
        ]
      : []),
    {
      to: '/pedir/pedidos',
      label: atTable ? 'Minha mesa' : 'Pedidos',
      icon: atTable ? HandPlatter : ReceiptText,
      badge: 0,
    },
  ];
  const extras: MagicTab[] = [
    ...(rules.favorites
      ? [{ to: '/pedir/favoritos', label: 'Favoritos', icon: Heart, badge: 0 }]
      : []),
    ...(chat.enabled
      ? [{ to: '/pedir/conversa', label: 'Conversa', icon: MessageCircle, badge: chat.unread }]
      : []),
  ];
  // Início no estilo de app (0.289): Início, Pedidos, o Cardápio no meio, Pontos (ou Cupons, ou
  // Favoritos) e Você.
  if (socialHomeOn(menu)) {
    const fourth =
      base.find((t) => t.to === '/pedir/fidelidade') ??
      base.find((t) => t.to === '/pedir/cupons') ??
      extras.find((t) => t.to === '/pedir/favoritos');
    const main: MagicTab[] = [
      base[0]!,
      base.find((t) => t.to === '/pedir/pedidos')!,
      { to: '/pedir/cardapio', label: 'Cardápio', icon: UtensilsCrossed, badge: 0, center: true },
      ...(fourth ? [fourth] : []),
    ];
    const rest = extras.filter((t) => t !== fourth);
    // No celular cabem 5: o que sobra (Favoritos, Conversa) mora nos quadrados da conta; sem a
    // aba da conta, entra nas abas enquanto couber.
    const shownRest = !fit ? rest : rules.accountTab ? [] : rest.slice(0, MAX_TABS - main.length);
    const unread = rest.filter((t) => !shownRest.includes(t)).reduce((n, t) => n + t.badge, 0);
    return [
      ...main,
      ...shownRest,
      ...(rules.accountTab
        ? [{ to: '/pedir/conta', label: name ?? 'Você', icon: meIcon, badge: unread }]
        : []),
    ];
  }
  const accountTab = rules.accountTab ? 1 : 0;
  // Sem a aba Conta, Favoritos e Conversa ficam sempre (não teriam outro lugar).
  const room = !fit || !accountTab ? extras.length : MAX_TABS - base.length - accountTab;
  const shown = extras.slice(0, Math.max(0, room));
  const hidden = extras.slice(shown.length);
  // A conversa que não coube nas abas leva a bolinha das respostas novas para a Conta.
  const unread = hidden.reduce((n, t) => n + t.badge, 0);
  const pedidos = base.pop()!;
  return [
    ...base,
    ...shown.filter((t) => t.to === '/pedir/favoritos'),
    pedidos,
    ...shown.filter((t) => t.to !== '/pedir/favoritos'),
    ...(rules.accountTab
      ? [
          {
            to: '/pedir/conta',
            // Na mesa a aba é o Perfil do cliente (sem nada da entrega).
            label: atTable && !name ? 'Perfil' : (name ?? 'Entrar'),
            icon: meIcon,
            badge: unread,
          },
        ]
      : []),
  ];
}

/** Bolinha com o número de respostas da loja ainda não lidas. */
function Dot({ n }: { n: number }) {
  if (!n) return null;
  return (
    <b className="sf-dot" aria-label={`${n} mensagem(ns) nova(s)`}>
      {n > 9 ? '9+' : n}
    </b>
  );
}
const dot = (n: number) => <Dot n={n} />;

/** Abas de baixo (celular): a aba aberta sobe numa bolinha encaixada na barra. */
function BottomNav() {
  const { pathname } = useLocation();
  // Produto e sacola têm a própria barra embaixo (adicionar / finalizar).
  const focused = /^\/pedir\/(produto|sacola|reservar|conversa|post|assistir|publicar)/.test(
    pathname,
  );
  return (
    <MagicNav tabs={useNavTabs(true)} hidden={focused} label="Navegação do cardápio" dot={dot} />
  );
}

/**
 * Barra do topo no tablet (como no totem): loja à esquerda, abas e sacola à direita. Fica presa
 * no topo e não cobre a capa nem o conteúdo.
 */
function TopBar() {
  const { menu, count, subtotal, bump, account } = useStore();
  const all = useNavTabs(true);
  // A conta vira a foto do cliente no canto, depois da sacola (03/12, como no menu do notebook).
  const me = all.find((t) => t.to === '/pedir/conta');
  const tabs = all.filter((t) => t !== me);
  const customer = account?.customer ?? null;
  const r = menu.restaurant;
  return (
    <header className="sf-appbar">
      <div className="sf-appbar__inner">
        <Link to="/pedir" className="sf-appbar__brand">
          <Photo src={r.logoUrl} alt={r.name} className="sf-appbar__logo" eager w={320} />
          <span>
            <strong>{r.name}</strong>
            <StoreStatusLine withTable />
          </span>
        </Link>
        <nav className="sf-appbar__nav" aria-label="Menu do cardápio">
          {tabs.map((t) => (
            <NavLink key={t.to} to={t.to} end={t.end} className="sf-appbar__link">
              <t.icon size={18} aria-hidden />
              <span>{t.label}</span>
              <Dot n={t.badge} />
            </NavLink>
          ))}
        </nav>
        <Link to="/pedir/sacola" className="sf-appbar__cart" data-empty={count === 0 || undefined}>
          {/* Chaves diferentes entre irmãos: com a mesma chave o React deixava cópias da
              sacola na tela a cada item adicionado. */}
          <span
            className="sf-appbar__bag"
            data-cart-target
            key={`bag-${bump}`}
            data-bump={bump > 0 || undefined}
          >
            <ShoppingBag size={18} />
            {count > 0 && <span className="cartpill__count">{count}</span>}
          </span>
          <span key={`sum-${bump}`} className={bump > 0 && count > 0 ? 'sf-tick' : undefined}>
            {count > 0 ? brl(fromCents(subtotal)) : 'Sacola'}
          </span>
        </Link>
        {me && (
          <NavLink
            to="/pedir/conta"
            className="sf-appbar__me"
            aria-label={customer ? `Perfil de ${customer.name}` : 'Entrar'}
          >
            {customer ? (
              <CustomerAvatar customer={customer} size={40} decorative />
            ) : (
              <UserRound size={20} aria-hidden />
            )}
            <Dot n={me.badge} />
          </NavLink>
        )}
      </div>
    </header>
  );
}

/** Pílula da sacola, flutuando acima das abas. Pula a cada item adicionado. */
function CartPill() {
  const { count, subtotal, bump } = useStore();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  // Só nas telas de navegar pelo cardápio (início, cardápio, favoritos, cupons, pontos e pedidos).
  const hidden =
    count === 0 ||
    !/^\/pedir(\/cardapio|\/favoritos|\/pedidos|\/cupons|\/fidelidade)?\/?$/.test(pathname);
  return (
    <button
      type="button"
      className="cartpill"
      data-hidden={hidden || undefined}
      aria-hidden={hidden}
      tabIndex={hidden ? -1 : 0}
      onClick={() => navigate('/pedir/sacola')}
    >
      {/* Ícone e total com chaves diferentes: com a mesma chave (irmãos) o React deixava a
          sacola antiga na tela e a barra mostrava "1 2 2" com dois itens. */}
      <span
        className="cartpill__icon"
        data-cart-target
        key={`bag-${bump}`}
        data-bump={bump > 0 || undefined}
      >
        <ShoppingBag size={18} />
        <span className="cartpill__count">{count}</span>
      </span>
      <span className="cartpill__label">Ver sacola</span>
      {/* O total dá um pulinho junto com a sacola quando o item chega. */}
      <strong key={`sum-${bump}`} className={bump > 0 ? 'sf-tick' : undefined}>
        {brl(fromCents(subtotal))}
      </strong>
      <ChevronRight size={18} aria-hidden />
    </button>
  );
}

/** Tela que o cardápio aberto não tem (ex.: conversa na mesa): volta para o início. */
function Allowed({ screen, el }: { screen: string; el: ReactElement }) {
  const { rules } = useStore();
  return storeScreenAllowed(rules, screen) ? el : <Navigate to="/pedir" replace />;
}

/** Tela da comunidade: só com ela ligada na loja (senão volta para o início). */
function Community({ el }: { el: ReactElement }) {
  const { menu } = useStore();
  return menu.community ? el : <Navigate to="/pedir" replace />;
}

/**
 * Aba da conta: com a comunidade ligada, o perfil no jeito do Instagram com o menu lateral
 * (MeScreen, 0.306); sem ela, os quadrados da conta de sempre.
 */
function AccountRoute() {
  const { menu } = useStore();
  return menu.community && socialHomeOn(menu) ? <MeScreen /> : <AccountScreen />;
}

/** "Meu perfil" (sem @): com a comunidade, é a própria aba da conta. */
function MyProfileRoute() {
  const { menu } = useStore();
  return menu.community && socialHomeOn(menu) ? (
    <Navigate to="/pedir/conta" replace />
  ) : (
    <Community el={<CommunityProfile />} />
  );
}

/** Início: o novo, no estilo de app, quando a loja ligou; senão o cardápio, como sempre. */
function Home() {
  const { menu } = useStore();
  return socialHomeOn(menu) ? <SocialHome /> : <HomeScreen />;
}

/** Tela que ainda não chegou (só se o cliente tocar antes de ela baixar). */
function ScreenLoading() {
  return (
    <div className="sf-wrap sf-page">
      <Skeleton />
    </div>
  );
}

/**
 * Telas do cardápio entram paradas, sem esmaecer nem deslizar: no iPhone a animação de entrada
 * voltava a rodar sozinha e a tela (o pedido, principalmente) ficava piscando mais clara e mais
 * escura (pedido do David). Abrir é trocar na hora.
 */
function Screens() {
  const location = useLocation();
  const nav = useNavigationType();
  useEffect(() => {
    if (nav !== 'POP') window.scrollTo({ top: 0 });
  }, [location.pathname, nav]);
  return (
    <div className="screen" key={location.pathname}>
      <Suspense fallback={<ScreenLoading />}>
        <Routes location={location}>
          <Route index element={<Home />} />
          <Route path="cardapio" element={<HomeScreen />} />
          <Route path="produto/:id" element={<ProductScreen />} />
          <Route path="sacola" element={<CartScreen />} />
          <Route
            path="favoritos"
            element={<Allowed screen="favoritos" el={<FavoritesScreen />} />}
          />
          <Route path="pedidos" element={<OrdersScreen />} />
          <Route path="mesa" element={<Allowed screen="mesa" el={<TableServiceScreen />} />} />
          <Route
            path="mesa/conta"
            element={<Allowed screen="mesa/conta" el={<TableBillScreen />} />}
          />
          <Route path="pedidos/:id" element={<PublicOrderPage />} />
          <Route path="reservar" element={<Allowed screen="reservar" el={<ReserveScreen />} />} />
          <Route path="reserva/:token" element={<ReservationStatusScreen />} />
          <Route
            path="reservas"
            element={<Allowed screen="reservas" el={<MyReservationsScreen />} />}
          />
          <Route
            path="reservas/:id"
            element={<Allowed screen="reservas" el={<ReservationStatusScreen />} />}
          />
          <Route path="conversa" element={<Allowed screen="conversa" el={<ChatScreen />} />} />
          <Route path="post/:id" element={<Community el={<PostScreen />} />} />
          <Route path="loja" element={<StoreProfileScreen />} />
          <Route path="perfil" element={<MyProfileRoute />} />
          <Route path="perfil/:handle" element={<Community el={<CommunityProfile />} />} />
          <Route path="assistir/:categoryId" element={<Community el={<WatchScreen />} />} />
          <Route path="publicar" element={<Community el={<PublishScreen />} />} />
          {/* Os avisos da comunidade e as notificações saíram do cardápio (02/12). */}
          <Route path="atividade" element={<Navigate to="/pedir" replace />} />
          <Route path="conta" element={<AccountRoute />} />
          <Route path="conta/dados" element={<ProfileScreen />} />
          <Route path="conta/enderecos" element={<AddressesScreen />} />
          <Route path="conta/senha" element={<PasswordScreen />} />
          <Route path="conta/privacidade" element={<PrivacyScreen />} />
          <Route path="conta/esqueci-senha" element={<ForgotPasswordScreen />} />
          <Route path="conta/notificacoes" element={<Navigate to="/pedir/conta" replace />} />
          <Route
            path="conta/pagamento"
            element={<Allowed screen="conta/pagamento" el={<PaymentScreen />} />}
          />
          <Route path="conta/loja" element={<StoresScreen />} />
          <Route
            path="conta/indique"
            element={<Allowed screen="conta/indique" el={<ReferralScreen />} />}
          />
          <Route path="conta/ajuda" element={<HelpScreen />} />
          <Route path="conta/sobre" element={<AboutScreen />} />
          <Route path="cupons" element={<Allowed screen="cupons" el={<CouponsScreen />} />} />
          <Route
            path="fidelidade"
            element={<Allowed screen="fidelidade" el={<LoyaltyScreen />} />}
          />
          <Route path="*" element={<Home />} />
        </Routes>
      </Suspense>
    </div>
  );
}

/**
 * Moldura do cardápio conforme a tela: abas embaixo no celular, barra no topo e barra do pedido
 * no tablet, menu lateral e sacola ao lado no notebook.
 */
function Chrome() {
  const layout = useLayout();
  const { pathname } = useLocation();
  const tabs = useNavTabs();
  const { menu, table, here, rules } = useStore();
  // Mesa do QR Code que confere a localização: antes de pedir, o cliente confirma que está aqui.
  const confirmHere = !!table?.confirmLocation && !here;
  // Cardápio na tela: as outras telas baixam quando o navegador fica livre.
  useEffect(() => preloadPages(LATER_SCREENS), []);
  // Comunidade ligada: as telas dela baixam logo (abrir um post já é na hora, com a transição).
  const community = !!menu.community;
  useEffect(() => (community ? preloadPages(COMMUNITY_SCREENS) : undefined), [community]);
  useHomeScreenMeta(menu.restaurant.name);
  // Aviso de instalar o app: só nas telas de olhar o cardápio (não no meio da sacola).
  const installSpot = /^\/pedir(\/cardapio|\/favoritos|\/pedidos|\/cupons|\/fidelidade)?\/?$/.test(
    pathname,
  );
  // Telas de escolher produto (cardápio e favoritos): no notebook largo a sacola fica ao lado.
  const social = socialHomeOn(menu);
  const browse = isMenuPath(pathname, social) || /^\/pedir\/favoritos\/?$/.test(pathname);
  return (
    <main
      className="sf"
      data-layout={layout}
      data-mode={rules.mode}
      data-browse={browse || undefined}
      data-social={social || undefined}
    >
      {layout === 'desktop' && <SideBar tabs={tabs} dot={dot} />}
      <div className="sf-main">
        {layout === 'tablet' && <TopBar />}
        <Screens />
      </div>
      {layout === 'desktop' && browse && <CartPanel />}
      {layout === 'tablet' && <OrderBar />}
      {layout === 'phone' && (
        <>
          <CartPill />
          <BottomNav />
        </>
      )}
      {installSpot && !confirmHere && rules.installHint && (
        <InstallHint name={menu.restaurant.name} logoUrl={menu.restaurant.logoUrl} />
      )}
      {confirmHere && <TableHere />}
    </main>
  );
}

/**
 * Mesa do QR Code: chega como /pedir?mesa=<id> (o QR /mesa/<id> manda o cliente para cá), fica
 * lembrada nesta aba e sai do endereço (quem compartilhar o link não manda a mesa junto).
 */
function useTableId() {
  const location = useLocation();
  const navigate = useNavigate();
  const fromQr = new URLSearchParams(location.search).get('mesa');
  const [id, setId] = useState<string | null>(() => {
    if (isTableId(fromQr)) rememberTable(fromQr);
    return isTableId(fromQr) ? fromQr : storedTableId();
  });
  useEffect(() => {
    if (fromQr === null) return;
    if (isTableId(fromQr)) {
      rememberTable(fromQr);
      setId(fromQr);
    }
    const rest = new URLSearchParams(location.search);
    rest.delete('mesa');
    const q = rest.toString();
    navigate({ pathname: location.pathname, search: q ? `?${q}` : '' }, { replace: true });
  }, [fromQr]);
  const leave = useCallback(() => {
    rememberTable(null);
    setId(null);
  }, []);
  // "Estou no restaurante" (cardápio online): leu o QR Code da mesa pela câmera do app.
  const enter = useCallback((tableId: string) => {
    rememberTable(tableId);
    setId(tableId);
  }, []);
  return [id, leave, enter] as const;
}

/** Cardápio online do restaurante (/pedir/*): um app de pedidos para o cliente final. */
export function StoreApp() {
  const [tableId, leaveTable, enterTable] = useTableId();
  const menuPath = tableId ? `/store?mesa=${encodeURIComponent(tableId)}` : '/store';
  // Recarregou a página: o último cardápio guardado aparece na hora, sem esqueleto; o do servidor
  // chega em seguida e toma o lugar (preços e loja aberta/fechada sempre do servidor).
  const [menu, setMenu] = useState<PublicMenu | null>(() => cachedMenu<PublicMenu>(menuPath));
  const [error, setError] = useState<string | null>(null);
  const shown = useRef(!!menu);
  shown.current = !!menu;
  // Página do cardápio: o navegador do celular devolve o elástico e o "puxar para atualizar"
  // (storefront.css), que o sistema da equipe desliga.
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.classList.add('sf-root');
    return () => root.classList.remove('sf-root');
  }, []);
  // Link de convite de um amigo (?convite=): o código espera em Conta › Indique um amigo.
  useEffect(() => captureInvite(window.location.search), []);

  const loadMenu = useCallback(
    () =>
      api<PublicMenu>(menuPath).then((m) => {
        // Mesa que não existe mais (QR antigo): segue no cardápio de entrega e retirada.
        if (tableId && !m.table) rememberTable(null);
        setMenu(m);
        saveMenu(menuPath, m);
        rememberStoreTheme(m.appearance.theme);
      }),
    [menuPath, tableId],
  );
  useEffect(() => {
    loadMenu().catch((e: ApiError) => {
      const closed = e.status === 404 || e.status === 403;
      if (closed) forgetMenus();
      // Sem internet com o cardápio guardado na tela: segue com ele.
      else if (shown.current) return;
      setMenu(null);
      setError(
        closed
          ? tableId
            ? 'Este restaurante não recebe pedidos pelo celular. Chame o garçom para pedir.'
            : 'Este restaurante não está recebendo pedidos online.'
          : 'Não foi possível carregar o cardápio. Tente de novo em instantes.',
      );
    });
  }, [loadMenu]);
  const storeName = menu?.restaurant.name;
  useEffect(() => {
    if (storeName) document.title = `${storeName} · Cardápio`;
  }, [storeName]);
  // Recarregar com o cardápio já na tela: se falhar, segue com o que já tem.
  const refreshMenu = useCallback(() => loadMenu().catch(() => undefined), [loadMenu]);

  // A loja pode abrir ou fechar com o cardápio aberto: confere de tempos em tempos e ao voltar
  // para a aba, para o cliente não montar um pedido que não vai entrar.
  const loaded = !!menu;
  const refreshStatus = useCallback(async () => {
    const st = await api<StoreStatus & { cacheEpoch?: string | null }>('/store/status').catch(
      () => null,
    );
    if (!st || checkCacheEpoch(st.cacheEpoch)) return;
    const { cacheEpoch: _e, ...now } = st;
    setMenu((m) =>
      !m ||
      (m.store.isOpen === now.isOpen &&
        m.store.acceptsDelivery === now.acceptsDelivery &&
        m.store.acceptsPickup === now.acceptsPickup &&
        JSON.stringify(m.store.schedule ?? null) === JSON.stringify(now.schedule ?? null))
        ? m
        : { ...m, store: { ...m.store, ...now } },
    );
  }, []);
  useEffect(() => {
    if (!loaded) return;
    const tick = () => document.visibilityState === 'visible' && void refreshStatus();
    const id = window.setInterval(tick, 45_000);
    document.addEventListener('visibilitychange', tick);
    window.addEventListener('focus', tick);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', tick);
      window.removeEventListener('focus', tick);
    };
  }, [loaded, refreshStatus]);

  // Puxar para recarregar no app instalado: busca o cardápio e a situação da loja de novo, sem
  // recarregar a página (a tela não pisca e o que está na sacola fica).
  useEffect(() => {
    if (!loaded) return;
    return setPullRefreshHandler(() => Promise.all([refreshMenu(), refreshStatus()]));
  }, [loaded, refreshMenu, refreshStatus]);

  // Pixel do cardápio: conta a visita quando o cardápio aparece (na mesa, marcada como mesa).
  const atTable = !!menu?.table;
  useEffect(() => {
    if (loaded) startPixel({ table: atTable });
  }, [loaded, atTable]);

  // Tema escolhido pelo restaurante (claro/escuro); "automático" segue o aparelho do cliente.
  useEffect(() => {
    const t = menu?.appearance.theme;
    if (t !== 'light' && t !== 'dark') return;
    applyTheme(t);
    return () => applyTheme();
  }, [menu?.appearance.theme]);

  if (error)
    return (
      <main className="sf sf--center">
        <StoreMark size={72} mood="sleep" />
        <p>{error}</p>
      </main>
    );
  if (!menu) return <MenuSkeleton />;
  return (
    <StoreProvider
      menu={menu}
      refreshStatus={refreshStatus}
      refreshMenu={refreshMenu}
      leaveTable={leaveTable}
      enterTable={enterTable}
    >
      <StoreChatProvider>
        <Chrome />
      </StoreChatProvider>
    </StoreProvider>
  );
}
