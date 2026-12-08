import { pathModuleOff } from '@comandou/shared';
import { useEffect, type ReactElement } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router';
import { Alert, AppSkeleton, StoreMark } from '../design-system';
import { ComingSoonPage } from '../pages/common/ComingSoonPage';
import { LoginPage } from '../pages/auth/LoginPage';
import { AppShell } from './AppShell';
import { AuthProvider, useAuth } from './auth';
import { ROLE_HOME, ROUTE_PERMS } from './role-home';
import { NoAccess } from './NoAccess';
import { WaiterEntry, waiterStart } from './WaiterEntry';
import { TeamChat } from '../features/chat/TeamChat';
import { lazyPage, preloadPages } from '../lib/lazy-page';
import { inSandbox } from '../lib/sandbox';

/*
 * Sistema da equipe (login, painel, garçom, entregador e cozinha). Fica num arquivo à parte do
 * App: quem abre o cardápio pelo celular não baixa nada daqui. Cada tela também é um arquivo
 * separado no build.
 */
const AccountPage = lazyPage(
  () => import('../pages/account/AccountPage'),
  (m) => m.AccountPage,
);
const AiUsagePage = lazyPage(
  () => import('../pages/ai/AiUsagePage'),
  (m) => m.AiUsagePage,
);
const AgendaPage = lazyPage(
  () => import('../pages/agenda/AgendaPage'),
  (m) => m.AgendaPage,
);
const MenuPage = lazyPage(
  () => import('../pages/menu/MenuPage'),
  (m) => m.MenuPage,
);
const TicketsPage = lazyPage(
  () => import('../pages/tickets/TicketsPage'),
  (m) => m.TicketsPage,
);
const CustomersPage = lazyPage(
  () => import('../pages/customers/CustomersPage'),
  (m) => m.CustomersPage,
);
const OnlineStorePage = lazyPage(
  () => import('../pages/online-store/OnlineStorePage'),
  (m) => m.OnlineStorePage,
);
const CashPage = lazyPage(
  () => import('../pages/cash/CashPage'),
  (m) => m.CashPage,
);
const DeliveriesPage = lazyPage(
  () => import('../pages/deliveries/DeliveriesPage'),
  (m) => m.DeliveriesPage,
);
const FinancePage = lazyPage(
  () => import('../pages/finance/FinancePage'),
  (m) => m.FinancePage,
);
const FiscalPage = lazyPage(
  () => import('../pages/fiscal/FiscalPage'),
  (m) => m.FiscalPage,
);
const AiAgentPage = lazyPage(
  () => import('../pages/ai/AiAgentPage'),
  (m) => m.AiAgentPage,
);
const WhatsAppPage = lazyPage(
  () => import('../pages/whatsapp/WhatsAppPage'),
  (m) => m.WhatsAppPage,
);
const IntegrationsPage = lazyPage(
  () => import('../pages/integrations/IntegrationsPage'),
  (m) => m.IntegrationsPage,
);
const PrintingPage = lazyPage(
  () => import('../pages/printing/PrintingPage'),
  (m) => m.PrintingPage,
);
const StockPage = lazyPage(
  () => import('../pages/stock/StockPage'),
  (m) => m.StockPage,
);
const TeamPage = lazyPage(
  () => import('../pages/team/TeamPage'),
  (m) => m.TeamPage,
);
const KitchenPage = lazyPage(
  () => import('../pages/kitchen/KitchenPage'),
  (m) => m.KitchenPage,
);
const OrdersPage = lazyPage(
  () => import('../pages/orders/OrdersPage'),
  (m) => m.OrdersPage,
);
const PdvPage = lazyPage(
  () => import('../pages/pdv/PdvPage'),
  (m) => m.PdvPage,
);
const PlanPage = lazyPage(
  () => import('../pages/subscription/PlanPage'),
  (m) => m.PlanPage,
);
const PayPage = lazyPage(
  () => import('../pages/subscription/PayPage'),
  (m) => m.PayPage,
);
const DirectPayPage = lazyPage(
  () => import('../pages/subscription/PayPage'),
  (m) => m.DirectPayPage,
);
const ReleasesPage = lazyPage(
  () => import('../pages/account/ReleasesPage'),
  (m) => m.ReleasesPage,
);
const ReportsPage = lazyPage(
  () => import('../pages/reports/ReportsPage'),
  (m) => m.ReportsPage,
);
const ReservationsPage = lazyPage(
  () => import('../pages/reservations/ReservationsPage'),
  (m) => m.ReservationsPage,
);
const SettingsPage = lazyPage(
  () => import('../pages/account/SettingsPage'),
  (m) => m.SettingsPage,
);
const TablesPage = lazyPage(
  () => import('../pages/tables/TablesPage'),
  (m) => m.TablesPage,
);
const WaiterApp = lazyPage(
  () => import('../waiter/WaiterApp'),
  (m) => m.WaiterApp,
);
const DriverApp = lazyPage(
  () => import('../driver/DriverApp'),
  (m) => m.DriverApp,
);
const DriverPreview = lazyPage(
  () => import('../driver/DriverPreview'),
  (m) => m.DriverPreview,
);
const KitchenApp = lazyPage(
  () => import('../kitchen/KitchenApp'),
  (m) => m.KitchenApp,
);

/** Telas do painel: baixadas em segundo plano depois da primeira, para a troca ser instantânea. */
const PANEL_PAGES = [
  PdvPage,
  OrdersPage,
  TablesPage,
  ReservationsPage,
  KitchenPage,
  CashPage,
  ReportsPage,
  SettingsPage,
  MenuPage,
  OnlineStorePage,
  CustomersPage,
  ReleasesPage,
  AccountPage,
  DeliveriesPage,
  StockPage,
  FinancePage,
  TeamPage,
  PrintingPage,
  FiscalPage,
  WhatsAppPage,
  IntegrationsPage,
  AiAgentPage,
  PlanPage,
  WaiterApp,
];

function Home() {
  const { me } = useAuth();
  const home = ROLE_HOME[me?.user.role ?? ''];
  if (home) return <Navigate to={home} replace />;
  if (!me?.permissions.includes('orders:write')) return <Navigate to="/pedidos" replace />;
  return <PdvPage />;
}

/** Tela protegida: sem nenhuma das permissões, mostra o aviso de acesso. */
function Guard({ path, children }: { path: string; children: ReactElement }) {
  const { me } = useAuth();
  const need = ROUTE_PERMS[path];
  if (need && !need.some((p) => me?.permissions.includes(p))) return <NoAccess />;
  const off = pathModuleOff(path, me?.modulesOff ?? []);
  if (off) return <NoAccess module={off} />;
  return children;
}

function WaiterOnly() {
  const { search } = useLocation();
  return (
    <Routes>
      <Route path="garcom/*" element={<WaiterApp />} />
      <Route path="*" element={<Navigate to={waiterStart(search)} replace />} />
    </Routes>
  );
}

const OWN_APP_ROLES = ['waiter', 'driver', 'kitchen'];

function Gate() {
  const { status, error, me, movedTo } = useAuth();
  const { pathname } = useLocation();
  const role = me?.user.role;
  // Painel aberto: baixa as outras telas em segundo plano (garçom, entregador e cozinha não precisam).
  useEffect(() => {
    if (!role || OWN_APP_ROLES.includes(role)) return;
    return preloadPages(PANEL_PAGES);
  }, [role]);
  if (status === 'loading') {
    // Mesma moldura do esqueleto do index.html: a abertura não pisca nem pula.
    return (
      <AppSkeleton plain={pathname.startsWith('/garcom') || pathname.startsWith('/cozinha')} />
    );
  }
  if (status === 'unavailable') {
    return (
      <div style={{ maxWidth: 480, margin: '15vh auto', padding: 16 }}>
        <Alert tone="danger">
          Não foi possível falar com o servidor: {error}. Tente novamente em instantes.
        </Alert>
      </div>
    );
  }
  if (status === 'suspended') {
    return (
      <main className="cm-suspended" role="alert">
        <StoreMark size={88} mood="sleep" />
        <h1>Restaurante suspenso</h1>
        <p>
          O acesso a este sistema está pausado. Nenhum dado foi apagado: assim que for reativado,
          tudo volta como estava. Fale com o suporte do Comandou.
        </p>
        <p>
          Estava no teste grátis? Ele terminou. É só falar com a gente para continuar de onde parou.
        </p>
      </main>
    );
  }
  if (status === 'moved') {
    return (
      <main className="cm-suspended" role="alert">
        <StoreMark size={88} mood="happy" />
        <h1>Mudamos de endereço</h1>
        <p>
          Este restaurante agora funciona num servidor novo, com tudo o que já estava aqui.
          {movedTo ? ' Use o endereço abaixo e salve nos favoritos.' : ''}
        </p>
        {movedTo && (
          <a className="cm-btn cm-btn--primary" href={movedTo}>
            {movedTo.replace(/^https?:\/\//, '')}
          </a>
        )}
        {!movedTo && <p>Se continuar vendo esta tela, o endereço ainda está sendo atualizado.</p>}
      </main>
    );
  }
  if (status === 'anonymous') return <LoginPage />;
  // Garçom: só o app dele (/garcom). Qualquer outro endereço leva ao mapa de mesas, mantendo o
  // ?mesa= do QR da mesa.
  if (me?.user.role === 'waiter')
    return (
      <>
        <WaiterOnly />
        <TeamChat variant="waiter" />
      </>
    );
  // Entregador e cozinha sem a parte deles na assinatura (Super Admin › Preço): o aviso, sem o app.
  const ownOff =
    me?.user.role === 'driver'
      ? pathModuleOff('entregas', me.modulesOff ?? [])
      : me?.user.role === 'kitchen'
        ? pathModuleOff('cozinha', me.modulesOff ?? [])
        : null;
  if (ownOff)
    return (
      <main style={{ maxWidth: 520, margin: '12vh auto', padding: 16 }}>
        <NoAccess module={ownOff} />
      </main>
    );
  // Entregador e cozinha: só o app de cada um (/entregas e /cozinha), sem o menu da loja.
  if (me?.user.role === 'driver')
    return (
      <>
        <DriverApp />
        <TeamChat variant="driver" />
      </>
    );
  if (me?.user.role === 'kitchen')
    return (
      <>
        <KitchenApp />
        <TeamChat variant="kitchen" />
      </>
    );
  return (
    <>
      <Routes>
        {/* Gestor também abre o app do garçom (para conferir o que a equipe vê). */}
        <Route path="garcom/*" element={<WaiterApp />} />
        {/* Equipe › Abrir de um entregador: prévia do app dele, só para ver (só o administrador). */}
        <Route
          path="equipe/:userId/app"
          element={
            <Guard path="equipe">
              <DriverPreview />
            </Guard>
          }
        />
        <Route element={<AppShell />}>
          <Route index element={<Home />} />
          <Route
            path="pdv"
            element={
              <Guard path="pdv">
                <PdvPage />
              </Guard>
            }
          />
          <Route
            path="pedidos"
            element={
              <Guard path="pedidos">
                <OrdersPage />
              </Guard>
            }
          />
          <Route
            path="mesas"
            element={
              <Guard path="mesas">
                <TablesPage />
              </Guard>
            }
          />
          <Route
            path="reservas"
            element={
              <Guard path="reservas">
                <ReservationsPage />
              </Guard>
            }
          />
          <Route
            path="cozinha"
            element={
              <Guard path="cozinha">
                <KitchenPage />
              </Guard>
            }
          />
          <Route
            path="caixa"
            element={
              <Guard path="caixa">
                <CashPage />
              </Guard>
            }
          />
          <Route
            path="relatorios"
            element={
              <Guard path="relatorios">
                <ReportsPage />
              </Guard>
            }
          />
          {/* Endereço do garçom: sem sessão mostra o login do garçom; com sessão leva ao Salão. */}
          <Route path="garcom" element={<WaiterEntry />} />
          <Route path="garçom" element={<WaiterEntry />} />
          <Route path="configuracoes" element={<SettingsPage />} />
          <Route
            path="cardapio/*"
            element={
              <Guard path="cardapio">
                <MenuPage />
              </Guard>
            }
          />
          <Route
            path="loja-online"
            element={
              <Guard path="loja-online">
                <OnlineStorePage />
              </Guard>
            }
          />
          <Route
            path="clientes"
            element={
              <Guard path="clientes">
                <CustomersPage />
              </Guard>
            }
          />
          <Route
            path="chamados/:id?"
            element={
              <Guard path="chamados">
                <TicketsPage />
              </Guard>
            }
          />
          {/* Tela "Mais" do celular: quem desenha é a moldura (AppFrame), com o menu e a conta. */}
          <Route path="mais" element={null} />
          <Route path="novidades" element={<ReleasesPage />} />
          {/* Conta: assinatura, ajustes, ajuda, tema, instalar, senha e sair (cada um pela permissão). */}
          <Route path="conta" element={<AccountPage />} />
          {/* Conta › Uso de IA: quanto o restaurante usou e onde (dono e gerente). */}
          <Route path="conta/uso-ia" element={<AiUsagePage />} />
          {/* Agenda pessoal: todo mundo da equipe tem a sua (sem permissão especial). */}
          <Route path="agenda" element={<AgendaPage />} />
          <Route
            path="entregas"
            element={
              <Guard path="entregas">
                <DeliveriesPage />
              </Guard>
            }
          />
          <Route
            path="estoque/*"
            element={
              <Guard path="estoque">
                <StockPage />
              </Guard>
            }
          />
          <Route
            path="financeiro"
            element={
              <Guard path="financeiro">
                <FinancePage />
              </Guard>
            }
          />
          <Route
            path="equipe"
            element={
              <Guard path="equipe">
                <TeamPage />
              </Guard>
            }
          />
          <Route
            path="impressao"
            element={
              <Guard path="impressao">
                <PrintingPage />
              </Guard>
            }
          />
          <Route
            path="fiscal/*"
            element={
              <Guard path="fiscal">
                <FiscalPage />
              </Guard>
            }
          />
          <Route path="nota-fiscal" element={<Navigate to="/fiscal/nfce" replace />} />
          <Route
            path="integracoes"
            element={
              <Guard path="integracoes">
                <IntegrationsPage />
              </Guard>
            }
          />
          <Route
            path="whatsapp"
            element={
              <Guard path="whatsapp">
                <WhatsAppPage />
              </Guard>
            }
          />
          <Route
            path="assistente-ia"
            element={
              <Guard path="assistente-ia">
                <AiAgentPage />
              </Guard>
            }
          />
          <Route
            path="plano"
            element={
              <Guard path="plano">
                <PlanPage />
              </Guard>
            }
          />
          <Route
            path="plano/pagar"
            element={
              <Guard path="plano">
                <DirectPayPage />
              </Guard>
            }
          />
          <Route
            path="plano/pagar/:invoiceId"
            element={
              <Guard path="plano">
                <PayPage />
              </Guard>
            }
          />
          <Route path="*" element={<ComingSoonPage title="Página não encontrada" />} />
        </Route>
      </Routes>
      {/* Chat da equipe em todas as telas (painel e app do garçom aberto pelo gestor). No exemplo
          do site não há equipe para conversar. */}
      {!inSandbox() && <TeamChat variant={pathname.startsWith('/garcom') ? 'waiter' : 'shell'} />}
    </>
  );
}

/** Login e telas da equipe (tudo o que não é público). */
export function StaffApp() {
  return (
    <AuthProvider>
      <Gate />
    </AuthProvider>
  );
}
