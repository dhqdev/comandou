import { pathModuleOff } from '@comandou/shared';
import { BillingBanner } from '../features/shell/BillingBanner';
import {
  BarChart3,
  Briefcase,
  LifeBuoy,
  BookOpen,
  CalendarCheck,
  CalendarDays,
  ClipboardCheck,
  PackagePlus,
  CreditCard,
  Bike,
  Boxes,
  Bot,
  ChefHat,
  ClipboardList,
  LayoutGrid,
  LogOut,
  Layers,
  MessageCircle,
  FileText,
  Home,
  FileStack,
  Inbox,
  Ban,
  Scale,
  Printer,
  Receipt,
  UserCog,
  Settings,
  SlidersHorizontal,
  Smartphone,
  Store,
  Tags,
  Truck,
  UtensilsCrossed,
  Users,
  Wallet,
  MessagesSquare,
  Sparkles,
} from 'lucide-react';
import { lazy, ReactNode, Suspense, useCallback, useEffect, useState } from 'react';
import { PageLoading } from './PageLoading';
import { Outlet, useLocation } from 'react-router';
import {
  AppFrame,
  Badge,
  FrameAvatar,
  FrameItem,
  FrameLink,
  Sheet,
  ThemeToggle,
  currentTheme,
  setTheme,
  useDevice,
} from '../design-system';
import { useAreaStatus, useNavCounts } from '../features/shell/nav-counts';
import { GlobalSearch, GlobalSearchTrigger, useSearchHotkey } from '../features/shell/GlobalSearch';
import { NewsBell } from '../features/shell/NewsBell';
import { myPhotoUrl } from '../features/staff/MyPhoto';
import { openTeamChat, useChatUnread } from '../features/chat/TeamChat';
import {
  openSupportInbox,
  SupportButton,
  SupportChatHost,
  useSupportUnread,
} from '../features/store-chat/SupportInbox';
import { markTourSeen, tourSeen } from '../features/tour/tour-seen';
import { markOnboardingSeen, onboardingSeen } from '../features/onboarding/onboarding-seen';
import { api } from '../lib/api';
import { PageTourHost } from '../features/tour/PageTour';
import { useSearchSpotlight } from '../lib/deep-link';
import { rememberStaffApp } from '../lib/staff-app';
import { PrintStatus } from '../features/printing/PrintStatus';
import { ConnectionSignal } from '../features/shell/ConnectionSignal';
import { OfflineBanner } from './OfflineBanner';
import { TableServiceAlerts } from '../features/salon/TableCalls';
import { useHasUnseenRelease } from '../lib/releases';
import { useOpenedOnce } from '../lib/lazy-page';
import { useInstallApp } from './InstallApp';
import { useAuth } from './auth';
import type { AccountTools } from './account-tools';
import { StoreBrand } from './StoreBrand';
import { ROLE_HOME } from './role-home';
import { ErrorBoundary, ErrorFallback } from '../lib/error-boundary';
import { ChatTopButtons } from '../features/chat/ChatTopButtons';
import { inSandbox, SANDBOX_SCREENS } from '../lib/sandbox';
import { siteOrigin } from '../lib/site-origin';
import './shell.css';
import './ops.css';
import { SeasonProvider, SeasonSky } from '../features/seasons/season';

interface NavItem {
  to: string;
  label: string;
  icon: ReactNode;
  soon?: boolean;
  /** Linha curta no bloco da tela Menu do celular (o que a área tem). */
  hint?: string;
  /** Subitens: o ícone abre um submenu na barra (no celular, folha de baixo). */
  children?: (FrameLink & { perms?: string[] })[];
  /** Mostra o item se o usuário tiver ao menos uma destas permissões. */
  perms?: string[];
}

/** Operação: cada tela é um ícone na barra. */
const MAIN: NavItem[] = [
  { to: '/', label: 'PDV', icon: <Store />, perms: ['orders:write'] },
  { to: '/pedidos', label: 'Pedidos', icon: <ClipboardList />, perms: ['orders:read'] },
  {
    to: '/mesas',
    label: 'Salão',
    icon: <LayoutGrid />,
    perms: ['tables:operate', 'payments:create'],
  },
  {
    to: '/reservas',
    label: 'Reservas',
    icon: <CalendarCheck />,
    perms: ['tables:operate', 'settings:manage'],
  },
  {
    to: '/cozinha',
    label: 'Cozinha',
    icon: <ChefHat />,
    perms: ['kitchen:operate', 'orders:manage'],
  },
  {
    to: '/caixa',
    label: 'Caixa',
    icon: <Wallet />,
    perms: ['cash:operate', 'cash:close', 'reports:read'],
  },
  {
    to: '/entregas',
    label: 'Entregas',
    icon: <Truck />,
    perms: ['delivery:manage'],
  },
  {
    to: '/cardapio',
    label: 'Cardápio',
    icon: <BookOpen />,
    perms: ['catalog:read'],
    children: [
      {
        to: '/cardapio',
        end: true,
        also: '/cardapio/itens/*',
        label: 'Itens',
        icon: <UtensilsCrossed />,
      },
      { to: '/cardapio/familias', label: 'Famílias de item', icon: <Tags /> },
      { to: '/cardapio/complementos', label: 'Grupos de complementos', icon: <Layers /> },
      { to: '/cardapio/cardapios', label: 'Cardápios', icon: <BookOpen /> },
    ],
  },
  {
    to: '/estoque',
    label: 'Estoque',
    icon: <Boxes />,
    perms: ['stock:read'],
    children: [
      // Quatro telas; lotes, saída, produção, fatores e precificação são abas dentro delas.
      {
        to: '/estoque',
        end: true,
        also: ['/estoque/insumos/*', '/estoque/lotes'],
        label: 'Insumos',
        icon: <Boxes />,
      },
      {
        to: '/estoque/recebimento',
        also: ['/estoque/saida', '/estoque/producao'],
        label: 'Movimentações',
        icon: <PackagePlus />,
      },
      {
        to: '/estoque/fichas',
        also: ['/estoque/fatores', '/estoque/precificacao'],
        label: 'Fichas técnicas',
        icon: <ClipboardList />,
      },
      { to: '/estoque/inventario', label: 'Inventário', icon: <ClipboardCheck /> },
    ],
  },
  {
    to: '/fiscal',
    label: 'Fiscal',
    icon: <FileText />,
    perms: ['fiscal:read', 'fiscal:emit', 'fiscal:manage'],
    children: [
      { to: '/fiscal/nfce', also: '/fiscal/nota/*', label: 'NFC-e', icon: <Receipt /> },
      { to: '/fiscal/nfe', label: 'NF-e', icon: <FileStack /> },
      { to: '/fiscal/recebidas', label: 'Notas recebidas', icon: <Inbox /> },
      { to: '/fiscal/inutilizacao', label: 'Inutilização', icon: <Ban /> },
      {
        to: '/fiscal/padroes',
        label: 'Padrões fiscais',
        icon: <Scale />,
        perms: ['fiscal:manage'],
      },
      {
        to: '/fiscal/configuracao',
        label: 'Configuração',
        icon: <Settings />,
        perms: ['fiscal:manage'],
      },
    ],
  },
];

/** Gestão e configurações: abrem um submenu que sai da barra (no celular, folha de baixo). */
const GROUPS: { key: string; label: string; icon: ReactNode; items: NavItem[] }[] = [
  {
    key: 'gestao',
    label: 'Gestão',
    icon: <Briefcase />,
    items: [
      {
        to: '/loja-online',
        label: 'Loja online',
        icon: <Smartphone />,
        perms: ['settings:manage'],
      },
      { to: '/clientes', label: 'Clientes', icon: <Users />, perms: ['customers:read'] },
      { to: '/financeiro', label: 'Financeiro', icon: <Receipt />, perms: ['finance:read'] },
      { to: '/relatorios', label: 'Relatórios', icon: <BarChart3 />, perms: ['reports:read'] },
      { to: '/equipe', label: 'Equipe', icon: <UserCog />, perms: ['users:manage'] },
    ],
  },
  {
    key: 'sistema',
    label: 'Sistema',
    icon: <SlidersHorizontal />,
    items: [
      { to: '/impressao', label: 'Impressão', icon: <Printer />, perms: ['printing:manage'] },
      {
        to: '/integracoes',
        label: 'Aplicativos de delivery',
        icon: <Bike />,
        perms: ['orders:manage'],
      },
      {
        to: '/whatsapp',
        label: 'WhatsApp',
        icon: <MessageCircle />,
        perms: ['messaging:manage'],
      },
      {
        to: '/assistente-ia',
        label: 'Assistente de IA',
        icon: <Bot />,
        perms: ['settings:manage'],
      },
      { to: '/chamados', label: 'Chamados', icon: <LifeBuoy />, perms: ['plan:read'] },
    ],
  },
];

/**
 * Exemplo do site (comandou.com/experimente): só as telas que o exemplo tem dados para mostrar.
 * Conversas, suporte, conta, apresentação e o resto ficam para o teste grátis.
 */
const SANDBOX_PATHS = new Set(Object.values(SANDBOX_SCREENS));

/** Telas abertas pela Conta (antes ficavam em Sistema): acendem a Conta no menu. */
const ACCOUNT_PAGES: (FrameLink & { perms?: string[] })[] = [
  { to: '/plano', label: 'Assinatura', icon: <CreditCard />, perms: ['plan:read'] },
  {
    to: '/configuracoes',
    label: 'Ajustes',
    icon: <Settings />,
    perms: ['settings:manage', 'orders:read'],
  },
  // Sem estar aqui, o topo do celular ficava sem o nome da tela em Novidades.
  { to: '/novidades', label: 'Novidades', icon: <Sparkles /> },
];

/** O que cada área tem, numa linha, no bloco da tela Menu do celular (redesenho de 30/11). */
const AREA_HINT: Record<string, string> = {
  '/reservas': 'Hoje e próximos dias',
  '/cozinha': 'Pedidos em preparo',
  '/caixa': 'Gaveta e fechamento',
  '/entregas': 'Prontos e na rua',
  '/cardapio': 'Itens e complementos',
  '/estoque': 'Insumos e contagem',
  '/fiscal': 'NFC-e e NF-e',
  '/loja-online': 'Cardápio online',
  '/clientes': 'Fichas e aniversários',
  '/financeiro': 'Contas e resultado',
  '/relatorios': 'Vendas e perdas',
  '/equipe': 'Turno, PIN e ganhos',
  '/impressao': 'Impressoras e fila',
  '/integracoes': 'iFood e outros',
  '/whatsapp': 'Mensagens e cardápio',
  '/assistente-ia': 'Respostas automáticas',
  '/chamados': 'Falar com a Comandou',
};

/**
 * Abas do celular, na ordem de preferência. Redesenho de 30/11: Hoje fica na primeira, Vender no
 * meio e Menu na última; as duas do meio (segunda e quarta) são escolha da pessoa (segurar a aba
 * troca) e, sem escolha, saem desta ordem pelo que a função dela pode ver.
 */
const TAB_PREFERENCE = [
  '/',
  '/pedidos',
  '/mesas',
  '/cozinha',
  '/caixa',
  '/entregas',
  '/cardapio',
  // Por último: só vira aba de quem tem poucas telas (o contador) ou de quem escolhe.
  '/fiscal',
];
/**
 * Trilho do tablet (88 px), em ordem de preferência: as seis do dia a dia sempre; com altura
 * sobrando (iPad em pé), entram Entregas, Reservas, Estoque e Fiscal. Aparecem na ordem do menu
 * do notebook; o que não coube mora no Menu.
 */
const TRAIL = [
  '/',
  '/pedidos',
  '/mesas',
  '/cozinha',
  '/caixa',
  '/cardapio',
  '/entregas',
  '/reservas',
  '/estoque',
  '/fiscal',
];

const tabsKey = (userId: string) => `cm-tabs:${userId}`;
function readTabPicks(userId: string | undefined): string[] | null {
  if (!userId) return null;
  try {
    const v = JSON.parse(localStorage.getItem(tabsKey(userId)) ?? 'null');
    return Array.isArray(v) && v.every((x) => typeof x === 'string') ? v : null;
  } catch {
    return null;
  }
}

/** Nova venda aberta pelo Vender das abas (carrega só no primeiro toque). */
const NewSaleModal = lazy(() =>
  import('../features/orders/NewSaleModal').then((m) => ({ default: m.NewSaleModal })),
);
/**
 * Janelas que quase nunca abrem: baixam só na primeira vez (o app abre mais rápido sem elas).
 * Apresentação e primeiros passos aparecem uma vez por pessoa; a senha, quando ela pede.
 */
const WelcomeTour = lazy(() =>
  import('../features/tour/WelcomeTour').then((m) => ({ default: m.WelcomeTour })),
);
const OnboardingChat = lazy(() =>
  import('../features/onboarding/OnboardingChat').then((m) => ({ default: m.OnboardingChat })),
);
const ChangePasswordModal = lazy(() =>
  import('../pages/team/TeamPage').then((m) => ({ default: m.ChangePasswordModal })),
);
/** Avisa as telas que uma venda nova entrou (o PDV, a lista de pedidos e o Salão recarregam). */
export const SALE_CREATED_EVENT = 'cm:sale-created';

export function AppShell() {
  const { me, logout } = useAuth();
  const demo = inSandbox();
  /** Encerra a sessão de suporte e volta para o painel admin (mesma porta em dev). */
  const endSupport = async () => {
    const host = me?.support?.adminHost;
    await logout();
    if (host) {
      const port = window.location.port ? `:${window.location.port}` : '';
      window.location.assign(
        `${window.location.protocol}//${host}${port}/restaurantes/${me?.tenant.id ?? ''}`,
      );
    }
  };
  const unseen = useHasUnseenRelease();
  const chatUnread = useChatUnread();
  const support = useSupportUnread();
  const [pwOpen, setPwOpen] = useState(false);
  // "Instalar o app" no perfil: o sistema vira um programa no computador (ou app no celular).
  const install = useInstallApp();
  const [searchOpen, setSearchOpen] = useState(false);
  const [tourOpen, setTourOpen] = useState(false);
  const [onbOpen, setOnbOpen] = useState(false);
  const pwMounted = useOpenedOnce(pwOpen);
  const tourMounted = useOpenedOnce(tourOpen);
  const onbMounted = useOpenedOnce(onbOpen);
  const location = useLocation();
  const perms = me?.permissions;
  const allowed = useCallback(
    (list?: string[]) => !list || list.some((p) => perms?.includes(p)),
    [perms],
  );
  // Parte do sistema fora da assinatura (Super Admin › Preço): o item some do menu.
  const modulesOff = me?.modulesOff;
  const inPlan = (to: string) => !pathModuleOff(to, modulesOff ?? []);
  const can = (item: NavItem) =>
    allowed(item.perms) && inPlan(item.to) && (!demo || SANDBOX_PATHS.has(item.to));
  useSearchHotkey(() => setSearchOpen(true));
  // Pesquisar do topo da tela Hoje (celular) abre a mesma busca do Ctrl K.
  useEffect(() => {
    const open = () => setSearchOpen(true);
    window.addEventListener('cm:open-search', open);
    return () => window.removeEventListener('cm:open-search', open);
  }, []);
  useSearchSpotlight();
  // Painel aberto: o QR da mesa lido pela câmera deste aparelho volta a abrir no Salão.
  useEffect(() => rememberStaffApp('painel'), []);
  // Primeiro acesso deste usuário neste aparelho: apresenta as telas (não no acesso de suporte).
  // Quem administra uma loja ainda sem itens começa pela conversa de primeiros passos.
  useEffect(() => {
    if (!me || me.support || demo || tourSeen(me.tenant.id, me.user.id)) return;
    if (!me.permissions.includes('settings:manage') || onboardingSeen(me.tenant.id, me.user.id)) {
      setTourOpen(true);
      return;
    }
    let alive = true;
    api<unknown[]>('/products')
      .then(
        (p) => p.length === 0,
        () => false,
      )
      .then((empty) => {
        if (!alive) return;
        if (empty) setOnbOpen(true);
        else setTourOpen(true);
      });
    return () => {
      alive = false;
    };
  }, [me]);
  const closeOnboarding = useCallback(() => {
    // Sair da conversa (ou pular) também dispensa a apresentação automática: as duas ficam em Conta.
    if (me) {
      markOnboardingSeen(me.tenant.id, me.user.id);
      markTourSeen(me.tenant.id, me.user.id);
    }
    setOnbOpen(false);
  }, [me]);
  const initials = (me?.user.name ?? '?')
    .split(' ')
    .map((p) => p[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();

  // Quem tem outra tela inicial (garçom, entregador…) abre o PDV pelo endereço /pdv.
  const pdvTo = ROLE_HOME[me?.user.role ?? ''] ? '/pdv' : '/';
  const device = useDevice();
  // Avisos nas abas (celular) e no trilho (tablet): pedidos em Análise e mesa chamando/Pix.
  const counts = useNavCounts({
    enabled: device !== 'desktop' && !!me,
    orders: allowed(['orders:read']),
    tables: allowed(['tables:operate', 'payments:create']),
  });
  // Situação dentro dos blocos da tela Menu (Cozinha "3 a fazer", Caixa "Aberto"…): só busca
  // com o Menu aberto no celular ou no tablet.
  const areaStatus = useAreaStatus({
    enabled: device !== 'desktop' && !!me && location.pathname === '/mais' && !demo,
    orders: allowed(['orders:read']),
    cash: allowed(['cash:operate', 'cash:close', 'reports:read']),
    stock: allowed(['stock:read']) && inPlan('/estoque'),
    finance: allowed(['finance:read']) && inPlan('/financeiro'),
    store: allowed(['settings:manage']) && inPlan('/loja-online'),
  });
  const main: FrameItem[] = MAIN.filter(can).map((i) => ({
    key: i.to,
    to: i.children ? undefined : i.to === '/' ? pdvTo : i.to,
    // O PDV também abre por /pdv (links e atalhos): o topo e o menu mostram "PDV" nos dois.
    also: i.to === '/' && pdvTo === '/' ? '/pdv' : undefined,
    label: i.label,
    // No celular e no tablet o PDV vira "Hoje" (redesenho de 30/11); no notebook segue "PDV".
    short: i.to === '/' ? 'Hoje' : undefined,
    count: i.to === '/pedidos' ? counts.awaiting || undefined : undefined,
    dot: i.to === '/mesas' ? counts.salonAlert : undefined,
    icon: i.to === '/' && device !== 'desktop' ? <Home /> : i.icon,
    // Menu largo: o dia a dia em cima; cadastro, estoque e fiscal embaixo.
    section: i.children ? 'Retaguarda' : 'Operação',
    hint: AREA_HINT[i.to],
    status: areaStatus[i.to],
    children: i.children
      ?.filter((c) => allowed(c.perms) && inPlan(c.to))
      .map(({ perms: _perms, ...c }) => c),
  }));
  const groups: FrameItem[] = GROUPS.map((g) => ({
    key: g.key,
    label: g.label,
    icon: g.icon,
    section: 'Retaguarda',
    group: true,
    children: g.items.filter(can).map((i) => ({
      to: i.to,
      label: i.label,
      icon: i.icon,
      badge: i.soon ? <Badge>em breve</Badge> : undefined,
      hint: AREA_HINT[i.to],
      status: areaStatus[i.to],
    })),
  })).filter((g) => g.children.length > 0);
  // Abas do celular: Hoje (se a pessoa vê o PDV) + as duas do meio, escolhidas pela pessoa ou
  // tiradas da ordem de preferência. Quem não vende não tem o Vender e fica com três.
  const canSell = allowed(['orders:write']);
  const [tabPicks, setTabPicks] = useState<string[] | null>(() => readTabPicks(me?.user.id));
  useEffect(() => setTabPicks(readTabPicks(me?.user.id)), [me?.user.id]);
  const visible = TAB_PREFERENCE.filter((k) => main.some((m) => m.key === k));
  const first = visible.includes('/') ? ['/'] : [];
  const slots = (canSell ? 3 : 4) - first.length;
  const middle = [
    ...(tabPicks ?? []).filter((k) => visible.includes(k) && !first.includes(k)),
    ...visible.filter((k) => !first.includes(k)),
  ]
    .filter((k, i, a) => a.indexOf(k) === i)
    .slice(0, slots);
  const tabs = [...first, ...middle];
  const tabChoices = visible.filter((k) => k !== '/');
  const [holding, setHolding] = useState<string | null>(null);
  const pickTab = (k: string) => {
    if (!holding) return;
    const next = middle.map((m) => (m === holding ? k : m === k ? holding : m));
    setTabPicks(next);
    try {
      if (me) localStorage.setItem(tabsKey(me.user.id), JSON.stringify(next));
    } catch {
      /* sem armazenamento: vale até fechar */
    }
    setHolding(null);
  };
  const trail = TRAIL.filter((k) => main.some((m) => m.key === k));
  // Vender: a nova venda abre por cima de qualquer tela (abas do celular e trilho do tablet).
  const [selling, setSelling] = useState(false);
  const [sellMounted, setSellMounted] = useState(false);

  // Conta: tela própria (/conta) com tudo em blocos grandes. As janelas continuam aqui na
  // moldura (abrem por cima de qualquer tela) e chegam à tela pelo contexto do Outlet.
  const accountTools: AccountTools = {
    openPassword: () => setPwOpen(true),
    openTour: () => setTourOpen(true),
    openOnboarding: () => setOnbOpen(true),
    install: { show: install.show, start: () => void install.start() },
    logout: () => void logout(),
    unseen,
  };
  const accountPages = ACCOUNT_PAGES.filter((p) => allowed(p.perms)).map(
    ({ perms: _perms, ...p }) => p,
  );
  const accountItem: FrameItem = {
    key: 'conta',
    to: '/conta',
    label: 'Conta',
    icon: <FrameAvatar name={me?.user.name} photo={myPhotoUrl(me?.user.photoAt)} />,
    dot: unseen,
    profile: me ? { name: me.user.name, detail: me.user.roleLabel } : undefined,
    pages: accountPages,
  };
  // O tutorial acha Assinatura e Ajustes dentro da Conta (Conta › Ajustes).
  const tourItems = [...main, ...groups, accountItem];

  return (
    // Épocas do ano liberadas no Super Admin: enfeite na logo, saudação no Hoje, pílula no PDV e
    // a chuva de 5 s uma vez por dia neste aparelho (features/seasons).
    <SeasonProvider allowed={me?.seasons}>
      <SeasonSky />
      <AppFrame
        brand={<StoreBrand name={me?.tenant.name ?? 'Comandou'} />}
        brandCompact={<StoreBrand name={me?.tenant.name ?? 'Comandou'} compact />}
        items={[...main, ...groups]}
        footer={
          demo
            ? []
            : [
                {
                  key: 'agenda',
                  to: '/agenda',
                  label: 'Agenda pessoal',
                  icon: <CalendarDays />,
                },
                accountItem,
              ]
        }
        tabs={tabs}
        trail={trail}
        menuLabel="Menu"
        sell={
          canSell
            ? {
                label: 'Vender',
                onClick: () => {
                  setSellMounted(true);
                  setSelling(true);
                },
              }
            : undefined
        }
        onTabHold={tabChoices.length > 2 ? (k) => setHolding(k) : undefined}
        menuAreas={{
          tabs: middle
            .map((k) => main.find((m) => m.key === k))
            .map((m) => m?.short ?? m?.label)
            .filter(Boolean)
            .join(' e '),
          onChangeTabs:
            tabChoices.length > 2 && middle[0] ? () => setHolding(middle[0]!) : undefined,
        }}
        account={
          me
            ? {
                name: me.user.name,
                sub: me.user.email,
                initials,
                photo: myPhotoUrl(me.user.photoAt),
                role: me.user.roleLabel,
                note: me.tenant.name,
                to: '/conta',
                // O resto da conta mora na tela Conta; aqui fica só o Sair, no fim da tela.
                actions: [
                  {
                    key: 'sair',
                    label: 'Sair',
                    icon: <LogOut />,
                    onClick: () => void logout(),
                    danger: true,
                  },
                ],
                footnote: `Comandou v${__APP_VERSION__}`,
              }
            : undefined
        }
        linksTitle="Operação"
        moreActionsTitle="Conversas"
        moreActions={
          demo
            ? []
            : [
                // Celular (pedido do David, 0.294): o IA e o Chat saíram do topo; moram aqui.
                ...(inPlan('/assistente-ia')
                  ? [
                      {
                        key: 'ia',
                        label: 'Perguntar à IA',
                        icon: <Sparkles />,
                        onClick: () => openTeamChat('ia'),
                      },
                    ]
                  : []),
                {
                  key: 'conversas',
                  label: 'Conversas',
                  icon: <MessagesSquare />,
                  badge: chatUnread,
                  onClick: () => openTeamChat(),
                },
                ...(allowed(['orders:manage'])
                  ? [
                      {
                        key: 'clientes-chat',
                        label: 'Mensagens de clientes',
                        icon: <MessageCircle />,
                        badge: support.chats,
                        onClick: () => openSupportInbox(),
                      },
                    ]
                  : []),
              ]
        }
        contentKey={location.pathname}
        top={
          <>
            {/* Sem nome nem versão no topo: o nome do restaurante fica no menu aberto (e no
                title da logo) e a versão no pé da tela Conta. */}
            <GlobalSearchTrigger onOpen={() => setSearchOpen(true)} />
            <div className="topbar__spacer" />
            {/* Sinal da conexão (barrinhas): mede o tempo de resposta e o tempo real. */}
            {!demo && <ConnectionSignal />}
            {allowed(['printing:manage']) && <PrintStatus />}
            <GlobalSearchTrigger icon onOpen={() => setSearchOpen(true)} />
            {!demo && <SupportButton className="topbar__support" />}
            {!demo && <ChatTopButtons />}
            {!demo && <NewsBell />}
            {/* Sons de aviso: ajustes na tela Conta › Este aparelho (o PDV tem o Silenciar). */}
            <ThemeToggle className="topbar__theme" />
          </>
        }
        banners={
          <>
            {!demo && <BillingBanner />}
            {me?.support && (
              <div className="offline-banner support-banner" role="status">
                Acesso de suporte: {me.support.adminName} entrou como {me.user.name}. Tudo fica
                registrado. <button onClick={endSupport}>Encerrar acesso</button>
              </div>
            )}
            {me?.visitor && (
              <div className="offline-banner visitor-banner" role="status">
                Sistema de exemplo da {me.tenant.name}: mexa à vontade.{' '}
                <a href={`${siteOrigin()}/criar`}>Criar o meu restaurante grátis</a>
              </div>
            )}
            {/* Sem internet, o que for salvo fica no aparelho até a conexão voltar. */}
            <OfflineBanner />
            {/* Mesa chamando o garçom ou mandando o Pix da conta: em todas as telas (PDV, Salão…). */}
            <TableServiceAlerts />
          </>
        }
      >
        {/* A tela que ainda está chegando não apaga o menu nem o topo. */}
        <Suspense fallback={<PageLoading />}>
          {/* Erro numa tela fica nela: o menu continua e trocar de tela volta ao normal. */}
          <ErrorBoundary resetKey={location.pathname} fallback={ErrorFallback}>
            <Outlet context={accountTools} />
          </ErrorBoundary>
        </Suspense>
      </AppFrame>
      {sellMounted && (
        <Suspense fallback={null}>
          <NewSaleModal
            open={selling}
            onClose={() => setSelling(false)}
            onCreated={() => {
              setSelling(false);
              window.dispatchEvent(new Event(SALE_CREATED_EVENT));
            }}
          />
        </Suspense>
      )}
      {/* Segurar uma aba do meio: escolher outra para aquele lugar. */}
      <Sheet
        open={!!holding}
        title="Trocar aba"
        subtitle="Hoje, Vender e Menu ficam. Escolha a que vai neste lugar."
        size="sm"
        onClose={() => setHolding(null)}
      >
        <div className="cm-tab-pick">
          {tabChoices.map((k) => {
            const it = main.find((m) => m.key === k);
            if (!it) return null;
            const here = k === holding;
            return (
              <button
                key={k}
                type="button"
                className="cm-tab-pick__opt"
                aria-pressed={here}
                onClick={() => pickTab(k)}
              >
                {it.icon}
                <span>{it.short ?? it.label}</span>
                {middle.includes(k) && !here && <small>nas abas</small>}
              </button>
            );
          })}
        </div>
      </Sheet>
      {pwMounted && (
        <Suspense fallback={null}>
          <ChangePasswordModal open={pwOpen} onClose={() => setPwOpen(false)} />
        </Suspense>
      )}
      {install.modal}
      {!demo && <SupportChatHost />}
      {me && !demo && onbMounted && (
        <Suspense fallback={null}>
          <OnboardingChat
            open={onbOpen}
            onClose={closeOnboarding}
            onTour={() => {
              closeOnboarding();
              setTourOpen(true);
            }}
            userName={me.user.name}
            tenantName={me.tenant.name}
            canImport={me.permissions.includes('catalog:write')}
          />
        </Suspense>
      )}
      {me && !demo && tourMounted && (
        <Suspense fallback={null}>
          <WelcomeTour
            open={tourOpen}
            onClose={() => setTourOpen(false)}
            tenantId={me.tenant.id}
            userId={me.user.id}
            userName={me.user.name}
            tenantName={me.tenant.name}
            items={tourItems}
            tabs={tabs}
          />
        </Suspense>
      )}
      {me && !demo && <PageTourHost items={tourItems} tabs={tabs} />}
      <GlobalSearch
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        can={allowed}
        onAction={(a) => {
          if (a === 'theme') setTheme(currentTheme() === 'dark' ? 'light' : 'dark');
          if (a === 'password') setPwOpen(true);
          if (a === 'logout') void logout();
        }}
      />
    </SeasonProvider>
  );
}
