import { describe, expect, it } from 'vitest';
import {
  blockedWordIn,
  cleanTagList,
  compactCount,
  handleCandidates,
  normalizeHandle,
  opinionSummary,
  pickTags,
  postAge,
  suggestHandle,
} from './community';

describe('@nome do perfil', () => {
  it('sugere pelo primeiro e último nome, sem acento', () => {
    expect(suggestHandle('Ana Lima')).toBe('ana.lima');
    expect(suggestHandle('  João  Pedro da Conceição ')).toBe('joao.conceicao');
    expect(suggestHandle('Zé')).toBe('ze.cm');
    expect(suggestHandle('🍔')).toBe('cliente');
    expect(normalizeHandle(suggestHandle('Maria Antonieta de Bourbon Habsburgo'))).not.toBeNull();
  });
  it('as tentativas ficam válidas e no tamanho', () => {
    const c = handleCandidates('Ana Lima', 3);
    expect(c).toEqual(['ana.lima', 'ana.lima2', 'ana.lima3']);
    for (const h of handleCandidates('Alexandre Vasconcelos Albuquerque', 12))
      expect(normalizeHandle(h)).toBe(h);
  });
  it('arruma o que a pessoa digitou e recusa o inválido', () => {
    expect(normalizeHandle('@Ana.Lima ')).toBe('ana.lima');
    expect(normalizeHandle('ab')).toBeNull();
    expect(normalizeHandle('ana lima')).toBeNull();
    expect(normalizeHandle('.ana')).toBeNull();
    expect(normalizeHandle('ana..lima')).toBeNull();
    expect(normalizeHandle('ana_')).toBeNull();
  });
});

describe('marcações', () => {
  const offered = ['Sabor', 'Ponto da carne', 'Chegou rápido'];
  it('só as da loja, sem repetir', () => {
    expect(pickTags(['ponto da carne', 'Sabor', 'sabor', 'Inventada'], offered)).toEqual([
      'Ponto da carne',
      'Sabor',
    ]);
    expect(pickTags(['chegou rapido'], offered)).toEqual(['Chegou rápido']);
  });
  it('a lista da loja sai limpa', () => {
    expect(cleanTagList(['  Sabor ', 'sabor', '', 'Bem   servido'])).toEqual([
      'Sabor',
      'Bem servido',
    ]);
    expect(cleanTagList(Array.from({ length: 30 }, (_, i) => `t${i}`))).toHaveLength(16);
  });
});

describe('palavras bloqueadas', () => {
  it('acha a palavra inteira, sem acento nem maiúscula', () => {
    expect(blockedWordIn('Que LIXO de lugar', ['lixo'])).toBe('lixo');
    expect(blockedWordIn('Péssimo atendimento', ['pessimo'])).toBe('pessimo');
    expect(blockedWordIn('pãozinho bom', ['pão'])).toBeNull();
    expect(blockedWordIn('vem no concorrente x', ['concorrente x'])).toBe('concorrente x');
    expect(blockedWordIn('tudo certo', [])).toBeNull();
  });
});

describe('resumo das opiniões', () => {
  it('conta cada post uma vez e mostra elogios e depois críticas', () => {
    const s = opinionSummary([
      { liked: ['Sabor', 'Sabor', 'Ponto da carne'], disliked: [] },
      { liked: ['Sabor'], disliked: ['Demorou'] },
      { liked: [], disliked: ['Demorou'] },
      { liked: ['Ponto da carne'], disliked: [] },
    ]);
    expect(s).toEqual([
      { tag: 'Ponto da carne', good: true, count: 2, pct: 50 },
      { tag: 'Sabor', good: true, count: 2, pct: 50 },
      { tag: 'Demorou', good: false, count: 2, pct: 50 },
    ]);
    expect(opinionSummary([])).toEqual([]);
  });
});

describe('números e tempos', () => {
  it('contador curto', () => {
    expect(compactCount(999)).toBe('999');
    expect(compactCount(1240)).toBe('1,2 mil');
    expect(compactCount(25_000)).toBe('25 mil');
    expect(compactCount(1_500_000)).toBe('1,5 mi');
  });
  it('idade do post', () => {
    const now = new Date('2026-12-02T12:00:00Z').getTime();
    expect(postAge('2026-12-02T11:59:30Z', now)).toBe('agora');
    expect(postAge('2026-12-02T11:55:00Z', now)).toBe('5 min');
    expect(postAge('2026-12-02T09:00:00Z', now)).toBe('3 h');
    expect(postAge('2026-11-29T12:00:00Z', now)).toBe('3 d');
    expect(postAge('2026-11-18T12:00:00Z', now)).toBe('2 sem');
  });
});
