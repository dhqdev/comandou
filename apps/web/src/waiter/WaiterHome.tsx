import { Bike, ChevronRight, LayoutGrid, Receipt, ScanLine } from 'lucide-react';
import { type ReactNode, useCallback, useState } from 'react';
import { useNavigate } from 'react-router';
import { Alert, Bone, useToast } from '../design-system';
import { useAuth } from '../app/auth';
import { QrScanner } from '../features/ui/QrScanner';
import { tableFromQr, tableState } from '../features/salon/table-state';
import type { DiningTable } from '../lib/types';
import { WaiterHead } from './common';
import { ServeList, useFloor } from './floor';

/** Bom dia / Boa tarde / Boa noite, pela hora do aparelho. */
function greeting(now = new Date()) {
  const h = now.getHours();
  return h < 5 ? 'Boa noite' : h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite';
}

/** Abre a mesa: livre vai direto ao cardápio; ocupada abre a comanda. */
export function useGoTable() {
  const navigate = useNavigate();
  return useCallback(
    (t: DiningTable) => {
      if (t.tabId) navigate(`/garcom/comanda/${t.tabId}`);
      else navigate(`/garcom/pedido?mesa=${t.id}`);
    },
    [navigate],
  );
}

/** Botão do topo que lê o QR Code colado na mesa e abre a mesa. */
export function ScanTableButton({ tables }: { tables: DiningTable[] | null }) {
  const toast = useToast();
  const goTable = useGoTable();
  const [scan, setScan] = useState(false);
  return (
    <>
      <button
        type="button"
        className="wt-icon-btn"
        aria-label="Escanear QR da mesa"
        onClick={() => setScan(true)}
      >
        <ScanLine size={22} />
      </button>
      <QrScanner
        open={scan}
        onClose={() => setScan(false)}
        title="Escanear mesa"
        hint="Aponte para o QR Code colado na mesa."
        onResult={(text) => {
          setScan(false);
          const t = tableFromQr(text, tables ?? []);
          if (t) goTable(t);
          else toast('Este QR Code não é de uma mesa deste restaurante', 'danger');
        }}
      />
    </>
  );
}

/**
 * Aba Atender (início do garçom, pedido do David em 06/12): três cartões grandes, Mesas,
 * Comandas e Delivery, que abrem cada parte; embaixo, os pedidos prontos para levar à mesa.
 */
export function WaiterHome() {
  const navigate = useNavigate();
  const { me } = useAuth();
  const isWaiter = me?.user.role === 'waiter';
  const { tables, tabs, error } = useFloor();
  const first = me?.user.name?.split(' ')[0];

  const counts = { free: 0, busy: 0, paying: 0 };
  for (const t of tables ?? []) counts[tableState(t)] += 1;
  const tabsPaying = (tabs ?? []).filter((t) => t.billRequestedAt).length;

  return (
    <div className="wt-page wt-home">
      <WaiterHead
        title="Atender"
        sub={first ? `${greeting()}, ${first}` : greeting()}
        back={isWaiter ? undefined : '/mesas'}
      >
        <ScanTableButton tables={tables} />
      </WaiterHead>

      {error && <Alert tone="danger">{error}</Alert>}

      <div className="wt-hub">
        <HubCard
          icon={<LayoutGrid />}
          title="Mesas"
          onClick={() => navigate('/garcom/mesas')}
          loading={tables === null}
          lines={
            tables && tables.length === 0 ? (
              <span>Nenhuma mesa cadastrada</span>
            ) : (
              <>
                <span data-state="free">{counts.free} livres</span>
                <span data-state="busy">{counts.busy} ocupadas</span>
                {counts.paying > 0 && <span data-state="paying">{counts.paying} na conta</span>}
              </>
            )
          }
        />
        <HubCard
          icon={<Receipt />}
          title="Comandas"
          onClick={() => navigate('/garcom/comandas')}
          loading={tabs === null}
          lines={
            <>
              <span>
                {tabs?.length ?? 0} {tabs?.length === 1 ? 'aberta' : 'abertas'}
              </span>
              {tabsPaying > 0 && <span data-state="paying">{tabsPaying} pediram a conta</span>}
            </>
          }
        />
        <HubCard
          icon={<Bike />}
          title="Delivery"
          onClick={() => navigate('/garcom/delivery')}
          lines={<span>Entrega ou para levar</span>}
        />
      </div>

      <ServeList />
    </div>
  );
}

function HubCard({
  icon,
  title,
  lines,
  loading,
  onClick,
}: {
  icon: ReactNode;
  title: string;
  lines: ReactNode;
  loading?: boolean;
  onClick(): void;
}) {
  return (
    <button type="button" className="wt-hub__card" onClick={onClick}>
      <span className="wt-hub__icon" aria-hidden>
        {icon}
      </span>
      <span className="wt-hub__text">
        <strong>{title}</strong>
        <span className="wt-hub__lines">{loading ? <Bone w={140} h={16} /> : lines}</span>
      </span>
      <ChevronRight className="wt-hub__go" size={24} aria-hidden />
    </button>
  );
}
