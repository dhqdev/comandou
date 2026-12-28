import { PAYMENT_METHODS, toCents, fromCents, type PaymentMethod } from '@comandou/shared';
import { ChevronDown, Printer, ReceiptText, Search, X } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { Badge, Button, EmptyState } from '../../design-system';
import { dateTime, time } from '../../features/ui/format';
import { brl } from '../../lib/money';
import type { CashTimeline, CashTimelineEvent, FiscalStatus } from '../../lib/types';
import { StatusBadge } from '../fiscal/common';
import './cash-review.css';

/**
 * Conferência do caixa no jeito do balcão (pedido do David, 03/12): como se chegou ao total
 * (fundo + vendas + parciais + suprimentos − sangrias), o total por forma de pagamento, quem
 * recebeu (cada pessoa vira filtro) e as contas fechadas com busca, filtros e ações.
 */

const METHOD_LABEL: Record<PaymentMethod, string> = {
  cash: 'Dinheiro',
  credit: 'Cartão de Crédito',
  debit: 'Cartão de Débito',
  pix: 'PIX',
  voucher: 'Vale-refeição',
  other: 'Outros',
};

type Kind = 'all' | 'table' | 'pickup' | 'delivery' | 'counter';
const KINDS: { value: Kind; label: string }[] = [
  { value: 'all', label: 'Todas' },
  { value: 'table', label: 'Mesa / comanda' },
  { value: 'pickup', label: 'Retirada' },
  { value: 'delivery', label: 'Delivery' },
  { value: 'counter', label: 'Balcão' },
];

const sumOf = (e: CashTimelineEvent) =>
  PAYMENT_METHODS.reduce((n, m) => n + toCents(e.amounts[m] ?? '0'), 0);
const methodsOf = (e: CashTimelineEvent) =>
  PAYMENT_METHODS.filter((m) => toCents(e.amounts[m] ?? '0') !== 0);
const isTable = (e: CashTimelineEvent) => e.channel === 'table' || e.tabNumber != null;
const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** "Mesa 12 · comanda 285", "Comanda 285" ou "Pedido #740". */
export function accountTitle(e: CashTimelineEvent) {
  if (e.tableLabel)
    return `Mesa ${e.tableLabel}${e.tabNumber != null ? ` · comanda ${e.tabNumber}` : ''}`;
  if (e.tabNumber != null) return `Comanda ${e.tabNumber}`;
  return e.orderNumber != null ? `Pedido #${e.orderNumber}` : 'Venda';
}
function kindBadge(e: CashTimelineEvent): string {
  if (e.kind === 'refund') return 'Estorno';
  if (e.tableLabel) return 'Mesa';
  if (e.tabNumber != null) return 'Comanda';
  if (e.channel === 'delivery') return 'Delivery';
  if (e.channel === 'pickup') return 'Retirada';
  if (e.channel === 'table') return 'Mesa';
  return 'Balcão';
}
const sameDay = (a: string, b: Date) => new Date(a).toDateString() === b.toDateString();

interface Person {
  id: string;
  name: string;
  terminals: string[];
  total: number;
  accounts: number;
  partials: number;
}

export function CashReview({
  timeline,
  showConference,
  canEmit,
  canPrint,
  busy,
  onEmit,
  onReprint,
  onReprintNfce,
  onOpenOrder,
}: {
  timeline: CashTimeline;
  showConference: boolean;
  canEmit: boolean;
  canPrint: boolean;
  busy: string | null;
  onEmit(orderId: string): void;
  onReprint(orderId: string): void;
  onReprintNfce(documentId: string): void;
  onOpenOrder(orderId: string): void;
}) {
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<Kind>('all');
  const [person, setPerson] = useState<string | null>(null);
  const [method, setMethod] = useState<PaymentMethod | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const listRef = useRef<HTMLElement>(null);
  const events = timeline.events;

  const c = useMemo(() => {
    let opening = 0;
    let sales = 0;
    let partial = 0;
    let supplies = 0;
    let withdrawals = 0;
    let discount = 0;
    let freight = 0;
    let change = 0;
    const paidOrders = new Set<string>();
    const counted = new Set<string>();
    const byMethod = Object.fromEntries(PAYMENT_METHODS.map((m) => [m, 0])) as Record<
      PaymentMethod,
      number
    >;
    for (const e of events) {
      const v = sumOf(e);
      for (const m of PAYMENT_METHODS) byMethod[m] += toCents(e.amounts[m] ?? '0');
      if (e.kind === 'opening') opening += v;
      else if (e.kind === 'supply') supplies += v;
      else if (e.kind === 'withdrawal') withdrawals += -v;
      else if (e.kind === 'refund') sales += v;
      else if (e.orderPaid) {
        sales += v;
        change += toCents(e.change ?? '0');
        if (e.orderId) {
          paidOrders.add(e.orderId);
          if (!counted.has(e.orderId)) {
            counted.add(e.orderId);
            discount += toCents(e.discount);
            freight += toCents(e.deliveryFee);
          }
        }
      } else partial += v;
    }
    return {
      opening,
      sales,
      partial,
      supplies,
      withdrawals,
      discount,
      freight,
      change,
      accounts: paidOrders.size,
      byMethod,
      moved: opening + sales + partial + supplies - withdrawals,
    };
  }, [events]);

  const people = useMemo(() => {
    const map = new Map<string, Person>();
    for (const e of events) {
      if (e.kind !== 'sale') continue;
      const id = e.createdById ?? e.createdByName ?? '?';
      const p = map.get(id) ?? {
        id,
        name: e.createdByName ?? 'Sem nome',
        terminals: [],
        total: 0,
        accounts: 0,
        partials: 0,
      };
      p.total += sumOf(e);
      if (e.orderPaid) p.accounts += 1;
      else p.partials += 1;
      if (!p.terminals.includes(e.registerName)) p.terminals.push(e.registerName);
      map.set(id, p);
    }
    return [...map.values()].sort((a, b) => b.total - a.total);
  }, [events]);
  const top = Math.max(1, ...people.map((p) => p.total));

  const accounts = useMemo(
    () =>
      events
        .filter((e) => e.kind === 'sale' || e.kind === 'refund')
        .sort((a, b) => b.at.localeCompare(a.at)),
    [events],
  );
  const shown = useMemo(() => {
    const q = fold(query.trim());
    return accounts.filter((e) => {
      if (person && (e.createdById ?? e.createdByName ?? '?') !== person) return false;
      if (method && toCents(e.amounts[method] ?? '0') === 0) return false;
      if (kind === 'table' && !isTable(e)) return false;
      if (kind !== 'all' && kind !== 'table' && (isTable(e) || e.channel !== kind)) return false;
      if (!q) return true;
      const hay = fold(
        [
          accountTitle(e),
          kindBadge(e),
          e.orderNumber != null ? `#${e.orderNumber}` : '',
          e.tabNumber != null ? `comanda ${e.tabNumber}` : '',
          e.customerName ?? '',
          e.createdByName ?? '',
          e.launchedByName ?? '',
          e.registerName,
          ...methodsOf(e).map((m) => METHOD_LABEL[m]),
        ].join(' '),
      );
      return q.split(/\s+/).every((w) => hay.includes(w.replace(/^#/, '#')));
    });
  }, [accounts, query, kind, person, method]);

  const personName = people.find((p) => p.id === person)?.name;
  const filtered = !!(person || method || kind !== 'all' || query.trim());
  const goToList = () =>
    requestAnimationFrame(() =>
      listRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }),
    );
  const now = new Date();
  const methodCards = PAYMENT_METHODS.filter((m) => m === 'cash' || c.byMethod[m] !== 0);
  const salesSub = [
    c.discount ? `−${brl(fromCents(c.discount))} de desconto` : '',
    c.freight ? `${brl(fromCents(c.freight))} de frete` : '',
    c.change ? `${brl(fromCents(c.change))} de troco devolvido` : '',
  ].filter(Boolean);

  return (
    <>
      <div className="cx-top" data-single={!showConference || undefined}>
        {showConference && (
          <section className="cm-card cx-conf" aria-labelledby="cx-conf-t">
            <header className="cx-card__head">
              <h2 id="cx-conf-t">Conferência do caixa</h2>
              <span>como chegamos no total</span>
            </header>
            <ol className="cx-conf__rows">
              <li>
                <span className="cx-conf__op" aria-hidden />
                <span className="cx-conf__label">
                  Fundo de troco (abertura)
                  <small>em dinheiro</small>
                </span>
                <strong>{brl(fromCents(c.opening))}</strong>
              </li>
              <li>
                <span className="cx-conf__op">+</span>
                <span className="cx-conf__label">
                  Vendas · {c.accounts} {c.accounts === 1 ? 'conta' : 'contas'}
                  {salesSub.length > 0 && <small>{salesSub.join(' · ')}</small>}
                </span>
                <strong>{brl(fromCents(c.sales))}</strong>
              </li>
              <li>
                <span className="cx-conf__op">+</span>
                <span className="cx-conf__label">Pagamentos parciais (contas ainda abertas)</span>
                <strong>{brl(fromCents(c.partial))}</strong>
              </li>
              <li>
                <span className="cx-conf__op">+</span>
                <span className="cx-conf__label">Suprimentos</span>
                <strong>{brl(fromCents(c.supplies))}</strong>
              </li>
              <li>
                <span className="cx-conf__op">−</span>
                <span className="cx-conf__label">Sangrias</span>
                <strong>{brl(fromCents(c.withdrawals))}</strong>
              </li>
              <li className="cx-conf__total">
                <span className="cx-conf__op">=</span>
                <span className="cx-conf__label">
                  Movimentado no caixa
                  <small>o fundo de troco está dentro deste total</small>
                </span>
                <strong>{brl(fromCents(c.moved))}</strong>
              </li>
            </ol>
            <div className="cx-methods" role="group" aria-label="Total por forma de pagamento">
              {methodCards.map((m) => (
                <button
                  key={m}
                  type="button"
                  className="cx-method"
                  data-cash={m === 'cash' || undefined}
                  aria-pressed={method === m}
                  onClick={() => {
                    setMethod(method === m ? null : m);
                    goToList();
                  }}
                >
                  <span>{m === 'cash' ? 'Dinheiro na gaveta' : METHOD_LABEL[m]}</span>
                  <strong>{brl(fromCents(c.byMethod[m]))}</strong>
                </button>
              ))}
            </div>
            <p className="cx-hint">Clique numa forma para ver só as contas pagas com ela.</p>
          </section>
        )}

        <section className="cm-card cx-people" aria-labelledby="cx-people-t">
          <header className="cx-card__head">
            <h2 id="cx-people-t">Quem recebeu</h2>
            <span>por pessoa e terminal</span>
          </header>
          {people.length === 0 ? (
            <p className="cx-hint">Ninguém recebeu nada ainda neste caixa.</p>
          ) : (
            <>
              <ul className="cx-people__list">
                {people.map((p) => (
                  <li key={p.id}>
                    <button
                      type="button"
                      className="cx-person"
                      aria-pressed={person === p.id}
                      onClick={() => {
                        setPerson(person === p.id ? null : p.id);
                        goToList();
                      }}
                    >
                      <span className="cx-person__av" aria-hidden>
                        {p.name.trim().charAt(0).toUpperCase()}
                      </span>
                      <span className="cx-person__main">
                        <span className="cx-person__name">
                          <strong>{p.name}</strong>
                          <small> · {p.terminals.join(', ')}</small>
                        </span>
                        <span className="cx-person__bar" aria-hidden>
                          <i style={{ width: `${Math.max(4, (p.total / top) * 100)}%` }} />
                        </span>
                      </span>
                      <span className="cx-person__sum">
                        <strong>{brl(fromCents(p.total))}</strong>
                        <small>
                          {p.accounts} {p.accounts === 1 ? 'conta' : 'contas'}
                          {p.partials > 0 &&
                            ` · ${p.partials} ${p.partials === 1 ? 'parcial' : 'parciais'}`}
                        </small>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
              <p className="cx-hint">
                O valor é o que cada pessoa recebeu, com os parciais. Clique para ver só o que ela
                registrou.
              </p>
            </>
          )}
        </section>
      </div>

      <section className="cm-card cx-list" ref={listRef} aria-labelledby="cx-list-t">
        <header className="cx-card__head">
          <h2 id="cx-list-t">Contas fechadas</h2>
          <span>
            {filtered
              ? `${shown.length} de ${accounts.length}`
              : `${accounts.length} ${accounts.length === 1 ? 'registro' : 'registros'} · mais recente primeiro`}
          </span>
        </header>
        <div className="cx-filters">
          <label className="cx-search">
            <Search size={16} aria-hidden />
            <input
              className="cm-input"
              type="search"
              placeholder="Pesquisar"
              title="Mesa, comanda, nº do pedido, cliente, quem fechou ou forma de pagamento"
              aria-label="Buscar conta"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <div className="chips cx-kinds" role="group" aria-label="Tipo de conta">
            {KINDS.map((k) => (
              <button
                key={k.value}
                type="button"
                className="chip"
                aria-pressed={kind === k.value}
                onClick={() => setKind(k.value)}
              >
                {k.label}
              </button>
            ))}
          </div>
        </div>
        {(personName || method) && (
          <div className="cx-active">
            <span>Filtrando por</span>
            {personName && (
              <button type="button" className="cx-tag" onClick={() => setPerson(null)}>
                Fechou: {personName} <X size={13} aria-label="tirar filtro" />
              </button>
            )}
            {method && (
              <button type="button" className="cx-tag" onClick={() => setMethod(null)}>
                Pagamento: {METHOD_LABEL[method]} <X size={13} aria-label="tirar filtro" />
              </button>
            )}
          </div>
        )}

        {shown.length === 0 ? (
          <EmptyState
            icon={<ReceiptText size={20} />}
            title={
              accounts.length ? 'Nenhuma conta com esse filtro' : 'Nenhuma conta fechada ainda'
            }
          />
        ) : (
          <div className="cx-table" role="table" aria-label="Contas fechadas">
            <div className="cx-tr cx-tr--head" role="row">
              <span role="columnheader">Hora</span>
              <span role="columnheader">Conta</span>
              <span role="columnheader">Fechou</span>
              <span role="columnheader">Pagamento</span>
              <span role="columnheader" className="cx-num">
                Total
              </span>
              <span role="columnheader" className="cx-act">
                Ações
              </span>
            </div>
            {shown.map((e) => {
              const total = sumOf(e);
              const isOpen = open === e.id;
              const ms = methodsOf(e);
              const fiscal = e.fiscal;
              const live =
                fiscal &&
                ['draft', 'pending', 'processing', 'authorized', 'cancelling'].includes(
                  fiscal.status,
                );
              const sale = e.kind === 'sale' && e.orderId;
              return (
                <div className="cx-row" key={e.id} data-open={isOpen || undefined}>
                  {/* Clique em qualquer parte da linha abre os detalhes (os botões e links da
                      linha seguem fazendo a ação deles). */}
                  <div
                    className="cx-tr"
                    role="row"
                    onClick={(ev) => {
                      if ((ev.target as HTMLElement).closest('button, a, input, label')) return;
                      if (window.getSelection()?.toString()) return;
                      setOpen(isOpen ? null : e.id);
                    }}
                  >
                    <span role="cell" className="cx-when">
                      {sameDay(e.at, now) ? time(e.at) : dateTime(e.at)}
                    </span>
                    <span role="cell" className="cx-acc">
                      <span className="cx-acc__title">
                        <span
                          className="cx-kind"
                          data-kind={e.kind === 'refund' ? 'refund' : undefined}
                        >
                          {kindBadge(e)}
                        </span>
                        <strong>{accountTitle(e)}</strong>
                        {e.kind === 'sale' && !e.orderPaid && <Badge tone="warning">Parcial</Badge>}
                      </span>
                      <small>
                        {[
                          e.customerName,
                          e.orderNumber != null && (e.tableLabel || e.tabNumber != null)
                            ? `#${e.orderNumber}`
                            : null,
                          e.launchedByName ? `lançado por ${e.launchedByName}` : null,
                        ]
                          .filter(Boolean)
                          .join(' · ') ||
                          (e.kind === 'sale' && !e.orderPaid ? 'conta ainda aberta' : '')}
                      </small>
                    </span>
                    <span role="cell" className="cx-who">
                      <strong>{e.createdByName ?? '—'}</strong>
                      <small>{e.registerName}</small>
                    </span>
                    <span role="cell" className="cx-pay">
                      {ms.map((m) => (
                        <span key={m} className="cx-paychip">
                          {METHOD_LABEL[m]}
                          {ms.length > 1 && <b> {brl(e.amounts[m])}</b>}
                        </span>
                      ))}
                    </span>
                    <span role="cell" className="cx-num cx-total">
                      <button
                        type="button"
                        className="cx-expand"
                        aria-expanded={isOpen}
                        aria-label={`Detalhes de ${accountTitle(e)}`}
                        onClick={() => setOpen(isOpen ? null : e.id)}
                      >
                        <span>
                          <strong data-neg={total < 0 || undefined}>{brl(fromCents(total))}</strong>
                          {toCents(e.deliveryFee) > 0 && e.kind === 'sale' && (
                            <small>frete {brl(e.deliveryFee)}</small>
                          )}
                        </span>
                        <ChevronDown size={16} aria-hidden />
                      </button>
                    </span>
                    <span role="cell" className="cx-act">
                      {sale && canPrint && (
                        <Button
                          size="sm"
                          variant="secondary"
                          loading={busy === `print-${e.orderId}`}
                          onClick={() => onReprint(e.orderId!)}
                        >
                          Reimprimir fechamento
                        </Button>
                      )}
                      {sale && live && fiscal.status === 'authorized' && canEmit && (
                        <Button
                          size="sm"
                          variant="secondary"
                          icon={<Printer size={14} aria-hidden />}
                          loading={busy === `nfprint-${fiscal.id}`}
                          onClick={() => onReprintNfce(fiscal.id)}
                        >
                          Reimprimir NFC-e
                        </Button>
                      )}
                      {sale && !live && canEmit && e.orderPaid && (
                        <Button
                          size="sm"
                          variant="secondary"
                          loading={busy === `nfce-${e.orderId}`}
                          onClick={() => onEmit(e.orderId!)}
                        >
                          Emitir NFC-e
                        </Button>
                      )}
                      {sale && live && (
                        <Link
                          to={`/fiscal/nota/${fiscal.id}`}
                          className="cx-nf"
                          aria-label="Ver nota fiscal"
                        >
                          <StatusBadge status={fiscal.status as FiscalStatus} />
                        </Link>
                      )}
                    </span>
                  </div>
                  {isOpen && (
                    <div className="cx-detail">
                      <p className="cx-detail__who">
                        {e.kind === 'refund' ? 'Estornado' : 'Recebido'} por{' '}
                        <strong>{e.createdByName ?? '—'}</strong> no {e.registerName}, às{' '}
                        {time(e.at)}.
                      </p>
                      <div className="cx-detail__grid">
                        <div>
                          <strong>{accountTitle(e)}</strong>
                          {e.launchedByName && <small>lançado por {e.launchedByName}</small>}
                          <div className="cx-detail__links">
                            {e.orderId && (
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => onOpenOrder(e.orderId!)}
                              >
                                Ver pedido
                              </Button>
                            )}
                            {fiscal && live && (
                              <Link
                                className="cm-btn cm-btn--ghost cm-btn--sm"
                                to={`/fiscal/nota/${fiscal.id}`}
                              >
                                Abrir nota
                              </Link>
                            )}
                          </div>
                        </div>
                        <dl className="cx-detail__kv">
                          {e.orderTotal && (
                            <>
                              <dt>Total da conta</dt>
                              <dd>{brl(e.orderTotal)}</dd>
                            </>
                          )}
                          {toCents(e.discount) > 0 && (
                            <>
                              <dt>Desconto</dt>
                              <dd>−{brl(e.discount)}</dd>
                            </>
                          )}
                          {toCents(e.deliveryFee) > 0 && (
                            <>
                              <dt>Frete</dt>
                              <dd>{brl(e.deliveryFee)}</dd>
                            </>
                          )}
                          {ms.map((m) => (
                            <span key={m} className="cx-detail__pay">
                              <dt>{METHOD_LABEL[m]}</dt>
                              <dd>{brl(e.amounts[m])}</dd>
                            </span>
                          ))}
                          {toCents(e.change ?? '0') > 0 && (
                            <>
                              <dt>Troco devolvido</dt>
                              <dd>{brl(e.change!)}</dd>
                            </>
                          )}
                          {e.kind === 'sale' && !e.orderPaid && (
                            <>
                              <dt>Situação</dt>
                              <dd>conta ainda aberta</dd>
                            </>
                          )}
                        </dl>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </>
  );
}
