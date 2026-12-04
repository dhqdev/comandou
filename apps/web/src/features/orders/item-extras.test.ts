import { describe, expect, it } from 'vitest';
import { itemExtras } from './item-extras';

describe('Complementos do item no pedido (0.322)', () => {
  it('separa o que vai a mais (com valor), o que sai e as escolhas', () => {
    const { extras, note } = itemExtras({
      options: [
        { id: 'a', name: 'Sem cebola', priceDelta: '0.00' },
        { id: 'b', name: 'Bacon extra', priceDelta: '6.00' },
        { id: 'c', name: 'Ao ponto', priceDelta: '0.00' },
      ],
      notes: 'bem caprichado',
    });
    expect(extras.map((e) => [e.kind, e.label, e.price ?? null])).toEqual([
      ['pick', 'Ao ponto', null],
      ['add', 'Bacon extra', '6.00'],
      ['remove', 'Sem cebola', null],
    ]);
    expect(note).toBe('bem caprichado');
  });

  it('complemento do aplicativo sem vínculo (na observação como "+ …") vira etiqueta', () => {
    const { extras, note } = itemExtras({
      options: [],
      notes: 'tirar o picles · + 2x Bacon, Sem tomate',
    });
    expect(extras.map((e) => [e.kind, e.label])).toEqual([
      ['add', '2x Bacon'],
      ['remove', 'Sem tomate'],
    ]);
    expect(note).toBe('tirar o picles');
  });

  it('sem complementos e sem observação não mostra nada', () => {
    expect(itemExtras({ options: [], notes: null })).toEqual({ extras: [], note: null });
  });
});
