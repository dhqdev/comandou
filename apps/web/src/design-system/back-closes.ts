import { useEffect, useRef } from 'react';
import { PHONE_MQ } from './devices';

/**
 * Voltar do Android (e o gesto de voltar do navegador) fecha a folha aberta em vez de sair da
 * tela (redesenho de 30/11). Ao abrir, a folha põe uma entrada no histórico com o mesmo endereço
 * (o estado do roteador vai junto, então ele não vê troca de tela); o voltar tira essa entrada e
 * a folha fecha. Fechou pelo X, tocando fora ou arrastando: a entrada sai com um `history.back()`.
 *
 * Só no celular e fora do navegador de teste (Playwright), onde o histórico extra atrapalharia
 * os passos dos testes.
 */
export function useBackCloses(open: boolean, onClose: () => void) {
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (!open || typeof window === 'undefined') return;
    if (!window.matchMedia?.(PHONE_MQ).matches || navigator.webdriver) return;
    const id = Math.random().toString(36).slice(2);
    const state = (window.history.state as Record<string, unknown> | null) ?? {};
    window.history.pushState({ ...state, cmSheet: id }, '');
    let popped = false;
    const onPop = () => {
      if ((window.history.state as { cmSheet?: string } | null)?.cmSheet === id) return;
      popped = true;
      close.current();
    };
    window.addEventListener('popstate', onPop);
    return () => {
      window.removeEventListener('popstate', onPop);
      // Fechou sem o voltar: tira a entrada que a folha pôs (se ainda é a de cima).
      if (!popped && (window.history.state as { cmSheet?: string } | null)?.cmSheet === id)
        window.history.back();
    };
  }, [open]);
}
