import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { TenantUpgradeStrip, upgradeStepIndex, upgradeView } from './tenant-upgrade';
import type { TenantUpgradeJob } from './types';

const job = (o: Partial<TenantUpgradeJob>): TenantUpgradeJob => ({
  tenantId: 't1',
  status: 'running',
  step: null,
  error: null,
  version: 'v0.389.0',
  createdAt: '2026-12-11T12:00:00Z',
  startedAt: '2026-12-11T12:00:00Z',
  finishedAt: null,
  ...o,
});
const NOW = Date.parse('2026-12-11T12:03:00Z');

describe('Atualizar restaurante: andamento na linha', () => {
  afterEach(cleanup);

  it('lê a etapa pelo texto do serviço de backup (o mesmo de runUpgrade)', () => {
    expect(upgradeStepIndex(null)).toBe(0);
    expect(upgradeStepIndex('Conferindo as migrações desta versão')).toBe(1);
    expect(upgradeStepIndex('Fazendo um backup antes de atualizar')).toBe(2);
    expect(upgradeStepIndex('Aplicando as migrações da v0.389.0')).toBe(3);
    expect(upgradeStepIndex('Passando o restaurante para a v0.389.0')).toBe(4);
  });

  it('na fila corre sem número; rodando, a barra anda por etapa sem chegar ao fim', () => {
    const q = upgradeView(job({ status: 'queued', startedAt: null }), NOW);
    expect(q).toMatchObject({ phase: 'active', value: null, index: 0 });
    expect(q.note).toMatch(/Na fila/);
    const m = upgradeView(job({ step: 'Aplicando as migrações da v0.389.0' }), NOW);
    expect(m.value).toBeCloseTo(2.5 / 4);
    expect(m.note).toBe('Aplicando as migrações da v0.389.0 · começou há 3 min');
    const last = upgradeView(job({ step: 'Passando o restaurante para a v0.389.0' }), NOW);
    expect(last.value).toBeLessThan(1);
    expect(upgradeView(job({ status: 'done', step: 'Concluído' }), NOW)).toMatchObject({
      phase: 'done',
      value: 1,
      title: 'Atualizado para v0.389.0',
    });
  });

  it('parou: mostra o motivo, marca a etapa que falhou e oferece tentar de novo', () => {
    render(
      <TenantUpgradeStrip
        job={job({
          status: 'failed',
          step: 'Aplicando as migrações da v0.389.0',
          error: 'migração 0181 falhou',
        })}
        onRetry={() => undefined}
      />,
    );
    expect(screen.getByText('A atualização parou')).toBeInTheDocument();
    expect(screen.getByText('migração 0181 falhou')).toBeInTheDocument();
    expect(screen.getByText('Migrações').closest('li')).toHaveAttribute('data-state', 'failed');
    expect(screen.getByText('Backup').closest('li')).toHaveAttribute('data-state', 'done');
    expect(screen.getByRole('button', { name: 'Tentar de novo' })).toBeInTheDocument();
  });

  it('rodando: barra com número e a etapa atual destacada', () => {
    render(<TenantUpgradeStrip job={job({ step: 'Fazendo um backup antes de atualizar' })} />);
    const bar = screen.getByRole('progressbar', {
      name: 'Andamento da atualização do restaurante',
    });
    expect(bar).toHaveAttribute('aria-valuenow', String(Math.round((1.5 / 4) * 100)));
    expect(screen.getByText('Backup').closest('li')).toHaveAttribute('data-state', 'current');
  });
});
