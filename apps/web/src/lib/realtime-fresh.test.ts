import { describe, expect, it } from 'vitest';
import { needsReload } from './realtime-fresh';

const now = 1_000_000_000;
/** Tela que carregou há 1,5 s, sem nenhuma leitura com problema. */
const opened = { now, since: now - 1_500, problemAt: 0 };

describe('recarregar ao conectar', () => {
  it('nada mudou desde que a tela carregou: não baixa de novo', () => {
    expect(needsReload({ ...opened, idleMs: 60_000 })).toBe(false);
  });

  it('algo mudou depois (ou por perto) de a tela carregar: baixa', () => {
    expect(needsReload({ ...opened, idleMs: 500 })).toBe(true);
    // Mudou um pouco antes: dentro da folga, na dúvida baixa.
    expect(needsReload({ ...opened, idleMs: 3_000 })).toBe(true);
  });

  it('servidor que não sabe dizer (versão antiga, Redis reiniciado): baixa', () => {
    expect(needsReload({ ...opened, idleMs: null })).toBe(true);
    expect(needsReload({ ...opened, idleMs: undefined })).toBe(true);
  });

  it('leitura que falhou ou veio do guardado depois de abrir: baixa', () => {
    expect(needsReload({ ...opened, idleMs: 600_000, problemAt: now - 900 })).toBe(true);
    // Problema antigo, de antes desta tela, não conta.
    expect(needsReload({ ...opened, idleMs: 600_000, problemAt: now - 60_000 })).toBe(false);
  });

  it('caiu e voltou em segundos, sem nada novo: não baixa; parado muito tempo: baixa', () => {
    const back = { now, since: now - 40_000, problemAt: 0 };
    expect(needsReload({ ...back, idleMs: 120_000 })).toBe(false);
    expect(needsReload({ ...back, idleMs: 10_000 })).toBe(true);
    // Tablet que dormiu: o dia pode ter virado.
    expect(needsReload({ ...back, since: now - 6 * 60_000, idleMs: 9_000_000 })).toBe(true);
  });

  it('relógio do aparelho que andou para trás: baixa', () => {
    expect(needsReload({ now, since: now + 5_000, idleMs: 900_000, problemAt: 0 })).toBe(true);
  });
});
