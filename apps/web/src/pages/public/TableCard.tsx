import { fromCents } from '@comandou/shared';
import { BellRing, ChevronRight, HandPlatter, QrCode, ReceiptText, Store } from 'lucide-react';
import { Link } from 'react-router';
import { brl } from '../../lib/money';
import { useStore } from './context';
import { tableOrders } from './store';

/**
 * Mesa do QR Code no layout novo (0.314, pedido do David: "o mesmo layout, só com a mesa"). No
 * lugar do "Como você vai pedir?" (sem Delivery nem Retirar: quem leu o QR Code já está sentado),
 * a mesa em destaque e os três atalhos dela: chamar o garçom, pagar a conta (Pix ou PagBank, o
 * que a loja ligou) e os pedidos da mesa (a aba "Minha mesa"). Fica no topo do Cardápio e do Início.
 */
export function TableCard() {
  const { table, menu } = useStore();
  if (!table) return null;
  const sent = tableOrders(table.id);
  const spent = sent.reduce((n, o) => n + (o.totalCents ?? 0), 0);
  const pickup = !!table.selfPickup;
  const fee = table.serviceFeePercent ? Number(table.serviceFeePercent) : 0;
  const open = menu.store.isOpen;
  // Pagar pelo celular: Pix (com comprovante ou do PagBank) e cartão pelo PagBank.
  const card = !!menu.onlinePay;
  const pix = !!menu.pix || card;
  const payHint = pix && card ? 'Pix ou cartão' : pix ? 'Pelo Pix' : 'Ver o total';
  return (
    <section className="om tc" aria-labelledby="tc-title">
      <div className="tc__head">
        <span className="tc__badge" aria-hidden>
          <small>Mesa</small>
          <strong>{table.label}</strong>
        </span>
        <span className="tc__text">
          <strong id="tc-title">Você está na Mesa {table.label}</strong>
          <small>
            {!open
              ? 'Pedidos pelo celular pausados. Chame o garçom.'
              : pickup
                ? 'Peça por aqui e avisamos quando estiver pronto no balcão.'
                : 'Peça por aqui e a gente leva até a mesa.'}
            {fee > 0 && ` Serviço de ${fee.toLocaleString('pt-BR')}%.`}
          </small>
        </span>
      </div>
      <nav className="om__modes" aria-label={`Mesa ${table.label}`}>
        <Link className="om__mode tc__act" to="/pedir/mesa">
          <span className="om__mode-ic" aria-hidden>
            <BellRing />
          </span>
          <strong>Garçom</strong>
          <small>Chamar agora</small>
        </Link>
        <Link className="om__mode tc__act" to="/pedir/mesa/conta">
          <span className="om__mode-ic" aria-hidden>
            {pix ? <QrCode /> : <ReceiptText />}
          </span>
          <strong>Pagar</strong>
          <small>{payHint}</small>
        </Link>
        <Link className="om__mode tc__act" to="/pedir/pedidos">
          <span className="om__mode-ic" aria-hidden>
            {pickup ? <Store /> : <HandPlatter />}
          </span>
          <strong>Pedidos</strong>
          <small>
            {sent.length
              ? `${sent.length} ${sent.length === 1 ? 'pedido' : 'pedidos'}`
              : 'Nada ainda'}
          </small>
        </Link>
      </nav>
      {sent.length > 0 && spent > 0 && (
        <Link className="tc__sent" to="/pedir/pedidos">
          <ReceiptText size={16} aria-hidden />
          <span>
            {sent.length === 1 ? '1 pedido enviado' : `${sent.length} pedidos enviados`} ·{' '}
            {brl(fromCents(spent))}
          </span>
          <b>
            Acompanhar <ChevronRight size={15} aria-hidden />
          </b>
        </Link>
      )}
    </section>
  );
}
