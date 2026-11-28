import { describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import {
  defaultSiteCopy,
  readSiteCopy,
  sellsLine,
  SiteCopy,
  SITE_SKILL_FILE,
  sitePagePrompt,
  type SiteFacts,
} from './site-page';

const facts: SiteFacts = {
  name: 'Top Burger',
  about: null,
  address: 'Rua das Flores, 120, Cambuí',
  city: 'Campinas',
  state: 'SP',
  acceptsDelivery: true,
  acceptsPickup: true,
  etaMin: 30,
  etaMax: 45,
  categories: [
    { name: 'Lanches', items: ['X-Burger', 'X-Salada'] },
    { name: 'Bebidas', items: ['Refrigerante lata'] },
    { name: 'Vazia', items: [] },
  ],
};

describe('página do restaurante: textos', () => {
  it('texto padrão sem IA usa só o que a loja cadastrou e passa na validação', () => {
    const c = defaultSiteCopy(facts);
    expect(SiteCopy.parse(c)).toEqual(c);
    expect(c.headline).toContain('Top Burger');
    expect(c.tagline).toContain('Campinas, SP');
    expect(c.about).toContain('3 itens');
    expect(c.about).not.toContain('Vazia');
    expect(c.highlights.map((h) => h.title)).toEqual([
      'Cardápio completo',
      'Pedido pelo celular',
      'Entrega acompanhada',
    ]);
    // "Sobre" já escrito pela loja vale mais que o texto montado.
    expect(defaultSiteCopy({ ...facts, about: 'Desde 2010 no bairro.' }).about).toBe(
      'Desde 2010 no bairro.',
    );
    // Loja sem itens e só com retirada: página honesta, sem falar de entrega.
    const bare = defaultSiteCopy({ ...facts, categories: [], acceptsDelivery: false, city: null });
    expect(bare.highlights.map((h) => h.title)).toEqual(['Retire no balcão']);
    expect(bare.about).toBe('Conheça Top Burger e peça pelo cardápio online.');
  });

  it('resposta da IA: aproveita o que veio certo e completa o resto com o padrão', () => {
    const base = defaultSiteCopy(facts);
    const ok = readSiteCopy(
      'Aqui está: {"headline":"Hambúrguer  feito na chapa","tagline":"Do nosso balcão para a sua casa","about":"Lanches montados na hora.","highlights":[{"title":"Na chapa","text":"Carne grelhada na hora."},{"title":""},7],"cta":"Ver o cardápio"}',
      base,
    );
    expect(ok).toEqual({
      headline: 'Hambúrguer feito na chapa',
      tagline: 'Do nosso balcão para a sua casa',
      sells: 'Lanches e bebidas',
      about: 'Lanches montados na hora.',
      highlights: [{ title: 'Na chapa', text: 'Carne grelhada na hora.' }],
      cta: 'Ver o cardápio',
    });
    expect(readSiteCopy('{"headline":123,"highlights":"x"}', base)).toEqual(base);
    expect(readSiteCopy('não é json', base)).toEqual(base);
    expect(readSiteCopy(`{"headline":"${'a'.repeat(200)}"}`, base).headline).toHaveLength(80);
  });

  it('linha do que a casa vende: categorias de verdade, sem as genéricas', () => {
    expect(defaultSiteCopy(facts).sells).toBe('Lanches e bebidas');
    expect(sellsLine(['Hambúrgueres', 'Porções', 'Outros', 'Combos', 'Bebidas'])).toBe(
      'Hambúrgueres, porções, combos e bebidas',
    );
    expect(sellsLine(['Promoções', 'Adicionais'])).toBe('');
    // Texto antigo, guardado antes da linha existir, continua valendo.
    expect(SiteCopy.parse({ headline: 'Oi', cta: 'Pedir' }).sells).toBe('');
    expect(readSiteCopy('{"sells":"Pizzas e esfihas."}', defaultSiteCopy(facts)).sells).toBe(
      'Pizzas e esfihas',
    );
  });

  it('a skill da página está no .md e pede o formato que o servidor lê', () => {
    expect(existsSync(SITE_SKILL_FILE)).toBe(true);
    const p = sitePagePrompt();
    for (const key of ['"headline"', '"tagline"', '"sells"', '"about"', '"highlights"', '"cta"'])
      expect(p).toContain(key);
    expect(p).toMatch(/Não invente/);
  });
});
