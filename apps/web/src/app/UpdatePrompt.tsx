import { useEffect, useState } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { claimReload, reloadToNewVersion } from '../lib/fresh-reload';
import { busyNow, useServerBuild } from './use-server-build';

const POLL_MS = 60_000;
/** Quanto a faixa leva para encher antes de recarregar. */
export const FILL_MS = 1800;
/**
 * Alguém digitando ou com uma janela aberta (Nova venda, cobrança, cadastro): espera fechar, mas
 * no máximo este tempo.
 */
const BUSY_WAIT_MS = 5 * 60_000;
const BUSY_CHECK_MS = 2000;

/**
 * Atualiza o app da equipe sozinho quando sai versão nova (0.265: sem aviso nem botão
 * "Atualizar"). Achou outra build no servidor (`useServerBuild`): espera a pessoa parar de digitar
 * e fechar a janela aberta (até 5 min), mostra uma faixa fina no topo enchendo e recarrega direto
 * do servidor. Cada build é tentada uma vez por aba (`claimReload`), então um servidor que ainda
 * entrega a cópia velha não deixa a tela recarregando em loop.
 *
 * Aqui também se registra o service worker que guarda o app da equipe para abrir sem internet. O
 * cliente e o site têm o `VisitorUpdate`.
 *
 * Service worker novo esperando sem build nova no servidor (0.172): só o service worker ficou
 * para trás (outra aba ou o app instalado seguravam o antigo). Ele é ativado em silêncio, sem
 * recarregar a tela.
 */
export function UpdatePrompt() {
  const { serverBuild, server } = useServerBuild(POLL_MS);
  const [updating, setUpdating] = useState(false);
  const {
    needRefresh: [needRefresh],
    updateServiceWorker,
  } = useRegisterSW();

  // Sem build nova no servidor e service worker em espera: troca o service worker sem recarregar.
  useEffect(() => {
    if (needRefresh && server !== 'pending' && !serverBuild) void updateServiceWorker(false);
  }, [needRefresh, server, serverBuild, updateServiceWorker]);

  // Build nova no servidor: espera parar de digitar e começa a faixa.
  useEffect(() => {
    if (!serverBuild || updating) return;
    const since = Date.now();
    let timer: ReturnType<typeof setTimeout>;
    const tryStart = () => {
      if (busyNow() && Date.now() - since < BUSY_WAIT_MS) {
        timer = setTimeout(tryStart, BUSY_CHECK_MS);
        return;
      }
      if (claimReload(serverBuild)) setUpdating(true);
    };
    tryStart();
    return () => clearTimeout(timer);
  }, [serverBuild, updating]);

  // A faixa enche e, no fim, recarrega já na versão nova.
  useEffect(() => {
    if (!updating) return;
    const t = setTimeout(() => void reloadToNewVersion(), FILL_MS);
    return () => clearTimeout(t);
  }, [updating]);

  if (!updating) return null;
  return (
    <div
      className="cm-autoupdate"
      role="status"
      aria-live="polite"
      style={{ ['--cm-autoupdate-ms' as string]: `${FILL_MS}ms` }}
    >
      <div className="cm-autoupdate__bar" />
      <span className="cm-autoupdate__note">Atualizando para a versão nova…</span>
    </div>
  );
}
