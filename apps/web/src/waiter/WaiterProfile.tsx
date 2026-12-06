import { isPinOnlyEmail, waiterLevel, type Role } from '@comandou/shared';
import {
  CalendarDays,
  ChevronRight,
  KeyRound,
  LogOut,
  MessagesSquare,
  Moon,
  Wallet,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { Alert, Skeleton, ThemeToggle } from '../design-system';
import { useAuth } from '../app/auth';
import { openTeamChat, useChatUnread } from '../features/chat/TeamChat';
import {
  dayLabel,
  PayBreakdown,
  PayoutList,
  RoleAvatar,
  type StaffDraft,
  type StaffPayout,
} from '../features/staff/staff-pay';
import { api } from '../lib/api';
import { brl } from '../lib/money';
import { useLiveData } from '../lib/realtime';
import { Seal, useWaiterStats, WaiterHead } from './common';

interface Profile {
  name: string;
  role: Role;
  roleLabel: string;
  since: string;
  pending: StaffDraft | null;
  month: { from: string; to: string; days: number; orders: number; sales: string; service: string };
  allTime: { orders: number; sales: string; received: string; scheduled: string };
  workdays: { day: string; first: string; last: string }[];
  payouts: StaffPayout[];
}

const hour = (iso: string) =>
  new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

/**
 * Perfil › Meus ganhos: quanto vai receber desde o último pagamento (salário, diárias, comissão
 * e taxa de serviço, pela regra que o restaurante cadastrou), os números do mês, os dias
 * trabalhados e os pagamentos já recebidos.
 */
export function WaiterEarnings() {
  const { me } = useAuth();
  const [p, setP] = useState<Profile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    api<Profile>('/staff-pay/me').then(
      (r) => (setP(r), setError(null)),
      (e: Error) => setError(e.message),
    );
  }, []);
  useEffect(load, [load]);
  useLiveData(['team', 'finance'], load, ['order.changed']);

  if (error && !p)
    return (
      <div className="wt-page">
        <WaiterHead title="Meus ganhos" back="/garcom/perfil" />
        <Alert tone="danger">{error}</Alert>
      </div>
    );
  if (!p) return <Skeleton variant="cards" />;
  const d = p.pending;

  return (
    <div className="wt-page wt-profile">
      <WaiterHead title="Meus ganhos" sub={me?.tenant.name} back="/garcom/perfil" />

      <section className="wt-profile__money" aria-label="Quanto vou receber">
        <span className="wt-profile__label">Vou receber</span>
        <strong className="wt-profile__big">{brl(d && Number(d.gross) > 0 ? d.gross : '0')}</strong>
        {d && (
          <span className="cm-hint">
            {d.from > d.to
              ? 'Tudo pago até hoje.'
              : `De ${dayLabel(d.from)} até hoje${d.paidUntil ? `, desde o último pagamento` : ''}.`}
          </span>
        )}
        {d?.hasRule ? (
          <>
            <PayBreakdown d={d} total="Total até agora" />
            <p className="wt-profile__rule">
              <b>Como você ganha:</b> {d.ruleText}.
            </p>
          </>
        ) : (
          <p className="wt-profile__rule">
            O restaurante ainda não cadastrou como você ganha. Fale com o gerente: ele cadastra em
            Equipe › Pagamentos.
          </p>
        )}
      </section>

      <section className="wt-section">
        <h2 className="wt-section__title">Este mês</h2>
        <dl className="wt-profile__stats">
          <div>
            <dt>Dias trabalhados</dt>
            <dd>{p.month.days}</dd>
          </div>
          <div>
            <dt>Pedidos lançados</dt>
            <dd>{p.month.orders}</dd>
          </div>
          <div>
            <dt>Vendas</dt>
            <dd>{brl(p.month.sales)}</dd>
          </div>
          <div>
            <dt>Taxa de serviço</dt>
            <dd>{brl(p.month.service)}</dd>
          </div>
        </dl>
      </section>

      <section className="wt-section">
        <h2 className="wt-section__title">Desde que entrou</h2>
        <dl className="wt-profile__stats">
          <div>
            <dt>Pedidos</dt>
            <dd>{p.allTime.orders}</dd>
          </div>
          <div>
            <dt>Vendas</dt>
            <dd>{brl(p.allTime.sales)}</dd>
          </div>
          <div>
            <dt>Já recebi</dt>
            <dd>{brl(p.allTime.received)}</dd>
          </div>
          {Number(p.allTime.scheduled) > 0 && (
            <div>
              <dt>Agendado</dt>
              <dd>{brl(p.allTime.scheduled)}</dd>
            </div>
          )}
        </dl>
      </section>

      <section className="wt-section">
        <h2 className="wt-section__title">
          Pagamentos <span>{p.payouts.length || ''}</span>
        </h2>
        {p.payouts.length ? (
          <PayoutList items={p.payouts} />
        ) : (
          <p className="cm-hint">Nenhum pagamento lançado ainda.</p>
        )}
      </section>

      {p.workdays.length > 0 && (
        <section className="wt-section">
          <h2 className="wt-section__title">
            Dias trabalhados no mês <span>{p.workdays.length}</span>
          </h2>
          <ul className="wt-profile__days">
            {p.workdays.map((w) => (
              <li key={w.day}>
                <CalendarDays size={16} aria-hidden />
                <strong>{dayLabel(w.day)}</strong>
                <span className="cm-hint">
                  {hour(w.first)} às {hour(w.last)}
                </span>
              </li>
            ))}
          </ul>
          <p className="cm-hint">Conta como dia trabalhado o dia em que você entrou no app.</p>
        </section>
      )}
    </div>
  );
}

/**
 * Aba Perfil do garçom (06/12, pedido do David: Perfil e Conta juntos, com o Chat dentro): quem
 * ele é com o nível, as subáreas em cartões grandes (Chat da equipe, Meus ganhos e Desafios) e,
 * embaixo, a conta (tema, trocar senha e sair).
 */
export function WaiterProfile({ onPassword }: { onPassword(): void }) {
  const { me, logout } = useAuth();
  const navigate = useNavigate();
  const { stats } = useWaiterStats();
  const unread = useChatUnread();
  const [gross, setGross] = useState<string | null>(null);
  const load = useCallback(() => {
    api<Profile>('/staff-pay/me').then(
      (r) => setGross(r.pending && Number(r.pending.gross) > 0 ? r.pending.gross : '0'),
      () => undefined,
    );
  }, []);
  useEffect(load, [load]);
  useLiveData(['team', 'finance'], load, ['order.changed']);
  const level = waiterLevel(stats?.totalOrders ?? 0);
  // Garçom cadastrado só com PIN não tem senha para trocar (o PIN novo sai em Equipe).
  const hasPassword = !isPinOnlyEmail(me?.user.email);

  return (
    <div className="wt-page wt-me">
      <WaiterHead title="Perfil" sub={me?.tenant.name} />

      <section className="wt-me__who" aria-label="Quem sou">
        <RoleAvatar role={(me?.user.role ?? 'waiter') as Role} size={64} />
        <div className="wt-me__name">
          <h2>{me?.user.name}</h2>
          <p>{me?.user.roleLabel}</p>
        </div>
      </section>

      <div className="wt-hub wt-hub--me">
        <button
          type="button"

          className="wt-hub__card"
          onClick={() => openTeamChat()}
          aria-label={unread > 0 ? `Chat da equipe, ${unread} não lidas` : 'Chat da equipe'}
        >
          <span className="wt-hub__icon" aria-hidden>
            <MessagesSquare />
            {unread > 0 && <b className="wt-hub__badge">{unread > 99 ? '99+' : unread}</b>}
          </span>
          <span className="wt-hub__text">
            <strong>Chat da equipe</strong>
            <span className="wt-hub__lines">
              <span>
                {unread > 0
                  ? `${unread} ${unread === 1 ? 'mensagem nova' : 'mensagens novas'}`
                  : 'Conversas com a cozinha, o caixa e o gerente'}
              </span>
            </span>
          </span>
          <ChevronRight className="wt-hub__go" size={24} aria-hidden />
        </button>
        <button
          type="button"

          className="wt-hub__card"
          onClick={() => navigate('/garcom/perfil/ganhos')}
        >
          <span className="wt-hub__icon" aria-hidden>
            <Wallet />
          </span>
          <span className="wt-hub__text">
            <strong>Meus ganhos</strong>
            <span className="wt-hub__lines">
              <span>
                Vou receber <b className="wt-hub__money">{gross === null ? '…' : brl(gross)}</b>
              </span>
            </span>
          </span>
          <ChevronRight className="wt-hub__go" size={24} aria-hidden />
        </button>
        <button
          type="button"

          className="wt-hub__card"
          aria-label={`Desafios: nível ${level.seal.name}, ${stats?.totalOrders ?? 0} pedidos`}
          onClick={() => navigate('/garcom/desafios')}
        >
          <span className="wt-hub__icon wt-hub__icon--seal" aria-hidden>
            <Seal seal={level.seal} earned size={40} />
          </span>
          <span className="wt-hub__text">
            <strong>Desafios</strong>
            <span className="wt-hub__lines">
              <span>
                Nível {level.seal.name} · {stats?.totalOrders ?? 0} pedidos
              </span>
            </span>
          </span>
          <ChevronRight className="wt-hub__go" size={24} aria-hidden />
        </button>
      </div>

      <section className="wt-section" aria-label="Conta">
        <h2 className="wt-section__title">Conta</h2>
        <div className="wt-me__rows">
          <div className="wt-me__row">
            <Moon aria-hidden />
            <span>Tema</span>
            <ThemeToggle />
          </div>
          {hasPassword && (
            <button type="button" className="wt-me__row" onClick={onPassword}>
              <KeyRound aria-hidden />
              <span>Trocar senha</span>
              <ChevronRight size={20} aria-hidden />
            </button>
          )}
          <button
            type="button"
            className="wt-me__row"
            data-tone="danger"
            onClick={() => void logout()}
          >
            <LogOut aria-hidden />
            <span>Sair</span>
          </button>
        </div>
      </section>
    </div>
  );
}
