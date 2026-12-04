import { type CSSProperties, type ReactNode, useEffect, useId, useState } from 'react';
import { Segmented, Skeleton } from '../../design-system';
import type { Order } from '../../lib/types';
import { OrderPrintsPanel, useOrderPrints } from '../printing/OrderPrints';
import { OrderTrail, useOrderTimeline } from './OrderTrail';

export type SideTab = 'conta' | 'historico' | 'impressoes';
const TABS: SideTab[] = ['conta', 'historico', 'impressoes'];
const SLIDE_MS = 300;

/**
 * Coluna do dinheiro do pedido em três abas (0.322, pedido do David: "crie outras duas subabas
 * ali, uma de histórico, outra de impressões... quando eu clicar quero que ele deslize"): Conta
 * (pagamentos e nota, ou o Fechar conta), Histórico (o percurso inteiro do pedido) e Impressões
 * (cada papel com a prévia). Trocar de aba desliza as duas para o lado, como páginas: a que sai vai
 * para um lado e a que entra vem do outro, sem se cobrir. A Conta fica montada escondida (o botão
 * de fechar do rodapé envia o formulário dela).
 */
export function OrderSideTabs({ order, account }: { order: Order; account: ReactNode }) {
  const [tab, setTab] = useState<SideTab>('conta');
  const [leaving, setLeaving] = useState<{ tab: SideTab; dir: 1 | -1 } | null>(null);
  const prints = useOrderPrints(order.id);
  const timeline = useOrderTimeline(order.id, tab === 'historico');
  const id = useId();

  useEffect(() => {
    setTab('conta');
    setLeaving(null);
  }, [order.id]);
  useEffect(() => {
    if (!leaving) return;
    const t = window.setTimeout(() => setLeaving(null), SLIDE_MS + 40);
    return () => window.clearTimeout(t);
  }, [leaving]);

  const go = (next: SideTab) => {
    if (next === tab) return;
    setLeaving({ tab, dir: TABS.indexOf(next) > TABS.indexOf(tab) ? 1 : -1 });
    setTab(next);
  };
  const panel = (k: SideTab, label: string, body: ReactNode) => {
    const state = tab === k ? 'in' : leaving?.tab === k ? 'out' : undefined;
    return (
      <div
        id={`${id}-${k}`}
        role="tabpanel"
        aria-label={label}
        className="od-tabs__panel"
        data-tab={k}
        data-state={state}
        hidden={!state}
        inert={state === 'out' || undefined}
      >
        {body}
      </div>
    );
  };

  return (
    <div className="od-tabs">
      <div className="od-tabs__bar">
        <Segmented<SideTab>
          label="Conta, histórico e impressões do pedido"
          block
          value={tab}
          onChange={go}
          options={[
            { value: 'conta', label: 'Conta' },
            { value: 'historico', label: 'Histórico' },
            {
              value: 'impressoes',
              label: 'Impressões',
              count: prints && prints.length > 0 ? prints.length : undefined,
            },
          ]}
        />
      </div>
      <div
        className="od-tabs__view"
        data-sliding={leaving ? '' : undefined}
        style={{ '--od-dir': leaving?.dir ?? 1 } as CSSProperties}
      >
        {panel('conta', 'Conta', account)}
        {panel(
          'historico',
          'Histórico',
          tab === 'historico' || leaving?.tab === 'historico' ? (
            <OrderTrail order={order} timeline={timeline} prints={prints} />
          ) : null,
        )}
        {panel(
          'impressoes',
          'Impressões',
          prints ? (
            <OrderPrintsPanel
              key={order.id}
              orderId={order.id}
              rows={prints}
              active={tab === 'impressoes' || leaving?.tab === 'impressoes'}
            />
          ) : (
            <Skeleton variant="list" />
          ),
        )}
      </div>
    </div>
  );
}
