import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import { storeReady } from './app/store-app';
import {
  applyBranding,
  applyTheme,
  cachedBranding,
  installDecimalEntry,
  installEnterSubmit,
  installModalScrollLock,
  installNoZoom,
  installPullToRefresh,
  installSheetDrag,
  trackViewport,
} from './design-system';
import { isPlatformHost } from './platform/host';
import { reloadIfStale } from './lib/fresh-reload';
import { installHaptics } from './lib/haptics';
import { installMediaGuard } from './lib/media-guard';
import { isMenuPath, storeTheme } from './lib/menu-boot';
import { ErrorBoundary, ErrorFallback } from './lib/error-boundary';
import { applyPosMode } from './lib/pos-device';
import { isVisitorPath } from './lib/visitor';
import { installFormatBar } from './features/ui/install-format-bar';
import { applyAdminPwa, listenInstallPrompt } from './platform/pwa';
import { isSandboxPath } from './lib/sandbox';

// admin.<domínio>: manifesto, ícone e tema do painel antes do primeiro desenho.
if (isPlatformHost()) applyAdminPwa();
else {
  // Cores e ícone do restaurante (última vez que este navegador viu) antes do primeiro desenho.
  const brand = cachedBranding();
  if (brand) applyBranding(brand);
}
// "Instalar app" (Chrome/Android): o navegador avisa uma vez, logo no começo.
listenInstallPrompt();
// Tema claro/escuro salvo neste navegador (ou o do sistema) antes do primeiro desenho.
applyTheme();
// Cardápio do cliente com tema próprio da loja (guardado da última visita): já abre nessa cor.
const menuTheme = isMenuPath(window.location.pathname) ? storeTheme() : null;
if (menuTheme) applyTheme(menuTheme);
// Prévia da Loja online (iframe do celular no painel): sem barra de rolagem, senão o cardápio
// não chega na borda direita da moldura.
if (new URLSearchParams(window.location.search).get('previa') === '1')
  document.documentElement.dataset.previa = '';
// Abriu uma cópia velha guardada no aparelho (saiu versão nova)? Recarrega uma vez, já na nova. O
// cliente não: com a rede ruim o cardápio abre pela cópia de propósito (app/VisitorUpdate.tsx).
if (!isVisitorPath(window.location.pathname)) void reloadIfStale();
// Teclado do celular: as folhas que sobem de baixo acompanham a área visível.
trackViewport();
installHaptics();
// App instalado: puxar no topo recarrega; no fim, o conteúdo estica e volta.
installPullToRefresh();
// Campos de valor ("0,00"): digitar começa antes da vírgula; a vírgula pula para os centavos.
installDecimalEntry();
// Janela ou folha aberta: arrastar dentro dela não rola a página de trás (iPhone).
installModalScrollLock();
// Folhas que sobem de baixo: arrastar para baixo fecha (todas, inclusive as do cardápio).
installSheetDrag();
// Celular: a tela não amplia (nem pinça, nem toque duplo, nem o zoom do iPhone no campo).
installNoZoom();
// Enter confirma (janela, cartão, formulário); Ctrl+Shift+Enter pula linha.
installEnterSubmit();
// Selecionar texto numa mensagem mostra a barra de formatação do WhatsApp.
installFormatBar();
// Maquininha (Smart POS): botões maiores para o dedo, antes do primeiro desenho.
applyPosMode();
// Saiu do app (PWA, celular, outra aba): microfone e câmera desligam e o som com volume para.
installMediaGuard();

const root = document.getElementById('root')!;
const mount = () =>
  createRoot(root).render(
    <StrictMode>
      {/* Último recurso: um erro fora das telas não deixa o app em branco. */}
      <ErrorBoundary fallback={ErrorFallback}>
        <App />
      </ErrorBoundary>
    </StrictMode>,
  );
// comandou.com/experimente: o sistema de exemplo do site (dados de mentira, nada sai daqui).
if (isSandboxPath(window.location.pathname)) {
  // Prévia do cardápio na criação pelo site (?tela=loja): só o cardápio online, sem o app da equipe.
  if (new URLSearchParams(window.location.search).get('tela') === 'loja')
    void import('./sandbox/store-preview').then((m) => m.bootStorePreview(root));
  else void import('./sandbox/boot').then((m) => m.bootSandbox(root));
}
// Cardápio do cliente: monta uma vez só, já com a loja (o esqueleto segue na tela até lá).
else if (isMenuPath(window.location.pathname)) void storeReady().then(mount, mount);
else mount();
