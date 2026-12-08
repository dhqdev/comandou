import {
  BLOCK_LABELS,
  SUBSCRIPTION_LABELS,
  type InvoiceKind,
  type InvoiceStatus,
} from '@comandou/shared';
import { FormEvent, useState } from 'react';
import { Link } from 'react-router';
import { Alert, Button, Card, TextField, useToast, Skeleton } from '../design-system';
import { api } from '../lib/api';
import { brl } from '../lib/money';
import { CalendarSection } from './BillingCalendar';
import { useLoad } from './OverviewPages';
import { KeyInUse } from './credentials/KeyInUse';
import { PixSection } from './BillingPix';
import { Dot, Level, Section, Tag } from './ui';

interface Settings {
  enabled: boolean;
  environment: 'sandbox' | 'production';
  hasApiKey: boolean;
  keyReadable: boolean;
  keyConfigured: boolean;
  hasWebhookToken: boolean;
  webhookRegistered: boolean;
  invoiceDaysBefore: number;
  blockAfterDays: number;
  upgradeDueDays: number;
  contractRenewalDays: number;
  contractGraceDays: number;
  cardEnabled: boolean;
  salesContact: string;
  accountName: string | null;
  lastCycleAt: string | null;
  lastCycleError: string | null;
}

interface TenantRow {
  id: string;
  name: string;
  slug: string;
  planName: string;
  priceMonthly: string;
  status: keyof typeof SUBSCRIPTION_LABELS;
  billingMode: 'manual' | 'asaas';
  accessUntil: string | null;
  daysLeft: number | null;
  blockedAt: string | null;
  blockReason: 'payment' | 'contract' | null;
  contractValidUntil: string | null;
  contractPhase: 'none' | 'valid' | 'renewal' | 'expired' | 'blocked';
}

export interface AdminInvoice {
  id: string;
  kind: InvoiceKind;
  description: string;
  amount: string;
  dueDate: string;
  status: InvoiceStatus;
  invoiceUrl: string | null;
  billingType: string | null;
  paidAt: string | null;
  sent: boolean;
  lastError: string | null;
  environment: string | null;
  createdAt: string;
  tenantId?: string;
  tenantName?: string;
}

interface Overview {
  settings: Settings;
  webhookPath: string;
  totals: {
    open: string;
    overdue: string;
    paidMonth: string;
    openCount: number;
    overdueCount: number;
  };
  tenants: TenantRow[];
  invoices: AdminInvoice[];
  events: {
    id: string;
    event: string;
    paymentId: string | null;
    receivedAt: string;
    processedAt: string | null;
    error: string | null;
  }[];
}

export const INVOICE_LEVEL: Record<InvoiceStatus, Level> = {
  pending: 'warn',
  paid: 'ok',
  overdue: 'bad',
  cancelled: 'off',
  refunded: 'off',
};
export const day = (iso: string | null | undefined) =>
  iso ? new Date(iso.length === 10 ? `${iso}T12:00:00` : iso).toLocaleDateString('pt-BR') : '—';

function tenantLevel(t: TenantRow): Level {
  if (t.blockReason) return 'bad';
  if (t.status === 'past_due' || t.contractPhase === 'expired') return 'warn';
  if (t.billingMode === 'manual') return 'off';
  return 'ok';
}

/**
 * Cobrança (0.358, enxuta a pedido do David): avisos do Asaas, calendário, clientes, Pix direto
 * (QR Code na chave do Comandou, sem o Asaas, com os "Já paguei" para conferir) e os ajustes.
 */
export function BillingPage() {
  const data = useLoad<Overview>('/platform/billing');
  const o = data.data;
  if (data.error) return <Alert tone="danger">{data.error}</Alert>;
  if (!o) return <Skeleton variant="page" />;
  return (
    <>
      <Notices s={o.settings} />
      <CalendarSection />
      <TenantsSection o={o} />
      <PixSection />
      <SettingsSection o={o} onSaved={(n) => data.setData(n)} />
    </>
  );
}

/** Só o que pede ação: Asaas desligado, webhook faltando ou o último ciclo com erro. */
function Notices({ s }: { s: Settings }) {
  if (s.enabled && s.webhookRegistered && !s.lastCycleError) return null;
  return (
    <div className="adm-notices">
      {!s.enabled && (
        <Alert tone="info">
          Cobrança automática pelo Asaas desligada. Com a chave cadastrada em{' '}
          <Link to="/credenciais#cred-asaas">Credenciais</Link>, ligue em Configurações. O Pix
          direto abaixo funciona sem o Asaas.
        </Alert>
      )}
      {s.enabled && !s.webhookRegistered && (
        <Alert tone="warning">
          Webhook do Asaas não cadastrado: sem ele, o pagamento só é visto no ciclo ou no botão
          Conferir. Cadastre em <Link to="/credenciais#cred-asaas">Credenciais › Asaas</Link>.
        </Alert>
      )}
      {s.lastCycleError && <Alert tone="warning">Último ciclo: {s.lastCycleError}</Alert>}
    </div>
  );
}

function TenantsSection({ o }: { o: Overview }) {
  return (
    <Section title="Clientes" sub={`${o.tenants.length} com assinatura`}>
      <div className="adm-panel">
        <div className="adm-rows">
          {o.tenants.map((t) => (
            <Link key={t.id} to={`/restaurantes/${t.id}`} className="adm-row">
              <Dot level={tenantLevel(t)} />
              <span className="adm-row__main">
                <span className="adm-row__title">
                  {t.name}
                  {t.blockReason && (
                    <>
                      {' '}
                      <Tag level="bad">bloqueado: {BLOCK_LABELS[t.blockReason]}</Tag>
                    </>
                  )}
                </span>
                <span className="adm-row__meta">
                  {t.planName} · {brl(t.priceMonthly)} · {SUBSCRIPTION_LABELS[t.status]} ·{' '}
                  {t.billingMode === 'asaas' ? 'automática' : 'manual'}
                  {t.contractValidUntil ? ` · contrato até ${day(t.contractValidUntil)}` : ''}
                </span>
              </span>
              <span className="adm-row__side">
                {t.accessUntil ? (t.daysLeft ? `${t.daysLeft} dia(s)` : 'vencido') : 'sem prazo'}
                <br />
                <small>{t.accessUntil ? `até ${day(t.accessUntil)}` : ''}</small>
              </span>
            </Link>
          ))}
          {o.tenants.length === 0 && <div className="adm-empty">Nenhuma assinatura.</div>}
        </div>
      </div>
    </Section>
  );
}

type Form = {
  enabled: boolean;
  invoiceDaysBefore: string;
  blockAfterDays: string;
  upgradeDueDays: string;
  contractRenewalDays: string;
  contractGraceDays: string;
  cardEnabled: boolean;
  salesContact: string;
};
const toForm = (s: Settings): Form => ({
  enabled: s.enabled,
  invoiceDaysBefore: String(s.invoiceDaysBefore),
  blockAfterDays: String(s.blockAfterDays),
  upgradeDueDays: String(s.upgradeDueDays),
  contractRenewalDays: String(s.contractRenewalDays),
  contractGraceDays: String(s.contractGraceDays),
  cardEnabled: s.cardEnabled,
  salesContact: s.salesContact ?? '',
});

/** Linha do tempo de exemplo com os números do formulário (vencimento no dia 10). */
function example(f: Form) {
  const before = Number(f.invoiceDaysBefore || 0);
  const grace = Number(f.blockAfterDays || 0);
  const sent = 10 - before;
  const sentDay = sent >= 1 ? `dia ${sent}` : `dia ${30 + sent} do mês anterior`;
  return (
    <>
      Exemplo com os números abaixo: se o cliente pagou até o dia 10, a fatura chega no{' '}
      <strong>{sentDay}</strong>, vence no <strong>dia 10</strong> e, sem pagamento,{' '}
      {grace ? (
        <>
          o acesso é bloqueado no <strong>dia {10 + grace}</strong>
        </>
      ) : (
        'o acesso é bloqueado logo depois do dia 10'
      )}
      .
    </>
  );
}

function SettingsSection({ o, onSaved }: { o: Overview; onSaved(n: Overview): void }) {
  const toast = useToast();
  const s = o.settings;
  const [f, setF] = useState<Form>(() => toForm(s));
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof Form) => (v: string | boolean) => setF((x) => ({ ...x, [k]: v }));
  const num = (k: keyof Form) => (e: { target: { value: string } }) =>
    set(k)(e.target.value.replace(/\D/g, ''));

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy('save');
    setError(null);
    try {
      const n = await api<Overview>('/platform/billing/settings', {
        method: 'PUT',
        json: {
          enabled: f.enabled,
          // Ambiente e chave do Asaas ficam em Super Admin › Credenciais.
          environment: s.environment,
          invoiceDaysBefore: Number(f.invoiceDaysBefore || 0),
          blockAfterDays: Number(f.blockAfterDays || 0),
          upgradeDueDays: Number(f.upgradeDueDays || 0),
          contractRenewalDays: Number(f.contractRenewalDays || 0),
          contractGraceDays: Number(f.contractGraceDays || 0),
          cardEnabled: f.cardEnabled,
          salesContact: f.salesContact.trim(),
        },
      });
      onSaved(n);
      setF(toForm(n.settings));
      toast('Cobrança salva', 'success');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  }
  return (
    <Section title="Configurações" sub="prazos e regras (só o super admin vê)">
      <Card>
        <form onSubmit={save}>
          <div className="adm-form-group">
            <h3 className="adm-form-group__title">1. Cobrança automática</h3>
            <p className="adm-form-group__lead">
              O Asaas emite as faturas (Pix, boleto e cartão), manda por e-mail para o restaurante e
              avisa o Comandou quando o pagamento cai.
            </p>
            <KeyInUse
              ids={['asaas']}
              extra={[s.accountName, s.webhookRegistered ? null : 'falta cadastrar o webhook']
                .filter(Boolean)
                .join(' · ')}
              extraLevel={s.webhookRegistered ? 'ok' : 'warn'}
            />
            <label className="adm-check" style={{ marginTop: 14 }}>
              <input
                type="checkbox"
                checked={f.enabled}
                onChange={(e) => set('enabled')(e.target.checked)}
              />
              Cobrança automática ligada
            </label>
            <p className="adm-form-group__note">
              <strong>Ligada:</strong> o Comandou gera as faturas sozinho, manda pelo Asaas, dá
              baixa quando o cliente paga e bloqueia quem não paga. <strong>Desligada:</strong>{' '}
              ninguém é cobrado nem bloqueado automaticamente; você dá baixa à mão na ficha de cada
              restaurante.
            </p>
          </div>

          <div className="adm-form-group">
            <h3 className="adm-form-group__title">
              2. Mensalidade: quando cobrar e quando bloquear
            </h3>
            <p className="adm-form-group__lead">
              Cada pagamento libera 30 dias de uso. A mensalidade vence no último dia liberado.{' '}
              {example(f)}
            </p>
            <div className="adm-backup-grid">
              <TextField
                label="Mandar a fatura quantos dias antes do vencimento"
                inputMode="numeric"
                value={f.invoiceDaysBefore}
                onChange={num('invoiceDaysBefore')}
                hint="De 1 a 20. Ex.: 5 = o cliente recebe a fatura 5 dias antes do último dia pago, com tempo para pagar."
              />
              <TextField
                label="Dias de tolerância depois do vencimento"
                inputMode="numeric"
                value={f.blockAfterDays}
                onChange={num('blockAfterDays')}
                hint="De 0 a 15. Quantos dias o restaurante continua usando sem ter pago. 0 = bloqueia assim que o período acaba."
              />
              <TextField
                label="Prazo para pagar a troca de plano (dias)"
                inputMode="numeric"
                value={f.upgradeDueDays}
                onChange={num('upgradeDueDays')}
                hint="De 1 a 10. Quem sobe de plano paga só a diferença dos dias que faltam; essa fatura vence em tantos dias. O plano novo vale na hora."
              />
            </div>
          </div>

          <div className="adm-form-group">
            <h3 className="adm-form-group__title">3. Contrato anual</h3>
            <p className="adm-form-group__lead">
              O contrato vale 12 meses. Perto do fim, o restaurante vê um aviso para assinar o novo.
            </p>
            <div className="adm-backup-grid">
              <TextField
                label="Avisar a renovação quantos dias antes"
                inputMode="numeric"
                value={f.contractRenewalDays}
                onChange={num('contractRenewalDays')}
                hint="De 7 a 90. Ex.: 30 = o aviso de renovação aparece no sistema do restaurante 30 dias antes do contrato vencer."
              />
              <TextField
                label="Bloquear quantos dias depois do contrato vencer"
                inputMode="numeric"
                value={f.contractGraceDays}
                onChange={num('contractGraceDays')}
                hint="De 0 a 60. Se o contrato novo não for assinado, o acesso é bloqueado depois desses dias. 0 = bloqueia no dia seguinte ao vencimento."
              />
            </div>
          </div>

          <div className="adm-form-group">
            <h3 className="adm-form-group__title">4. Cartão de crédito automático</h3>
            <p className="adm-form-group__lead">
              Com isto ligado, o administrador do restaurante cadastra um cartão na tela Assinatura
              e a mensalidade é cobrada sozinha no dia do vencimento (a diferença de troca de plano,
              na hora). Se o banco recusar, tentamos de novo por até 3 dias e a fatura continua com
              Pix e boleto. O Comandou guarda só o token do Asaas (cifrado), a bandeira e os 4
              últimos números.
            </p>
            <p className="adm-form-group__note">
              <strong>Antes de ligar:</strong> peça ao Asaas para liberar a{' '}
              <em>tokenização de cartão</em> na sua conta (Asaas › Minha conta › Integrações, ou
              pelo gerente de conta). Sem isso, o cadastro do cartão é recusado. Teste primeiro no
              ambiente Sandbox com o cartão 5162 3060 0482 9590.
            </p>
            <label className="adm-check">
              <input
                type="checkbox"
                checked={f.cardEnabled}
                onChange={(e) => set('cardEnabled')(e.target.checked)}
              />
              Liberar cartão automático para os restaurantes
            </label>
            <p className="adm-form-group__note">
              Pix e boleto não precisam de nada: a fatura sai sozinha {f.invoiceDaysBefore || 5}{' '}
              dia(s) antes do vencimento, o Asaas manda por e-mail e o Pix aparece na tela
              Assinatura do restaurante.
            </p>
          </div>

          <div className="adm-form-group">
            <h3 className="adm-form-group__title">5. Página de preços</h3>
            <TextField
              label="Contato de vendas da página de preços"
              value={f.salesContact}
              onChange={(e) => set('salesContact')(e.target.value)}
              placeholder="11 99999-9999, vendas@seudominio.com ou https://…"
              hint="É o botão “Falar com a gente” da página /precos. Número de telefone vira link do WhatsApp, e-mail abre o e-mail e link abre como está."
            />
          </div>
          {error && <Alert tone="danger">{error}</Alert>}
          <div className="adm-form-actions" style={{ flexWrap: 'wrap' }}>
            <Button type="submit" loading={busy === 'save'}>
              Salvar
            </Button>
          </div>
        </form>
      </Card>
    </Section>
  );
}
