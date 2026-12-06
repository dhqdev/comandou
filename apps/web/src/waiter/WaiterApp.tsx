import { waiterLevel } from '@comandou/shared';
import {
  Bike,
  CircleUserRound,
  ClipboardList,
  HandPlatter,
  LayoutGrid,
  LogOut,
  MessagesSquare,
  Receipt,
  Wallet,
} from 'lucide-react';
import { type CSSProperties, type ReactNode, useCallback, useEffect, useState } from 'react';
import { Link, Navigate, NavLink, Route, Routes, useLocation } from 'react-router';
import { useAuth } from '../app/auth';
import { openTeamChat, useChatUnread } from '../features/chat/TeamChat';
import { api } from '../lib/api';
import { useOnline } from '../lib/connectivity';
import { rememberStaffApp } from '../lib/staff-app';
import { OfflineBanner } from '../app/OfflineBanner';
import { TableServiceAlerts } from '../features/salon/TableCalls';
import { useDebounced, useRealtime, useRealtimeStatus } from '../lib/realtime';
import { ChangePasswordModal } from '../pages/team/TeamPage';
import { Seal, WaiterStats, WaiterStatsContext } from './common';
import { ToServeProvider, useToServe } from './floor';
import { WaiterChallenges } from './WaiterChallenges';
import { WaiterDelivery } from './WaiterDelivery';
import { WaiterHome } from './WaiterHome';
import { WaiterOrder } from './WaiterOrder';
import { WaiterOrders } from './WaiterOrders';
import { WaiterEarnings, WaiterProfile } from './WaiterProfile';
import { WaiterTab } from './WaiterTab';
import { WaiterTables, WaiterTabs } from './WaiterTables';
import './waiter.css';

/**
 * As três abas do garçom (06/12, pedido do David): Atender (mesas, comandas e delivery),
 * Pedidos e Perfil (chat, ganhos, desafios e a conta). `match` diz quais telas acendem a aba.
 */
const NAV: { to: string; label: string; icon: ReactNode; match: RegExp }[] = [
  {
    to: '/garcom/atender',
    label: 'Atender',
    icon: <HandPlatter />,
    match: /^\/garcom\/(atender|mesas|comandas|delivery)(\/|$)/,
  },
  {
    to: '/garcom/pedidos',
    label: 'Pedidos',
    icon: <ClipboardList />,
    match: /^\/garcom\/pedidos(\/|$)/,
  },
  {
    to: '/garcom/perfil',
    label: 'Perfil',
    icon: <CircleUserRound />,
    match: /^\/garcom\/(perfil|desafios)(\/|$)/,
  },
];

/**
 * App do garçom (/garcom): só o que o garçom usa no salão. Atender abre Mesas, Comandas e
 * Delivery; lança pedido (mesa, comanda, delivery ou para levar), pede a conta, transfere mesa,
 * acompanha os próprios pedidos com filtros e o Perfil junta o chat, quanto vai receber, os
 * desafios e a conta. Sem caixa, desconto, cancelamento direto, relatórios ou configurações (o
 * servidor também bloqueia).
 * Celular e tablet em pé: abas grandes embaixo (Atender, Pedidos, Perfil). Tablet deitado e
 * notebook (≥ 1024px): menu à esquerda com as mesmas partes.
 */
export function WaiterApp() {
  return (
    <ToServeProvider>
      <WaiterShell />
    </ToServeProvider>
  );
}

function WaiterShell() {
  const { me, logout } = useAuth();
  const { pathname } = useLocation();
  const online = useOnline();
  const live = useRealtimeStatus();
  const [stats, setStats] = useState<WaiterStats | null>(null);
  const [pw, setPw] = useState(false);
  const toServe = useToServe().orders?.length ?? 0;

  // QR da mesa lido pela câmera deste aparelho abre aqui, no app do garçom (lib/staff-app.ts).
  useEffect(() => rememberStaffApp('garcom'), []);

  const load = useCallback(() => {
    api<WaiterStats>('/waiter/me').then(setStats, () => undefined);
  }, []);
  const reload = useDebounced(load, 800);
  useEffect(load, [load]);
  useRealtime((e) => {
    if (e.type === 'order.changed') reload();
  }, load);

  const chatUnread = useChatUnread();
  // Lançando pedido ou dentro da comanda: tela cheia, sem as abas de baixo.
  const focused = /^\/garcom\/(pedido|comanda)(\/|$)/.test(pathname);
  const tab = NAV.findIndex((n) => n.match.test(pathname));
  const level = waiterLevel(stats?.totalOrders ?? 0);
  const badge = (i: number) => (i === 0 ? toServe : i === 2 ? chatUnread : 0);
  const sub = (to: string, icon: ReactNode, label: string) => (
    <NavLink to={to} className="wt-side__link wt-side__link--sub">
      {icon}
      {label}
    </NavLink>
  );

  return (
    <WaiterStatsContext.Provider value={{ stats, reload: load }}>
      <div className="wt" data-focused={focused || undefined}>
        <aside className="wt-side" aria-label="Menu do garçom">
          <div className="wt-side__brand">
            <span className="wt-side__store">{me?.tenant.name}</span>
            <span className="wt-side__app">App do garçom</span>
          </div>
          <NavLink to="/garcom/desafios" className="wt-player">
            <Seal seal={level.seal} earned size={40} />
            <span className="wt-player__text">
              <strong>{me?.user.name}</strong>
              <span>
                {level.seal.name} · {stats?.totalOrders ?? 0} pedidos
              </span>
              <span className="wt-bar" aria-hidden>
                <span style={{ width: `${Math.round(level.progress * 100)}%` }} />
              </span>
            </span>
          </NavLink>
          <nav className="wt-side__nav">
            {NAV.map((n, i) => (
              <div key={n.to} className="wt-side__group">
                <Link
                  to={n.to}
                  className={`wt-side__link${tab === i ? ' active' : ''}`}
                  aria-current={tab === i ? 'page' : undefined}
                >
                  {n.icon}
                  {n.label}
                  {badge(i) > 0 && <b className="wt-side__badge">{badge(i)}</b>}
                </Link>
                {i === 0 && (
                  <>
                    {sub('/garcom/mesas', <LayoutGrid />, 'Mesas')}
                    {sub('/garcom/comandas', <Receipt />, 'Comandas')}
                    {sub('/garcom/delivery', <Bike />, 'Delivery')}
                  </>
                )}
                {i === 2 && (
                  <>
                    <button
                      type="button"
                      className="wt-side__link wt-side__link--sub"
                      onClick={() => openTeamChat()}
                    >
                      <MessagesSquare />
                      Chat da equipe
                      {chatUnread > 0 && <b className="wt-side__badge">{chatUnread}</b>}
                    </button>
                    {sub('/garcom/perfil/ganhos', <Wallet />, 'Meus ganhos')}
                  </>
                )}
              </div>
            ))}
          </nav>
          <div className="wt-side__foot">
            <button type="button" className="wt-side__link" onClick={() => void logout()}>
              <LogOut /> Sair
            </button>
          </div>
        </aside>

        <main className="wt-main">
          {/* Dono ou gerente abrindo o app do garçom com a própria conta (Equipe › Abrir ou /garcom). */}
          {me && me.user.role !== 'waiter' && (
            <div className="wt-guest" role="status">
              <span>
                App do garçom com a conta de <b>{me.user.name}</b> ({me.user.roleLabel}).
              </span>
              <span className="wt-guest__actions">
                <Link to="/">Voltar ao painel</Link>
                <button type="button" onClick={() => void logout()}>
                  Entrar como garçom
                </button>
              </span>
            </div>
          )}
          <OfflineBanner className="wt-offline" />
          {/* Mesa chamando pelo celular: o garçom vê em qualquer tela e toca em Atender. */}
          <TableServiceAlerts compact />
          {online && live === 'offline' && (
            <div className="wt-offline" role="status">
              Reconectando ao restaurante…
            </div>
          )}
          <Routes>
            <Route index element={<Navigate to="/garcom/atender" replace />} />
            <Route path="atender" element={<WaiterHome />} />
            <Route path="mesas" element={<WaiterTables />} />
            <Route path="comandas" element={<WaiterTabs />} />
            <Route path="delivery" element={<WaiterDelivery />} />
            <Route path="pedido" element={<WaiterOrder />} />
            <Route path="comanda/:id" element={<WaiterTab />} />
            <Route path="pedidos" element={<WaiterOrders />} />
            <Route path="perfil" element={<WaiterProfile onPassword={() => setPw(true)} />} />
            <Route path="perfil/ganhos" element={<WaiterEarnings />} />
            <Route path="desafios" element={<WaiterChallenges />} />
            <Route path="*" element={<Navigate to="/garcom/atender" replace />} />
          </Routes>
        </main>

        <nav
          className="wt-tabs"
          aria-label="Telas do garçom"
          style={{ '--wt-tab': tab } as CSSProperties}
          data-tab={tab >= 0 ? tab : undefined}
        >
          <span className="wt-tabs__pill" aria-hidden />
          {NAV.map((n, i) => (
            <Link
              key={n.to}
              to={n.to}
              className={`wt-tabs__item${tab === i ? ' active' : ''}`}
              aria-current={tab === i ? 'page' : undefined}
              aria-label={badge(i) > 0 ? `${n.label}, ${badge(i)} novos` : undefined}
            >
              {n.icon}
              <span>{n.label}</span>
              {badge(i) > 0 && (
                <b className="wt-tabs__badge" aria-hidden>
                  {badge(i) > 99 ? '99+' : badge(i)}
                </b>
              )}
            </Link>
          ))}
        </nav>
      </div>

      <ChangePasswordModal open={pw} onClose={() => setPw(false)} />
    </WaiterStatsContext.Provider>
  );
}
