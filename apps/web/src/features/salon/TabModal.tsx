import { toCents, qtyLabel } from '@comandou/shared';
import {
  ArrowRightLeft,
  BellRing,
  ChefHat,
  CircleCheck,
  History,
  Plus,
  ReceiptText,
  X,
} from 'lucide-react';
import { TableHistoryModal } from './TableHistory';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Button, DetailPanel, EmptyState, Modal, useToast, Skeleton } from '../../design-system';
import { useCan } from '../../app/auth';
import { NewSaleModal } from '../orders/NewSaleModal';
import { OrderDetailModal } from '../orders/OrderDetailModal';
import { useCloseTab } from '../payments/CloseTab';
import { PixReceiptChip } from '../payments/PixReceipt';
import { TabPixHistory, TabPixPanel, TabReceiptModal, useTabReceipts } from './TableCalls';
import { ReceiptPreview } from '../printing/ReceiptPreview';
import {
  ORDER_STATUS_LABELS,
  PAYMENT_STATUS_LABEL,
  PAYMENT_STATUS_TONE,
  STATUS_TONE,
  time,
} from '../ui/format';
import { api } from '../../lib/api';
import { isOfflineResult } from '../../lib/offline';
import { brl } from '../../lib/money';
import { useRealtime } from '../../lib/realtime';
import type { DiningTable, Tab } from '../../lib/types';
import '../../pages/tables/salon.css';

const pct = (v: string) => `${Number(v).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`;

/** O que a janela já faz ao abrir, vindo do menu do cartão no PDV. */
export type TabIntent = 'transfer' | 'close';

/**
 * Comanda aberta: pedidos, taxa de serviço, troca de mesa, conta e pagamento. Usada no Salão e no
 * PDV (toque numa mesa ocupada ou numa comanda abre aqui mesmo, sem trocar de tela).
 *
 * `intent` vem do menu de três pontinhos do PDV: `transfer` abre já na escolha da mesa e `close`
 * fecha a conta (com saldo, abre o recebimento e fecha sozinha quando o saldo zera).
 */
export function TabModal({
  tabId,
  tables,
  onClose,
  onChanged,
  onBillRequested,
  intent = null,
  inline,
}: {
  tabId: string | null;
  intent?: TabIntent | null;
  tables: DiningTable[];
  onClose(): void;
  onChanged(): void;
  /** Quem marcou "pediu a conta" aqui não ouve o próprio aviso. */
  onBillRequested(tabId: string): void;
  /** Painel fixo ao lado do mapa (tablet e notebook): a mesma conta, sem janela por cima. */
  inline?: boolean;
}) {
  const toast = useToast();
  const canPay = useCan('payments:create');
  const canOperate = useCan('tables:operate');
  const canManage = useCan('orders:manage');
  const canReady = useCan('orders:write');
  const [tab, setTab] = useState<Tab | null>(null);
  /** Taxa de serviço padrão do salão (Configurações), para religar numa comanda sem taxa. */
  const [defaultFee, setDefaultFee] = useState<string>('0.00');
  useEffect(() => {
    if (!tabId) return;
    api<{ serviceFeePercent: string }>('/salon/settings')
      .then((r) => setDefaultFee(r.serviceFeePercent))
      .catch(() => undefined);
  }, [tabId]);
  const [adding, setAdding] = useState(false);
  /**
   * Fechar conta na própria janela da mesa (01/12, pedido do David: a mesma tela de fechamento do
   * PDV para todos): a coluna da conta vira Conta + Pagamento e o rodapé, o botão de fechar.
   */
  const [closing, setClosing] = useState(false);
  const [transfer, setTransfer] = useState(false);
  /** Histórico da mesa (0.323). */
  const [history, setHistory] = useState(false);
  const [orderId, setOrderId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** Comprovante de fechamento na tela (antes ou logo depois de fechar a conta). */
  const [receipt, setReceipt] = useState<{ afterClose: boolean } | null>(null);
  /** Conferindo o comprovante do Pix que a mesa mandou (`reject` = abre já no motivo). */
  const [reviewPix, setReviewPix] = useState<{ reject: boolean } | null>(null);

  /** Ação do menu ainda por fazer (uma vez, assim que a comanda chega). */
  const pending = useRef<TabIntent | null>(null);

  const load = useCallback(async () => {
    if (!tabId) return null;
    try {
      const t = await api<Tab>(`/tabs/${tabId}`);
      setTab(t);
      return t;
    } catch (e) {
      toast((e as Error).message, 'danger');
      return null;
    }
  }, [tabId, toast]);
  // Comprovante do Pix da conta que a mesa mandou (só quem recebe pagamento vê o arquivo).
  const pixWaiting = !!tab?.pixReceiptAt && tab.status === 'open';
  const pixList = useTabReceipts(canPay && pixWaiting, false);
  const pix = pixWaiting ? (pixList.items.find((r) => r.tabId === tab?.id) ?? null) : null;
  const reloadPix = pixList.reload;
  useEffect(() => {
    if (pixWaiting && canPay) void reloadPix();
  }, [pixWaiting, canPay, tab?.pixReceiptAt, reloadPix]);

  useEffect(() => {
    setTab(null);
    setTransfer(false);
    setReviewPix(null);
    pending.current = intent;
    setClosing(false);
    void load();
    // A ação do menu vale só para a comanda que abriu com ela.
  }, [load]);
  useRealtime((e) => {
    if (
      (e.type === 'tab.changed' && e.tabId === tabId) ||
      (e.type === 'order.changed' && tab?.orders?.some((o) => o.id === e.orderId))
    )
      void load();
  }, load);

  /**
   * Cozinha terminada à mão (0.285): a conta só se recebe com tudo pronto, e quem não usa a tela
   * da cozinha marca aqui. Passa por Em produção quando o pedido ainda é Novo.
   */
  async function markReady(list: NonNullable<Tab['orders']>, quiet = false): Promise<boolean> {
    setBusy(true);
    try {
      for (const o of list) {
        let version = o.version;
        if (o.status === 'new') {
          const r = await api<{ version: number }>(`/orders/${o.id}/status`, {
            method: 'POST',
            json: { to: 'in_production', expectedVersion: version },
          });
          version = r.version;
        }
        await api(`/orders/${o.id}/status`, {
          method: 'POST',
          json: { to: 'ready', expectedVersion: version },
        });
      }
      if (!quiet) toast(list.length === 1 ? 'Pedido pronto' : 'Pedidos prontos', 'success');
      await load();
      onChanged();
      return true;
    } catch (e) {
      toast((e as Error).message, 'danger');
      void load();
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function billRequest(requested: boolean) {
    if (!tab) return;
    if (requested) onBillRequested(tab.id);
    try {
      setTab(
        await api<Tab>(`/tabs/${tab.id}/bill-request`, { method: 'POST', json: { requested } }),
      );
      onChanged();
      toast(
        requested ? 'Caixa avisado: mesa pediu a conta' : 'Pedido de conta desfeito',
        'success',
      );
    } catch (e) {
      toast((e as Error).message, 'danger');
    }
  }

  async function setFee(percent: string | null) {
    if (!tab) return;
    try {
      setTab(await api<Tab>(`/tabs/${tab.id}/service-fee`, { method: 'POST', json: { percent } }));
      onChanged();
      toast(percent ? 'Taxa de serviço cobrada' : 'Taxa de serviço retirada', 'success');
    } catch (e) {
      toast((e as Error).message, 'danger');
    }
  }

  async function moveTo(tableId: string) {
    if (!tab) return;
    try {
      setTab(await api<Tab>(`/tabs/${tab.id}/transfer`, { method: 'POST', json: { tableId } }));
      setTransfer(false);
      onChanged();
      toast('Mesa transferida', 'success');
    } catch (e) {
      toast((e as Error).message, 'danger');
    }
  }

  // Ação pedida pelo menu do cartão, assim que a comanda carrega.
  useEffect(() => {
    const want = pending.current;
    if (!tab || !want || tab.id !== tabId) return;
    pending.current = null;
    if (tab.status !== 'open') return;
    if (want === 'transfer') {
      if (canOperate) setTransfer(true);
    } else if (canPay) {
      // Comprovante do Pix esperando: fechar a conta é conferir o Pix (cobrar de novo é barrado).
      if (tab.pixReceiptAt) setReviewPix({ reject: false });
      else setClosing(true);
    }
  }, [tab, tabId, canOperate, canPay]);

  const label = tab?.tableLabel ? `Mesa ${tab.tableLabel}` : `Comanda ${tab?.number ?? ''}`;
  const title = tab ? (
    <span className="tabm-title">
      {label}
      {tab.tableLabel && <span className="tabm-title__sub">comanda {tab.number}</span>}
      <span className="tabm-title__sub">aberta às {time(tab.openedAt)}</span>
    </span>
  ) : (
    'Comanda'
  );
  const open = tab?.status === 'open';
  const owes = !!tab && toCents(tab.balance) > 0;
  const orders = tab?.orders ?? [];
  const feeCents = toCents(tab?.serviceFee ?? '0');
  const paidCents = toCents(tab?.paid ?? '0');
  const parts = tab?.billSplitParts ?? 0;
  // Pedido ainda na cozinha: a conta não se recebe nem fecha (a API também barra, 0.285).
  const cooking = open
    ? orders.filter((o) => ['new', 'in_production', 'cancel_requested'].includes(o.status))
    : [];
  const kitchenWait = cooking.length > 0;
  // Quem pode marcar pronto fecha a conta direto: o Fechar conta pergunta se termina na cozinha
  // (0.323). Cancelamento pedido à cozinha segue travando (a cozinha precisa responder).
  const canFinishKitchen =
    kitchenWait && canReady && cooking.every((o) => o.status !== 'cancel_requested');
  const waitWhat = owes ? 'A conta se recebe' : 'A conta fecha';
  const bill = useCloseTab({
    tab,
    active: closing && !!tab && open,
    blocked: pixWaiting
      ? 'A mesa mandou o comprovante do Pix: confira antes de fechar.'
      : kitchenWait && !canFinishKitchen
        ? 'Falta a cozinha terminar. Marque os pedidos como prontos.'
        : null,
    kitchen: canFinishKitchen
      ? {
          numbers: cooking.map((o) => o.number),
          finish: () => markReady(cooking, true),
        }
      : null,
    canFee: canManage,
    defaultFee,
    onFee: setFee,
    onCancel: () => setClosing(false),
    onDone: (note, closed) => {
      setClosing(false);
      onChanged();
      toast(note.text, note.tone === 'warning' ? 'neutral' : 'success');
      if (closed) setReceipt({ afterClose: true });
      else onClose();
    },
  });
  // Rodapé fixo (padrão das folhas): lançar mais e a ação principal (receber ou fechar a conta).
  const footer =
    !tab || !open ? undefined : closing && bill.actions ? (
      <div className="tabm-closefoot">{bill.actions}</div>
    ) : (
      <>
        {canOperate && (
          <Button
            variant={canPay ? 'secondary' : 'primary'}
            size="lg"
            icon={<Plus size={18} />}
            onClick={() => setAdding(true)}
          >
            <span className="tabm-add-long">Adicionar pedido</span>
            <span className="tabm-add-short">Pedido</span>
          </Button>
        )}
        {canPay &&
          (pixWaiting ? (
            <Button
              size="lg"
              icon={<ReceiptText size={18} />}
              disabled={!pix}
              onClick={() => setReviewPix({ reject: false })}
            >
              Conferir Pix {pix ? brl(pix.amount) : ''}
            </Button>
          ) : kitchenWait && !canFinishKitchen ? (
            <Button
              size="lg"
              variant="success"
              icon={<CircleCheck size={18} />}
              disabled
              title="Falta a cozinha terminar. Marque os pedidos como prontos."
            >
              Fechar conta{owes && <span className="tabm-pay__amt"> · {brl(tab.balance)}</span>}
            </Button>
          ) : (
            <Button
              variant="success"
              size="lg"
              icon={<CircleCheck size={18} />}
              onClick={() => setClosing(true)}
            >
              Fechar conta{owes && <span className="tabm-pay__amt"> · {brl(tab.balance)}</span>}
            </Button>
          ))}
      </>
    );
  const content = (
    <>
      {!tab ? (
        <Skeleton variant="detail" />
      ) : (
        <div className="tabm-wrap">
          {pixWaiting && (
            <TabPixPanel
              receipt={pix}
              pendingSince={tab.pixReceiptAt!}
              canPay={canPay}
              onReview={(reject) => setReviewPix({ reject })}
            />
          )}
          <div className="tabm">
            {/* Pedidos: o que a mesa consumiu, um por linha, com o que tem dentro escrito por extenso. */}
            <section className="tabm__orders" aria-label="Pedidos da comanda">
              <h3 className="tabm__heading">
                Pedidos <span className="tabm__count">{orders.length}</span>
              </h3>
              {orders.length === 0 ? (
                <EmptyState title="Nenhum pedido nesta comanda" />
              ) : (
                <ul className="tabm-list">
                  {orders.map((o) => (
                    <li key={o.id}>
                      <button
                        type="button"
                        className="tabm-order"
                        onClick={() => setOrderId(o.id)}
                        aria-label={`Abrir o pedido ${o.number}`}
                      >
                        <span className="tabm-order__top">
                          <strong className="tabm-order__num">#{o.number}</strong>
                          <span className="tabm-order__time">{time(o.createdAt)}</span>
                          <strong className="tabm-order__total">{brl(o.total)}</strong>
                        </span>
                        <span className="tabm-order__states">
                          <span className="tabm-state" data-tone={STATUS_TONE[o.status]}>
                            <span className="cm-dot" aria-hidden />
                            {ORDER_STATUS_LABELS[o.status]}
                          </span>
                          <span
                            className="tabm-state"
                            data-tone={PAYMENT_STATUS_TONE[o.paymentStatus]}
                          >
                            <span className="cm-dot" aria-hidden />
                            {PAYMENT_STATUS_LABEL[o.paymentStatus]}
                          </span>
                        </span>
                        {/* Um item por linha: quantidade em destaque e o nome por extenso. */}
                        <span className="tabm-order__items">
                          {o.items.map((i) => (
                            <span key={i.id} className="tabm-item">
                              <span className="tabm-item__qty">{qtyLabel(i.quantity, i.unit)}</span>
                              {i.name}
                            </span>
                          ))}
                        </span>
                        {/* Cliente pagou pelo Pix do cardápio: tocar no pedido abre o comprovante. */}
                        {o.pixStatus && o.paymentStatus !== 'paid' && <PixReceiptChip order={o} />}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {!pixWaiting && <TabPixHistory tabId={tab.id} />}
            </section>

            {/* Conta: quanto falta (o número que importa), de onde ele vem e o que dá para fazer. */}
            {closing && bill.form ? (
              <aside className="tabm__bill tabm__bill--close" aria-label="Fechar conta">
                {bill.form}
              </aside>
            ) : (
              <aside className="tabm__bill" aria-label="Conta">
                <div className="tabm-due" data-paid={!owes || undefined}>
                  <span className="tabm-due__label">{owes ? 'Falta receber' : 'Conta paga'}</span>
                  <strong className="tabm-due__value">{brl(tab.balance)}</strong>
                  {owes && (
                    <span className="tabm-due__hint">
                      {parts > 1
                        ? `Dividida em ${parts}: cerca de ${brl(
                            (toCents(tab.balance) / parts / 100).toFixed(2),
                          )} por pessoa.`
                        : 'Ao receber, dá para dividir entre as pessoas.'}
                    </span>
                  )}
                  {kitchenWait && (
                    <div className="tabm-kitchen" role="status">
                      <ChefHat size={18} aria-hidden />
                      <span>
                        <strong>Falta a cozinha terminar</strong>
                        {cooking.length === 1
                          ? `O pedido #${cooking[0]!.number} ainda está na cozinha (${ORDER_STATUS_LABELS[cooking[0]!.status as keyof typeof ORDER_STATUS_LABELS] ?? cooking[0]!.status}). ${waitWhat} quando estiver pronto.`
                          : `Os pedidos ${cooking.map((o) => `#${o.number}`).join(', ')} ainda estão na cozinha. ${waitWhat} quando tudo estiver pronto.`}
                        {canFinishKitchen &&
                          ' Ou feche a conta: o sistema pergunta se termina tudo na cozinha.'}
                      </span>
                      {canReady && cooking.every((o) => o.status !== 'cancel_requested') && (
                        <Button
                          variant="secondary"
                          size="sm"
                          loading={busy}
                          onClick={() => void markReady(cooking)}
                        >
                          Marcar {cooking.length === 1 ? 'pronto' : 'prontos'}
                        </Button>
                      )}
                    </div>
                  )}
                </div>
                <dl className="tabm-lines">
                  <div>
                    <dt>Consumo</dt>
                    <dd>{brl(((toCents(tab.total) - feeCents) / 100).toFixed(2))}</dd>
                  </div>
                  {(tab.serviceFeePercent || (open && Number(defaultFee) > 0)) && (
                    <div className="tabm-fee">
                      <dt>
                        {tab.serviceFeePercent
                          ? `Taxa de serviço (${pct(tab.serviceFeePercent)})`
                          : 'Taxa de serviço'}
                        <span className="tabm-fee__hint">
                          {tab.serviceFeePercent
                            ? 'Opcional: tire se o cliente não quiser pagar.'
                            : 'Não cobrada nesta comanda.'}
                        </span>
                      </dt>
                      <dd>
                        {tab.serviceFeePercent ? brl(tab.serviceFee ?? '0') : '—'}
                        {open &&
                          canManage &&
                          (tab.serviceFeePercent ? (
                            <button
                              type="button"
                              className="link-btn"
                              onClick={() => void setFee(null)}
                            >
                              Tirar taxa
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="link-btn"
                              onClick={() => void setFee(defaultFee)}
                            >
                              Cobrar {pct(defaultFee)}
                            </button>
                          ))}
                      </dd>
                    </div>
                  )}
                  <div className="tabm-lines__total">
                    <dt>Total da conta</dt>
                    <dd>{brl(tab.total)}</dd>
                  </div>
                  <div data-paid={paidCents > 0 || undefined}>
                    <dt>Já pago</dt>
                    <dd>{brl(tab.paid)}</dd>
                  </div>
                </dl>

                {transfer ? (
                  <div className="tabm-move">
                    <h3 className="tabm__heading">Transferir para qual mesa?</h3>
                    {tables.filter((t) => !t.tabId).length === 0 ? (
                      <p className="cm-hint">Nenhuma mesa livre agora.</p>
                    ) : (
                      <div className="chips">
                        {tables
                          .filter((t) => !t.tabId)
                          .map((t) => (
                            <button key={t.id} className="chip" onClick={() => moveTo(t.id)}>
                              Mesa {t.label}
                            </button>
                          ))}
                      </div>
                    )}
                    <Button variant="ghost" onClick={() => setTransfer(false)}>
                      Cancelar
                    </Button>
                  </div>
                ) : (
                  <div className="tabm-tools">
                    <h3 className="tabm__heading">Mais opções</h3>
                    {open && canOperate && (
                      <button
                        type="button"
                        className="tabm-tool"
                        aria-pressed={!!tab.billRequestedAt}
                        onClick={() => billRequest(!tab.billRequestedAt)}
                      >
                        <BellRing size={18} aria-hidden />
                        <span className="tabm-tool__text">
                          <strong>
                            {tab.billRequestedAt ? 'Desfazer pedido de conta' : 'Pediu a conta'}
                          </strong>
                          <span>
                            {tab.billRequestedAt
                              ? `A mesa pediu às ${time(tab.billRequestedAt)}${
                                  parts > 1 ? `, dividida em ${parts}` : ''
                                }.`
                              : 'Avisa o caixa que a mesa quer fechar.'}
                          </span>
                        </span>
                      </button>
                    )}
                    {open && canOperate && tab.tableId && (
                      <button type="button" className="tabm-tool" onClick={() => setTransfer(true)}>
                        <ArrowRightLeft size={18} aria-hidden />
                        <span className="tabm-tool__text">
                          <strong>Transferir mesa</strong>
                          <span>Leva a comanda inteira para outra mesa livre.</span>
                        </span>
                      </button>
                    )}
                    {tab.tableId && (
                      <button type="button" className="tabm-tool" onClick={() => setHistory(true)}>
                        <History size={18} aria-hidden />
                        <span className="tabm-tool__text">
                          <strong>Histórico da mesa</strong>
                          <span>Quem já sentou aqui, quanto tempo ficou e o que pediu.</span>
                        </span>
                      </button>
                    )}
                    <button
                      type="button"
                      className="tabm-tool"
                      onClick={() => setReceipt({ afterClose: false })}
                    >
                      <ReceiptText size={18} aria-hidden />
                      <span className="tabm-tool__text">
                        <strong>Comprovante</strong>
                        <span>Mostra ou imprime a conta para o cliente conferir.</span>
                      </span>
                    </button>
                  </div>
                )}
              </aside>
            )}
          </div>
          <TableHistoryModal
            open={history}
            onClose={() => setHistory(false)}
            tables={tables}
            tableId={tab.tableId}
          />
          <NewSaleModal
            open={adding}
            onClose={() => setAdding(false)}
            preset={{ channel: 'table', tabId: tab.id, label }}
            onCreated={() => {
              setAdding(false);
              void load();
              onChanged();
            }}
          />
          <OrderDetailModal
            orderId={orderId}
            onClose={() => {
              setOrderId(null);
              void load();
            }}
          />
          {reviewPix && pix && (
            <TabReceiptModal
              receipt={pix}
              startRejecting={reviewPix.reject}
              onClose={() => setReviewPix(null)}
              onDone={(closed) => {
                setReviewPix(null);
                onChanged();
                void reloadPix();
                void load();
                // Pix aprovado e a conta fechou: a mesa está livre. Mostra a conta para imprimir
                // (se quiser) e a janela sai junto ao fechar.
                if (closed) setReceipt({ afterClose: true });
              }}
            />
          )}
          <ReceiptPreview
            target={receipt ? { kind: 'tab', id: tab.id } : null}
            onClose={() => {
              const after = receipt?.afterClose;
              setReceipt(null);
              if (after) onClose();
            }}
          />
        </div>
      )}
    </>
  );
  if (inline)
    return tabId ? (
      <DetailPanel
        className="tabm-modal tabm-panel"
        role="dialog"
        label={typeof title === 'string' ? title : label}
        title={title}
        actions={
          <Button variant="ghost" aria-label="Fechar" icon={<X size={20} />} onClick={onClose} />
        }
        footer={footer && <div className="cm-modal__footer">{footer}</div>}
      >
        {content}
      </DetailPanel>
    ) : // Sem mesa escolhida, nada de painel vazio (04/12, David: "quero que fique fechado
    // enquanto eu não selecionar uma mesa"): o mapa ocupa a largura toda.
    null;
  return (
    <Modal
      open={!!tabId}
      onClose={onClose}
      title={title}
      size="lg"
      footer={footer}
      className="tabm-modal"
    >
      {content}
    </Modal>
  );
}
