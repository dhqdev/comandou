import {
  normalizePixKey,
  PIX_CITY_MAX,
  PIX_KEY_TYPE_LABELS,
  PIX_KEY_TYPES,
  PIX_NAME_MAX,
  pixBrCode,
  pixText,
  type PixKeyType,
} from '@comandou/shared';
import { FormEvent, useState } from 'react';
import { Link } from 'react-router';
import { Alert, Button, Card, TextField, useToast } from '../design-system';
import { PixQr } from '../features/payments/PixQr';
import { SelectField } from '../features/ui/forms';
import { api } from '../lib/api';
import { brl } from '../lib/money';
import { day } from './BillingPage';
import { useLoad } from './OverviewPages';
import { ago, Section } from './ui';

interface PixSettings {
  enabled: boolean;
  ready: boolean;
  keyType: PixKeyType;
  key: string;
  name: string;
  city: string;
}

interface PixReport {
  id: string;
  tenantId: string;
  tenantName: string;
  amount: string;
  due: string | null;
  invoiceId: string | null;
  txid: string;
  reportedBy: string;
  reportedAt: string;
}

const KEY_HINT: Record<PixKeyType, string> = {
  cpf: 'Só os números do CPF.',
  cnpj: 'O CNPJ, com ou sem pontos (o novo pode ter letras).',
  phone: 'Com DDD, ex.: 11 99999-9999.',
  email: 'O e-mail cadastrado como chave no banco.',
  random: 'A chave aleatória que o banco gerou (com os traços).',
};

/**
 * Super Admin › Cobrança › Pix direto (0.358): a chave, o nome e a cidade que vão no QR Code que
 * o restaurante paga na tela Assinatura, sem o Asaas. Embaixo, os "Já paguei" esperando
 * conferência no extrato: Confirmar dá a baixa de sempre (libera 30 dias).
 */
export function PixSection() {
  const load = useLoad<{ settings: PixSettings; reports: PixReport[] }>('/platform/billing/pix');
  const d = load.data;
  return (
    <Section title="Pix direto" sub="QR Code na sua chave, sem o Asaas">
      {load.error && <Alert tone="danger">{load.error}</Alert>}
      {d && (
        <>
          <Reports list={d.reports} onDone={load.reload} />
          <PixForm s={d.settings} onSaved={(settings) => load.setData({ ...d, settings })} />
        </>
      )}
    </Section>
  );
}

function Reports({ list, onDone }: { list: PixReport[]; onDone(): void }) {
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  if (!list.length) return null;
  async function act(r: PixReport, ok: boolean) {
    setBusy(r.id + ok);
    try {
      await api(`/platform/billing/pix/reports/${r.id}/${ok ? 'confirm' : 'reject'}`, {
        method: 'POST',
        json: {},
      });
      toast(ok ? `Baixa feita: ${r.tenantName} liberado` : 'Aviso descartado', 'success');
      onDone();
    } catch (e) {
      toast((e as Error).message, 'danger');
    } finally {
      setBusy(null);
    }
  }
  return (
    <div className="adm-panel adm-pix-reports" aria-label="Pix para conferir">
      <div className="adm-rows">
        {list.map((r) => (
          <div key={r.id} className="adm-row">
            <span className="adm-row__main">
              <span className="adm-row__title">
                <Link to={`/restaurantes/${r.tenantId}`}>{r.tenantName}</Link> avisou que pagou{' '}
                {brl(r.amount)}
              </span>
              <span className="adm-row__meta">
                {r.reportedBy} · {ago(r.reportedAt)}
                {r.due ? ` · vencimento ${day(r.due)}` : ''} · identificador {r.txid}
              </span>
            </span>
            <span className="adm-pix-reports__act">
              <Button
                size="sm"
                variant="ghost"
                loading={busy === r.id + 'false'}
                onClick={() => act(r, false)}
              >
                Não chegou
              </Button>
              <Button size="sm" loading={busy === r.id + 'true'} onClick={() => act(r, true)}>
                Confirmar
              </Button>
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function PixForm({ s, onSaved }: { s: PixSettings; onSaved(n: PixSettings): void }) {
  const toast = useToast();
  const [f, setF] = useState(s);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof PixSettings>(k: K, v: PixSettings[K]) =>
    setF((x) => ({ ...x, [k]: v }));

  const key = f.key ? normalizePixKey(f.keyType, f.key) : null;
  const name = pixText(f.name, PIX_NAME_MAX);
  const city = pixText(f.city, PIX_CITY_MAX);
  const preview = key && name && city ? pixBrCode({ key, name, city }, '1.00', 'TESTE') : null;

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const n = await api<PixSettings>('/platform/billing/pix', {
        method: 'PUT',
        json: { enabled: f.enabled, keyType: f.keyType, key: f.key, name: f.name, city: f.city },
      });
      setF(n);
      onSaved(n);
      toast('Pix direto salvo', 'success');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <form onSubmit={save} className="adm-pix">
        <div className="adm-pix__fields">
          <label className="adm-check">
            <input
              type="checkbox"
              checked={f.enabled}
              onChange={(e) => set('enabled', e.target.checked)}
            />
            Restaurantes podem pagar por Pix direto
          </label>
          <SelectField
            label="Tipo da chave"
            value={f.keyType}
            onChange={(e) => set('keyType', e.target.value as PixKeyType)}
          >
            {PIX_KEY_TYPES.map((t) => (
              <option key={t} value={t}>
                {PIX_KEY_TYPE_LABELS[t]}
              </option>
            ))}
          </SelectField>
          <TextField
            label="Chave Pix"
            value={f.key}
            onChange={(e) => set('key', e.target.value)}
            hint={f.key && !key ? 'Chave inválida para este tipo.' : KEY_HINT[f.keyType]}
          />
          <TextField
            label="Nome de quem recebe"
            value={f.name}
            maxLength={60}
            onChange={(e) => set('name', e.target.value)}
            hint={`Aparece no banco do restaurante (até ${PIX_NAME_MAX} letras, sem acento).`}
          />
          <TextField
            label="Cidade"
            value={f.city}
            maxLength={40}
            onChange={(e) => set('city', e.target.value)}
            hint={`A cidade da conta (até ${PIX_CITY_MAX} letras).`}
          />
          {error && <Alert tone="danger">{error}</Alert>}
          <div className="adm-form-actions">
            <Button type="submit" loading={busy}>
              Salvar
            </Button>
          </div>
        </div>
        <div className="adm-pix__preview" aria-label="Prévia do QR Code">
          {preview ? (
            <>
              <PixQr code={preview} size={168} label="Prévia do QR Code do Pix" />
              <span className="adm-sub">
                Teste de R$ 1,00 para {name}. O restaurante vê o valor da mensalidade.
              </span>
            </>
          ) : (
            <span className="adm-sub">Preencha a chave, o nome e a cidade para ver o QR Code.</span>
          )}
        </div>
      </form>
    </Card>
  );
}
