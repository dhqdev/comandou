import { describe, expect, it } from 'vitest';
import { cnpjAddressLine, cnpjSituation, type CnpjFound } from './cnpj-lookup';

const base: CnpjFound = {
  cnpj: '00000000000191',
  razaoSocial: 'BANCO DO BRASIL SA',
  nomeFantasia: 'DIRECAO GERAL',
  situacao: 'Ativa',
  ativa: true,
  regimeTributario: 3,
  endereco: {
    logradouro: 'Quadra SAUN Quadra 5 Lote B',
    numero: 'S/N',
    complemento: 'Andar 1 a 16',
    bairro: 'Asa Norte',
    municipio: 'Brasília',
    uf: 'DF',
    cep: '70040912',
    ibge: '5300108',
  },
};

describe('cnpj-lookup', () => {
  it('monta o endereço numa linha com o CEP mascarado', () => {
    expect(cnpjAddressLine(base.endereco)).toBe(
      'Quadra SAUN Quadra 5 Lote B, S/N - Andar 1 a 16 - Asa Norte, Brasília/DF - CEP 70040-912',
    );
  });
  it('não deixa traço sobrando quando falta parte do endereço', () => {
    expect(cnpjAddressLine({ ...base.endereco, complemento: null, bairro: '', cep: '' })).toBe(
      'Quadra SAUN Quadra 5 Lote B, S/N - Brasília/DF',
    );
  });
  it('escreve a situação na Receita', () => {
    expect(cnpjSituation(base)).toBe('ativa na Receita');
    expect(cnpjSituation({ ...base, ativa: false, situacao: 'Baixada' })).toBe(
      'baixada na Receita',
    );
  });
});
