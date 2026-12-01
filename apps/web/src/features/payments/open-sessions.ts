import { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import type { CashSession } from '../../lib/types';

const SESSION_KEY = 'pm.cashSession';

/** Sessão de caixa escolhida neste dispositivo (só conveniência local; o servidor valida). */
export function useOpenSessions(open: boolean) {
  const [sessions, setSessions] = useState<CashSession[] | null>(null);
  const [sessionId, setSessionId] = useState<string>(() => {
    try {
      return sessionStorage.getItem(SESSION_KEY) ?? '';
    } catch {
      return '';
    }
  });
  useEffect(() => {
    if (!open) return;
    api<CashSession[]>('/cash/sessions?status=open')
      .then((s) => {
        setSessions(s);
        setSessionId((cur) => (s.some((x) => x.id === cur) ? cur : (s[0]?.id ?? '')));
      })
      .catch(() => setSessions([]));
  }, [open]);
  const choose = (id: string) => {
    setSessionId(id);
    try {
      sessionStorage.setItem(SESSION_KEY, id);
    } catch {
      /* armazenamento indisponível */
    }
  };
  return { sessions, sessionId, choose };
}
