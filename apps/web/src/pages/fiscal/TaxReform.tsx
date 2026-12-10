import { FormEvent, useState } from 'react';
import { Alert, Button, HelpTip, TextField, useToast } from '../../design-system';
import { SelectField } from '../../features/ui/forms';
import { api } from '../../lib/api';
import type { FiscalTaxReform } from '../../lib/types';

type Regime = '' | '1' | '2' | '3' | '4';

/** cAtivSN: a atividade do Simples em cada item (NT 2026.005). */
const ACTIVITIES: [string, string][] = [
  ['01', 'Comida e revenda (o comum do restaurante)'],
  ['02', 'Outros bens sem ICMS'],
  ['03', 'Industrializado com incentivo da Zona Franca de Manaus'],
  ['04', 'Outros bens sem ICMS, com incentivo da Zona Franca'],
  ['90', 'Operações não tributáveis'],
];

/** Alíquota com vírgula na tela, ponto na API. */
const show = (v: string | null | undefined) => (v ?? '').replace('.', ',');
const clean = (v: string) => v.replace(/[^\d,.]/g, '').slice(0, 7);

/**
 * Reforma tributária do Simples (NT 2026.005, produção em 14/12/2026): o regime do IBS/CBS
 * (tpRegimeIBSCBS), a atividade do Simples de cada item (cAtivSN) e as alíquotas efetivas do IBS
 * e da CBS do Simples que o contador calcula (grupo gTribSN). Quais campos aparecem segue a
 * tabela da nota técnica, pelo regime da empresa. MEI não informa nada. Fica nos Padrões
 * fiscais, que o contador também edita (`fiscal:rules`).
 */
export function TaxReform({
  tax: s,
  onSaved,
}: {
  tax: FiscalTaxReform;
  onSaved(t: FiscalTaxReform): void;
}) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const crt = s.regime;
  const [regime, setRegime] = useState<Regime>(s.ibsCbsRegime ?? '');
  const [activity, setActivity] = useState<string>(s.simplesActivity ?? '01');
  const [ibs, setIbs] = useState(show(s.simplesIbsRate));
  const [cbs, setCbs] = useState(show(s.simplesCbsRate));
  if (!crt || crt === 4) return null;

  const normal = crt === 3;
  // Quem informa a atividade e as alíquotas do Simples (tabela da NT 2026.005).
  const inSimples = normal ? regime !== '' : true;
  const trib: 'ambos' | 'cbs' | null = normal
    ? regime === '2'
      ? 'ambos'
      : regime === '3'
        ? 'cbs'
        : null
    : regime === '1'
      ? null
      : crt === 1
        ? 'ambos'
        : 'cbs';
  const dirty =
    regime !== (s.ibsCbsRegime ?? '') ||
    activity !== (s.simplesActivity ?? '01') ||
    ibs !== show(s.simplesIbsRate) ||
    cbs !== show(s.simplesCbsRate);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const t = await api<FiscalTaxReform>('/fiscal/tax-reform', {
        method: 'PUT',
        json: {
          ibsCbsRegime: regime || null,
          simplesActivity: activity,
          simplesIbsRate: trib === 'ambos' ? ibs || null : null,
          simplesCbsRate: trib ? cbs || null : null,
        },
      });
      onSaved(t);
      toast('Reforma tributária salva', 'success');
    } catch (err) {
      toast((err as Error).message, 'danger');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="fi-tab" data-search-id="secao-reforma" onSubmit={(e) => void submit(e)}>
      <div className="fi-subwrap">
        <h3 className="fi-sub cm-sec-help">
          Reforma tributária (IBS e CBS) <HelpTip label="Reforma tributária do Simples" />
        </h3>
        <p className="cm-hint">
          {normal
            ? 'Só mude se a empresa pediu para entrar no Simples Nacional e o pedido ainda está em análise. O contador sabe.'
            : 'Campos novos da nota para o Simples Nacional, que valem a partir de 14/12/2026. O contador informa as alíquotas.'}
        </p>
      </div>

      <div className="fi-fields" data-search-id="campo-regime-ibs-cbs">
        <div className="fi-w2">
          <SelectField
            label="Regime do IBS/CBS"
            value={regime}
            disabled={busy}
            onChange={(e) => setRegime(e.target.value as Regime)}
          >
            {normal ? (
              <>
                <option value="">Regime normal (o comum)</option>
                <option value="2">Pedido de entrada no Simples em análise</option>
                <option value="3">
                  Pedido de entrada no Simples em análise (com excesso de sublimite)
                </option>
                <option value="4">
                  Pedido de entrada no Simples em análise, com regime regular do IBS/CBS
                </option>
              </>
            ) : (
              <>
                <option value="">Pelo Simples Nacional, no DAS (o comum)</option>
                <option value="1">Regime regular do IBS/CBS (escolhido com o contador)</option>
              </>
            )}
          </SelectField>
        </div>
      </div>

      {inSimples && (
        <div className="fi-fields" data-search-id="campo-atividade-simples">
          <div className="fi-w2">
            <SelectField
              label="Atividade do Simples em cada item"
              value={activity}
              disabled={busy}
              onChange={(e) => setActivity(e.target.value)}
            >
              {ACTIVITIES.map(([v, l]) => (
                <option key={v} value={v}>
                  {v} · {l}
                </option>
              ))}
            </SelectField>
          </div>
        </div>
      )}

      {trib && (
        <>
          <div className="fi-fields" data-search-id="campo-aliquotas-simples">
            {trib === 'ambos' && (
              <TextField
                label="Alíquota do IBS no Simples (%)"
                inputMode="decimal"
                value={ibs}
                disabled={busy}
                onChange={(e) => setIbs(clean(e.target.value))}
                hint="O contador calcula pela faixa do DAS"
              />
            )}
            <TextField
              label="Alíquota da CBS no Simples (%)"
              inputMode="decimal"
              value={cbs}
              disabled={busy}
              onChange={(e) => setCbs(clean(e.target.value))}
              hint="O contador calcula pela faixa do DAS"
            />
          </div>
          {!cbs && (
            <Alert tone="info">
              Sem a alíquota da CBS, a nota sai sem o valor do IBS e da CBS do Simples. Por enquanto
              a SEFAZ aceita, e a cobrança começa em 2027. O padrão fiscal também precisa da aba
              IBS/CBS preenchida (o comum: CST 000 e classificação 000001).
            </Alert>
          )}
        </>
      )}

      <div className="fi-actions">
        <Button type="submit" loading={busy} disabled={!dirty}>
          Salvar reforma tributária
        </Button>
      </div>
    </form>
  );
}
