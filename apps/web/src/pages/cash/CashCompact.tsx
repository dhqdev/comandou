import { fromCents, toCents } from '@comandou/shared';
import { ArrowDownCircle, ArrowUpCircle, ChevronRight, Lock } from 'lucide-react';
import { Button } from '../../design-system';
import { brl } from '../../lib/money';
import type { CashSession, CashTimeline, CashTimelineEvent } from '../../lib/types';
import './cash-compact.css';

/** Formas na ordem fixa das cores de série (--cm-series-1..4). */
const SERIES = [
  { key: 'pix', label: 'Pix' },
  { key: 'credit', label: 'Crédito' },
  { key: 'debit', label: 'Débito' },
  { key: 'cash', label: 'Dinheiro' },
] as const;

const hhmm = (iso: string) => {
  const d = new Date(iso);
  const time = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  // Sessão de outro dia (aberta pelo histórico): a data vem junto.
  return d.toDateString() === new Date().toDateString()
    ? time
    : `${d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })} ${time}`;
};
const sum = (e: CashTimelineEvent) =>
  Object.values(e.amounts).reduce((t, v) => t + toCents(v ?? '0'), 0);
const KIND: Record<CashTimelineEvent['kind'], string> = {
  opening: 'Abertura',
  sale: 'Venda',
  supply: 'Suprimento',
  withdrawal: 'Sangria',
  refund: 'Estorno',
};

/**
 * Caixa no celular e no tablet (redesenho de 30/11): o que importa no turno vem primeiro (quanto
 * tem na gaveta e de onde veio), o vendido com a barra das formas e os últimos movimentos.
 * Sangria, Suprimento e Fechar caixa ficam na doca de baixo (celular) ou em botões grandes à
 * esquerda (tablet, com os movimentos em lista à direita). Fechar abre a conferência de sempre.
 */
export function CashCompact({
  session,
  timeline,
  tablet,
  canOperate,
  canClose,
  onSupply,
  onWithdraw,
  onClose,
  onAll,
  onOpenOrder,
}: {
  session: CashSession;
  timeline: CashTimeline;
  tablet: boolean;
  canOperate: boolean;
  canClose: boolean;
  onSupply(): void;
  onWithdraw(): void;
  onClose(): void;
  /** Ver todos os movimentos (a linha do tempo completa). */
  onAll(): void;
  /** Tocar numa venda abre o pedido (imprimir, NFC-e…), como a referência na tabela do notebook. */
  onOpenOrder?: (id: string) => void;
}) {
  const t = timeline.totals;
  const sales = timeline.events.filter((e) => e.kind === 'sale' || e.kind === 'refund');
  const by = Object.fromEntries(
    SERIES.map((s) => [
      s.key,
      sales.reduce(
        (n, e) => n + toCents(e.amounts[s.key] ?? '0') * (e.kind === 'refund' ? -1 : 1),
        0,
      ),
    ]),
  ) as Record<(typeof SERIES)[number]['key'], number>;
  const barTotal = SERIES.reduce((n, s) => n + Math.max(0, by[s.key]), 0);
  const events = [...timeline.events].sort((a, b) => b.at.localeCompare(a.at));
  const list = tablet ? events : events.slice(0, 4);
  const open = session.status === 'open';

  const actions = open && (canOperate || canClose) && (
    <div className="ccx__acts" data-dock={!tablet || undefined}>
      {canOperate && (
        <>
          <Button
            variant="secondary"
            size="lg"
            icon={<ArrowUpCircle size={18} />}
            onClick={onWithdraw}
          >
            Sangria
          </Button>
          <Button
            variant="secondary"
            size="lg"
            icon={<ArrowDownCircle size={18} />}
            onClick={onSupply}
          >
            Suprimento
          </Button>
        </>
      )}
      {canClose && (
        <Button size="lg" icon={<Lock size={18} />} onClick={onClose}>
          Fechar caixa
        </Button>
      )}
    </div>
  );

  const moves = (
    <section className="ccx__block" aria-label="Movimentos do turno">
      <header className="ccx__h">
        <h2>{tablet ? 'Movimentos do turno' : 'Últimos movimentos'}</h2>
        {!tablet && events.length > list.length && (
          <button type="button" className="ccx__all" onClick={onAll}>
            Ver todos
          </button>
        )}
      </header>
      <CashMoves events={list} onOpenOrder={onOpenOrder} />
    </section>
  );

  return (
    <div className="ccx" data-tablet={tablet || undefined}>
      <div className="ccx__left">
        <section className="ccx__card" aria-label="Gaveta">
          <span className="ccx__muted">Na gaveta agora</span>
          <strong className="ccx__big cm-money">{brl(session.expected.cash)}</strong>
          <dl className="ccx__rows">
            <div>
              <dt>Fundo de troco</dt>
              <dd className="cm-money">{brl(session.openingAmount)}</dd>
            </div>
            <div>
              <dt>Vendas em dinheiro</dt>
              <dd className="cm-money">{brl(fromCents(by.cash))}</dd>
            </div>
            <div>
              <dt>Suprimentos</dt>
              <dd className="cm-money">{brl(t.supplies)}</dd>
            </div>
            <div>
              <dt>Sangrias</dt>
              <dd className="cm-money">
                {toCents(t.withdrawals) > 0 ? '−' : ''}
                {brl(t.withdrawals)}
              </dd>
            </div>
          </dl>
        </section>

        <section className="ccx__block" aria-label="Vendido no turno">
          <h2 className="ccx__h">Vendido no turno</h2>
          <div className="ccx__card">
            <strong className="ccx__mid cm-money">{brl(t.sold)}</strong>
            {barTotal > 0 && (
              <div className="ccx__bar" aria-hidden>
                {SERIES.map(
                  (s, i) =>
                    by[s.key] > 0 && (
                      <span
                        key={s.key}
                        style={{ flexGrow: by[s.key], background: `var(--cm-series-${i + 1})` }}
                      />
                    ),
                )}
              </div>
            )}
            <ul className="ccx__legend">
              {SERIES.map((s, i) => (
                <li key={s.key}>
                  <i style={{ background: `var(--cm-series-${i + 1})` }} aria-hidden />
                  <span>{s.label}</span>
                  <b className="cm-money">{brl(fromCents(Math.max(0, by[s.key])))}</b>
                </li>
              ))}
            </ul>
          </div>
        </section>
        {tablet && actions}
        {!tablet && moves}
      </div>
      {tablet && <div className="ccx__right">{moves}</div>}
      {!tablet && actions}
    </div>
  );
}

/**
 * Movimentos do caixa em lista (celular e tablet): o que a tabela do notebook mostra, em linhas
 * de 64 px. Venda e estorno abrem o pedido; com vários caixas, o nome do terminal vem na linha.
 */
export function CashMoves({
  events,
  onOpenOrder,
  showRegister,
}: {
  events: CashTimelineEvent[];
  onOpenOrder?: (id: string) => void;
  showRegister?: boolean;
}) {
  return (
    <ul className="ccx__moves">
      {events.map((e) => {
        const v = sum(e);
        const out = e.kind === 'withdrawal' || e.kind === 'refund';
        const body = (
          <>
            <span className="ccx__mv">
              <b>
                {KIND[e.kind]}
                {e.orderNumber ? ` #${e.orderNumber}` : ''}
              </b>
              <span>
                {[
                  hhmm(e.at),
                  showRegister ? e.registerName : null,
                  e.createdByName,
                  e.note,
                  e.fiscal ? `NFC-e ${FISCAL[e.fiscal.status] ?? e.fiscal.status}` : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            </span>
            <span className="ccx__val cm-money" data-out={out || undefined}>
              {out ? '−' : ''}
              {brl(fromCents(Math.abs(v)))}
            </span>
          </>
        );
        return (
          <li key={e.id}>
            {e.orderId && onOpenOrder ? (
              <button
                type="button"
                className="ccx__open"
                aria-label={`Abrir o pedido ${e.orderNumber ?? ''}`.trim()}
                onClick={() => onOpenOrder(e.orderId!)}
              >
                {body}
                <ChevronRight size={18} className="ccx__chev" aria-hidden />
              </button>
            ) : (
              body
            )}
          </li>
        );
      })}
      {events.length === 0 && <li className="ccx__none">Nenhum movimento ainda</li>}
    </ul>
  );
}

const FISCAL: Record<string, string> = {
  draft: 'em rascunho',
  pending: 'enviando',
  processing: 'enviando',
  authorized: 'autorizada',
  rejected: 'rejeitada',
  error: 'com erro',
  cancelling: 'cancelando',
  cancelled: 'cancelada',
  discarded: 'descartada',
};
