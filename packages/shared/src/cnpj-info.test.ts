import { describe, expect, it } from 'vitest';
import { fromCnpja } from './cnpj-info';

/** Resposta no formato do CNPJá (GET /office/{cnpj} com simples e registrations). */
const SAMPLE = {
  taxId: '37335118000180',
  alias: 'Lanchonete Exemplo',
  founded: '2020-06-05',
  status: { id: 2, text: 'Ativa' },
  company: {
    name: 'EXEMPLO LANCHES LTDA',
    nature: { id: 2062, text: 'Sociedade Empresária Limitada' },
    size: { id: 1, acronym: 'ME', text: 'Microempresa' },
    simples: { optant: true, since: '2020-06-05' },
    simei: { optant: false, since: null },
  },
  address: {
    municipality: 3550308,
    street: 'Avenida Paulista',
    number: '1000',
    details: 'Loja 2',
    district: 'Bela Vista',
    city: 'São Paulo',
    state: 'SP',
    zip: '01310100',
  },
  phones: [{ area: '11', number: '34567890' }],
  emails: [{ ownership: 'CORPORATE', address: 'Contato@Exemplo.com.br' }],
  mainActivity: { id: 5611203, text: 'Lanchonetes, casas de chá, de sucos e similares' },
  sideActivities: [{ id: 5620104, text: 'Fornecimento de alimentos preparados' }],
  registrations: [
    { number: '123.456.789.110', state: 'SP', enabled: true },
    { number: '999', state: 'RJ', enabled: true },
  ],
};

describe('fromCnpja', () => {
  it('traduz a resposta para o formato das telas', () => {
    const r = fromCnpja(SAMPLE, 'cnpja');
    expect(r).toMatchObject({
      cnpj: '37335118000180',
      razaoSocial: 'EXEMPLO LANCHES LTDA',
      nomeFantasia: 'Lanchonete Exemplo',
      situacao: 'Ativa',
      ativa: true,
      abertura: '2020-06-05',
      simples: true,
      mei: false,
      regimeTributario: 1,
      telefone: '(11) 3456-7890',
      email: 'contato@exemplo.com.br',
      inscricaoEstadual: '123456789110', // a do estado da empresa, só números
      cnae: { codigo: '5611203', descricao: 'Lanchonetes, casas de chá, de sucos e similares' },
      fonte: 'cnpja',
    });
    expect(r.endereco).toEqual({
      logradouro: 'Avenida Paulista',
      numero: '1000',
      complemento: 'Loja 2',
      bairro: 'Bela Vista',
      municipio: 'São Paulo',
      uf: 'SP',
      cep: '01310100',
      ibge: '3550308',
    });
    expect(r.inscricoes).toHaveLength(2);
  });

  it('MEI vira regime 4; sem Simples nem inscrição (consulta aberta) fica null', () => {
    const mei = fromCnpja(
      { ...SAMPLE, company: { ...SAMPLE.company, simei: { optant: true } } },
      'cnpja',
    );
    expect(mei.regimeTributario).toBe(4);
    const open = fromCnpja(
      {
        taxId: '12ABC34501DE35',
        company: { name: 'X' },
        address: { state: 'pr' },
        status: { id: 8, text: 'Baixada' },
      },
      'cnpja_aberta',
    );
    expect(open).toMatchObject({
      cnpj: '12ABC34501DE35',
      simples: null,
      mei: null,
      regimeTributario: 3,
      ativa: false,
      inscricaoEstadual: null,
      telefone: null,
      email: null,
    });
    expect(open.endereco).toMatchObject({ uf: 'PR', numero: 'S/N', ibge: null });
  });

  it('resposta estranha não quebra', () => {
    expect(fromCnpja(null, 'cnpja').razaoSocial).toBe('');
    expect(fromCnpja({ phones: 'x', registrations: {} }, 'cnpja').inscricoes).toEqual([]);
  });
});
