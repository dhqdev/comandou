import { describe, expect, it } from 'vitest';
import { normalizeDocument } from '@comandou/shared';
import { maskCnpj, maskCpf, maskDocument } from './br-format';

describe('máscaras de CPF e CNPJ', () => {
  it('CPF só com números', () => {
    expect(maskCpf('123.456.789-0a9')).toBe('123.456.789-09');
    expect(maskCpf('1234')).toBe('123.4');
  });

  it('CNPJ antigo segue igual', () => {
    expect(maskCnpj('11444777000161')).toBe('11.444.777/0001-61');
  });

  it('CNPJ novo mantém as letras, em maiúsculas, enquanto digita', () => {
    expect(maskCnpj('12abc34501de35')).toBe('12.ABC.345/01DE-35');
    expect(maskCnpj('12abc3')).toBe('12.ABC.3');
    expect(maskCnpj('12.ABC.345/01DE-35xyz')).toBe('12.ABC.345/01DE-35');
  });

  it('CPF ou CNPJ: até 11 números é CPF; letra ou mais números vira CNPJ', () => {
    expect(maskDocument('12345678909')).toBe('123.456.789-09');
    expect(maskDocument('11444777000161')).toBe('11.444.777/0001-61');
    expect(maskDocument('12A')).toBe('12.A');
    expect(normalizeDocument(maskDocument('12abc34501de35'))).toBe('12ABC34501DE35');
  });
});
