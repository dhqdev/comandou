import { CHANNEL_LABELS, qtyLabel } from '@comandou/shared';
import { Bike, ChevronRight, MapPin, MessageSquareText, Receipt, StickyNote } from 'lucide-react';
import { useNavigate } from 'react-router';
import { Badge, Button, ItemThumbStrip, Modal } from '../design-system';
import {
  ORDER_STATUS_LABELS,
  PAYMENT_STATUS_LABEL,
  PAYMENT_STATUS_TONE,
  STATUS_TONE,
  time,
  whenTime,
} from '../features/ui/format';
import { mediaUrl } from '../lib/media';
import { brl } from '../lib/money';
import type { Order, OrderItem } from '../lib/types';

/** "Mesa 4", "Comanda 12" ou o tipo do pedido (Delivery, Para levar…). */
export const whereOf = (o: Order) =>
  o.tableLabel
    ? `Mesa ${o.tableLabel}`
    : o.tabNumber
      ? `Comanda ${o.tabNumber}`
      : CHANNEL_LABELS[o.channel];

const ITEM_STATUS: Record<OrderItem['status'], string> = {
  pending: 'Na fila',
  preparing: 'Preparando',
  ready: 'Pronto',
  cancelled: 'Cancelado',
};

/** Cartão grande de um pedido (Pedidos e Delivery do garçom). Tocar abre o detalhe. */
export function WaiterOrderCard({ o, onOpen }: { o: Order; onOpen(): void }) {
  const items = o.items.filter((i) => i.status !== 'cancelled');
  const count = items.reduce((s, i) => s + (i.unit === 'kg' ? 1 : Number(i.quantity)), 0);
  const who = o.customerName && !o.tableLabel ? o.customerName : null;
  return (
    <button
      type="button"
      className="wt-ocard"
      data-status={o.status}
      onClick={onOpen}
      aria-label={`Pedido ${o.number}, ${whereOf(o)}, ${ORDER_STATUS_LABELS[o.status]}`}
    >
      <span className="wt-ocard__top">
        <strong className="wt-ocard__num">#{o.number}</strong>
        <Badge tone={STATUS_TONE[o.status]}>{ORDER_STATUS_LABELS[o.status]}</Badge>
        <strong className="wt-ocard__total">{brl(o.total)}</strong>
      </span>
      <span className="wt-ocard__where">
        {whereOf(o)}
        {who ? <span> · {who}</span> : null}
      </span>
      <span className="wt-ocard__meta">
        {whenTime(o.createdAt)} · {count} {count === 1 ? 'item' : 'itens'}
        {o.paymentStatus !== 'unpaid' ? ` · ${PAYMENT_STATUS_LABEL[o.paymentStatus]}` : ''}
      </span>
      <ItemThumbStrip
        size={44}
        max={6}
        items={items.map((i) => ({ key: i.id, src: mediaUrl(i.imageId), name: i.name }))}
      />
      <ChevronRight className="wt-ocard__go" size={22} aria-hidden />
    </button>
  );
}

/** Detalhe do pedido em folha: itens com a situação na cozinha, valores e para onde vai. */
export function WaiterOrderSheet({ o, onClose }: { o: Order | null; onClose(): void }) {
  const navigate = useNavigate();
  const fee = Number(o?.deliveryFee ?? 0);
  const discount = Number(o?.discount ?? 0);
  const surcharge = Number(o?.surcharge ?? 0);
  return (
    <Modal
      open={!!o}
      onClose={onClose}
      title={o ? `Pedido #${o.number}` : 'Pedido'}
      className="wt-osheet"
      footer={
        o?.tabId ? (
          <Button
            size="lg"
            block
            icon={<Receipt size={20} />}
            onClick={() => navigate(`/garcom/comanda/${o.tabId}`)}
          >
            Abrir a comanda
          </Button>
        ) : (
          <Button variant="secondary" size="lg" block onClick={onClose}>
            Fechar
          </Button>
        )
      }
    >
      {o && (
        <div className="wt-osheet__body">
          <div className="wt-osheet__head">
            <Badge tone={STATUS_TONE[o.status]}>{ORDER_STATUS_LABELS[o.status]}</Badge>
            <Badge tone={PAYMENT_STATUS_TONE[o.paymentStatus]}>
              {PAYMENT_STATUS_LABEL[o.paymentStatus]}
            </Badge>
          </div>
          <dl className="wt-osheet__facts">
            <div>
              <dt>Onde</dt>
              <dd>{whereOf(o)}</dd>
            </div>
            <div>
              <dt>Lançado</dt>
              <dd>{time(o.createdAt)}</dd>
            </div>
            {o.customerName && (
              <div>
                <dt>Cliente</dt>
                <dd>{o.customerName}</dd>
              </div>
            )}
            {o.customerPhone && (
              <div>
                <dt>Telefone</dt>
                <dd className="cm-selectable">{o.customerPhone}</dd>
              </div>
            )}
          </dl>
          {o.deliveryAddress && (
            <p className="wt-osheet__note">
              {o.channel === 'delivery' ? <Bike size={18} aria-hidden /> : <MapPin size={18} />}
              <span className="cm-selectable">{o.deliveryAddress}</span>
            </p>
          )}
          {o.notes && (
            <p className="wt-osheet__note">
              <StickyNote size={18} aria-hidden />
              <span>{o.notes}</span>
            </p>
          )}
          {o.status === 'cancelled' && o.cancelReason && (
            <p className="wt-osheet__note" data-tone="danger">
              <MessageSquareText size={18} aria-hidden />
              <span>Cancelado: {o.cancelReason}</span>
            </p>
          )}

          <ul className="wt-osheet__items" aria-label="Itens">
            {o.items.map((i) => (
              <li key={i.id} data-status={i.status}>
                <span className="wt-osheet__qty">{qtyLabel(i.quantity, i.unit)}</span>
                <span className="wt-osheet__name">
                  <strong>{i.name}</strong>
                  {i.options.length > 0 && <span>{i.options.map((op) => op.name).join(', ')}</span>}
                  {i.notes && <em>{i.notes}</em>}
                  <span className="wt-osheet__istatus" data-status={i.status}>
                    {ITEM_STATUS[i.status]}
                  </span>
                </span>
                <span className="wt-osheet__price">{brl(i.total)}</span>
              </li>
            ))}
          </ul>

          <dl className="wt-osheet__totals">
            <div>
              <dt>Itens</dt>
              <dd>{brl(o.subtotal)}</dd>
            </div>
            {surcharge > 0 && (
              <div>
                <dt>Taxa de serviço</dt>
                <dd>{brl(o.surcharge)}</dd>
              </div>
            )}
            {fee > 0 && (
              <div>
                <dt>Entrega</dt>
                <dd>{brl(o.deliveryFee)}</dd>
              </div>
            )}
            {discount > 0 && (
              <div>
                <dt>Desconto</dt>
                <dd>− {brl(o.discount)}</dd>
              </div>
            )}
            <div data-total>
              <dt>Total</dt>
              <dd>{brl(o.total)}</dd>
            </div>
          </dl>
        </div>
      )}
    </Modal>
  );
}
