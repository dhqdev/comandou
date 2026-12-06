import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import { bytes } from './ui';

export { bytes };

export function useLoad<T>(path: string | null, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!path) return;
    let alive = true;
    api<T>(path)
      .then((d) => alive && (setData(d), setError(null)))
      .catch((e: Error) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [path, tick, ...deps]);
  return { data, error, reload: () => setTick((t) => t + 1), setData };
}

/**
 * Recarrega sozinho enquanto a tela está à vista (a cada `ms` e ao voltar para a aba): o que o
 * restaurante muda do lado dele (ícone, nome, cadastro) aparece no painel sem apertar nada.
 */
export function useAutoReload(reload: () => void, ms = 20_000) {
  const fn = useRef(reload);
  fn.current = reload;
  useEffect(() => {
    const tick = () => !document.hidden && fn.current();
    const t = setInterval(tick, ms);
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [ms]);
}
