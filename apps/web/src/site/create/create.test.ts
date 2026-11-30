import { describe, expect, it } from 'vitest';
import { fromBr, maskCep, maskDocument, splitAddress, toBr } from './create-api';
import { nameFromReply } from './CreatePage';

describe('conversa de criar (0.282)', () => {
  it('tira o nome de dentro da resposta', () => {
    expect(nameFromReply('não, o nome é mcmax')).toBe('Mcmax');
    expect(nameFromReply('nao o nome e macmax burger')).toBe('Macmax Burger');
    expect(nameFromReply('Se chama Cantina da Nona')).toBe('Cantina da Nona');
    expect(nameFromReply('MacMax Burger')).toBe('MacMax Burger');
    expect(nameFromReply('"Bar do Zé".')).toBe('Bar do Zé');
  });

  it('preço como a pessoa digita e de volta', () => {
    expect(fromBr('24,90')).toBe('24.90');
    expect(fromBr('1.250,00')).toBe('1250.00');
    expect(fromBr('18')).toBe('18.00');
    expect(fromBr('')).toBeNull();
    expect(toBr('7.50')).toBe('7,50');
    expect(maskDocument('11222333000181')).toBe('11.222.333/0001-81');
  });

  it('separa o endereço escrito de uma vez para achar no mapa (0.286)', () => {
    expect(splitAddress('Rua Augusta, 1200 - Consolação, São Paulo')).toEqual({
      street: 'Rua Augusta',
      number: '1200',
      district: 'Consolação',
      city: 'São Paulo',
    });
    expect(splitAddress('Av. Paulista 900, Bela Vista')).toEqual({
      street: 'Av. Paulista',
      number: '900',
      district: 'Bela Vista',
      city: '',
    });
    expect(splitAddress('Rua das Flores, nº 45')).toMatchObject({
      street: 'Rua das Flores',
      number: '45',
    });
    expect(maskCep('01304001')).toBe('01304-001');
  });
});
