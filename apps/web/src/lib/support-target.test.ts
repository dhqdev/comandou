import { describe, expect, it } from 'vitest';
import { supportTarget } from './support-target';

describe('supportTarget (destino do link do suporte)', () => {
  it('aceita caminho do próprio app com busca', () => {
    expect(supportTarget('/fiscal/configuracao?foco=campo-ibge-proprio')).toBe(
      '/fiscal/configuracao?foco=campo-ibge-proprio',
    );
  });
  it('recusa endereço de fora, barra dupla, contrabarra e ".."', () => {
    for (const bad of [
      null,
      '',
      'https://mal.test',
      '//mal.test/x',
      '/\\mal.test',
      '/a/../../x',
      'javascript:alert(1)',
      '/x"onload=',
      `/${'a'.repeat(400)}`,
    ])
      expect(supportTarget(bad)).toBe('/');
  });
});
