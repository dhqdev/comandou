import { Alert, Button, HelpTip, Skeleton } from '../../design-system';
import { ago, Level, Section, Tag } from '../ui';
import { type PanelTab, useAlertAction } from './Overview';
import type { FiscalPanel, PanelCert } from './types';

const WHERE: Record<PanelCert['where'], string> = {
  comandou: 'Emissor do Comandou',
  focus: 'Focus NFe',
};

function label(c: PanelCert): [string, Level] {
  if (c.daysLeft < 0) return ['vencido', 'bad'];
  if (c.threshold === null) return [`${c.daysLeft} dias`, 'ok'];
  return [
    c.daysLeft === 0 ? 'vence hoje' : `${c.daysLeft} dia${c.daysLeft === 1 ? '' : 's'}`,
    c.threshold <= 7 ? 'bad' : c.threshold === 15 ? 'warn' : 'info',
  ];
}

/**
 * Emissor fiscal › Certificados: todos os certificados A1 por validade, com os avisos de 30, 15 e
 * 7 dias e o botão de avisar o restaurante (e-mail ao dono e mensagem no Suporte).
 */
export function CertificatesTab({
  data,
  error,
  reload,
  go,
}: {
  data: FiscalPanel | null;
  error: string | null;
  reload(): void;
  go(tab: PanelTab, tenantId?: string): void;
}) {
  const act = useAlertAction(go, reload);
  if (error && !data) return <Alert tone="danger">{error}</Alert>;
  if (!data) return <Skeleton variant="table" />;
  const list = data.certificates;
  const soon = list.filter((c) => c.threshold !== null).length;
  return (
    <Section
      title="Certificados"
      sub={
        soon
          ? `${soon} vencendo em 30 dias ou já vencido${soon === 1 ? '' : 's'}`
          : `${list.length} com validade conhecida`
      }
    >
      {list.length === 0 ? (
        <div className="adm-panel adm-empty">Nenhum certificado com validade conhecida ainda.</div>
      ) : (
        <div className="adm-panel" style={{ overflowX: 'auto' }}>
          <table className="cm-table">
            <thead>
              <tr>
                <th>
                  Restaurante <HelpTip label="Restaurante" />
                </th>
                <th>
                  Onde <HelpTip label="Onde" />
                </th>
                <th>
                  Validade <HelpTip label="Validade" />
                </th>
                <th>
                  Faltam <HelpTip label="Faltam" />
                </th>
                <th>
                  Último aviso <HelpTip label="Último aviso" />
                </th>
                <th />
              </tr>
            </thead>
            <tbody>
              {list.map((c) => {
                const [text, level] = label(c);
                const key = `${c.tenantId}:${c.where}`;
                return (
                  <tr key={key}>
                    <td>
                      <button
                        type="button"
                        className="adm-emitter-linkbtn"
                        onClick={() => go('restaurantes', c.tenantId)}
                      >
                        {c.name}
                      </button>
                      {!c.inUse && <span className="cm-hint"> não está em uso</span>}
                    </td>
                    <td>{WHERE[c.where]}</td>
                    <td>{new Date(c.validUntil).toLocaleDateString('pt-BR')}</td>
                    <td>
                      <Tag level={level}>{text}</Tag>
                    </td>
                    <td>
                      {c.lastNotice ? (
                        <>
                          {ago(c.lastNotice.at)}
                          <span className="cm-hint">
                            {' '}
                            {c.lastNotice.emailed ? 'e-mail e Suporte' : 'só Suporte'}
                            {c.lastNotice.by ? `, por ${c.lastNotice.by}` : ''}
                          </span>
                        </>
                      ) : (
                        <span className="cm-hint">nunca</span>
                      )}
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      {c.threshold !== null && (
                        <Button
                          size="sm"
                          variant={level === 'bad' ? 'primary' : 'secondary'}
                          loading={act.busy === key}
                          disabled={!!act.busy}
                          onClick={() =>
                            void act.run(key, {
                              kind: 'notify',
                              tenantId: c.tenantId,
                              where: c.where,
                              label: 'Avisar o restaurante',
                            })
                          }
                        >
                          Avisar o restaurante
                        </Button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Section>
  );
}
