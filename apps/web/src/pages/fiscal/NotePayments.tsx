import {
  CARD_ACQUIRERS,
  cnpjShapeProblem,
  formatDocument,
  normalizeDocument,
} from '@comandou/shared';
import { FormEvent, useState } from 'react';
import { Alert, Button, HelpTip, TextField } from '../../design-system';
import { fmtCnpj } from '../../features/fiscal/FiscalCompanySetup';
import { useCnpjAutofill } from '../../features/cnpj/cnpj-lookup';
import { CheckField, SelectField } from '../../features/ui/forms';
import type { FiscalSettings } from '../../lib/types';

type Save = (json: Record<string, unknown>, ok?: string) => Promise<boolean>;

const OTHER = 'outra';

/**
 * Pagamentos na nota (0.385): a empresa da maquininha do caixa (CNPJ da credenciadora), o tipo
 * do Pix recebido no caixa (código 17 ou 20) e se o Fechar conta pergunta bandeira e autorização.
 * Nos estados com vinculação do pagamento (CE, GO, MT, PB, RN, RS) a pergunta fica sempre ligada.
 */
export function NotePayments({ s, busy, save }: { s: FiscalSettings; busy: boolean; save: Save }) {
  const saved = s.cardAcquirer ?? '';
  const known = (cnpj: string) => CARD_ACQUIRERS.find((a) => a.cnpj === cnpj);
  const [pick, setPick] = useState(saved ? (known(saved) ? saved : OTHER) : '');
  const [typed, setTyped] = useState(saved && !known(saved) ? fmtCnpj(saved) : '');
  const [found, setFound] = useState<string | null>(null);
  const other = pick === OTHER;
  const value = other ? normalizeDocument(typed) : pick;
  const problem = other ? cnpjShapeProblem(typed) : undefined;
  const look = useCnpjAutofill(
    'app',
    other ? typed : '',
    (info) => setFound(info.nomeFantasia || info.razaoSocial || null),
    { enabled: other, saved: s.cardAcquirer },
  );
  const dirty = value !== saved;

  function submit(e: FormEvent) {
    e.preventDefault();
    void save(
      { cardAcquirer: value || null },
      value ? 'Maquininha salva' : 'Maquininha tirada da nota',
    );
  }

  return (
    <form className="fi-tab" data-search-id="secao-pagamentos-nota" onSubmit={submit}>
      <div className="fi-subwrap">
        <h3 className="fi-sub cm-sec-help">
          Pagamentos na nota <HelpTip label="Pagamentos na nota" />
        </h3>
        <p className="cm-hint">
          Como cartão e Pix saem na NFC-e. Pago pelo PagBank do Comandou, a nota já vai completa.
        </p>
      </div>

      {s.paymentLink && (
        <Alert tone={s.cardAcquirer ? 'info' : 'warning'}>
          {s.company?.uf ?? 'O seu estado'} exige os dados do cartão na NFC-e: o CNPJ da maquininha,
          a bandeira e o código de autorização do comprovante.
          {s.cardAcquirer
            ? ' O Fechar conta já pergunta a bandeira e o código.'
            : ' Escolha a empresa da maquininha abaixo para as notas de cartão não voltarem.'}
        </Alert>
      )}

      <div className="fi-fields" data-search-id="campo-maquininha">
        <SelectField
          label="Empresa da maquininha"
          value={pick}
          disabled={busy}
          onChange={(e) => {
            setPick(e.target.value);
            setFound(null);
          }}
        >
          <option value="">Não informar</option>
          {CARD_ACQUIRERS.map((a) => (
            <option key={a.cnpj} value={a.cnpj}>
              {a.name}
            </option>
          ))}
          <option value={OTHER}>Outra empresa (digitar o CNPJ)</option>
        </SelectField>
        {other ? (
          <TextField
            label="CNPJ da maquininha"
            value={typed}
            disabled={busy}
            maxLength={18}
            autoComplete="off"
            onChange={(e) => setTyped(fmtCnpj(e.target.value))}
            error={typed ? problem : undefined}
            hint={
              found
                ? `${found} · ${look.hint ?? ''}`.replace(/ · $/, '')
                : (look.hint ?? 'Está no contrato ou no site da empresa da maquininha')
            }
          />
        ) : (
          pick && <p className="cm-hint fi-note">CNPJ {formatDocument(pick)}</p>
        )}
      </div>

      <div className="fi-fields" data-search-id="campo-pix-caixa">
        <div className="fi-w2">
          <SelectField
            label="Pix recebido no caixa"
            value={s.pixKind}
            disabled={busy}
            onChange={(e) =>
              void save(
                { pixKind: e.target.value },
                e.target.value === 'static'
                  ? 'Pix do caixa: QR Code fixo (código 20)'
                  : 'Pix do caixa: QR Code da hora (código 17)',
              )
            }
          >
            <option value="dynamic">QR Code da hora, com o valor (maquininha ou sistema)</option>
            <option value="static">QR Code fixo no balcão ou chave Pix</option>
          </SelectField>
        </div>
      </div>

      <div data-search-id="campo-dados-cartao">
        <CheckField
          label="Perguntar bandeira e autorização do cartão no caixa"
          description={
            s.paymentLink
              ? 'Sempre ligado no seu estado: o Fechar conta mostra Bandeira e Código de autorização ao receber no cartão.'
              : 'O Fechar conta mostra Bandeira e Código de autorização ao receber no cartão (o código está no comprovante da maquininha).'
          }
          checked={s.paymentLink || s.cardDetails}
          disabled={busy || s.paymentLink}
          onChange={(v) =>
            void save(
              { cardDetails: v },
              v ? 'O caixa vai perguntar os dados do cartão' : 'O caixa não pergunta mais',
            )
          }
        />
      </div>

      <div className="fi-actions">
        <Button type="submit" loading={busy} disabled={!dirty || !!problem || (other && !value)}>
          Salvar maquininha
        </Button>
      </div>
    </form>
  );
}
