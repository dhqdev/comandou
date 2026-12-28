import { useEffect, useRef } from 'react';
import { claimReload } from '../lib/fresh-reload';
import { busyNow, useServerBuild } from './use-server-build';

/** O cliente fica pouco tempo com o cardápio aberto: pergunta menos vezes que a tela da equipe. */
const POLL_MS = 5 * 60_000;
/** Parado há este tempo: dá para trocar com a tela à vista. */
export const CALM_MS = 60_000;
const CHECK_MS = 15_000;
/**
 * Telas em que recarregar não perde nada: só mostram (cardápio, pedidos, acompanhamento, site).
 * Produto com escolhas feitas, sacola, pagamento, cadastro e conversa esperam.
 */
const SHOW_ONLY =
  /^\/((pedir(\/(cardapio|pedidos))?|pedido\/[^/]+|rastreio\/[^/]+|pre[cç]os)\/?)?$/;

const USING = ['pointerdown', 'keydown', 'scroll', 'wheel'] as const;

/**
 * Versão nova no celular do cliente e no site: troca sem ninguém ver. A página se recarrega
 * quando a pessoa sai dela (outra aba, outro app) ou quando ela está parada há um minuto, e só nas
 * telas que não têm nada pela metade. Quem está escolhendo ou pagando termina na versão em que
 * começou; abrir o cardápio de novo já traz a nova (public/sw-cardapio.js).
 */
export function VisitorUpdate() {
  const { serverBuild } = useServerBuild(POLL_MS);
  const lastUse = useRef(Date.now());

  useEffect(() => {
    const used = () => {
      lastUse.current = Date.now();
    };
    const how = { capture: true, passive: true };
    for (const e of USING) window.addEventListener(e, used, how);
    return () => {
      for (const e of USING) window.removeEventListener(e, used, how);
    };
  }, []);

  useEffect(() => {
    if (!serverBuild) return;
    const tryNow = () => {
      const calm = document.visibilityState === 'hidden' || Date.now() - lastUse.current >= CALM_MS;
      if (!calm || busyNow() || !SHOW_ONLY.test(decodeURI(window.location.pathname))) return;
      if (claimReload(serverBuild)) window.location.reload();
    };
    tryNow();
    const timer = setInterval(tryNow, CHECK_MS);
    document.addEventListener('visibilitychange', tryNow);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', tryNow);
    };
  }, [serverBuild]);

  return null;
}
