import { describe, expect, it } from 'vitest';
import { signalOf, SLOW_DB_MS, SLOW_SITE_MS } from './TenantsList';
import type { SiteStatus } from './types';

const site = (state: SiteStatus['state'], webMs = 120, dbMs = 5) =>
  ({
    state,
    web: { ok: state !== 'offline', http: 200, ms: webMs, error: null },
    database: { check: { ok: true, ms: dbMs, error: null } },
  }) as unknown as SiteStatus;

describe('cor da linha do restaurante (0.354)', () => {
  it('verde no ar e rápido, amarelo lento ou pedindo atenção, vermelho fora', () => {
    expect(signalOf(site('online'))).toBe('good');
    expect(signalOf(site('online', SLOW_SITE_MS + 1))).toBe('fair');
    expect(signalOf(site('online', 100, SLOW_DB_MS + 1))).toBe('fair');
    expect(signalOf(site('attention'))).toBe('fair');
    expect(signalOf(site('offline'))).toBe('down');
  });
  it('sem cor enquanto confere, suspenso ou em cadastro', () => {
    expect(signalOf(null)).toBeNull();
    expect(signalOf(site('suspended'))).toBeNull();
    expect(signalOf(site('setup'))).toBeNull();
  });
});
