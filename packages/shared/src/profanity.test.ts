import { describe, expect, it } from 'vitest';
import { offensiveWordIn, profanityText } from './profanity';

describe('offensiveWordIn', () => {
  it.each([
    'que porra é essa',
    'PÔRRA',
    'porrrrra de lanche',
    'caralhooooo',
    'p0rr@',
    'p u t a que pariu',
    'p.u.t.a',
    'vai tomar no c u',
    'vai tomar no cu',
    'seu arrombado',
    'fdp',
    'PQP que demora',
    'que merdinha',
    'vai se fuder',
    'viado',
    'fuck this',
    'shit',
    'vou te matar',
    'atendente otária',
    'idiota',
  ])('pega "%s"', (t) => {
    expect(offensiveWordIn(t)).not.toBeNull();
  });

  it.each([
    'Muito bom, recomendo!',
    'Que delícia!',
    'Cuidado que está quente',
    'O pica-pau do desenho',
    'O pão de queijo estava ótimo',
    'A batata rola fácil no molho',
    'Peito de frango grelhado',
    'Rabo de boi delicioso',
    'Tem burrito?',
    'Shiitake na manteiga',
    'Fudge de chocolate',
    'Comi no porão do restaurante',
    'Computador quebrado na disputa do deputado',
    'X-tudo com x-bacon',
    'Estupendo! nota 10',
    'Gostosa demais essa pizza',
    'Viaduto perto da loja',
    '@fulano olha isso',
    'Nota 10, 5 estrelas',
    'Sobremesa de cupuaçu',
    'Música de fagote',
    'Moro na Nigéria',
  ])('deixa passar "%s"', (t) => {
    expect(offensiveWordIn(t)).toBeNull();
  });
});

describe('profanityText', () => {
  it('tira acento, repetição e junta letras soltas', () => {
    expect(profanityText('PÔRRRA, p u t a!')).toBe('pora puta');
  });
});
