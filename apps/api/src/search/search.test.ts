import { describe, expect, it } from 'vitest';
import { digitsPattern, foldText, wordPattern } from './search';

/** A mesma expressão roda no Postgres; aqui o JavaScript lê igual (só grupos, "|" e escapes). */
const has = (text: string, word: string) => new RegExp(wordPattern(foldText(word))).test(text);

describe('busca sem acento e sem maiúscula', () => {
  it('acha a palavra em qualquer forma, no começo ou no meio', () => {
    expect(has('João Gonçalves', 'joao')).toBe(true);
    expect(has('JOÃO GONÇALVES', 'gonc')).toBe(true);
    expect(has('Pão de açúcar', 'ACUCAR')).toBe(true);
    expect(has('Muñoz', 'munoz')).toBe(true);
    expect(has('João', 'joana')).toBe(false);
  });

  it('sinal digitado vale como texto, nunca como comando da expressão', () => {
    expect(has('Combo 2+1 (família)', '2+1')).toBe(true);
    expect(has('Combo 221', '2+1')).toBe(false);
    expect(has('qualquer coisa', '.*')).toBe(false);
    expect(has('100% cacau', '100%')).toBe(true);
    expect(has('a_b', 'a_b')).toBe(true);
    expect(has('axb', 'a_b')).toBe(false);
    for (const c of '\\^$.|?*+()[]{}%_-/"\'')
      expect(() => new RegExp(wordPattern(c))).not.toThrow();
  });

  it('telefone bate com qualquer pontuação', () => {
    const phone = new RegExp(digitsPattern('9724973'));
    expect(phone.test('(11) 97249-7370')).toBe(true);
    expect(phone.test('5511972497370')).toBe(true);
    expect(phone.test('(11) 97349-7370')).toBe(false);
  });
});
