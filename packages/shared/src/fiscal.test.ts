import { describe, expect, it } from 'vitest';
import {
  ACCESS_KEY_PATTERN,
  appCardAcquirer,
  ibsCbsRequired,
  cnpjShapeProblem,
  DOCUMENT_PATTERN,
  documentKind,
  documentProblem,
  explainFiscalError,
  isKnownFiscalCode,
  sefazOutcome,
  formatDocument,
  icmsMatchesRegime,
  interstateCfop,
  isValidAccessKey,
  isValidCnpj,
  isValidCpf,
  isValidDocument,
  mod11Digit,
  nfceCfopAllowed,
  nfceIcmsAllowed,
  normalizeAccessKey,
  normalizeDocument,
  suggestedRules,
} from './fiscal';

describe('fiscal', () => {
  it('valida CPF e CNPJ pelos dígitos verificadores', () => {
    expect(isValidCpf('529.982.247-25')).toBe(true);
    expect(isValidCpf('11111111111')).toBe(false);
    expect(isValidCpf('52998224724')).toBe(false);
    expect(isValidCnpj('11.222.333/0001-81')).toBe(true);
    expect(isValidCnpj('11222333000182')).toBe(false);
    expect(formatDocument('52998224725')).toBe('529.982.247-25');
    expect(formatDocument('11222333000181')).toBe('11.222.333/0001-81');
  });

  it('aceita o CNPJ com letras (exemplo oficial da Receita: 12.ABC.345/01DE-35)', () => {
    expect(isValidCnpj('12.ABC.345/01DE-35')).toBe(true);
    expect(isValidCnpj('12ABC34501DE35')).toBe(true);
    // Minúscula e pontuação viram o mesmo CNPJ.
    expect(isValidCnpj(' 12.abc.345/01de-35 ')).toBe(true);
    expect(normalizeDocument('12.abc.345/01de-35')).toBe('12ABC34501DE35');
    // Dígito errado, letra no dígito verificador, tamanho errado e tudo igual.
    expect(isValidCnpj('12ABC34501DE36')).toBe(false);
    expect(isValidCnpj('12ABC34501DE3A')).toBe(false);
    expect(isValidCnpj('12ABC34501DE3')).toBe(false);
    expect(isValidCnpj('00000000000000')).toBe(false);
    // Os dígitos saem da conta com ASCII − 48 (A = 17): primeiro 3, depois 5.
    expect(mod11Digit('12ABC34501DE')).toBe(3);
    expect(mod11Digit('12ABC34501DE3')).toBe(5);
    expect(formatDocument('12abc34501de35')).toBe('12.ABC.345/01DE-35');
    expect(formatDocument('texto qualquer')).toBe('texto qualquer');
  });

  it('separa CPF de CNPJ pelo formato e o padrão serve para o banco e os formulários', () => {
    expect(documentKind('529.982.247-25')).toBe('cpf');
    expect(documentKind('12.ABC.345/01DE-35')).toBe('cnpj');
    expect(documentKind('11.222.333/0001-81')).toBe('cnpj');
    // CPF nunca tem letra: 11 posições com letra não é nada.
    expect(documentKind('529A8224725')).toBeNull();
    expect(isValidDocument('529.982.247-25')).toBe(true);
    expect(isValidDocument('12.ABC.345/01DE-35')).toBe(true);
    expect(isValidDocument('')).toBe(false);
    for (const ok of ['52998224725', '11222333000181', '12ABC34501DE35'])
      expect(DOCUMENT_PATTERN.test(ok)).toBe(true);
    for (const bad of ['12abc34501de35', '12ABC34501DEAB', '1234567890', '529982247251'])
      expect(DOCUMENT_PATTERN.test(bad)).toBe(false);
  });

  it('explica em palavras simples o que está errado no CPF ou CNPJ digitado', () => {
    expect(documentProblem('')).toBeUndefined();
    expect(documentProblem('529.982.247-25')).toBeUndefined();
    expect(documentProblem('12.ABC.345/01DE-35')).toBeUndefined();
    expect(documentProblem('529.982.247-24')).toBe('CPF inválido');
    expect(documentProblem('12.ABC.345/01DE-36')).toBe('CNPJ inválido');
    expect(documentProblem('1234')).toBe('CPF tem 11 dígitos e CNPJ tem 14');
    expect(cnpjShapeProblem('12.ABC.345/01DE-35')).toBeUndefined();
    expect(cnpjShapeProblem('11.222.333/0001-81')).toBeUndefined();
    expect(cnpjShapeProblem('12.ABC.345')).toBe('CNPJ com 14 números (ou letras e números)');
    expect(cnpjShapeProblem('12ABC34501DEAB')).toBe('Os 2 últimos do CNPJ são números');
  });

  it('chave de acesso com letras no CNPJ: formato e dígito (ASCII − 48, como o nfephp)', () => {
    const key = '35261212ABC34501DE35650020000000011123456788';
    expect(ACCESS_KEY_PATTERN.test(key)).toBe(true);
    expect(isValidAccessKey(key)).toBe(true);
    expect(isValidAccessKey(`NFe${key}`)).toBe(true);
    expect(normalizeAccessKey(`NFe${key.toLowerCase()}`)).toBe(key);
    expect(isValidAccessKey(`${key.slice(0, 43)}9`)).toBe(false);
    // Chave antiga, só com números, continua valendo.
    expect(isValidAccessKey('35261211444777000161650010000000079876543213')).toBe(true);
    // Letra fora do lugar do CNPJ não é chave.
    expect(ACCESS_KEY_PATTERN.test(`A${key.slice(1)}`)).toBe(false);
  });

  it('explica recusas conhecidas pelo código e as outras pela mensagem', () => {
    expect(explainFiscalError('778', 'Rejeição: NCM inexistente')).toMatchObject({
      title: 'NCM inexistente',
      fix: 'items',
      code: '778',
    });
    expect(explainFiscalError('999', 'Rejeição: CFOP de operação incompatível')).toMatchObject({
      title: 'CFOP não aceito para esta nota',
      fix: 'rules',
    });
    const other = explainFiscalError(null, 'Algo inesperado');
    expect(other.title).toBe('A SEFAZ recusou a nota');
    expect(other.detail).toContain('Algo inesperado');
  });

  it('códigos do emissor próprio: explicação e o que fazer com a nota', () => {
    expect(explainFiscalError('656', 'Rejeição: Consumo Indevido')).toMatchObject({
      title: 'SEFAZ bloqueou envios por uma hora',
      code: '656',
    });
    expect(explainFiscalError('1115', null).fix).toBe('rules');
    expect(isKnownFiscalCode('297')).toBe(true);
    expect(isKnownFiscalCode('4242')).toBe(false);
    expect(sefazOutcome('100')).toBe('authorized');
    expect(sefazOutcome('150')).toBe('authorized');
    expect(sefazOutcome('539')).toBe('duplicate');
    expect(sefazOutcome('204')).toBe('duplicate');
    expect(sefazOutcome('108')).toBe('contingency');
    expect(sefazOutcome('656')).toBe('throttled');
    expect(sefazOutcome('998')).toBe('disabled');
    expect(sefazOutcome('302')).toBe('denied');
    expect(sefazOutcome('225')).toBe('rejected');
    expect(sefazOutcome(null)).toBe('rejected');
  });

  it('CSOSN no Simples e CST no regime normal; CFOP interestadual', () => {
    expect(icmsMatchesRegime('102', 1)).toBe(true);
    expect(icmsMatchesRegime('00', 1)).toBe(false);
    expect(icmsMatchesRegime('00', 3)).toBe(true);
    expect(icmsMatchesRegime('102', null)).toBe(true);
    expect(interstateCfop('5102')).toBe('6102');
    expect(interstateCfop('5102', true)).toBe('6108');
    expect(interstateCfop('5101', true)).toBe('6107');
    expect(interstateCfop('5405')).toBe('6404');
    expect(nfceCfopAllowed('5102', 'PR')).toBe(true);
    expect(nfceCfopAllowed('5929', 'SP')).toBe(false);
    expect(nfceCfopAllowed('5949', 'SP')).toBe(true);
    expect(nfceCfopAllowed('5949', 'PR')).toBe(false);
    expect(nfceIcmsAllowed('102')).toBe(true);
    expect(nfceIcmsAllowed('101')).toBe(false);
    expect(nfceIcmsAllowed('10')).toBe(false);
    expect(suggestedRules(1).filter((r) => r.isDefault)).toHaveLength(1);
    expect(suggestedRules(3)[0].icmsCst).toBe('00');
  });
});

describe('IBS/CBS obrigatório no regime normal (rejeição 1115)', () => {
  it('homologação sempre; produção só a partir da data do calendário', () => {
    expect(ibsCbsRequired(3, 'homologacao', null, '2026-12-10')).toBe(true);
    expect(ibsCbsRequired(3, 'producao', null, '2026-12-10')).toBe(false);
    expect(ibsCbsRequired(3, 'producao', '2027-02-01', '2027-01-31')).toBe(false);
    expect(ibsCbsRequired(3, 'producao', '2027-02-01', '2027-02-01')).toBe(true);
    expect(ibsCbsRequired(1, 'homologacao', '2026-01-01', '2027-02-01')).toBe(false);
  });
});

describe('cartão pago no aplicativo de entrega', () => {
  it('a credenciadora é o próprio aplicativo (só os de CNPJ conferido)', () => {
    expect(appCardAcquirer('ifood')).toBe('14380200000121');
    expect(appCardAcquirer('rappi')).toBeNull();
    expect(appCardAcquirer(null)).toBeNull();
  });
});
