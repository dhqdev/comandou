import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { STACK_BACK_MS, STACK_IN_MS, STACK_TAB_MS, stackKind, tabSlide } from './screen-stack';

/**
 * Transições de tela do app da equipe (redesenho de 30/11): só transform, nunca opacity, e nada
 * passa de 300 ms. O cardápio do cliente continua sem animação de tela (motion.test.tsx).
 */
const here = (f: string) => readFileSync(resolve(__dirname, f), 'utf8');
const noComments = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');

/** Regras CSS cujo seletor bate com `test` (sem @media em volta: pega o miolo de cada bloco). */
function rules(css: string, test: (sel: string) => boolean) {
  const out: string[] = [];
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(noComments(css)))) if (test(m[1]!)) out.push(`${m[1]!.trim()} { ${m[2]} }`);
  return out;
}

describe('pilha de telas de dentro', () => {
  const inner = (p: string) => p === '/caixa' || p === '/estoque';
  const c = (action: 'PUSH' | 'POP' | 'REPLACE', from: string, to: string) =>
    stackKind(
      { action, from: { pathname: from, key: 'a' }, to: { pathname: to, key: 'b' } },
      inner,
    );

  it('entra da direita ao abrir uma tela de dentro e sai pela direita ao voltar', () => {
    expect(c('PUSH', '/mais', '/caixa')).toBe('push');
    expect(c('POP', '/caixa', '/mais')).toBe('pop');
  });

  it('troca de aba, redirecionamento e filtro não animam', () => {
    expect(c('PUSH', '/', '/pedidos')).toBe('none');
    expect(c('REPLACE', '/mais', '/caixa')).toBe('none');
    expect(c('PUSH', '/caixa', '/caixa')).toBe('none');
    expect(c('POP', '/pedidos', '/')).toBe('none');
  });

  it('troca de aba joga para o lado da aba tocada', () => {
    // Abas: Hoje (0), Pedidos (1), Salão (2), Menu (3, também as telas abertas por ele).
    expect(tabSlide(0, 2)).toBe(1); // tocou à direita: entra da direita
    expect(tabSlide(2, 1)).toBe(-1); // tocou à esquerda: entra da esquerda
    expect(tabSlide(3, 0)).toBe(-1); // de uma tela do Menu para Hoje
    expect(tabSlide(1, 1)).toBe(0);
    expect(tabSlide(null, 1)).toBe(0);
  });

  it('nada passa de 300 ms', () => {
    expect(STACK_TAB_MS).toBeLessThanOrEqual(300);
    expect(STACK_IN_MS).toBeLessThanOrEqual(300);
    expect(STACK_BACK_MS).toBeLessThanOrEqual(300);
  });

  it('a troca de tela só mexe em transform (nunca em opacity)', () => {
    // As animações da pilha (screen-stack.ts).
    expect(noComments(here('screen-stack.ts'))).not.toMatch(/opacity/);
    // O CSS da pilha, do trilho, das abas e do toque nelas.
    const css = rules(here('app-frame.css'), (s) =>
      /cm-stack|data-stack|cm-trail|cm-tabbar/.test(s),
    );
    expect(css.length).toBeGreaterThan(5);
    for (const r of css) expect(r, r).not.toMatch(/(^|[\s;{])opacity\s*:/);
  });

  it('a folha do celular sobe só com transform (a opacidade fica no véu)', () => {
    const liquid = noComments(here('liquid.ts'));
    // morphIn: a folha não leva o fade; só a janela do meio esmaece.
    expect(liquid).toMatch(/const fade = sheet\s*\?\s*null/);
    expect(liquid).toMatch(/translateY\(104%\)/);
  });
});
