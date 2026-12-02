import { describe, expect, it } from 'vitest';
import { fillQuickReply } from './quick-reply';

describe('respostas rápidas: variáveis', () => {
  it('troca cliente (primeiro nome), loja e link', () => {
    expect(
      fillQuickReply('Oi, {cliente}! Aqui é da {loja}. Cardápio: {link}', {
        cliente: '  Maria Souza ',
        loja: 'Pizzaria Bella',
        link: 'https://bella.comandou.app',
      }),
    ).toBe('Oi, Maria! Aqui é da Pizzaria Bella. Cardápio: https://bella.comandou.app');
  });

  it('sem nome, a vírgula e o espaço somem junto', () => {
    expect(fillQuickReply('Oi, {cliente}! Tudo bem?', {})).toBe('Oi! Tudo bem?');
    expect(fillQuickReply('Só um minutinho, {cliente}, que já respondo', {})).toBe(
      'Só um minutinho, que já respondo',
    );
  });

  it('texto sem variável fica igual', () => {
    expect(fillQuickReply('Nossa chave Pix é 123', { cliente: 'Ana' })).toBe(
      'Nossa chave Pix é 123',
    );
  });
});
