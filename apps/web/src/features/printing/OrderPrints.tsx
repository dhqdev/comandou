import { parsePrintLines } from '@comandou/shared';
import { ChevronDown, Maximize2, Printer } from 'lucide-react';
import {
  type CSSProperties,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { useCan } from '../../app/auth';
import { Badge, Button, Modal, useToast } from '../../design-system';
import { api } from '../../lib/api';
import { useRealtime } from '../../lib/realtime';
import type { OrderPrint } from '../../lib/types';
import { dateTime } from '../ui/format';
import { PaperText } from './PaperText';

const KIND: Record<OrderPrint['kind'], string> = {
  kitchen_ticket: 'Comanda da cozinha',
  receipt: 'Conferência de conta',
  delivery_slip: 'Via de entrega',
  test: 'Teste',
  fiscal_receipt: 'Cupom fiscal',
  kitchen_cancel: 'Item cancelado',
};
const STATUS: Record<OrderPrint['status'], [string, 'neutral' | 'info' | 'success' | 'danger']> = {
  queued: ['Na fila', 'neutral'],
  printing: ['Imprimindo', 'info'],
  done: ['Impresso', 'success'],
  failed: ['Falhou', 'danger'],
  cancelled: ['Tirado da fila', 'neutral'],
};

/** Reimpressão e 2ª via vêm marcadas no topo do papel. */
export function printKindLabel(p: OrderPrint) {
  const base = KIND[p.kind] ?? 'Impressão';
  if (/^\*\*\* (REIMPRESSÃO|2ª VIA) \*\*\*/.test(p.text)) return `${base} (de novo)`;
  return base;
}

/** Situação do papel para o selo (impresso, na fila, falhou…). */
export function printStatus(
  p: OrderPrint,
): readonly [string, 'neutral' | 'info' | 'success' | 'danger'] {
  return p.status === 'done' && p.spooled ? (['Enviado', 'info'] as const) : STATUS[p.status];
}

/**
 * Papéis do pedido (0.220): carrega uma vez e atualiza sozinho quando a impressora confirma. A
 * aba Impressões e o Histórico do pedido (0.322) usam a mesma lista.
 */
export function useOrderPrints(orderId: string) {
  const [rows, setRows] = useState<OrderPrint[] | null>(null);
  const load = useCallback(() => {
    api<OrderPrint[]>(`/orders/${orderId}/prints`)
      .then(setRows)
      .catch(() => setRows((r) => r ?? []));
  }, [orderId]);
  useEffect(() => {
    setRows(null);
    load();
  }, [load]);
  useRealtime((e) => {
    if (e.type === 'print.changed') load();
    if (e.type === 'order.changed' && e.orderId === orderId) load();
  }, load);
  return rows;
}

/** Colunas do papel (a linha mais comprida, contando a letra grande em dobro): a fonte se ajusta
 * para a bobina caber inteira na largura, sem rolar de lado. */
export function paperCols(text: string) {
  let cols = 24;
  for (const l of parsePrintLines(text)) {
    if (l.kind === 'text' || l.kind === 'bold') cols = Math.max(cols, l.text.length);
    if (l.kind === 'big') cols = Math.max(cols, l.text.length * 2);
  }
  return Math.min(cols, 64);
}

/**
 * Prévia da bobina (05/12, pedido do David: "melhore a pré-visualização e coloque um efeito para
 * expandir quando eu clicar"): o papel sai da fenda da impressora ao abrir a linha (a altura
 * abre de 0 até o tamanho do papel) e tocar nele amplia numa janela grande, que nasce do papel.
 * A fonte acompanha a largura (`--cols`), então a bobina cabe inteira no celular, no tablet e no
 * notebook.
 */
function PaperSlip({
  open,
  text,
  title,
  meta,
  action,
}: {
  open: boolean;
  text: string;
  title: string;
  meta?: string;
  action?: ReactNode;
}) {
  const [big, setBig] = useState(false);
  // A janela grande só existe depois do primeiro "Ampliar" (e fica para a animação de fechar).
  const [zoomed, setZoomed] = useState(false);
  // Só monta o papel depois da primeira abertura (lista longa de impressões não pesa).
  const [seen, setSeen] = useState(open);
  useEffect(() => {
    if (open) setSeen(true);
  }, [open]);
  // Papel comprido (mais de 22 linhas) é cortado na prévia e some suave no pé; o Ampliar mostra inteiro.
  const long = useMemo(() => text.split('\n').length > 22, [text]);
  const style = useMemo(() => ({ '--cols': paperCols(text) }) as CSSProperties, [text]);
  return (
    <div className="od-slip" data-open={open || undefined} aria-hidden={!open}>
      <div className="od-slip__clip">
        {seen && (
          <div className="od-slip__tray">
            <span className="od-slip__slot" aria-hidden />
            <button
              type="button"
              className="od-slip__paper"
              data-long={long || undefined}
              style={style}
              tabIndex={open ? 0 : -1}
              aria-label={`Ampliar a prévia: ${title}`}
              onClick={() => {
                setZoomed(true);
                setBig(true);
              }}
            >
              <PaperText text={text} className="od-slip__text" />
              <span className="od-slip__zoom" aria-hidden>
                <Maximize2 size={13} /> Toque para ampliar
              </span>
            </button>
            {action && <div className="od-prints__send">{action}</div>}
          </div>
        )}
      </div>
      {zoomed && (
        <Modal
          open={big}
          title={title}
          size="lg"
          className="od-slip-modal"
          onClose={() => setBig(false)}
          footer={action ? <div className="od-slip-modal__foot">{action}</div> : undefined}
        >
          {meta && <p className="od-slip-modal__meta">{meta}</p>}
          <div className="od-slip-modal__stage">
            <div className="od-slip__paper od-slip__paper--big" style={style}>
              <PaperText text={text} className="od-slip__text" />
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

/**
 * Impressões do pedido (0.220; aba própria em 0.322, pedido do David: "mostre as impressões,
 * uma prévia delas"): cada papel que saiu, com a hora, o quê, para onde e quem mandou. Tocar abre
 * a prévia da bobina; a mais nova já vem aberta.
 */
export function OrderPrintsList({ rows }: { rows: OrderPrint[] }) {
  const [shown, setShown] = useState<string | null>(() => rows[0]?.id ?? null);
  if (rows.length === 0)
    return (
      <p className="od-empty od-tab-empty">
        <Printer size={22} aria-hidden />
        Nada deste pedido foi para a impressora ainda.
      </p>
    );
  return (
    <ul className="od-prints__list">
      {rows.map((p) => {
        const [label, tone] = printStatus(p);
        const isOpen = shown === p.id;
        const where = p.printerLabel ?? p.target;
        return (
          <li key={p.id} className="od-prints__row" data-open={isOpen || undefined}>
            <button
              type="button"
              className="od-prints__head"
              aria-expanded={isOpen}
              onClick={() => setShown(isOpen ? null : p.id)}
            >
              <Printer size={15} aria-hidden className="od-prints__icon" />
              <span className="od-prints__main">
                <strong>{printKindLabel(p)}</strong>
                <span className="od-item__sub">
                  {[dateTime(p.createdAt), where, p.byName].filter(Boolean).join(' · ')}
                </span>
                {(p.status === 'failed' || p.status === 'cancelled') && p.lastError && (
                  <span className="od-item__sub od-prints__error">{p.lastError}</span>
                )}
              </span>
              <Badge tone={tone}>{label}</Badge>
              <ChevronDown size={16} aria-hidden className="od-prints__chev" />
            </button>
            <PaperSlip
              open={isOpen}
              text={p.text}
              title={printKindLabel(p)}
              meta={[dateTime(p.createdAt), where, p.byName, label].filter(Boolean).join(' · ')}
            />
          </li>
        );
      })}
    </ul>
  );
}

/** Papel que ainda vai sair para este pedido (0.323). */
export interface UpcomingPrint {
  key: string;
  kind: 'kitchen_ticket' | 'receipt' | 'delivery_slip';
  print: 'kitchen' | 'receipt' | 'delivery';
  target: string;
  text: string;
}

/**
 * O que ainda vai para a impressora (aba Impressões, 0.323): comanda de cada cozinha que não saiu,
 * conferência de conta e, na entrega, a via do motoboy. Atualiza junto com a lista do que já saiu.
 */
export function useUpcomingPrints(orderId: string, enabled: boolean) {
  const [data, setData] = useState<{ agent: boolean; rows: UpcomingPrint[] } | null>(null);
  const load = useCallback(() => {
    if (!enabled) return;
    api<{ agent: boolean; rows: UpcomingPrint[] }>(`/orders/${orderId}/prints/upcoming`)
      .then(setData)
      .catch(() => setData((d) => d ?? { agent: false, rows: [] }));
  }, [orderId, enabled]);
  useEffect(() => {
    load();
  }, [load]);
  useEffect(() => setData(null), [orderId]);
  useRealtime((e) => {
    if (e.type === 'print.changed') load();
    if (e.type === 'order.changed' && e.orderId === orderId) load();
  }, load);
  return { data, reload: load };
}

/**
 * Aba Impressões inteira (0.323, pedido do David: "coloque o que ainda vai ser impresso de acordo
 * com o pedido, coloque uma prévia. dai quando for impresso coloque o status como impresso"): em
 * cima, "A imprimir" com a prévia de cada papel e o botão de mandar; embaixo, o que já saiu, com a
 * situação (na fila, impresso, falhou). Mandou, o papel some de cima e aparece embaixo.
 */
export function OrderPrintsPanel({
  orderId,
  rows,
  active,
}: {
  orderId: string;
  rows: OrderPrint[];
  active: boolean;
}) {
  const { data, reload } = useUpcomingPrints(orderId, active);
  const canWrite = useCan('orders:write');
  const canManage = useCan('printing:manage');
  const can = canWrite || canManage;
  const toast = useToast();
  const [shown, setShown] = useState<string | null>(null);
  const [sending, setSending] = useState<string | null>(null);
  const upcoming = data?.rows ?? [];
  useEffect(() => {
    // Sem nada impresso ainda, o primeiro papel a sair já vem aberto.
    if (rows.length === 0 && upcoming[0] && shown === null) setShown(upcoming[0].key);
  }, [rows.length, upcoming, shown]);

  async function send(u: UpcomingPrint) {
    setSending(u.key);
    try {
      await api(`/orders/${orderId}/print`, {
        method: 'POST',
        json: { kind: u.print, ...(u.print === 'kitchen' ? { pending: true } : {}) },
      });
      toast('Enviado para a impressora', 'success');
      reload();
    } catch (e) {
      toast((e as Error).message, 'danger');
    } finally {
      setSending(null);
    }
  }

  if (upcoming.length === 0) return <OrderPrintsList rows={rows} />;
  return (
    <div className="od-prints">
      <section className="od-prints__sec" aria-label="A imprimir">
        <h4 className="od-prints__title">A imprimir</h4>
        <ul className="od-prints__list">
          {upcoming.map((u) => {
            const isOpen = shown === u.key;
            return (
              <li key={u.key} className="od-prints__row" data-open={isOpen || undefined} data-next>
                <button
                  type="button"
                  className="od-prints__head"
                  aria-expanded={isOpen}
                  onClick={() => setShown(isOpen ? null : u.key)}
                >
                  <Printer size={15} aria-hidden className="od-prints__icon" />
                  <span className="od-prints__main">
                    <strong>{KIND[u.kind]}</strong>
                    <span className="od-item__sub">{u.target}</span>
                  </span>
                  <Badge tone="warning">A imprimir</Badge>
                  <ChevronDown size={16} aria-hidden className="od-prints__chev" />
                </button>
                <PaperSlip
                  open={isOpen}
                  text={u.text}
                  title={KIND[u.kind]}
                  meta={`A imprimir · ${u.target}`}
                  action={
                    can ? (
                      data?.agent ? (
                        <Button
                          size="sm"
                          variant="secondary"
                          icon={<Printer size={15} />}
                          loading={sending === u.key}
                          disabled={!!sending}
                          onClick={() => void send(u)}
                        >
                          Imprimir agora
                        </Button>
                      ) : (
                        <span className="od-item__sub">
                          Nenhum aplicativo de impressão ligado. Configure em Impressão.
                        </span>
                      )
                    ) : undefined
                  }
                />
              </li>
            );
          })}
        </ul>
      </section>
      {rows.length > 0 && (
        <section className="od-prints__sec" aria-label="Já impressos">
          <h4 className="od-prints__title">Já saiu</h4>
          <OrderPrintsList rows={rows} />
        </section>
      )}
    </div>
  );
}
