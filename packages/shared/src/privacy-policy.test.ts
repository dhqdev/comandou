import { describe, expect, it } from 'vitest';
import {
  COMANDOU_PRIVACY_POLICY,
  controllerLine,
  storePrivacyPolicy,
  type PrivacyFacts,
} from './privacy-policy';

const base: PrivacyFacts = {
  name: 'Fumaça Burger',
  legalName: 'Fumaça Lanches Ltda',
  cnpj: '12345678000195',
  address: 'Rua A, 10',
  whatsapp: '5511988887777',
  uses: {
    accounts: true,
    delivery: true,
    whatsapp: true,
    ai: true,
    loyalty: true,
    onlinePay: true,
    fiscal: true,
    birthdays: true,
  },
};
const none: PrivacyFacts['uses'] = {
  accounts: false,
  delivery: false,
  whatsapp: false,
  ai: false,
  loyalty: false,
  onlinePay: false,
  fiscal: false,
  birthdays: false,
};
const text = (s: ReturnType<typeof storePrivacyPolicy>) =>
  s.map((x) => [x.title, ...(x.paragraphs ?? []), ...(x.items ?? [])].join('\n')).join('\n');

describe('política de privacidade do cardápio', () => {
  it('diz quem é o controlador, com razão social e CNPJ formatado', () => {
    expect(controllerLine(base)).toBe(
      'Fumaça Burger (Fumaça Lanches Ltda, CNPJ 12.345.678/0001-95)',
    );
    expect(controllerLine({ ...base, legalName: null, cnpj: null })).toBe('Fumaça Burger');
  });

  it('tem as partes que a LGPD pede (art. 9º e 18)', () => {
    const titles = storePrivacyPolicy(base).map((s) => s.title);
    for (const t of [
      'Quem cuida dos seus dados',
      'O que guardamos e para quê',
      'Por que podemos usar (bases legais)',
      'Com quem os dados são compartilhados',
      'Por quanto tempo',
      'Os seus direitos',
      'Como protegemos',
    ])
      expect(titles).toContain(t);
    const all = text(storePrivacyPolicy(base));
    expect(all).toContain('ANPD');
    expect(all).toContain('Conta › Privacidade e dados');
    expect(all).toContain('(11) 98888-7777');
  });

  it('só fala das partes que a loja usa', () => {
    const all = text(storePrivacyPolicy(base));
    expect(all).toContain('PagBank');
    expect(all).toContain('inteligência artificial');
    const off = text(storePrivacyPolicy({ ...base, whatsapp: null, uses: none }));
    for (const w of [
      'PagBank',
      'inteligência artificial',
      'Focus NFe',
      'OpenStreetMap',
      'Comunidade',
      'Fidelidade',
    ])
      expect(off).not.toContain(w);
    // Sem conta, o caminho para pedir é a loja.
    expect(off).not.toContain('Conta › Privacidade e dados');
    expect(off).toContain('peça à loja');
  });

  it('nunca mostra CPF do dono', () => {
    expect(text(storePrivacyPolicy({ ...base, cnpj: null }))).not.toContain('CNPJ');
  });
});

describe('política do site do Comandou', () => {
  it('explica controlador e operador e cita a ANPD', () => {
    const all = COMANDOU_PRIVACY_POLICY.map((s) =>
      [s.title, ...(s.paragraphs ?? []), ...(s.items ?? [])].join('\n'),
    ).join('\n');
    expect(all).toContain('controlador');
    expect(all).toContain('operador');
    expect(all).toContain('ANPD');
    expect(all).toContain('/pedir/privacidade');
  });
});
