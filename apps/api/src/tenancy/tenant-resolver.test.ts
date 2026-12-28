import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Env } from '../config/env';
import type { DatabaseService } from '../database/database.service';
import { TenantResolverService } from './tenant-resolver.service';

const HOST = 'fumaca.comandou.test';

function make(ms: number) {
  const row = { id: 't1', slug: 'fumaca', name: 'Fumaça', status: 'provisioned' };
  let found = true;
  const queryUnscoped = vi.fn(async (sql: string) =>
    sql.includes('app_resolve_tenant') && found ? [{ ...row }] : [],
  );
  const resolver = new TenantResolverService(
    { queryUnscoped } as unknown as DatabaseService,
    { COMANDOU_BASE_DOMAIN: 'comandou.test', TENANT_CACHE_MS: ms } as Env,
  );
  return { resolver, queryUnscoped, row, lose: () => (found = false) };
}

describe('memória curta do endereço do restaurante', () => {
  afterEach(() => vi.useRealTimers());

  it('pergunta ao banco uma vez e de novo quando o prazo acaba', async () => {
    vi.useFakeTimers();
    const { resolver, queryUnscoped } = make(3_000);
    for (let i = 0; i < 5; i++) expect(await resolver.resolve(HOST)).toMatchObject({ ok: true });
    expect(queryUnscoped).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(3_001);
    await resolver.resolve(HOST);
    expect(queryUnscoped).toHaveBeenCalledTimes(2);
  });

  it('esquece na hora o restaurante que mudou, e só ele', async () => {
    const { resolver, row, queryUnscoped } = make(3_000);
    await resolver.resolve(HOST);
    resolver.forget('outro');
    await resolver.resolve(HOST);
    expect(queryUnscoped).toHaveBeenCalledTimes(1);
    row.status = 'suspended';
    resolver.forget('t1');
    expect(await resolver.resolve(HOST)).toMatchObject({ tenant: { status: 'suspended' } });
  });

  it('não guarda suspenso, em mudança nem endereço que não existe', async () => {
    const { resolver, row, queryUnscoped, lose } = make(3_000);
    for (const status of ['suspended', 'moving']) {
      row.status = status;
      queryUnscoped.mockClear();
      await resolver.resolve(HOST);
      await resolver.resolve(HOST);
      expect(queryUnscoped).toHaveBeenCalledTimes(2);
    }
    lose();
    expect(await resolver.resolve(HOST)).toEqual({ ok: false, reason: 'not-found' });
  });

  it('quem recebe o restaurante não altera o que ficou guardado', async () => {
    const { resolver } = make(3_000);
    const a = await resolver.resolve(HOST);
    if (a.ok) a.tenant.name = 'Mexido';
    expect(await resolver.resolve(HOST)).toMatchObject({ tenant: { name: 'Fumaça' } });
  });
});
