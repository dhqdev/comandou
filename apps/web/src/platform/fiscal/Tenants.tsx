import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { Alert, HelpTip, Skeleton } from '../../design-system';
import { SidePanel } from '../../features/ui/SidePanel';
import { ago, daysUntil, Dot, Level, Tag } from '../ui';
import { EmitterSwitch } from './EmitterSwitch';
import { MissingLinks } from './MissingLinks';
import { plural } from './text';
import type { EmitterProvider, FiscalPanel, PanelTenant } from './types';

const NAME: Record<EmitterProvider, string> = { focus: 'Focus', comandou: 'Comandou' };

function day(iso: string | null) {
  return iso ? new Date(iso).toLocaleDateString('pt-BR') : '—';
}

/** O certificado que vale para o restaurante agora (o do emissor da NFC-e). */
function certOf(t: PanelTenant) {
  return t.providers.nfce === 'comandou' ? t.own.certUntil : t.focus.certUntil;
}

function cscOf(t: PanelTenant) {
  const own = t.providers.nfce === 'comandou';
  const homolog = own ? t.own.cscHomolog : t.focus.cscHomolog;
  const prod = own ? t.own.cscProd : t.focus.cscProd;
  return t.environment === 'producao' ? prod : homolog;
}

function certLevel(iso: string | null): Level {
  const d = daysUntil(iso);
  if (d === null) return 'off';
  return d < 0 || d <= 7 ? 'bad' : d <= 15 ? 'warn' : d <= 30 ? 'info' : 'ok';
}

function rowLevel(t: PanelTenant): Level {
  if (!t.enabled) return 'off';
  if (t.own.pausedUntil && new Date(t.own.pausedUntil).getTime() > Date.now()) return 'warn';
  if (t.docs.contingencyPending) return 'warn';
  if (t.docs.badToday) return 'warn';
  return 'ok';
}

/**
 * Emissor fiscal › Restaurantes: cada restaurante com a nota fiscal ligada, o emissor de cada
 * nota, certificado, CSC, a última nota e o último erro. Tocar abre o painel com a troca.
 */
export function TenantsTab({
  data,
  error,
  openId,
  onOpen,
  onChanged,
}: {
  data: FiscalPanel | null;
  error: string | null;
  openId: string | null;
  onOpen(id: string | null): void;
  onChanged(): void;
}) {
  const [q, setQ] = useState('');
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (data?.tenants ?? []).filter(
      (t) =>
        !s || t.name.toLowerCase().includes(s) || t.slug.includes(s) || t.uf?.toLowerCase() === s,
    );
  }, [data, q]);
  if (error && !data) return <Alert tone="danger">{error}</Alert>;
  if (!data) return <Skeleton variant="table" />;
  const current = data.tenants.find((t) => t.tenantId === openId) ?? null;

  return (
    <div className="adm-stack">
      <div className="adm-search">
        <input
          className="cm-input"
          placeholder="Pesquisar"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          aria-label="Buscar restaurante pelo nome, endereço ou estado"
          title="Nome, endereço ou estado (SP, PR…)"
        />
      </div>
      {list.length === 0 ? (
        <div className="adm-panel adm-empty">
          {data.tenants.length
            ? 'Nenhum restaurante com essa busca.'
            : 'Nenhum restaurante configurou a nota fiscal ainda.'}
        </div>
      ) : (
        <div className="adm-panel" style={{ overflowX: 'auto' }}>
          <table className="cm-table cm-table--click">
            <thead>
              <tr>
                <th>
                  Restaurante <HelpTip label="Restaurante" />
                </th>
                <th>
                  Estado <HelpTip label="Estado" />
                </th>
                <th>
                  NFC-e <HelpTip label="NFC-e" />
                </th>
                <th>
                  NF-e <HelpTip label="NF-e" />
                </th>
                <th>
                  Certificado <HelpTip label="Certificado" />
                </th>
                <th>
                  CSC <HelpTip label="CSC" />
                </th>
                <th>
                  Última nota <HelpTip label="Última nota" />
                </th>
                <th>
                  Último erro <HelpTip label="Último erro" />
                </th>
              </tr>
            </thead>
            <tbody>
              {list.map((t) => {
                const cert = certOf(t);
                return (
                  <tr key={t.tenantId} onClick={() => onOpen(t.tenantId)}>
                    <td>
                      <span className="adm-emitter-name">
                        <Dot level={rowLevel(t)} />
                        <strong>{t.name}</strong>
                      </span>
                      {!t.enabled && <span className="cm-hint"> nota desligada</span>}
                      {t.environment === 'homologacao' && t.enabled && (
                        <span className="cm-hint"> homologação</span>
                      )}
                    </td>
                    <td>{t.uf ?? '—'}</td>
                    <td>
                      <Tag level={t.providers.nfce === 'comandou' ? 'info' : undefined}>
                        {NAME[t.providers.nfce]}
                      </Tag>
                    </td>
                    <td>
                      {t.nfeEnabled ? (
                        <Tag level={t.providers.nfe === 'comandou' ? 'info' : undefined}>
                          {NAME[t.providers.nfe]}
                        </Tag>
                      ) : (
                        <span className="cm-hint">desligada</span>
                      )}
                    </td>
                    <td>
                      {cert ? (
                        <Tag level={certLevel(cert)}>até {day(cert)}</Tag>
                      ) : (
                        <span className="cm-hint">sem certificado</span>
                      )}
                    </td>
                    <td>{cscOf(t) ? 'Salvo' : <span className="cm-hint">falta</span>}</td>
                    <td>{t.docs.lastAt ? ago(t.docs.lastAt) : '—'}</td>
                    <td className="adm-emitter-err">
                      {t.lastError ? (
                        <>
                          {t.lastError.code && <code>{t.lastError.code}</code>} {t.lastError.title}
                          <span className="cm-hint"> {ago(t.lastError.at)}</span>
                        </>
                      ) : (
                        '—'
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <SidePanel
        open={!!current}
        size="lg"
        title={current?.name ?? 'Restaurante'}
        onClose={() => onOpen(null)}
      >
        {current && <TenantDetail t={current} onChanged={onChanged} />}
      </SidePanel>
    </div>
  );
}

function TenantDetail({ t, onChanged }: { t: PanelTenant; onChanged(): void }) {
  const paused = t.own.pausedUntil && new Date(t.own.pausedUntil).getTime() > Date.now();
  return (
    <div className="adm-stack">
      <dl className="adm-kv">
        <dt>Notas hoje</dt>
        <dd>
          {t.docs.today} ({plural(t.docs.okToday, 'autorizada', 'autorizadas')},{' '}
          {plural(t.docs.badToday, 'recusada', 'recusadas')})
          {t.docs.inFlight ? `, ${t.docs.inFlight} em envio` : ''}
        </dd>
        <dt>Contingência</dt>
        <dd>
          {t.docs.contingencyPending
            ? `${t.docs.contingencyPending} sem transmitir, a mais antiga ${ago(t.docs.contingencyOldest)}`
            : 'nenhuma esperando'}
        </dd>
        <dt>Certificado na Focus</dt>
        <dd>{t.focus.certUntil ? `até ${day(t.focus.certUntil)}` : 'validade não informada'}</dd>
        {t.lastError && (
          <>
            <dt>Último erro</dt>
            <dd>
              {t.lastError.code ? `${t.lastError.code}: ` : ''}
              {t.lastError.title} ({NAME[t.lastError.provider]}, {ago(t.lastError.at)})
            </dd>
          </>
        )}
      </dl>
      {paused && (
        <Alert tone="warning">
          A SEFAZ pediu para esperar (consumo indevido, 656). Nada sai pelo emissor do Comandou até{' '}
          {new Date(t.own.pausedUntil!).toLocaleString('pt-BR')}. Tire a pausa na Visão geral.
        </Alert>
      )}
      {t.own.missingItems.length > 0 && (
        <div className="adm-stack" style={{ gap: 6 }}>
          <strong>Para emitir pelo Comandou</strong>
          <MissingLinks tenantId={t.tenantId} items={t.own.missingItems} />
        </div>
      )}
      <EmitterSwitch tenantId={t.tenantId} onChanged={onChanged} />
      <Link className="adm-emitter-link" to={`/restaurantes/${t.tenantId}?aba=nota-fiscal`}>
        Abrir o restaurante
      </Link>
    </div>
  );
}
