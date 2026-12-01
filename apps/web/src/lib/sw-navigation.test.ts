import { describe, expect, it } from 'vitest';
import { swServesFromServer } from './sw-navigation';

describe('service worker: páginas que vão sempre ao servidor', () => {
  it('o sistema de exemplo vai ao servidor também com ?tela=', () => {
    expect(swServesFromServer('/experimente')).toBe(true);
    expect(swServesFromServer('/experimente?tela=pdv')).toBe(true);
    expect(swServesFromServer('/experimente/')).toBe(true);
  });
  it('a prévia da Loja online vai ao servidor', () => {
    expect(swServesFromServer('/pedir?previa=1')).toBe(true);
    expect(swServesFromServer('/pedir?mesa=2&previa=1')).toBe(true);
  });
  it('o resto do app segue pelo service worker', () => {
    expect(swServesFromServer('/')).toBe(false);
    expect(swServesFromServer('/pedir')).toBe(false);
    expect(swServesFromServer('/experimentei')).toBe(false);
    expect(swServesFromServer('/pdv?experimente=1')).toBe(false);
  });
});
