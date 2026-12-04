import { describe, expect, it } from 'vitest';
import { formatEdit, type FormatKind } from './format-text';

/** Aplica e devolve o texto novo e o pedaço selecionado depois. */
function run(v: string, a: number, b: number, kind: FormatKind) {
  const e = formatEdit(v, a, b, kind);
  if (!e) return null;
  const out = v.slice(0, e.from) + e.text + v.slice(e.to);
  return { out, sel: out.slice(e.selStart, e.selEnd) };
}

describe('formatação do WhatsApp na seleção', () => {
  it('negrito, itálico, riscado e mono em volta da seleção', () => {
    expect(run('oi tudo bem', 3, 7, 'bold')!.out).toBe('oi *tudo* bem');
    expect(run('oi tudo bem', 3, 7, 'italic')!.out).toBe('oi _tudo_ bem');
    expect(run('oi tudo bem', 3, 7, 'strike')!.out).toBe('oi ~tudo~ bem');
    expect(run('oi tudo bem', 3, 7, 'mono')!.out).toBe('oi ```tudo``` bem');
  });

  it('não pega os espaços das pontas e tira a marca se já tem', () => {
    expect(run('oi tudo bem', 2, 8, 'bold')!.out).toBe('oi *tudo* bem');
    // Seleção só da palavra, marca por fora: tira.
    expect(run('oi *tudo* bem', 4, 8, 'bold')!.out).toBe('oi tudo bem');
    // Seleção com a marca dentro: tira.
    expect(run('oi *tudo* bem', 3, 9, 'bold')!.out).toBe('oi tudo bem');
    expect(run('   ', 0, 3, 'bold')).toBeNull();
  });

  it('negrito em várias linhas marca cada linha', () => {
    expect(run('um\ndois', 0, 7, 'bold')!.out).toBe('*um*\n*dois*');
  });

  it('listas e citação valem para as linhas inteiras e alternam', () => {
    const v = 'pão\nleite\novos';
    expect(run(v, 1, 9, 'numbered')!.out).toBe('1. pão\n2. leite\novos');
    expect(run(v, 0, v.length, 'bullet')!.out).toBe('- pão\n- leite\n- ovos');
    expect(run('- pão\n- leite', 0, 13, 'bullet')!.out).toBe('pão\nleite');
    expect(run('- pão\n- leite', 0, 13, 'numbered')!.out).toBe('1. pão\n2. leite');
    expect(run('olá', 1, 2, 'quote')!.out).toBe('> olá');
    expect(run('> olá', 0, 5, 'quote')!.out).toBe('olá');
  });
});
