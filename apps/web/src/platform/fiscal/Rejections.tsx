import { useState } from 'react';
import { Alert, Skeleton } from '../../design-system';
import { SlideTabs } from '../../features/ui/SlideTabs';
import { useAutoReload, useLoad } from '../OverviewPages';
import { ago, Tag } from '../ui';
import { plural } from './text';
import type { RejectionPeriod, RejectionsResponse } from './types';

const PERIODS: { value: RejectionPeriod; label: string }[] = [
  { value: 'hoje', label: 'Hoje' },
  { value: '7d', label: '7 dias' },
  { value: '30d', label: '30 dias' },
];

/**
 * Emissor fiscal › Recusas: as notas recusadas agrupadas pelo código da SEFAZ, com quantas, de
 * quais restaurantes, a explicação e onde corrigir. Código que o Comandou ainda não explica
 * aparece como "Sem explicação ainda", com o texto da SEFAZ de exemplo.
 */
export function RejectionsTab({ onTenant }: { onTenant(id: string): void }) {
  const [period, setPeriod] = useState<RejectionPeriod>('7d');
  const load = useLoad<RejectionsResponse>(`/platform/fiscal-emitter/rejections?period=${period}`);
  useAutoReload(load.reload, 60_000);
  const r = load.data;
  return (
    <div className="adm-stack">
      <div className="adm-emitter-bar">
        <SlideTabs
          size="sm"
          label="Período das recusas"
          value={period}
          onChange={(v) => setPeriod(v as RejectionPeriod)}
          tabs={PERIODS}
        />
        {r && (
          <span className="adm-sub">
            {r.total} recusada{r.total === 1 ? '' : 's'}
            {r.unknown
              ? ` · ${plural(r.unknown, 'código sem explicação', 'códigos sem explicação')}`
              : ''}
          </span>
        )}
      </div>
      {load.error && !r ? (
        <Alert tone="danger">{load.error}</Alert>
      ) : !r ? (
        <Skeleton variant="list" />
      ) : r.groups.length === 0 ? (
        <div className="adm-panel adm-empty">Nenhuma nota recusada nesse período.</div>
      ) : (
        r.groups.map((g) => (
          <article key={g.code || 'sem-codigo'} className="adm-panel adm-emitter-rej">
            <header className="adm-panel__head">
              {g.code ? <code>{g.code}</code> : <span className="cm-hint">sem código</span>}
              <span className="adm-emitter-rej__title">{g.title}</span>
              {!g.known && <Tag level="warn">sem explicação</Tag>}
              <span className="adm-emitter-rej__count">
                {g.total}
                {g.today ? <span className="cm-hint"> · {g.today} hoje</span> : null}
              </span>
            </header>
            <div className="adm-panel__body adm-emitter-rej__body">
              <p>{g.detail}</p>
              {g.fixWhere && (
                <p>
                  <strong>Onde corrigir:</strong> {g.fixWhere}
                </p>
              )}
              {g.example && (
                <p className="adm-emitter-rej__example">
                  <span className="cm-hint">Texto da SEFAZ:</span> {g.example}
                </p>
              )}
              <div className="adm-emitter-rej__meta">
                <span>
                  {g.providers.comandou ? `${g.providers.comandou} no Comandou` : ''}
                  {g.providers.comandou && g.providers.focus ? ' · ' : ''}
                  {g.providers.focus ? `${g.providers.focus} na Focus` : ''}
                  {' · '}
                  {[
                    g.kinds.nfce ? `${g.kinds.nfce} NFC-e` : '',
                    g.kinds.nfe ? `${g.kinds.nfe} NF-e` : '',
                  ]
                    .filter(Boolean)
                    .join(', ')}
                </span>
                <span className="cm-hint">última {ago(g.lastAt)}</span>
              </div>
              <div className="adm-emitter-chips">
                {g.tenants.map((t) => (
                  <button
                    key={t.tenantId}
                    type="button"
                    className="adm-emitter-chip"
                    onClick={() => onTenant(t.tenantId)}
                  >
                    {t.name} <span className="cm-hint">{t.n}</span>
                  </button>
                ))}
              </div>
            </div>
          </article>
        ))
      )}
    </div>
  );
}
