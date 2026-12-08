import { describe, expect, it } from 'vitest';
import { ChaveInvalida, chaveValida, lerChave, montarChave, sortearCnf } from './chave';
import { aammDe, aliquota, dataHoraSefaz, diaDe, fusoDaUf, quantidade } from './formatos';

describe('chave de acesso', () => {
  const partes = {
    uf: 'SP' as const,
    aamm: '2612',
    cnpj: '12345678000195',
    modelo: '65' as const,
    serie: 2,
    numero: 1,
    tpEmis: 1,
    cNF: '12345678',
  };

  it('44 posições na ordem do leiaute e DV pelo módulo 11', () => {
    const k = montarChave(partes);
    expect(k).toHaveLength(44);
    expect(k.slice(0, 43)).toBe('3526121234567800019565002000000001112345678');
    // Conta à mão: pesos 2..9 da direita para a esquerda.
    let sum = 0;
    let w = 2;
    for (let i = 42; i >= 0; i--) {
      sum += Number(k[i]) * w;
      w = w === 9 ? 2 : w + 1;
    }
    const r = sum % 11;
    expect(Number(k[43])).toBe(r < 2 ? 0 : 11 - r);
    expect(chaveValida(k)).toBe(true);
  });

  it('CNPJ com letras: o caractere vale o código ASCII menos 48', () => {
    const k = montarChave({ ...partes, cnpj: '12.ABC.345/01DE-35' });
    expect(k.slice(6, 20)).toBe('12ABC34501DE35');
    expect(chaveValida(k)).toBe(true);
    // Mesmo valor da Focus simulada (tools/focus-simulada/sim.test.mjs).
    expect(k).toBe('35261212ABC34501DE35650020000000011123456788');
  });

  it('desmonta a chave e recusa DV errado', () => {
    const k = montarChave({ ...partes, tpEmis: 9, numero: 123456 });
    expect(lerChave(k)).toMatchObject({
      cUF: '35',
      modelo: '65',
      serie: 2,
      numero: 123456,
      tpEmis: 9,
    });
    const errada = k.slice(0, 43) + ((Number(k[43]) + 1) % 10);
    expect(chaveValida(errada)).toBe(false);
    expect(() => lerChave(errada)).toThrow(ChaveInvalida);
  });

  it('recusa partes fora do leiaute', () => {
    expect(() => montarChave({ ...partes, serie: 1000 })).toThrow(ChaveInvalida);
    expect(() => montarChave({ ...partes, numero: 0 })).toThrow(ChaveInvalida);
    expect(() => montarChave({ ...partes, cNF: '123' })).toThrow(ChaveInvalida);
  });

  it('cNF nunca igual ao número da nota nem com todos os dígitos iguais', () => {
    const seq = [1, 11_111_111, 42];
    const rand = () => seq.shift()!;
    expect(sortearCnf(1, rand)).toBe('00000042');
  });
});

describe('formatos da SEFAZ', () => {
  it('data e hora no fuso do estado', () => {
    const d = new Date('2026-12-08T15:30:05Z');
    expect(dataHoraSefaz(d, fusoDaUf('SP'))).toBe('2026-12-08T12:30:05-03:00');
    expect(dataHoraSefaz(d, fusoDaUf('AM'))).toBe('2026-12-08T11:30:05-04:00');
    expect(dataHoraSefaz(d, fusoDaUf('AC'))).toBe('2026-12-08T10:30:05-05:00');
    expect(aammDe('2026-12-08T12:30:05-03:00')).toBe('2612');
    expect(diaDe('2026-12-08T12:30:05-03:00')).toBe('08');
  });

  it('alíquota com 2 a 4 casas e quantidade com até 4', () => {
    expect(aliquota('0.9')).toBe('0.90');
    expect(aliquota('18')).toBe('18.00');
    expect(aliquota('1.65')).toBe('1.65');
    expect(aliquota('0.54')).toBe('0.54');
    expect(aliquota('12.3456')).toBe('12.3456');
    expect(aliquota('7.123')).toBe('7.123');
    expect(quantidade('2.000')).toBe('2');
    expect(quantidade('0.33333')).toBe('0.3333');
    expect(quantidade('1.250')).toBe('1.25');
  });
});
