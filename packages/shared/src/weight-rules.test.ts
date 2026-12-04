import { describe, expect, it } from 'vitest';
import {
  DEFAULT_WEIGHT_RULES,
  onlineGramsOk,
  shortGrams,
  startGrams,
  stepGrams,
  weightRules,
} from './weight';

const bolo = weightRules({
  minG: 1000,
  maxG: 6000,
  stepG: 500,
  sizes: [
    { grams: 1500, label: ' até 15 fatias ' },
    { grams: 1000, label: 'até 10 fatias' },
    { grams: 1000, label: 'repetido' },
    { grams: 0, label: 'inválido' },
  ],
  typed: true,
  hint: 'Cada 1 kg rende de 9 a 10 fatias',
});

describe('regras de peso do item', () => {
  it('sem regra vale a da sorveteria (100 g a 5 kg, de 50 em 50 g)', () => {
    expect(weightRules(null)).toEqual(DEFAULT_WEIGHT_RULES);
    expect(onlineGramsOk(350, weightRules(null))).toBe(true);
    expect(onlineGramsOk(375, weightRules(null))).toBe(false);
    expect(onlineGramsOk(5050, weightRules(null))).toBe(false);
  });

  it('arruma os tamanhos: sem repetidos nem inválidos, em ordem, rótulo aparado', () => {
    expect(bolo.sizes).toEqual([
      { grams: 1000, label: 'até 10 fatias' },
      { grams: 1500, label: 'até 15 fatias' },
    ]);
    // Sem tamanho, sempre dá para digitar; máximo nunca abaixo do mínimo.
    expect(weightRules({ typed: false }).typed).toBe(true);
    expect(weightRules({ minG: 2000, maxG: 1000 }).maxG).toBe(2000);
  });

  it('aceita os tamanhos e, se deixar digitar, o peso no passo e na faixa', () => {
    expect(onlineGramsOk(1500, bolo)).toBe(true);
    expect(onlineGramsOk(2500, bolo)).toBe(true);
    expect(onlineGramsOk(2300, bolo)).toBe(false);
    expect(onlineGramsOk(6500, bolo)).toBe(false);
    const soTamanhos = weightRules({ ...bolo, typed: false });
    expect(onlineGramsOk(2500, soTamanhos)).toBe(false);
    expect(onlineGramsOk(1000, soTamanhos)).toBe(true);
  });

  it('começa no primeiro tamanho; os botões andam pelo passo e pelos tamanhos', () => {
    expect(startGrams(bolo)).toBe(1000);
    expect(startGrams(weightRules(null))).toBe(500);
    expect(stepGrams(1000, 1, bolo)).toBe(1500);
    expect(stepGrams(1000, -1, bolo)).toBeNull();
    expect(stepGrams(6000, 1, bolo)).toBeNull();
    const soTamanhos = weightRules({ ...bolo, typed: false });
    expect(stepGrams(1500, 1, soTamanhos)).toBeNull();
    expect(stepGrams(1500, -1, soTamanhos)).toBe(1000);
  });

  it('peso curto para os tamanhos', () => {
    expect(shortGrams(1000)).toBe('1 kg');
    expect(shortGrams(1500)).toBe('1,5 kg');
    expect(shortGrams(750)).toBe('750 g');
  });
});

describe('campo em kg', () => {
  it('lê kg sem unidade e g/kg com a unidade', async () => {
    const { parseKgInput, kgInput } = await import('./weight');
    expect(parseKgInput('1,5')).toBe(1500);
    expect(parseKgInput('2')).toBe(2000);
    expect(parseKgInput('750 g')).toBe(750);
    expect(parseKgInput('0')).toBeNull();
    expect(parseKgInput('abc')).toBeNull();
    expect(kgInput(1500)).toBe('1,5');
    expect(kgInput(12000)).toBe('12');
  });
});
