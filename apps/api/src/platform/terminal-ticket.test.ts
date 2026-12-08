import { describe, expect, it } from 'vitest';
import { signTerminalTicket, TERMINAL_TICKET_MS, verifyTerminalTicket } from './terminal-ticket';

const KEY = 'chave-de-teste';

describe('ticket do terminal da VM', () => {
  it('vale uma vez, só para o mesmo admin e a mesma sessão', () => {
    const t = signTerminalTicket(KEY, 'admin-1', 'sessao-1');
    expect(verifyTerminalTicket(KEY, t, 'admin-2', 'sessao-1')).toBe(false);
    expect(verifyTerminalTicket(KEY, t, 'admin-1', 'sessao-2')).toBe(false);
    expect(verifyTerminalTicket(KEY, t, 'admin-1', 'sessao-1')).toBe(true);
    expect(verifyTerminalTicket(KEY, t, 'admin-1', 'sessao-1')).toBe(false);
  });

  it('recusa vencido, outra chave e assinatura mexida', () => {
    const t = signTerminalTicket(KEY, 'a', 's');
    expect(verifyTerminalTicket(KEY, t, 'a', 's', Date.now() + TERMINAL_TICKET_MS + 1)).toBe(false);
    expect(verifyTerminalTicket('outra', t, 'a', 's')).toBe(false);
    expect(verifyTerminalTicket(KEY, `${t}x`, 'a', 's')).toBe(false);
    expect(verifyTerminalTicket(KEY, 'lixo', 'a', 's')).toBe(false);
    expect(verifyTerminalTicket(KEY, undefined, 'a', 's')).toBe(false);
  });
});
