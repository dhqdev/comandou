import { Bike, ChevronRight, ShoppingBag } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { EmptyState, Skeleton } from '../design-system';
import { api } from '../lib/api';
import { useDebounced, useRealtime } from '../lib/realtime';
import type { Order } from '../lib/types';
import { WaiterHead } from './common';
import { WaiterOrderCard, WaiterOrderSheet } from './order-card';

/**
 * Atender › Delivery: dois cartões grandes (Delivery e Para levar) que abrem o cardápio, e
 * embaixo os pedidos de entrega e de retirada que o garçom lançou hoje.
 */
export function WaiterDelivery() {
  const navigate = useNavigate();
  const [orders, setOrders] = useState<Order[] | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const load = useCallback(async () => {
    const from = new Date();
    from.setHours(0, 0, 0, 0);
    const list = await api<Order[]>(
      `/orders?mine=true&limit=200&from=${encodeURIComponent(from.toISOString())}`,
    ).catch(() => null);
    setOrders((list ?? []).filter((o) => o.channel === 'delivery' || o.channel === 'pickup'));
  }, []);
  const reload = useDebounced(load);
  useEffect(() => {
    void load();
  }, [load]);
  useRealtime((e) => {
    if (e.type === 'order.changed') reload();
  }, load);
  const open = orders?.find((o) => o.id === openId) ?? null;

  return (
    <div className="wt-page">
      <WaiterHead title="Delivery" sub="Entrega ou para levar" back="/garcom/atender" />
      <div className="wt-hub wt-hub--two">
        <button
          type="button"

          className="wt-hub__card"
          onClick={() => navigate('/garcom/pedido?tipo=delivery')}
        >
          <span className="wt-hub__icon" aria-hidden>
            <Bike />
          </span>
          <span className="wt-hub__text">
            <strong>Delivery</strong>
            <span className="wt-hub__lines">
              <span>Entrega no endereço do cliente</span>
            </span>
          </span>
          <ChevronRight className="wt-hub__go" size={24} aria-hidden />
        </button>
        <button
          type="button"

          className="wt-hub__card"
          onClick={() => navigate('/garcom/pedido?tipo=retirada')}
        >
          <span className="wt-hub__icon" aria-hidden>
            <ShoppingBag />
          </span>
          <span className="wt-hub__text">
            <strong>Para levar</strong>
            <span className="wt-hub__lines">
              <span>Cliente retira no balcão</span>
            </span>
          </span>
          <ChevronRight className="wt-hub__go" size={24} aria-hidden />
        </button>
      </div>

      <section className="wt-section">
        <h2 className="wt-section__title">
          Lançados por você hoje <span>{orders?.length || ''}</span>
        </h2>
        {orders === null ? (
          <Skeleton variant="cards" rows={2} />
        ) : orders.length === 0 ? (
          <EmptyState
            title="Nenhum delivery hoje"
            description="Os pedidos de entrega e para levar que você lançar aparecem aqui."
          />
        ) : (
          <div className="wt-olist">
            {orders.map((o) => (
              <WaiterOrderCard key={o.id} o={o} onOpen={() => setOpenId(o.id)} />
            ))}
          </div>
        )}
      </section>
      <WaiterOrderSheet o={open} onClose={() => setOpenId(null)} />
    </div>
  );
}
