import {
  ClipboardList,
  CloudOff,
  Download,
  ExternalLink,
  FileText,
  FileX2,
  RefreshCw,
  Search,
} from 'lucide-react';
import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ListRow,
  Modal,
  NeedsYou,
  Skeleton,
  TABLET_MQ,
  TextField,
  useDevice,
  useMedia,
  type NeedItem,
  useToast,
} from '../../design-system';
import { useCan } from '../../app/auth';
import { downloadFile } from '../../lib/download';
import {
  fold,
  ListTable,
  ListToolbar,
  useListView,
  type ListField,
  type ListSort,
  type ListTab,
} from '../../features/list-view';
import { api } from '../../lib/api';
import { brl } from '../../lib/money';
import { useDebounced, useRealtime } from '../../lib/realtime';
import type { FiscalDocument, FiscalKind } from '../../lib/types';
import { DocumentDetail } from './DocumentDetail';
import { fiscalDay, fiscalNeeds, whenShort } from './fiscal-day';

const OrderDetailModal = lazy(() =>
  import('../../features/orders/OrderDetailModal').then((m) => ({ default: m.OrderDetailModal })),
);
import {
  CHANNEL_LABEL,
  docTitle,
  FiscalHead,
  FISCAL_STATUS,
  fmtDateTime,
  StatusBadge,
} from './common';

/** Ordem fixa: a nota mais nova primeiro. Sem o "Ordenar por" na barra (pedido do David, 0.339.1). */
const SORTS: ListSort<FiscalDocument>[] = [
  { key: 'when', label: 'Quando', get: (d) => d.authorizedAt ?? d.createdAt },
];

/** Lista de NFC-e ou de NF-e, no estilo do caixa: filtro por situação, período e busca. */
export function DocumentsList({ kind }: { kind: FiscalKind }) {
  const navigate = useNavigate();
  // O contador só lê: não emite nem liga a emissão, então o vazio não fala desses botões.
  const canEmit = useCan('fiscal:emit');
  const [docs, setDocs] = useState<FiscalDocument[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      setDocs(await api<FiscalDocument[]>(`/fiscal/documents?kind=${kind}&limit=1000`));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [kind]);
  useEffect(() => {
    setDocs(null);
    void load();
  }, [load]);
  const reload = useDebounced(load);
  useRealtime((e) => {
    if (e.type === 'fiscal.changed') reload();
  }, load);

  const fields = useMemo<ListField<FiscalDocument>[]>(
    () => [
      {
        key: 'status',
        label: 'Situação',
        value: (d) => d.status,
        options: Object.entries(FISCAL_STATUS)
          .filter(([k]) => k !== 'discarded' && (kind === 'nfe' || k !== 'draft'))
          .map(([value, [label]]) => ({ value, label })),
        pinned: true,
      },
      {
        key: 'when',
        label: 'Período',
        kind: 'date',
        // A mesma data da coluna "Quando" (emissão; sem emissão, criação).
        date: (d) => d.authorizedAt ?? d.createdAt,
        dateNote: 'A data é a da emissão (ou da criação, se a nota não saiu).',
        pinned: true,
      },
      {
        key: 'channel',
        label: 'Venda',
        value: (d) => d.orderChannel,
        options: Object.entries(CHANNEL_LABEL).map(([value, label]) => ({ value, label })),
      },
      {
        key: 'env',
        label: 'Ambiente',
        value: (d) => d.environment,
        options: [
          { value: 'producao', label: 'Produção' },
          { value: 'homologacao', label: 'Homologação (teste)' },
        ],
      },
    ],
    [kind],
  );
  const tabs = useMemo<ListTab[]>(
    () => [
      { id: 'all', label: 'Todas', filters: {} as Record<string, string[]> },
      { id: 'ok', label: 'Emitidas', filters: { status: ['authorized'] } },
      { id: 'err', label: 'Com erro', filters: { status: ['error', 'rejected'] } },
      ...(kind === 'nfe'
        ? [{ id: 'draft', label: 'Rascunhos', filters: { status: ['draft'] } }]
        : []),
      { id: 'cancel', label: 'Canceladas', filters: { status: ['cancelled', 'cancelling'] } },
    ],
    [kind],
  );
  const lv = useListView({
    id: `fiscal-${kind}`,
    rows: docs,
    fields,
    tabs,
    search: (d) =>
      fold(
        `${d.number ?? ''} ${d.accessKey ?? ''} ${d.orderNumber} ${d.recipientName ?? ''} ${d.recipient?.cpf ?? ''} ${d.recipient?.cnpj ?? ''}`,
      ),
    sorts: SORTS,
  });
  const shown = lv.visible ?? [];
  const label = kind === 'nfe' ? 'NF-e' : 'NFC-e';
  // Celular e tablet (redesenho de 30/11): o que precisa de você em cima, o dia em três números e
  // uma nota por linha com a situação escrita. No tablet deitado, a nota abre no painel ao lado.
  const device = useDevice();
  const compact = device !== 'desktop';
  const tablet = useMedia(TABLET_MQ);
  const wide = useMedia('(min-width: 861px)');
  const split = compact && tablet && wide;
  const [sel, setSel] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  /** Pedido da nota aberto por cima da lista (número do pedido na tabela). */
  const [orderOpen, setOrderOpen] = useState<string | null>(null);
  const picked = split ? (shown.find((d) => d.id === sel) ?? shown[0] ?? null) : null;
  const open = (d: FiscalDocument) => (split ? setSel(d.id) : navigate(`/fiscal/nota/${d.id}`));
  const needs = useMemo(() => fiscalNeeds(docs ?? [], label), [docs, label]);
  const day = useMemo(() => fiscalDay(docs ?? []), [docs]);
  const rows = (
    <div className="cm-list fi-rows">
      {shown.map((d) => (
        <ListRow
          key={d.id}
          className="fi-lrow"
          title={`${label} ${d.number ?? 'sem número'}`}
          meta={device === 'phone' ? `#${d.orderNumber}` : undefined}
          sub={[
            CHANNEL_LABEL[d.orderChannel] ?? d.orderChannel,
            whenShort(d.authorizedAt ?? d.createdAt),
            d.recipientName ?? 'Consumidor',
            d.environment === 'homologacao' ? 'teste' : null,
          ]
            .filter(Boolean)
            .join(' · ')}
          side={
            <>
              <span className="cm-money fi-lrow__value">{brl(d.total)}</span>
              <StatusBadge status={d.status} />
            </>
          }
          selected={picked?.id === d.id}
          onOpen={() => open(d)}
          // O pedido da nota abre direto pelo número (05/12, pedido do David).
          action={
            <Button
              variant="secondary"
              size="sm"
              className="fi-lrow__order"
              icon={<ClipboardList size={16} />}
              aria-label={`Abrir o pedido #${d.orderNumber}`}
              onClick={() => setOrderOpen(d.orderId)}
            >
              {device === 'phone' ? null : `#${d.orderNumber}`}
            </Button>
          }
        />
      ))}
    </div>
  );

  return (
    <div className="fi-page">
      <FiscalHead
        title={label}
        error={error}
        actions={
          <>
            <Button
              variant="secondary"
              icon={<Download size={16} />}
              onClick={() => setExporting(true)}
            >
              Exportar XMLs
            </Button>
            {/* No celular e no tablet a lista já se atualiza sozinha (tempo real): sem o botão. */}
            {!compact && (
              <Button variant="ghost" icon={<RefreshCw size={16} />} onClick={() => void load()}>
                Atualizar
              </Button>
            )}
          </>
        }
      >
        {kind === 'nfe'
          ? 'Nota fiscal de produto (modelo 55), com o cliente identificado: CNPJ, endereço e inscrição estadual. Abra pelo detalhe de um pedido pago (botão "NF-e"), confira o rascunho e emita.'
          : 'Cupom fiscal do consumidor (modelo 65), emitido a partir dos pedidos pagos. Recusou? Abra a nota, veja o motivo em palavras simples, corrija e reemita.'}
      </FiscalHead>
      {compact && docs && docs.length > 0 && (
        <>
          <NeedsYou
            items={needs.map((n): NeedItem => ({
              key: n.key,
              icon: n.kind === 'fix' ? <FileX2 /> : <CloudOff />,
              tone: n.kind === 'fix' ? 'danger' : 'warning',
              title: n.title,
              sub: n.sub,
              action: (
                <Button variant="secondary" onClick={() => open(n.doc)}>
                  {n.label}
                </Button>
              ),
            }))}
            empty="Nenhuma nota recusada ou esperando"
          />
          <dl className="fi-day" aria-label="Hoje">
            <div>
              <dt>{day.count === 1 ? 'emitida hoje' : 'emitidas hoje'}</dt>
              <dd>{day.count}</dd>
            </div>
            <div>
              <dt>em notas</dt>
              <dd className="cm-money">{brl(day.total)}</dd>
            </div>
            <div>
              <dt>em contingência</dt>
              <dd>{day.contingency}</dd>
            </div>
          </dl>
        </>
      )}
      <Card bodyless>
        <ListToolbar
          lv={lv}
          searchLabel={`Buscar ${label}`}
          searchHint="número, chave, pedido ou cliente"
          summary={`${shown.length} ${shown.length === 1 ? 'nota' : 'notas'}`}
        />
        {docs === null ? (
          <div className="cm-card__body">
            <Skeleton variant="table" />
          </div>
        ) : docs.length === 0 ? (
          <EmptyState
            icon={<FileText size={20} />}
            title={`Nenhuma ${label} ainda`}
            description={
              !canEmit
                ? 'As notas aparecem aqui assim que o restaurante emitir.'
                : kind === 'nfe'
                  ? 'No detalhe de um pedido pago, use "Emitir NF-e" para abrir o rascunho.'
                  : 'No detalhe de um pedido pago, use "Emitir NFC-e". Ou ligue a emissão automática em Configuração.'
            }
          />
        ) : shown.length === 0 ? (
          <EmptyState
            icon={<Search size={20} />}
            title="Nada por aqui"
            description="Nenhuma nota com esses filtros."
          />
        ) : split ? (
          <div className="cm-psplit">
            <div className="cm-psplit__list">{rows}</div>
            <div className="cm-psplit__panel fi-panel">
              {picked && <DocumentDetail key={picked.id} id={picked.id} embedded />}
            </div>
          </div>
        ) : compact ? (
          rows
        ) : (
          <ListTable>
            <table className="cm-table lv-table fi-table">
              <thead>
                <tr>
                  <th>Nota</th>
                  <th>Situação</th>
                  <th>Quando</th>
                  <th>Venda</th>
                  <th>Cliente</th>
                  <th className="cm-num">Valor</th>
                  <th className="fi-table__cupom">
                    <span className="cm-sr-only">Cupom</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {shown.map((d) => (
                  <tr
                    key={d.id}
                    className="fi-row"
                    tabIndex={0}
                    onClick={() => navigate(`/fiscal/nota/${d.id}`)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') navigate(`/fiscal/nota/${d.id}`);
                    }}
                  >
                    <td>
                      <strong>{docTitle(d)}</strong>
                      {d.environment === 'homologacao' && (
                        <div>
                          <Badge tone="warning">homologação</Badge>
                        </div>
                      )}
                    </td>
                    <td>
                      <StatusBadge status={d.status} />
                      {d.status === 'authorized' && d.contingency && !d.contingencySettledAt && (
                        <div>
                          <Badge tone="warning">contingência pendente</Badge>
                        </div>
                      )}
                      {d.issues[0] && d.status !== 'authorized' && (
                        <div className="cm-hint fi-row__why">{d.issues[0].title}</div>
                      )}
                    </td>
                    <td>{fmtDateTime(d.authorizedAt ?? d.createdAt)}</td>
                    <td>
                      {CHANNEL_LABEL[d.orderChannel] ?? d.orderChannel}
                      <span className="cm-hint"> · </span>
                      <button
                        type="button"
                        className="link-btn fi-order-link"
                        aria-label={`Abrir o pedido #${d.orderNumber}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          setOrderOpen(d.orderId);
                        }}
                        onKeyDown={(e) => e.stopPropagation()}
                      >
                        #{d.orderNumber}
                      </button>
                    </td>
                    <td>{d.recipientName ?? <span className="cm-hint">Consumidor</span>}</td>
                    <td className="cm-num">{brl(d.total)}</td>
                    <td className="fi-table__cupom">
                      {d.danfeUrl && ['authorized', 'cancelled'].includes(d.status) && (
                        <a
                          href={d.danfeUrl}
                          target="_blank"
                          rel="noreferrer noopener"
                          onClick={(e) => e.stopPropagation()}
                          onKeyDown={(e) => e.stopPropagation()}
                        >
                          {kind === 'nfe' ? 'Abrir DANFE' : 'Abrir cupom'}{' '}
                          <ExternalLink size={13} aria-hidden />
                        </a>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ListTable>
        )}
      </Card>
      <ExportModal open={exporting} kind={kind} onClose={() => setExporting(false)} />
      {orderOpen && (
        <Suspense fallback={null}>
          <OrderDetailModal orderId={orderOpen} onClose={() => setOrderOpen(null)} />
        </Suspense>
      )}
    </div>
  );
}

const isoDay = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/**
 * Exportar os XMLs do período num .zip (o contador pede todo mês). Começa no mês corrente; o
 * atalho "Mês passado" é o mais pedido. As canceladas vão numa pasta separada do .zip.
 */
function ExportModal({
  open,
  kind,
  onClose,
}: {
  open: boolean;
  kind: FiscalKind;
  onClose(): void;
}) {
  const toast = useToast();
  const today = new Date();
  const [from, setFrom] = useState(() =>
    isoDay(new Date(today.getFullYear(), today.getMonth(), 1)),
  );
  const [to, setTo] = useState(() => isoDay(today));
  const [status, setStatus] = useState<'' | 'authorized' | 'cancelled'>('');
  const [busy, setBusy] = useState(false);
  const label = kind === 'nfe' ? 'NF-e' : 'NFC-e';
  const lastMonth = () => {
    const a = new Date(today.getFullYear(), today.getMonth() - 1, 1);
    const b = new Date(today.getFullYear(), today.getMonth(), 0);
    setFrom(isoDay(a));
    setTo(isoDay(b));
  };
  const thisMonth = () => {
    setFrom(isoDay(new Date(today.getFullYear(), today.getMonth(), 1)));
    setTo(isoDay(today));
  };
  async function go() {
    setBusy(true);
    try {
      const qs = new URLSearchParams({ kind, from, to, ...(status ? { status } : {}) });
      await downloadFile(`/api/v1/fiscal/xml-export?${qs}`, `XMLs-${label}.zip`);
      toast('XMLs baixados', 'success');
      onClose();
    } catch (e) {
      toast((e as Error).message, 'danger');
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Exportar XMLs de ${label}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            icon={<Download size={16} />}
            loading={busy}
            disabled={!from || !to || from > to}
            onClick={go}
          >
            Baixar .zip
          </Button>
        </>
      }
    >
      <div className="fi-export">
        <div className="chips" role="group" aria-label="Período pronto">
          <button type="button" className="chip" onClick={thisMonth}>
            Este mês
          </button>
          <button type="button" className="chip" onClick={lastMonth}>
            Mês passado
          </button>
        </div>
        <div className="fi-export__dates">
          <TextField
            label="De"
            type="date"
            value={from}
            max={to}
            onChange={(e) => setFrom(e.target.value)}
          />
          <TextField
            label="Até"
            type="date"
            value={to}
            min={from}
            onChange={(e) => setTo(e.target.value)}
          />
        </div>
        <label className="cm-field">
          <span className="cm-label">Quais notas</span>
          <select
            className="cm-input"
            value={status}
            onChange={(e) => setStatus(e.target.value as typeof status)}
          >
            <option value="">Autorizadas e canceladas</option>
            <option value="authorized">Só autorizadas</option>
            <option value="cancelled">Só canceladas</option>
          </select>
        </label>
        <p className="cm-hint">
          Um arquivo .zip com um XML por nota, como o contador pede. As canceladas ficam na pasta
          “canceladas”.
        </p>
      </div>
    </Modal>
  );
}
