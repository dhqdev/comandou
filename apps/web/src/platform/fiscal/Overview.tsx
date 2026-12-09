import { useState } from 'react';
import { Alert, Button, Skeleton, useToast } from '../../design-system';
import { api } from '../../lib/api';
import { ago, Dot, Section, Tile } from '../ui';
import { plural } from './text';
import type { FiscalPanel, PanelAction, PanelLevel } from './types';

export type PanelTab =
  | 'geral'
  | 'restaurantes'
  | 'recusas'
  | 'estados'
  | 'certificados'
  | 'atualizacoes'
  | 'ia'
  | 'config';

/** O que cada botão de alerta faz (mesmo botão na Visão geral, Restaurantes e Certificados). */
export function useAlertAction(go: (tab: PanelTab, tenantId?: string) => void, done: () => void) {
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  async function run(key: string, a: PanelAction) {
    if (a.kind === 'tab') return go(a.tab);
    if (a.kind === 'tenant') return go('restaurantes', a.tenantId);
    setBusy(key);
    try {
      if (a.kind === 'unpause') {
        await api(`/platform/fiscal-emitter/tenants/${a.tenantId}/unpause`, { method: 'POST' });
        toast('Pausa tirada: as notas voltam a sair', 'success');
      } else if (a.kind === 'notify') {
        const r = await api<{ emailed: boolean; support: boolean; to: string | null }>(
          `/platform/fiscal-emitter/certificates/${a.tenantId}/notify`,
          { method: 'POST', json: { where: a.where } },
        );
        toast(
          r.emailed
            ? `Aviso enviado por e-mail (${r.to}) e no Suporte`
            : 'Aviso enviado no Suporte (o restaurante não tem e-mail)',
          'success',
        );
      } else if (a.kind === 'check') {
        const r = await api<{ checked: number; down: number }>(
          '/platform/fiscal-emitter/states/check',
          { method: 'POST' },
        );
        toast(
          r.checked === 0
            ? 'Nada consultado: nenhum restaurante no emissor do Comandou com certificado que abre'
            : r.down
              ? `${r.down} de ${r.checked} sem responder`
              : `${plural(r.checked, 'consulta', 'consultas')}: tudo no ar`,
          r.down ? 'danger' : 'success',
        );
      }
      done();
    } catch (e) {
      toast((e as Error).message, 'danger');
    } finally {
      setBusy(null);
    }
  }
  return { run, busy };
}

const okBad = (ok: number, bad: number) =>
  `${plural(ok, 'autorizada', 'autorizadas')} · ${plural(bad, 'recusada', 'recusadas')}`;

const LEVEL: Record<PanelLevel, 'bad' | 'warn' | 'info'> = {
  bad: 'bad',
  warn: 'warn',
  info: 'info',
};

function secs(n: number | null) {
  if (n === null) return '—';
  return n < 10
    ? `${n.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} s`
    : `${Math.round(n)} s`;
}

/**
 * Emissor fiscal › Visão geral: notas de hoje por emissor, recusas, tempo até a autorização,
 * contingência e os alertas, cada um com o botão que resolve.
 */
export function OverviewTab({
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
  if (!data) return <Skeleton variant="cards" />;
  const { today, rejections, contingency, counts } = data;
  const rejLevel =
    rejections.last24h >= 5 && rejections.last24h > Math.max(3, rejections.avgPerDay * 2)
      ? 'warn'
      : undefined;
  return (
    <div className="adm-stack">
      {data.platform.simulated && (
        <Alert tone="info">
          Este servidor manda as notas do emissor do Comandou para a SEFAZ simulada
          (desenvolvimento): nada aqui vale como nota de verdade.
        </Alert>
      )}
      {data.unreadable.length > 0 && (
        <Alert tone="warning">
          Não deu para ler o banco de {data.unreadable.join(', ')}: os números abaixo ficam sem
          esses restaurantes.
        </Alert>
      )}
      <div className="adm-grid adm-grid--3 adm-emitter-tiles">
        <Tile
          label="Notas hoje · Comandou"
          value={today.comandou.total}
          sub={okBad(today.comandou.ok, today.comandou.bad)}
          level={today.comandou.bad ? 'warn' : undefined}
        />
        <Tile
          label="Notas hoje · Focus"
          value={today.focus.total}
          sub={okBad(today.focus.ok, today.focus.bad)}
          level={today.focus.bad ? 'warn' : undefined}
        />
        <Tile
          label="Recusas em 24 h"
          value={rejections.last24h}
          sub={`média de ${rejections.avgPerDay.toLocaleString('pt-BR')} por dia na semana`}
          level={rejLevel}
          onClick={() => go('recusas')}
        />
        <Tile
          label="Tempo até autorizar"
          value={secs(today.comandou.avgSecs)}
          sub={`Focus: ${secs(today.focus.avgSecs)}`}
        />
        <Tile
          label="Contingência sem transmitir"
          value={contingency.pending}
          sub={
            contingency.oldest
              ? `${plural(contingency.tenants, 'restaurante', 'restaurantes')}, a mais antiga ${ago(contingency.oldest)}`
              : 'nenhuma esperando'
          }
          level={contingency.pending ? 'warn' : undefined}
        />
        <Tile
          label="Restaurantes emitindo"
          value={counts.tenants}
          sub={`${counts.own} no Comandou · ${counts.focus} na Focus`}
          onClick={() => go('restaurantes')}
        />
      </div>

      <Section
        title="Alertas"
        sub={data.alerts.length ? String(data.alerts.length) : undefined}
        actions={<span className="adm-sub">atualizado {ago(data.generatedAt)}</span>}
      >
        {data.alerts.length === 0 ? (
          <div className="adm-panel adm-empty">Nada pedindo atenção agora.</div>
        ) : (
          <ul className="adm-panel adm-rows">
            {data.alerts.map((a) => (
              <li key={a.key}>
                <div className="adm-row adm-emitter-alert">
                  <Dot level={LEVEL[a.level]} />
                  <span className="adm-row__main">
                    <span className="adm-emitter-alert__text">{a.text}</span>
                    {a.whatsapp && (
                      <span className="adm-row__meta">Também avisado no WhatsApp do painel</span>
                    )}
                  </span>
                  <Button
                    size="sm"
                    variant="secondary"
                    loading={act.busy === a.key}
                    disabled={!!act.busy}
                    onClick={() => void act.run(a.key, a.action)}
                  >
                    {a.action.label}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
}
