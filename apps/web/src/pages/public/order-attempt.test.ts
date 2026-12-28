import { beforeEach, describe, expect, it } from 'vitest';
import { closeAttempt, openAttempt } from './order-attempt';

describe('chave do envio do pedido', () => {
  beforeEach(() => localStorage.clear());

  it('recarregar a página reenvia com a mesma chave', () => {
    const first = openAttempt(1_000);
    expect(openAttempt(60_000)).toEqual(first);
  });
  it('pedido que entrou (ou foi recusado) libera uma chave nova', () => {
    const first = openAttempt(1_000);
    closeAttempt();
    expect(openAttempt(2_000).key).not.toBe(first.key);
  });
  it('envio esquecido há mais de meia hora não segura o próximo pedido', () => {
    const first = openAttempt(1_000);
    expect(openAttempt(1_000 + 31 * 60_000).key).not.toBe(first.key);
  });
  it('conteúdo estragado no aparelho não atrapalha', () => {
    localStorage.setItem('cm-order-attempt', '{quebrado');
    expect(openAttempt(1_000).key).toBeTruthy();
  });
});
