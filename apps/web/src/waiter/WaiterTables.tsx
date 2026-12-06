import { Plus, Receipt, Search } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { Alert, Button, EmptyState, Modal, Skeleton, TextField, useToast } from '../design-system';
import { minutesSince } from '../features/ui/format';
import { STATE_LABEL, tableState } from '../features/salon/table-state';
import { api } from '../lib/api';
import { brl } from '../lib/money';
import type { DiningTable, Tab } from '../lib/types';
import { WaiterHead } from './common';
import { ServeList, useFloor } from './floor';
import { ScanTableButton, useGoTable } from './WaiterHome';

/** Campo de busca grande das telas do garçom. */
function WaiterSearch({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange(v: string): void;
}) {
  return (
    <label className="wt-search">
      <Search size={20} aria-hidden />
      <input
        placeholder="Pesquisar"
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}

/**
 * Atender › Mesas: o mapa do salão por área. Mesa livre abre direto o cardápio para o primeiro
 * pedido; ocupada abre a comanda. Os prontos para levar ficam em cima.
 */
export function WaiterTables() {
  const toast = useToast();
  const goTable = useGoTable();
  const [params, setParams] = useSearchParams();
  const { tables, error } = useFloor();
  const [search, setSearch] = useState('');

  // QR da mesa lido pela câmera do celular (fora do app) chega como ?mesa=<id>.
  const fromLink = params.get('mesa');
  useEffect(() => {
    if (!fromLink || tables === null) return;
    setParams({}, { replace: true });
    const t = tables.find((x) => x.id === fromLink);
    if (t) goTable(t);
    else toast('Mesa não encontrada', 'danger');
  }, [fromLink, tables, goTable, setParams, toast]);

  const q = search.trim().toLowerCase();
  const shown = (tables ?? []).filter(
    (t) =>
      !q ||
      t.label.toLowerCase().includes(q) ||
      `mesa ${t.label}`.toLowerCase().includes(q) ||
      (t.tabCustomer ?? '').toLowerCase().includes(q),
  );
  const counts = { free: 0, busy: 0, paying: 0 };
  for (const t of tables ?? []) counts[tableState(t)] += 1;
  const areas = useMemo(() => {
    const m = new Map<string, DiningTable[]>();
    for (const t of shown) {
      const k = t.area?.trim() || '';
      m.set(k, [...(m.get(k) ?? []), t]);
    }
    return [...m.entries()];
  }, [shown]);

  return (
    <div className="wt-page">
      <WaiterHead title="Mesas" sub={`${tables?.length ?? 0} no salão`} back="/garcom/atender">
        <ScanTableButton tables={tables} />
      </WaiterHead>

      <div className="wt-toolbar">
        <WaiterSearch label="Buscar mesa ou comanda" value={search} onChange={setSearch} />
        <div className="wt-legend" aria-label="Legenda">
          <span data-state="free">Livres {counts.free}</span>
          <span data-state="busy">Ocupadas {counts.busy}</span>
          <span data-state="paying">Em pagamento {counts.paying}</span>
        </div>
      </div>

      <ServeList />

      {error && <Alert tone="danger">{error}</Alert>}
      {tables === null ? (
        <Skeleton variant="grid" />
      ) : tables.length === 0 ? (
        <EmptyState
          mascot="sleep"
          title="Nenhuma mesa cadastrada"
          description="Peça ao gerente para cadastrar as mesas do salão. Enquanto isso, use comandas ou o delivery."
        />
      ) : shown.length === 0 ? (
        <EmptyState title="Nenhuma mesa encontrada" />
      ) : (
        areas.map(([area, list]) => (
          <section key={area || '-'} className="wt-area">
            {(areas.length > 1 || area) && (
              <h2 className="wt-area__title">
                {area || 'Salão principal'} <span>{list.length}</span>
              </h2>
            )}
            <div className="wt-grid">
              {list.map((t) => {
                const st = tableState(t);
                return (
                  <button
                    key={t.id}
                    type="button"
                    className="wt-table"
                    data-state={st}
                    onClick={() => goTable(t)}
                    aria-label={`Mesa ${t.label} ${STATE_LABEL[st].toLowerCase()}`}
                  >
                    <span className="wt-table__name">Mesa {t.label}</span>
                    {t.tabId ? (
                      <>
                        <strong className="wt-table__total">{brl(t.tabTotal)}</strong>
                        <span className="wt-table__meta">
                          {st === 'paying' ? (
                            <>
                              <Receipt size={14} aria-hidden /> pediu a conta
                            </>
                          ) : (
                            `${t.openedAt ? minutesSince(t.openedAt) : 0} min`
                          )}
                          {t.tabCustomer ? ` · ${t.tabCustomer}` : ''}
                        </span>
                      </>
                    ) : (
                      <span className="wt-table__meta">Livre · {t.seats} lugares</span>
                    )}
                  </button>
                );
              })}
            </div>
          </section>
        ))
      )}
    </div>
  );
}

/** Atender › Comandas: as abertas (de mesa e avulsas) e o botão de abrir uma avulsa. */
export function WaiterTabs() {
  const navigate = useNavigate();
  const { tabs, error } = useFloor();
  const [search, setSearch] = useState('');
  const [loose, setLoose] = useState(false);

  const q = search.trim().toLowerCase();
  const shown = (tabs ?? []).filter(
    (t) =>
      !q ||
      String(t.number).includes(q) ||
      (t.tableLabel ?? '').toLowerCase().includes(q) ||
      (t.customerName ?? '').toLowerCase().includes(q),
  );

  return (
    <div className="wt-page">
      <WaiterHead
        title="Comandas"
        sub={`${tabs?.length ?? 0} ${tabs?.length === 1 ? 'aberta' : 'abertas'}`}
        back="/garcom/atender"
      />
      <div className="wt-toolbar">
        <WaiterSearch label="Buscar comanda" value={search} onChange={setSearch} />
        <button type="button" className="wt-new-tab" onClick={() => setLoose(true)}>
          <Plus size={22} /> Abrir comanda avulsa
        </button>
      </div>

      {error && <Alert tone="danger">{error}</Alert>}
      {tabs === null ? (
        <Skeleton />
      ) : shown.length === 0 ? (
        <EmptyState
          title={tabs.length ? 'Nenhuma comanda encontrada' : 'Nenhuma comanda aberta'}
          description="Comandas abertas em mesas e avulsas aparecem aqui."
        />
      ) : (
        <div className="wt-list wt-list--tabs">
          {shown.map((t) => (
            <button
              key={t.id}
              type="button"
              className="wt-row"
              data-paying={!!t.billRequestedAt || undefined}
              onClick={() => navigate(`/garcom/comanda/${t.id}`)}
            >
              <span className="wt-row__badge">{t.number}</span>
              <span className="wt-row__text">
                <strong>{t.tableLabel ? `Mesa ${t.tableLabel}` : 'Comanda avulsa'}</strong>
                <span>
                  {t.customerName ?? `${t.orderCount} pedido(s)`} · {minutesSince(t.openedAt)} min
                  {t.billRequestedAt ? ' · pediu a conta' : ''}
                </span>
              </span>
              <strong className="wt-row__end">{brl(t.balance)}</strong>
            </button>
          ))}
        </div>
      )}

      <LooseTabModal
        open={loose}
        onClose={() => setLoose(false)}
        onOpened={(id) => navigate(`/garcom/pedido?comanda=${id}`)}
      />
    </div>
  );
}

function LooseTabModal({
  open,
  onClose,
  onOpened,
}: {
  open: boolean;
  onClose(): void;
  onOpened(id: string): void;
}) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function save() {
    setBusy(true);
    setError(null);
    try {
      const t = await api<Tab>('/tabs', {
        method: 'POST',
        json: { customerName: name || undefined },
      });
      setName('');
      onOpened(t.id);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Comanda avulsa"
      footer={
        <>
          <Button variant="secondary" size="lg" onClick={onClose}>
            Cancelar
          </Button>
          <Button size="lg" loading={busy} onClick={save}>
            Abrir e lançar pedido
          </Button>
        </>
      }
    >
      <div style={{ display: 'grid', gap: 12 }}>
        <TextField
          label="Nome do cliente (opcional)"
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={80}
        />
        {error && <Alert tone="danger">{error}</Alert>}
      </div>
    </Modal>
  );
}
