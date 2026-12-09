import { describe, expect, it } from 'vitest';
import { tabelaDeTeste } from '../../test/ncm-apoio';
import { lerTabelaNcm, paraBusca, TabelaNcmInvalida } from './ncm-tabela';

describe('tabela NCM oficial (Siscomex)', () => {
  it('só os códigos de 8 números, com a posição e os níveis de cima na descrição', () => {
    const t = lerTabelaNcm(tabelaDeTeste(), new Date('2026-12-09T12:00:00Z'));
    expect(t.versao).toBe('Vigente a partir de 01/04/2025');
    expect(t.ato).toBe('Resolução Gecex nº 812/2025');
    const by = new Map(t.linhas.map((l) => [l.code, l.description]));
    // A descrição igual à da posição não se repete.
    expect(by.get('22021000')).toBe(
      'Águas, incluindo as águas minerais e as águas gaseificadas, adicionadas de açúcar.' +
        ' › Águas, incluindo as águas minerais e as águas gaseificadas, adicionadas de açúcar',
    );
    expect(by.get('22029900')).toBe(
      'Águas, incluindo as águas minerais e as águas gaseificadas, adicionadas de açúcar. › Outras',
    );
    expect(by.get('21069090')).toBe(
      'Preparações alimentícias não especificadas nem compreendidas noutras posições. › Outras',
    );
    // Fora de vigência não entra; capítulo e posição também não (não vão na nota).
    expect(by.has('22029910')).toBe(false);
    expect(by.has('22')).toBe(false);
    expect(t.linhas.every((l) => /^\d{8}$/.test(l.code))).toBe(true);
    expect(t.linhas.map((l) => l.code)).toEqual([...t.linhas.map((l) => l.code)].sort());
  });

  it('arquivo errado ou cortado é recusado (a tabela guardada fica)', () => {
    expect(() => lerTabelaNcm({ erro: 'manutenção' })).toThrow(TabelaNcmInvalida);
    expect(() => lerTabelaNcm(tabelaDeTeste(10))).toThrow(/esperado milhares/);
  });

  it('busca sem acentos', () => {
    expect(paraBusca('Preparações Alimentícias')).toBe('preparacoes alimenticias');
  });
});
