import { describe, expect, it } from 'vitest';
import { pickLevel } from './rail-fit';

describe('menu lateral que cabe na tela (0.285)', () => {
  it('aperta só o necessário e solta quando volta a caber', () => {
    // Cabe no normal: fica no normal.
    expect(pickLevel(0, () => false)).toBe(0);
    // Só cabe apertando um passo.
    expect(pickLevel(0, (n) => n < 1)).toBe(1);
    // Nem apertando tudo cabe: fica no último passo (e o grupo aberto vem à vista).
    expect(pickLevel(0, () => true)).toBe(2);
    // Estava apertado e o grupo fechou: volta ao normal.
    expect(pickLevel(2, () => false)).toBe(0);
    // Estava no passo 2, mas o 1 já basta.
    expect(pickLevel(2, (n) => n < 1)).toBe(1);
  });
});
