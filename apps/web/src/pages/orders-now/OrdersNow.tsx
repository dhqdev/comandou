import { History, Search } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { useCan } from '../../app/auth';
import {
  Button,
  ListRow,
  RowChip,
  Segmented,
  Skeleton,
  SplitView,
  TABLET_MQ,
  useMedia,
  useToast,
} from '../../design-system';
import { OrderDetailModal } from '../../features/orders/OrderDetailModal';
import {
  ageText,
  ageTone,
  CHANNEL_ICON,
  channelText,
  isStage,
  itemsText,
  minutesAgo,
  nextStep,
  onBoard,
  STAGES,
  type StageKey,
} from '../../features/orders/order-flow';
import { OPEN_SEARCH_EVENT } from '../today/TodayPhone';
import { api } from '../../lib/api';
import { brl } from '../../lib/money';
import { useDebounced, useRealtime } from '../../lib/realtime';
import type { Order } from '../../lib/types';
import { OrderPanel, OrderSheet } from './OrderSheet';
import { useLinkParam } from '../../lib/deep-link';
import './orders-now.css';

const EMPTY: Record<StageKey, string> = {
  analise: 'Nenhum pedido esperando aceite',
  producao: 'Nada na cozinha agora',
  prontos: 'Nenhum pedido pronto esperando',
  saiu: 'Nenhuma entrega na rua',
};

const SUMMARY: Record<StageKey, (n: number) => string> = {
  analise: (n) => `${n} ${n === 1 ? 'esperando aceite' : 'esperando aceite'}`,
  producao: (n) => `${n} em produção`,
  prontos: (n) => `${n} ${n === 1 ? 'pronto' : 'prontos'}`,
  saiu: (n) => `${n} na rua`,
};

/**
 * Pedidos de agora no celular (redesenho de 30/11): as quatro etapas num seletor que cabe na
 * largura, com o número de cada uma (Análise fica laranja com pedido esperando), uma frase de
 * resumo e um pedido por linha com o próximo passo escrito (44 px). Tocar na linha abre a folha do
 * pedido; o botão faz o passo sem abrir. A lista completa do dia (com filtros e busca) fica no
 * botão do topo.
 */
export function OrdersNow({ onHistory }: { onHistory(): void }) {
  const toast = useToast();
  const navigate = useNavigate();
  const canWrite = useCan('orders:write');
  const [params, setParams] = useSearchParams();
  const [orders, setOrders] = useState<Order[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [sheet, setSheet] = useState<string | null>(null);
  const [full, setFull] = useState<{ id: string; step?: 'dispatch' | 'reject' } | null>(null);
  const [now, setNow] = useState(Date.now());
  // Tablet largo: o pedido abre no painel ao lado da lista (sem cobrir a lista). Estreito (em pé),
  // a lista ocupa a largura e o pedido abre na folha, como no celular.
  const tablet = useMedia(TABLET_MQ);
  const wide = useMedia('(min-width: 861px)');
  const split = tablet && wide;
  const [sel, setSel] = useState<string | null>(null);
  // Link direto (busca do topo, outras telas): "/pedidos?abrir=<id>" abre o pedido inteiro.
  useLinkParam('abrir', (id) => setFull({ id }));

  const load = useCallback(async () => {
    try {
      setOrders(await api<Order[]>('/orders?active=true&limit=300'));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  const reload = useDebounced(() => void load());
  useEffect(() => {
    void load();
    const id = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, [load]);
  useRealtime(
    (e) => {
      if (
        e.type === 'order.changed' ||
        e.type === 'kitchen.changed' ||
        e.type === 'delivery.changed'
      )
        reload();
    },
    () => void load(),
  );

  const list = useMemo(() => (orders ?? []).filter(onBoard), [orders]);
  const count = (k: StageKey) =>
    list.filter((o) => STAGES.find((s) => s.key === k)!.statuses.includes(o.status)).length;
  const asked = params.get('etapa');
  // Sem etapa no endereço: a primeira que tem pedido (Análise primeiro).
  const stage: StageKey = isStage(asked)
    ? asked
    : (STAGES.find((s) => count(s.key) > 0)?.key ?? 'producao');
  const rows = list
    .filter((o) => STAGES.find((s) => s.key === stage)!.statuses.includes(o.status))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const picked = split ? (rows.find((o) => o.id === sel) ?? rows[0] ?? null) : null;
  const oldest = rows[0] ? minutesAgo(rows[0].acceptedAt ?? rows[0].createdAt, now) : 0;

  async function step(o: Order) {
    const s = nextStep(o);
    if (!s) return;
    if (s.kind === 'dispatch') return setFull({ id: o.id, step: 'dispatch' });
    if (s.kind === 'open') return setFull({ id: o.id });
    setBusy(o.id);
    // Aceitou (ou avançou) o aberto no painel: o próximo da fila abre sozinho.
    const at = rows.findIndex((x) => x.id === o.id);
    const after = rows[at + 1] ?? rows[at - 1] ?? null;
    try {
      if (s.kind === 'serve') await api(`/orders/${o.id}/served`, { method: 'POST' });
      else
        await api(`/orders/${o.id}/status`, {
          method: 'POST',
          json: { to: s.to, expectedVersion: o.version },
        });
      if (s.kind === 'status' && s.to === 'new') toast(`#${o.number} aceito`, 'success');
      else if (s.kind === 'status' && s.to === 'ready') toast(`#${o.number} pronto`, 'success');
      else toast(`#${o.number} entregue`, 'success');
      if (split && picked?.id === o.id) setSel(after?.id ?? null);
    } catch (e) {
      toast((e as Error).message, 'danger');
    } finally {
      setBusy(null);
      void load();
    }
  }

  const sheetOrder = orders?.find((o) => o.id === sheet) ?? null;

  const head = (
    <>
      <header className="onow__top">
        <h1 className="onow__title">Pedidos</h1>
        <button
          type="button"
          className="onow__icon"
          aria-label="Pesquisar"
          onClick={() => window.dispatchEvent(new Event(OPEN_SEARCH_EVENT))}
        >
          <Search size={24} />
        </button>
        <button
          type="button"
          className="onow__icon"
          aria-label="Todos os pedidos do dia"
          title="Todos os pedidos do dia"
          onClick={onHistory}
        >
          <History size={24} />
        </button>
      </header>

      <Segmented
        label="Etapa"
        block
        size="lg"
        className="onow__stages"
        value={stage}
        onChange={(v) => {
          const next = new URLSearchParams(params);
          next.set('etapa', v);
          setParams(next, { replace: true });
        }}
        options={STAGES.map((s) => ({
          value: s.key,
          label: s.label,
          count: count(s.key),
        }))}
      />
    </>
  );
  const body =
    error && !orders ? (
      <p className="onow__empty">{error}</p>
    ) : !orders ? (
      <Skeleton variant="list" />
    ) : (
      <>
        <p className="onow__sum" aria-live="polite">
          {rows.length
            ? `${SUMMARY[stage](rows.length)} · o mais antigo há ${ageText(oldest)}`
            : EMPTY[stage]}
        </p>
        {rows.length > 0 && (
          <div className="onow__list">
            {rows.map((o) => {
              const s = nextStep(o);
              const min = minutesAgo(o.acceptedAt ?? o.createdAt, now);
              const who = o.customerName ?? (o.tabNumber ? `Comanda ${o.tabNumber}` : null);
              return (
                <ListRow
                  key={o.id}
                  icon={CHANNEL_ICON[o.channel]}
                  title={`#${o.number}`}
                  meta={channelText(o)}
                  sub={[who, itemsText(o)].filter(Boolean).join(' · ')}
                  value={brl(o.total)}
                  chip={<RowChip tone={ageTone(min)}>{ageText(min)}</RowChip>}
                  onOpen={() => (split ? setSel(o.id) : setSheet(o.id))}
                  selected={picked?.id === o.id}
                  action={
                    s && canWrite && picked?.id !== o.id ? (
                      <Button
                        variant="secondary"
                        icon={s.icon}
                        loading={busy === o.id}
                        onClick={() => void step(o)}
                      >
                        {s.label}
                      </Button>
                    ) : undefined
                  }
                />
              );
            })}
          </div>
        )}
        {split && rows.length > 0 && (
          <p className="onow__hint">
            O pedido aberto fica marcado. Aceitou, o próximo da fila abre sozinho no painel.
          </p>
        )}
      </>
    );
  const act = {
    onStep: (o: Order) => void step(o),
    onReject: (o: Order) => {
      setSheet(null);
      setFull({ id: o.id, step: 'reject' as const });
    },
    onMore: (o: Order) => {
      setSheet(null);
      setFull({ id: o.id });
    },
    onOpenTable: () => navigate('/mesas'),
  };

  return (
    <div className="onow" data-split={split || undefined}>
      {split ? (
        <SplitView
          className="onow__split"
          list={
            <div className="onow__col">
              {head}
              {body}
            </div>
          }
          panel={<OrderPanel order={picked} busy={!!picked && busy === picked.id} {...act} />}
        />
      ) : (
        <>
          {head}
          {body}
        </>
      )}

      <OrderSheet
        order={sheetOrder}
        busy={!!sheetOrder && busy === sheetOrder.id}
        onClose={() => setSheet(null)}
        {...act}
      />
      <OrderDetailModal
        orderId={full?.id ?? null}
        startWith={full?.step}
        onClose={() => {
          setFull(null);
          void load();
        }}
      />
    </div>
  );
}
