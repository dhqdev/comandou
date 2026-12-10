import { describe, expect, it } from 'vitest';
import {
  allocateCents,
  fromCents,
  multiplyCents,
  toCents,
  validateTenantSlug,
  roleHas,
  DEFAULT_ROLE_PERMISSIONS,
  ROLES,
  ROLE_HINTS,
  isMoneyString,
  waiterLevel,
  challengeProgress,
  WAITER_DAILY_CHALLENGES,
} from './index';

describe('allocateCents', () => {
  it('reparte sem perder centavo e proporcionalmente', () => {
    expect(allocateCents(100, [1, 1, 1])).toEqual([34, 33, 33]);
    expect(allocateCents(500, [1000, 3000])).toEqual([125, 375]);
    expect(allocateCents(0, [5, 5])).toEqual([0, 0]);
    const r = allocateCents(997, [2590, 4500, 1]);
    expect(r.reduce((a, b) => a + b, 0)).toBe(997);
    expect(r[2]).toBe(0);
  });
  it('recusa entradas inválidas', () => {
    expect(() => allocateCents(10, [0, 0])).toThrow();
    expect(() => allocateCents(-1, [1])).toThrow();
    expect(() => allocateCents(10, [1.5])).toThrow();
  });
});

describe('money', () => {
  it('converte strings decimais em centavos sem ponto flutuante', () => {
    expect(toCents('12.90')).toBe(1290);
    expect(toCents('12.9')).toBe(1290);
    expect(toCents('0.1')).toBe(10);
    expect(toCents('-3')).toBe(-300);
    expect(fromCents(toCents('0.1') + toCents('0.2'))).toBe('0.30');
  });
  it('rejeita formatos inválidos', () => {
    expect(() => toCents('1.999')).toThrow();
    expect(() => toCents('abc')).toThrow();
    expect(isMoneyString('1e3')).toBe(false);
  });
  it('formata centavos', () => {
    expect(fromCents(5)).toBe('0.05');
    expect(fromCents(-1205)).toBe('-12.05');
  });
  it('multiplica com arredondamento half-even', () => {
    expect(multiplyCents(1000, 3)).toBe(3000);
    expect(multiplyCents(999, 0.5)).toBe(500); // 499.5 -> 500 (par)
    expect(multiplyCents(997, 0.5)).toBe(498); // 498.5 -> 498 (par)
  });
});

describe('tenant slug', () => {
  it('aceita slugs válidos', () => {
    expect(validateTenantSlug('maorefato').ok).toBe(true);
    expect(validateTenantSlug('bar-do-ze-2').ok).toBe(true);
  });
  it('rejeita slugs inválidos ou reservados', () => {
    for (const s of [
      'ab',
      '-abc',
      'abc-',
      'a--b',
      'Maiusculo',
      'com.ponto',
      'api',
      'admin',
      'x'.repeat(41),
    ]) {
      expect(validateTenantSlug(s).ok).toBe(false);
    }
  });
});

describe('roles', () => {
  it('aplica permissões padrão por papel', () => {
    expect(roleHas('owner', 'users:manage')).toBe(true);
    expect(roleHas('waiter', 'cash:close')).toBe(false);
    expect(roleHas('kitchen', 'catalog:write')).toBe(false);
  });
  it('garçom lança pedidos mas não gere pedidos, caixa nem desconto', () => {
    expect(roleHas('waiter', 'orders:write')).toBe(true);
    expect(roleHas('waiter', 'tables:operate')).toBe(true);
    for (const p of [
      'orders:manage',
      'orders:discount',
      'orders:cancel',
      'payments:create',
    ] as const)
      expect(roleHas('waiter', p)).toBe(false);
    for (const r of ['owner', 'manager', 'cashier', 'attendant'] as const)
      expect(roleHas(r, 'orders:manage')).toBe(true);
  });
  it('entregador e cozinha só têm a própria tela', () => {
    expect(DEFAULT_ROLE_PERMISSIONS.driver).toEqual(['delivery:operate']);
    expect(roleHas('kitchen', 'kitchen:operate')).toBe(true);
    for (const r of ['driver', 'kitchen'] as const)
      for (const p of ['orders:read', 'orders:write', 'customers:read', 'settings:manage'] as const)
        expect(roleHas(r, p)).toBe(false);
  });
  it('contador: lê o fiscal e cuida dos padrões (0.346, 0.388)', () => {
    expect(DEFAULT_ROLE_PERMISSIONS.accountant).toEqual(['fiscal:read', 'fiscal:rules']);
    for (const p of [
      'fiscal:emit',
      'fiscal:manage',
      'orders:read',
      'customers:read',
      'finance:read',
      'cash:operate',
      'reports:read',
      'catalog:read',
    ] as const)
      expect(roleHas('accountant', p)).toBe(false);
    // Quem já cuidava do fiscal também lê.
    for (const r of ['owner', 'manager'] as const) expect(roleHas(r, 'fiscal:read')).toBe(true);
  });
  it('a equipe tem só os oito perfis', () => {
    expect([...ROLES]).toEqual([
      'owner',
      'manager',
      'cashier',
      'attendant',
      'waiter',
      'kitchen',
      'driver',
      'accountant',
    ]);
    for (const r of ROLES) expect(ROLE_HINTS[r]).toBeTruthy();
  });
});

describe('desafios do garçom', () => {
  it('calcula o selo e o próximo', () => {
    expect(waiterLevel(0).seal.name).toBe('Bem-vindo');
    expect(waiterLevel(0).next?.orders).toBe(1);
    const l = waiterLevel(3);
    expect(l.seal.name).toBe('Iniciante');
    expect(l.missing).toBe(2);
    expect(l.progress).toBeCloseTo(0.5);
    expect(waiterLevel(20).seal.name).toBe('Sênior');
    expect(waiterLevel(9999)).toMatchObject({ missing: 0, progress: 1 });
  });
  it('mede o progresso das metas do dia', () => {
    const day = { orders: 2, tables: 3, sales: '150.00' };
    const [orders, tables, sales] = WAITER_DAILY_CHALLENGES;
    expect(challengeProgress(orders!, day)).toBeCloseTo(0.4);
    expect(challengeProgress(tables!, day)).toBe(1);
    expect(challengeProgress(sales!, day)).toBeCloseTo(0.5);
  });
});

describe('autoAvatar', () => {
  it('é sempre o mesmo para a mesma conta e está na lista', async () => {
    const { autoAvatar, CUSTOMER_AVATARS } = await import('./avatars');
    const id = '9b7c1d2e-0000-4000-8000-000000000001';
    expect(autoAvatar(id)).toBe(autoAvatar(id));
    expect(CUSTOMER_AVATARS).toContain(autoAvatar(id));
    const seen = new Set(
      Array.from({ length: 60 }, (_, i) => autoAvatar(`${id.slice(0, -2)}${i}`)),
    );
    expect(seen.size).toBeGreaterThan(4);
  });
});
