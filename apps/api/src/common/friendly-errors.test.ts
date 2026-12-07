import { describe, expect, it } from 'vitest';
import { friendlyHttpMessage, INTERNAL_MESSAGE } from './http-exception.filter';

describe('mensagem de erro clara para a pessoa (0.352)', () => {
  it('troca as mensagens padrão em inglês por frases em português', () => {
    expect(friendlyHttpMessage(404, 'Cannot GET /api/v1/nada')).toMatch(/Não encontramos/);
    expect(friendlyHttpMessage(429, 'ThrottlerException: Too Many Requests')).toMatch(
      /Muitas tentativas/,
    );
    expect(friendlyHttpMessage(403, 'Forbidden resource')).toMatch(/permissão/);
    expect(friendlyHttpMessage(400, 'Validation failed (uuid is expected)')).toMatch(/Confira/);
    expect(friendlyHttpMessage(401, 'Unauthorized')).toMatch(/Entre de novo/);
    expect(friendlyHttpMessage(500, undefined)).toBe(INTERNAL_MESSAGE);
    expect(friendlyHttpMessage(422, ['name must be a string'])).toMatch(/Confira/);
  });

  it('mantém a mensagem que o sistema escreveu', () => {
    expect(friendlyHttpMessage(422, 'Envie um arquivo')).toBe('Envie um arquivo');
    expect(friendlyHttpMessage(401, 'PIN incorreto')).toBe('PIN incorreto');
    expect(friendlyHttpMessage(409, 'Comanda já está fechada')).toBe('Comanda já está fechada');
  });
});
