import { Check, Copy } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Alert, Button, useToast } from '../../design-system';
import { PixQr } from '../../features/payments/PixQr';
import { api } from '../../lib/api';
import { brl } from '../../lib/money';

/** `GET /subscription/pix`: Pix na chave do Comandou, sem o Asaas (0.358). */
export type DirectPix =
  | { enabled: false }
  | {
      enabled: true;
      amount: string | null;
      due: string | null;
      invoiceId: string | null;
      name: string;
      city: string;
      keyType: string;
      key: string;
      txid: string;
      code: string;
      reported: { at: string; amount: string; by: string } | null;
    };

export const loadDirectPix = () =>
  api<DirectPix>('/subscription/pix').catch((): DirectPix => ({ enabled: false }));

const when = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });

/**
 * QR Code e copia-e-cola na chave Pix do Comandou. O banco não avisa o sistema: o "Já paguei"
 * deixa o aviso para o Comandou conferir no extrato e liberar.
 */
export function DirectPixPanel({
  pix,
  onChange,
}: {
  pix: Extract<DirectPix, { enabled: true }>;
  onChange(p: DirectPix): void;
}) {
  const toast = useToast();
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  async function copy() {
    try {
      await navigator.clipboard.writeText(pix.code);
      setCopied(true);
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setCopied(false), 2000);
    } catch {
      toast('Não deu para copiar: selecione o código', 'danger');
    }
  }

  async function report() {
    setBusy(true);
    try {
      onChange(await api<DirectPix>('/subscription/pix/report', { method: 'POST' }));
    } catch (e) {
      toast((e as Error).message, 'danger');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="pay-pix" data-testid="direct-pix">
      <div className="pay-qr">
        <PixQr code={pix.code} size={208} />
      </div>
      <div className="pay-pix__side">
        <ol className="pay-steps">
          <li>Abra o app do seu banco e escolha Pix.</li>
          <li>Leia o QR Code ou use o Pix Copia e Cola.</li>
          <li>
            {pix.amount
              ? `Confira o valor de ${brl(pix.amount)} e o nome ${pix.name}.`
              : `Confira o nome ${pix.name} e digite o valor.`}
          </li>
        </ol>
        <div className="pay-code">
          <code className="cm-selectable">{pix.code}</code>
        </div>
        <Button
          block
          size="lg"
          icon={copied ? <Check size={18} aria-hidden /> : <Copy size={18} aria-hidden />}
          onClick={copy}
        >
          {copied ? 'Código copiado' : 'Copiar código Pix'}
        </Button>
        <p className="pay-key sub-muted">
          Chave: <span className="cm-selectable">{pix.key}</span> · {pix.name}
        </p>
        {pix.reported ? (
          <Alert tone="info">
            Recebemos o seu aviso de {when(pix.reported.at)}. Assim que o Pix de{' '}
            {brl(pix.reported.amount)} for conferido, o acesso é liberado.
          </Alert>
        ) : (
          <Button block variant="secondary" loading={busy} disabled={!pix.amount} onClick={report}>
            Já paguei
          </Button>
        )}
      </div>
    </div>
  );
}
