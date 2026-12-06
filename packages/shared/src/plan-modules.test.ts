import { describe, expect, it } from 'vitest';
import {
  PLAN_MODULES,
  landingModules,
  modulesOffOf,
  pathModuleOff,
  siteModuleList,
  splitModulesOff,
} from './plan-modules';

describe('partes do sistema por assinatura', () => {
  it('junta a lista nova com as colunas antigas, na ordem da lista', () => {
    expect(
      modulesOffOf({
        modulesOff: ['stock', 'fiscal', 'nada'],
        featureFiscal: true,
        featureWhatsapp: false,
        featureCustomDomain: true,
      }),
    ).toEqual(['stock', 'whatsapp']);
  });

  it('sem nada desligado devolve vazio', () => {
    expect(modulesOffOf({ featureFiscal: true, featureWhatsapp: true })).toEqual([]);
  });

  it('separa para gravar: colunas antigas fora da lista', () => {
    expect(splitModulesOff(['fiscal', 'finance', 'x'])).toEqual({
      modulesOff: ['finance'],
      featureFiscal: false,
      featureWhatsapp: true,
      featureCustomDomain: true,
    });
  });

  it('ida e volta dá o mesmo conjunto', () => {
    const off = ['store', 'custom_domain', 'ai'];
    expect(modulesOffOf(splitModulesOff(off))).toEqual(['store', 'ai', 'custom_domain']);
  });

  it('acha a parte pelo caminho da tela', () => {
    expect(pathModuleOff('/estoque/fichas', ['stock'])).toBe('stock');
    expect(pathModuleOff('estoque', [])).toBeNull();
    expect(pathModuleOff('/pedidos', ['stock'])).toBeNull();
    expect(pathModuleOff('/', ['stock'])).toBeNull();
  });

  it('landing mostra só as partes ligadas', () => {
    const all = siteModuleList([]);
    expect(all).toHaveLength(PLAN_MODULES.length);
    expect(siteModuleList(['fiscal'])).not.toContain('Nota fiscal (NFC-e e NF-e)');
  });

  it('parte ligada já vem com o texto da landing page; desligada sai', () => {
    for (const m of PLAN_MODULES) {
      expect(m.landing.title.trim().length).toBeGreaterThan(2);
      expect(m.landing.text.trim().length).toBeGreaterThan(10);
    }
    expect(landingModules([]).map((m) => m.key)).toEqual(PLAN_MODULES.map((m) => m.key));
    const some = landingModules(['loyalty', 'ai']);
    expect(some.find((m) => m.key === 'loyalty')).toBeUndefined();
    expect(some.find((m) => m.key === 'stock')?.title).toBe('Estoque e ficha técnica');
  });

  it('chaves e caminhos não se repetem', () => {
    const keys = PLAN_MODULES.map((m) => m.key);
    expect(new Set(keys).size).toBe(keys.length);
    const paths = PLAN_MODULES.flatMap((m) => [...m.paths]);
    expect(new Set(paths).size).toBe(paths.length);
  });
});
