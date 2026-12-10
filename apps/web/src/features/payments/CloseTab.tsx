import {
  documentProblem,
  formatBRL,
  formatDocument,
  fromCents,
  normalizeDocument,
  PAYMENT_METHODS,
  type PaymentMethod,
  toCents,
} from '@comandou/shared';
import { DOCUMENT_KEYBOARD } from '../../lib/br-format';
import {
  Banknote,
  Check,
  ChefHat,
  CircleAlert,
  CreditCard,
  Ellipsis,
  Minus,
  Plus,
  Printer,
  QrCode,
  Ticket,
  Users,
  X,
} from 'lucide-react';
import { type ReactNode, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Alert, Button, Modal, Select, TextField } from '../../design-system';
import { api, ApiError } from '../../lib/api';
import { newIdempotencyKey } from '../../lib/idempotency';
import { CASH_ONLY, isOfflineResult, offlineEnabled, reachable } from '../../lib/offline';
import type { Tab } from '../../lib/types';
import {
  cashSuggestions,
  centsOf,
  planPayments,
  resplitRows,
  type KeyedPayRow,
} from './close-math';
import { PAYMENT_METHOD_LABELS } from '../ui/format';
import { useOpenSessions } from './open-sessions';
import { printReceiptNow } from '../printing/ReceiptPreview';
import type { CloseNote } from './CloseBill';
import { CardNoteFields, cardPayload, useCardFields } from './CardNoteFields';
import './close-order.css';

const money = (cents: number) => formatBRL(cents);
const input = (cents: number) => (cents / 100).toFixed(2).replace('.', ',');
type Row = KeyedPayRow;
const newRow = (method: Row['method'], cents: number): Row => ({
  method,
  amount: input(cents),
  key: newIdempotencyKey(),
});
const METHODS: PaymentMethod[] = ['cash', 'pix', 'credit', 'debit', 'voucher', 'other'];
const METHOD_ICON: Record<PaymentMethod, ReactNode> = {
  cash: <Banknote size={18} aria-hidden />,
  pix: <QrCode size={18} aria-hidden />,
  credit: <CreditCard size={18} aria-hidden />,
  debit: <CreditCard size={18} aria-hidden />,
  voucher: <Ticket size={18} aria-hidden />,
  other: <Ellipsis size={18} aria-hidden />,
};
const METHOD_SHORT: Partial<Record<PaymentMethod, string>> = {
  cash: 'Dinheiro',
  pix: 'Pix',
  credit: 'Crédito',
  debit: 'Débito',
  voucher: 'Vale',
  other: 'Outro',
};
const pctText = (p: string) => `${Number(p).toLocaleString('pt-BR')}%`;

/**
 * Fechar conta da mesa/comanda na própria janela da mesa (01/12, pedido do David: "a mesma aba de
 * fechamento do PDV para todos, modificada para cada caso"). Mesmo desenho do Fechar conta do
 * pedido (CloseBill): a **Conta** (consumo, taxa de serviço com Tirar/Cobrar, já pago, falta
 * receber) e o **Pagamento** (dividir por pessoa, formas em botões, valor recebido com as notas
 * do cliente, outra forma, CPF na nota). Diferenças da comanda: sem frete e sem desconto (o
 * desconto é de cada pedido, no detalhe dele), sem "deixar a receber"; o botão recebe o que falta
 * (`/tabs/:id/payments`, uma linha por vez com a chave de cada uma) e fecha a comanda
 * (`/tabs/:id/close`), liberando a mesa.
 */
export function useCloseTab({
  tab,
  active,
  blocked,
  canFee,
  defaultFee,
  onFee,
  onCancel,
  onDone,
  kitchen,
}: {
  tab: Tab | null;
  active: boolean;
  /**
   * Pedidos ainda na cozinha (0.323, pedido do David: "quando eu fechar a conta da mesa, quero que
   * ele já termine automaticamente lá na cozinha e avise na tela"). Fechar pergunta antes; se a
   * pessoa confirmar, `finish` marca tudo como terminado na cozinha e a conta segue; se não, nada
   * muda (nem a cozinha nem a conta).
   */
  kitchen?: { numbers: number[]; finish(): Promise<boolean> } | null;
  /** Motivo de não poder fechar ainda (cozinha trabalhando, Pix para conferir). */
  blocked?: string | null;
  canFee: boolean;
  /** Taxa padrão do salão, para cobrar numa comanda sem taxa. */
  defaultFee: string;
  onFee(percent: string | null): Promise<void>;
  onCancel(): void;
  onDone(note: CloseNote, closed: boolean): void;
}): { form: ReactNode; actions: ReactNode } {
  const { sessions, sessionId, choose } = useOpenSessions(active);
  /** Bandeira e autorização do cartão para a nota (estado que exige ou o dono pediu). */
  const cardRule = useCardFields(active);
  const uid = useId();
  const [rows, setRows] = useState<Row[]>([]);
  const [split, setSplit] = useState(1);
  const [taxDoc, setTaxDoc] = useState('');
  const [docOpen, setDocOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feeBusy, setFeeBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const typed = useRef(false);
  /** "Terminar na cozinha?" aberto, com o que fazer depois (fechar, ou fechar e imprimir). */
  const [askKitchen, setAskKitchen] = useState<{ print: boolean } | null>(null);

  const balance = Math.max(toCents(tab?.balance ?? '0'), 0);
  const total = toCents(tab?.total ?? '0');
  const fee = toCents(tab?.serviceFee ?? '0');
  const paid = toCents(tab?.paid ?? '0');
  const consumo = total - fee;

  useEffect(() => {
    if (!active || !tab) return;
    setRows([newRow('cash', balance)]);
    setSplit(Math.max(tab.billSplitParts ?? 1, 1));
    setTaxDoc('');
    setDocOpen(false);
    setError(null);
    typed.current = false;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, tab?.id]);

  // Saldo mudou (taxa tirada, pedido novo, pagamento feito em outro aparelho): refaz as partes.
  useEffect(() => {
    if (!active || busy || typed.current) return;
    setRows((cur) => resplitRows(cur, balance, Math.max(split, 1), newIdempotencyKey));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [balance, active, busy]);

  const plan = useMemo(() => planPayments(rows, balance), [rows, balance]);
  const perPerson = split > 1 ? Math.ceil(balance / split) : null;
  // CPF ou CNPJ sem pontuação; o CNPJ novo (desde 07/2026) pode ter letras.
  const taxId = normalizeDocument(taxDoc);
  const taxError = documentProblem(taxId);

  function setRow(i: number, patch: Partial<Row>) {
    if ('amount' in patch) typed.current = true;
    setRows((cur) => cur.map((r, k) => (k === i ? { ...r, ...patch } : r)));
  }
  function addRow() {
    typed.current = true;
    setRows((cur) => [...cur, newRow('pix', plan.missing)]);
  }
  function removeRow(i: number) {
    typed.current = true;
    setRows((cur) => (cur.length > 1 ? cur.filter((_, k) => k !== i) : cur));
    setSplit((s) => (s > 1 ? s - 1 : s));
  }
  function changeSplit(n: number) {
    const next = Math.min(Math.max(n, 1), 20);
    setSplit(next);
    typed.current = false;
    setRows((cur) => resplitRows(cur, balance, next, newIdempotencyKey));
  }
  async function fee_(percent: string | null) {
    setFeeBusy(true);
    try {
      typed.current = false;
      await onFee(percent);
    } finally {
      setFeeBusy(false);
    }
  }

  const noCash = sessions !== null && sessions.length === 0;
  const payReady =
    balance === 0 ||
    (!plan.invalid && plan.excess === 0 && plan.missing === 0 && !!sessionId && !noCash);
  const ready = !!tab && !busy && !feeBusy && !blocked && !taxError && payReady;

  /** Fechar: com pedido na cozinha, pergunta antes se termina lá (0.323). */
  function close(print = false) {
    if (kitchen && kitchen.numbers.length > 0) setAskKitchen({ print });
    else void finish(print);
  }
  async function finishKitchenThenClose() {
    const print = askKitchen?.print ?? false;
    setBusy(true);
    const ok = await kitchen!.finish();
    setBusy(false);
    setAskKitchen(null);
    if (ok) await finish(print);
  }

  async function finish(print = false) {
    if (!tab) return;
    if (
      offlineEnabled() &&
      !reachable() &&
      rows.some((r, i) => !r.done && (plan.applied[i] ?? 0) > 0 && r.method !== 'cash')
    ) {
      setError(CASH_ONLY);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      if (balance > 0) {
        for (let i = 0; i < rows.length; i++) {
          const r = rows[i]!;
          const amount = plan.applied[i] ?? 0;
          if (r.done || amount <= 0) continue;
          const tendered = plan.tendered[i];
          await api(`/tabs/${tab.id}/payments`, {
            method: 'POST',
            headers: { 'Idempotency-Key': r.key },
            json: {
              cashSessionId: sessionId,
              method: r.method,
              amount: fromCents(amount),
              tendered: tendered ? fromCents(tendered) : undefined,
              taxDocument: taxId || undefined,
              ...cardPayload(r, cardRule),
            },
          });
          setRows((cur) => cur.map((x) => (x.key === r.key ? { ...x, done: true } : x)));
        }
      }
      const res = await api(`/tabs/${tab.id}/close`, { method: 'POST' });
      const offline = isOfflineResult(res);
      const troco = plan.change;
      const note: CloseNote = {
        text: offline
          ? `Conta da comanda ${tab.number} fechada neste aparelho. Sobe para a nuvem quando a internet voltar.`
          : troco > 0
            ? `Conta da comanda ${tab.number} fechada. Troco: ${money(troco)}`
            : `Conta da comanda ${tab.number} fechada`,
        tone: 'success',
      };
      if (print && !offline) {
        try {
          const where = await printReceiptNow({ kind: 'tab', id: tab.id });
          if (where === 'agent') note.text += ' · comprovante enviado para a impressora do caixa';
        } catch (e) {
          note.text += ` · o comprovante não imprimiu: ${(e as Error).message}`;
          note.tone = 'warning';
        }
      }
      onDone(note, !offline);
    } catch (e) {
      setError(
        e instanceof ApiError && e.status === 0 && !offlineEnabled()
          ? 'Sem conexão. O que não apareceu como recebido NÃO foi confirmado. Tente de novo: não haverá cobrança duplicada.'
          : (e as Error).message,
      );
    } finally {
      setBusy(false);
    }
  }

  if (!active || !tab) return { form: null, actions: null };

  const ids = {
    sum: `${uid}-sum`,
    pay: `${uid}-pay`,
    amount: `${uid}-amount`,
    split: `${uid}-split`,
  };
  const single = rows.length === 1 && !rows[0]!.done && split === 1;
  const only = rows[0];
  const quick = single && only?.method === 'cash' && balance > 0 ? cashSuggestions(balance) : [];
  const nOrders = tab.orders?.length ?? 0;

  const status: { tone: 'success' | 'warning' | 'danger'; text: string } = blocked
    ? { tone: 'warning', text: 'Ainda não dá para fechar' }
    : balance === 0
      ? { tone: 'success', text: 'Conta paga' }
      : noCash
        ? { tone: 'danger', text: 'Nenhum caixa aberto' }
        : plan.invalid
          ? { tone: 'danger', text: 'Confira os valores' }
          : plan.excess > 0
            ? { tone: 'danger', text: `Passou ${money(plan.excess)} do total` }
            : plan.missing > 0
              ? { tone: 'danger', text: `Falta ${money(plan.missing)}` }
              : plan.change > 0
                ? { tone: 'warning', text: `Troco ${money(plan.change)}` }
                : { tone: 'success', text: 'Valor certo' };

  const form = (
    <div className="cb">
      <section className="cb-card" aria-labelledby={ids.sum}>
        <header className="cb-card__head">
          <h3 id={ids.sum} className="cb-card__title">
            Conta
          </h3>
          <span className="cb-card__sub">
            {nOrders} {nOrders === 1 ? 'pedido' : 'pedidos'}
          </span>
          <button type="button" className="cb-link" disabled={busy} onClick={onCancel}>
            Agora não
          </button>
        </header>
        <div className="cb-ledger">
          <div className="cb-ledger__row">
            <span className="cb-ledger__label">Consumo</span>
            <span className="cb-ledger__val">{money(consumo)}</span>
          </div>
          {(tab.serviceFeePercent || Number(defaultFee) > 0) && (
            <div className="cb-ledger__row">
              <span className="cb-ledger__label">
                Taxa de serviço{tab.serviceFeePercent ? ` (${pctText(tab.serviceFeePercent)})` : ''}
              </span>
              {canFee && (
                <button
                  type="button"
                  className="cb-perk__x"
                  disabled={busy || feeBusy}
                  onClick={() => void fee_(tab.serviceFeePercent ? null : defaultFee)}
                >
                  {tab.serviceFeePercent ? 'Tirar' : `Cobrar ${pctText(defaultFee)}`}
                </button>
              )}
              <span className="cb-ledger__val">
                {tab.serviceFeePercent ? `+ ${money(fee)}` : money(0)}
              </span>
            </div>
          )}
          {paid > 0 && (
            <div className="cb-ledger__row">
              <span className="cb-ledger__label">Já pago</span>
              <span className="cb-ledger__val" data-good>
                − {money(paid)}
              </span>
            </div>
          )}
          <div className="cb-ledger__row cb-ledger__row--total">
            <span className="cb-ledger__label">{paid > 0 ? 'Falta receber' : 'Total'}</span>
            <span className="cb-ledger__val">{money(balance)}</span>
          </div>
        </div>
        <p className="cb-hint">
          {tab.tableLabel
            ? `Ao fechar, a mesa ${tab.tableLabel} fica livre. `
            : 'Ao fechar, a comanda sai do salão. '}
          Desconto é de cada pedido: abra o pedido na lista.
        </p>
        {blocked && <Alert tone="warning">{blocked}</Alert>}
      </section>

      {balance > 0 && (
        <section className="cb-card" aria-labelledby={ids.pay}>
          <header className="cb-card__head">
            <h3 id={ids.pay} className="cb-card__title">
              Pagamento
            </h3>
            <div className="cb-split" role="group" aria-labelledby={ids.split}>
              <span id={ids.split} className="cb-split__label">
                <Users size={15} aria-hidden /> Dividir
              </span>
              <span className="cb-stepper">
                <button
                  type="button"
                  aria-label="Menos uma pessoa"
                  disabled={split <= 1 || busy}
                  onClick={() => changeSplit(split - 1)}
                >
                  <Minus size={15} aria-hidden />
                </button>
                <input
                  aria-label="Pessoas"
                  inputMode="numeric"
                  value={split}
                  disabled={busy}
                  onChange={(e) => changeSplit(Number(e.target.value.replace(/\D/g, '')) || 1)}
                />
                <button
                  type="button"
                  aria-label="Mais uma pessoa"
                  disabled={split >= 20 || busy}
                  onClick={() => changeSplit(split + 1)}
                >
                  <Plus size={15} aria-hidden />
                </button>
              </span>
            </div>
          </header>
          {noCash ? (
            <Alert tone="warning">Nenhum caixa aberto para receber pagamentos.</Alert>
          ) : (
            (sessions?.length ?? 0) > 1 && (
              <label className="cm-field">
                <span className="cm-label">Caixa</span>
                <Select
                  className="cm-input"
                  value={sessionId}
                  onChange={(e) => choose(e.target.value)}
                >
                  {(sessions ?? []).map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.registerName} · sessão {s.number}
                    </option>
                  ))}
                </Select>
              </label>
            )
          )}
          {perPerson !== null && (
            <p className="cb-per">
              <b className="cb-num">{money(perPerson)}</b> por pessoa · {split} pessoas
            </p>
          )}
          {single && only ? (
            <>
              <div className="cb-methods" role="radiogroup" aria-label="Meio de pagamento 1">
                {METHODS.map((m) => (
                  <button
                    key={m}
                    type="button"
                    role="radio"
                    className="cb-method"
                    aria-checked={only.method === m}
                    title={PAYMENT_METHOD_LABELS[m]}
                    disabled={busy}
                    onClick={() => setRow(0, { method: m })}
                  >
                    {METHOD_ICON[m]}
                    <span>{METHOD_SHORT[m] ?? PAYMENT_METHOD_LABELS[m]}</span>
                  </button>
                ))}
              </div>
              <div className="cb-amount">
                <label htmlFor={ids.amount}>Valor recebido</label>
                <span
                  className="cb-in cb-in--lg"
                  data-invalid={centsOf(only.amount) === null || undefined}
                >
                  <i aria-hidden>R$</i>
                  <input
                    id={ids.amount}
                    inputMode="decimal"
                    value={only.amount}
                    disabled={busy}
                    aria-invalid={centsOf(only.amount) === null || undefined}
                    onChange={(e) => setRow(0, { amount: e.target.value })}
                  />
                </span>
                {quick.length > 0 && (
                  <div className="cb-quick" role="group" aria-label="Notas do cliente">
                    <button
                      type="button"
                      aria-pressed={centsOf(only.amount) === balance}
                      disabled={busy}
                      onClick={() => setRow(0, { amount: input(balance) })}
                    >
                      Exato
                    </button>
                    {quick.map((v) => (
                      <button
                        key={v}
                        type="button"
                        aria-pressed={centsOf(only.amount) === v}
                        disabled={busy}
                        onClick={() => setRow(0, { amount: input(v) })}
                      >
                        {money(v).replace(',00', '')}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <CardNoteFields
                row={only}
                rule={cardRule}
                disabled={busy}
                onChange={(p) => setRow(0, p)}
              />
            </>
          ) : (
            <ul className="cb-rows" aria-label="Meios de pagamento">
              {rows.map((r, i) => (
                <li key={r.key} className="cb-row" data-done={r.done || undefined}>
                  <span className="cb-row__who">
                    {split > 1 ? `Pessoa ${i + 1}` : `Pagamento ${i + 1}`}
                  </span>
                  <Select
                    className="cm-input"
                    aria-label={`Meio de pagamento ${i + 1}`}
                    value={r.method}
                    disabled={r.done || busy}
                    onChange={(e) => setRow(i, { method: e.target.value as Row['method'] })}
                  >
                    {PAYMENT_METHODS.map((m) => (
                      <option key={m} value={m}>
                        {PAYMENT_METHOD_LABELS[m]}
                      </option>
                    ))}
                  </Select>
                  <span className="cb-in" data-invalid={centsOf(r.amount) === null || undefined}>
                    <i aria-hidden>R$</i>
                    <input
                      inputMode="decimal"
                      aria-label={`Valor ${i + 1}`}
                      value={r.amount}
                      disabled={r.done || busy}
                      aria-invalid={centsOf(r.amount) === null || undefined}
                      onChange={(e) => setRow(i, { amount: e.target.value })}
                    />
                  </span>
                  {r.done ? (
                    <span className="cb-row__ok">
                      <Check size={14} aria-hidden /> Recebido
                    </span>
                  ) : (
                    <button
                      type="button"
                      className="cb-row__x"
                      aria-label={`Tirar pagamento ${i + 1}`}
                      title="Tirar"
                      disabled={rows.length <= 1 || busy}
                      onClick={() => removeRow(i)}
                    >
                      <X size={15} aria-hidden />
                    </button>
                  )}
                  <CardNoteFields
                    row={r}
                    n={i + 1}
                    rule={cardRule}
                    disabled={r.done || busy}
                    onChange={(p) => setRow(i, p)}
                  />
                </li>
              ))}
            </ul>
          )}
          {plan.excess > 0 && (
            <Alert tone="warning">
              Só dinheiro pode passar do total (vira troco). Ajuste os valores.
            </Alert>
          )}
          <button type="button" className="cb-addpay" disabled={busy} onClick={addRow}>
            <Plus size={16} aria-hidden /> Outra forma de pagamento
          </button>
          {(docOpen || !!taxDoc) && (
            <TextField
              label="CPF/CNPJ na nota (opcional)"
              {...DOCUMENT_KEYBOARD}
              placeholder="Só se o cliente pedir"
              value={taxDoc}
              maxLength={18}
              disabled={busy}
              autoFocus={docOpen && !taxDoc}
              onChange={(e) => setTaxDoc(e.target.value)}
              onBlur={() => taxId && !taxError && setTaxDoc(formatDocument(taxId))}
              error={taxError}
            />
          )}
          <div className="cb-more">
            {!docOpen && !taxDoc && (
              <button
                type="button"
                className="cb-link2"
                disabled={busy}
                onClick={() => setDocOpen(true)}
              >
                <Plus size={14} aria-hidden /> CPF na nota
              </button>
            )}
          </div>
        </section>
      )}
      {error && <Alert tone="danger">{error}</Alert>}
    </div>
  );

  const actions = (
    <div className="cb-actions">
      <p className="cb-status" data-tone={status.tone} role="status">
        {status.tone === 'success' ? (
          <Check size={16} aria-hidden />
        ) : (
          <CircleAlert size={16} aria-hidden />
        )}
        {status.text}
      </p>
      <div className="cb-actions__btns">
        <Button
          variant="secondary"
          className="cb-print"
          icon={<Printer size={18} />}
          disabled={!ready}
          aria-label="Fechar e imprimir"
          title="Recebe, fecha a comanda e imprime o comprovante na hora"
          onClick={() => close(true)}
        >
          <span className="cb-print__text">Fechar e imprimir</span>
        </Button>
        <Button className="cb-close" loading={busy} disabled={!ready} onClick={() => close()}>
          Fechar conta {balance > 0 && <span className="cb-close__amt">{money(balance)}</span>}
        </Button>
      </div>
    </div>
  );

  const nk = kitchen?.numbers ?? [];
  const kitchenAsk = (
    <Modal
      open={!!askKitchen}
      onClose={() => !busy && setAskKitchen(null)}
      title="Terminar na cozinha?"
      footer={
        <>
          <Button variant="secondary" disabled={busy} onClick={() => setAskKitchen(null)}>
            Agora não
          </Button>
          <Button
            icon={<ChefHat size={17} />}
            loading={busy}
            onClick={() => void finishKitchenThenClose()}
          >
            Terminar e fechar a conta
          </Button>
        </>
      }
    >
      <p className="cb-kitchen-ask">
        {nk.length === 1
          ? `O pedido #${nk[0]} ainda está na cozinha.`
          : `Os pedidos ${nk.map((n) => `#${n}`).join(', ')} ainda estão na cozinha.`}{' '}
        Fechando a conta, {nk.length === 1 ? 'ele vai' : 'eles vão'} como{' '}
        <strong>terminado{nk.length === 1 ? '' : 's'}</strong> na cozinha e{' '}
        {nk.length === 1 ? 'sai' : 'saem'} da tela de lá. Se preferir esperar, toque em Agora não:
        nada muda.
      </p>
    </Modal>
  );

  return {
    form: (
      <>
        {form}
        {kitchenAsk}
      </>
    ),
    actions,
  };
}
