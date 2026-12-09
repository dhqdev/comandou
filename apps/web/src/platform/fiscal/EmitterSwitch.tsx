import { useState } from 'react';
import { Alert, Button, Modal, Skeleton, useToast } from '../../design-system';
import { api } from '../../lib/api';
import { useLoad } from '../OverviewPages';
import { Dot, Section } from '../ui';
import { MissingLinks } from './MissingLinks';
import type { EmitterKind, EmitterProvider, EmitterTenantState } from './types';

const KIND_LABEL: Record<EmitterKind, string> = { nfce: 'NFC-e', nfe: 'NF-e' };
const NAME: Record<EmitterProvider, string> = {
  focus: 'Focus NFe',
  comandou: 'Emissor do Comandou',
};

function day(iso: string | null) {
  return iso ? new Date(iso).toLocaleDateString('pt-BR') : '';
}

/**
 * Troca do emissor de um restaurante (NFC-e e NF-e separadas). Só o Super Admin troca; a API
 * recusa com nota em envio ou em contingência e, para o Comandou, com algo faltando. Depois da
 * troca fica o Desfazer (o mesmo pedido com o emissor de antes).
 */
export function EmitterSwitch({
  tenantId,
  onChanged,
}: {
  tenantId: string;
  /** Depois de trocar (ou desfazer): a lista do Emissor fiscal recarrega. */
  onChanged?: () => void;
}) {
  const load = useLoad<EmitterTenantState>(`/platform/fiscal-emitter/tenants/${tenantId}`);
  const toast = useToast();
  const [ask, setAsk] = useState<EmitterKind | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [undo, setUndo] = useState<EmitterTenantState['undo']>(null);
  const s = load.data;

  async function change(kind: EmitterKind, provider: EmitterProvider, isUndo = false) {
    setBusy(true);
    setError(null);
    try {
      const r = await api<EmitterTenantState>(
        `/platform/fiscal-emitter/tenants/${tenantId}/provider`,
        { method: 'POST', json: { kind, provider } },
      );
      load.setData(r);
      onChanged?.();
      setAsk(null);
      setUndo(isUndo ? null : (r.undo ?? null));
      toast(
        isUndo
          ? 'Troca desfeita'
          : `${KIND_LABEL[kind]} agora sai pelo ${provider === 'comandou' ? 'emissor do Comandou' : 'Focus NFe'}`,
        'success',
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (load.error) return <Alert tone="danger">{load.error}</Alert>;
  if (!s) return <Skeleton variant="detail" />;
  const k = ask ? s.kinds[ask] : null;
  const target: EmitterProvider | null = k ? (k.provider === 'focus' ? 'comandou' : 'focus') : null;

  return (
    <div className="adm-stack">
      {!s.configured && (
        <Alert tone="info">
          O restaurante ainda não configurou a nota fiscal. A troca fica liberada depois que ele
          preencher Fiscal › Configuração.
        </Alert>
      )}
      {!s.platformEnabled && (
        <Alert tone="info">
          O emissor do Comandou está desligado em Emissor fiscal › Configuração: dá para voltar para
          a Focus, mas não para passar para o Comandou.
        </Alert>
      )}
      {undo && (
        <div className="adm-panel adm-emitter-undo" role="status">
          <div className="adm-row">
            <span className="adm-row__main">
              <span className="adm-row__title">
                {KIND_LABEL[undo.kind]} trocada. As notas que já existiam terminam pelo emissor
                delas.
              </span>
            </span>
            <Button
              size="sm"
              variant="secondary"
              loading={busy}
              onClick={() => change(undo.kind, undo.provider, true)}
            >
              Desfazer
            </Button>
          </div>
        </div>
      )}
      {error && <Alert tone="danger">{error}</Alert>}

      <Section title="Emissor de cada nota">
        <div className="adm-panel">
          <ul className="adm-rows">
            {(['nfce', 'nfe'] as const).map((kind) => {
              const x = s.kinds[kind];
              const to: EmitterProvider = x.provider === 'focus' ? 'comandou' : 'focus';
              return (
                <li key={kind}>
                  <div className="adm-row adm-emitter-row">
                    <span className="adm-row__main">
                      <span className="adm-row__title">
                        {KIND_LABEL[kind]} · {NAME[x.provider]}
                      </span>
                      <span className="adm-row__meta">
                        {x.provider === 'comandou'
                          ? `Série ${x.ownSeries}, próxima nota ${x.ownNext}`
                          : `Série ${x.focusSeries} na Focus`}
                        {x.inFlight
                          ? ` · ${x.inFlight} sendo enviada${x.inFlight > 1 ? 's' : ''}`
                          : ''}
                        {x.pendingContingency ? ` · ${x.pendingContingency} em contingência` : ''}
                      </span>
                      {x.blockers.map((b) => (
                        <span key={b} className="adm-emitter-note">
                          <Dot level="bad" /> {b}
                        </span>
                      ))}
                      {x.warnings.map((w) => (
                        <span key={w} className="adm-emitter-note">
                          <Dot level="warn" /> {w}
                        </span>
                      ))}
                    </span>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={!s.configured || x.blockers.length > 0}
                      title={x.blockers.length ? 'Resolva o que está em vermelho antes' : undefined}
                      onClick={() => {
                        setError(null);
                        setAsk(kind);
                      }}
                    >
                      {to === 'comandou' ? 'Passar para o Comandou' : 'Voltar para a Focus'}
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      </Section>

      <Section title="Pronto para o emissor do Comandou?">
        <div className="adm-panel">
          <dl className="adm-kv adm-panel__body">
            <dt>Estado</dt>
            <dd>{s.uf ?? 'não informado'}</dd>
            <dt>Ambiente</dt>
            <dd>{s.environment === 'producao' ? 'Produção' : 'Homologação (teste)'}</dd>
            <dt>Certificado</dt>
            <dd>
              {s.own.certificate
                ? `Enviado${s.own.certificateValidUntil ? `, vale até ${day(s.own.certificateValidUntil)}` : ''}`
                : 'Não enviado'}
            </dd>
            <dt>Município (IBGE)</dt>
            <dd>{s.own.ibgeCode ?? 'Não informado'}</dd>
            <dt>CSC da NFC-e</dt>
            <dd>
              Homologação {s.own.cscHomolog ? 'enviado' : 'não enviado'} · Produção{' '}
              {s.own.cscProd ? 'enviado' : 'não enviado'}
            </dd>
            <dt>Falta</dt>
            <dd>
              <MissingLinks tenantId={tenantId} items={s.own.missingItems ?? []} />
            </dd>
          </dl>
        </div>
      </Section>

      <Modal
        open={!!ask}
        title={
          ask && target
            ? `${target === 'comandou' ? 'Passar' : 'Voltar'} a ${KIND_LABEL[ask]} ${target === 'comandou' ? 'para o emissor do Comandou' : 'para a Focus NFe'}?`
            : ''
        }
        onClose={() => setAsk(null)}
        footer={
          <>
            <Button variant="ghost" onClick={() => setAsk(null)}>
              Cancelar
            </Button>
            <Button loading={busy} onClick={() => ask && target && change(ask, target)}>
              Trocar
            </Button>
          </>
        }
      >
        {k && (
          <div className="adm-stack">
            <p style={{ margin: 0 }}>{k.preview}</p>
            <p style={{ margin: 0 }} className="adm-sub">
              As notas que já existem terminam pelo emissor delas. Dá para desfazer logo depois.
            </p>
            {k.warnings.map((w) => (
              <Alert key={w} tone="warning">
                {w}
              </Alert>
            ))}
          </div>
        )}
      </Modal>
    </div>
  );
}
