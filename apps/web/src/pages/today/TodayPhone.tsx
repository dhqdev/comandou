import {
  Ban,
  Bell,
  Check,
  ChevronDown,
  ChevronRight,
  Moon,
  ReceiptText,
  Search,
  Sun,
  Timer,
  TrendingDown,
  TrendingUp,
  Wallet,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { useAuth, useCan, useModuleOn } from '../../app/auth';
import { Button, NeedsYou, RowChip, Sheet, type NeedItem } from '../../design-system';
import { useMedia } from '../../design-system/devices';
import { NewsBell } from '../../features/shell/NewsBell';
import { SeasonGreeting } from '../../features/seasons/season';
import {
  ageText,
  ageTone,
  channelText,
  CHANNEL_ICON,
  isLate,
  itemsText,
  minutesAgo,
  nextStep,
  onBoard,
  STAGES,
} from '../../features/orders/order-flow';
import { useTabReceipts, useTableCalls, answerCall } from '../../features/salon/TableCalls';
import { api } from '../../lib/api';
import { brl } from '../../lib/money';
import type { CashSession, Order, StoreSettings } from '../../lib/types';
import './today.css';

/** Abre a busca do topo (a mesma do Ctrl K), que mora no AppShell. */
export const OPEN_SEARCH_EVENT = 'cm:open-search';

const greet = (h: number) =>
  h < 5 ? 'Boa noite' : h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite';
const since = (iso: string) => {
  const m = minutesAgo(iso);
  return m < 1 ? 'agora' : `há ${m} min`;
};

interface Sales {
  totals: { orders: number; revenue: string; averageTicket: string };
}

/**
 * Hoje (redesenho de 30/11): no celular entra no lugar do quadro do PDV. Topo com a logo, a
 * saudação, Pesquisar e o sino; pílulas da loja e do caixa; a fila "Precisa de você" (do mais
 * urgente ao menos: aceitar, mesa chamando, Pix, cancelamento pedido, atraso), cada linha resolvida
 * com um botão de 44 px; vendas de hoje e os pedidos por etapa (tocar leva a Pedidos na etapa).
 *
 * Os dados e os sons continuam no PdvPage (quem passa tudo para cá): só o desenho muda.
 */
export function TodayPhone({
  orders,
  store,
  busyId,
  onAccept,
  onOpenOrder,
  onOpenPix,
  onOpenTab,
  onPatchStore,
  tablet,
  onStep,
  onReject,
}: {
  /** Tablet: duas colunas (o que precisa de você e o quadro de pedidos). */
  tablet?: boolean;
  /** Próximo passo do cartão do quadro (tablet). */
  onStep?(o: Order): void;
  onReject?(o: Order): void;
  orders: Order[] | null;
  store: StoreSettings | null;
  busyId: string | null;
  onAccept(o: Order): void;
  onOpenOrder(o: Order): void;
  onOpenPix(o: Order): void;
  onOpenTab(tabId: string): void;
  onPatchStore(patch: Partial<StoreSettings>): void;
}) {
  const { me } = useAuth();
  const navigate = useNavigate();
  const canTables = useCan('tables:operate');
  const canPay = useCan('payments:create');
  // Relatórios fora da assinatura: o cartão de vendas some (a API recusa a rota).
  const reportsOn = useModuleOn('reports');
  const canReports = useCan('reports:read') && reportsOn;
  const canCash = useCan('cash:operate');
  const canManage = useCan('orders:manage');
  const calls = useTableCalls(canTables, false);
  const receipts = useTabReceipts(canPay, false);
  const [storeSheet, setStoreSheet] = useState(false);
  // iPad em pé: o quadro desce e "Precisa de você" mostra só os 3 mais urgentes.
  const portrait = useMedia('(max-width: 1000px)');
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  // Caixa aberto (pílula do topo).
  const [cash, setCash] = useState<CashSession[] | null>(null);
  useEffect(() => {
    if (!canCash) return;
    api<CashSession[]>('/cash/sessions?status=open')
      .then(setCash)
      .catch(() => setCash([]));
  }, [canCash]);

  // Vendas de hoje e a mesma hora da semana passada (para comparar).
  const [sales, setSales] = useState<{ today: Sales; before: Sales | null } | null>(null);
  const orderCount = orders?.length ?? 0;
  useEffect(() => {
    if (!canReports) return;
    // A API pede data com hora (ISO): hoje desde a meia-noite até agora, contra o mesmo trecho
    // da semana passada. Com só a data ("2026-12-01") ela recusava e o cartão ficava em "—".
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const end = new Date();
    const week = 7 * 86_400_000;
    const q = (a: Date, b: Date) =>
      `/reports/sales?from=${encodeURIComponent(a.toISOString())}&to=${encodeURIComponent(b.toISOString())}`;
    Promise.all([
      api<Sales>(q(start, end)),
      api<Sales>(q(new Date(start.getTime() - week), new Date(end.getTime() - week))).catch(
        () => null,
      ),
    ])
      .then(([today, before]) => setSales({ today, before }))
      .catch(() => setSales(null));
  }, [canReports, orderCount]);

  const list = useMemo(() => (orders ?? []).filter(onBoard), [orders]);
  const needs = useMemo<NeedItem[]>(() => {
    const all = orders ?? [];
    const out: NeedItem[] = [];
    for (const o of all.filter((x) => x.status === 'awaiting'))
      out.push({
        key: `new-${o.id}`,
        icon: CHANNEL_ICON[o.channel],
        tone: 'neutral',
        title: `Novo pedido #${o.number}`,
        sub: [channelText(o), o.customerName, since(o.createdAt)].filter(Boolean).join(' · '),
        action: (
          <Button
            variant="secondary"
            className="today__accept"
            icon={<Check size={18} />}
            loading={busyId === o.id}
            onClick={() => onAccept(o)}
          >
            Aceitar
          </Button>
        ),
      });
    for (const c of calls.items)
      out.push({
        key: `call-${c.id}`,
        icon: <Bell />,
        tone: 'warning',
        title: `Mesa ${c.tableLabel} ${c.kind === 'bill' ? 'pediu a conta' : 'está chamando'}`,
        sub: `${c.kind === 'bill' ? 'Quer fechar a conta' : 'Chamou o garçom'} · ${since(c.createdAt)}`,
        action: (
          <Button
            variant="secondary"
            onClick={() => {
              void answerCall(c.id).finally(() => void calls.reload());
              if (c.tabId) onOpenTab(c.tabId);
            }}
          >
            Atender
          </Button>
        ),
      });
    for (const r of receipts.items)
      out.push({
        key: `rcpt-${r.id}`,
        icon: <ReceiptText />,
        tone: 'success',
        title: `${r.tableLabel ? `Mesa ${r.tableLabel}` : `Comanda ${r.tabNumber}`} mandou o Pix`,
        sub: `${brl(r.amount)} · comprovante para conferir`,
        action: (
          <Button variant="secondary" onClick={() => onOpenTab(r.tabId)}>
            Conferir
          </Button>
        ),
      });
    for (const o of all.filter((x) => x.pixStatus === 'submitted' && x.pixReceipt))
      out.push({
        key: `pix-${o.id}`,
        icon: <ReceiptText />,
        tone: 'success',
        title: `#${o.number} mandou o Pix`,
        sub: `${brl(o.total)} · comprovante para conferir`,
        action: (
          <Button variant="secondary" onClick={() => onOpenPix(o)}>
            Conferir
          </Button>
        ),
      });
    for (const o of all.filter((x) => x.status === 'cancel_requested'))
      out.push({
        key: `cancel-${o.id}`,
        icon: <Ban />,
        tone: 'danger',
        title: `#${o.number} quer cancelar`,
        sub: 'Cliente pediu pelo cardápio',
        action: (
          <Button variant="secondary" onClick={() => onOpenOrder(o)}>
            Ver
          </Button>
        ),
      });
    for (const o of all.filter((x) => isLate(x, now)))
      out.push({
        key: `late-${o.id}`,
        icon: <Timer />,
        tone: 'danger',
        title: `#${o.number} está atrasado`,
        sub: `${channelText(o)} · ${ageText(minutesAgo(o.acceptedAt ?? o.createdAt, now))} em preparo`,
        action: (
          <Button variant="secondary" onClick={() => onOpenOrder(o)}>
            Ver
          </Button>
        ),
      });
    return out;
  }, [orders, calls, receipts, busyId, now, onAccept, onOpenOrder, onOpenPix, onOpenTab]);

  const hello = me?.user.name?.split(' ')[0];
  const date = new Date(now).toLocaleDateString('pt-BR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });
  const open = store?.isOpen ?? false;
  const session = cash?.[0];
  const revenue = sales ? Number(sales.today.totals.revenue) : null;
  const before = sales?.before ? Number(sales.before.totals.revenue) : null;
  const diff = revenue !== null && before ? Math.round(((revenue - before) / before) * 100) : null;
  const weekday = new Date(now - 7 * 86_400_000).toLocaleDateString('pt-BR', { weekday: 'short' });
  const dispatched = list.filter((o) => o.status === 'dispatched').length;
  const salesBlock = canReports ? (
    <section className="today__block" aria-label="Vendas de hoje">
      <h2 className="today__h">Vendas de hoje</h2>
      <div className="today__sales">
        <div className="today__sold">
          <span className="today__muted">Vendido até agora</span>
          <div className="today__sold-row">
            <strong className="today__big cm-money">
              {revenue === null ? '—' : brl(sales!.today.totals.revenue)}
            </strong>
            {diff !== null && (
              <span className="today__trend" data-down={diff < 0 || undefined}>
                {diff < 0 ? <TrendingDown size={16} /> : <TrendingUp size={16} />}
                {Math.abs(diff)}% vs. {weekday.replace('.', '')} passada
              </span>
            )}
          </div>
        </div>
        <div className="today__nums">
          <span>
            <b>{sales ? sales.today.totals.orders : '—'}</b> pedidos
          </span>
          <span>
            <b className="cm-money">{sales ? brl(sales.today.totals.averageTicket) : '—'}</b> ticket
            médio
          </span>
          <span>
            <b>{list.length}</b> em andamento
          </span>
        </div>
      </div>
    </section>
  ) : null;
  const storeSheetEl = (
    <Sheet
      open={storeSheet}
      title="Loja online"
      subtitle={open ? 'Recebendo pedidos pelo cardápio' : 'O cardápio não recebe pedidos agora'}
      size="sm"
      onClose={() => setStoreSheet(false)}
    >
      <div className="today__store">
        <button
          type="button"
          className="today__opt"
          aria-pressed={open}
          disabled={!canManage}
          onClick={() => {
            onPatchStore({ isOpen: true });
            setStoreSheet(false);
          }}
        >
          <Sun size={20} aria-hidden />
          <span>
            <b>Aberta</b>
            <small>Recebe pedidos pelo cardápio</small>
          </span>
        </button>
        <button
          type="button"
          className="today__opt"
          aria-pressed={!open}
          disabled={!canManage}
          onClick={() => {
            onPatchStore({ isOpen: false });
            setStoreSheet(false);
          }}
        >
          <Moon size={20} aria-hidden />
          <span>
            <b>Fechada</b>
            <small>O cardápio avisa que a loja está fechada</small>
          </span>
        </button>
        {store && (
          <label className="switch today__auto">
            <span className="today__auto-text">
              <b>Aceitar sozinho</b>
              <small>Pedido do cardápio vai direto para a produção</small>
            </span>
            <input
              type="checkbox"
              checked={store.autoAccept}
              disabled={!canManage}
              onChange={(e) => onPatchStore({ autoAccept: e.target.checked })}
            />
            <span className="switch__track" aria-hidden />
          </label>
        )}
        {!canManage && <p className="today__muted">Só o gerente muda a loja.</p>}
      </div>
    </Sheet>
  );

  if (tablet)
    return (
      <div className="today today--tab">
        <header className="today__ttop">
          <div className="today__hello">
            <h1 className="today__title">Hoje</h1>
            <p className="today__date">
              {date.replace(/^./, (c) => c.toUpperCase())}
              {session
                ? ` · ${session.registerName} aberto às ${new Date(session.openedAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`
                : ''}
            </p>
          </div>
          <button
            type="button"
            className="today__find"
            onClick={() => window.dispatchEvent(new Event(OPEN_SEARCH_EVENT))}
          >
            <Search size={22} aria-hidden /> Pesquisar
          </button>
          {store && (
            <button
              type="button"
              className="today__pill"
              aria-haspopup="dialog"
              onClick={() => setStoreSheet(true)}
            >
              <span className="today__dot" data-on={open || undefined} aria-hidden />
              {open ? 'Loja aberta' : 'Loja fechada'}
              <ChevronDown size={18} aria-hidden />
            </button>
          )}
          <span className="today__bell">
            <NewsBell />
          </span>
        </header>
        <div className="today__cols">
          <div className="today__left">
            <SeasonGreeting garland compact={portrait} />
            <NeedsYou items={needs} limit={portrait ? 3 : undefined} />
            {salesBlock}
          </div>
          <section className="today__board" aria-label="Pedidos agora">
            <header className="today__board-head">
              <h2 className="today__h">Pedidos agora</h2>
              {dispatched > 0 && (
                <span className="today__muted">
                  {dispatched} {dispatched === 1 ? 'saiu' : 'saíram'} para entrega
                </span>
              )}
              <button type="button" className="today__all" onClick={() => navigate('/pedidos')}>
                Ver todos
              </button>
            </header>
            {/* Colunas fixas (05/12): cada etapa é um painel da altura da tela com o título
                parado no topo e a própria rolagem; nada de "Mais N abaixo". */}
            <div className="today__lanes">
              {STAGES.filter((x) => x.key !== 'saiu').map((st) => {
                const lane = list
                  .filter((o) => st.statuses.includes(o.status))
                  .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
                const title = st.key === 'analise' ? 'Análise' : st.label;
                return (
                  <section
                    key={st.key}
                    className="today__lane"
                    aria-label={title}
                    data-stage={st.key}
                  >
                    <h3>
                      {title}{' '}
                      <span data-hot={(st.key === 'analise' && lane.length > 0) || undefined}>
                        {lane.length}
                      </span>
                    </h3>
                    <div className="today__lane-list">
                      {lane.length === 0 ? (
                        <p className="today__lane-empty">Nenhum pedido</p>
                      ) : (
                        lane.map((o, i) => (
                          <BoardCard
                            key={o.id}
                            order={o}
                            now={now}
                            primary={i === 0 && st.key === 'analise'}
                            busy={busyId === o.id}
                            onOpen={() => onOpenOrder(o)}
                            onStep={() => onStep?.(o)}
                            onReject={() => onReject?.(o)}
                          />
                        ))
                      )}
                    </div>
                  </section>
                );
              })}
            </div>
          </section>
        </div>
        {storeSheetEl}
      </div>
    );

  // Celular (01/12, pedido do David: "mais bonita, amigável e minimalista"): saudação sem a
  // logo, Loja e Caixa lado a lado (sem rolar de lado), "Precisa de você" com os 3 mais urgentes
  // e "Ver mais", os pedidos por etapa e as vendas num cartão simples.
  const dayText = date.replace('-feira', '').replace(/^./, (c) => c.toUpperCase());
  return (
    <div className="today today--phone">
      <header className="today__top">
        <div className="today__hello">
          <p className="today__date">{dayText}</p>
          <h1 className="today__title">
            {hello ? `${greet(new Date(now).getHours())}, ${hello}` : 'Hoje'}
          </h1>
        </div>
        <button
          type="button"
          className="today__icon"
          aria-label="Pesquisar"
          onClick={() => window.dispatchEvent(new Event(OPEN_SEARCH_EVENT))}
        >
          <Search size={22} />
        </button>
        <span className="today__bell">
          <NewsBell />
        </span>
      </header>

      {/* Época do ano (liberada no Super Admin): varal, desenho e quantos dias faltam. */}
      <SeasonGreeting garland />

      {(store || (canCash && cash)) && (
        <div className="today__status">
          {store && (
            <button
              type="button"
              className="today__chip"
              aria-haspopup="dialog"
              onClick={() => setStoreSheet(true)}
            >
              <span className="today__dot" data-on={open || undefined} aria-hidden />
              <span className="today__chip-text">{open ? 'Loja aberta' : 'Loja fechada'}</span>
              <ChevronDown size={16} aria-hidden />
            </button>
          )}
          {canCash && cash && (
            <button
              type="button"
              className="today__chip"
              title={session ? `${session.registerName} aberto` : undefined}
              onClick={() => navigate('/caixa')}
            >
              <Wallet size={17} aria-hidden />
              <span className="today__chip-text">{session ? 'Caixa aberto' : 'Caixa fechado'}</span>
              <ChevronRight size={16} aria-hidden />
            </button>
          )}
        </div>
      )}

      <NeedsYou items={needs} limit={3} />

      <section className="today__block" aria-label="Pedidos agora">
        <header className="today__row">
          <h2 className="today__h">Pedidos agora</h2>
          <button type="button" className="today__link" onClick={() => navigate('/pedidos')}>
            Ver todos <ChevronRight size={16} aria-hidden />
          </button>
        </header>
        <div className="today__stages">
          {STAGES.map((st) => {
            const n = list.filter((o) => st.statuses.includes(o.status)).length;
            return (
              <button
                key={st.key}
                type="button"
                className="today__stage"
                data-hot={(st.key === 'analise' && n > 0) || undefined}
                data-zero={n === 0 || undefined}
                onClick={() => navigate(`/pedidos?etapa=${st.key}`)}
              >
                <b>{n}</b>
                <span>{st.label}</span>
              </button>
            );
          })}
        </div>
      </section>

      {canReports && (
        <section className="today__block" aria-label="Vendas de hoje">
          <h2 className="today__h">Vendas de hoje</h2>
          <div className="today__card">
            <div className="today__sold-row">
              <strong className="today__big cm-money">
                {revenue === null ? '—' : brl(sales!.today.totals.revenue)}
              </strong>
              {diff !== null && (
                <span className="today__trend" data-down={diff < 0 || undefined}>
                  {diff < 0 ? <TrendingDown size={15} /> : <TrendingUp size={15} />}
                  {Math.abs(diff)}% vs. {weekday.replace('.', '')} passada
                </span>
              )}
            </div>
            <p className="today__line">
              <b>{sales ? sales.today.totals.orders : '—'}</b> pedidos · ticket médio{' '}
              <b className="cm-money">{sales ? brl(sales.today.totals.averageTicket) : '—'}</b>
            </p>
          </div>
        </section>
      )}

      {storeSheetEl}
    </div>
  );
}

/** Cartão do quadro do tablet: número, canal, quem, valor e tempo; o próximo passo em botão de
 * 48 px com nome (o mais antigo da Análise leva o laranja). Tocar no cartão abre o pedido. */
function BoardCard({
  order: o,
  now,
  primary,
  busy,
  onOpen,
  onStep,
  onReject,
}: {
  order: Order;
  now: number;
  primary: boolean;
  busy: boolean;
  onOpen(): void;
  onStep(): void;
  onReject(): void;
}) {
  const s = nextStep(o);
  const min = minutesAgo(o.acceptedAt ?? o.createdAt, now);
  const late = isLate(o, now);
  const who = o.customerName ?? (o.tabNumber ? `Comanda ${o.tabNumber}` : null);
  return (
    <article className="today__card" data-late={late || undefined}>
      <button
        type="button"
        className="today__card-open"
        onClick={onOpen}
        aria-label={`Abrir pedido ${o.number}`}
      />
      <p className="today__card-t">
        <b>#{o.number}</b> · {channelText(o)}
      </p>
      <p className="today__card-s">{[who, itemsText(o)].filter(Boolean).join(' · ')}</p>
      <p className="today__card-v">
        <b className="cm-money">{brl(o.total)}</b>
        <RowChip tone={o.status === 'ready' ? 'success' : ageTone(min)}>
          {o.status === 'ready' ? `há ${ageText(minutesAgo(o.createdAt, now))}` : ageText(min)}
        </RowChip>
      </p>
      {s && (
        <div className="today__card-acts">
          {o.status === 'awaiting' && (
            <Button
              variant="secondary"
              className="today__reject"
              aria-label="Recusar"
              icon={<X size={20} />}
              onClick={onReject}
            />
          )}
          <Button
            variant={primary ? 'primary' : 'secondary'}
            icon={s.icon}
            loading={busy}
            onClick={onStep}
          >
            {s.label === 'Saiu' ? 'Saiu com…' : s.label}
          </Button>
        </div>
      )}
    </article>
  );
}
