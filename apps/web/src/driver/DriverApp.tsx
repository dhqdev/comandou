import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Navigate, Route, Routes } from 'react-router';
import { useAuth } from '../app/auth';
import type { CourierEarningsData } from '../features/delivery/CourierEarnings';
import { DriverPanel } from '../features/delivery/DriverPanel';
import type { DriverData, HistoryPage } from '../features/delivery/DriverTabs';
import { api } from '../lib/api';
import { useRealtime } from '../lib/realtime';
import { useArrivalSound } from '../lib/sounds';
import type { AvailableRun, CourierProfile, Delivery } from '../lib/types';
import { DriverShell, usePolling } from './DriverShell';

interface Home {
  deliveries: Delivery[];
  store: [number, number] | null;
}

/**
 * App do entregador com login (/entregas): as corridas dele, os pedidos prontos que ele pode
 * pegar, o histórico com os ganhos e o perfil com o score. Sem menu, pedidos, cardápio ou
 * ajustes da loja (o servidor também bloqueia: o papel só tem delivery:operate). Mesmo painel do
 * link do entregador.
 */
export function DriverApp() {
  const { me, logout } = useAuth();
  const [data, setData] = useState<Home | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [out, today, map] = await Promise.all([
        api<Delivery[]>('/deliveries?scope=active'),
        api<Delivery[]>('/deliveries?scope=today'),
        api<{ store: { lat: number; lng: number } | null }>('/deliveries/live-map'),
      ]);
      setData({
        deliveries: [...out, ...today.filter((d) => d.status !== 'out')],
        store: map.store ? [map.store.lat, map.store.lng] : null,
      });
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  usePolling(load);
  // Tempo real (03/12, David: "na aba do entregador quero que seja realtime"). O aparelho do
  // entregador não está na sala da loja: além do aviso direto da corrida dele (delivery.changed),
  // vale o `runs.changed`, que a API manda a cada pedido ou entrega que muda (ficou pronto, saiu,
  // foi atribuído ou cancelado). Avisos seguidos viram uma busca só; os 15 s ficam de reserva.
  const soon = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(soon.current), []);
  useRealtime((e) => {
    if (e.type !== 'delivery.changed' && e.type !== 'runs.changed') return;
    window.clearTimeout(soon.current);
    soon.current = window.setTimeout(() => void load(), 150);
  }, load);

  useArrivalSound(
    'courier',
    data?.deliveries.filter((d) => d.status === 'out').map((d) => d.id),
  );
  const earnings = useCallback(() => api<CourierEarningsData>('/deliveries/my-earnings'), []);
  const post = (url: string, json: object = {}) => api(url, { method: 'POST', json });
  const more = useMemo<DriverData>(
    () => ({
      available: () => api<AvailableRun[]>('/deliveries/available'),
      claim: (orderId) => api(`/orders/${orderId}/claim`, { method: 'POST', json: {} }),
      history: (before) =>
        api<HistoryPage>(
          `/deliveries/history${before ? `?before=${encodeURIComponent(before)}` : ''}`,
        ),
      profile: () => api<CourierProfile>('/deliveries/profile'),
    }),
    [],
  );

  return (
    <Routes>
      <Route
        path="entregas"
        element={
          <DriverShell
            name={me?.user.name ?? null}
            restaurant={me?.tenant.name ?? null}
            error={error}
            loading={!data}
            onLogout={() => void logout()}
            chat
          >
            {data && (
              <DriverPanel
                deliveries={data.deliveries}
                store={data.store}
                onChanged={load}
                actions={{
                  complete: (id, code, method) =>
                    post(`/deliveries/${id}/complete`, { code, method }),
                  fail: (id, reason) => post(`/deliveries/${id}/fail`, { reason }),
                  location: (id, fix) => post(`/deliveries/${id}/location`, fix),
                }}
                earnings={earnings}
                data={more}
                live
              />
            )}
          </DriverShell>
        }
      />
      <Route path="*" element={<Navigate to="/entregas" replace />} />
    </Routes>
  );
}
