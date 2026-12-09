import { FormEvent, useState } from 'react';
import { Alert, Button, Card, Skeleton, TextField, useToast } from '../../design-system';
import { SelectField } from '../../features/ui/forms';
import { api } from '../../lib/api';
import { NOT_LOGIN_FIELD, SECRET_FIELD } from '../../lib/secret-field';
import { KeyInUse } from '../credentials/KeyInUse';
import { useLoad } from '../OverviewPages';
import { ago, Section, Tag } from '../ui';
import type { EmitterConfig as Config, EmitterProvider } from './types';
import { useCnpjAutofill } from '../../features/cnpj/cnpj-lookup';

/**
 * Emissor fiscal › Configuração: liga o emissor do Comandou, escolhe o emissor dos restaurantes
 * novos, a série das notas e o responsável técnico; o CSRT de cada estado entra cifrado e nunca
 * volta à tela (só o estado, o id e quando).
 */
export function EmitterConfigTab() {
  const load = useLoad<Config>('/platform/fiscal-emitter/config');
  if (load.error) return <Alert tone="danger">{load.error}</Alert>;
  if (!load.data) return <Skeleton variant="form" />;
  return (
    <div className="adm-stack">
      {!load.data.keyConfigured && (
        <Alert tone="warning">
          O servidor ainda não tem a INTEGRATIONS_KEY: sem ela não dá para guardar certificado, CSC
          nem CSRT com segurança.
        </Alert>
      )}
      {load.data.simulated && (
        <Alert tone="info">
          Este servidor manda as notas do emissor do Comandou para a SEFAZ simulada
          (desenvolvimento).
        </Alert>
      )}
      <ConfigForm c={load.data} onSaved={load.setData} />
      <CsrtList c={load.data} onSaved={load.setData} />
      <Section title="Focus NFe">
        <div className="adm-panel adm-panel__body adm-stack">
          <p className="adm-sub adm-emitter-wrap">
            Quem emite pela Focus segue com ela até você trocar na aba Restaurantes. O Token Master
            da revenda (Credenciais) só é preciso para o Comandou cadastrar ou atualizar a empresa
            do restaurante na Focus (certificado novo, por exemplo); quem já tem os tokens da Focus
            salvos continua emitindo sem ele.
          </p>
          <KeyInUse ids={['focus_master']} label="Token Master da Focus" empty="não cadastrado" />
        </div>
      </Section>
    </div>
  );
}

function ConfigForm({ c, onSaved }: { c: Config; onSaved(c: Config): void }) {
  const toast = useToast();
  const [enabled, setEnabled] = useState(c.enabled);
  const [provider, setProvider] = useState<EmitterProvider>(c.defaultProvider);
  const [series, setSeries] = useState(String(c.series));
  const [resp, setResp] = useState(c.respTec);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const seriesN = Number(series);
  const seriesOk = Number.isInteger(seriesN) && seriesN >= 1 && seriesN <= 889;
  const anyResp = !!(resp.cnpj || resp.contact || resp.email || resp.phone);
  const setR = (k: keyof Config['respTec'], v: string) => setResp((x) => ({ ...x, [k]: v }));
  // CNPJ do responsável técnico: e-mail e telefone da Receita entram se estiverem vazios.
  const respFound = useCnpjAutofill(
    'platform',
    resp.cnpj,
    (r) =>
      setResp((x) => ({
        ...x,
        email: x.email || r.email || '',
        phone: x.phone || (r.telefone ?? ''),
      })),
    { saved: c.respTec.cnpj },
  );

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const n = await api<Config>('/platform/fiscal-emitter/config', {
        method: 'PUT',
        json: {
          enabled,
          defaultProvider: provider,
          series: seriesN,
          respTec: anyResp ? resp : null,
        },
      });
      onSaved(n);
      toast('Configuração do emissor salva', 'success');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Section
      title="Emissor do Comandou"
      sub={c.updatedAt ? `salvo ${ago(c.updatedAt)}` : undefined}
    >
      <Card>
        <form onSubmit={save} className="adm-stack">
          <label className="adm-check">
            <input
              type="checkbox"
              checked={enabled}
              onChange={(e) => setEnabled(e.target.checked)}
            />
            <span>
              <strong>Emissor do Comandou ligado</strong>
              <span className="adm-sub">
                {enabled
                  ? 'Ligado: dá para passar um restaurante para ele na aba Restaurantes.'
                  : 'Desligado: ninguém passa para ele. Quem já emite pelo Comandou continua emitindo.'}
              </span>
            </span>
          </label>
          <div className="adm-two">
            <SelectField
              label="Emissor dos restaurantes novos"
              value={provider}
              onChange={(e) => setProvider(e.target.value as EmitterProvider)}
            >
              <option value="focus">Focus NFe</option>
              <option value="comandou">Emissor do Comandou</option>
            </SelectField>
            <TextField
              label="Série das notas do Comandou"
              inputMode="numeric"
              value={series}
              onChange={(e) => setSeries(e.target.value.replace(/\D/g, '').slice(0, 3))}
              error={series && !seriesOk ? 'De 1 a 889' : undefined}
              hint="Vale para quem passar para o Comandou daqui em diante. Diferente da série da Focus."
            />
          </div>
          <p className="adm-sub" style={{ margin: 0, whiteSpace: 'normal' }}>
            Restaurante novo é quem salva a configuração da nota pela primeira vez. Quem já emite
            pela Focus só muda quando você trocar na tela do restaurante.
          </p>

          <h3 className="adm-section__title" style={{ margin: 0 }}>
            Responsável técnico
          </h3>
          <p className="adm-sub" style={{ margin: 0, whiteSpace: 'normal' }}>
            Vai em toda nota do emissor do Comandou. Exigido em{' '}
            {c.respTecRequired.join(', ') || 'nenhum estado'}.
          </p>
          <div className="adm-two">
            <TextField
              label="CNPJ do Comandou"
              value={resp.cnpj}
              onChange={(e) => setR('cnpj', e.target.value)}
              hint={respFound.hint}
            />
            <TextField
              label="Nome do contato"
              value={resp.contact}
              maxLength={60}
              onChange={(e) => setR('contact', e.target.value)}
            />
            <TextField
              label="E-mail"
              type="email"
              value={resp.email}
              maxLength={60}
              onChange={(e) => setR('email', e.target.value)}
            />
            <TextField
              label="Telefone"
              inputMode="tel"
              value={resp.phone}
              onChange={(e) => setR('phone', e.target.value)}
            />
          </div>
          {error && <Alert tone="danger">{error}</Alert>}
          <div className="adm-form-actions">
            <Button type="submit" loading={busy} disabled={!seriesOk}>
              Salvar
            </Button>
          </div>
        </form>
      </Card>
    </Section>
  );
}

/** CSRT por estado: só entra; na tela, o estado, o id e quando foi salvo. */
function CsrtList({ c, onSaved }: { c: Config; onSaved(c: Config): void }) {
  const toast = useToast();
  const [uf, setUf] = useState(c.csrtRequired[0] ?? '');
  const [id, setId] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const saved = new Map(c.csrt.map((x) => [x.uf, x]));
  const ufs = Array.from(new Set([...c.csrtRequired, ...c.csrt.map((x) => x.uf)])).sort();
  const idOk = /^\d{1,2}$/.test(id);
  const codeOk = /^[A-Za-z0-9]{16,64}$/.test(code);

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy('save');
    setError(null);
    try {
      onSaved(
        await api<Config>(`/platform/fiscal-emitter/csrt/${uf}`, {
          method: 'PUT',
          json: { id, code },
        }),
      );
      setId('');
      setCode('');
      toast(`CSRT de ${uf} salvo`, 'success');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function remove(u: string) {
    setBusy(u);
    setError(null);
    try {
      onSaved(
        await api<Config>(`/platform/fiscal-emitter/csrt/${u}/remove`, {
          method: 'POST',
          json: {},
        }),
      );
      toast(`CSRT de ${u} removido`, 'success');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <Section title="CSRT por estado" sub="Código do responsável técnico que alguns estados dão">
      <div className="adm-panel">
        <ul className="adm-rows">
          {ufs.map((u) => {
            const x = saved.get(u);
            return (
              <li key={u}>
                <div className="adm-row">
                  <span className="adm-row__main">
                    <span className="adm-row__title">
                      {u}{' '}
                      {c.csrtRequired.includes(u) && <Tag level={x ? 'ok' : 'warn'}>exigido</Tag>}
                    </span>
                    <span className="adm-row__meta">
                      {x ? `Salvo, id ${x.id}, ${ago(x.updatedAt)}` : 'Ainda não cadastrado'}
                    </span>
                  </span>
                  {x && (
                    <Button
                      size="sm"
                      variant="ghost"
                      loading={busy === u}
                      onClick={() => remove(u)}
                    >
                      Remover
                    </Button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </div>
      <Card>
        <form onSubmit={save} className="adm-two">
          <TextField
            label="Estado"
            {...NOT_LOGIN_FIELD}
            value={uf}
            maxLength={2}
            onChange={(e) => setUf(e.target.value.toUpperCase().replace(/[^A-Z]/g, ''))}
          />
          <TextField
            label="Id do CSRT"
            {...NOT_LOGIN_FIELD}
            inputMode="numeric"
            value={id}
            onChange={(e) => setId(e.target.value.replace(/\D/g, '').slice(0, 2))}
          />
          <TextField
            label="CSRT"
            {...SECRET_FIELD}
            value={code}
            onChange={(e) => setCode(e.target.value.trim())}
            error={code && !codeOk ? 'De 16 a 64 letras e números' : undefined}
            hint="Guardado protegido; ninguém vê depois de salvar"
          />
          {error && <Alert tone="danger">{error}</Alert>}
          <div className="adm-form-actions">
            <Button
              type="submit"
              variant="secondary"
              loading={busy === 'save'}
              disabled={!/^[A-Z]{2}$/.test(uf) || !idOk || !codeOk}
            >
              Salvar CSRT
            </Button>
          </div>
        </form>
      </Card>
    </Section>
  );
}
