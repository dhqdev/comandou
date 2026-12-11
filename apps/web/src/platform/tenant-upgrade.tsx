import { Check, X } from 'lucide-react';
import { ProgressBar } from '../design-system';
import type { TenantUpgradeJob } from './types';

/**
 * Andamento do "Atualizar" de um restaurante na lista de Restaurantes (0.389, pedido do David:
 * "quando eu atualizo não aparece nada dizendo que está atualizando, tipo uma barra"). O serviço de
 * backup faz o trabalho `upgrade` e grava a etapa em `tenant_db_jobs.step` (`runUpgrade` de
 * `apps/api/src/backup/db-jobs.ts`); a tela lê por `GET /platform/tenant-upgrades` e põe a barra
 * na linha do restaurante. Etapa nova no `runUpgrade` = uma entrada em `UPGRADE_STEPS`.
 */
export const UPGRADE_STEPS: { key: string; label: string; match: RegExp }[] = [
  { key: 'queue', label: 'Na fila', match: /^$/ },
  { key: 'check', label: 'Conferir', match: /Conferindo/i },
  { key: 'backup', label: 'Backup', match: /backup/i },
  { key: 'migrate', label: 'Migrações', match: /Aplicando as migra/i },
  { key: 'switch', label: 'Trocar versão', match: /Passando o restaurante/i },
];

export interface UpgradeView {
  /** Ativo (na fila ou rodando), concluído ou com erro. */
  phase: 'active' | 'done' | 'failed';
  title: string;
  note: string;
  /** null = barra sem número (na fila, ainda sem etapa). */
  value: number | null;
  /** Índice da etapa atual em `UPGRADE_STEPS` (a última quando terminou). */
  index: number;
}

/** Etapa atual pelo texto gravado pelo serviço de backup. */
export function upgradeStepIndex(step: string | null): number {
  if (!step) return 0;
  for (let i = UPGRADE_STEPS.length - 1; i > 0; i--)
    if (UPGRADE_STEPS[i]!.match.test(step)) return i;
  return 1;
}

/** O que a linha mostra para o trabalho de atualização de um restaurante. */
export function upgradeView(job: TenantUpgradeJob, now = Date.now()): UpgradeView {
  const to = job.version ?? 'a versão nova';
  const last = UPGRADE_STEPS.length - 1;
  if (job.status === 'done')
    return {
      phase: 'done',
      title: `Atualizado para ${to}`,
      note: 'Concluído',
      value: 1,
      index: last + 1,
    };
  if (job.status === 'failed') {
    const index = upgradeStepIndex(job.step);
    return {
      phase: 'failed',
      title: 'A atualização parou',
      note: job.error ?? job.step ?? 'Erro sem detalhe',
      value: null,
      index,
    };
  }
  const since = Date.parse(job.startedAt ?? job.createdAt);
  const mins = Number.isFinite(since) ? Math.floor(Math.max(0, now - since) / 60_000) : 0;
  const elapsed = mins < 1 ? 'agora há pouco' : `há ${mins} min`;
  if (job.status === 'queued' || !job.step)
    return {
      phase: 'active',
      title: `Atualizando para ${to}`,
      note: `Na fila, esperando o serviço de backup · ${elapsed}`,
      value: null,
      index: 0,
    };
  const index = upgradeStepIndex(job.step);
  return {
    phase: 'active',
    title: `Atualizando para ${to}`,
    note: `${job.step} · começou ${elapsed}`,
    // Meio da etapa atual: a barra anda a cada etapa e nunca chega a 100% antes do fim.
    value: (index - 0.5) / last,
    index,
  };
}

/** Faixa com a barra e as etapas, embaixo da linha do restaurante. */
export function TenantUpgradeStrip({
  job,
  onRetry,
}: {
  job: TenantUpgradeJob;
  onRetry?: () => void;
}) {
  const v = upgradeView(job);
  return (
    <div
      className="adm-tup"
      data-phase={v.phase}
      role="status"
      aria-live="polite"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="adm-tup__head">
        <strong>{v.title}</strong>
        <span className="adm-tup__note">{v.note}</span>
        {v.phase === 'failed' && onRetry && (
          <button type="button" className="adm-action" onClick={onRetry}>
            Tentar de novo
          </button>
        )}
      </div>
      {v.phase !== 'failed' && (
        <ProgressBar value={v.value} label="Andamento da atualização do restaurante" />
      )}
      <ol className="adm-tup__steps">
        {UPGRADE_STEPS.slice(1).map((s, i) => {
          const n = i + 1;
          const state =
            v.phase === 'failed' && n === v.index
              ? 'failed'
              : n < v.index
                ? 'done'
                : n === v.index && v.phase === 'active'
                  ? 'current'
                  : 'todo';
          return (
            <li key={s.key} data-state={state}>
              <span className="adm-tup__mark" aria-hidden>
                {state === 'done' ? <Check size={11} /> : state === 'failed' ? <X size={11} /> : n}
              </span>
              {s.label}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
