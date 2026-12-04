import { useEffect, useState } from 'react';
import { useCan } from '../../app/auth';
import { Button, Modal, useToast } from '../../design-system';
import { api } from '../../lib/api';
import type { Order } from '../../lib/types';
import { CustomerPicker, type OrderCustomer } from '../customers/CustomerPicker';

/** Situação da caixa de conversas, lida uma vez por sessão da tela (muda pouco). */
let inboxCache: Promise<boolean> | null = null;

/**
 * O WhatsApp da loja está ligado e a pessoa pode abrir as conversas? (0.323: tocar no telefone do
 * cliente no pedido leva direto para a conversa dele.)
 */
export function useWhatsAppInbox(enabled: boolean) {
  const can = useCan('messaging:manage');
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!enabled || !can) return;
    inboxCache ??= api<{ available: boolean; enabled: boolean }>('/messaging/inbox/state')
      .then((s) => s.available && s.enabled)
      .catch(() => {
        inboxCache = null;
        return false;
      });
    let alive = true;
    void inboxCache.then((v) => alive && setReady(v));
    return () => {
      alive = false;
    };
  }, [enabled, can]);
  return ready && can;
}

/**
 * Trocar o cliente do pedido (0.323, pedido do David: "coloque para eu conseguir mudar o cliente
 * se eu quiser"): a mesma busca da Nova venda (recentes, busca por nome ou telefone, cadastrar
 * novo). Escolher da lista liga o pedido à ficha; só digitar um nome grava nome e telefone.
 */
export function OrderCustomerModal({
  order,
  onClose,
  onSaved,
}: {
  order: Order;
  onClose(): void;
  onSaved(o: Order): void;
}) {
  const toast = useToast();
  const [value, setValue] = useState<OrderCustomer>({
    id: order.customerId ?? null,
    name: order.customerName ?? '',
    phone: order.customerPhone ?? '',
  });
  const [busy, setBusy] = useState(false);
  const same =
    value.id === (order.customerId ?? null) &&
    value.name.trim() === (order.customerName ?? '').trim();
  const ready = !!value.id || value.name.trim().length > 0;

  async function save() {
    setBusy(true);
    try {
      const o = await api<Order>(`/orders/${order.id}/customer`, {
        method: 'PATCH',
        json: value.id
          ? { customerId: value.id }
          : { customerId: null, name: value.name.trim(), phone: value.phone || undefined },
      });
      toast('Cliente do pedido trocado', 'success');
      onSaved(o);
    } catch (e) {
      toast((e as Error).message, 'danger');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={`Cliente do pedido #${order.number}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancelar
          </Button>
          <Button loading={busy} disabled={!ready || same} onClick={() => void save()}>
            Salvar
          </Button>
        </>
      }
    >
      <div className="od-custpick">
        <CustomerPicker value={value} onChange={setValue} />
      </div>
    </Modal>
  );
}
