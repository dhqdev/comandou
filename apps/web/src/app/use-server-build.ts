import { useEffect, useState } from 'react';
import { APP_BUILD, fetchServerBuild } from '../lib/app-version';
import { onRealtimeReady } from '../lib/realtime-ready';

/** O deploy reinicia a API antes de o site novo estar no ar: confere de novo depois de reconectar. */
const AFTER_RECONNECT_S = [0, 20, 60, 180];

/**
 * Pergunta ao servidor (/version.json, consulta leve) se saiu versão nova: ao abrir, na volta para
 * a aba, quando o tempo real reconecta (deploy reinicia a API) e a cada `pollMs`.
 */
export function useServerBuild(pollMs: number) {
  /** A build do servidor, quando é outra que a desta tela. */
  const [serverBuild, setServerBuild] = useState<string | null>(null);
  /** Esta tela roda a versão do servidor? `pending` até a primeira resposta. */
  const [server, setServer] = useState<'pending' | 'current' | 'unknown'>('pending');

  useEffect(() => {
    let alive = true;
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const check = async () => {
      if (document.visibilityState === 'hidden') return;
      const build = await fetchServerBuild();
      if (!alive) return;
      if (!build) setServer((s) => (s === 'current' ? s : 'unknown'));
      else if (build === APP_BUILD) setServer('current');
      else setServerBuild(build);
    };
    const onVisible = () => void check();
    void check();
    const poll = setInterval(onVisible, pollMs);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', onVisible);
    const off = onRealtimeReady(() => {
      for (const s of AFTER_RECONNECT_S) {
        const t = setTimeout(() => {
          timers.delete(t);
          void check();
        }, s * 1000);
        timers.add(t);
      }
    });
    return () => {
      alive = false;
      clearInterval(poll);
      timers.forEach(clearTimeout);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', onVisible);
      off();
    };
  }, [pollMs]);

  return { serverBuild, server };
}

/** Janela aberta: recarregar agora perderia uma venda ou um cadastro no meio. */
const dialogOpen = () => !!document.querySelector('dialog[open]');

/** Tem campo de texto com o foco (não recarrega no meio do que a pessoa está digitando). */
function typing(): boolean {
  const el = document.activeElement as HTMLElement | null;
  if (!el) return false;
  if (el.isContentEditable) return true;
  if (el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') return true;
  if (el.tagName !== 'INPUT') return false;
  const type = (el as HTMLInputElement).type;
  return !['button', 'checkbox', 'radio', 'submit', 'reset', 'range', 'color', 'file'].includes(
    type,
  );
}

/** A pessoa está no meio de alguma coisa: não é hora de recarregar. */
export const busyNow = () => typing() || dialogOpen();
