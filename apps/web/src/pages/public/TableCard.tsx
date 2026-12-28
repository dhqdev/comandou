import { BellRing, ChevronRight, HandPlatter, QrCode, ReceiptText, Store } from 'lucide-react';
import { Link } from 'react-router';
import { useStore } from './context';
import { tableFacts } from './order-rules';

/**
 * Mesa do QR Code no layout novo (0.314, pedido do David: "o mesmo layout, só com a mesa"). No
 * lugar do "Como você vai pedir?" (sem Delivery nem Retirar: quem leu o QR Code já está sentado),
 * a mesa em destaque e os três atalhos dela: chamar o garçom, pagar a conta (Pix ou PagBank, o
 * que a loja ligou) e os pedidos da mesa (a aba "Minha mesa"). Fica no topo do Cardápio e do Início.
 */
export function TableCard() {
  const { table, menu } = useStore();
  if (!table) return null;
  const t = tableFacts(menu, table);
  return (
    <section className="om tc" aria-labelledby="tc-title">
      <div className="tc__head">
        <span className="tc__badge" aria-hidden>
          <small>Mesa</small>
          <strong>{table.label}</strong>
        </span>
        <span className="tc__text">
          <strong id="tc-title">Você está na Mesa {table.label}</strong>
          <small>{t.line}</small>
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
            {t.pix ? <QrCode /> : <ReceiptText />}
          </span>
          <strong>Pagar</strong>
          <small>{t.payHint}</small>
        </Link>
        <Link className="om__mode tc__act" to="/pedir/pedidos">
          <span className="om__mode-ic" aria-hidden>
            {t.pickup ? <Store /> : <HandPlatter />}
          </span>
          <strong>Pedidos</strong>
          <small>{t.ordersHint}</small>
        </Link>
      </nav>
      {t.sent && (
        <Link className="tc__sent" to="/pedir/pedidos">
          <ReceiptText size={16} aria-hidden />
          <span>{t.sent}</span>
          <b>
            Acompanhar <ChevronRight size={15} aria-hidden />
          </b>
        </Link>
      )}
    </section>
  );
}
