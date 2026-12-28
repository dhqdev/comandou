import { Suspense } from 'react';
import {
  Navigate,
  Route,
  Routes,
  unstable_HistoryRouter as HistoryRouter,
  useLocation,
} from 'react-router';
import { appHistory, ScreenDrawn, ToastProvider } from '../design-system';
import { TenantBrand } from './TenantBrand';
import { AppLoading } from './PageLoading';
import { StoreApp } from './store-app';
import { UpdatePrompt } from './UpdatePrompt';
import { VisitorUpdate } from './VisitorUpdate';
import { isPlatformHost } from '../platform/host';
import { lazyPage } from '../lib/lazy-page';
import { isVisitorPath } from '../lib/visitor';
import { useSiteHost } from '../site/host';

// Cada tela vira um arquivo separado no build (o app abre mais rápido, principalmente no celular).
// O cardápio do cliente não baixa nada do sistema da equipe (StaffApp).
const StaffApp = lazyPage(
  () => import('./StaffApp'),
  (m) => m.StaffApp,
);
const TrackingPage = lazyPage(
  () => import('../pages/links/TrackingPage'),
  (m) => m.TrackingPage,
);
const CourierLinkPage = lazyPage(
  () => import('../pages/links/CourierLinkPage'),
  (m) => m.CourierLinkPage,
);
const TableLinkPage = lazyPage(
  () => import('../pages/links/TableLinkPage'),
  (m) => m.TableLinkPage,
);
const PublicOrderPage = lazyPage(
  () => import('../pages/public/PublicOrderPage'),
  (m) => m.PublicOrderPage,
);
const VisitPage = lazyPage(
  () => import('../pages/auth/VisitPage'),
  (m) => m.VisitPage,
);
const PricingPage = lazyPage(
  () => import('../pages/pricing/PricingPage'),
  (m) => m.PricingPage,
);
const SupportEntryPage = lazyPage(
  () => import('../pages/auth/SupportEntryPage'),
  (m) => m.SupportEntryPage,
);
const EntryPage = lazyPage(
  () => import('../pages/auth/EntryPage'),
  (m) => m.EntryPage,
);
const SiteApp = lazyPage(
  () => import('../site/SiteApp'),
  (m) => m.SiteApp,
);
const PlatformApp = lazyPage(
  () => import('../platform/PlatformApp'),
  (m) => m.PlatformApp,
);

/**
 * Versão nova, em todas as telas. A equipe guarda o app inteiro no aparelho (abre sem internet) e
 * troca com aviso; o cliente guarda só o cardápio (lib/menu-worker.ts) e troca sem ver.
 */
function AppUpdate() {
  const { pathname } = useLocation();
  return isVisitorPath(pathname) ? <VisitorUpdate /> : <UpdatePrompt />;
}

export function App() {
  const host = useSiteHost();
  // admin.<domínio base>: painel Super Admin, com login e sessão próprios.
  if (isPlatformHost()) {
    return (
      <>
        <Suspense fallback={<AppLoading />}>
          <PlatformApp />
        </Suspense>
        <UpdatePrompt />
      </>
    );
  }
  // comandou.com e www: o site público (página de vendas e cadastro do teste). /precos segue
  // sendo a página de planos.
  if (host === 'pending') return <AppLoading plain />;
  if (host === 'site' && !/^\/pre[cç]os\/?$/.test(decodeURI(window.location.pathname))) {
    return (
      <>
        <Suspense fallback={<AppLoading plain />}>
          <SiteApp />
        </Suspense>
        <VisitorUpdate />
      </>
    );
  }
  return (
    // Histórico próprio: cada troca de tela roda com foto e animação (design-system/transition.ts).
    <HistoryRouter history={appHistory}>
      <ScreenDrawn />
      <TenantBrand />
      <AppUpdate />
      <ToastProvider>
        <Suspense fallback={<AppLoading />}>
          <Routes>
            {/* Rastreio público do cliente final: fora do login. */}
            <Route path="/rastreio/:token" element={<TrackingPage />} />
            {/* Cardápio online e acompanhamento do pedido do cliente final: fora do login. */}
            {/* A página do restaurante saiu (0.365): o link antigo abre o cardápio. */}
            <Route path="/site" element={<Navigate to="/pedir" replace />} />
            <Route path="/pedir/*" element={<StoreApp />} />
            <Route path="/pedido/:token" element={<PublicOrderPage />} />
            {/* Link do entregador (sem login) e QR Code colado na mesa. */}
            <Route path="/entregador/:token" element={<CourierLinkPage />} />
            <Route path="/mesa/:id" element={<TableLinkPage />} />
            {/* Link de acesso do suporte (painel Super Admin): troca o token por uma sessão. */}
            <Route path="/suporte" element={<SupportEntryPage />} />
            {/* Chegada de quem acabou de criar o restaurante pelo site (link de uso único). */}
            <Route path="/entrar" element={<EntryPage />} />
            {/* "Ver o sistema" do site: entra na demonstração como visitante (0.357). */}
            <Route path="/visitar" element={<VisitPage />} />
            {/* Planos e preços (público): sai do Super Admin → Preço. */}
            <Route path="/precos" element={<PricingPage />} />
            <Route path="/preços" element={<PricingPage />} />
            <Route path="*" element={<StaffApp />} />
          </Routes>
        </Suspense>
      </ToastProvider>
    </HistoryRouter>
  );
}
