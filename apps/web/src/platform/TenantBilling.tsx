import { BLOCK_LABELS, INVOICE_KIND_LABELS, INVOICE_LABELS } from '@comandou/shared';
import { FormEvent, useState } from 'react';
import { Alert, Button, TextField, useToast, Skeleton } from '../design-system';
import { api } from '../lib/api';
import { brl, parseBrlInput } from '../lib/money';
import { AdminInvoice, day, INVOICE_LEVEL } from './BillingPage';
import { useLoad } from './OverviewPages';
import { Dot, Tag } from './ui';

interface View {
  billing: { enabled: boolean; auto: boolean; environment?: string; blockAfterDays: number };
  subscription: {
    billingMode: 'manual' | 'asaas';
    accessUntil: string | null;
    daysLeft: number | null;
    blockOn: string | null;
    blockReason: 'payment' | 'contract' | null;
    blockedAt: string | null;
    priceMonthly: string;
    /** Preço do plano (o padrão) e se este restaurante tem mensalidade própria (0.349). */
    planPrice?: string;
    customPrice?: boolean;
    scheduledPlan?: { name: string; priceMonthly: string; startsAt: string | null } | null;
  } | null;
  payment?: {
    method: 'pix' | 'boleto' | 'card' | null;
    card: { brand: string; last4: string; holderName: string; savedBy?: string | null } | null;
  };
  invoices: AdminInvoice[];
  contract: {
    number: string | null;
    validUntil: string | null;
    daysLeft: number | null;
    phase: string;
    blockOn: string | null;
    renewal: { number: string; status: string; sentTo: string | null } | null;
  };
}

/**
 * Aba Assinatura do restaurante no painel: cobrança automática ou manual, até quando está
 * liberado, bloqueio, contrato anual e as faturas (gerar, conferir, baixar, cancelar).
 */
export function TenantBillingPanel({
  tenantId,
  revision = 0,
  onChanged,
}: {
  tenantId: string;
  /** Muda quando a assinatura é salva acima: recarrega o "Liberado até" e as faturas. */
  revision?: number;
  onChanged?(): void;
}) {
  const toast = useToast();
  const data = useLoad<View | null>(`/platform/billing/tenants/${tenantId}`, [revision]);
  const [busy, setBusy] = useState<string | null>(null);
  const [manual, setManual] = useState(false);
  const [form, setForm] = useState({ description: '', amount: '', dueDate: '' });
  // Mensalidade própria (0.349): null = fechado; texto = editando.
  const [price, setPrice] = useState<string | null>(null);
  const v = data.data;
  if (data.error) return <Alert tone="danger">{data.error}</Alert>;
  if (v === null && !data.error) return <Skeleton variant="detail" />;
  if (!v) return null;
  const s = v.subscription;

  async function act(
    key: string,
    path: string,
    ok: string,
    init: { method: string; json?: unknown } = { method: 'POST' },
  ) {
    setBusy(key);
    try {
      const n = await api<View>(path, init);
      data.setData(n);
      toast(ok, 'success');
      onChanged?.();
      return true;
    } catch (e) {
      toast((e as Error).message, 'danger');
      return false;
    } finally {
      setBusy(null);
    }
  }
  async function createManual(e: FormEvent) {
    e.preventDefault();
    const amount = parseBrlInput(form.amount) ?? form.amount;
    if (
      await act('manual', `/platform/billing/tenants/${tenantId}/invoices`, 'Cobrança criada', {
        method: 'POST',
        json: { ...form, amount },
      })
    ) {
      setManual(false);
      setForm({ description: '', amount: '', dueDate: '' });
    }
  }

  async function savePrice(e: FormEvent) {
    e.preventDefault();
    const value = parseBrlInput(price ?? '');
    if (value === null) return toast('Valor inválido. Exemplo: 350,00', 'danger');
    if (
      await act('price', `/platform/billing/tenants/${tenantId}/price`, 'Mensalidade salva', {
        method: 'PUT',
        json: { price: value },
      })
    )
      setPrice(null);
  }

  const actions = s && (
    <div className="adm-subs__actions">
      {v.billing.enabled && (
        <Button size="sm" variant="ghost" onClick={() => setManual((x) => !x)}>
          Cobrança avulsa
        </Button>
      )}
      {v.billing.auto && (
        <Button
          size="sm"
          variant="secondary"
          loading={busy === 'charge'}
          onClick={() =>
            act('charge', `/platform/billing/tenants/${tenantId}/charge`, 'Mensalidade gerada')
          }
        >
          Gerar mensalidade agora
        </Button>
      )}
      <Button
        size="sm"
        variant="secondary"
        loading={busy === 'mode'}
        onClick={() =>
          act('mode', `/platform/billing/tenants/${tenantId}/mode`, 'Modo de cobrança salvo', {
            method: 'PUT',
            json: { mode: s.billingMode === 'asaas' ? 'manual' : 'asaas' },
          })
        }
      >
        {s.billingMode === 'asaas' ? 'Passar para manual' : 'Ligar cobrança automática'}
      </Button>
    </div>
  );

  return (
    <section className="adm-panel adm-billing">
      <header className="adm-panel__head adm-subs__head">
        <span>Cobrança</span>
        {actions}
      </header>
      <div className="adm-subs__body">
        {!s ? (
          <p className="adm-subs__note">Sem assinatura: escolha o plano acima.</p>
        ) : (
          <>
            {s.blockReason && (
              <Alert tone="danger">
                Bloqueado desde {day(s.blockedAt)}: {BLOCK_LABELS[s.blockReason]}. O restaurante só
                consulta e paga. Libera sozinho quando o pagamento é confirmado
                {s.blockReason === 'contract' ? ' (aqui: quando o contrato novo é assinado)' : ''}.
              </Alert>
            )}
            <dl className="adm-subs__facts">
              <div>
                <dt>Modo</dt>
                <dd>
                  <Tag level={s.billingMode === 'asaas' ? 'ok' : 'off'}>
                    {s.billingMode === 'asaas' ? 'automática (Asaas)' : 'manual'}
                  </Tag>
                  {s.billingMode === 'asaas' && !v.billing.enabled && (
                    <span className="adm-subs__note">cobrança desligada em Cobrança</span>
                  )}
                </dd>
              </div>
              <div>
                <dt>Mensalidade</dt>
                <dd>
                  {price === null ? (
                    <>
                      <span className="adm-subs__price">
                        <strong>{brl(s.priceMonthly)}</strong> por mês
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setPrice(brl(s.priceMonthly).replace(/^R\$\s*/, ''))}
                        >
                          Mudar
                        </Button>
                      </span>
                      <span className="adm-subs__note">
                        {s.customPrice
                          ? `Valor só deste restaurante (o padrão do plano é ${brl(s.planPrice ?? '0')})`
                          : 'Padrão do plano'}
                      </span>
                    </>
                  ) : (
                    <form className="adm-subs__price-form" onSubmit={savePrice}>
                      <TextField
                        label="Valor por mês (R$)"
                        inputMode="decimal"
                        value={price}
                        autoFocus
                        onChange={(e) => setPrice(e.target.value)}
                      />
                      <div className="adm-subs__price-actions">
                        <Button size="sm" type="submit" loading={busy === 'price'}>
                          Salvar
                        </Button>
                        {s.customPrice && (
                          <Button
                            size="sm"
                            variant="secondary"
                            disabled={busy === 'price'}
                            onClick={async () => {
                              if (
                                await act(
                                  'price',
                                  `/platform/billing/tenants/${tenantId}/price`,
                                  'Voltou ao padrão do plano',
                                  { method: 'PUT', json: { price: null } },
                                )
                              )
                                setPrice(null);
                            }}
                          >
                            Usar o padrão ({brl(s.planPrice ?? '0')})
                          </Button>
                        )}
                        <Button size="sm" variant="ghost" onClick={() => setPrice(null)}>
                          Cancelar
                        </Button>
                      </div>
                      <span className="adm-subs__note">
                        Vale a partir da próxima mensalidade. A que já foi gerada não muda.
                      </span>
                    </form>
                  )}
                </dd>
              </div>
              <div>
                <dt>Liberado até</dt>
                <dd>
                  <strong>{day(s.accessUntil)}</strong>
                  {s.daysLeft !== null && (
                    <span className="adm-subs__note">
                      {s.daysLeft === 1 ? 'falta 1 dia' : `faltam ${s.daysLeft} dias`}
                      {s.blockOn &&
                        v.billing.auto &&
                        !s.blockReason &&
                        ` · bloqueia em ${day(s.blockOn)} sem pagamento`}
                    </span>
                  )}
                </dd>
              </div>
              {s.billingMode === 'asaas' && (
                <div>
                  <dt>Pagamento</dt>
                  <dd>
                    {v.payment?.method === 'card' && v.payment.card ? (
                      <>
                        <span>
                          Cartão automático · {v.payment.card.brand} •••• {v.payment.card.last4}
                        </span>
                        <span className="adm-subs__note">
                          {v.payment.card.holderName}
                          {v.payment.card.savedBy
                            ? `, cadastrado por ${v.payment.card.savedBy}`
                            : ''}
                        </span>
                      </>
                    ) : v.payment?.method === 'boleto' ? (
                      'Boleto: o restaurante paga cada fatura'
                    ) : (
                      'Pix: a fatura sai sozinha antes do fim e o restaurante paga'
                    )}
                  </dd>
                </div>
              )}
              {s.scheduledPlan && (
                <div>
                  <dt>Troca agendada</dt>
                  <dd>
                    <span>
                      {s.scheduledPlan.name} a partir de {day(s.scheduledPlan.startsAt)}
                    </span>
                    <span className="adm-subs__note">
                      {brl(s.scheduledPlan.priceMonthly)} por mês, já na mensalidade desse período
                    </span>
                  </dd>
                </div>
              )}
              <div>
                <dt>Contrato</dt>
                <dd>
                  <span>
                    {v.contract.validUntil
                      ? `${v.contract.number} até ${day(v.contract.validUntil)}`
                      : 'Nenhum assinado'}{' '}
                    {v.contract.phase === 'renewal' && <Tag level="warn">renovar</Tag>}
                    {v.contract.phase === 'expired' && (
                      <Tag level="bad">vencido, bloqueia em {day(v.contract.blockOn)}</Tag>
                    )}
                  </span>
                  {v.contract.renewal && (
                    <span className="adm-subs__note">Novo {v.contract.renewal.number} enviado</span>
                  )}
                </dd>
              </div>
            </dl>
            {manual && (
              <form className="adm-subs__fields adm-subs__manual" onSubmit={createManual}>
                <TextField
                  label="Descrição"
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  required
                />
                <TextField
                  label="Valor (R$)"
                  inputMode="decimal"
                  value={form.amount}
                  onChange={(e) =>
                    setForm({ ...form, amount: e.target.value.replace(/[^\d,.]/g, '') })
                  }
                  required
                />
                <TextField
                  label="Vencimento"
                  type="date"
                  value={form.dueDate}
                  onChange={(e) => setForm({ ...form, dueDate: e.target.value })}
                  required
                />
                <div className="adm-subs__foot adm-subs__wide">
                  <Button type="button" variant="ghost" onClick={() => setManual(false)}>
                    Cancelar
                  </Button>
                  <Button type="submit" loading={busy === 'manual'}>
                    Criar cobrança
                  </Button>
                </div>
              </form>
            )}
          </>
        )}
      </div>
      <div className="adm-subs__listhead">
        Faturas <span>{v.invoices.length}</span>
      </div>
      <div className="adm-rows">
        {v.invoices.map((i) => {
          const open = i.status === 'pending' || i.status === 'overdue';
          return (
            <div key={i.id} className="adm-row adm-invoice">
              <Dot level={INVOICE_LEVEL[i.status]} />
              <span className="adm-row__main">
                <span className="adm-row__title">
                  {INVOICE_KIND_LABELS[i.kind]} · {brl(i.amount)}
                </span>
                <span className="adm-row__meta">
                  {INVOICE_LABELS[i.status]} · vence {day(i.dueDate)}
                  {i.paidAt
                    ? ` · paga ${day(i.paidAt)}${i.billingType ? ` (${i.billingType.toLowerCase()})` : ''}`
                    : ''}
                  {!i.sent && open ? ' · ainda não enviada ao Asaas' : ''}
                </span>
                {i.lastError && open && (
                  <span className="adm-row__meta adm-invoice__error">{i.lastError}</span>
                )}
              </span>
              {(i.invoiceUrl || open) && (
                <span className="adm-invoice__acts">
                  {i.invoiceUrl && (
                    <a
                      href={i.invoiceUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="cm-btn cm-btn--ghost cm-btn--sm"
                    >
                      Abrir
                    </a>
                  )}
                  {open && (
                    <>
                      <Button
                        size="sm"
                        variant="ghost"
                        loading={busy === `s${i.id}`}
                        onClick={() =>
                          act(
                            `s${i.id}`,
                            `/platform/billing/invoices/${i.id}/sync`,
                            'Conferido no Asaas',
                          )
                        }
                      >
                        Conferir
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        loading={busy === `p${i.id}`}
                        onClick={() =>
                          confirm(
                            'Marcar como paga (recebido fora do Asaas)? Isso libera o acesso.',
                          ) &&
                          act(
                            `p${i.id}`,
                            `/platform/billing/invoices/${i.id}/paid`,
                            'Fatura baixada',
                          )
                        }
                      >
                        Baixar
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        loading={busy === `c${i.id}`}
                        onClick={() =>
                          confirm('Cancelar esta fatura também no Asaas?') &&
                          act(
                            `c${i.id}`,
                            `/platform/billing/invoices/${i.id}/cancel`,
                            'Fatura cancelada',
                          )
                        }
                      >
                        Cancelar
                      </Button>
                    </>
                  )}
                </span>
              )}
            </div>
          );
        })}
        {v.invoices.length === 0 && <div className="adm-empty">Nenhuma fatura.</div>}
      </div>
    </section>
  );
}
