import { MapPin, MessageCircle, MoreHorizontal, Navigation, Phone, Printer } from 'lucide-react';
import { Button, DetailPanel, Sheet } from '../../design-system';
import { PAYMENT_METHOD_LABELS } from '../../features/ui/format';
import {
  channelText,
  minutesAgo,
  nextStep,
  stageOf,
  STAGES,
} from '../../features/orders/order-flow';
import { maskPhone } from '../../lib/br-format';
import { brl } from '../../lib/money';
import type { Order } from '../../lib/types';

const hhmm = (iso: string) =>
  new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
const onlyDigits = (s: string) => s.replace(/\D/g, '');
const qty = (q: string) => {
  const n = Number(q);
  return Number.isInteger(n) ? `${n}×` : `${n.toLocaleString('pt-BR')} kg`;
};

export interface OrderActions {
  busy: boolean;
  onStep(o: Order): void;
  onReject(o: Order): void;
  onMore(o: Order): void;
  onOpenTable(o: Order): void;
}

export function orderTitle(o: Order) {
  return (
    <span className="osh__title">
      #{o.number}
      {o.source === 'online' && <span className="osh__tag">Cardápio online</span>}
      {o.source === 'app' && <span className="osh__tag">Aplicativo</span>}
    </span>
  );
}
export function orderSubtitle(o: Order) {
  const min = minutesAgo(o.createdAt);
  return `${channelText(o)} · feito às ${hhmm(o.createdAt)} · ${min < 1 ? 'agora' : `há ${min} min`}`;
}

/** Pé do pedido: Mais ações (…), Recusar (em análise) e o próximo passo. */
export function OrderFoot({
  order: o,
  busy,
  onStep,
  onReject,
  onMore,
}: OrderActions & { order: Order }) {
  const s = nextStep(o);
  const label =
    s?.label === 'Aceitar' ? 'Aceitar pedido' : s?.label === 'Pronto' ? 'Marcar pronto' : s?.label;
  return (
    <div className="osh__foot">
      <Button
        variant="secondary"
        className="osh__more"
        aria-label="Mais ações"
        title="Mais ações"
        icon={<MoreHorizontal size={20} />}
        onClick={() => onMore(o)}
      />
      {o.status === 'awaiting' && (
        <Button variant="secondary" className="osh__reject" onClick={() => onReject(o)}>
          Recusar
        </Button>
      )}
      {s && (
        <Button variant="primary" icon={s.icon} loading={busy} onClick={() => onStep(o)}>
          {label}
        </Button>
      )}
    </div>
  );
}

/**
 * Miolo do pedido aberto (folha no celular, painel no tablet): as 4 etapas em barrinhas, cliente
 * com Ligar e WhatsApp, endereço com Rota, itens, observação, totais e a forma de pagamento. Sem
 * ícones em bolinhas coloridas. No tablet, cliente e entrega ficam lado a lado.
 */
export function OrderBody({
  order: o,
  onOpenTable,
}: {
  order: Order;
  onOpenTable(o: Order): void;
}) {
  const stage = stageOf(o);
  const at = STAGES.findIndex((s) => s.key === stage);
  const phone = o.customerPhone ? onlyDigits(o.customerPhone) : '';
  const wa = phone ? (phone.startsWith('55') ? phone : `55${phone}`) : '';
  const pay = o.paymentHint ? PAYMENT_METHOD_LABELS[o.paymentHint] : null;
  const paid = Number(o.balance) <= 0;
  const route =
    o.deliveryLat && o.deliveryLng
      ? `https://www.google.com/maps/dir/?api=1&destination=${o.deliveryLat},${o.deliveryLng}`
      : o.deliveryAddress
        ? `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(o.deliveryAddress)}`
        : '';
  return (
    <div className="osh">
      <ol className="osh__steps" aria-label="Etapa do pedido">
        {STAGES.filter((x) => o.channel === 'delivery' || x.key !== 'saiu').map((x, i) => (
          <li key={x.key} data-done={i <= at || undefined} aria-current={i === at || undefined}>
            <span aria-hidden />
            {x.key === 'prontos' ? 'Pronto' : x.label}
          </li>
        ))}
      </ol>

      <div className="osh__pair">
        {(o.customerName || phone) && (
          <section className="osh__who">
            <div className="osh__grow">
              <span className="osh__cap">Cliente</span>
              <b>{o.customerName ?? 'Cliente'}</b>
              {o.customerPhone && <span>{maskPhone(o.customerPhone)}</span>}
            </div>
            {phone && (
              <div className="osh__contact">
                <a className="osh__round" href={`tel:${phone}`} aria-label="Ligar">
                  <Phone size={20} />
                  <span>Ligar</span>
                </a>
                <a
                  className="osh__round"
                  href={`https://wa.me/${wa}`}
                  target="_blank"
                  rel="noreferrer"
                  aria-label="WhatsApp"
                >
                  <MessageCircle size={20} />
                  <span>WhatsApp</span>
                </a>
              </div>
            )}
          </section>
        )}

        {o.channel === 'delivery' && o.deliveryAddress && (
          <section className="osh__addr">
            <MapPin size={20} aria-hidden className="osh__pin" />
            <div className="osh__grow">
              <span className="osh__cap">Entrega</span>
              <p>{o.deliveryAddress}</p>
            </div>
            <a
              className="cm-btn cm-btn--ghost osh__route"
              href={route}
              target="_blank"
              rel="noreferrer"
            >
              <Navigation size={18} aria-hidden /> Rota
            </a>
          </section>
        )}
        {o.channel === 'table' && o.tableLabel && (
          <section className="osh__addr">
            <div className="osh__grow">
              <span className="osh__cap">Mesa</span>
              <p>
                Mesa {o.tableLabel}
                {o.tabNumber ? ` · comanda ${o.tabNumber}` : ''}
              </p>
            </div>
            <Button variant="ghost" onClick={() => onOpenTable(o)}>
              Ver mesa
            </Button>
          </section>
        )}
      </div>

      <section className="osh__items">
        <h3>
          Itens{' '}
          <span>
            {o.items.length} {o.items.length === 1 ? 'item' : 'itens'}
          </span>
        </h3>
        <ul>
          {o.items.map((i) => (
            <li key={i.id} data-off={i.status === 'cancelled' || undefined}>
              <span className="osh__q">{qty(i.quantity)}</span>
              <span className="osh__grow">
                <b>{i.name}</b>
                {(i.options.length > 0 || i.notes) && (
                  <small>
                    {[...i.options.map((x) => x.name), i.notes].filter(Boolean).join(' · ')}
                  </small>
                )}
              </span>
              <span className="cm-money">{brl(i.total)}</span>
            </li>
          ))}
        </ul>
        {o.notes && <p className="osh__note">{o.notes}</p>}
      </section>

      <section className="osh__totals">
        <p>
          <span>Subtotal</span>
          <span className="cm-money">{brl(o.subtotal)}</span>
        </p>
        {Number(o.deliveryFee) > 0 && (
          <p>
            <span>Entrega</span>
            <span className="cm-money">{brl(o.deliveryFee)}</span>
          </p>
        )}
        {Number(o.discount) > 0 && (
          <p>
            <span>Desconto</span>
            <span className="cm-money">−{brl(o.discount)}</span>
          </p>
        )}
        <p className="osh__total">
          <span>Total</span>
          <span className="cm-money">{brl(o.total)}</span>
        </p>
        <p className="osh__pay" data-paid={paid || undefined}>
          <span aria-hidden />
          {paid
            ? 'Pago'
            : `A pagar${o.channel === 'delivery' ? ' na entrega' : ''}${pay ? ` · ${pay}` : ''}`}
        </p>
      </section>
    </div>
  );
}

/**
 * Pedido aberto no celular (redesenho de 30/11): folha grande que sobe por cima da lista (puxar
 * para baixo fecha e a lista fica onde estava). Pé: Mais ações (…), Recusar e o próximo passo;
 * Imprimir e o resto ficam em Mais ações (a janela completa de sempre, OrderDetailModal).
 */
export function OrderSheet({
  order: o,
  onClose,
  ...act
}: OrderActions & { order: Order | null; onClose(): void }) {
  return (
    <Sheet
      open={!!o}
      size="lg"
      onClose={onClose}
      title={o ? orderTitle(o) : ''}
      subtitle={o ? orderSubtitle(o) : undefined}
      footer={o ? <OrderFoot order={o} {...act} /> : undefined}
    >
      {o && <OrderBody order={o} onOpenTable={act.onOpenTable} />}
    </Sheet>
  );
}

/** O mesmo pedido no painel ao lado da lista (tablet): troca o conteúdo na hora, sem animação. */
export function OrderPanel({ order: o, ...act }: OrderActions & { order: Order | null }) {
  if (!o)
    return (
      <aside className="cm-panel onow__none">
        <p>Escolha um pedido na lista.</p>
      </aside>
    );
  return (
    <DetailPanel
      label={`Pedido ${o.number}`}
      title={orderTitle(o)}
      subtitle={orderSubtitle(o)}
      actions={
        <Button
          variant="ghost"
          aria-label="Imprimir e mais ações"
          title="Imprimir e mais ações"
          icon={<Printer size={20} />}
          onClick={() => act.onMore(o)}
        />
      }
      footer={<OrderFoot order={o} {...act} />}
    >
      <OrderBody order={o} onOpenTable={act.onOpenTable} />
    </DetailPanel>
  );
}
